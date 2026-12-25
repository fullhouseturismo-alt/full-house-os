"use server";
// "Probar como huésped": un turno del vendedor con los datos reales del alojamiento y las opciones
// que se ven en pantalla, sin guardar la charla ni reservar nada. Solo queda el costo en ai_runs.
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { withinAiBudget } from "@/ai/client";
import { runSandboxTurn } from "@/ai/seller/sandbox";
import type { KnownQuote } from "@/ai/seller/tools";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import { settingsFromForm } from "@/domain/sales/bot-settings-form";
import { getPanelContext } from "@/lib/auth";
import { canManage, canSell } from "@/lib/permissions";
import { createServiceClient } from "@/lib/supabase/service";

const MAX_TURNS = 40;
/** Capturas por charla de prueba y peso de cada una (la pantalla ya las achica). */
const MAX_IMAGES = 2;
const MAX_IMAGE_CHARS = 1_600_000;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const cents = z.number().int().min(0).max(1e13);
const Chat = z.object({
  turns: z
    .array(
      z.object({
        from: z.enum(["guest", "hotel"]),
        text: z.string().max(4000),
        image: z
          .object({
            mediaType: z.literal("image/jpeg"),
            data: z.base64().max(MAX_IMAGE_CHARS),
          })
          .optional(),
      }),
    )
    .min(1)
    .max(MAX_TURNS)
    .refine((t) => {
      const last = t.at(-1)!;
      return last.from === "guest" && Boolean(last.text.trim() || last.image);
    })
    .refine((t) => t.filter((x) => x.image).length <= MAX_IMAGES),
  known: z
    .array(
      z.object({
        id: z.string().max(60),
        unitTypeId: z.string().max(60).nullable(),
        unitType: z.string().max(120),
        checkIn: day,
        checkOut: day,
        adults: z.number().int().min(1).max(100),
        children: z.number().int().min(0).max(100),
        childrenAges: z.array(z.number().int().min(0).max(17)).max(30),
        totalCents: cents,
        depositCents: cents,
        validUntil: z.string().max(40).nullable(),
        linkExpiresAt: z.string().max(40).nullable(),
        paid: z.boolean(),
        ratePlanId: z.uuid().nullish(),
        normalCents: cents.nullish(),
      }),
    )
    .max(5),
});

export type TestReply =
  | {
      ok: true;
      messages: string[];
      photos: { url: string; caption: string }[];
      handoff: string | null;
      known: KnownQuote[];
    }
  | { ok: false; message: string };

export async function testSellerAction(form: FormData): Promise<TestReply> {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p) return { ok: false, message: "Elegí un alojamiento." };
  const manage = canManage(ctx, p.orgId, p.id);
  if (!manage && !canSell(ctx, p.orgId, p.id))
    return { ok: false, message: "No tenés permiso para probar el asistente." };
  let chat: z.infer<typeof Chat>;
  try {
    chat = Chat.parse(JSON.parse(String(form.get("chat") ?? "")));
  } catch {
    return {
      ok: false,
      message: "La charla quedó muy larga. Tocá Empezar de nuevo.",
    };
  }
  const db = createServiceClient();
  const { data: property } = await db
    .from("properties")
    .select("id, org_id, name, city, timezone, currency, is_demo, settings")
    .eq("id", p.id)
    .single();
  if (!property)
    return { ok: false, message: "No se encontró el alojamiento." };
  let settings = botSettingsFrom(property.settings);
  // Quien no puede cambiar las opciones tiene el formulario bloqueado: prueba lo guardado.
  if (manage && form.has("assistant_name")) {
    const r = settingsFromForm(form);
    if (!r.ok) return r;
    settings = r.settings;
  }
  if (!(await withinAiBudget(db, p.orgId, p.id)))
    return {
      ok: false,
      message: "Se alcanzó el tope de gasto de IA de este mes.",
    };
  try {
    const r = await runSandboxTurn(db, {
      property,
      settings,
      turns: chat.turns,
      known: chat.known,
    });
    return {
      ok: true,
      messages: r.messages,
      photos: r.photos,
      handoff: r.handoff?.summary ?? null,
      known: r.known,
    };
  } catch (err) {
    Sentry.captureException(err);
    return { ok: false, message: "No pudo contestar. Probá de nuevo." };
  }
}
