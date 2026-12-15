// Sentry en el runtime Edge (proxy). Sin DSN (por ejemplo en tests) no hace nada.
import * as Sentry from "@sentry/nextjs";
import { scrubToken } from "@/lib/scrub-token";

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  enabled: Boolean(process.env.SENTRY_DSN),
  environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  tracesSampleRate: process.env.NODE_ENV === "production" ? 0.2 : 1,
  // Nunca mandamos datos personales de huéspedes ni de usuarios.
  beforeSend: scrubToken,
  beforeSendTransaction: scrubToken,
  dataCollection: { userInfo: false, cookies: false, httpBodies: [], urlQueryParams: false },
});
