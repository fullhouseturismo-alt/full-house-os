// Baja con un clic que piden Gmail y Yahoo (RFC 8058): un POST da de baja sin preguntar nada. Abrir el
// link con el navegador no da de baja: muestra la página, porque los antivirus abren todos los links.
import { NextResponse, type NextRequest } from "next/server";
import { unsubscribeSend } from "@/domain/email/unsubscribe";
import { loadSend } from "@/integrations/email-public";
import { createServiceClient } from "@/lib/supabase/service";

type Ctx = { params: Promise<{ sendId: string }> };

export async function POST(_request: NextRequest, ctx: Ctx) {
  const db = createServiceClient();
  const s = await loadSend(db, (await ctx.params).sendId);
  if (!s) return new NextResponse(null, { status: 404 });
  await unsubscribeSend(db, s.send, "one_click");
  return new NextResponse(null, { status: 200 });
}

export async function GET(request: NextRequest, ctx: Ctx) {
  const { sendId } = await ctx.params;
  return NextResponse.redirect(
    new URL(`/e/${encodeURIComponent(sendId)}`, request.url),
  );
}
