// Clic en un botón de un email: lo anota y lleva a la web de reservas, al WhatsApp o a donde puso el
// hotel. Si no se puede anotar, el huésped igual llega.
import * as Sentry from "@sentry/nextjs";
import { NextResponse, type NextRequest } from "next/server";
import {
  clickTarget,
  loadSend,
  registerClick,
} from "@/integrations/email-public";
import { createServiceClient } from "@/lib/supabase/service";

export async function GET(
  _request: NextRequest,
  ctx: { params: Promise<{ sendId: string; index: string }> },
) {
  const { sendId, index } = await ctx.params;
  const db = createServiceClient();
  const s = /^\d{1,2}$/.test(index) ? await loadSend(db, sendId) : null;
  const url = s && clickTarget(s, Number(index));
  if (!s || !url)
    return new NextResponse("Este link ya no existe.", { status: 404 });
  try {
    await registerClick(db, s, Number(index), url);
  } catch (err) {
    Sentry.captureException(err, { tags: { area: "email" } });
  }
  return NextResponse.redirect(url, {
    status: 302,
    headers: { "Cache-Control": "no-store" },
  });
}
