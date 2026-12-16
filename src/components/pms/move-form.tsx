"use client";
// Mover una reserva con un formulario (unidad y fechas). Es el camino de celular y teclado; en el
// calendario de escritorio también se puede arrastrar. Lo valida el candado de la base.
import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { moveReservationAction } from "@/app/(panel)/reservas/actions";
import { attempt } from "@/lib/load-error";

export type UnitOption = {
  id: string;
  name: string;
  units: { id: string; name: string }[];
};

export function MoveReservationForm({
  reservationId,
  checkIn,
  checkOut,
  unitId,
  typeId,
  types,
  onDone,
}: {
  reservationId: string;
  checkIn: string;
  checkOut: string;
  unitId: string | null;
  typeId: string;
  types: UnitOption[];
  onDone?: () => void;
}) {
  const uid = useId();
  const [target, setTarget] = useState(unitId ?? `type:${typeId}`);
  const [from, setFrom] = useState(checkIn);
  const [to, setTo] = useState(checkOut);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const isType = target.startsWith("type:");
    start(async () => {
      const r = await attempt(() =>
        moveReservationAction({
          reservationId,
          checkIn: from,
          checkOut: to,
          unitId: isType ? null : target,
          unitTypeId: isType ? target.slice(5) : null,
        }),
      );
      if (r.ok) {
        setMessage({ ok: true, text: "Listo, la reserva quedó movida." });
        onDone?.();
      } else setMessage({ ok: false, text: r.message });
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3" data-testid="move-form">
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-unit`}>Unidad</Label>
        <NativeSelect
          id={`${uid}-unit`}
          className="w-full"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          data-testid="move-unit"
        >
          {types.map((t) => (
            <NativeSelectOptGroup key={t.id} label={t.name}>
              <NativeSelectOption value={`type:${t.id}`}>
                Cualquiera libre de {t.name}
              </NativeSelectOption>
              {t.units.map((u) => (
                <NativeSelectOption key={u.id} value={u.id}>
                  {u.name}
                </NativeSelectOption>
              ))}
            </NativeSelectOptGroup>
          ))}
        </NativeSelect>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-in`}>Llegada</Label>
          <Input
            id={`${uid}-in`}
            type="date"
            required
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            data-testid="move-check-in"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-out`}>Salida</Label>
          <Input
            id={`${uid}-out`}
            type="date"
            required
            min={from}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            data-testid="move-check-out"
          />
        </div>
      </div>
      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          data-testid={message.ok ? "move-ok" : "move-error"}
          className={
            message.ok
              ? "rounded-lg border border-success/50 bg-success/10 px-3 py-2 text-sm"
              : "rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
          }
        >
          {message.text}
        </p>
      )}
      <Button
        type="submit"
        className="w-full"
        disabled={pending}
        data-testid="move-submit"
      >
        {pending ? "Moviendo..." : "Mover reserva"}
      </Button>
    </form>
  );
}
