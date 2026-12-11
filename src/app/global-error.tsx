"use client";
// Pantalla de último recurso cuando falla toda la app. Avisa a Sentry.
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export default function GlobalError({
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
    <html lang="es-AR">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: 32, background: "#0a0a0a", color: "#fff" }}>
        <h1 style={{ fontSize: 24 }}>Algo falló</h1>
        <p>Ya nos llegó el aviso. Probá de nuevo; si sigue pasando, escribinos.</p>
        <button
          onClick={reset}
          style={{ marginTop: 16, background: "#E8622A", color: "#fff", border: 0, padding: "10px 16px", borderRadius: 8 }}
        >
          Probar de nuevo
        </button>
      </body>
    </html>
  );
}
