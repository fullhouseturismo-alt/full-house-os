// Gasto de IA del mes sumado en la base (ai_spend_micros). Antes se traían las filas y Supabase
// cortaba en 1000: con más corridas el gasto salía corto y el tope no frenaba. Prueba que suma
// más de 1000 filas y que un hotel no ve el gasto de otro. Todo lo que crea se borra al final.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { aiSpendThisMonth } from "@/ai/client";
import {
  adminClient,
  createTestUser,
  deleteTestUsers,
  runId,
  type TestUser,
} from "../helpers/supabase";

const db = adminClient();
const id = runId();
const RUNS = 1250;
let orgA: string;
let orgB: string;
let propA: string;
let owner: TestUser;
let ownerB: TestUser;

beforeAll(async () => {
  const { data: orgs, error } = await db
    .from("organizations")
    .insert([
      {
        kind: "client",
        name: `Gasto A ${id}`,
        slug: `gasto-a-${id}`,
        is_demo: true,
      },
      {
        kind: "client",
        name: `Gasto B ${id}`,
        slug: `gasto-b-${id}`,
        is_demo: true,
      },
    ])
    .select("id, slug");
  if (error) throw error;
  orgA = orgs.find((o) => o.slug.startsWith("gasto-a"))!.id;
  orgB = orgs.find((o) => o.slug.startsWith("gasto-b"))!.id;
  const { data: prop, error: pErr } = await db
    .from("properties")
    .insert({
      org_id: orgA,
      name: "Gasto Prueba",
      slug: `gasto-hotel-${id}`,
      is_demo: true,
    })
    .select("id")
    .single();
  if (pErr) throw pErr;
  propA = prop.id;
  owner = await createTestUser(db, "gasto-a");
  ownerB = await createTestUser(db, "gasto-b");
  await db.from("memberships").insert([
    { user_id: owner.id, org_id: orgA, role: "owner" },
    { user_id: ownerB.id, org_id: orgB, role: "owner" },
  ]);
  // 1250 corridas de 3 millonésimas cada una: 3750 en total.
  const rows = Array.from({ length: RUNS }, () => ({
    org_id: orgA,
    property_id: propA,
    purpose: "test_gasto",
    model: "claude-haiku-5-5",
    cost_micros: 3,
  }));
  const { error: rErr } = await db.from("ai_runs").insert(rows);
  if (rErr) throw rErr;
}, 60_000);

afterAll(async () => {
  await deleteTestUsers(db, [owner, ownerB]);
  await db.from("organizations").delete().in("id", [orgA, orgB]);
});

describe("gasto de IA del mes", () => {
  it("suma todas las corridas aunque pasen de 1000", async () => {
    expect(await aiSpendThisMonth(db, propA)).toBe(RUNS * 3);
  });

  it("el dueño del hotel ve su gasto", async () => {
    const { data, error } = await owner.client.rpc("ai_spend_micros", {
      p_property_id: propA,
      p_since: "2000-01-01T00:00:00Z",
    });
    expect(error).toBeNull();
    expect(Number(data)).toBe(RUNS * 3);
  });

  it("otro hotel no ve ese gasto", async () => {
    const { data, error } = await ownerB.client.rpc("ai_spend_micros", {
      p_property_id: propA,
      p_since: "2000-01-01T00:00:00Z",
    });
    expect(error).toBeNull();
    expect(Number(data)).toBe(0);
  });

  it("sin login no se puede llamar", async () => {
    const { anonClient } = await import("../helpers/supabase");
    const { error } = await anonClient().rpc("ai_spend_micros", {
      p_property_id: propA,
      p_since: "2000-01-01T00:00:00Z",
    });
    expect(error).not.toBeNull();
  });
});
