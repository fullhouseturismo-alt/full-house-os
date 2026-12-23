// Junta lo que ya está cargado en un alojamiento para la lista de puesta en marcha. Lee con la sesión
// de la persona.
import { addDays } from "@/domain/pms/calendar";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import { RATE_DAYS, type SetupFacts } from "@/domain/setup/steps";
import { toLocalDateString } from "@/lib/dates";
import { fetchAllPages } from "@/lib/supabase/pages";
import type { createClient } from "@/lib/supabase/server";
import { trackingDomains } from "@/lib/web-origin";

type Db = Awaited<ReturnType<typeof createClient>>;

export async function setupFacts(
  db: Db,
  p: { id: string; orgId: string },
  canSeeCosts: boolean,
) {
  const today = toLocalDateString(new Date());
  const only = { count: "exact", head: true } as const;
  const [
    property,
    members,
    types,
    units,
    plans,
    rates,
    policies,
    knowledge,
    integrations,
    channels,
    email,
    offers,
    reservations,
    costs,
  ] = await Promise.all([
    db
      .from("properties")
      .select(
        "id, name, type, city, province, slug, settings, is_demo, organizations(name)",
      )
      .eq("id", p.id)
      .single(),
    db
      .from("memberships")
      .select("id", { count: "exact", head: true })
      .eq("org_id", p.orgId)
      .or(`property_id.is.null,property_id.eq.${p.id}`),
    db.from("unit_types").select("id").eq("property_id", p.id),
    db
      .from("units")
      .select("id", only)
      .eq("property_id", p.id)
      .eq("active", true),
    db
      .from("rate_plans")
      .select("id", only)
      .eq("property_id", p.id)
      .eq("active", true),
    fetchAllPages((a, b) =>
      db
        .from("rates")
        .select("unit_type_id, date")
        .eq("property_id", p.id)
        .gt("price_cents", 0)
        .gte("date", today)
        .lt("date", addDays(today, RATE_DAYS))
        .order("id")
        .range(a, b),
    ),
    db.from("policies").select("topic").eq("property_id", p.id),
    db.from("knowledge_items").select("id", only).eq("property_id", p.id),
    db
      .from("integrations")
      .select("provider")
      .eq("property_id", p.id)
      .eq("status", "active"),
    db
      .from("channel_connections")
      .select("id", only)
      .eq("property_id", p.id)
      .eq("status", "active"),
    db
      .from("email_domains")
      .select("id", only)
      .eq("property_id", p.id)
      .eq("status", "verified"),
    db
      .from("offers")
      .select("id", only)
      .eq("property_id", p.id)
      .eq("active", true),
    db
      .from("reservations")
      .select("id", { count: "exact", head: true })
      .eq("property_id", p.id)
      .gte("check_in", today)
      .in("status", ["confirmed", "tentative"]),
    canSeeCosts
      ? db.from("costs").select("id", only).eq("property_id", p.id)
      : null,
  ]);
  for (const r of [property, members, types, units, plans, rates, policies])
    if (r.error) throw new Error("No se pudo leer la puesta en marcha");
  const row = property.data!;
  const settings = (row.settings ?? {}) as {
    booking_engine?: { enabled?: boolean };
    fiscal?: { cuit?: string };
  };
  const bot = botSettingsFrom(row.settings);
  const days = new Map(
    (types.data ?? []).map((t) => [t.id, new Set<string>()]),
  );
  for (const r of rates.data) days.get(r.unit_type_id)?.add(r.date);
  const providers = new Set((integrations.data ?? []).map((i) => i.provider));
  const facts: SetupFacts = {
    city: row.city,
    province: row.province,
    members: members.count ?? 0,
    unitTypes: days.size,
    units: units.count ?? 0,
    ratePlans: plans.count ?? 0,
    daysWithRates: days.size
      ? Math.min(...[...days.values()].map((s) => s.size))
      : 0,
    policies: (policies.data ?? []).map((x) => x.topic),
    managerPhone: !!bot.manager_phone,
    bankTransfer: !!bot.bank_transfer,
    knowledge: knowledge.count ?? 0,
    mercadoPago: providers.has("mercadopago"),
    whatsapp: providers.has("whatsapp"),
    webEnabled: settings.booking_engine?.enabled === true,
    domains: trackingDomains(row.settings).length,
    channels: channels.count ?? 0,
    emailDomain: (email.count ?? 0) > 0,
    offers: offers.count ?? 0,
    futureReservations: reservations.count ?? 0,
    costs: costs ? (costs.count ?? 0) : null,
    fiscal: !!settings.fiscal?.cuit,
  };
  return { facts, property: row, domains: trackingDomains(row.settings) };
}
