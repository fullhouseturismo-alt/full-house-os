// Error de prueba para verificar que Sentry recibe avisos. Solo para administradores de Full House.
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST() {
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc("is_agency_member", { roles: ["agency_admin"] });
  if (!isAdmin) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

  const eventId = Sentry.captureException(
    new Error("Error de prueba de Full House OS (se puede ignorar)"),
  );
  await Sentry.flush(5000);
  return NextResponse.json({ ok: true, eventId });
}
