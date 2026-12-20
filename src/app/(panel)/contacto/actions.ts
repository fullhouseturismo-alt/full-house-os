"use server";
// Acciones de Contacto y viaje. Revisan que la persona sea dueña, encargada o Full House en ese
// alojamiento y escriben con su sesión (RLS).
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getPanelContext } from "@/lib/auth";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { parseMoneyToCents } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

const no = (message: string): { ok: false; message: string } => ({
  ok: false,
  message,
});

async function openProperty(propertyId: unknown) {
  const id = z.uuid().safeParse(propertyId);
  if (!id.success) return null;
  const ctx = await getPanelContext();
  const p = ctx.properties.find((x) => x.id === id.data);
  if (!p || !canManage(ctx, p.orgId, p.id)) return null;
  const db = await createClient();
  return { ctx, db, p };
}

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Rules = z
  .object({
    weekly_cap: z.coerce.number().int().min(0).max(7),
    monthly_cap: z.coerce.number().int().min(0).max(30),
    whatsapp_marketing_monthly_cap: z.coerce.number().int().min(0).max(4),
    send_from: HHMM,
    send_to: HHMM,
    ev_threshold_multiplier: z.coerce.number().min(1).max(200),
    pressure_threshold: z.coerce.number().min(1).max(50),
    occupancy_target: z.coerce.number().int().min(10).max(100),
  })
  .refine((r) => r.send_from < r.send_to, { path: ["send_to"] })
  .refine((r) => r.weekly_cap <= r.monthly_cap, { path: ["monthly_cap"] });

const MESSAGES: Record<string, string> = {
  send_to: "El horario tiene que terminar después de empezar.",
  monthly_cap: "El tope del mes no puede ser menor que el de la semana.",
};

export async function saveRulesAction(fd: FormData): Promise<FormResult> {
  const o = await openProperty(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const parsed = Rules.safeParse(Object.fromEntries(fd));
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    return no(
      MESSAGES[field] ?? "Revisá los números: alguno quedó fuera de rango.",
    );
  }
  const marginText = String(fd.get("expected_margin") ?? "").trim();
  const margin = marginText ? parseMoneyToCents(marginText) : null;
  if (marginText && (margin === null || margin < 0n))
    return no("Revisá el valor de una reserva típica. Ejemplo: 250.000");
  const r = parsed.data;
  const { error } = await o.db.from("contact_policies").upsert(
    {
      org_id: o.p.orgId,
      property_id: o.p.id,
      weekly_cap: r.weekly_cap,
      monthly_cap: r.monthly_cap,
      whatsapp_marketing_monthly_cap: r.whatsapp_marketing_monthly_cap,
      send_from: r.send_from,
      send_to: r.send_to,
      ev_threshold_multiplier: r.ev_threshold_multiplier,
      pressure_threshold: r.pressure_threshold,
      occupancy_target: r.occupancy_target / 100,
      expected_margin_cents: margin === null ? null : Number(margin),
      margin_currency: o.p.currency,
    },
    { onConflict: "property_id" },
  );
  if (error) return no("No se pudo guardar. Probá de nuevo.");
  revalidatePath("/contacto");
  revalidatePath("/contacto/reglas");
  return { ok: true, message: "Guardado." };
}
