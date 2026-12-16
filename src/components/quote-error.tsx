"use client";
// Aviso en un formulario cuando no se pudo leer el precio: no se cotiza nada y se puede reintentar.
import { Button } from "@/components/ui/button";

export const QUOTE_ERROR = "No se pudo calcular el precio, reintentá";

export function QuoteError({
  pending,
  retry,
}: {
  pending?: boolean;
  retry: () => void;
}) {
  return (
    <div
      role="alert"
      data-testid="quote-error"
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <p className="font-medium">{QUOTE_ERROR}</p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={retry}
      >
        {pending ? "Calculando..." : "Reintentar"}
      </Button>
    </div>
  );
}
