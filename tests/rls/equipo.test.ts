// Equipo: quién puede dar accesos, y que nadie pueda ganar más de los que tiene.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminClient,
  createTestUser,
  deleteTestUsers,
  runId,
  type TestUser,
} from "../helpers/supabase";

const db = adminClient();
const id = runId();
let org = "";
let otherOrg = "";
let one = "";
let foreign = "";
let owner: TestUser;
let limitedOwner: TestUser;
let manager: TestUser;
let guestUser: TestUser;

beforeAll(async () => {
  const { data: orgs } = await db
    .from("organizations")
    .insert(
      ["a", "b"].map((x) => ({
        kind: "client" as const,
        name: `Equipo ${x}`,
        slug: `equipo-${x}-${id}`,
        is_demo: true,
      })),
    )
    .select("id, slug")
    .throwOnError();
  org = orgs.find((o) => o.slug === `equipo-a-${id}`)!.id;
  otherOrg = orgs.find((o) => o.slug === `equipo-b-${id}`)!.id;
  const { data: props } = await db
    .from("properties")
    .insert(
      [org, otherOrg].map((o, i) => ({
        org_id: o,
        name: `Equipo ${i}`,
        slug: `equipo-${i}-${id}`,
        is_demo: true,
      })),
    )
    .select("id, org_id")
    .throwOnError();
  one = props.find((p) => p.org_id === org)!.id;
  foreign = props.find((p) => p.org_id === otherOrg)!.id;
  owner = await createTestUser(db, "eq-duenio");
  limitedOwner = await createTestUser(db, "eq-limitado");
  manager = await createTestUser(db, "eq-encargado");
  guestUser = await createTestUser(db, "eq-nuevo");
  await db
    .from("memberships")
    .insert([
      { org_id: org, user_id: owner.id, role: "owner" },
      {
        org_id: org,
        user_id: limitedOwner.id,
        role: "owner",
        property_id: one,
      },
      { org_id: org, user_id: manager.id, role: "manager" },
    ])
    .throwOnError();
});
afterAll(async () => {
  await db.from("organizations").delete().in("id", [org, otherOrg]);
  await deleteTestUsers(db, [owner, limitedOwner, manager, guestUser]);
});

const add = (
  u: TestUser,
  over: {
    org_id?: string;
    property_id?: string | null;
    role?: "manager" | "agency_admin";
  } = {},
) =>
  u.client
    .from("memberships")
    .insert({
      org_id: org,
      user_id: guestUser.id,
      role: "manager",
      property_id: one,
      ...over,
    })
    .select("id");

describe("dar accesos", () => {
  it("el encargado y el dueño de un solo alojamiento no pueden", async () => {
    expect((await add(manager)).error).not.toBeNull();
    expect(
      (await add(limitedOwner, { property_id: null })).error,
    ).not.toBeNull();
    const { data } = await limitedOwner.client
      .from("memberships")
      .update({ property_id: null })
      .eq("user_id", limitedOwner.id)
      .select("id");
    expect(data ?? []).toHaveLength(0);
  });
  it("el dueño no puede darlos en otra empresa, con un alojamiento ajeno ni como Full House", async () => {
    expect((await add(owner, { org_id: otherOrg })).error).not.toBeNull();
    expect((await add(owner, { property_id: foreign })).error).not.toBeNull();
    expect((await add(owner, { role: "agency_admin" })).error).not.toBeNull();
  });
  it("el dueño suma, cambia y saca", async () => {
    const { data, error } = await add(owner);
    expect(error).toBeNull();
    const m = data![0]!.id;
    const seen = await guestUser.client.from("properties").select("id");
    expect(seen.data).toEqual([{ id: one }]);
    const changed = await owner.client
      .from("memberships")
      .update({ role: "housekeeping" })
      .eq("id", m)
      .select("role");
    expect(changed.data).toEqual([{ role: "housekeeping" }]);
    await owner.client.from("memberships").delete().eq("id", m).throwOnError();
    const after = await guestUser.client.from("properties").select("id");
    expect(after.data).toEqual([]);
  });
});

describe("perfil", () => {
  it("nadie puede ponerse el email de otra persona", async () => {
    const { error } = await guestUser.client
      .from("profiles")
      .update({ email: "duenio@example.test" })
      .eq("user_id", guestUser.id);
    expect(error).not.toBeNull();
    const { data } = await db
      .from("profiles")
      .select("email")
      .eq("user_id", guestUser.id)
      .single();
    expect(data?.email).toBe(guestUser.email);
  });
  it("el nombre sí se puede cambiar, y solo el propio", async () => {
    const { error } = await guestUser.client
      .from("profiles")
      .update({ full_name: "Nico" })
      .eq("user_id", guestUser.id);
    expect(error).toBeNull();
    const other = await guestUser.client
      .from("profiles")
      .update({ full_name: "Nico" })
      .eq("user_id", owner.id)
      .select("user_id");
    expect(other.data ?? []).toHaveLength(0);
  });
});
