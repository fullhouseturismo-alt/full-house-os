// Arma un hotel de prueba con una fila en cada tabla del modelo (con la clave secreta).
// Sirve para probar el aislamiento de todas las tablas con el mismo patrón.
import type { Db } from "../../helpers/supabase";

type Row = Record<string, unknown>;

/** Tablas con org_id que deben quedar aisladas por hotel, en orden de creación. */
export const ORG_TABLES = [
  "unit_types",
  "units",
  "rate_plans",
  "rates",
  "restrictions",
  "channel_adjustments",
  "payment_price_rules",
  "policies",
  "ical_feeds",
  "inventory_blocks",
  "knowledge_items",
  "personas",
  "guests",
  "guest_identities",
  "events",
  "tracking_refs",
  "conversations",
  "messages",
  "message_templates",
  "opportunities",
  "quotes",
  "reservation_groups",
  "reservations",
  "reservation_units",
  "cash_sessions",
  "folios",
  "folio_items",
  "payments",
  "cash_movements",
  "invoices",
  "guest_registrations",
  "housekeeping_logs",
  "daily_closes",
  "attributions",
  "channel_connections",
  "channel_mappings",
  "ari_sync_log",
  "overbooking_alerts",
  "offers",
  "offer_impressions",
  "orders",
  "tasks",
  "journeys",
  "journey_runs",
  "email_domains",
  "email_templates",
  "segments",
  "email_campaigns",
  "email_sends",
  "email_events",
  "email_preferences",
  "email_signups",
  "gap_fill_proposals",
  "contact_policies",
  "contact_log",
  "consents",
  "suppressions",
  "contact_learning",
  "surveys",
  "survey_responses",
  "feedback_items",
  "reviews",
  "ad_accounts",
  "ad_campaigns",
  "ad_sets",
  "creatives",
  "ads",
  "ad_publications",
  "ad_insights_daily",
  "ad_reach_periods",
  "retargeting_audiences",
  "retargeting_members",
  "automation_rules",
  "rule_runs",
  "integrations",
  "outbox",
  "ai_runs",
  "budgets",
  "costs",
  "kpi_daily",
  "ai_corrections",
  "bot_unknown_questions",
  "quote_followups",
  "bot_suggestions",
  "price_matches",
] as const;

export type OrgTable = (typeof ORG_TABLES)[number];

export type Fixture = {
  rows: Partial<Record<OrgTable, Row>>;
  ids: Partial<Record<OrgTable, string>>;
};

/** Crea una fila por tabla para el hotel (org, propiedad). `tag` hace únicos los textos. */
export async function buildFixture(
  admin: Db,
  org: string,
  prop: string,
  tag: string,
): Promise<Fixture> {
  const rows: Fixture["rows"] = {};
  const ids: Fixture["ids"] = {};
  // El cliente tipado no acepta nombres de tabla dinámicos: acá se usa sin tipos a propósito.
  const db = admin as unknown as {
    from: (t: string) => {
      insert: (r: Row) => {
        select: (c: string) => {
          single: () => Promise<{ data: Row | null; error: unknown }>;
        };
      };
    };
  };

  async function add(table: OrgTable, row: Row, select = "id") {
    const full = { org_id: org, ...row };
    const { data, error } = await db
      .from(table)
      .insert(full)
      .select(select)
      .single();
    if (error)
      throw new Error(
        `No se pudo crear la fila de ${table}: ${JSON.stringify(error)}`,
      );
    rows[table] = full;
    if (data && typeof data.id === "string") ids[table] = data.id;
    return (data?.id as string | undefined) ?? "";
  }

  const P = { property_id: prop };
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

  const unitType = await add("unit_types", { ...P, name: "Cabaña 4" });
  const unit = await add("units", {
    ...P,
    unit_type_id: unitType,
    name: "Cabaña 1",
  });
  const ratePlan = await add("rate_plans", { ...P, name: "Estándar" });
  await add("rates", {
    ...P,
    unit_type_id: unitType,
    rate_plan_id: ratePlan,
    date: today,
    price_cents: 10_000_00,
  });
  await add("restrictions", {
    ...P,
    unit_type_id: unitType,
    date: today,
    min_nights: 2,
  });
  await add("channel_adjustments", {
    ...P,
    channel: "booking",
    adjustment_pct: 15,
  });
  await add("payment_price_rules", {
    ...P,
    method: "cash",
    adjustment_pct: -10,
  });
  await add("policies", {
    ...P,
    topic: "pets",
    text: "Se aceptan mascotas chicas.",
  });
  const feed = await add("ical_feeds", {
    ...P,
    unit_type_id: unitType,
    direction: "import",
    url: "https://example.test/a.ics",
  });
  await add("inventory_blocks", {
    ...P,
    unit_type_id: unitType,
    starts_on: today,
    ends_on: tomorrow,
    source: "ical",
    feed_id: feed,
  });
  await add("knowledge_items", {
    ...P,
    topic: "llegada",
    title: "Cómo llegar",
    content: "Por ruta 5.",
  });
  const persona = await add("personas", { ...P, name: "Familias" });
  const guest = await add("guests", {
    first_name: "Ana",
    email: `ana-${tag}@example.test`,
    persona_id: persona,
  });
  await add("guest_identities", {
    guest_id: guest,
    kind: "email",
    value: `ana-${tag}@example.test`,
    value_hash: "x",
  });
  await add("events", {
    ...P,
    guest_id: guest,
    name: "page_view",
    dedup_key: `pv-${tag}`,
  });
  await add("tracking_refs", {
    ...P,
    code: `QA${tag.slice(0, 6).toUpperCase()}`,
    anonymous_id: `anon-${tag}`,
  });
  const conv = await add("conversations", {
    ...P,
    guest_id: guest,
    channel: "whatsapp",
    external_thread_id: `t-${tag}`,
  });
  const aiRun = await add("ai_runs", {
    ...P,
    purpose: "seller",
    model: "claude-sonnet-5-5",
    conversation_id: conv,
  });
  await add("messages", {
    conversation_id: conv,
    direction: "in",
    sender_type: "guest",
    body: "Hola",
    ai_run_id: aiRun,
  });
  await add("message_templates", {
    ...P,
    name: `bienvenida_${tag}`,
    category: "utility",
    body: "Hola {{1}}",
  });
  const opp = await add("opportunities", {
    ...P,
    guest_id: guest,
    conversation_id: conv,
    unit_type_id: unitType,
  });
  const quote = await add("quotes", {
    ...P,
    opportunity_id: opp,
    guest_id: guest,
    total_cents: 20_000_00,
  });
  await add("price_matches", {
    ...P,
    conversation_id: conv,
    quote_id: quote,
    check_in: "2027-03-09",
    check_out: "2027-03-12",
    currency: "ARS",
    outcome: "matched",
    normal_cents: 25_800_000,
    booking_cents: 23_500_000,
  });
  const group = await add("reservation_groups", { ...P, name: "Grupo" });
  const reservation = await add("reservations", {
    ...P,
    guest_id: guest,
    opportunity_id: opp,
    quote_id: quote,
    group_id: group,
    unit_type_id: unitType,
    rate_plan_id: ratePlan,
    check_in: today,
    check_out: tomorrow,
    channel: "direct_whatsapp",
    status: "confirmed",
    total_cents: 10_000_00,
  });
  await add("reservation_units", {
    ...P,
    reservation_id: reservation,
    unit_id: unit,
    stay: `[${today},${tomorrow})`,
  });
  const session = await add("cash_sessions", { ...P, opening_cents: 0 });
  const folio = await add("folios", {
    ...P,
    reservation_id: reservation,
    guest_id: guest,
  });
  await add("folio_items", {
    folio_id: folio,
    kind: "room_night",
    description: "Noche",
    amount_cents: 10_000_00,
  });
  const payment = await add("payments", {
    ...P,
    reservation_id: reservation,
    folio_id: folio,
    cash_session_id: session,
    provider: "cash",
    amount_cents: 10_000_00,
    status: "approved",
  });
  await add("cash_movements", {
    cash_session_id: session,
    kind: "payment_in",
    method: "cash",
    amount_cents: 10_000_00,
    payment_id: payment,
  });
  await add("invoices", {
    ...P,
    folio_id: folio,
    reservation_id: reservation,
    invoice_type: "B",
    point_of_sale: 1,
    number: 1,
  });
  await add("guest_registrations", {
    ...P,
    reservation_id: reservation,
    guest_id: guest,
    first_name: "Ana",
    last_name: "Pérez",
  });
  await add("housekeeping_logs", { ...P, unit_id: unit, to_status: "clean" });
  await add("daily_closes", { ...P, date: today, status: "done" });
  await add("attributions", {
    ...P,
    reservation_id: reservation,
    model: "ctwa",
    confidence: "verified",
  });
  const connection = await add("channel_connections", {
    ...P,
    provider: "channex",
  });
  await add("channel_mappings", {
    ...P,
    connection_id: connection,
    local_kind: "unit_type",
    local_id: unitType,
    external_id: "x",
  });
  await add("ari_sync_log", {
    ...P,
    connection_id: connection,
    kind: "push_delta",
    status: "ok",
  });
  await add("overbooking_alerts", { ...P, reservation_id: reservation });
  const offer = await add("offers", {
    ...P,
    name: "Desayuno",
    category: "food",
    price_cents: 5_000_00,
  });
  const impression = await add("offer_impressions", {
    ...P,
    offer_id: offer,
    guest_id: guest,
    reservation_id: reservation,
    window: "pre_arrival_72h",
    channel: "whatsapp",
  });
  await add("orders", {
    ...P,
    reservation_id: reservation,
    guest_id: guest,
    offer_impression_id: impression,
  });
  await add("tasks", {
    ...P,
    type: "housekeeping",
    unit_id: unit,
    title: "Repasar cabaña",
  });
  const journey = await add("journeys", {
    ...P,
    key: `pre_llegada_${tag}`,
    name: "Pre llegada",
  });
  await add("journey_runs", {
    journey_id: journey,
    guest_id: guest,
    reservation_id: reservation,
  });
  await add("email_domains", { ...P, domain: `${tag}.example.test` });
  const template = await add("email_templates", { ...P, name: "Base" });
  const segment = await add("segments", { ...P, name: "Familias" });
  const campaign = await add("email_campaigns", {
    ...P,
    name: "Invierno",
    segment_id: segment,
    template_id: template,
  });
  await add("email_sends", {
    ...P,
    campaign_id: campaign,
    guest_id: guest,
    recipient_key: guest,
  });
  await add("email_signups", {
    ...P,
    email: `${tag}@example.test`,
    text_shown: "Quiero recibir novedades",
  });
  await add("email_preferences", { guest_id: guest }, "guest_id");
  await add("gap_fill_proposals", {
    ...P,
    date_from: today,
    date_to: tomorrow,
    occupancy: 0.4,
    target: 0.7,
    free_nights: 3,
    segment_id: segment,
    campaign_id: campaign,
  });
  await add("email_events", {
    campaign_id: campaign,
    guest_id: guest,
    kind: "sent",
  });
  await add("contact_policies", { ...P });
  await add("contact_log", {
    ...P,
    guest_id: guest,
    purpose: "marketing",
    source: "test",
    decision: "sent",
    channel: "email",
    dedup_key: `cl-${tag}`,
  });
  await add("consents", {
    guest_id: guest,
    kind: "marketing_email",
    granted: true,
    source: "test",
  });
  await add("suppressions", {
    guest_id: guest,
    channel: "whatsapp",
    reason: "manual",
  });
  await add("contact_learning", {
    ...P,
    segment: "familias",
    channel: "email",
    purpose: "marketing",
  });
  const survey = await add("surveys", { ...P, kind: "post_stay" });
  await add("survey_responses", {
    ...P,
    survey_id: survey,
    guest_id: guest,
    reservation_id: reservation,
    nps: 9,
  });
  await add("feedback_items", {
    ...P,
    guest_id: guest,
    source: "survey",
    aspect: "limpieza",
    sentiment: 2,
  });
  await add("reviews", {
    ...P,
    platform: "google",
    external_id: `rv-${tag}`,
    rating: 5,
  });
  const account = await add("ad_accounts", {
    ...P,
    platform: "meta",
    external_id: `act-${tag}`,
  });
  const adCampaign = await add("ad_campaigns", {
    ad_account_id: account,
    platform: "meta",
    external_id: `c-${tag}`,
    name: "Campaña",
  });
  const adSet = await add("ad_sets", {
    campaign_id: adCampaign,
    external_id: `s-${tag}`,
    name: "Conjunto",
  });
  const creative = await add("creatives", {
    ...P,
    name: "Video",
    kind: "video",
    persona_id: persona,
  });
  await add("ads", {
    ad_set_id: adSet,
    external_id: `a-${tag}`,
    name: "Anuncio",
    creative_id: creative,
  });
  await add("ad_publications", {
    ...P,
    creative_id: creative,
    ad_set_id: adSet,
    ad_name: "FH | Prueba",
    headline: "Título",
    body: "Texto",
    wa_message: "Hola",
    ad_code: crypto.randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase(),
  });
  await add(
    "ad_insights_daily",
    {
      ad_account_id: account,
      platform: "meta",
      level: "ad",
      external_id: `a-${tag}`,
      date: today,
      spend_cents: 100_00,
    },
    "org_id",
  );
  await add(
    "ad_reach_periods",
    {
      ad_account_id: account,
      platform: "meta",
      level: "ad",
      external_id: `a-${tag}`,
      days: 30,
      until: today,
    },
    "org_id",
  );
  const audience = await add("retargeting_audiences", {
    ...P,
    name: "Público",
  });
  await add(
    "retargeting_members",
    {
      audience_id: audience,
      guest_id: guest,
      until: new Date(Date.now() + 86_400_000).toISOString(),
    },
    "org_id",
  );
  const rule = await add("automation_rules", {
    ...P,
    name: "Pausar caros",
    action: "pause",
  });
  await add("rule_runs", { rule_id: rule });
  await add("integrations", { ...P, provider: "whatsapp" });
  await add("outbox", { kind: "email", payload: {}, dedup_key: `ob-${tag}` });
  await add("budgets", { ...P, kind: "ai", monthly_limit_cents: 100_00 });
  await add("costs", {
    ...P,
    category: "fixed",
    name: "Luz",
    amount_cents: 1_000_00,
    period_month: `${today.slice(0, 7)}-01`,
  });
  await add("kpi_daily", { ...P, date: today }, "org_id");
  await add("ai_corrections", {
    ...P,
    conversation_id: conv,
    draft_text: "Borrador del bot",
    final_text: "Versión final",
  });
  await add("bot_unknown_questions", {
    ...P,
    conversation_id: conv,
    question: "¿Tienen cochera techada?",
  });
  await add("quote_followups", {
    ...P,
    quote_id: quote,
    opportunity_id: opp,
    conversation_id: conv,
    guest_id: guest,
    step: "24h",
    due_at: new Date(Date.now() + 86_400_000).toISOString(),
  });
  await add("bot_suggestions", {
    ...P,
    source: "import_text",
    kind: "knowledge",
    title: "Desayuno",
    content: "Desayuno de 8 a 10.",
  });

  return { rows, ids };
}
