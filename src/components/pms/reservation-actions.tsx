"use client";
// Acciones sobre una reserva desde su detalle: confirmar, mover (fechas o unidad), cancelar con
// motivo mostrando la política del plan, y marcar que no vino.
import { useState, useTransition } from "react";
import {
  cancelReservationAction,
  confirmReservationAction,
  markNoShowAction,
} from "@/app/(panel)/reservas/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MoveReservationForm, type UnitOption } from "./move-form";
import { attempt } from "@/lib/load-error";

type Status =
  | "tentative"
  | "confirmed"
  | "checked_in"
  | "checked_out"
  | "cancelled"
  | "no_show";

export function ReservationActions({
  reservationId,
  status,
  checkIn,
  checkOut,
  unitId,
  typeId,
  types,
  policy,
  paid,
  prepaidExtras,
  today,
}: {
  reservationId: string;
  status: Status;
  checkIn: string;
  checkOut: string;
  unitId: string | null;
  typeId: string;
  types: UnitOption[];
  policy: string | null;
  /** Lo cobrado hasta hoy y cuánto de eso son extras pagados con la seña. */
  paid: string | null;
  prepaidExtras: string | null;
  today: string;
}) {
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const [confirmNoShow, setConfirmNoShow] = useState(false);
  const [pending, start] = useTransition();
  const active =
    status === "tentative" || status === "confirmed" || status === "checked_in";

  function run(
    fn: () => Promise<{ ok: boolean; message?: string }>,
    okText: string,
  ) {
    setMessage(null);
    start(async () => {
      const r = await attempt(fn);
      setMessage(
        r.ok
          ? { ok: true, text: okText }
          : { ok: false, text: r.message ?? "No se pudo." },
      );
    });
  }

  if (!active) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="res-inactive">
        Esta reserva ya no ocupa lugar: no se puede mover ni cancelar.
      </p>
    );
  }

  const card = "space-y-3 rounded-xl border border-border bg-card p-4";
  return (
    <div className="space-y-4" data-testid="reservation-actions">
      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          data-testid={message.ok ? "action-ok" : "action-error"}
          className={
            message.ok
              ? "rounded-lg border border-success/50 bg-success/10 px-3 py-2 text-sm"
              : "rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
          }
        >
          {message.text}
        </p>
      )}

      {status === "tentative" && (
        <section className={card}>
          <h3 className="font-medium">Confirmar</h3>
          <p className="text-sm text-muted-foreground">
            Usalo cuando ya cobraste la seña o tenés una garantía.
          </p>
          <Button
            disabled={pending}
            onClick={() =>
              run(
                () => confirmReservationAction(reservationId),
                "Reserva confirmada.",
              )
            }
            data-testid="action-confirm"
          >
            Confirmar reserva
          </Button>
        </section>
      )}

      <section className={card}>
        <h3 className="font-medium">Cambiar fechas o unidad</h3>
        <MoveReservationForm
          reservationId={reservationId}
          checkIn={checkIn}
          checkOut={checkOut}
          unitId={unitId}
          typeId={typeId}
          types={types}
        />
      </section>

      {status !== "checked_in" && (
        <section className={card}>
          <h3 className="font-medium">Cancelar</h3>
          <p className="text-sm" data-testid="cancel-policy">
            <span className="font-medium">Política del plan: </span>
            {policy ??
              "Este plan no tiene política de cancelación cargada. Revisá qué se acordó con el huésped."}
          </p>
          {paid && (
            <p className="text-sm" data-testid="cancel-paid">
              Pagó {paid}
              {prepaidExtras &&
                `, con ${prepaidExtras} de extras. Los extras siguen la misma política que la seña`}
              . Si corresponde devolver, hacelo antes de cancelar desde Cuenta y
              check-in, en Devolver plata.
            </p>
          )}
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => cancelReservationAction({ reservationId, reason }),
                "Reserva cancelada. Las noches quedaron libres.",
              );
            }}
          >
            <Label htmlFor="cancel-reason">Motivo</Label>
            <textarea
              id="cancel-reason"
              required
              minLength={3}
              maxLength={300}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej. cambió de planes, se le devuelve la seña como crédito"
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
              data-testid="cancel-reason"
            />
            <Button
              type="submit"
              variant="destructive"
              disabled={pending}
              data-testid="action-cancel"
            >
              Cancelar reserva
            </Button>
          </form>
        </section>
      )}

      {status === "confirmed" && checkIn <= today && (
        <section className={card}>
          <h3 className="font-medium">No vino</h3>
          <p className="text-sm text-muted-foreground">
            Marcala si el huésped no llegó. Las noches que quedan se liberan.
          </p>
          {confirmNoShow ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="destructive"
                disabled={pending}
                onClick={() =>
                  run(
                    () => markNoShowAction(reservationId),
                    "Quedó marcada como que no vino.",
                  )
                }
                data-testid="action-no-show-confirm"
              >
                Sí, no vino
              </Button>
              <Button variant="ghost" onClick={() => setConfirmNoShow(false)}>
                Volver
              </Button>
            </div>
          ) : (
            <Button
              variant="outline"
              onClick={() => setConfirmNoShow(true)}
              data-testid="action-no-show"
            >
              Marcar que no vino
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
