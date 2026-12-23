"use server";
// Acciones de la puesta en marcha: ficha, web del hotel, tipos de unidad, unidades y planes. Escriben
// con la sesión de la persona (RLS) y solo dueño, encargado o Full House.
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { addDays } from "@/domain/pms/calendar";
import { enqueueAriPush } from "@/domain/pms/inventory";
import { cleanDomain } from "@/domain/setup/steps";
import { getPanelContext, PROPERTY_COOKIE } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { canManage } from "@/lib/permissions";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

const no = (message: string): FormResult => ({ ok: false, message });
const FAILED = "No se pudo guardar. Probá de nuevo.";

async function manageable(propertyId: unknown) {
  const ctx = await getPanelContext();
  const p = ctx.properties.find((x) => x.id === propertyId);
  if (!p || !canManage(ctx, p.orgId, p.id)) return null;
  return { p, db: await createClient() };
}

function refresh() {
  revalidatePath("/alojamientos", "layout");
  revalidatePath("/tarifas");
  revalidatePath("/calendario");
}

/** Elige un alojamiento y abre su puesta en marcha. */
export async function openSetupAction(fd: FormData): Promise<void> {
  const ctx = await getPanelContext();
  const p = ctx.properties.find((x) => x.id === fd.get("propertyId"));
  if (!p) redirect("/alojamientos");
  (await cookies()).set(PROPERTY_COOKIE, p.id, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/", "layout");
  redirect("/alojamientos/puesta-en-marcha");
}

const Profile = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum([
    "hotel",
    "cabins",
    "apart_hotel",
    "boutique",
    "hostel",
    "other",
  ]),
  city: z.string().trim().min(2).max(80),
  province: z.string().trim().min(2).max(80),
});

export async function saveProfileAction(fd: FormData): Promise<FormResult> {
  const o = await manageable(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const v = Profile.safeParse(Object.fromEntries(fd));
  if (!v.success) return no("Completá nombre, ciudad y provincia.");
  const { data, error } = await o.db
    .from("properties")
    .update(v.data)
    .eq("id", o.p.id)
    .select("id");
  if (error || !data.length) return no(FAILED);
  revalidatePath("/", "layout");
  return { ok: true, message: "Guardado." };
}

export async function saveDomainsAction(fd: FormData): Promise<FormResult> {
  const o = await manageable(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const raw = String(fd.get("domains") ?? "")
    .split(/[\s,]+/)
    .filter(Boolean);
  if (raw.length > 5) return no("Podés cargar hasta 5 direcciones.");
  const domains = raw.map(cleanDomain);
  const bad = raw.find((_, i) => !domains[i]);
  if (bad)
    return no(`"${bad.slice(0, 60)}" no parece una web. Ejemplo: mihotel.com`);
  const { data: row, error: readError } = await o.db
    .from("properties")
    .select("settings")
    .eq("id", o.p.id)
    .single();
  if (readError) return no(FAILED);
  const { data, error } = await o.db
    .from("properties")
    .update({
      settings: {
        ...(row.settings as Record<string, Json>),
        tracking_domains: [...new Set(domains)] as string[],
      },
    })
    .eq("id", o.p.id)
    .select("id");
  if (error || !data.length) return no(FAILED);
  refresh();
  return { ok: true, message: "Guardado." };
}

const TypeForm = z
  .object({
    id: z.uuid().optional(),
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(600).default(""),
    max_adults: z.coerce.number().int().min(1).max(30),
    max_children: z.coerce.number().int().min(0).max(20),
    max_occupancy: z.coerce.number().int().min(1).max(40),
    amenities: z.string().max(600).default(""),
  })
  .refine((t) => t.max_occupancy >= t.max_adults)
  .refine((t) => t.max_occupancy <= t.max_adults + t.max_children);

/** Crea o cambia un tipo de unidad. Al crearlo arma también sus unidades y, si falta, el primer plan. */
export async function saveUnitTypeAction(fd: FormData): Promise<FormResult> {
  const o = await manageable(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const v = TypeForm.safeParse({
    ...Object.fromEntries(fd),
    id: fd.get("id") || undefined,
  });
  if (!v.success)
    return no(
      "Revisá nombre y capacidad: el total tiene que ser al menos los adultos y como mucho adultos más chicos.",
    );
  const { id, amenities, description, ...rest } = v.data;
  const fields = {
    ...rest,
    description: description || null,
    amenities: amenities
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean)
      .slice(0, 20),
  };
  const base = { org_id: o.p.orgId, property_id: o.p.id };
  if (id) {
    const { data, error } = await o.db
      .from("unit_types")
      .update(fields)
      .eq("id", id)
      .eq("property_id", o.p.id)
      .select("id");
    if (error || !data.length) return no(FAILED);
    refresh();
    return { ok: true, message: "Guardado." };
  }
  const how = z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .safeParse(fd.get("count"));
  if (!how.success) return no("Decime cuántas hay de ese tipo, de 1 a 100.");
  const { data: same } = await o.db
    .from("unit_types")
    .select("id")
    .eq("property_id", o.p.id)
    .ilike("name", rest.name.replace(/[%_\\]/g, "\\$&"))
    .limit(1);
  if (same?.length) return no("Ya hay un tipo de unidad con ese nombre.");
  const { data: type, error } = await o.db
    .from("unit_types")
    .insert({ ...base, ...fields })
    .select("id")
    .single();
  if (error) return no(FAILED);
  const { error: unitsError } = await o.db.from("units").insert(
    Array.from({ length: how.data }, (_, i) => ({
      ...base,
      unit_type_id: type.id,
      name: how.data === 1 ? rest.name : `${rest.name} ${i + 1}`,
    })),
  );
  if (unitsError) {
    // Un tipo sin unidades confunde: o queda todo, o nada.
    await o.db.from("unit_types").delete().eq("id", type.id);
    return no(FAILED);
  }
  const { count, error: planError } = await o.db
    .from("rate_plans")
    .select("id", { count: "exact", head: true })
    .eq("property_id", o.p.id);
  if (!planError && !count)
    await o.db.from("rate_plans").insert({ ...base, name: "Tarifa estándar" });
  refresh();
  return {
    ok: true,
    message: `Listo: ${how.data === 1 ? "1 unidad" : `${how.data} unidades`} de ${rest.name}.`,
  };
}

const UnitForm = z.object({
  unitId: z.uuid(),
  name: z.string().trim().min(1).max(60),
});

/** Cambia el nombre de una unidad o la saca de la venta (nunca si tiene reservas por delante). */
export async function saveUnitAction(fd: FormData): Promise<FormResult> {
  const o = await manageable(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const v = UnitForm.safeParse(Object.fromEntries(fd));
  if (!v.success) return no("Ponele un nombre a la unidad.");
  const active = fd.get("active") === "on";
  const { data: unit, error: readError } = await o.db
    .from("units")
    .select("id, active, unit_type_id")
    .eq("id", v.data.unitId)
    .eq("property_id", o.p.id)
    .maybeSingle();
  if (readError || !unit) return no(FAILED);
  const today = toLocalDateString(new Date());
  if (unit.active && !active) {
    const { data: busy, error } = await o.db
      .from("reservation_units")
      .select("id, reservations!inner(check_out)")
      .eq("unit_id", unit.id)
      .eq("active", true)
      .gt("reservations.check_out", today)
      .limit(1);
    if (error) return no(FAILED);
    if (busy.length)
      return no(
        "Esa unidad tiene reservas por delante. Movelas en el calendario antes de sacarla de la venta.",
      );
  }
  const { data, error } = await o.db
    .from("units")
    .update({ name: v.data.name, active })
    .eq("id", unit.id)
    .select("id");
  if (error || !data.length) return no(FAILED);
  if (unit.active !== active)
    await enqueueAriPush(
      createServiceClient(),
      o.p.orgId,
      o.p.id,
      [unit.unit_type_id],
      today,
      addDays(today, 500),
      { scope: "availability" },
    );
  refresh();
  return { ok: true, message: "Guardado." };
}

/** Suma unidades a un tipo que ya existe. */
export async function addUnitAction(fd: FormData): Promise<FormResult> {
  const o = await manageable(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const v = z
    .object({ typeId: z.uuid(), name: z.string().trim().min(1).max(60) })
    .safeParse(Object.fromEntries(fd));
  if (!v.success) return no("Ponele un nombre a la unidad.");
  const { data: type } = await o.db
    .from("unit_types")
    .select("id")
    .eq("id", v.data.typeId)
    .eq("property_id", o.p.id)
    .maybeSingle();
  if (!type) return no(FAILED);
  const { error } = await o.db.from("units").insert({
    org_id: o.p.orgId,
    property_id: o.p.id,
    unit_type_id: type.id,
    name: v.data.name,
  });
  if (error) return no(FAILED);
  const today = toLocalDateString(new Date());
  await enqueueAriPush(
    createServiceClient(),
    o.p.orgId,
    o.p.id,
    [type.id],
    today,
    addDays(today, 500),
    { scope: "availability" },
  );
  refresh();
  return { ok: true, message: "Unidad sumada." };
}

const PlanForm = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2).max(80),
  includes: z.string().trim().max(200).default(""),
  deposit_pct: z.coerce.number().min(1).max(100),
});

export async function saveRatePlanAction(fd: FormData): Promise<FormResult> {
  const o = await manageable(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const v = PlanForm.safeParse({
    ...Object.fromEntries(fd),
    id: fd.get("id") || undefined,
  });
  // La seña se pide siempre: 0 no es una opción.
  if (!v.success) return no("Revisá el nombre y la seña, de 1 a 100.");
  const { id, includes, ...rest } = v.data;
  const fields = { ...rest, includes: includes || null };
  const { data, error } = id
    ? await o.db
        .from("rate_plans")
        .update(fields)
        .eq("id", id)
        .eq("property_id", o.p.id)
        .select("id")
    : await o.db
        .from("rate_plans")
        .insert({ ...fields, org_id: o.p.orgId, property_id: o.p.id })
        .select("id");
  if (error || !data.length) return no(FAILED);
  refresh();
  return { ok: true, message: "Guardado." };
}
