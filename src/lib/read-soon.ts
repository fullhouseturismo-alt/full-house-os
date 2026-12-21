// Después de responderle a la persona, lee por tema lo que acaba de dejar escrito, así aparece en el
// mapa enseguida. Si falla, la tarea de cada 15 minutos lo vuelve a intentar.
import "server-only";
import * as Sentry from "@sentry/nextjs";
import { after } from "next/server";
import { readFeedback } from "@/ai/feedback/read";
import { createServiceClient } from "@/lib/supabase/service";

export function readSoon(p: { propertyId: string; orgId: string }): void {
  after(() =>
    readFeedback(
      createServiceClient(),
      { id: p.propertyId, orgId: p.orgId },
      { limit: 8 },
    ).catch((err: unknown) =>
      Sentry.captureException(err, { tags: { area: "satisfaccion" } }),
    ),
  );
}
