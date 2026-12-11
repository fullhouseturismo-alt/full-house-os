// Resolución de identidad contra la base: une por teléfono escrito distinto, suma
// identidades nuevas, no mezcla hoteles y el código ref pasa la visita web a la ficha.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { track } from "@/domain/events/track";
import { linkRefCode } from "@/domain/identity/ref-code";
import { resolveGuest } from "@/domain/identity/resolve";
import { adminClient, runId } from "../helpers/supabase";

const db = adminClient();
const id = runId();
let orgA: string;
let orgB: string;
let propA: string;

beforeAll(async () => {
  const { data: orgs, error } = await db
    .from("organizations")
    .insert([
      {
        kind: "client",
        name: `Identidad A ${id}`,
        slug: `identidad-a-${id}`,
        is_demo: true,
      },
      {
        kind: "client",
        name: `Identidad B ${id}`,
        slug: `identidad-b-${id}`,
        is_demo: true,
      },
    ])
    .select("id, slug");
  if (error) throw error;
  orgA = orgs.find((o) => o.slug.startsWith("identidad-a"))!.id;
  orgB = orgs.find((o) => o.slug.startsWith("identidad-b"))!.id;
  const { data: prop, error: pe } = await db
    .from("properties")
    .insert({
      org_id: orgA,
      name: "Hotel",
      slug: `identidad-hotel-${id}`,
      is_demo: true,
    })
    .select("id")
    .single();
  if (pe) throw pe;
  propA = prop.id;
});

afterAll(async () => {
  await db.from("organizations").delete().in("id", [orgA, orgB]);
});

describe("resolveGuest", () => {
  it("crea la ficha y la reencuentra con el teléfono escrito de otra forma", async () => {
    const first = await resolveGuest(
      db,
      orgA,
      { phone: "0351 15 444-1122", fbclid: `F${id}` },
      { firstName: "Ana" },
    );
    expect(first.created).toBe(true);
    const second = await resolveGuest(db, orgA, {
      phone: "+54 9 351 444 1122",
      email: "Ana@Example.test",
    });
    expect(second.created).toBe(false);
    expect(second.guestId).toBe(first.guestId);
    const { data: ids } = await db
      .from("guest_identities")
      .select("kind")
      .eq("guest_id", first.guestId);
    expect(ids!.map((i) => i.kind).sort()).toEqual([
      "email",
      "fbclid",
      "phone",
    ]);
    const { data: guest } = await db
      .from("guests")
      .select("email, phone_e164")
      .eq("id", first.guestId)
      .single();
    expect(guest).toEqual({
      email: "ana@example.test",
      phone_e164: "+5493514441122",
    });
  });

  it("el mismo teléfono en otro hotel es otra ficha", async () => {
    const a = await resolveGuest(db, orgA, { phone: "351 4441122" });
    const b = await resolveGuest(db, orgB, { phone: "351 4441122" });
    expect(b.created).toBe(true);
    expect(b.guestId).not.toBe(a.guestId);
  });

  it("si los datos apuntan a dos fichas, avisa el posible duplicado", async () => {
    const x = await resolveGuest(db, orgA, { email: `x-${id}@example.test` });
    const y = await resolveGuest(db, orgA, { phone: "351 7778899" });
    const both = await resolveGuest(db, orgA, {
      phone: "351 7778899",
      email: `x-${id}@example.test`,
    });
    expect(both.guestId).toBe(y.guestId); // el teléfono pesa más que el email
    expect(both.possibleDuplicates).toEqual([x.guestId]);
  });

  it("dos pedidos al mismo tiempo no crean dos fichas", async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        resolveGuest(db, orgA, { phone: "351 6660001" }),
      ),
    );
    expect(new Set(results.map((r) => r.guestId)).size).toBe(1);
    const { data } = await db
      .from("guests")
      .select("id")
      .eq("org_id", orgA)
      .eq("phone_e164", "+5493516660001");
    expect(data).toHaveLength(1);
  });
});

describe("track y código ref", () => {
  it("no duplica un evento repetido y une la visita al escribir por WhatsApp", async () => {
    const anon = `anon-${id}`;
    const ev = {
      orgId: orgA,
      propertyId: propA,
      name: "page_view" as const,
      dedupKey: `web:pv-${id}`,
      source: "web" as const,
      anonymousId: anon,
      clickIds: { fbclid: `R${id}` },
    };
    await track(db, ev);
    await track(db, ev);
    const { data: evs } = await db
      .from("events")
      .select("guest_id, confidence")
      .eq("org_id", orgA)
      .eq("anonymous_id", anon);
    expect(evs).toHaveLength(1);
    expect(evs![0]!.confidence).toBe("verified");

    await db.from("tracking_refs").insert({
      org_id: orgA,
      property_id: propA,
      code: "QAREF1",
      anonymous_id: anon,
      click_ids: { fbclid: `R${id}` },
    });
    const guest = await resolveGuest(db, orgA, { wa_id: "5493519990000" });
    const link = await linkRefCode(
      db,
      orgA,
      "Hola! Quiero consultar ref:QAREF1",
      guest.guestId,
    );
    expect(link?.anonymousId).toBe(anon);
    const { data: after } = await db
      .from("events")
      .select("guest_id")
      .eq("org_id", orgA)
      .eq("anonymous_id", anon);
    expect(after![0]!.guest_id).toBe(guest.guestId);
    const { data: ref } = await db
      .from("tracking_refs")
      .select("guest_id, claimed_at")
      .eq("code", "QAREF1")
      .eq("org_id", orgA)
      .single();
    expect(ref?.guest_id).toBe(guest.guestId);
    expect(ref?.claimed_at).not.toBeNull();
    const { data: ids } = await db
      .from("guest_identities")
      .select("kind")
      .eq("guest_id", guest.guestId);
    expect(ids!.map((i) => i.kind).sort()).toEqual([
      "anonymous_id",
      "fbclid",
      "wa_id",
    ]);
  });
});
