"use client";
// iCal por unidad: calendarios que se importan de otras plataformas (agregar, borrar, último
// sync y error) y el link de exportación para pegar en Airbnb, Booking u otra (copiar y rotar).
import { useId, useState } from "react";
import { Check, Copy, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  addIcalFeed,
  deleteIcalFeed,
  rotateIcalExport,
} from "./channel-actions";
import { ActionNotice } from "./action-notice";
import { useAction } from "./use-action";

export type IcalImportView = {
  id: string;
  url: string;
  lastSyncText: string;
  error: string | null;
};

export type IcalUnitView = {
  unitId: string;
  unitName: string;
  typeName: string;
  imports: IcalImportView[];
  exportUrl: string | null;
};

export function IcalPanel({
  propertyId,
  units,
  editable,
}: {
  propertyId: string;
  units: IcalUnitView[];
  editable: boolean;
}) {
  return (
    <ul className="grid gap-4 lg:grid-cols-2">
      {units.map((u) => (
        <IcalUnitCard
          key={u.unitId}
          unit={u}
          propertyId={propertyId}
          editable={editable}
        />
      ))}
    </ul>
  );
}

function IcalUnitCard({
  unit,
  propertyId,
  editable,
}: {
  unit: IcalUnitView;
  propertyId: string;
  editable: boolean;
}) {
  const uid = useId();
  const [url, setUrl] = useState("");
  const add = useAction();
  return (
    <li
      className="min-w-0 rounded-xl border border-border p-4"
      data-testid={`ical-unit-${unit.unitId}`}
    >
      <p className="font-medium break-words">{unit.unitName}</p>
      <p className="text-xs text-muted-foreground">{unit.typeName}</p>

      <h3 className="mt-4 text-sm font-semibold">
        Calendarios que se importan
      </h3>
      {unit.imports.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">
          Ninguno. Pegá abajo el link iCal que te da Airbnb, Booking u otra
          plataforma para esta unidad.
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {unit.imports.map((f) => (
            <IcalFeedItem
              key={f.id}
              feed={f}
              propertyId={propertyId}
              editable={editable}
            />
          ))}
        </ul>
      )}

      {editable && (
        <form
          className="mt-3 space-y-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            add.run(
              () =>
                addIcalFeed({
                  propertyId,
                  unitId: unit.unitId,
                  url: url.trim(),
                }),
              (v) =>
                v.synced
                  ? "Calendario agregado y leído. Se vuelve a leer cada 15 minutos."
                  : `Calendario agregado, pero no se pudo leer todavía: ${v.error ?? "probá de nuevo en un rato."}`,
              () => setUrl(""),
            );
          }}
        >
          <Label htmlFor={`${uid}-url`}>Link iCal para importar</Label>
          <div className="flex gap-2">
            <Input
              id={`${uid}-url`}
              type="url"
              inputMode="url"
              required
              placeholder="https://..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="min-w-0 flex-1"
              data-testid={`ical-add-url-${unit.unitId}`}
            />
            <Button
              type="submit"
              disabled={add.pending || !url.trim()}
              data-testid={`ical-add-${unit.unitId}`}
            >
              {add.pending ? "Agregando..." : "Agregar"}
            </Button>
          </div>
          <ActionNotice notice={add.notice} />
        </form>
      )}

      <ExportUrl unit={unit} propertyId={propertyId} editable={editable} />
    </li>
  );
}

function IcalFeedItem({
  feed,
  propertyId,
  editable,
}: {
  feed: IcalImportView;
  propertyId: string;
  editable: boolean;
}) {
  const del = useAction();
  return (
    <li
      className="rounded-lg bg-muted/50 px-3 py-2"
      data-testid={`ical-feed-${feed.id}`}
    >
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 font-mono text-xs break-all">{feed.url}</p>
        {editable && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Borrar este calendario"
            disabled={del.pending}
            onClick={() => {
              if (
                !window.confirm(
                  "¿Borrar este calendario? Se dejan de leer sus reservas y se liberan sus bloqueos.",
                )
              )
                return;
              del.run(
                () => deleteIcalFeed({ propertyId, feedId: feed.id }),
                "Calendario borrado.",
              );
            }}
            data-testid={`ical-delete-${feed.id}`}
          >
            <Trash2 aria-hidden />
          </Button>
        )}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Última lectura: {feed.lastSyncText}
      </p>
      {feed.error && (
        <p className="mt-1 text-xs text-destructive">{feed.error}</p>
      )}
      <ActionNotice notice={del.notice} className="text-xs" />
    </li>
  );
}

function ExportUrl({
  unit,
  propertyId,
  editable,
}: {
  unit: IcalUnitView;
  propertyId: string;
  editable: boolean;
}) {
  const uid = useId();
  const [url, setUrl] = useState(unit.exportUrl);
  const [copied, setCopied] = useState(false);
  const rotate = useAction();

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      rotate.setNotice({
        kind: "error",
        text: "No se pudo copiar. Seleccioná el link y copialo a mano.",
      });
    }
  }

  return (
    <div className="mt-4 space-y-1.5 border-t border-border pt-3">
      <Label htmlFor={`${uid}-export`}>Link para exportar esta unidad</Label>
      <p className="text-xs text-muted-foreground">
        Pegalo en la otra plataforma para que vea lo que se vende acá.
      </p>
      {url ? (
        <div className="flex gap-2">
          <Input
            id={`${uid}-export`}
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 font-mono text-xs"
            data-testid="ical-export-url"
          />
          <Button
            variant="outline"
            onClick={copy}
            aria-label="Copiar link de exportación"
          >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? "Copiado" : "Copiar"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground" id={`${uid}-export`}>
          Todavía no tiene link. Tocá Crear link.
        </p>
      )}
      {editable && (
        <Button
          variant="ghost"
          size="sm"
          disabled={rotate.pending}
          onClick={() => {
            if (
              url &&
              !window.confirm(
                "El link viejo deja de andar y vas a tener que pegar el nuevo en cada plataforma. ¿Seguimos?",
              )
            )
              return;
            rotate.run(
              () => rotateIcalExport({ propertyId, unitId: unit.unitId }),
              url
                ? "Link nuevo listo. Pegalo en cada plataforma."
                : "Link creado.",
              (v) => setUrl(v.url),
            );
          }}
          data-testid={`ical-rotate-${unit.unitId}`}
        >
          {rotate.pending
            ? "Generando..."
            : url
              ? "Cambiar link"
              : "Crear link"}
        </Button>
      )}
      <ActionNotice notice={rotate.notice} className="text-xs" />
    </div>
  );
}
