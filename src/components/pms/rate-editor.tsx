"use client";
// Editor de tarifas: grilla por tipo de unidad y fecha (precio, mínima, cerrado) y dos
// formularios: aplicar a un rango con días de la semana, y copiar una temporada a otras fechas.
// Tocar una celda de la grilla precarga el formulario con ese tipo y esa fecha.
import { useId, useState, useTransition } from "react";
import { Copy, Lock } from "lucide-react";
import {
  applyRateRangeAction,
  copySeasonAction,
  type RateRangeActionInput,
} from "@/app/(panel)/tarifas/actions";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { addDays, dayRange, weekday } from "@/domain/pms/calendar";
import { BOOKING_CHANNEL } from "@/lib/labels";
import { formatMoney, parseMoneyToCents, type Currency } from "@/lib/money";
import type { Database } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/load-error";

type Channel = Database["public"]["Enums"]["booking_channel"];

export type RateCell = {
  typeId: string;
  date: string;
  priceCents: number | null;
  minNights: number | null;
  closed: boolean;
  cta: boolean;
  ctd: boolean;
};

const WD_SHORT = ["D", "L", "M", "M", "J", "V", "S"];
/** Lunes primero, como se lee en Argentina. */
const WEEK = [
  { v: 1, label: "Lun" },
  { v: 2, label: "Mar" },
  { v: 3, label: "Mié" },
  { v: 4, label: "Jue" },
  { v: 5, label: "Vie" },
  { v: 6, label: "Sáb" },
  { v: 0, label: "Dom" },
];

type Tri = "" | "si" | "no";
const tri = (v: Tri) => (v === "" ? undefined : v === "si");

function Feedback({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return (
    <p
      role={msg.ok ? "status" : "alert"}
      data-testid={msg.ok ? "rates-ok" : "rates-error"}
      className={
        msg.ok
          ? "rounded-lg border border-success/50 bg-success/10 px-3 py-2 text-sm"
          : "rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
      }
    >
      {msg.text}
    </p>
  );
}

const compactMoney = (cents: number, currency: Currency) =>
  cents >= 100_000_00
    ? `${currency === "USD" ? "US$" : "$"}${Math.round(cents / 100_000)}k`
    : formatMoney(cents, currency, { cents: "never" });

export function RateEditor({
  propertyId,
  currency,
  start,
  days,
  today,
  types,
  plans,
  planId,
  cells,
  editable,
}: {
  propertyId: string;
  currency: Currency;
  start: string;
  days: number;
  today: string;
  types: { id: string; name: string }[];
  plans: { id: string; name: string }[];
  planId: string | null;
  cells: RateCell[];
  editable: boolean;
}) {
  const uid = useId();
  const dates = dayRange(start, days);
  const [pending, startTransition] = useTransition();

  // Formulario de rango
  const [typeIds, setTypeIds] = useState<string[]>(types.map((t) => t.id));
  const [plan, setPlan] = useState(planId ?? "");
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(addDays(start, 6));
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [price, setPrice] = useState("");
  const [extraAdult, setExtraAdult] = useState("");
  const [extraChild, setExtraChild] = useState("");
  const [minNights, setMinNights] = useState("");
  const [maxNights, setMaxNights] = useState("");
  const [closed, setClosed] = useState<Tri>("");
  const [cta, setCta] = useState<Tri>("");
  const [ctd, setCtd] = useState<Tri>("");
  const [channel, setChannel] = useState<"" | Channel>("");
  const [rangeMsg, setRangeMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Copiar temporada
  const [copyFrom, setCopyFrom] = useState(start);
  const [copyTo, setCopyTo] = useState(addDays(start, 30));
  const [copyTarget, setCopyTarget] = useState(addDays(start, 364));
  const [copyPct, setCopyPct] = useState("");
  const [copyMsg, setCopyMsg] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  const cellOf = (typeId: string, date: string) =>
    cells.find((c) => c.typeId === typeId && c.date === date);

  function pick(typeId: string, date: string) {
    if (!editable) return;
    setTypeIds([typeId]);
    setFrom(date);
    setTo(date);
    setWeekdays([]);
    const c = cellOf(typeId, date);
    setPrice(
      c?.priceCents != null ? String(c.priceCents / 100).replace(".", ",") : "",
    );
    setMinNights(c?.minNights != null ? String(c.minNights) : "");
    setRangeMsg(null);
    document
      .getElementById(`${uid}-range`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
    document.getElementById(`${uid}-price`)?.focus({ preventScroll: true });
  }

  function money(v: string, label: string): number | undefined | null {
    if (!v.trim()) return undefined;
    const c = parseMoneyToCents(v);
    if (c === null || c < 0n) {
      setRangeMsg({
        ok: false,
        text: `${label} no es un monto válido. Ejemplo: 85.000`,
      });
      return null;
    }
    return Number(c);
  }

  function int(v: string): number | undefined | null {
    if (!v.trim()) return undefined;
    const n = Number.parseInt(v, 10);
    return Number.isInteger(n) && n >= 1 && n <= 365 ? n : null;
  }

  function applyRange(e: React.FormEvent) {
    e.preventDefault();
    setRangeMsg(null);
    if (typeIds.length === 0)
      return setRangeMsg({
        ok: false,
        text: "Elegí al menos un tipo de unidad.",
      });
    const priceCents = money(price, "El precio");
    const extraAdultCents = money(extraAdult, "El adicional por adulto");
    const extraChildCents = money(extraChild, "El adicional por chico");
    if (
      priceCents === null ||
      extraAdultCents === null ||
      extraChildCents === null
    )
      return;
    const min = int(minNights);
    const max = int(maxNights);
    if (min === null || max === null)
      return setRangeMsg({
        ok: false,
        text: "Las noches tienen que ser un número entre 1 y 365.",
      });
    const input: RateRangeActionInput = {
      propertyId,
      unitTypeIds: typeIds,
      ratePlanId: plan || null,
      from,
      to,
      weekdays,
      priceCents,
      extraAdultCents,
      extraChildCents,
      minNights: min,
      maxNights: max,
      closed: tri(closed),
      closedToArrival: tri(cta),
      closedToDeparture: tri(ctd),
      channel: channel || null,
    };
    startTransition(async () => {
      const r = await attempt(() => applyRateRangeAction(input));
      setRangeMsg(
        r.ok
          ? {
              ok: true,
              text: `Listo: ${r.value.dates} ${r.value.dates === 1 ? "fecha" : "fechas"} actualizadas (${r.value.rateRows} precios y ${r.value.restrictionRows} restricciones). Los canales se actualizan solos.`,
            }
          : { ok: false, text: r.message },
      );
    });
  }

  function copySeason(e: React.FormEvent) {
    e.preventDefault();
    setCopyMsg(null);
    const pct = copyPct.trim() ? Number(copyPct.replace(",", ".")) : undefined;
    if (pct !== undefined && (!Number.isFinite(pct) || pct <= -100))
      return setCopyMsg({
        ok: false,
        text: "El ajuste tiene que ser un número mayor que -100.",
      });
    startTransition(async () => {
      const r = await attempt(() =>
        copySeasonAction({
          propertyId,
          from: copyFrom,
          to: copyTo,
          targetFrom: copyTarget,
          ratePct: pct,
        }),
      );
      setCopyMsg(
        r.ok
          ? {
              ok: true,
              text: `Listo: se copiaron ${r.value.rateRows} precios y ${r.value.restrictionRows} restricciones, ${r.value.offsetDays} días más adelante.`,
            }
          : { ok: false, text: r.message },
      );
    });
  }

  const gridStyle = {
    gridTemplateColumns: `var(--label) repeat(${days}, var(--col))`,
  } as React.CSSProperties;
  const section =
    "space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5";

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          Precios cargados <ConfidenceBadge level="verified" />
        </span>
        <span>Mín.: estadía mínima en noches</span>
        <span className="flex items-center gap-1">
          <Lock className="size-3" aria-hidden /> cerrado
        </span>
        <span>CL: cerrado a llegada · CS: cerrado a salida</span>
        {editable && <span>Tocá una celda para editar esa fecha.</span>}
      </div>

      <div
        className="mt-2 overflow-x-auto rounded-xl border border-border bg-card"
        data-testid="rates-grid"
      >
        <div
          role="table"
          aria-label="Tarifas por tipo y fecha"
          className="w-max min-w-full text-xs [--col:4rem] [--label:7rem] md:[--col:4.5rem] md:[--label:10rem]"
        >
          <div
            role="row"
            className="grid border-b border-border"
            style={gridStyle}
          >
            <div
              role="columnheader"
              className="sticky left-0 z-10 border-r border-border bg-card px-2 py-1.5 font-medium text-muted-foreground"
            >
              Tipo
            </div>
            {dates.map((d) => {
              const wd = weekday(d);
              return (
                <div
                  key={d}
                  role="columnheader"
                  className={cn(
                    "flex flex-col items-center border-r border-border/60 py-1 leading-tight",
                    (wd === 0 || wd === 6) && "bg-muted/60",
                    d === today && "bg-brand/15 font-semibold",
                  )}
                >
                  <span className="text-[10px] text-muted-foreground">
                    {WD_SHORT[wd]}
                  </span>
                  <span className="tabular-nums">
                    {d.slice(8, 10)}/{d.slice(5, 7)}
                  </span>
                </div>
              );
            })}
          </div>
          {types.map((t) => (
            <div
              key={t.id}
              role="row"
              className="grid border-b border-border/70 last:border-b-0"
              style={gridStyle}
            >
              <div
                role="rowheader"
                className="sticky left-0 z-10 flex items-center border-r border-border bg-card px-2 py-2 font-medium"
                title={t.name}
              >
                <span className="line-clamp-2">{t.name}</span>
              </div>
              {dates.map((d) => {
                const c = cellOf(t.id, d);
                const label = `${t.name}, ${d.slice(8, 10)}/${d.slice(5, 7)}: ${
                  c?.priceCents != null
                    ? formatMoney(c.priceCents, currency)
                    : "sin precio"
                }${c?.minNights ? `, mínima ${c.minNights} noches` : ""}${c?.closed ? ", cerrado" : ""}`;
                const content = (
                  <>
                    <span
                      className={cn(
                        "font-medium tabular-nums",
                        c?.priceCents == null && "text-muted-foreground",
                      )}
                    >
                      {c?.priceCents != null
                        ? compactMoney(c.priceCents, currency)
                        : "Sin precio"}
                    </span>
                    <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                      {c?.minNights ? <span>Mín. {c.minNights}</span> : null}
                      {c?.closed && (
                        <Lock className="size-3 text-destructive" aria-hidden />
                      )}
                      {c?.cta && <span>CL</span>}
                      {c?.ctd && <span>CS</span>}
                    </span>
                  </>
                );
                const cls = cn(
                  "flex min-h-12 flex-col items-center justify-center gap-0.5 px-0.5 text-center",
                  c?.closed && "bg-destructive/10",
                );
                return (
                  <div
                    key={d}
                    role="cell"
                    className="border-r border-border/40"
                    data-testid={`rate-cell-${t.id}-${d}`}
                  >
                    {editable ? (
                      <button
                        type="button"
                        aria-label={`${label}. Editar`}
                        onClick={() => pick(t.id, d)}
                        className={cn(
                          cls,
                          "h-full w-full outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
                        )}
                      >
                        {content}
                      </button>
                    ) : (
                      <div aria-label={label} className={cn(cls, "h-full")}>
                        {content}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {!editable ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Solo el dueño o el encargado pueden cambiar tarifas.
        </p>
      ) : (
        <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_24rem]">
          <form
            id={`${uid}-range`}
            onSubmit={applyRange}
            className={section}
            data-testid="rate-range-form"
          >
            <h2 className="font-heading text-lg font-semibold">
              Aplicar a un rango
            </h2>
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Tipos de unidad</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
                {types.map((t) => (
                  <label
                    key={t.id}
                    className="flex items-center gap-1.5 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={typeIds.includes(t.id)}
                      onChange={(e) =>
                        setTypeIds((ids) =>
                          e.target.checked
                            ? [...ids, t.id]
                            : ids.filter((x) => x !== t.id),
                        )
                      }
                      data-testid={`rate-type-${t.id}`}
                    />
                    {t.name}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-from`}>Desde</Label>
                <Input
                  id={`${uid}-from`}
                  type="date"
                  required
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  data-testid="rate-from"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-to`}>Hasta (incluido)</Label>
                <Input
                  id={`${uid}-to`}
                  type="date"
                  required
                  min={from}
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  data-testid="rate-to"
                />
              </div>
              {plans.length > 0 && (
                <div className="col-span-2 space-y-1.5 sm:col-span-1">
                  <Label htmlFor={`${uid}-plan`}>Plan</Label>
                  <NativeSelect
                    id={`${uid}-plan`}
                    className="w-full"
                    value={plan}
                    onChange={(e) => setPlan(e.target.value)}
                  >
                    {plans.map((p) => (
                      <NativeSelectOption key={p.id} value={p.id}>
                        {p.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              )}
            </div>

            <fieldset>
              <legend className="text-sm font-medium">Días de la semana</legend>
              <p className="text-xs text-muted-foreground">
                Sin marcar ninguno: todos los días.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5" role="group">
                {WEEK.map((w) => {
                  const on = weekdays.includes(w.v);
                  return (
                    <button
                      key={w.v}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setWeekdays((ws) =>
                          on ? ws.filter((x) => x !== w.v) : [...ws, w.v],
                        )
                      }
                      className={cn(
                        "h-8 min-w-11 rounded-lg border border-border px-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                        on
                          ? "border-foreground bg-foreground text-background"
                          : "hover:bg-muted",
                      )}
                      data-testid={`rate-wd-${w.v}`}
                    >
                      {w.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="h-8 rounded-lg px-2 text-sm underline-offset-2 hover:underline"
                  onClick={() => setWeekdays([5, 6])}
                >
                  Viernes y sábado
                </button>
              </div>
            </fieldset>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="col-span-2 space-y-1.5 sm:col-span-1">
                <Label htmlFor={`${uid}-price`}>Precio por noche</Label>
                <Input
                  id={`${uid}-price`}
                  inputMode="decimal"
                  placeholder="Sin cambios"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  data-testid="rate-price"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-xa`}>Adicional adulto</Label>
                <Input
                  id={`${uid}-xa`}
                  inputMode="decimal"
                  placeholder="Sin cambios"
                  value={extraAdult}
                  onChange={(e) => setExtraAdult(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-xc`}>Adicional chico</Label>
                <Input
                  id={`${uid}-xc`}
                  inputMode="decimal"
                  placeholder="Sin cambios"
                  value={extraChild}
                  onChange={(e) => setExtraChild(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-min`}>Estadía mínima</Label>
                <Input
                  id={`${uid}-min`}
                  type="number"
                  min={1}
                  max={365}
                  placeholder="Sin cambios"
                  value={minNights}
                  onChange={(e) => setMinNights(e.target.value)}
                  data-testid="rate-min"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-max`}>Estadía máxima</Label>
                <Input
                  id={`${uid}-max`}
                  type="number"
                  min={1}
                  max={365}
                  placeholder="Sin cambios"
                  value={maxNights}
                  onChange={(e) => setMaxNights(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <TriSelect
                id={`${uid}-closed`}
                label="Venta"
                value={closed}
                onChange={setClosed}
                yes="Cerrar"
                no="Abrir"
                testId="rate-closed"
              />
              <TriSelect
                id={`${uid}-cta`}
                label="Llegadas"
                value={cta}
                onChange={setCta}
                yes="Cerrar llegadas"
                no="Abrir llegadas"
              />
              <TriSelect
                id={`${uid}-ctd`}
                label="Salidas"
                value={ctd}
                onChange={setCtd}
                yes="Cerrar salidas"
                no="Abrir salidas"
              />
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-channel`}>Restricción para</Label>
                <NativeSelect
                  id={`${uid}-channel`}
                  className="w-full"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as "" | Channel)}
                >
                  <NativeSelectOption value="">
                    Todos los canales
                  </NativeSelectOption>
                  {(Object.keys(BOOKING_CHANNEL) as Channel[]).map((c) => (
                    <NativeSelectOption key={c} value={c}>
                      Solo {BOOKING_CHANNEL[c]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Los campos vacíos no se tocan. El canal solo aplica a mínimas y
              cierres; el precio es el mismo para todos.
            </p>

            <Feedback msg={rangeMsg} />
            <Button
              type="submit"
              size="lg"
              disabled={pending}
              className="w-full sm:w-auto"
              data-testid="rate-apply"
            >
              {pending ? "Guardando..." : "Aplicar al rango"}
            </Button>
          </form>

          <form
            onSubmit={copySeason}
            className={cn(section, "h-fit")}
            data-testid="copy-season-form"
          >
            <h2 className="flex items-center gap-2 font-heading text-lg font-semibold">
              <Copy className="size-4" aria-hidden /> Copiar temporada
            </h2>
            <p className="text-sm text-muted-foreground">
              Copia precios y restricciones de un rango a otras fechas, día por
              día.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-cf`}>Desde</Label>
                <Input
                  id={`${uid}-cf`}
                  type="date"
                  required
                  value={copyFrom}
                  onChange={(e) => setCopyFrom(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-ct`}>Hasta</Label>
                <Input
                  id={`${uid}-ct`}
                  type="date"
                  required
                  min={copyFrom}
                  value={copyTo}
                  onChange={(e) => setCopyTo(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-tg`}>Pegar desde el</Label>
                <Input
                  id={`${uid}-tg`}
                  type="date"
                  required
                  value={copyTarget}
                  onChange={(e) => setCopyTarget(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${uid}-pct`}>Ajuste %</Label>
                <Input
                  id={`${uid}-pct`}
                  inputMode="decimal"
                  placeholder="Ej. 25"
                  value={copyPct}
                  onChange={(e) => setCopyPct(e.target.value)}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Para que caiga en el mismo día de la semana, pegá 364 días después
              (52 semanas).
            </p>
            <Feedback msg={copyMsg} />
            <Button
              type="submit"
              variant="outline"
              disabled={pending}
              className="w-full"
            >
              Copiar temporada
            </Button>
          </form>
        </div>
      )}
    </>
  );
}

function TriSelect({
  id,
  label,
  value,
  onChange,
  yes,
  no,
  testId,
}: {
  id: string;
  label: string;
  value: Tri;
  onChange: (v: Tri) => void;
  yes: string;
  no: string;
  testId?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect
        id={id}
        className="w-full"
        value={value}
        onChange={(e) => onChange(e.target.value as Tri)}
        data-testid={testId}
      >
        <NativeSelectOption value="">Sin cambios</NativeSelectOption>
        <NativeSelectOption value="si">{yes}</NativeSelectOption>
        <NativeSelectOption value="no">{no}</NativeSelectOption>
      </NativeSelect>
    </div>
  );
}
