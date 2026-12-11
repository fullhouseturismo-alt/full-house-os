"use client";
// Error dentro del panel: mensaje claro y aviso a Sentry, sin códigos técnicos.
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function PanelError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-2xl font-semibold">Algo falló al cargar esta pantalla</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Ya nos llegó el aviso. Probá de nuevo en un momento.
      </p>
      <Button className="mt-6" onClick={reset}>
        Probar de nuevo
      </Button>
    </div>
  );
}
