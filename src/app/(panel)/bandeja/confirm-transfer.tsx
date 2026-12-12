"use client";
// Botón "Confirmar transferencia" para una cotización enviada sin pagar: monto (por defecto la
// seña) y una casilla de confirmación antes de registrar el pago.
import { useActionState, useState } from "react";
import { Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmTransferAction, type TransferState } from "./transfer-actions";

const initial: TransferState = { ok: false, message: null };

export function ConfirmTransfer({
  quoteId,
  defaultAmount,
  depositLabel,
}: {
  quoteId: string;
  /** Seña en formato argentino, sin símbolo (ej. 45.000). */
  defaultAmount: string;
  depositLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(
    confirmTransferAction,
    initial,
  );

  if (state.ok)
    return (
      <p
        className="mt-3 text-sm"
        role="status"
        data-testid="confirm-transfer-result"
      >
        {state.message}
      </p>
    );

  return (
    <div className="mt-3" data-testid="confirm-transfer">
      {!open ? (
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => setOpen(true)}
        >
          <Landmark /> Confirmar transferencia
        </Button>
      ) : (
        <form action={action} className="space-y-2">
          <input type="hidden" name="quoteId" value={quoteId} />
          <label className="block text-xs text-muted-foreground">
            Monto recibido (seña: {depositLabel})
            <input
              name="amount"
              defaultValue={defaultAmount}
              inputMode="decimal"
              className="mt-1 w-full rounded-lg border border-input bg-background px-2 py-1.5 text-sm"
              data-testid="confirm-transfer-amount"
            />
          </label>
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" name="confirm" required className="mt-0.5" />
            Vi el comprobante y la plata está en la cuenta.
          </label>
          <div className="flex gap-1.5">
            <Button
              type="submit"
              size="xs"
              disabled={pending}
              data-testid="confirm-transfer-submit"
            >
              {pending ? "Registrando..." : "Registrar y confirmar"}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
          </div>
          {state.message && (
            <p
              className="text-xs text-destructive"
              role="alert"
              data-testid="confirm-transfer-result"
            >
              {state.message}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
