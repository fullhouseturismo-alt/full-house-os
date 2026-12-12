// Demo de seguimientos y "Plata en la mesa" sobre la demo "Complejo Sierras Demo" (is_demo).
// Idempotente: se puede correr las veces que haga falta.
// - Plantillas de seguimiento como borrador (a aprobar por Meta, categoría marketing).
// - Completa expired_at y paid_at de las cotizaciones demo (columnas nuevas del día 6).
// - Seguimientos enviados en algunas vencidas, recuperadas (seña pagada después de un
//   seguimiento) tomadas de las reservas demo que pagaron después de 23 h, y dos cotizaciones
//   vigentes con sus seguimientos programados.
// Uso suelto: npx dotenv -e .env.local -- tsx supabase/seed/seguimientos.ts
// También lo llama npm run db:seed al final.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../src/lib/supabase/database.types";
import {
  ensureFollowupTemplates,
  followupText,
  scheduleQuoteFollowups,
  type FollowupStep,
} from "../../src/domain/sales/followups";
import { createServiceClient } from "../../src/lib/supabase/service";

type Db = SupabaseClient<Database>;
const H = 3_600_000;
const SLUG = "complejo-sierras-demo";

type Row = Database["public"]["Tables"]["quote_followups"]["Insert"];

function followupRow(
  q: {
    id: string;
    org_id: string;
    property_id: string;
    guest_id: string | null;
    opportunity_id: string | null;
    created_at: string;
  },
  conversationId: string | null,
  step: FollowupStep,
  status: "sent" | "cancelled",
  extra: Partial<Row> = {},
): Row {
  const created = new Date(q.created_at).getTime();
  const offset = step === "24h" ? 22 : step === "72h" ? 72 : 168;
  const due = new Date(created + offset * H).toISOString();
  return {
    org_id: q.org_id,
    property_id: q.property_id,
    quote_id: q.id,
    opportunity_id: q.opportunity_id,
    conversation_id: conversationId,
    guest_id: q.guest_id,
    step,
    due_at: due,
    status,
    is_demo: true,
    created_at: new Date(created + 60_000).toISOString(),
    ...(status === "sent" ? { sent_at: due } : {}),
    ...extra,
  };
}

export async function cargarSeguimientosDemo(
  db: Db,
  propertyId: string,
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const { data: prop } = await db
    .from("properties")
    .select("id, org_id, name, is_demo")
    .eq("id", propertyId)
    .single();
  if (!prop?.is_demo)
    throw new Error("Solo se carga sobre un alojamiento de demostración");

  await ensureFollowupTemplates(db, prop.org_id, prop.id);
  out.plantillas = 3;

  // Columnas nuevas: vencimiento y pago de las cotizaciones demo.
  const { data: expired } = await db
    .from("quotes")
    .select("id, valid_until")
    .eq("property_id", prop.id)
    .eq("status", "expired")
    .is("expired_at", null)
    .not("valid_until", "is", null);
  for (const q of expired ?? [])
    await db
      .from("quotes")
      .update({ expired_at: q.valid_until })
      .eq("id", q.id);
  out.vencidas_completadas = expired?.length ?? 0;

  const { data: paid } = await db
    .from("quotes")
    .select("id, created_at, opportunities(won_at)")
    .eq("property_id", prop.id)
    .eq("status", "paid")
    .is("paid_at", null);
  for (const q of paid ?? []) {
    const paidAt =
      q.opportunities?.won_at ??
      new Date(new Date(q.created_at).getTime() + 2 * H).toISOString();
    await db.from("quotes").update({ paid_at: paidAt }).eq("id", q.id);
  }
  out.pagadas_completadas = paid?.length ?? 0;

  const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const cols =
    "id, org_id, property_id, guest_id, opportunity_id, created_at, paid_at, items, total_cents, guests(first_name), opportunities(conversation_id)";

  // Recuperadas: pagaron más de 23 h después de cotizar. Se les agrega el seguimiento de 24 h
  // (a las 22 h) y, si pagaron después de las 72 h, también ese.
  const { data: paidRecent } = await db
    .from("quotes")
    .select(cols)
    .eq("property_id", prop.id)
    .eq("status", "paid")
    .gte("created_at", since)
    .order("id");
  const recovered = (paidRecent ?? []).filter(
    (q) =>
      q.paid_at && Date.parse(q.paid_at) - Date.parse(q.created_at) > 23 * H,
  );
  // Si la demo no tiene pagos tardíos, algunas reservas demo pasan a pagar a las 26 h o 76 h.
  if (recovered.length < 3) {
    const picks = (paidRecent ?? [])
      .filter((q, i) => i % 12 === 0 && !recovered.includes(q))
      .slice(0, 5 - recovered.length);
    for (const [i, q] of picks.entries()) {
      const late = Date.parse(q.created_at) + (i % 2 === 0 ? 26 : 76) * H;
      if (late > Date.now()) continue;
      q.paid_at = new Date(late).toISOString();
      await db.from("quotes").update({ paid_at: q.paid_at }).eq("id", q.id);
      recovered.push(q);
    }
  }
  const rows: Row[] = [];
  for (const q of recovered) {
    const conv = q.opportunities?.conversation_id ?? null;
    const text = (step: FollowupStep) =>
      followupText({
        step,
        firstName: q.guests?.first_name ?? null,
        propertyName: prop.name,
        unitType: null,
        checkIn: null,
        checkOut: null,
        link: null,
        unitsFreeVerified: null,
        riskReducer: null,
      });
    rows.push(
      followupRow(q, conv, "24h", "sent", {
        channel: "whatsapp_session",
        body: text("24h"),
      }),
    );
    const after72 = Date.parse(q.paid_at!) - Date.parse(q.created_at) > 72 * H;
    rows.push(
      after72
        ? followupRow(q, conv, "72h", "sent", {
            channel: "email",
            body: text("72h"),
          })
        : followupRow(q, conv, "72h", "cancelled", { cancel_reason: "paid" }),
    );
    rows.push(
      followupRow(q, conv, "7d", "cancelled", { cancel_reason: "paid" }),
    );
  }
  out.recuperadas = recovered.length;

  // Vencidas con seguimiento: una de cada tres vencidas recientes recibió el de 24 h.
  const { data: expiredRecent } = await db
    .from("quotes")
    .select(cols)
    .eq("property_id", prop.id)
    .eq("status", "expired")
    .gte("created_at", since)
    .order("id");
  const withFollowup = (expiredRecent ?? []).filter((_, i) => i % 3 === 0);
  for (const q of withFollowup) {
    const conv = q.opportunities?.conversation_id ?? null;
    rows.push(
      followupRow(q, conv, "24h", "sent", {
        channel: "whatsapp_session",
        body: followupText({
          step: "24h",
          firstName: q.guests?.first_name ?? null,
          propertyName: prop.name,
          unitType: null,
          checkIn: null,
          checkOut: null,
          link: null,
          unitsFreeVerified: null,
          riskReducer: null,
        }),
      }),
    );
    rows.push(
      followupRow(q, conv, "72h", "cancelled", {
        cancel_reason: "quote_expired",
      }),
    );
    rows.push(
      followupRow(q, conv, "7d", "cancelled", {
        cancel_reason: "quote_expired",
      }),
    );
  }
  out.vencidas_con_seguimiento = withFollowup.length;
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db
      .from("quote_followups")
      .upsert(rows.slice(i, i + 500), {
        onConflict: "quote_id,step",
        ignoreDuplicates: true,
      });
    if (error) throw new Error(`quote_followups: ${error.message}`);
  }

  // Dos cotizaciones vigentes con seguimientos programados, sobre consultas abiertas de la demo.
  const { data: open } = await db
    .from("opportunities")
    .select("id, org_id, guest_id, conversation_id, estimated_value_cents")
    .eq("property_id", prop.id)
    .eq("is_demo", true)
    .in("stage", ["quoted", "deposit_pending"])
    .not("guest_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(2);
  let vigentes = 0;
  for (const o of open ?? []) {
    const created = new Date(Date.now() - 3 * H).toISOString();
    const validUntil = new Date(Date.now() + 45 * H).toISOString();
    const { data: mine } = await db
      .from("quotes")
      .select("id, status, valid_until")
      .eq("opportunity_id", o.id)
      .eq("items->>seguimiento_demo", "true")
      .maybeSingle();
    const total = Number(o.estimated_value_cents ?? 25_000_000);
    let quoteId = mine?.id ?? null;
    const stillOpen =
      mine &&
      mine.status === "sent" &&
      mine.valid_until &&
      mine.valid_until > new Date().toISOString();
    if (!stillOpen) {
      const fields = {
        status: "sent",
        created_at: created,
        valid_until: validUntil,
        expired_at: null,
        paid_at: null,
      };
      if (quoteId) {
        await db.from("quote_followups").delete().eq("quote_id", quoteId);
        await db.from("quotes").update(fields).eq("id", quoteId);
      } else {
        const { data: q, error } = await db
          .from("quotes")
          .insert({
            ...fields,
            org_id: o.org_id,
            property_id: prop.id,
            guest_id: o.guest_id,
            opportunity_id: o.id,
            currency: "ARS",
            subtotal_cents: total,
            total_cents: total,
            deposit_cents: Math.round(total * 0.3),
            availability_verified: true,
            created_by_type: "ai",
            items: { seguimiento_demo: true },
          })
          .select("id")
          .single();
        if (error) throw new Error(`quotes: ${error.message}`);
        quoteId = q.id;
      }
    }
    if (quoteId) {
      await scheduleQuoteFollowups(db, quoteId);
      vigentes++;
    }
  }
  out.vigentes_con_seguimiento = vigentes;
  return out;
}

async function main() {
  const db = createServiceClient();
  const { data: p } = await db
    .from("properties")
    .select("id")
    .eq("slug", SLUG)
    .single();
  if (!p) throw new Error("No está la demo: corré primero npm run db:seed");
  const r = await cargarSeguimientosDemo(db, p.id);
  console.log("Seguimientos demo:", r);
}

if (
  process.argv[1]?.replace(/\\/g, "/").endsWith("supabase/seed/seguimientos.ts")
) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
