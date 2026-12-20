// Motor de contacto contra la base (día 14): tres campañas el mismo día dejan salir una sola, la de
// más valor le gana el lugar a una programada, los silencios por reserva futura y por queja frenan la
// venta, y un hotel no lee el panel ni la ocupación de otro ni escribe plantillas a mano.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requestContact, type ContactRequest } from "@/domain/contact";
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
let a: WebHotel;
let b: WebHotel;
let ownerA: TestUser;
let ownerB: TestUser;
// Miércoles 16/12/2026 a las 15 en Argentina: dentro del horario.
const NOW = new Date("2026-12-16T18:00:00Z");
const DAY = 86_400_000;

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>) {
  const { data, error } = await p;
  if (error) throw error;
  return data as NonNullable<T>;
}

let seq = 0;
async function guest(opts: { email?: boolean; whatsapp?: boolean } = {}) {
  const n = ++seq;
  const g = await must(
    db
      .from("guests")
      .insert({
        org_id: a.orgId,
        first_name: `Motor${n}`,
        display_name: `Motor ${n}`,
        email: `motor${n}-${a.run}@example.com`,
        phone_e164: `+54935155${String(10000 + n).slice(-5)}`,
        is_demo: true,
      })
      .select("id")
      .single(),
  );
  const consents = [
    ...(opts.email === false ? [] : ["marketing_email"]),
    ...(opts.whatsapp ? ["marketing_whatsapp"] : []),
  ];
  if (consents.length)
    await must(
      db
        .from("consents")
        .insert(
          consents.map((kind) => ({
            org_id: a.orgId,
            guest_id: g.id,
            kind,
            granted: true,
            source: "test",
            text_shown: "Quiero recibir novedades",
            at: new Date(NOW.getTime() - 30 * DAY).toISOString(),
          })),
        )
        .select("id"),
    );
  return g.id;
}

const base = (
  guestId: string,
  key: string,
  over: Partial<ContactRequest> = {},
): ContactRequest => ({
  orgId: a.orgId,
  propertyId: a.propertyId,
  guestId,
  purpose: "marketing",
  source: "campaign",
  priority: 50,
  allowedChannels: ["email", "whatsapp_template_marketing"],
  window: { notBefore: NOW, notAfter: new Date(NOW.getTime() + 2 * DAY) },
  dedupKey: `${key}-${a.run}`,
  now: NOW,
  ...over,
});

beforeAll(async () => {
  a = await createWebHotel(db);
  b = await createWebHotel(db);
  ownerA = await createTestUser(db, "motor-a");
  ownerB = await createTestUser(db, "motor-b");
  await must(
    db
      .from("memberships")
      .insert([
        { user_id: ownerA.id, org_id: a.orgId, role: "owner" as const },
        { user_id: ownerB.id, org_id: b.orgId, role: "owner" as const },
      ])
      .select("id"),
  );
}, 120_000);

afterAll(async () => {
  await deleteWebHotel(db, a);
  await deleteWebHotel(db, b);
  await deleteTestUsers(db, [ownerA, ownerB].filter(Boolean));
}, 120_000);

describe("motor de contacto en la base", () => {
  it("tres campañas el mismo día al mismo huésped: sale una, las otras quedan frenadas con motivo", async () => {
    const g = await guest();
    const results = [];
    for (const k of ["c1", "c2", "c3"])
      results.push(await requestContact(db, base(g, k)));
    expect(results.map((r) => r.decision)).toEqual([
      "scheduled",
      "rejected",
      "rejected",
    ]);
    expect(results[0]).toMatchObject({ channel: "email", cost: 0 });
    expect(
      results[0]!.decision === "scheduled" && results[0]!.expectedValue,
    ).toBeGreaterThan(0);
    expect(
      results.slice(1).map((r) => r.decision === "rejected" && r.reason),
    ).toEqual(["weekly_cap", "weekly_cap"]);
    const { data: log } = await db
      .from("contact_log")
      .select("decision, reason, expected_value_cents")
      .eq("guest_id", g);
    expect(log).toHaveLength(3);
  });

  it("sin consentimiento de WhatsApp nunca recibe la plantilla de marketing", async () => {
    const g = await guest({ email: false });
    const r = await requestContact(
      db,
      base(g, "sin-wa", { allowedChannels: ["whatsapp_template_marketing"] }),
    );
    expect(r).toMatchObject({ decision: "rejected", reason: "no_consent" });
  });

  it("uno de más valor le gana el lugar a uno programado para el mismo día", async () => {
    const g = await guest();
    const tomorrow = new Date(NOW.getTime() + DAY);
    const window = {
      notBefore: tomorrow,
      notAfter: new Date(NOW.getTime() + 3 * DAY),
    };
    const campaign = await requestContact(db, base(g, "chica", { window }));
    expect(campaign.decision).toBe("scheduled");
    // Seguimiento de una cotización: más chance de reserva, más valor esperado.
    const followup = await requestContact(
      db,
      base(g, "grande", { source: "quote_followup", window }),
    );
    expect(followup.decision).toBe("scheduled");
    const { data: first } = await db
      .from("contact_log")
      .select("decision, reason")
      .eq("id", campaign.logId)
      .single();
    expect(first).toEqual({ decision: "cancelled", reason: "replaced" });
    // Al reintentar la campaña, el motor contesta lo que ya decidió: frenada.
    const again = await requestContact(db, base(g, "chica", { window }));
    expect(again).toMatchObject({ decision: "rejected", reason: "replaced" });
  });

  it("con una reserva por delante: solo una oferta antes de llegar", async () => {
    const g = await guest();
    const checkIn = new Date(NOW.getTime() + 10 * DAY)
      .toISOString()
      .slice(0, 10);
    const checkOut = new Date(NOW.getTime() + 12 * DAY)
      .toISOString()
      .slice(0, 10);
    await must(
      db
        .from("reservations")
        .insert({
          org_id: a.orgId,
          property_id: a.propertyId,
          guest_id: g,
          unit_type_id: a.typeId,
          check_in: checkIn,
          check_out: checkOut,
          adults: 2,
          status: "confirmed",
          channel: "direct_web",
          total_cents: 200_000_00,
          currency: "ARS",
          is_demo: true,
        })
        .select("id"),
    );
    const sale = await requestContact(db, base(g, "venta-futura"));
    expect(sale).toMatchObject({ decision: "rejected", reason: "future_stay" });
    const offer = await requestContact(
      db,
      base(g, "pre-1", { source: "journey", topic: "pre_arrival" }),
    );
    expect(offer.decision).toBe("scheduled");
    const second = await requestContact(
      db,
      base(g, "pre-2", {
        source: "journey",
        topic: "pre_arrival",
        window: {
          notBefore: new Date(NOW.getTime() + 8 * DAY),
          notAfter: new Date(NOW.getTime() + 9 * DAY),
        },
      }),
    );
    expect(second).toMatchObject({
      decision: "rejected",
      reason: "future_stay",
    });
    const service = await requestContact(
      db,
      base(g, "servicio", {
        purpose: "service",
        source: "journey",
        allowedChannels: ["email"],
      }),
    );
    expect(service).toMatchObject({ decision: "scheduled", channel: "email" });
  });

  it("queja en los últimos 60 días: solo recuperación", async () => {
    const g = await guest();
    await must(
      db
        .from("feedback_items")
        .insert({
          org_id: a.orgId,
          property_id: a.propertyId,
          guest_id: g,
          source: "survey",
          aspect: "limpieza",
          sentiment: -2,
          severity: "high",
          quote: "El baño estaba sucio",
        })
        .select("id"),
    );
    expect(await requestContact(db, base(g, "queja-venta"))).toMatchObject({
      decision: "rejected",
      reason: "recovery_only",
    });
    expect(
      await requestContact(
        db,
        base(g, "queja-recupero", { purpose: "recovery" }),
      ),
    ).toMatchObject({ decision: "scheduled" });
  });
});

describe("panel y permisos", () => {
  it("el dueño lee el panel de su hotel y no el de otro", async () => {
    const own = await ownerA.client.rpc("contact_panel", {
      p_property_id: a.propertyId,
      p_from: new Date(NOW.getTime() - 30 * DAY).toISOString(),
    });
    expect(own.error).toBeNull();
    expect(own.data).toHaveProperty("by_week");
    const other = await ownerB.client.rpc("contact_panel", {
      p_property_id: a.propertyId,
      p_from: new Date(NOW.getTime() - 30 * DAY).toISOString(),
    });
    expect(other.error?.code).toBe("42501");
  });

  it("la ocupación por día solo la ve su hotel", async () => {
    const from = NOW.toISOString().slice(0, 10);
    const to = new Date(NOW.getTime() + 6 * DAY).toISOString().slice(0, 10);
    const own = await ownerA.client.rpc("occupancy_by_day", {
      p_property_id: a.propertyId,
      p_from: from,
      p_to: to,
    });
    expect(own.data).toHaveLength(7);
    expect(own.data?.[0]?.units).toBeGreaterThan(0);
    const other = await ownerB.client.rpc("occupancy_by_day", {
      p_property_id: a.propertyId,
      p_from: from,
      p_to: to,
    });
    expect(other.data ?? []).toHaveLength(0);
  });

  it("nadie marca una plantilla como aprobada a mano: el estado lo pone Meta", async () => {
    const { error } = await ownerA.client.from("message_templates").insert({
      org_id: a.orgId,
      property_id: a.propertyId,
      name: "trucha",
      category: "marketing",
      body: "Hola {{1}}",
      status: "approved",
    });
    expect(error?.code).toBe("42501");
  });

  it("el dueño guarda las reglas de su hotel y no las de otro", async () => {
    const own = await ownerA.client
      .from("contact_policies")
      .upsert(
        {
          org_id: a.orgId,
          property_id: a.propertyId,
          weekly_cap: 2,
          occupancy_target: 0.75,
        },
        { onConflict: "property_id" },
      )
      .select("weekly_cap");
    expect(own.error).toBeNull();
    const other = await ownerB.client
      .from("contact_policies")
      .upsert(
        { org_id: a.orgId, property_id: a.propertyId, weekly_cap: 7 },
        { onConflict: "property_id" },
      )
      .select("weekly_cap");
    expect(other.error?.code).toBe("42501");
    await db.from("contact_policies").delete().eq("property_id", a.propertyId);
  });
});
