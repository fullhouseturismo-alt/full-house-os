"use client";
// Calendario tipo rack: unidades en filas (agrupadas por tipo), días en columnas, reservas como
// barras. Arrastrar una barra a otra celda la mueve de unidad o de fecha; si el candado la
// rechaza, la barra vuelve a su lugar y se ve el motivo. Tocar una barra abre el detalle con un
// formulario para moverla (camino de celular y teclado).
import { useOptimistic, useRef, useState, useTransition } from "react";
import { Lock, Wrench } from "lucide-react";
import { moveReservationAction } from "@/app/(panel)/reservas/actions";
import { removeBlockAction } from "@/app/(panel)/calendario/actions";
import { ButtonLink } from "@/components/button-link";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { BLOCK_SOURCE_LABEL } from "@/domain/pms/block-kinds";
import {
  barLayout,
  datesAfterDrop,
  dayRange,
  diffDays,
  weekday,
} from "@/domain/pms/calendar";
import { BOOKING_CHANNEL, RESERVATION_STATUS } from "@/lib/labels";
import { formatMoney, type Currency } from "@/lib/money";
import type { Database } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import { BlockForm } from "./block-form";
import { MoveReservationForm, type UnitOption } from "./move-form";
import { CHANNEL_SHORT, isOtaChannel, STATUS_BAR } from "./reservation-style";
import { attempt } from "@/lib/load-error";

type Status = Database["public"]["Enums"]["reservation_status"];
type Channel = Database["public"]["Enums"]["booking_channel"];

export type RackType = UnitOption;

export type RackBar = {
  id: string;
  unitId: string | null;
  typeId: string;
  checkIn: string;
  checkOut: string;
  status: Status;
  channel: Channel;
  guest: string;
  adults: number;
  children: number;
  totalCents: number;
  currency: Currency;
};

export type RackBlock = {
  id: string;
  unitId: string;
  startsOn: string;
  endsOn: string;
  source: string;
  reason: string | null;
  /** Fecha guardada en la web mientras pagan: hasta cuándo. */
  heldUntil: string | null;
  removable: boolean;
};

const WEEKDAY = ["D", "L", "M", "M", "J", "V", "S"];

const shortDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Reparte reservas sin unidad en carriles para que no se pisen en la misma fila. */
function lanes(bars: RackBar[]): RackBar[][] {
  const out: RackBar[][] = [];
  for (const b of [...bars].sort((a, c) =>
    a.checkIn.localeCompare(c.checkIn),
  )) {
    const lane = out.find((l) => l[l.length - 1].checkOut <= b.checkIn);
    if (lane) lane.push(b);
    else out.push([b]);
  }
  return out;
}

type Drag = { id: string; grabOffset: number };
type Row = {
  key: string;
  label: string;
  unitId: string | null;
  typeId: string;
  bars: RackBar[];
  blocks: RackBlock[];
};

export function Rack({
  start,
  days,
  today,
  types,
  allTypes,
  bars,
  blocks,
}: {
  start: string;
  days: number;
  today: string;
  types: RackType[];
  allTypes: RackType[];
  bars: RackBar[];
  blocks: RackBlock[];
}) {
  const dates = dayRange(start, days);
  const [optimistic, applyMove] = useOptimistic(
    bars,
    (
      state,
      m: {
        id: string;
        unitId: string | null;
        typeId: string;
        checkIn: string;
        checkOut: string;
      },
    ) => state.map((b) => (b.id === m.id ? { ...b, ...m } : b)),
  );
  const [, startTransition] = useTransition();
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<RackBar | null>(null);
  const [selectedBlock, setSelectedBlock] = useState<RackBlock | null>(null);
  const [blockAt, setBlockAt] = useState<{
    unitId?: string;
    date: string;
  } | null>(null);
  const [blockError, setBlockError] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const rows: Row[] = types.flatMap((t) => {
    const unitRows: Row[] = t.units.map((u) => ({
      key: u.id,
      label: u.name,
      unitId: u.id,
      typeId: t.id,
      bars: optimistic.filter((b) => b.unitId === u.id),
      blocks: blocks.filter((b) => b.unitId === u.id),
    }));
    const unassigned = lanes(
      optimistic.filter((b) => b.unitId === null && b.typeId === t.id),
    ).map((lane, i) => ({
      key: `${t.id}-sin-${i}`,
      label: "Sin asignar",
      unitId: null,
      typeId: t.id,
      bars: lane,
      blocks: [],
    }));
    return [
      {
        key: `type-${t.id}`,
        label: t.name,
        unitId: null,
        typeId: t.id,
        bars: [],
        blocks: [],
      },
      ...unitRows,
      ...unassigned,
    ];
  });

  function colWidth(): number {
    const cell = gridRef.current?.querySelector<HTMLElement>("[data-day]");
    return cell?.getBoundingClientRect().width ?? 40;
  }

  function drop(row: Row, date: string) {
    setOver(null);
    const current = drag;
    setDrag(null);
    if (!current) return;
    const bar = optimistic.find((b) => b.id === current.id);
    if (!bar) return;
    const next = datesAfterDrop(
      bar.checkIn,
      bar.checkOut,
      current.grabOffset,
      date,
    );
    const sameUnit = row.unitId === bar.unitId && row.typeId === bar.typeId;
    if (sameUnit && next.checkIn === bar.checkIn) return;
    setError(null);
    setNotice(null);
    startTransition(async () => {
      applyMove({
        id: bar.id,
        unitId: row.unitId,
        typeId: row.typeId,
        ...next,
      });
      const r = await attempt(() =>
        moveReservationAction({
          reservationId: bar.id,
          checkIn: next.checkIn,
          checkOut: next.checkOut,
          unitId: row.unitId,
          unitTypeId: row.unitId ? null : row.typeId,
        }),
      );
      if (!r.ok)
        setError(`No se movió la reserva de ${bar.guest}. ${r.message}`);
    });
  }

  const style = {
    gridTemplateColumns: `var(--label) repeat(${days}, var(--col))`,
  } as React.CSSProperties;

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <Legend />
        <Button
          variant="outline"
          onClick={() => {
            setBlockError(null);
            setBlockAt({ date: today >= start ? today : start });
          }}
          data-testid="calendar-new-block"
        >
          <Wrench /> Bloquear unidad
        </Button>
      </div>

      {error && (
        <p
          role="alert"
          data-testid="rack-error"
          className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm"
        >
          {error}
        </p>
      )}

      {notice && !error && (
        <p
          role="status"
          data-testid="move-ok"
          className="mt-3 rounded-lg border border-brand/40 bg-brand/10 px-4 py-2 text-sm"
        >
          {notice}
        </p>
      )}

      <div
        className="mt-3 overflow-x-auto rounded-xl border border-border bg-card"
        data-testid="rack"
      >
        <div
          ref={gridRef}
          role="table"
          aria-label={`Calendario del ${shortDate(dates[0])} al ${shortDate(dates[dates.length - 1])}`}
          className="w-max min-w-full text-xs [--col:2.5rem] [--label:6.5rem] md:[--col:2.75rem] md:[--label:10rem]"
        >
          <div
            role="row"
            className="sticky top-0 z-20 grid border-b border-border bg-card"
            style={style}
          >
            <div
              role="columnheader"
              className="sticky left-0 z-20 border-r border-border bg-card px-2 py-1.5 font-medium text-muted-foreground"
            >
              Unidad
            </div>
            {dates.map((d) => {
              const wd = weekday(d);
              return (
                <div
                  key={d}
                  role="columnheader"
                  data-day={d}
                  aria-label={d}
                  className={cn(
                    "flex flex-col items-center border-r border-border/60 py-1 leading-tight",
                    (wd === 0 || wd === 6) && "bg-muted/60",
                    d === today && "bg-brand/15 font-semibold text-foreground",
                  )}
                >
                  <span className="text-[10px] text-muted-foreground">
                    {WEEKDAY[wd]}
                  </span>
                  <span
                    className={cn("tabular-nums", d === today && "text-brand")}
                  >
                    {d.slice(8, 10)}
                  </span>
                </div>
              );
            })}
          </div>

          {rows.map((row) => {
            if (row.key.startsWith("type-")) {
              return (
                <div
                  key={row.key}
                  role="row"
                  className="border-b border-border bg-muted/50 px-2 py-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase"
                >
                  <span role="rowheader" className="sticky left-2">
                    {row.label}
                  </span>
                </div>
              );
            }
            return (
              <div
                key={row.key}
                role="row"
                className="relative grid h-11 border-b border-border/70 last:border-b-0"
                style={style}
                data-testid={
                  row.unitId
                    ? `rack-row-${row.unitId}`
                    : `rack-row-unassigned-${row.typeId}`
                }
              >
                <div
                  role="rowheader"
                  className={cn(
                    "sticky left-0 z-10 flex items-center truncate border-r border-border bg-card px-2 font-medium",
                    !row.unitId && "text-muted-foreground italic",
                  )}
                  title={row.label}
                >
                  {row.label}
                </div>
                {dates.map((d) => {
                  const key = `${row.key}:${d}`;
                  const wd = weekday(d);
                  return (
                    <div
                      key={d}
                      role="cell"
                      aria-label={`${row.label}, ${shortDate(d)}`}
                      data-testid={
                        row.unitId
                          ? `cell-${row.unitId}-${d}`
                          : `cell-unassigned-${row.typeId}-${d}`
                      }
                      onDragOver={(e) => {
                        if (!drag) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (over !== key) setOver(key);
                      }}
                      onDragLeave={() => setOver((o) => (o === key ? null : o))}
                      onDrop={(e) => {
                        e.preventDefault();
                        drop(row, d);
                      }}
                      className={cn(
                        "border-r border-border/40",
                        (wd === 0 || wd === 6) && "bg-muted/40",
                        d === today && "bg-brand/5",
                        over === key && "bg-brand/20",
                      )}
                    />
                  );
                })}

                {row.blocks.map((b) => {
                  const l = barLayout(b.startsOn, b.endsOn, start, days);
                  if (!l) return null;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      data-testid={`block-bar-${b.id}`}
                      onClick={() => {
                        setBlockError(null);
                        setSelectedBlock(b);
                      }}
                      aria-label={`${BLOCK_SOURCE_LABEL[b.source] ?? "Bloqueo"} en ${row.label} del ${shortDate(b.startsOn)} al ${shortDate(b.endsOn)}${b.reason ? `: ${b.reason}` : ""}`}
                      className={cn(
                        drag && "pointer-events-none",
                        "absolute top-1.5 bottom-1.5 z-[5] flex items-center gap-1 overflow-hidden rounded-md border border-foreground/30 bg-[repeating-linear-gradient(135deg,var(--muted)_0_6px,var(--border)_6px_12px)] px-1.5 text-left text-[11px] text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      )}
                      style={position(l)}
                    >
                      <Wrench className="size-3 shrink-0" aria-hidden />
                      <span className="truncate">
                        {b.reason || BLOCK_SOURCE_LABEL[b.source] || "Bloqueo"}
                      </span>
                    </button>
                  );
                })}

                {row.bars.map((b) => {
                  const l = barLayout(b.checkIn, b.checkOut, start, days);
                  if (!l) return null;
                  const short = CHANNEL_SHORT[b.channel];
                  const ota = isOtaChannel(b.channel);
                  const nights = diffDays(b.checkIn, b.checkOut);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      draggable={b.status !== "checked_out"}
                      data-testid={`res-bar-${b.id}`}
                      data-status={b.status}
                      data-channel={b.channel}
                      onDragStart={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const col = colWidth();
                        const visibleOffset = l.cutStart
                          ? diffDays(b.checkIn, start)
                          : 0;
                        const inside = Math.floor(
                          (e.clientX - rect.left) / col +
                            (l.cutStart ? 0 : 0.5),
                        );
                        setDrag({
                          id: b.id,
                          grabOffset: Math.max(0, visibleOffset + inside),
                        });
                        e.dataTransfer.setData("text/plain", b.id);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragEnd={() => {
                        setDrag(null);
                        setOver(null);
                      }}
                      onClick={() => setSelected(b)}
                      aria-label={`${b.guest}, ${row.label}, del ${shortDate(b.checkIn)} al ${shortDate(b.checkOut)}, ${nights} ${nights === 1 ? "noche" : "noches"}, ${RESERVATION_STATUS[b.status]}, ${BOOKING_CHANNEL[b.channel]}`}
                      title={`${b.guest} · ${RESERVATION_STATUS[b.status]} · ${BOOKING_CHANNEL[b.channel]}`}
                      className={cn(
                        "absolute top-1.5 bottom-1.5 z-[6] flex items-center gap-1 overflow-hidden rounded-md px-1.5 text-left text-[11px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/60",
                        b.status !== "checked_out" &&
                          "cursor-grab active:cursor-grabbing",
                        STATUS_BAR[b.status],
                        l.cutStart && "rounded-l-none",
                        l.cutEnd && "rounded-r-none",
                        drag && "pointer-events-none",
                        drag?.id === b.id && "opacity-50",
                      )}
                      style={position(l)}
                    >
                      {ota && short && (
                        <span
                          className="shrink-0 rounded-sm bg-background/80 px-1 text-[9px] font-bold text-foreground ring-1 ring-foreground/30"
                          aria-hidden
                        >
                          {short}
                        </span>
                      )}
                      <span className="truncate">{b.guest}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <Sheet
        open={selected !== null}
        onOpenChange={(o) => !o && setSelected(null)}
      >
        <SheetContent
          className="w-full overflow-y-auto p-5 sm:max-w-md"
          data-testid="bar-detail"
        >
          {selected && (
            <>
              <SheetHeader className="p-0 pr-8">
                <SheetTitle className="font-heading text-xl">
                  {selected.guest}
                </SheetTitle>
                <SheetDescription>
                  {shortDate(selected.checkIn)} al{" "}
                  {shortDate(selected.checkOut)} ·{" "}
                  {diffDays(selected.checkIn, selected.checkOut)} noches ·{" "}
                  {selected.adults}{" "}
                  {selected.adults === 1 ? "adulto" : "adultos"}
                  {selected.children > 0 &&
                    ` y ${selected.children} ${selected.children === 1 ? "chico" : "chicos"}`}
                </SheetDescription>
              </SheetHeader>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Estado</dt>
                  <dd>{RESERVATION_STATUS[selected.status]}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Canal</dt>
                  <dd>{BOOKING_CHANNEL[selected.channel]}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                    Total <ConfidenceBadge level="verified" />
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {formatMoney(selected.totalCents, selected.currency)}
                  </dd>
                </div>
              </dl>
              <ButtonLink
                href={`/reservas/${selected.id}`}
                variant="outline"
                className="w-full"
                data-testid="bar-detail-open"
              >
                Ver reserva completa
              </ButtonLink>
              {selected.status !== "checked_out" ? (
                <section
                  aria-labelledby="move-title"
                  className="border-t border-border pt-4"
                >
                  <h3 id="move-title" className="mb-3 font-medium">
                    Mover reserva
                  </h3>
                  <MoveReservationForm
                    key={selected.id}
                    reservationId={selected.id}
                    checkIn={selected.checkIn}
                    checkOut={selected.checkOut}
                    unitId={selected.unitId}
                    typeId={selected.typeId}
                    types={allTypes}
                    onDone={() => {
                      setSelected(null);
                      setNotice("Listo, la reserva quedó movida.");
                    }}
                  />
                </section>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Esta estadía ya terminó: no se puede mover.
                </p>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>

      <Sheet
        open={selectedBlock !== null}
        onOpenChange={(o) => !o && setSelectedBlock(null)}
      >
        <SheetContent
          className="w-full p-5 sm:max-w-md"
          data-testid="block-detail"
        >
          {selectedBlock && (
            <>
              <SheetHeader className="p-0 pr-8">
                <SheetTitle className="font-heading text-xl">
                  {BLOCK_SOURCE_LABEL[selectedBlock.source] ?? "Bloqueo"}
                </SheetTitle>
                <SheetDescription>
                  {selectedBlock.heldUntil
                    ? `Del ${shortDate(selectedBlock.startsOn)} al ${shortDate(selectedBlock.endsOn)}.`
                    : `Del ${shortDate(selectedBlock.startsOn)}. Vuelve a estar disponible el ${shortDate(selectedBlock.endsOn)}.`}
                </SheetDescription>
              </SheetHeader>
              {selectedBlock.reason && (
                <p className="text-sm">{selectedBlock.reason}</p>
              )}
              {blockError && (
                <p
                  role="alert"
                  className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
                >
                  {blockError}
                </p>
              )}
              {selectedBlock.heldUntil ? (
                <p className="text-sm">
                  Una persona está pagando la seña en tu web de reservas. Si no
                  paga, la fecha se libera sola el {selectedBlock.heldUntil}.
                </p>
              ) : selectedBlock.removable ? (
                <Button
                  variant="destructive"
                  data-testid="block-remove"
                  onClick={() => {
                    const id = selectedBlock.id;
                    startTransition(async () => {
                      const r = await attempt(() => removeBlockAction(id));
                      if (r.ok) setSelectedBlock(null);
                      else setBlockError(r.message);
                    });
                  }}
                >
                  Sacar bloqueo
                </Button>
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Lock className="size-4" /> Este bloqueo viene de otro sistema
                  y se saca desde ahí.
                </p>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>

      <Sheet
        open={blockAt !== null}
        onOpenChange={(o) => !o && setBlockAt(null)}
      >
        <SheetContent className="w-full overflow-y-auto p-5 sm:max-w-md">
          <SheetHeader className="p-0 pr-8">
            <SheetTitle className="font-heading text-xl">
              Bloquear unidad
            </SheetTitle>
            <SheetDescription>
              La unidad deja de venderse en todos los canales esas noches.
            </SheetDescription>
          </SheetHeader>
          {blockAt && (
            <BlockForm
              types={allTypes}
              unitId={blockAt.unitId}
              startsOn={blockAt.date}
              onDone={() => setBlockAt(null)}
            />
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

function position(l: {
  start: number;
  span: number;
  cutStart: boolean;
  cutEnd: boolean;
}) {
  const x0 = l.cutStart ? l.start : l.start + 0.5;
  const x1 = l.cutEnd ? l.start + l.span : l.start + l.span + 0.5;
  return {
    left: `calc(var(--label) + var(--col) * ${x0} + 1px)`,
    width: `calc(var(--col) * ${x1 - x0} - 2px)`,
  };
}

function Legend() {
  const items: { label: string; className: string }[] = [
    { label: "Sin seña", className: STATUS_BAR.tentative },
    { label: "Confirmada", className: STATUS_BAR.confirmed },
    { label: "Alojado", className: STATUS_BAR.checked_in },
    { label: "Se fue", className: STATUS_BAR.checked_out },
  ];
  return (
    <ul
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
      aria-label="Referencias"
    >
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span
            className={cn("inline-block h-3 w-5 rounded-sm", i.className)}
            aria-hidden
          />
          {i.label}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span
          className="rounded-sm bg-background px-1 text-[9px] font-bold text-foreground ring-1 ring-foreground/30"
          aria-hidden
        >
          B
        </span>
        OTA (B Booking, A Airbnb). Sin sigla: directa
      </li>
      <li className="flex items-center gap-1.5">
        <Wrench className="size-3" aria-hidden /> Bloqueo
      </li>
    </ul>
  );
}
