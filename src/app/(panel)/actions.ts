"use server";
// Acciones del panel: elegir alojamiento y crear alojamientos nuevos.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getPanelContext, PROPERTY_COOKIE } from "@/lib/auth";
import { slugify } from "@/lib/slug";
import { createClient } from "@/lib/supabase/server";

export async function selectProperty(propertyId: string) {
  const ctx = await getPanelContext();
  if (!ctx.properties.some((p) => p.id === propertyId)) return;
  (await cookies()).set(PROPERTY_COOKIE, propertyId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/", "layout");
}

const propertySchema = z.object({
  clientName: z.string().trim().max(120).optional(),
  name: z.string().trim().min(2, "Poné el nombre del alojamiento").max(120),
  type: z.enum([
    "hotel",
    "cabins",
    "apart_hotel",
    "boutique",
    "hostel",
    "other",
  ]),
  city: z.string().trim().max(80).optional(),
  province: z.string().trim().max(80).optional(),
  accessLevel: z.enum(["full", "commercial"]).default("full"),
  /** Alojamiento para practicar: permite pagos de prueba y sus números no cuentan. */
  isTest: z.boolean().default(false),
});

export type CreatePropertyState = {
  error?: string;
  fieldErrors?: Partial<Record<keyof z.infer<typeof propertySchema>, string>>;
};

function randomSuffix() {
  return Math.random().toString(36).slice(2, 6);
}

export async function createProperty(
  _prev: CreatePropertyState,
  formData: FormData,
): Promise<CreatePropertyState> {
  const ctx = await getPanelContext();
  const parsed = propertySchema.safeParse({
    clientName: formData.get("clientName") || undefined,
    name: formData.get("name"),
    type: formData.get("type"),
    city: formData.get("city") || undefined,
    province: formData.get("province") || undefined,
    accessLevel: formData.get("accessLevel") || undefined,
    isTest: formData.get("isTest") === "on",
  });
  if (!parsed.success) {
    const fieldErrors: CreatePropertyState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof z.infer<typeof propertySchema>;
      fieldErrors[key] ??= issue.message;
    }
    return { fieldErrors };
  }

  const data = parsed.data;
  const supabase = await createClient();
  const name = slugify(data.name);
  // /r/pago es la página de las señas: ningún alojamiento puede ocupar esa dirección.
  const base = !name || name === "pago" ? "alojamiento" : name;
  let newId: string | null = null;

  for (const slug of [base, `${base}-${randomSuffix()}`]) {
    if (ctx.isAgencyAdmin) {
      const { data: id, error } = await supabase.rpc("create_client_property", {
        p_client_name: data.clientName || data.name,
        p_property_name: data.name,
        p_property_slug: slug,
        p_type: data.type,
        p_city: data.city ?? "",
        p_province: data.province ?? "",
        p_access_level: data.accessLevel,
      });
      if (!error) {
        newId = id;
        break;
      }
      if (error.code !== "23505")
        return { error: "No se pudo crear el alojamiento. Probá de nuevo." };
    } else {
      const owner = ctx.roles.find(
        (r) => r.orgKind === "client" && r.role === "owner",
      );
      if (!owner)
        return {
          error: "Solo el dueño o Full House pueden crear alojamientos.",
        };
      const { data: row, error } = await supabase
        .from("properties")
        .insert({
          org_id: owner.orgId,
          name: data.name,
          slug,
          type: data.type,
          city: data.city ?? null,
          province: data.province ?? null,
        })
        .select("id")
        .single();
      if (!error && row) {
        newId = row.id;
        break;
      }
      if (error?.code !== "23505")
        return { error: "No se pudo crear el alojamiento. Probá de nuevo." };
    }
  }

  if (!newId)
    return {
      error: "Ya existe un alojamiento con ese nombre. Probá con otro.",
    };

  if (data.isTest && ctx.isAgencyAdmin) {
    const { data: marked, error } = await supabase
      .from("properties")
      .update({ is_demo: true })
      .eq("id", newId)
      .select("org_id");
    if (error || !marked.length)
      return {
        error:
          "Se creó, pero no quedó marcado como prueba. Avisale a Full House antes de usarlo.",
      };
    await supabase
      .from("organizations")
      .update({ is_demo: true })
      .eq("id", marked[0]!.org_id);
  }

  (await cookies()).set(PROPERTY_COOKIE, newId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/", "layout");
  redirect("/alojamientos/puesta-en-marcha?creado=1");
}
