// "Ver en el navegador": el mismo email que recibió esa persona.
import { NextResponse, type NextRequest } from "next/server";
import { loadSend, sendHtml } from "@/integrations/email-public";
import { createServiceClient } from "@/lib/supabase/service";

export async function GET(
  _request: NextRequest,
  ctx: { params: Promise<{ sendId: string }> },
) {
  const s = await loadSend(createServiceClient(), (await ctx.params).sendId);
  if (!s) return new NextResponse("Este email ya no existe.", { status: 404 });
  return new NextResponse(await sendHtml(s), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
      "Content-Security-Policy":
        "default-src 'none'; img-src 'self' https: data:; style-src 'unsafe-inline'",
    },
  });
}
