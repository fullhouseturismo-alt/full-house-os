"use client";
// Aviso de que una pantalla no pudo traer sus datos. "Reintentar" los vuelve a pedir a la base.
import * as Sentry from "@sentry/nextjs";
import { CloudOff } from "lucide-react";
import { useEffect, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { LOAD_ERROR } from "@/lib/load-error";

const PANEL_TEXTS = {
  title: LOAD_ERROR,
  text: "Lo que ya estaba guardado sigue ahí. Ya nos llegó el aviso de la falla.",
  retry: "Reintentar",
  loading: "Cargando...",
};

export function LoadError({
  error,
  retry,
  texts = PANEL_TEXTS,
}: {
  error: Error & { digest?: string };
  retry: () => void;
  texts?: typeof PANEL_TEXTS;
}) {
  const [pending, start] = useTransition();
  useEffect(() => {
    // Con digest la falla fue en el servidor, que ya la registró con el detalle.
    if (!error.digest) Sentry.captureException(error);
  }, [error]);

  return (
    <div
      role="alert"
      data-testid="load-error"
      className="mx-auto flex max-w-md flex-col items-center px-4 py-16 text-center"
    >
      <CloudOff className="size-8 text-muted-foreground" aria-hidden />
      <h1 className="mt-3 font-heading text-2xl font-semibold">{texts.title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {texts.text}
      </p>
      <Button
        className="mt-6"
        disabled={pending}
        onClick={() => start(() => retry())}
      >
        {pending ? texts.loading : texts.retry}
      </Button>
    </div>
  );
}
