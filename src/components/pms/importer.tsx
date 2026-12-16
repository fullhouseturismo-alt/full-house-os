"use client";
// Asistente para importar reservas: subir el archivo (CSV o Excel), elegir qué columna es cada
// dato, revisar qué filas están bien y cuáles no, y confirmar. El archivo se lee en el navegador;
// al servidor solo viajan las filas.
import Link from "next/link";
import { useId, useMemo, useState, useTransition } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import {
  importReservationsAction,
  type ImportOutcome,
} from "@/app/(panel)/reservas/importar/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  guessMapping,
  IMPORT_FIELD_LABEL,
  IMPORT_FIELDS,
  MAX_IMPORT_ROWS,
  missingFields,
  parseCsv,
  validateImport,
  type ImportCatalog,
  type ImportMapping,
} from "@/domain/pms/import";
import { BOOKING_CHANNEL } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/load-error";

type Step = "upload" | "map" | "done";

function cellToText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number")
    return Number.isInteger(v) ? String(v) : String(v).replace(".", ",");
  if (typeof v === "boolean") return v ? "sí" : "no";
  return String(v).trim();
}

async function readFile(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx")) {
    const { readSheet } = await import("read-excel-file/browser");
    const rows = await readSheet(file);
    return rows
      .map((r) => r.map(cellToText))
      .filter((r) => r.some((c) => c !== ""));
  }
  if (name.endsWith(".xls"))
    throw new Error(
      "Ese Excel es de un formato viejo (.xls). Abrilo y guardalo como .xlsx o como CSV.",
    );
  return parseCsv(await file.text());
}

export function Importer({
  propertyId,
  catalog,
  today,
  currency,
}: {
  propertyId: string;
  catalog: ImportCatalog;
  today: string;
  currency: "ARS" | "USD";
}) {
  const uid = useId();
  const [step, setStep] = useState<Step>("upload");
  const [fileName, setFileName] = useState("");
  const [data, setData] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [mapping, setMapping] = useState<ImportMapping | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [pending, start] = useTransition();

  const headers = useMemo(() => {
    const width = Math.max(0, ...data.slice(0, 20).map((r) => r.length));
    return Array.from({ length: width }, (_, i) =>
      hasHeader && data[0]?.[i] ? data[0][i] : `Columna ${i + 1}`,
    );
  }, [data, hasHeader]);

  const validation = useMemo(
    () =>
      mapping && missingFields(mapping).length === 0
        ? validateImport(data, mapping, catalog, { hasHeader, today })
        : null,
    [data, mapping, catalog, hasHeader, today],
  );

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const rows = await readFile(file);
      if (rows.length < 2)
        throw new Error("El archivo está vacío o tiene una sola fila.");
      if (rows.length > MAX_IMPORT_ROWS + 1)
        throw new Error(
          `El archivo tiene ${rows.length - 1} filas. Partilo en archivos de hasta ${MAX_IMPORT_ROWS}.`,
        );
      setFileName(file.name);
      setData(rows);
      setMapping(guessMapping(rows[0]));
      setStep("map");
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : "No pude leer el archivo. Probá guardarlo como CSV.",
      );
    }
  }

  function confirm() {
    if (!mapping) return;
    setError(null);
    start(async () => {
      const r = await attempt(() =>
        importReservationsAction({
          propertyId,
          hasHeader,
          data: data.map((row) => row.slice(0, 60).map((c) => c.slice(0, 500))),
          mapping,
        }),
      );
      if (r.ok) {
        setOutcome(r);
        setStep("done");
      } else setError(r.message);
    });
  }

  const steps: { key: Step; label: string }[] = [
    { key: "upload", label: "Subir archivo" },
    { key: "map", label: "Columnas y revisión" },
    { key: "done", label: "Resultado" },
  ];

  return (
    <div className="mt-6 space-y-5" data-testid="importer">
      <ol className="flex flex-wrap gap-2 text-sm" aria-label="Pasos">
        {steps.map((s, i) => (
          <li
            key={s.key}
            aria-current={s.key === step ? "step" : undefined}
            className={cn(
              "rounded-full border border-border px-3 py-1",
              s.key === step &&
                "border-foreground bg-foreground text-background",
            )}
          >
            {i + 1}. {s.label}
          </li>
        ))}
      </ol>

      {error && (
        <p
          role="alert"
          data-testid="import-error"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm"
        >
          {error}
        </p>
      )}

      {step === "upload" && (
        <section className="rounded-xl border border-dashed border-border bg-card p-6 text-center">
          <FileSpreadsheet
            className="mx-auto size-8 text-muted-foreground"
            aria-hidden
          />
          <p className="mt-3 font-medium">Subí la planilla con tus reservas</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            CSV o Excel (.xlsx), una reserva por fila. Necesitamos como mínimo
            huésped, llegada, salida y unidad o tipo. Hasta {MAX_IMPORT_ROWS}{" "}
            filas por archivo.
          </p>
          <label
            htmlFor={`${uid}-file`}
            className="mt-4 inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground focus-within:ring-3 focus-within:ring-ring/50 hover:bg-primary/80"
          >
            <Upload className="size-4" aria-hidden /> Elegir archivo
            <input
              id={`${uid}-file`}
              type="file"
              accept=".csv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(e) => onFile(e.target.files?.[0])}
              data-testid="import-file"
            />
          </label>
        </section>
      )}

      {step === "map" && mapping && (
        <>
          <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-medium">
                {fileName}: {data.length - (hasHeader ? 1 : 0)} filas
              </h2>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={hasHeader}
                  onChange={(e) => setHasHeader(e.target.checked)}
                />
                La primera fila tiene los nombres de las columnas
              </label>
            </div>
            <p className="text-sm text-muted-foreground">
              Revisá qué columna del archivo corresponde a cada dato. Las
              marcadas con * son obligatorias.
            </p>
            <div
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
              data-testid="import-mapping"
            >
              {IMPORT_FIELDS.map((f) => {
                const meta = IMPORT_FIELD_LABEL[f];
                return (
                  <div key={f} className="space-y-1.5">
                    <Label htmlFor={`${uid}-${f}`}>
                      {meta.label}
                      {meta.required && <span aria-hidden> *</span>}
                    </Label>
                    <NativeSelect
                      id={`${uid}-${f}`}
                      className="w-full"
                      value={mapping[f] === null ? "" : String(mapping[f])}
                      required={meta.required}
                      onChange={(e) =>
                        setMapping({
                          ...mapping,
                          [f]:
                            e.target.value === ""
                              ? null
                              : Number(e.target.value),
                        })
                      }
                      data-testid={`map-${f}`}
                    >
                      <NativeSelectOption value="">
                        {meta.required ? "Elegí una columna" : "No usar"}
                      </NativeSelectOption>
                      {headers.map((h, i) => (
                        <NativeSelectOption key={i} value={i}>
                          {h}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    {meta.hint && (
                      <p className="text-xs text-muted-foreground">
                        {meta.hint}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
            <h2 className="font-medium">Vista previa</h2>
            <div className="mt-3 overflow-x-auto">
              <table
                className="w-full min-w-max text-left text-xs"
                data-testid="import-preview"
              >
                <thead className="text-muted-foreground">
                  <tr>
                    {headers.map((h, i) => (
                      <th
                        key={i}
                        className="border-b border-border px-2 py-1.5 font-medium"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data
                    .slice(hasHeader ? 1 : 0, (hasHeader ? 1 : 0) + 5)
                    .map((r, i) => (
                      <tr key={i} className="border-b border-border/60">
                        {headers.map((_, j) => (
                          <td key={j} className="max-w-48 truncate px-2 py-1.5">
                            {r[j] ?? ""}
                          </td>
                        ))}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>

          <section
            className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5"
            aria-live="polite"
          >
            <h2 className="font-medium">Revisión</h2>
            {!validation ? (
              <p className="text-sm">
                Falta elegir:{" "}
                {missingFields(mapping)
                  .map((f) => IMPORT_FIELD_LABEL[f].label)
                  .join(", ")}
                .
              </p>
            ) : (
              <>
                <p className="text-sm" data-testid="import-summary">
                  <strong>{validation.rows.length}</strong>{" "}
                  {validation.rows.length === 1
                    ? "fila lista para cargar"
                    : "filas listas para cargar"}
                  {validation.problems.length > 0 && (
                    <>
                      {" "}
                      y <strong>{validation.problems.length}</strong> con
                      problemas (no se cargan)
                    </>
                  )}
                  .
                </p>
                {validation.rows.length > 0 && (
                  <ul className="divide-y divide-border rounded-lg border border-border text-sm">
                    {validation.rows.slice(0, 5).map((r) => {
                      const unit = catalog.units.find((u) => u.id === r.unitId);
                      const type = catalog.unitTypes.find(
                        (t) => t.id === r.unitTypeId,
                      );
                      return (
                        <li
                          key={r.line}
                          className="flex flex-wrap justify-between gap-x-3 px-3 py-2"
                        >
                          <span className="font-medium">{r.guestName}</span>
                          <span className="text-muted-foreground">
                            {unit?.name ?? type?.name} · {r.checkIn.slice(8)}/
                            {r.checkIn.slice(5, 7)} al {r.checkOut.slice(8)}/
                            {r.checkOut.slice(5, 7)} ·{" "}
                            {BOOKING_CHANNEL[r.channel]} ·{" "}
                            {formatMoney(r.totalCents, currency)}
                          </span>
                        </li>
                      );
                    })}
                    {validation.rows.length > 5 && (
                      <li className="px-3 py-2 text-muted-foreground">
                        Y {validation.rows.length - 5} más.
                      </li>
                    )}
                  </ul>
                )}
                {validation.problems.length > 0 && (
                  <ul
                    className="space-y-1 text-sm"
                    data-testid="import-problems"
                  >
                    {validation.problems.slice(0, 30).map((p) => (
                      <li
                        key={p.line}
                        className="rounded-md bg-destructive/10 px-3 py-1.5"
                      >
                        <span className="font-medium">Fila {p.line}:</span>{" "}
                        {p.problems.join(" ")}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>

          <div className="flex flex-wrap justify-between gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setStep("upload");
                setData([]);
                setMapping(null);
              }}
            >
              Elegir otro archivo
            </Button>
            <Button
              size="lg"
              disabled={pending || !validation || validation.rows.length === 0}
              onClick={confirm}
              data-testid="import-confirm"
            >
              {pending
                ? "Cargando reservas..."
                : validation?.rows.length === 1
                  ? "Cargar 1 reserva"
                  : `Cargar ${validation?.rows.length ?? 0} reservas`}
            </Button>
          </div>
        </>
      )}

      {step === "done" && outcome?.ok && (
        <ImportResults
          outcome={outcome}
          onAgain={() => {
            setStep("upload");
            setOutcome(null);
            setData([]);
            setMapping(null);
          }}
        />
      )}
    </div>
  );
}

function ImportResults({
  outcome,
  onAgain,
}: {
  outcome: Extract<ImportOutcome, { ok: true }>;
  onAgain: () => void;
}) {
  const created = outcome.results.filter((r) => r.status === "created");
  const skipped = outcome.results.filter((r) => r.status === "skipped");
  const failed = outcome.results.filter((r) => r.status === "failed");
  return (
    <section
      className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
      data-testid="import-results"
    >
      <h2 className="font-heading text-lg font-semibold">
        {created.length === 1
          ? "Entró 1 reserva"
          : `Entraron ${created.length} reservas`}
      </h2>
      <ul className="grid gap-2 text-sm sm:grid-cols-3">
        <li
          className="rounded-lg border border-success/50 bg-success/10 px-3 py-2"
          data-testid="import-created"
        >
          <strong className="tabular-nums">{created.length}</strong> cargadas
        </li>
        <li
          className="rounded-lg border border-border px-3 py-2"
          data-testid="import-skipped"
        >
          <strong className="tabular-nums">{skipped.length}</strong> ya estaban
        </li>
        <li
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2"
          data-testid="import-failed"
        >
          <strong className="tabular-nums">
            {failed.length + outcome.invalid.length}
          </strong>{" "}
          no entraron
        </li>
      </ul>
      {(failed.length > 0 || outcome.invalid.length > 0) && (
        <div>
          <h3 className="font-medium">Las que no entraron y por qué</h3>
          <ul
            className="mt-2 space-y-1 text-sm"
            data-testid="import-failed-list"
          >
            {failed.map((r) => (
              <li
                key={`f${r.line}`}
                className="rounded-md bg-destructive/10 px-3 py-1.5"
              >
                <span className="font-medium">
                  Fila {r.line} ({r.guest}):
                </span>{" "}
                {r.message}
              </li>
            ))}
            {outcome.invalid.map((p) => (
              <li
                key={`i${p.line}`}
                className="rounded-md bg-destructive/10 px-3 py-1.5"
              >
                <span className="font-medium">Fila {p.line}:</span>{" "}
                {p.problems.join(" ")}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted-foreground">
            Corregí esas filas en la planilla y volvé a subirla: las que ya
            entraron se saltean solas si tienen referencia.
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={onAgain}>
          Importar otro archivo
        </Button>
        <Link
          href="/calendario"
          className="inline-flex h-8 items-center px-2 text-sm underline-offset-2 hover:underline"
        >
          Ver en el calendario
        </Link>
      </div>
    </section>
  );
}
