"use client";
// Mapeo (paso 2): cada tipo de unidad y cada plan de tarifa con su id en Channex. Se puede cargar a
// mano o pedir que se cree en Channex lo que falta. En el celular cada fila es una tarjeta.
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  LOCAL_KIND_LABEL,
  type MappingRow,
  type MappingSummary,
} from "@/domain/channels/mapping-view";
import { cn } from "@/lib/utils";
import { createMissingInChannex, saveMapping } from "./channel-actions";
import { ActionNotice } from "./action-notice";
import { useAction } from "./use-action";

export function MappingTable({
  propertyId,
  summary,
  editable,
  connected,
}: {
  propertyId: string;
  summary: MappingSummary;
  editable: boolean;
  connected: boolean;
}) {
  const create = useAction();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm" data-testid="mapping-summary">
          <span className="font-semibold">
            {summary.mapped} de {summary.total}
          </span>{" "}
          mapeados.{" "}
          {summary.missing > 0
            ? `Faltan ${summary.missing}: sin mapeo, esas unidades o tarifas no llegan a las OTAs.`
            : summary.total > 0
              ? "Está todo mapeado."
              : ""}
        </p>
        {editable && (
          <div className="flex flex-col items-start gap-1 sm:items-end">
            <Button
              onClick={() =>
                create.run(
                  () => createMissingInChannex(propertyId),
                  "Listo: se crearon en Channex los que faltaban.",
                )
              }
              disabled={create.pending || !connected || summary.missing === 0}
              data-testid="mapping-create-missing"
            >
              {create.pending ? "Creando..." : "Crear lo que falta en Channex"}
            </Button>
            {!connected && (
              <p className="text-xs text-muted-foreground">
                Primero conectá el alojamiento con Channex.
              </p>
            )}
          </div>
        )}
      </div>
      <ActionNotice notice={create.notice} />

      <div className="overflow-hidden rounded-xl border border-border">
        <div
          className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_7rem_minmax(0,1.6fr)] gap-3 border-b border-border bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground md:grid"
          aria-hidden
        >
          <span>Nombre</span>
          <span>Qué es</span>
          <span>Estado</span>
          <span>Id en Channex</span>
        </div>
        <ul className="divide-y divide-border">
          {summary.rows.map((row) => (
            <MappingRowItem
              key={row.key}
              row={row}
              propertyId={propertyId}
              editable={editable}
            />
          ))}
        </ul>
      </div>
    </div>
  );
}

function MappingRowItem({
  row,
  propertyId,
  editable,
}: {
  row: MappingRow;
  propertyId: string;
  editable: boolean;
}) {
  const uid = useId();
  const [value, setValue] = useState(row.externalId ?? "");
  const save = useAction();
  const dirty = value.trim() !== (row.externalId ?? "");

  return (
    <li
      className={cn(
        "grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_7rem_minmax(0,1.6fr)] md:items-center md:gap-3",
        row.kind === "rate_plan" && "bg-muted/30",
      )}
      data-testid={`mapping-row-${row.key}`}
      data-kind={row.kind}
    >
      <span
        className={cn(
          "min-w-0 break-words",
          row.kind === "unit_type" ? "font-medium" : "md:pl-4",
        )}
      >
        {row.name}
        {row.typeName && (
          <span className="block text-xs text-muted-foreground">
            en {row.typeName}
          </span>
        )}
      </span>
      <span className="text-sm text-muted-foreground">
        {LOCAL_KIND_LABEL[row.kind]}
      </span>
      <span>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium",
            row.mapped
              ? "border-success/60 text-foreground"
              : "border-warning text-foreground",
          )}
          data-mapped={row.mapped}
        >
          <span
            aria-hidden
            className={cn(
              "size-2 rounded-full",
              row.mapped ? "bg-success" : "bg-warning",
            )}
          />
          {row.mapped ? "Mapeado" : "Falta"}
        </span>
      </span>
      {editable ? (
        <form
          className="min-w-0 space-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            save.run(
              () =>
                saveMapping({
                  propertyId,
                  kind: row.kind,
                  localId: row.localId,
                  unitTypeId: row.unitTypeId,
                  externalId: value.trim(),
                }),
              (v) => (v.saved ? "Guardado." : "Mapeo borrado."),
            );
          }}
        >
          <Label htmlFor={`${uid}-ext`} className="sr-only">
            Id en Channex de {row.name}
            {row.typeName ? ` en ${row.typeName}` : ""}
          </Label>
          <div className="flex gap-2">
            <Input
              id={`${uid}-ext`}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Pegá el id de Channex"
              className="min-w-0 flex-1 font-mono text-xs"
              autoComplete="off"
              spellCheck={false}
            />
            <Button
              type="submit"
              variant="outline"
              disabled={save.pending || !dirty}
            >
              {save.pending ? "Guardando..." : "Guardar"}
            </Button>
          </div>
          <ActionNotice notice={save.notice} />
        </form>
      ) : (
        <span className="min-w-0 font-mono text-xs break-all text-muted-foreground">
          {row.externalId ?? "Sin id"}
        </span>
      )}
    </li>
  );
}
