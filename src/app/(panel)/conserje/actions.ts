"use server";
// Información y pedidos del conserje. Escribe con la sesión de la persona (RLS) y solo dueño,
// encargado o Full House.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  ConciergeSettings,
  MAX_PLACES,
  Place,
  REQUEST_KEYS,
} from "@/domain/concierge/settings";
import { getPanelContext } from "@/lib/auth";
import type { FormResult } from "@/lib/desk";
import { canManage } from "@/lib/permissions";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

const no = (message: string): FormResult => ({ ok: false, message });
const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};
const Url = z.url({ protocol: /^https?$/ });
const BAD_URL = "Revisá los links: tienen que empezar con https://";

export async function saveConciergeAction(fd: FormData): Promise<FormResult> {
  const id = z.uuid().safeParse(fd.get("propertyId"));
  if (!id.success) return no("Elegí un alojamiento.");
  const ctx = await getPanelContext();
  const db = await createClient();
  const { data: p } = await db
    .from("properties")
    .select("id, org_id, settings")
    .eq("id", id.data)
    .maybeSingle();
  if (!p || !canManage(ctx, p.org_id, p.id))
    return no("Eso lo puede hacer solo el dueño o el encargado.");

  const places: Place[] = [];
  for (let i = 0; i < MAX_PLACES; i++) {
    const name = str(fd, `place-name-${i}`);
    const url = str(fd, `place-url-${i}`);
    if (!name) {
      if (url || str(fd, `place-note-${i}`))
        return no("Ponele nombre a cada recomendado.");
      continue;
    }
    if (url && !Url.safeParse(url).success) return no(BAD_URL);
    places.push(
      Place.parse({
        name: name.slice(0, 80),
        note: str(fd, `place-note-${i}`).slice(0, 200),
        url,
        kids: fd.get(`place-kids-${i}`) === "on",
      }),
    );
  }
  const mapUrl = str(fd, "map_url");
  if (mapUrl && !Url.safeParse(mapUrl).success) return no(BAD_URL);
  const requests: Record<string, { on: boolean; minutes: number }> = {};
  for (const key of REQUEST_KEYS) {
    const minutes = Number(str(fd, `min-${key}`));
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440)
      return no("El tiempo de cada pedido va de 5 a 1440 minutos.");
    requests[key] = {
      on: key === "otro" || fd.get(`on-${key}`) === "on",
      minutes,
    };
  }
  const concierge = ConciergeSettings.parse({
    wifi_name: str(fd, "wifi_name").slice(0, 80),
    wifi_password: str(fd, "wifi_password").slice(0, 80),
    map_url: mapUrl,
    directions: str(fd, "directions").slice(0, 1000),
    hours: str(fd, "hours").slice(0, 1000),
    places,
    requests,
  });
  const base = p.settings && typeof p.settings === "object" ? p.settings : {};
  const { data, error } = await db
    .from("properties")
    .update({
      settings: { ...base, concierge } as unknown as NonNullable<Json>,
    })
    .eq("id", p.id)
    .select("id");
  if (error || data.length !== 1)
    return no("No se pudo guardar. Probá de nuevo.");
  revalidatePath("/conserje");
  return {
    ok: true,
    message: "Guardado. Tus huéspedes ya lo ven en el conserje.",
  };
}
