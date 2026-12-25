// Herramienta match_booking_price: con la captura del huésped, iguala el precio de Booking o lo pasa
// a una persona. La cuenta y la decisión son de src/domain/sales/price-match.ts; al modelo nunca le
// llega el límite. Cada captura revisada queda en price_matches.
import * as Sentry from "@sentry/nextjs";
import { createQuote, simulateQuote } from "@/domain/booking/load";
import {
  checkCapture,
  decideMatch,
  matchLimitCents,
  type Capture,
} from "@/domain/sales/price-match";
import { formatMoney } from "@/lib/money";
import type { Database, Json } from "@/lib/supabase/database.types";
import { strictReads } from "@/lib/supabase/strict-reads";
import { readCapture } from "./capture";
import { dayLabel, peopleLabel, type SellerContext } from "./tools";

type Row = Database["public"]["Tables"]["price_matches"]["Insert"];
type Result = Record<string, Json | undefined>;

const ASK_CAPTURE =
  "Pedile en una frase una captura de Booking donde se vean las fechas, la unidad, la cantidad de personas y el precio total. No prometas que lo vas a igualar.";

export async function matchBookingPrice(
  ctx: SellerContext,
  quoteId: string,
): Promise<Result> {
  const { effects, settings } = ctx;
  if (effects.priceMatch) return effects.priceMatch;
  const quote = [...effects.quotes, ...ctx.known].find((q) => q.id === quoteId);
  if (!quote?.unitTypeId)
    return {
      error:
        "Cotización desconocida: cotizá esa estadía con build_quote y volvé a usar esta herramienta con ese quote_id.",
    };
  if (quote.paid) return { error: "Esa seña ya está paga: no se cambia." };
  if (!ctx.images) return { need_capture: true, note: ASK_CAPTURE };

  const db = strictReads(ctx.db);
  const { data: units } = await db
    .from("unit_types")
    .select("name")
    .eq("property_id", ctx.propertyId);

  let capture: Capture | null = null;
  if (ctx.images.length)
    try {
      const r = await readCapture(
        {
          db: ctx.db,
          orgId: ctx.orgId,
          propertyId: ctx.propertyId,
          conversationId: ctx.sandbox ? null : ctx.conversationId,
          transport: ctx.transport,
        },
        ctx.images,
      );
      effects.captureMicros += r.costMicros;
      capture = r.capture;
    } catch (err) {
      Sentry.captureException(err, { tags: { area: "vendedor" } });
    }
  if (capture?.kind === "other")
    return { need_capture: true, note: ASK_CAPTURE };

  const input = {
    orgId: ctx.orgId,
    propertyId: ctx.propertyId,
    currency: ctx.currency,
    unitTypeId: quote.unitTypeId,
    ratePlanId: quote.ratePlanId,
    checkIn: quote.checkIn,
    checkOut: quote.checkOut,
    adults: quote.adults,
    children: quote.children,
    childrenAges: quote.childrenAges,
    guestId: ctx.guestId,
    opportunityId: ctx.opportunityId,
    createdByType: "ai" as const,
    today: ctx.today,
    now: ctx.now,
  };
  // Precio normal: el que se le cotizó, si sigue valiendo; si venció, el de hoy.
  let normalCents = quote.normalCents ?? quote.totalCents;
  if (quote.validUntil && Date.parse(quote.validUntil) <= ctx.now.getTime()) {
    const fresh = await simulateQuote(ctx.db, input);
    if (!fresh.ok) return notAvailable(ctx);
    normalCents = fresh.totalCents;
  }

  const stay = `${quote.unitType}, ${dayLabel(quote.checkIn)} al ${dayLabel(quote.checkOut)}, ${peopleLabel(quote)}`;
  const money = (cents: number) => formatMoney(cents, ctx.currency);
  const seen = capture
    ? checkCapture(
        capture,
        { ...quote, currency: ctx.currency },
        { name: ctx.propertyName, units: (units ?? []).map((u) => u.name) },
      )
    : ({
        ok: false,
        reason: "unreadable",
        detail: "no se pudo abrir la imagen",
      } as const);
  const { booking_commission_pct: bookingPct, mp_fee_pct: mpPct } =
    settings.hotel;
  const outcome = seen.ok
    ? decideMatch({
        normalCents,
        bookingCents: seen.cents,
        rule: settings.hotel.booking_rule,
        fees: { bookingPct, mpPct },
      })
    : seen.reason;

  if (outcome === "not_cheaper")
    return {
      matched: false,
      our_total: money(normalCents),
      note: "El precio de la captura no es más bajo que el nuestro: no hay nada que igualar. Decíselo en una frase, con nuestro total, y preguntá si se la reservás.",
    };

  const record = async (extra: Partial<Row>) => {
    if (ctx.sandbox) return;
    const { data: message } = await db
      .from("messages")
      .select("id")
      .eq("conversation_id", ctx.conversationId)
      .eq("direction", "in")
      .eq("media_type", "image")
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data, error } = await ctx.db
      .from("price_matches")
      .insert({
        org_id: ctx.orgId,
        property_id: ctx.propertyId,
        conversation_id: ctx.conversationId,
        message_id: message?.id ?? null,
        unit_type_id: quote.unitTypeId,
        check_in: quote.checkIn,
        check_out: quote.checkOut,
        currency: ctx.currency,
        outcome,
        normal_cents: normalCents,
        booking_cents: seen.ok ? seen.cents : null,
        limit_cents:
          bookingPct !== null && mpPct !== null
            ? matchLimitCents(normalCents, { bookingPct, mpPct })
            : null,
        refundable: seen.ok ? seen.refundable : null,
        detail: seen.ok ? null : seen.detail,
        ...extra,
      })
      .select("id")
      .single();
    if (error) throw new Error(`registrar la igualación: ${error.message}`);
    effects.priceMatchIds.push(data.id);
  };

  if (!seen.ok || outcome !== "matched") {
    // Va al equipo y también lo puede releer el modelo: el límite no se nombra.
    const why = {
      below_limit: "es más bajo de lo que se puede igualar",
      no_fees: "faltan cargar las comisiones en Asistente",
      rule: "el hotel eligió no igualar",
      mismatch: `la captura no coincide: ${seen.ok ? "" : seen.detail}`,
      unreadable: `la captura no se lee bien: ${seen.ok ? "" : seen.detail}`,
      matched: "",
    }[outcome];
    effects.handoff = {
      reason: "Precio más bajo en Booking",
      urgency: "normal",
      summary: `Mandó una captura de Booking${seen.ok ? ` por ${money(seen.cents)}` : ""}. Se le cotizó ${stay}, ${money(normalCents)}. No se igualó: ${why}. La captura está en la charla.`,
    };
    await record({});
    return (effects.priceMatch = {
      matched: false,
      handed_off: true,
      note: "Decile que ese precio no lo podés igualar y que lo consultás con el equipo. No expliques por qué, no nombres límites ni comisiones y no ofrezcas otro precio. El mensaje es solo eso: no repitas la cotización ni preguntes si se la reservás. El equipo ya está avisado.",
    });
  }

  const matchInput = {
    ...input,
    match: { totalCents: seen.cents, normalCents },
  };
  const q = ctx.sandbox
    ? await simulateQuote(ctx.db, matchInput)
    : await createQuote(ctx.db, matchInput);
  if (!q.ok || !q.verified) {
    if (q.ok && !ctx.sandbox)
      await ctx.db.from("quotes").delete().eq("id", q.quoteId);
    return notAvailable(ctx);
  }
  effects.quoteIds.push(q.quoteId);
  await record({ quote_id: q.quoteId });
  // Si el precio normal se cotizó en este mismo turno, la persona no llega a verlo.
  if (effects.quotes.some((x) => x.id === quote.id)) {
    effects.quotes = effects.quotes.filter((x) => x.id !== quote.id);
    effects.quoteIds = effects.quoteIds.filter((id) => id !== quote.id);
    if (!ctx.sandbox) await ctx.db.from("quotes").delete().eq("id", quote.id);
  }
  effects.quotes.push({
    ...quote,
    id: q.quoteId,
    totalCents: q.totalCents,
    depositCents: q.depositCents,
    validUntil: q.validUntil,
    linkExpiresAt: null,
    normalCents,
  });
  if (ctx.opportunityId && !ctx.sandbox)
    await ctx.db
      .from("opportunities")
      .update({ estimated_value_cents: q.totalCents })
      .eq("id", ctx.opportunityId);
  return (effects.priceMatch = {
    matched: true,
    quote_id: q.quoteId,
    stay,
    total: money(q.totalCents),
    deposit: money(q.depositCents),
    ...(seen.refundable === false
      ? {
          non_refundable: `La tarifa de Booking es no reembolsable y la nuestra no es igual: aclaralo sí o sí, en una frase, con la política de cancelación completa tal como figura en Políticas ("Acá la reservás con la seña de ${money(q.depositCents)} y con nuestra política de cancelación: ..."). Si no está cargada, decí solo que va con seña.`,
        }
      : {}),
    note: "Decile que se lo igualás, con el total, y preguntá si se la reservás. El link va recién cuando diga que sí, con este quote_id. Sobre este precio no corre otra diferencia por medio de pago. No digas cómo se decide ni si hay margen, y no ofrezcas bajar más.",
  });
}

function notAvailable(ctx: SellerContext): Result {
  ctx.effects.unavailable = true;
  return {
    error:
      "Esa estadía ya no está libre: no se puede igualar. Decíselo en una frase y ofrecé la alternativa más cercana.",
  };
}
