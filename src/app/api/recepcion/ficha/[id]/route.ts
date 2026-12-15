// Guarda la ficha que completa recepción en el mostrador. Va por ruta y no por acción porque puede
// traer fotos. Pide sesión, permiso de mostrador y que el pedido salga de la propia app.
import { NextResponse, type NextRequest } from "next/server";
import { deskForReservation, NO_DESK } from "@/lib/desk";
import { saveRegistration } from "@/lib/save-registration";
import { createServiceClient } from "@/lib/supabase/service";

export const maxDuration = 60;

export async function POST(request: NextRequest, { params }: RouteContext<"/api/recepcion/ficha/[id]">) {
  const { id } = await params;
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host")) return NextResponse.json({ message: NO_DESK }, { status: 403 });
  const desk = await deskForReservation(id);
  if (!desk) return NextResponse.json({ message: NO_DESK }, { status: 403 });
  const db = createServiceClient();
  const { data: reservation } = await db.from("reservations").select("id, property_id, check_out").eq("id", id).single();
  const form = await request.formData().catch(() => null);
  if (!reservation || !form) return NextResponse.json({ message: "No se pudo leer el formulario." }, { status: 400 });
  const r = await saveRegistration(db, {
    reservation, settings: desk.settings, form, via: "front_desk", today: desk.today, userId: desk.userId,
  });
  return NextResponse.json(r, { status: r.ok ? 200 : 400 });
}
