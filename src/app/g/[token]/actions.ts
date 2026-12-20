"use server";
// Acciones del conserje. Públicas: la llave es el token de la estadía, que se vuelve a validar en
// cada una, y solo valen mientras la persona está alojada.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { savePulse } from "@/domain/concierge/pulse";
import { REQUEST_KEYS } from "@/domain/concierge/settings";
import { createGuestRequest } from "@/domain/concierge/tasks";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import { notifyManager } from "@/integrations/notify-manager";
import type { FormResult } from "@/lib/desk";
import { guestStay } from "@/lib/guest-link";
import { rateLimit } from "@/lib/rate-limit";

const no = (message: string): FormResult => ({ ok: false, message });
const CLOSED =
  "Los pedidos se habilitan cuando hacés el check-in en recepción.";
const SLOW =
  "Mandaste muchos pedidos seguidos. Esperá unos minutos o escribile a recepción.";
/** Pedidos sin resolver por estadía: más que esto es un error o un abuso. */
const MAX_OPEN = 15;

const Request = z.object({
  token: z.string().max(60),
  key: z.enum(REQUEST_KEYS),
  details: z.string().max(500).default(""),
  ref: z.uuid(),
});

export async function guestRequestAction(fd: FormData): Promise<FormResult> {
  const p = Request.safeParse(Object.fromEntries(fd));
  if (!p.success) return no("Elegí qué necesitás.");
  if (!rateLimit(`guest-request:${p.data.token}`, 12, 10 * 60_000))
    return no(SLOW);
  const s = await guestStay(p.data.token);
  if (!s?.inHouse) return no(CLOSED);
  const { count, error } = await s.db
    .from("tasks")
    .select("id", { count: "exact", head: true })
    .eq("reservation_id", s.ref.reservationId)
    .eq("origin", "guest_app")
    .in("status", ["open", "in_progress"]);
  if (error) throw error;
  if ((count ?? 0) >= MAX_OPEN) return no(SLOW);
  const r = await createGuestRequest(s.db, {
    stay: s.ref,
    settings: s.property.settings,
    key: p.data.key,
    details: p.data.details,
    origin: "guest_app",
    ref: `guest:${p.data.ref}`,
  });
  if (!r) return no("Ese pedido no está disponible. Escribile a recepción.");
  revalidatePath(`/g/${p.data.token}`);
  return { ok: true, message: "Listo, ya le avisamos al equipo." };
}

const Pulse = z.object({
  token: z.string().max(60),
  score: z.coerce.number().int().min(1).max(5),
  comment: z.string().max(600).default(""),
});

export async function guestPulseAction(fd: FormData): Promise<FormResult> {
  const p = Pulse.safeParse(Object.fromEntries(fd));
  if (!p.success) return no("Elegí un número del 1 al 5.");
  if (!rateLimit(`guest-pulse:${p.data.token}`, 6, 10 * 60_000))
    return no(SLOW);
  const s = await guestStay(p.data.token);
  if (!s?.inHouse) return no("Esto se responde durante la estadía.");
  const r = await savePulse(s.db, s.ref, { ...p.data, today: s.today });
  if (r.low && !r.repeated)
    await notifyManager(s.db, {
      orgId: s.ref.orgId,
      propertyId: s.ref.propertyId,
      conversationId: null,
      guestId: s.ref.guestId,
      kind: "task",
      managerPhone: botSettingsFrom(s.property.settings).manager_phone,
      text: `Un huésped alojado${s.unitName ? ` en ${s.unitName}` : ""} puso ${p.data.score} de 5 en "¿Cómo va todo?". Acercate a ver qué pasó.`,
    });
  revalidatePath(`/g/${p.data.token}`);
  return { ok: true };
}
