// Sentry en el navegador.
import * as Sentry from "@sentry/nextjs";
import { scrubToken } from "@/lib/scrub-token";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
  tracesSampleRate: process.env.NODE_ENV === "production" ? 0.2 : 1,
  beforeSend: scrubToken,
  beforeSendTransaction: scrubToken,
  dataCollection: { userInfo: false, cookies: false, httpBodies: [], urlQueryParams: false },
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
