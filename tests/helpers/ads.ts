// Pauta de mentira para un hotel descartable: una cuenta de Meta con una campaña, dos conjuntos y tres
// anuncios, con 60 días de números hasta ayer. Se borra con el hotel.
import { addDays } from "@/domain/booking/stay";
import type { Db } from "./supabase";

export type TestAds = {
  accountId: string;
  campaignId: string;
  /** Ids de la plataforma. */
  campaign: string;
  sets: [string, string];
  ads: [string, string, string];
};
export type Place = {
  orgId: string;
  propertyId: string;
  run: string;
  today: string;
};

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>) {
  const { data, error } = await p;
  if (error) throw error;
  return data as NonNullable<T>;
}

/** Por día y por anuncio: $ 1.000 de gasto, 1.000 impresiones, 500 personas, 20 clics, 2 charlas. */
export const DAILY = {
  spend_cents: 1_000_00,
  impressions: 1000,
  reach: 500,
  frequency: 2,
  clicks: 30,
  outbound_clicks: 20,
  conversations_started: 2,
};

export async function seedAds(db: Db, h: Place, days = 60): Promise<TestAds> {
  const id = (s: string) => `${s}-${h.run}`;
  const t: Omit<TestAds, "accountId" | "campaignId"> = {
    campaign: id("c"),
    sets: [id("s1"), id("s2")],
    ads: [id("a1"), id("a2"), id("a3")],
  };
  const org_id = h.orgId;
  const account = await must(
    db
      .from("ad_accounts")
      .insert({
        org_id,
        property_id: h.propertyId,
        platform: "meta",
        external_id: `act_${h.run}`,
        name: "Cuenta de prueba",
        currency: "ARS",
        status: "active",
      })
      .select("id")
      .single(),
  );
  const campaign = await must(
    db
      .from("ad_campaigns")
      .insert({
        org_id,
        ad_account_id: account.id,
        platform: "meta",
        external_id: t.campaign,
        name: `Escapadas ${h.run}`,
        status: "ACTIVE",
      })
      .select("id")
      .single(),
  );
  const sets = await must(
    db
      .from("ad_sets")
      .insert(
        t.sets.map((external_id, i) => ({
          org_id,
          campaign_id: campaign.id,
          external_id,
          name: `Conjunto ${i + 1} ${h.run}`,
          status: "ACTIVE",
        })),
      )
      .select("id, external_id"),
  );
  const setOf = [t.sets[0], t.sets[0], t.sets[1]];
  await must(
    db
      .from("ads")
      .insert(
        t.ads.map((external_id, i) => ({
          org_id,
          ad_set_id: sets.find((s) => s.external_id === setOf[i])!.id,
          external_id,
          name: `Anuncio ${i + 1} ${h.run}`,
          status: "ACTIVE",
        })),
      )
      .select("id"),
  );
  const rows = Array.from({ length: days }, (_, n) => {
    const row = (level: string, external_id: string, times: number) => ({
      ...Object.fromEntries(
        Object.entries(DAILY).map(([k, v]) => [
          k,
          k === "frequency" ? v : v * times,
        ]),
      ),
      org_id,
      ad_account_id: account.id,
      platform: "meta" as const,
      date: addDays(h.today, -1 - n),
      level,
      external_id,
    });
    return [
      ...t.ads.map((a) => row("ad", a, 1)),
      row("adset", t.sets[0], 2),
      row("adset", t.sets[1], 1),
      row("campaign", t.campaign, 3),
    ];
  }).flat();
  await must(db.from("ad_insights_daily").insert(rows).select("date"));
  return { ...t, accountId: account.id, campaignId: campaign.id };
}

/** Una consulta que llegó por WhatsApp desde un anuncio, hace `ago` días. */
export async function seedLead(
  db: Db,
  h: Place,
  o: { adId: string; ago: number; n: number; qualified?: boolean },
): Promise<string> {
  const base = { org_id: h.orgId, property_id: h.propertyId };
  const at = new Date(Date.now() - o.ago * 86_400_000).toISOString();
  const guest = await must(
    db
      .from("guests")
      .insert({ org_id: h.orgId, first_name: "Consulta", last_name: `${o.n}` })
      .select("id")
      .single(),
  );
  const conversation = await must(
    db
      .from("conversations")
      .insert({
        ...base,
        guest_id: guest.id,
        channel: "whatsapp",
        external_thread_id: `pauta-${h.run}-${o.n}`,
        referral: {
          source_id: o.adId,
          source_type: "ad",
          ctwa_clid: `clid-${h.run}-${o.n}`,
        },
      })
      .select("id")
      .single(),
  );
  const opportunity = await must(
    db
      .from("opportunities")
      .insert({
        ...base,
        guest_id: guest.id,
        conversation_id: conversation.id,
        created_at: at,
        qualified_at: o.qualified === false ? null : at,
      })
      .select("id")
      .single(),
  );
  return opportunity.id;
}
