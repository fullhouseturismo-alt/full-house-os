"use client";
// Pantalla de último recurso cuando falla toda la app. Avisa a Sentry.
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { LOAD_ERROR } from "@/lib/load-error";

export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="es-AR">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: 32, background: "#0a0a0a", color: "#fff" }}>
        <h1 style={{ fontSize: 24 }}>{LOAD_ERROR}</h1>
        <p>Ya nos llegó el aviso de la falla. Si sigue pasando, escribinos.</p>
        <button
          onClick={() => retry()}
          style={{ marginTop: 16, background: "#E8622A", color: "#fff", border: 0, padding: "10px 16px", borderRadius: 8 }}
        >
          Reintentar
        </button>
      </body>
    </html>
  );
}
