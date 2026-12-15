"use server";
// Acciones de la sección iCal de la pantalla de canales: agregar y borrar calendarios de
// importación, crear o rotar el link de exportación de una unidad y sincronizar ahora. Solo dueño,
// encargado o Full House (canManage). Los calendarios se escriben con la sesión del usuario (RLS);
// la sincronización y el aviso a los canales usan la clave secreta, siempre filtrando por alojamiento.
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { icalExportUrl } from "@/domain/channels/ical-view";
import { syncIcalFeeds } from "@/domain/channels/ical-sync";
import { addDays } from "@/domain/booking/stay";
import { enqueueAriPush } from "@/domain/pms/inventory";
import { icalFetcher, validIcalUrl } from "@/integrations/ical";
import { appUrl } from "@/integrations/mercadopago";
import { overbookingNotices } from "@/integrations/overbooking-notices";
import { getPanelContext } from "@/lib/auth";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export type IcalActionResult<T> =
  { ok: true; value: T } | { ok: false; message: string };

const NO_PERMISSION =
  "No tenés permiso para cambiar los canales de este alojamiento.";
const INVALID = "Revisá los datos: hay algún campo inválido.";
const MAX_FEEDS_PER_UNIT = 10;

/** Alojamiento del panel con permiso de gestión, o null. */
async function managedProperty(propertyId: string) {
  const ctx = await getPanelContext();
  const prop = ctx.properties.find((p) => p.id === propertyId);
  if (!prop || !canManage(ctx, prop.orgId, prop.id)) return null;
  return prop;
}

async function unitOf(propertyId: string, unitId: string) {
  const db = await createClient();
  const { data } = await db
    .from("units")
    .select("id, unit_type_id, org_id")
    .eq("id", unitId)
    .eq("property_id", propertyId)
    .maybeSingle();
  return data;
}

const newToken = () => randomBytes(24).toString("hex");

const AddFeed = z.object({
  propertyId: z.uuid(),
  unitId: z.uuid(),
  url: z.string().trim().min(8).max(2000),
});
export type AddIcalFeedInput = z.input<typeof AddFeed>;

/** Agrega un calendario de importación a una unidad y lo lee en el momento. */
export async function addIcalFeed(
  input: AddIcalFeedInput,
): Promise<
  IcalActionResult<{ feedId: string; synced: boolean; error: string | null }>
> {
  const parsed = AddFeed.safeParse(input);
  if (!parsed.success) return { ok: false, message: INVALID };
  const prop = await managedProperty(parsed.data.propertyId);
  if (!prop) return { ok: false, message: NO_PERMISSION };
  const url = validIcalUrl(parsed.data.url);
  if (!url)
    return {
      ok: false,
      message:
        "La dirección tiene que empezar con http:// o https:// y ser de un sitio público.",
    };
  const unit = await unitOf(prop.id, parsed.data.unitId);
  if (!unit)
    return {
      ok: false,
      message: "No encontré esa unidad en este alojamiento.",
    };

  const db = await createClient();
  const { data: existing } = await db
    .from("ical_feeds")
    .select("id, url")
    .eq("unit_id", unit.id)
    .eq("direction", "import");
  if ((existing ?? []).some((f) => f.url === url))
    return {
      ok: false,
      message: "Ese calendario ya está cargado en esta unidad.",
    };
  if ((existing ?? []).length >= MAX_FEEDS_PER_UNIT)
    return {
      ok: false,
      message: `Una unidad puede tener hasta ${MAX_FEEDS_PER_UNIT} calendarios.`,
    };

  const { data: feed, error } = await db
    .from("ical_feeds")
    .insert({
      org_id: unit.org_id,
      property_id: prop.id,
      unit_id: unit.id,
      unit_type_id: unit.unit_type_id,
      direction: "import",
      url,
    })
    .select("id")
    .single();
  if (error || !feed)
    return {
      ok: false,
      message: "No se pudo guardar el calendario. Probá de nuevo.",
    };

  const service = createServiceClient();
  const [result] = await syncIcalFeeds(
    service,
    { fetchCalendar: icalFetcher(), notices: overbookingNotices(service) },
    { propertyId: prop.id, feedId: feed.id },
  );
  revalidatePath("/canales");
  return {
    ok: true,
    value: {
      feedId: feed.id,
      synced: result?.ok ?? false,
      error: result && !result.ok ? result.error : null,
    },
  };
}

const DeleteFeed = z.object({ propertyId: z.uuid(), feedId: z.uuid() });
export type DeleteIcalFeedInput = z.input<typeof DeleteFeed>;

/** Borra un calendario de importación y sus bloqueos (avisa a los canales que se liberó). */
export async function deleteIcalFeed(
  input: DeleteIcalFeedInput,
): Promise<IcalActionResult<{ releasedBlocks: number }>> {
  const parsed = DeleteFeed.safeParse(input);
  if (!parsed.success) return { ok: false, message: INVALID };
  const prop = await managedProperty(parsed.data.propertyId);
  if (!prop) return { ok: false, message: NO_PERMISSION };
  const db = await createClient();
  const { data: feed } = await db
    .from("ical_feeds")
    .select("id, org_id, direction")
    .eq("id", parsed.data.feedId)
    .eq("property_id", prop.id)
    .maybeSingle();
  if (!feed || feed.direction !== "import")
    return { ok: false, message: "No encontré ese calendario." };
  const { data: blocks } = await db
    .from("inventory_blocks")
    .select("unit_type_id, starts_on, ends_on")
    .eq("feed_id", feed.id);
  const { error } = await db
    .from("ical_feeds")
    .delete()
    .eq("id", feed.id)
    .eq("property_id", prop.id);
  if (error)
    return {
      ok: false,
      message: "No se pudo borrar el calendario. Probá de nuevo.",
    };

  // Los bloqueos se borran en cascada: esas noches vuelven a estar a la venta.
  const ranges = new Map<string, { from: string; to: string }>();
  for (const b of blocks ?? []) {
    const cur = ranges.get(b.unit_type_id);
    ranges.set(b.unit_type_id, {
      from: cur && cur.from < b.starts_on ? cur.from : b.starts_on,
      to: cur && cur.to > b.ends_on ? cur.to : b.ends_on,
    });
  }
  const service = createServiceClient();
  for (const [type, r] of ranges)
    await enqueueAriPush(
      service,
      feed.org_id,
      prop.id,
      [type],
      r.from,
      addDays(r.to, -1),
      {
        scope: "availability",
      },
    );

  // Sin calendarios de importación, la conexión iCal ya no tiene nada que leer: se da de baja para
  // que la pantalla no siga mostrando el error del calendario que se borró.
  const { count } = await service
    .from("ical_feeds")
    .select("id", { count: "exact", head: true })
    .eq("property_id", prop.id)
    .eq("direction", "import");
  if (!count)
    await service
      .from("channel_connections")
      .update({ status: "disconnected", last_error: null })
      .eq("property_id", prop.id)
      .eq("provider", "ical");
  revalidatePath("/canales");
  revalidatePath("/calendario");
  return { ok: true, value: { releasedBlocks: blocks?.length ?? 0 } };
}

const UnitInput = z.object({ propertyId: z.uuid(), unitId: z.uuid() });
export type IcalExportInput = z.input<typeof UnitInput>;

async function exportFor(
  input: IcalExportInput,
  rotate: boolean,
): Promise<IcalActionResult<{ url: string }>> {
  const parsed = UnitInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: INVALID };
  const prop = await managedProperty(parsed.data.propertyId);
  if (!prop) return { ok: false, message: NO_PERMISSION };
  const unit = await unitOf(prop.id, parsed.data.unitId);
  if (!unit)
    return {
      ok: false,
      message: "No encontré esa unidad en este alojamiento.",
    };
  const db = await createClient();
  const { data: existing } = await db
    .from("ical_feeds")
    .select("id, export_token")
    .eq("unit_id", unit.id)
    .eq("direction", "export")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  let token = existing?.export_token ?? null;
  if (existing && (rotate || !token)) {
    token = newToken();
    const { error } = await db
      .from("ical_feeds")
      .update({ export_token: token })
      .eq("id", existing.id);
    if (error)
      return {
        ok: false,
        message: "No se pudo cambiar el link. Probá de nuevo.",
      };
  } else if (!existing) {
    token = newToken();
    const { error } = await db.from("ical_feeds").insert({
      org_id: unit.org_id,
      property_id: prop.id,
      unit_id: unit.id,
      unit_type_id: unit.unit_type_id,
      direction: "export",
      export_token: token,
    });
    if (error)
      return {
        ok: false,
        message: "No se pudo crear el link. Probá de nuevo.",
      };
  }
  revalidatePath("/canales");
  return { ok: true, value: { url: icalExportUrl(appUrl(), token!) } };
}

/** Link de exportación de una unidad (lo crea si no existe). */
export async function getIcalExportUrl(
  input: IcalExportInput,
): Promise<IcalActionResult<{ url: string }>> {
  return exportFor(input, false);
}

/** Cambia el link de exportación: el viejo deja de andar al instante. Si no existía, lo crea. */
export async function rotateIcalExport(
  input: IcalExportInput,
): Promise<IcalActionResult<{ url: string }>> {
  return exportFor(input, true);
}

const SyncInput = z.object({
  propertyId: z.uuid(),
  feedId: z.uuid().optional(),
});
export type SyncIcalNowInput = z.input<typeof SyncInput>;

/** Lee ya mismo los calendarios de importación del alojamiento (o uno solo). */
export async function syncIcalNow(input: SyncIcalNowInput): Promise<
  IcalActionResult<{
    feeds: number;
    failed: number;
    changes: number;
    clashes: number;
  }>
> {
  const parsed = SyncInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: INVALID };
  const prop = await managedProperty(parsed.data.propertyId);
  if (!prop) return { ok: false, message: NO_PERMISSION };
  const service = createServiceClient();
  try {
    const results = await syncIcalFeeds(
      service,
      { fetchCalendar: icalFetcher(), notices: overbookingNotices(service) },
      { propertyId: prop.id, feedId: parsed.data.feedId },
    );
    revalidatePath("/canales");
    revalidatePath("/calendario");
    return {
      ok: true,
      value: {
        feeds: results.length,
        failed: results.filter((r) => !r.ok).length,
        changes: results.reduce(
          (n, r) => n + (r.ok ? r.inserted + r.updated + r.deleted : 0),
          0,
        ),
        clashes: results.reduce((n, r) => n + (r.ok ? r.clashes : 0), 0),
      },
    };
  } catch {
    return {
      ok: false,
      message:
        "No se pudieron leer los calendarios. Probá de nuevo en un rato.",
    };
  }
}
