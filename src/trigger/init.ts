// Se carga solo antes de cada tarea en segundo plano: enciende Sentry ahí (en la app lo hace
// src/instrumentation.ts) y espera a que los avisos salgan antes de que la tarea termine.
import * as Sentry from "@sentry/nextjs";
import { tasks } from "@trigger.dev/sdk";
import { scrubToken } from "@/lib/scrub-token";
import { isProvoked } from "@/lib/supabase/strict-reads";

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  enabled: Boolean(process.env.SENTRY_DSN),
  defaultIntegrations: false,
  environment:
    process.env.NODE_ENV === "production" ? "production" : "development",
  // Nunca mandamos datos personales de huéspedes ni de usuarios.
  beforeSend: (event, hint) =>
    isProvoked(hint.originalException) ? null : scrubToken(event),
});

// Solo el nombre de la tarea: los datos con los que corrió pueden tener información de huéspedes.
tasks.onFailure(({ error, ctx }) => {
  Sentry.captureException(error, {
    tags: { area: "tarea", tarea: ctx.task.id },
  });
});

tasks.onComplete(async () => {
  await Sentry.flush(2000);
});
