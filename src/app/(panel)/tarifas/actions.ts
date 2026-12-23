"use server";
// Acciones de la pantalla de tarifas: cargar precios y restricciones por rango y días de la
// semana, copiar una temporada y probar una cotización. Chequean permisos (dueño o encargado),
// escriben con la sesión del usuario (RLS) y encolan la actualización hacia los canales con la
// clave secreta (outbox solo la escriben tareas del sistema).
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { previewQuote } from "@/domain/booking/load";
import type { QuoteFailure, StayQuote } from "@/domain/booking/quote";
import {
  applyRateRange,
  copySeason,
  RATES_ERROR_TEXT,
  type CopySummary,
  type RangeSummary,
} from "@/domain/pms/rates";
import { getPanelContext } from "@/lib/auth";
import { canManage, canSell } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { Constants } from "@/lib/supabase/database.types";

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha en formato AAAA-MM-DD");
const cents = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const nights = z.number().int().min(1).max(365);
const days = z.number().int().min(0).max(730);
const channel = z.enum(Constants.public.Enums.booking_channel);

const RateRange = z.object({
  propertyId: z.uuid(),
  unitTypeIds: z.array(z.uuid()).min(1).max(50),
  ratePlanId: z.uuid().nullable(),
  from: isoDate,
  to: isoDate,
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  priceCents: cents.optional(),
  extraAdultCents: cents.optional(),
  extraChildCents: cents.optional(),
  minNights: nights.nullable().optional(),
  maxNights: nights.nullable().optional(),
  minAdvanceDays: days.nullable().optional(),
  maxAdvanceDays: days.nullable().optional(),
  closed: z.boolean().optional(),
  closedToArrival: z.boolean().optional(),
  closedToDeparture: z.boolean().optional(),
  channel: channel.nullable().optional(),
});
export type RateRangeActionInput = z.input<typeof RateRange>;

const CopySeason = z.object({
  propertyId: z.uuid(),
  from: isoDate,
  to: isoDate,
  targetFrom: isoDate,
  ratePct: z.number().gt(-100).max(1000).optional(),
  unitTypeIds: z.array(z.uuid()).max(50).optional(),
});
export type CopySeasonActionInput = z.input<typeof CopySeason>;

const QuotePreview = z
  .object({
    propertyId: z.uuid(),
    unitTypeId: z.uuid(),
    ratePlanId: z.uuid().nullable().optional(),
    checkIn: isoDate,
    checkOut: isoDate,
    adults: z.number().int().min(1).max(30),
    children: z.number().int().min(0).max(20).default(0),
    childrenAges: z.array(z.number().int().min(0).max(17)).max(20).optional(),
    channel: channel.nullable().optional(),
  })
  .refine(
    (q) => q.checkOut > q.checkIn,
    "La salida tiene que ser después de la llegada",
  );
export type QuotePreviewActionInput = z.input<typeof QuotePreview>;

export type ActionResult<T> =
  { ok: true; value: T } | { ok: false; message: string };

/** Alojamiento del panel con permiso de gestión, o null. */
async function managedProperty(propertyId: string) {
  const ctx = await getPanelContext();
  const prop = ctx.properties.find((p) => p.id === propertyId);
  if (!prop || !canManage(ctx, prop.orgId, prop.id)) return null;
  return prop;
}

const INVALID = "Revisá los datos: hay algún campo inválido.";

/** Carga precios y restricciones para un rango de fechas y días de la semana. */
export async function applyRateRangeAction(
  input: RateRangeActionInput,
): Promise<ActionResult<RangeSummary>> {
  const parsed = RateRange.safeParse(input);
  if (!parsed.success) return { ok: false, message: INVALID };
  const prop = await managedProperty(parsed.data.propertyId);
  if (!prop) return { ok: false, message: RATES_ERROR_TEXT.sin_permiso };
  const res = await applyRateRange(await createClient(), parsed.data, {
    ariDb: createServiceClient(),
  });
  if (!res.ok) return { ok: false, message: RATES_ERROR_TEXT[res.error] };
  revalidatePath("/tarifas");
  return res;
}

/** Copia tarifas y restricciones de una temporada a otras fechas, con ajuste opcional en %. */
export async function copySeasonAction(
  input: CopySeasonActionInput,
): Promise<ActionResult<CopySummary>> {
  const parsed = CopySeason.safeParse(input);
  if (!parsed.success) return { ok: false, message: INVALID };
  const prop = await managedProperty(parsed.data.propertyId);
  if (!prop) return { ok: false, message: RATES_ERROR_TEXT.sin_permiso };
  const res = await copySeason(await createClient(), parsed.data, {
    ariDb: createServiceClient(),
  });
  if (!res.ok) return { ok: false, message: RATES_ERROR_TEXT[res.error] };
  revalidatePath("/tarifas");
  return res;
}

/** Prueba una cotización con el cotizador único (no la guarda). */
export async function previewQuoteAction(
  input: QuotePreviewActionInput,
): Promise<ActionResult<StayQuote | QuoteFailure>> {
  const parsed = QuotePreview.safeParse(input);
  if (!parsed.success) return { ok: false, message: INVALID };
  const ctx = await getPanelContext();
  const prop = ctx.properties.find((p) => p.id === parsed.data.propertyId);
  if (!prop || !canSell(ctx, prop.orgId, prop.id))
    return {
      ok: false,
      message: "No tenés permiso para cotizar en este alojamiento.",
    };
  const value = await previewQuote(await createClient(), parsed.data);
  return { ok: true, value };
}
