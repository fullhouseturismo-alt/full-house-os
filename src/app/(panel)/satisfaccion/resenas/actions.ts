"use server";
// Reseñas y comentarios: a quién se le pide la reseña, importar desde planilla, anotar lo que dijo un
// huésped y leer lo nuevo. Escribe con la sesión de la persona (RLS).
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { readFeedback } from "@/ai/feedback/read";
import { parseReviews } from "@/domain/satisfaction/reviews-import";
import {
  isGoogleUrl,
  SatisfactionSettings,
} from "@/domain/satisfaction/settings";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { canConfirmPayments, canManage } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { readSoon } from "@/lib/read-soon";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

const PATH = "/satisfaccion/resenas";
const no = (message: string): FormResult => ({ ok: false, message });
const RETRY = "No se pudo guardar. Probá de nuevo.";

/** El alojamiento, solo si la persona lo puede ver. */
async function load(fd: FormData) {
  const id = z.uuid().safeParse(fd.get("propertyId"));
  if (!id.success) return null;
  const ctx = await getPanelContext();
  const db = await createClient();
  const { data: p } = await db
    .from("properties")
    .select("id, org_id, settings, timezone")
    .eq("id", id.data)
    .maybeSingle();
  if (!p) return null;
  return {
    db,
    p,
    userId: ctx.user.id,
    manager: canManage(ctx, p.org_id, p.id),
    desk: canConfirmPayments(ctx, p.org_id, p.id),
  };
}

export async function saveReviewSettingsAction(
  fd: FormData,
): Promise<FormResult> {
  const s = await load(fd);
  if (!s?.manager) return no(NO_MANAGE);
  const url = String(fd.get("review_url") ?? "").trim();
  if (url && !isGoogleUrl(url))
    return no("El link tiene que ser de Google y empezar con https://");
  const satisfaction = SatisfactionSettings.parse({
    review_url: url,
    review_audience: fd.get("review_audience"),
  });
  const base =
    s.p.settings && typeof s.p.settings === "object" ? s.p.settings : {};
  const { data, error } = await s.db
    .from("properties")
    .update({
      settings: { ...base, satisfaction } as unknown as NonNullable<Json>,
    })
    .eq("id", s.p.id)
    .select("id");
  if (error || data.length !== 1) return no(RETRY);
  revalidatePath(PATH);
  return { ok: true, message: "Guardado." };
}

export async function importReviewsAction(fd: FormData): Promise<FormResult> {
  const s = await load(fd);
  if (!s?.manager) return no(NO_MANAGE);
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return no("Elegí un archivo CSV.");
  if (file.size > 900_000) return no("El archivo pesa más de 900 KB.");
  const parsed = parseReviews(
    await file.text(),
    toLocalDateString(new Date(), s.p.timezone),
  );
  if (!parsed.ok) return no(parsed.error);
  const bad = parsed.errors;
  if (!parsed.rows.length)
    return no(
      bad.length
        ? `No se pudo leer ninguna fila. Fila ${bad[0]!.line}: ${bad[0]!.message}.`
        : "El archivo no tiene reseñas.",
    );
  const { data, error } = await s.db
    .from("reviews")
    .upsert(
      parsed.rows.map((r) => ({
        ...r,
        org_id: s.p.org_id,
        property_id: s.p.id,
      })),
      {
        onConflict: "property_id,platform,external_id",
        ignoreDuplicates: true,
      },
    )
    .select("id");
  if (error) return no(RETRY);
  readSoon({ propertyId: s.p.id, orgId: s.p.org_id });
  revalidatePath(PATH);
  const repeated = parsed.rows.length - data.length;
  return {
    ok: true,
    message: [
      data.length === 1
        ? "Se cargó 1 reseña."
        : `Se cargaron ${data.length} reseñas.`,
      repeated && `${repeated} ya estaban.`,
      bad.length &&
        `${bad.length} no se pudieron leer (fila ${bad[0]!.line}: ${bad[0]!.message}).`,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

export async function saveNoteAction(fd: FormData): Promise<FormResult> {
  const s = await load(fd);
  if (!s?.desk)
    return no("Eso lo puede hacer el dueño, el encargado o recepción.");
  const body = z.string().trim().min(3).max(1500).safeParse(fd.get("body"));
  if (!body.success) return no("Escribí lo que te dijeron.");
  const unit = z.uuid().safeParse(fd.get("unitId"));
  if (unit.success) {
    const { data } = await s.db
      .from("units")
      .select("id")
      .eq("id", unit.data)
      .eq("property_id", s.p.id)
      .maybeSingle();
    if (!data) return no("Esa unidad no es de este alojamiento.");
  }
  const { error } = await s.db.from("feedback_notes").insert({
    org_id: s.p.org_id,
    property_id: s.p.id,
    unit_id: unit.success ? unit.data : null,
    body: body.data,
    created_by: s.userId,
  });
  if (error) return no(RETRY);
  readSoon({ propertyId: s.p.id, orgId: s.p.org_id });
  revalidatePath(PATH);
  return { ok: true, message: "Anotado. En un rato aparece en el mapa." };
}

export async function readNowAction(fd: FormData): Promise<FormResult> {
  const s = await load(fd);
  if (!s?.manager) return no(NO_MANAGE);
  if (!rateLimit(`read-feedback:${s.p.id}`, 6, 10 * 60_000))
    return no("Ya se leyó varias veces seguidas. Esperá unos minutos.");
  const r = await readFeedback(
    createServiceClient(),
    { id: s.p.id, orgId: s.p.org_id },
    { limit: 80 },
  );
  revalidatePath("/satisfaccion", "layout");
  if (r.budget)
    return no(
      "Se terminó el presupuesto de IA de este mes para el alojamiento.",
    );
  if (!r.read && !r.failed)
    return { ok: true, message: "No había nada nuevo para leer." };
  return {
    ok: true,
    message: [
      `${r.read} ${r.read === 1 ? "texto leído" : "textos leídos"}, ${r.items} ${r.items === 1 ? "comentario" : "comentarios"} por tema.`,
      r.failed && `${r.failed} no se pudieron leer y se reintentan solos.`,
    ]
      .filter(Boolean)
      .join(" "),
  };
}
