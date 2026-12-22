// Anuncios y reglas contra la base: nada queda activo sin aprobación, un doble pedido no sube dos veces,
// una regla en modo prueba no toca la cuenta, el enfriamiento frena la repetición y solo Full House
// puede hacer que una regla actúe.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ingestMessage } from "@/domain/messaging/inbound";
import {
  approvePublication,
  newAdCode,
  publishPaused,
} from "@/integrations/ad-publish";
import { evaluateAdRules } from "@/integrations/ad-rules";
import { seedAds, type TestAds } from "../helpers/ads";
import {
  adminClient,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from "../helpers/supabase";
import {
  createWebHotel,
  deleteWebHotel,
  type WebHotel,
} from "../helpers/web-hotel";

const db = adminClient();
let h: WebHotel;
let ads: TestAds;
let owner: TestUser;
let agency: TestUser;
let stranger: TestUser;
let setId: string;
let creativeId: string;
let account: string;

type Sent = { url: string; method: string; body: Record<string, unknown> };
/** Meta de mentira: anota lo que le piden y contesta lo mínimo. */
function fakeMeta(sent: Sent[], failOn?: RegExp) {
  return async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const raw = init?.body ? String(init.body) : "";
    const body = raw.startsWith("{")
      ? (JSON.parse(raw) as Record<string, unknown>)
      : Object.fromEntries(new URLSearchParams(raw));
    sent.push({ url: u, method: init?.method ?? "GET", body });
    const reply = (x: unknown, status = 200) =>
      new Response(JSON.stringify(x), {
        status,
        headers: { "content-type": "application/json" },
      });
    if (failOn?.test(u))
      return reply({ error: { message: "no", code: 100 } }, 400);
    if (u.includes("/adcreatives")) return reply({ id: "creative-1" });
    if (/\/ads(\?|$)/.test(u)) return reply({ id: `ad-${h.run}` });
    if (u.includes("destination_type"))
      return reply({
        destination_type: "WHATSAPP",
        promoted_object: { page_id: "77" },
      });
    return reply({ success: true });
  };
}

async function draft(media: string | null = "hash-1") {
  const { data, error } = await db
    .from("ad_publications")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      creative_id: creativeId,
      ad_set_id: setId,
      ad_name: `FH | Prueba ${newAdCode()}`,
      headline: "Dormir sin ruido",
      body: "Si son una pareja que duerme poco, escribinos.",
      wa_message: "Hola, iríamos del __ al __ y somos __ personas.",
      ad_code: newAdCode(),
      external_media_id: media,
    })
    .select("id, ad_code")
    .single();
  if (error) throw error;
  return data;
}
const read = async (id: string) =>
  (await db.from("ad_publications").select("*").eq("id", id).single()).data!;
const demo = (is_demo: boolean) =>
  db.from("properties").update({ is_demo }).eq("id", h.propertyId);

const SPENT = {
  metric: "spend_without_deposit",
  op: ">",
  value: 2,
  unit: "x_target",
  days: 7,
  every_day: false,
};
async function rule(over: Record<string, unknown> = {}) {
  const { data, error } = await db
    .from("automation_rules")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      name: "Gastó 2 veces el objetivo sin seña",
      scope: { level: "ad" },
      condition: SPENT,
      action: "pause",
      active: true,
      ...over,
    } as never)
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}
const runsOf = async (id: string) =>
  (
    await db
      .from("rule_runs")
      .select("target_external_id, matched, dry_run, action_taken, details")
      .eq("rule_id", id)
      .eq("matched", true)
  ).data!;
const adStatus = async () =>
  (
    await db
      .from("ads")
      .select("external_id, status")
      .in("external_id", ads.ads)
      .order("external_id")
  ).data!.map((a) => a.status);

beforeAll(async () => {
  h = await createWebHotel(db);
  ads = await seedAds(db, h, 10);
  vi.stubEnv("META_SYSTEM_USER_TOKEN", "token-de-mentira");
  vi.stubEnv("META_ADS_MODE", "mock");
  const { data: set } = await db
    .from("ad_sets")
    .select("id")
    .eq("external_id", ads.sets[0])
    .single();
  setId = set!.id;
  const { data: acc } = await db
    .from("ad_accounts")
    .select("external_id")
    .eq("id", ads.accountId)
    .single();
  account = acc!.external_id;
  const { data: c, error } = await db
    .from("creatives")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      name: "Foto",
      kind: "image",
      format: "static",
      asset_paths: ["x/y.jpg"],
    })
    .select("id")
    .single();
  if (error) throw error;
  creativeId = c.id;
  // Gasto de 7 días por anuncio: $ 7.000. Con objetivo de $ 2.500, 2 veces son $ 5.000.
  const { data: p } = await db
    .from("properties")
    .select("settings")
    .eq("id", h.propertyId)
    .single();
  await db
    .from("properties")
    .update({
      settings: {
        ...(p!.settings as object),
        ad_targets: { deposit_cents: 2_500_00 },
      },
    })
    .eq("id", h.propertyId);
  owner = await createTestUser(db, "reglas-duenio");
  agency = await createTestUser(db, "reglas-fh");
  stranger = await createTestUser(db, "reglas-ajeno");
  const { data: fullHouse } = await db
    .from("organizations")
    .select("id")
    .eq("slug", "full-house")
    .single();
  const { error: noRoles } = await db.from("memberships").insert([
    { user_id: owner.id, org_id: h.orgId, role: "owner" },
    { user_id: agency.id, org_id: fullHouse!.id, role: "agency_admin" },
  ]);
  if (noRoles) throw noRoles;
}, 120_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await deleteTestUsers(db, [owner, agency, stranger]);
  await deleteWebHotel(db, h);
}, 60_000);

describe("anuncios", () => {
  it("la base no deja un anuncio activo sin quién lo aprobó", async () => {
    const { id } = await draft();
    const { error } = await db
      .from("ad_publications")
      .update({ status: "active" })
      .eq("id", id);
    expect(error?.message).toContain("ad_publications_approved");
  });

  it("en la demo no sale nada a Meta, queda en pausa y aprobar deja registro", async () => {
    vi.stubEnv("META_ADS_MODE", "live");
    const sent: Sent[] = [];
    const fetch = fakeMeta(sent);
    const { id } = await draft();
    const early = await approvePublication(db, id, agency, { fetch });
    expect(early.ok).toBe(false);
    expect(await publishPaused(db, id, { fetch })).toMatchObject({
      status: "paused",
      simulated: true,
    });
    const { data: ad } = await db
      .from("ads")
      .select("status, creative_id")
      .eq("external_id", `sim-${id}`)
      .single();
    expect(ad).toEqual({ status: "PAUSED", creative_id: creativeId });
    expect(await approvePublication(db, id, agency, { fetch })).toEqual({
      ok: true,
      simulated: true,
    });
    expect(await read(id)).toMatchObject({
      status: "active",
      approved_by: agency.id,
      approved_by_email: agency.email,
    });
    const { data: log } = await db
      .from("audit_log")
      .select("action, user_id")
      .eq("entity_id", id);
    expect(log).toEqual([{ action: "ad_approved", user_id: agency.id }]);
    expect((await approvePublication(db, id, agency, { fetch })).ok).toBe(
      false,
    );
    expect(sent).toEqual([]);
    await db.from("ads").delete().eq("external_id", `sim-${id}`);
  });

  it("de verdad: sube en pausa una sola vez, y se activa recién al aprobar", async () => {
    await demo(false);
    vi.stubEnv("META_ADS_MODE", "live");
    const sent: Sent[] = [];
    const fetch = fakeMeta(sent);
    const { id, ad_code } = await draft();
    const both = await Promise.all([
      publishPaused(db, id, { fetch }),
      publishPaused(db, id, { fetch }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual(["busy", "paused"]);
    const created = sent.filter((s) => /\/ads(\?|$)/.test(s.url));
    expect(created).toHaveLength(1);
    expect(created[0]!.url).toContain(account);
    expect(created[0]!.body).toMatchObject({ status: "PAUSED" });
    expect(JSON.stringify(sent)).not.toContain('"ACTIVE"');
    expect(JSON.stringify(sent)).toContain(`ref:${ad_code}`);
    sent.length = 0;
    expect((await approvePublication(db, id, agency, { fetch })).ok).toBe(true);
    expect(sent.map((s) => s.body.status)).toEqual(["ACTIVE"]);
    expect(sent[0]!.url).toContain(`ad-${h.run}`);
  });

  it("si Meta falla a mitad de camino, reintentar sigue desde donde quedó", async () => {
    await db.from("ads").delete().eq("external_id", `ad-${h.run}`);
    const sent: Sent[] = [];
    const { id } = await draft();
    const bad = await publishPaused(db, id, {
      fetch: fakeMeta(sent, /\/ads(\?|$)/),
    });
    expect(bad.status).toBe("failed");
    expect(await read(id)).toMatchObject({
      status: "failed",
      external_creative_id: "creative-1",
    });
    sent.length = 0;
    const ok = await publishPaused(db, id, { fetch: fakeMeta(sent) });
    expect(ok.status).toBe("paused");
    expect(sent.some((s) => s.url.includes("adcreatives"))).toBe(false);
  });

  it("el código del mensaje une la consulta con su anuncio y no se ve en la bandeja", async () => {
    const { data: p } = await db
      .from("ad_publications")
      .select("ad_code, external_ad_id")
      .eq("property_id", h.propertyId)
      .eq("external_ad_id", `ad-${h.run}`)
      .limit(1)
      .single();
    const thread = `549351${h.run.replace(/\D/g, "").padEnd(7, "1").slice(0, 7)}`;
    await ingestMessage(db, {
      orgId: h.orgId,
      propertyId: h.propertyId,
      isDemo: false,
      channel: "whatsapp",
      threadId: thread,
      externalId: `wamid-${h.run}`,
      identifiers: { phone: `+${thread}` },
      sentAt: new Date().toISOString(),
      text: `Hola, iríamos del 3 al 5. ref:${p!.ad_code}`,
    });
    const { data: c } = await db
      .from("conversations")
      .select("referral, messages(body)")
      .eq("external_thread_id", thread)
      .eq("org_id", h.orgId)
      .single();
    expect(c!.referral).toMatchObject({
      source_type: "ad",
      source_id: p!.external_ad_id,
    });
    expect(c!.messages[0]!.body).not.toContain("ref:");
  });

  it("nadie escribe una publicación con su sesión y otro hotel no la ve", async () => {
    const { data: own } = await owner.client
      .from("ad_publications")
      .select("id")
      .eq("property_id", h.propertyId);
    expect(own!.length).toBeGreaterThan(0);
    const { data: changed } = await owner.client
      .from("ad_publications")
      .update({ status: "discarded" })
      .eq("id", own![0]!.id)
      .select("id");
    expect(changed ?? []).toEqual([]);
    const { data: other } = await stranger.client
      .from("ad_publications")
      .select("id")
      .eq("property_id", h.propertyId);
    expect(other).toEqual([]);
  });
});

describe("reglas", () => {
  it("en modo prueba anota lo que habría hecho y no toca la cuenta; después espera", async () => {
    vi.stubEnv("META_ADS_MODE", "live");
    const sent: Sent[] = [];
    const fetch = fakeMeta(sent);
    const id = await rule();
    const opts = { ruleId: id, fetch };
    const [first] = await evaluateAdRules(db, h.propertyId, opts);
    expect(first).toMatchObject({ matched: 3, acted: 0, cooling: 0 });
    const runs = await runsOf(id);
    expect(runs).toHaveLength(3);
    expect(runs.every((r) => r.dry_run && r.action_taken === "pause")).toBe(
      true,
    );
    expect(runs[0]!.details).toMatchObject({
      value: 7_000_00,
      limit: 5_000_00,
    });
    expect(await adStatus()).toEqual(["ACTIVE", "ACTIVE", "ACTIVE"]);
    // Enseguida: no se pisa con la corrida anterior.
    const [again] = await evaluateAdRules(db, h.propertyId, opts);
    expect(again!.looked).toBe(0);
    // A las 2 horas sigue en espera; a las 25 vuelve a anotar.
    const later = (hours: number) =>
      evaluateAdRules(db, h.propertyId, {
        ...opts,
        now: new Date(Date.now() + hours * 3_600_000),
      });
    expect((await later(2))[0]).toMatchObject({ matched: 3, cooling: 3 });
    expect(await runsOf(id)).toHaveLength(3);
    expect((await later(25))[0]).toMatchObject({ cooling: 0 });
    expect(await runsOf(id)).toHaveLength(6);
    expect(sent).toEqual([]);
    await db.from("automation_rules").delete().eq("id", id);
  });

  it("activa: con Meta apagada no actúa y lo dice", async () => {
    vi.stubEnv("META_ADS_MODE", "mock");
    const id = await rule({ mode: "live", live_at: new Date().toISOString() });
    const [r] = await evaluateAdRules(db, h.propertyId, { ruleId: id });
    expect(r!.acted).toBe(0);
    expect(r!.note).toContain("simulado");
    expect((await runsOf(id)).every((x) => x.dry_run)).toBe(true);
    expect(await adStatus()).toEqual(["ACTIVE", "ACTIVE", "ACTIVE"]);
    await db.from("automation_rules").delete().eq("id", id);
  });

  it("activa: cambia el presupuesto hasta el techo y pausa el anuncio en Meta", async () => {
    vi.stubEnv("META_ADS_MODE", "live");
    const sent: Sent[] = [];
    const fetch = fakeMeta(sent);
    await db
      .from("ad_sets")
      .update({ daily_budget_cents: 5_000_00 })
      .eq("external_id", ads.sets[0]);
    const live = { mode: "live", live_at: new Date().toISOString() };
    const budget = await rule({
      ...live,
      scope: { level: "adset" },
      condition: { ...SPENT, metric: "spend", value: 100, unit: "abs" },
      action: "scale_budget",
      action_params: { pct: 20, max_daily_cents: 5_500_00 },
    });
    const [b] = await evaluateAdRules(db, h.propertyId, {
      ruleId: budget,
      fetch,
    });
    // El segundo conjunto no tiene presupuesto propio: no se toca.
    expect(b).toMatchObject({ matched: 2, acted: 1 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toContain(ads.sets[0]);
    expect(Number(sent[0]!.body.daily_budget)).toBe(5_500_00);
    sent.length = 0;
    const pause = await rule(live);
    const [p] = await evaluateAdRules(db, h.propertyId, {
      ruleId: pause,
      fetch,
    });
    expect(p!.acted).toBe(3);
    expect(sent.map((s) => s.body.status)).toEqual([
      "PAUSED",
      "PAUSED",
      "PAUSED",
    ]);
    expect(await adStatus()).toEqual(["PAUSED", "PAUSED", "PAUSED"]);
  });

  it("el dueño crea reglas en modo prueba, pero no puede hacer que actúen", async () => {
    const row = {
      org_id: h.orgId,
      property_id: h.propertyId,
      name: "Mía",
      action: "alert",
    };
    const live = await owner.client
      .from("automation_rules")
      .insert({ ...row, mode: "live" });
    expect(live.error).not.toBeNull();
    const { data, error } = await owner.client
      .from("automation_rules")
      .insert(row)
      .select("id, mode")
      .single();
    expect(error).toBeNull();
    expect(data!.mode).toBe("dry_run");
    const up = await owner.client
      .from("automation_rules")
      .update({ mode: "live" })
      .eq("id", data!.id)
      .select("id");
    expect(up.data ?? []).toEqual([]);
    const fh = await agency.client
      .from("automation_rules")
      .update({ mode: "live" })
      .eq("id", data!.id)
      .select("id");
    expect(fh.data).toHaveLength(1);
    const back = await owner.client
      .from("automation_rules")
      .update({ action: "pause" })
      .eq("id", data!.id)
      .select("id");
    expect(back.data ?? []).toEqual([]);
  });
});
