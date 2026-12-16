// Herramientas del vendedor IA (docs/AGENTE-VENDEDOR.md). Cada una valida la entrada con zod,
// trabaja solo sobre el alojamiento y el huésped de esta conversación, y devuelve JSON chico.
// Lo que una herramienta decide para el resto del turno (derivar, cotización enviada) queda en
// `effects`, que lee quien corre el turno.
import * as Sentry from "@sentry/nextjs";
import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createQuote, loadStayData } from "@/domain/booking/load";
import {
  addDays,
  evaluateStay,
  nearestAlternatives,
  nightsBetween,
  type StayRequest,
} from "@/domain/booking/stay";
import { recordUnknownQuestion } from "@/ai/learning/unknown-questions";
import { readFailure, type ReadFailure } from "@/ai/seller/read-failure";
import { enqueueConversions } from "@/domain/conversions/enqueue";
import { track } from "@/domain/events/track";
import { scheduleQuoteFollowups } from "@/domain/sales/followups";
import { stageChange } from "@/domain/sales/stage";
import type { BotSettings } from "@/domain/sales/bot-settings";
import { createDepositLink } from "@/integrations/mercadopago/checkout";
import { notifyManager } from "@/integrations/notify-manager";
import { LOST_REASONS } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { strictReads } from "@/lib/supabase/strict-reads";

const WEEKDAYS = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
];

/** "domingo 21/02/2027": el día de la semana sale del calendario, no del modelo. */
export function dayLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[wd]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

const stayLabel = (checkIn: string, checkOut: string) =>
  `del ${dayLabel(checkIn)} al ${dayLabel(checkOut)}`;
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export type SellerContext = {
  db: Db;
  orgId: string;
  propertyId: string;
  propertyName: string;
  currency: "ARS" | "USD";
  isDemo: boolean;
  today: string; // YYYY-MM-DD en la hora del alojamiento
  conversationId: string;
  channel: string;
  guestId: string | null;
  opportunityId: string | null;
  settings: BotSettings;
  effects: SellerEffects;
};

export type SellerEffects = {
  handoff: {
    reason: string;
    urgency: "normal" | "alta";
    summary: string;
  } | null;
  quoteIds: string[];
  paymentLinks: string[];
  toolsUsed: string[];
  /** Hubo una herramienta que dijo que algo no se puede confirmar. */
  needsConfirmation: boolean;
  /** Falló la lectura de un precio o un dato: se corta el turno y sigue una persona. */
  readFailed: ReadFailure | null;
};

export function emptyEffects(): SellerEffects {
  return {
    handoff: null,
    quoteIds: [],
    paymentLinks: [],
    toolsUsed: [],
    needsConfirmation: false,
    readFailed: null,
  };
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha en formato AAAA-MM-DD");
const Stay = z
  .object({
    check_in: isoDate,
    check_out: isoDate,
    adults: z.number().int().min(1).max(30),
    children: z.number().int().min(0).max(20).default(0),
    children_ages: z.array(z.number().int().min(0).max(17)).max(20).optional(),
  })
  .refine(
    (s) => s.check_out > s.check_in,
    "La salida tiene que ser después de la llegada",
  )
  .refine(
    (s) => nightsBetween(s.check_in, s.check_out) <= 30,
    "Máximo 30 noches",
  );

function stayRequest(s: z.infer<typeof Stay>): StayRequest {
  return {
    checkIn: s.check_in,
    checkOut: s.check_out,
    adults: s.adults,
    children: s.children,
    childrenAges: s.children_ages,
  };
}

const REASON_TEXT: Record<string, string> = {
  sold_out: "sin lugar esas noches",
  capacity: "no entran esa cantidad de personas",
  min_nights: "estadía mínima",
  max_nights: "supera el máximo de noches",
  min_advance: "hay que reservar con más anticipación",
  max_advance: "todavía no se toman reservas para esas fechas",
  closed: "cerrado esas fechas",
  closed_to_arrival: "no se puede llegar ese día",
  closed_to_departure: "no se puede salir ese día",
  no_rate: "sin tarifa cargada para esas fechas",
};

const stayProps = {
  check_in: { type: "string", description: "Llegada, AAAA-MM-DD" },
  check_out: { type: "string", description: "Salida, AAAA-MM-DD" },
  adults: { type: "integer", minimum: 1 },
  children: { type: "integer", minimum: 0 },
  children_ages: {
    type: "array",
    items: { type: "integer" },
    description: "Edades de los chicos, si las sabés",
  },
} as const;

/** Definiciones que ve Claude. El orden es fijo para no romper la caché. */
export const SELLER_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "check_availability",
    description:
      "Disponibilidad real por tipo de unidad para una estadía. Devuelve qué se puede vender, si está verificado y por qué no cuando no se puede.",
    input_schema: {
      type: "object",
      properties: stayProps,
      required: ["check_in", "check_out", "adults"],
      additionalProperties: false,
    },
  },
  {
    name: "nearest_alternatives",
    description:
      "Hasta 3 rangos de fechas con lugar más cercanos a los pedidos, con la misma cantidad de noches. Usala siempre que no haya lugar.",
    input_schema: {
      type: "object",
      properties: {
        ...stayProps,
        window_days: { type: "integer", minimum: 1, maximum: 30 },
      },
      required: ["check_in", "check_out", "adults"],
      additionalProperties: false,
    },
  },
  {
    name: "build_quote",
    description:
      "Cotiza una estadía en un tipo de unidad: total, seña, qué incluye y validez. Guarda la cotización y devuelve su id.",
    input_schema: {
      type: "object",
      properties: {
        unit_type_id: { type: "string" },
        ...stayProps,
        rate_plan_id: { type: "string" },
      },
      required: ["unit_type_id", "check_in", "check_out", "adults"],
      additionalProperties: false,
    },
  },
  {
    name: "create_payment_link",
    description:
      "Link de pago de la seña de una cotización. Mandalo en el mismo mensaje que la cotización.",
    input_schema: {
      type: "object",
      properties: { quote_id: { type: "string" } },
      required: ["quote_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_sales_levers",
    description:
      "Lo que el alojamiento ofrece para sumar valor sin bajar el precio: paquetes, bonus, escasez real, reductores de riesgo. Usala cuando el precio, una duda, una comparación o la fecha frenan la venta.",
    input_schema: {
      type: "object",
      properties: {
        reason: {
          type: "string",
          enum: ["price", "doubt", "comparison", "date"],
        },
      },
      required: ["reason"],
      additionalProperties: false,
    },
  },
  {
    name: "update_guest_profile",
    description:
      "Guarda datos que la persona contó: nombre, email, ciudad, ocasión del viaje, edades de los chicos, mascota, preferencias.",
    input_schema: {
      type: "object",
      properties: {
        first_name: { type: "string" },
        last_name: { type: "string" },
        email: { type: "string" },
        city: { type: "string" },
        occasion: {
          type: "string",
          description:
            "Motivo del viaje: aniversario, cumpleaños, vacaciones con chicos...",
        },
        children_ages: { type: "array", items: { type: "integer" } },
        has_pets: { type: "boolean" },
        preferences: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "set_opportunity_stage",
    description:
      "Mueve la consulta en el pipeline: qualified cuando ya hay fechas y personas, lost con motivo cuando la persona dice que no.",
    input_schema: {
      type: "object",
      properties: {
        stage: { type: "string", enum: ["qualified", "quoted", "lost"] },
        lost_reason: { type: "string" },
      },
      required: ["stage"],
      additionalProperties: false,
    },
  },
  {
    name: "handoff_to_human",
    description:
      "Pasa la conversación a una persona del equipo y te pausa en esta conversación. Después de usarla, avisale a la persona que en un rato le escribe alguien del equipo.",
    input_schema: {
      type: "object",
      properties: {
        reason: { type: "string" },
        urgency: { type: "string", enum: ["normal", "alta"] },
        summary: {
          type: "string",
          description: "Dos líneas para el equipo: quién es y qué necesita",
        },
      },
      required: ["reason", "urgency", "summary"],
      additionalProperties: false,
    },
  },
  {
    name: "log_objection",
    description:
      "Registra una objeción de la persona (precio, fecha, política, distancia, comparación u otra).",
    input_schema: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: [
            "precio",
            "fecha",
            "politica",
            "distancia",
            "comparacion",
            "otro",
          ],
        },
        text: { type: "string" },
      },
      required: ["type", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "bank_transfer_info",
    description:
      "Alias y titular para pagar la seña por transferencia. El pago queda para que lo verifique una persona.",
    input_schema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "record_consent",
    description:
      "Guarda que la persona aceptó, de forma explícita en esta conversación, recibir novedades por email o por WhatsApp.",
    input_schema: {
      type: "object",
      properties: {
        channel: { type: "string", enum: ["email", "whatsapp"] },
        text: {
          type: "string",
          description: "Lo que aceptó, con sus palabras",
        },
      },
      required: ["channel", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "get_stay_info",
    description:
      "Datos de la reserva de esta persona (fechas, unidad, saldo). Solo de su propia reserva.",
    input_schema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "log_unknown_question",
    description:
      "Anota una pregunta sobre el alojamiento o la zona que no podés responder con tus herramientas ni con DATOS DEL ALOJAMIENTO, para que el equipo cargue la respuesta.",
    input_schema: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "La pregunta, corta y sin datos personales",
        },
        topic: {
          type: "string",
          description:
            "Tema en una palabra: servicios, llegada, zona, comida, mascotas, chicos, pagos, otro",
        },
      },
      required: ["question"],
      additionalProperties: false,
    },
  },
];

type ToolResult = Record<string, Json | undefined>;
type Handler = (ctx: SellerContext, input: unknown) => Promise<ToolResult>;

const money = (ctx: SellerContext, cents: number) =>
  formatMoney(cents, ctx.currency);

const handlers: Record<string, Handler> = {
  async check_availability(ctx, input) {
    const s = Stay.parse(input);
    if (s.check_in < ctx.today) return { error: "La fecha de llegada ya pasó" };
    const data = await loadStayData(
      ctx.db,
      ctx.propertyId,
      s.check_in,
      s.check_out,
    );
    const options = evaluateStay(data, stayRequest(s), { today: ctx.today });
    if (options.some((o) => o.ok && !o.verified))
      ctx.effects.needsConfirmation = true;
    const free = options.filter((o) => o.ok).map((o) => o.name);
    return {
      stay: stayLabel(s.check_in, s.check_out),
      nights: nightsBetween(s.check_in, s.check_out),
      available_now: free.length
        ? `Con lugar en estas fechas: ${free.join(", ")}`
        : "Ninguna unidad con lugar en estas fechas",
      options: options.map((o) => ({
        unit_type_id: o.unitTypeId,
        name: o.name,
        available: o.ok,
        units_free: o.ok ? o.unitsFree : 0,
        verified: o.verified,
        reason: o.reason ? REASON_TEXT[o.reason] : undefined,
        min_nights: o.minNights,
      })),
    };
  },

  async nearest_alternatives(ctx, input) {
    const s = Stay.and(
      z.object({ window_days: z.number().int().min(1).max(30).default(14) }),
    ).parse(input);
    const from =
      addDays(s.check_in, -s.window_days) < ctx.today
        ? ctx.today
        : addDays(s.check_in, -s.window_days);
    const to = addDays(s.check_out, s.window_days);
    const data = await loadStayData(ctx.db, ctx.propertyId, from, to);
    const alts = nearestAlternatives(
      data,
      stayRequest(s),
      ctx.today,
      s.window_days,
    );
    return {
      alternatives: alts.map((a) => ({
        check_in: a.checkIn,
        check_out: a.checkOut,
        stay: stayLabel(a.checkIn, a.checkOut),
        unit_types: a.options.map((o) => ({
          unit_type_id: o.unitTypeId,
          name: o.name,
          verified: o.verified,
        })),
      })),
    };
  },

  async build_quote(ctx, input) {
    const s = Stay.and(
      z.object({ unit_type_id: z.uuid(), rate_plan_id: z.uuid().optional() }),
    ).parse(input);
    if (s.check_in < ctx.today) return { error: "La fecha de llegada ya pasó" };
    const q = await createQuote(ctx.db, {
      ...stayRequest(s),
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      currency: ctx.currency,
      unitTypeId: s.unit_type_id,
      ratePlanId: s.rate_plan_id,
      guestId: ctx.guestId,
      opportunityId: ctx.opportunityId,
      createdByType: "ai",
      today: ctx.today,
    });
    if (!q.ok)
      return {
        error:
          q.reason === "unavailable"
            ? `No disponible: ${REASON_TEXT[q.detail ?? ""] ?? q.detail}`
            : "No se pudo cotizar",
      };
    if (!q.verified) {
      ctx.effects.needsConfirmation = true;
      return {
        needs_confirmation: true,
        note: "La disponibilidad no está verificada: no confirmes lugar ni mandes link. Decí que lo confirmás y derivá.",
      };
    }
    ctx.effects.quoteIds.push(q.quoteId);
    if (ctx.opportunityId) {
      await ctx.db
        .from("opportunities")
        .update({
          check_in: s.check_in,
          check_out: s.check_out,
          adults: s.adults,
          children: s.children,
          children_ages: s.children_ages ?? null,
          unit_type_id: s.unit_type_id,
          estimated_value_cents: q.totalCents,
        })
        .eq("id", ctx.opportunityId);
      await moveStage(ctx, "quoted");
    }
    await track(ctx.db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: ctx.guestId,
      name: "quote_sent",
      dedupKey: `quote:${q.quoteId}`,
      source: "system",
      channel: ctx.channel,
      valueCents: q.totalCents,
      currency: ctx.currency,
      properties: { quote_id: q.quoteId, by: "ai" },
    });
    await enqueueConversions(ctx.db, {
      event: "quote_sent",
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      sourceId: q.quoteId,
      quoteId: q.quoteId,
      opportunityId: ctx.opportunityId,
      guestId: ctx.guestId,
      valueCents: q.totalCents,
      currency: ctx.currency,
    });
    // Seguimientos a 24 h, 72 h y 7 días si queda sin seña (docs/AGENTE-VENDEDOR.md).
    await scheduleQuoteFollowups(ctx.db, q.quoteId).catch(() => null);
    return {
      quote_id: q.quoteId,
      unit_type: q.unitType,
      rate_plan: q.ratePlan,
      includes: q.includes,
      stay: stayLabel(s.check_in, s.check_out),
      nights: q.nights,
      total: money(ctx, q.totalCents),
      deposit: money(ctx, q.depositCents),
      deposit_pct: q.depositPct,
      valid_until: q.validUntil,
      payment_options: q.paymentOptions.map((p) => ({
        method: p.method,
        total: money(ctx, p.totalCents),
      })),
    };
  },

  async create_payment_link(ctx, input) {
    const { quote_id } = z.object({ quote_id: z.uuid() }).parse(input);
    const { data: quote } = await strictReads(ctx.db)
      .from("quotes")
      .select("id, availability_verified")
      .eq("id", quote_id)
      .eq("property_id", ctx.propertyId)
      .maybeSingle();
    if (!quote) return { error: "Cotización desconocida" };
    if (!quote.availability_verified)
      return { error: "Disponibilidad no verificada: no mandes link" };
    const link = await createDepositLink(ctx.db, quote.id);
    if (!link) return { error: "La cotización venció: cotizá de nuevo" };
    ctx.effects.paymentLinks.push(link.url);
    await track(ctx.db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: ctx.guestId,
      name: "payment_link_sent",
      dedupKey: `paylink:${quote.id}`,
      source: "system",
      channel: ctx.channel,
      properties: { quote_id: quote.id, simulated: link.simulated },
    });
    return { url: link.url, expires_at: link.expiresAt };
  },

  async get_sales_levers(ctx, input) {
    const { reason } = z
      .object({ reason: z.enum(["price", "doubt", "comparison", "date"]) })
      .parse(input);
    const { data: offers } = await strictReads(ctx.db)
      .from("offers")
      .select("name, description, price_cents, category")
      .eq("property_id", ctx.propertyId)
      .eq("active", true)
      .limit(10);
    return {
      levers: ctx.settings.sales_levers
        .filter((l) => l.when.length === 0 || l.when.includes(reason))
        .map((l) => ({ kind: l.kind, text: l.text })),
      extras_to_offer: (offers ?? []).map((o) => ({
        name: o.name,
        price: money(ctx, Number(o.price_cents)),
      })),
      reminder: "Nunca bajes el precio ni ofrezcas descuentos.",
    };
  },

  async update_guest_profile(ctx, input) {
    const p = z
      .object({
        first_name: z.string().trim().max(60).optional(),
        last_name: z.string().trim().max(60).optional(),
        email: z.email().optional(),
        city: z.string().trim().max(80).optional(),
        occasion: z.string().trim().max(120).optional(),
        children_ages: z
          .array(z.number().int().min(0).max(17))
          .max(20)
          .optional(),
        has_pets: z.boolean().optional(),
        preferences: z.string().trim().max(300).optional(),
      })
      .parse(input);
    if (!ctx.guestId) return { ok: false };
    const { data: guest } = await ctx.db
      .from("guests")
      .select("first_name, last_name, display_name, email, notes")
      .eq("id", ctx.guestId)
      .single();
    const patch: Database["public"]["Tables"]["guests"]["Update"] = {};
    if (p.first_name) patch.first_name = p.first_name;
    if (p.last_name) patch.last_name = p.last_name;
    if (p.first_name || p.last_name)
      patch.display_name = [
        p.first_name ?? guest?.first_name,
        p.last_name ?? guest?.last_name,
      ]
        .filter(Boolean)
        .join(" ");
    if (p.email && !guest?.email) patch.email = p.email.toLowerCase();
    if (p.city) patch.city = p.city;
    if (p.children_ages) {
      patch.children_ages = p.children_ages;
      patch.has_children = p.children_ages.length > 0;
    }
    if (p.has_pets !== undefined) patch.has_pets = p.has_pets;
    if (p.preferences)
      patch.notes = [guest?.notes, p.preferences]
        .filter(Boolean)
        .join("\n")
        .slice(-2000);
    if (Object.keys(patch).length)
      await ctx.db.from("guests").update(patch).eq("id", ctx.guestId);
    if (ctx.opportunityId && (p.occasion || p.children_ages)) {
      await ctx.db
        .from("opportunities")
        .update({
          ...(p.occasion ? { occasion: p.occasion } : {}),
          ...(p.children_ages ? { children_ages: p.children_ages } : {}),
        })
        .eq("id", ctx.opportunityId);
    }
    return { ok: true };
  },

  async set_opportunity_stage(ctx, input) {
    const { stage, lost_reason } = z
      .object({
        stage: z.enum(["qualified", "quoted", "lost"]),
        lost_reason: z.string().trim().max(300).optional(),
      })
      .parse(input);
    if (stage === "lost" && !lost_reason)
      return {
        error: `Falta el motivo. Usá uno de: ${LOST_REASONS.join(", ")}`,
      };
    return (await moveStage(ctx, stage, lost_reason))
      ? { ok: true }
      : { ok: false };
  },

  async handoff_to_human(ctx, input) {
    const h = z
      .object({
        reason: z.string().trim().min(1).max(300),
        urgency: z.enum(["normal", "alta"]),
        summary: z.string().trim().min(1).max(400),
      })
      .parse(input);
    ctx.effects.handoff = h;
    return {
      ok: true,
      note: "Avisale a la persona, en una línea, que en un rato le escribe alguien del equipo.",
    };
  },

  async log_objection(ctx, input) {
    const o = z
      .object({
        type: z.enum([
          "precio",
          "fecha",
          "politica",
          "distancia",
          "comparacion",
          "otro",
        ]),
        text: z.string().trim().min(1).max(300),
      })
      .parse(input);
    await track(ctx.db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: ctx.guestId,
      name: "objection_logged",
      dedupKey: `objection:${ctx.conversationId}:${o.type}:${Date.now()}`,
      source: "system",
      channel: ctx.channel,
      properties: {
        type: o.type,
        text: o.text,
        conversation_id: ctx.conversationId,
      },
    });
    return { ok: true };
  },

  async bank_transfer_info(ctx) {
    const bt = ctx.settings.bank_transfer;
    if (!bt)
      return {
        error:
          "El alojamiento no cargó datos de transferencia. Ofrecé el link de pago o derivá.",
      };
    return {
      alias: bt.alias,
      holder: bt.holder,
      cbu: bt.cbu ?? undefined,
      bank: bt.bank ?? undefined,
      note: "Pedile el comprobante; lo verifica una persona del equipo.",
    };
  },

  async record_consent(ctx, input) {
    const c = z
      .object({
        channel: z.enum(["email", "whatsapp"]),
        text: z.string().trim().min(1).max(300),
      })
      .parse(input);
    if (!ctx.guestId) return { ok: false };
    const kind =
      c.channel === "email" ? "marketing_email" : "marketing_whatsapp";
    await ctx.db.from("consents").insert({
      org_id: ctx.orgId,
      guest_id: ctx.guestId,
      kind,
      granted: true,
      source: `conversacion_${ctx.channel}`,
      text_shown: c.text,
    });
    await track(ctx.db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: ctx.guestId,
      name: "opt_in_granted",
      dedupKey: `optin:${ctx.guestId}:${kind}:${Date.now()}`,
      source: "system",
      channel: ctx.channel,
      properties: { kind },
    });
    return { ok: true };
  },

  async get_stay_info(ctx) {
    if (!ctx.guestId) return { error: "No hay reserva asociada" };
    const { data: r } = await strictReads(ctx.db)
      .from("reservations")
      .select(
        "check_in, check_out, status, total_cents, paid_cents, currency, unit_types(name)",
      )
      .eq("property_id", ctx.propertyId)
      .eq("guest_id", ctx.guestId)
      .in("status", ["tentative", "confirmed", "checked_in"])
      .gte("check_out", ctx.today)
      .order("check_in")
      .limit(1)
      .maybeSingle();
    if (!r)
      return {
        error: "No encontré una reserva vigente a nombre de esta persona",
      };
    return {
      check_in: r.check_in,
      check_out: r.check_out,
      unit_type: r.unit_types?.name,
      status: r.status,
      balance: formatMoney(
        Number(r.total_cents) - Number(r.paid_cents),
        r.currency === "USD" ? "USD" : "ARS",
      ),
    };
  },

  async log_unknown_question(ctx, input) {
    const q = z
      .object({
        question: z.string().trim().min(3).max(300),
        topic: z.string().trim().min(1).max(40).optional(),
      })
      .parse(input);
    const { data: lastIn } = await ctx.db
      .from("messages")
      .select("id")
      .eq("conversation_id", ctx.conversationId)
      .eq("direction", "in")
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    await recordUnknownQuestion(ctx.db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      conversationId: ctx.conversationId,
      messageId: lastIn?.id ?? null,
      guestId: ctx.guestId,
      channel: ctx.channel,
      question: q.question,
      topic: q.topic ?? null,
    });
    return {
      ok: true,
      note: 'Decile a la persona "dejame confirmarlo y te escribo". No inventes el dato.',
    };
  },
};

async function moveStage(
  ctx: SellerContext,
  to: "qualified" | "quoted" | "lost",
  lostReason?: string,
): Promise<boolean> {
  if (!ctx.opportunityId) return false;
  const { data: opp } = await ctx.db
    .from("opportunities")
    .select("stage, qualified_at, quoted_at")
    .eq("id", ctx.opportunityId)
    .single();
  if (!opp || ["deposit_pending", "confirmed"].includes(opp.stage))
    return false;
  // Nunca vuelve para atrás sola: de cotizada no pasa a calificada.
  if (to === "qualified" && opp.stage !== "new") return true;
  const change = stageChange(opp, to, lostReason);
  if (!change.ok) return change.reason === "same_stage";
  await ctx.db
    .from("opportunities")
    .update(change.patch)
    .eq("id", ctx.opportunityId);
  if (change.event) {
    await track(ctx.db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: ctx.guestId,
      name: change.event,
      dedupKey: `${change.event}:${ctx.opportunityId}:ai`,
      source: "system",
      channel: ctx.channel,
      properties: {
        opportunity_id: ctx.opportunityId,
        by: "ai",
        lost_reason: change.patch.lost_reason ?? undefined,
      },
    });
    if (change.event === "lead_qualified")
      await enqueueConversions(ctx.db, {
        event: change.event,
        orgId: ctx.orgId,
        propertyId: ctx.propertyId,
        sourceId: ctx.opportunityId,
        opportunityId: ctx.opportunityId,
        guestId: ctx.guestId,
      });
  }
  return true;
}

/** Corre una herramienta. Los errores de validación vuelven como error para que Claude corrija. */
export async function runSellerTool(
  ctx: SellerContext,
  name: string,
  input: unknown,
): Promise<{ result: ToolResult; isError: boolean }> {
  const handler = handlers[name];
  ctx.effects.toolsUsed.push(name);
  if (!handler)
    return {
      result: { error: `Herramienta desconocida: ${name}` },
      isError: true,
    };
  try {
    const result = await handler(ctx, input);
    return { result, isError: typeof result.error === "string" };
  } catch (err) {
    if (err instanceof z.ZodError)
      return {
        result: {
          error: err.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        },
        isError: true,
      };
    ctx.effects.readFailed = readFailure(err);
    // Las lecturas fallidas ya quedaron en Sentry con su detalle.
    if (!ctx.effects.readFailed)
      Sentry.captureException(err, {
        tags: { area: "vendedor", herramienta: name },
      });
    return {
      result: {
        error: "Falló la herramienta. Decí que lo confirmás y derivá.",
      },
      isError: true,
    };
  }
}

/** Usado por el aviso al encargado y por las pruebas. */
export { notifyManager };
