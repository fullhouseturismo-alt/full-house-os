"use client";
// Conectar el alojamiento con Channex y elegir de dónde sale la disponibilidad (fuente de verdad).
// Solo lo ven el dueño, el encargado y Full House.
import Link from "next/link";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  SOURCE_OF_TRUTH_LABEL,
  type SourceOfTruth,
} from "@/domain/channels/status-view";
import { connectChannex, setSourceOfTruth } from "./channel-actions";
import { ActionNotice } from "./action-notice";
import { useAction } from "./use-action";

const SOURCES: SourceOfTruth[] = ["internal", "channex", "ical_only", "pxsol"];

export function SourceControls({
  propertyId,
  current,
  channexConnected,
  migrationReady,
}: {
  propertyId: string;
  current: SourceOfTruth;
  channexConnected: boolean;
  migrationReady: boolean;
}) {
  const uid = useId();
  const [source, setSource] = useState<SourceOfTruth>(current);
  const connect = useAction();
  const change = useAction();
  const toChannexEarly =
    source === "channex" && current !== "channex" && !migrationReady;

  return (
    <div className="space-y-4">
      {!channexConnected && (
        <div className="space-y-1.5">
          <Button
            onClick={() =>
              connect.run(
                () => connectChannex(propertyId),
                "Listo: el alojamiento quedó creado en Channex. Ahora revisá el mapeo.",
              )
            }
            disabled={connect.pending}
            data-testid="connect-channex"
          >
            {connect.pending ? "Conectando..." : "Conectar con Channex"}
          </Button>
          <ActionNotice notice={connect.notice} />
        </div>
      )}

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          change.run(
            () => setSourceOfTruth(propertyId, source),
            `Listo: la disponibilidad ahora sale de ${SOURCE_OF_TRUTH_LABEL[source]}.`,
          );
        }}
      >
        <Label htmlFor={`${uid}-source`}>
          Fuente de verdad de la disponibilidad
        </Label>
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect
            id={`${uid}-source`}
            className="min-w-0 flex-1 sm:max-w-xs"
            value={source}
            onChange={(e) => setSource(e.target.value as SourceOfTruth)}
            data-testid="source-select"
          >
            {SOURCES.map((s) => (
              <NativeSelectOption key={s} value={s}>
                {SOURCE_OF_TRUTH_LABEL[s]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Button
            type="submit"
            variant="outline"
            disabled={change.pending || source === current}
            data-testid="source-save"
          >
            {change.pending ? "Guardando..." : "Cambiar fuente"}
          </Button>
        </div>
        {toChannexEarly && (
          <p className="text-sm text-muted-foreground">
            Antes de pasar a Channex conviene terminar la{" "}
            <Link
              href="/canales/migracion"
              className="underline underline-offset-2"
            >
              lista de migración
            </Link>
            . Si queda conectado el sistema anterior, los dos se pisan la
            disponibilidad.
          </p>
        )}
        <ActionNotice notice={change.notice} />
      </form>
    </div>
  );
}
