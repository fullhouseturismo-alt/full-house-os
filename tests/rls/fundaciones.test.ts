// Aislamiento entre hoteles en las tablas del día 1: organizations, agency_clients,
// properties, memberships, profiles y audit_log. Dos hoteles (A y B) y un usuario de
// Full House que opera solo A, con acceso "solo comercial".
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminClient,
  createTestUser,
  deleteTestUsers,
  runId,
  type Db,
  type TestUser,
} from "../helpers/supabase";

const admin: Db = adminClient();
const id = runId();

let agencyId: string;
let orgA: string;
let orgB: string;
let propA: string;
let propB: string;
let ownerA: TestUser;
let ownerB: TestUser;
let agencyUser: TestUser;
let anon: Db;

beforeAll(async () => {
  const { data: agency, error } = await admin
    .from("organizations")
    .select("id")
    .eq("slug", "full-house")
    .single();
  if (error) throw error;
  agencyId = agency.id;

  const { data: orgs, error: orgError } = await admin
    .from("organizations")
    .insert([
      {
        kind: "client",
        name: `RLS A ${id}`,
        slug: `rls-a-${id}`,
        is_demo: true,
      },
      {
        kind: "client",
        name: `RLS B ${id}`,
        slug: `rls-b-${id}`,
        is_demo: true,
      },
    ])
    .select("id, slug");
  if (orgError) throw orgError;
  orgA = orgs.find((o) => o.slug === `rls-a-${id}`)!.id;
  orgB = orgs.find((o) => o.slug === `rls-b-${id}`)!.id;

  const { data: props, error: propError } = await admin
    .from("properties")
    .insert([
      {
        org_id: orgA,
        name: "Hotel A",
        slug: `rls-hotel-a-${id}`,
        is_demo: true,
      },
      {
        org_id: orgB,
        name: "Hotel B",
        slug: `rls-hotel-b-${id}`,
        is_demo: true,
      },
    ])
    .select("id, org_id");
  if (propError) throw propError;
  propA = props.find((p) => p.org_id === orgA)!.id;
  propB = props.find((p) => p.org_id === orgB)!.id;

  ownerA = await createTestUser(admin, "owner-a");
  ownerB = await createTestUser(admin, "owner-b");
  agencyUser = await createTestUser(admin, "agency");

  const { error: memError } = await admin.from("memberships").insert([
    { user_id: ownerA.id, org_id: orgA, role: "owner" },
    { user_id: ownerB.id, org_id: orgB, role: "owner" },
    { user_id: agencyUser.id, org_id: agencyId, role: "agency_admin" },
  ]);
  if (memError) throw memError;

  const { error: linkError } = await admin
    .from("agency_clients")
    .insert({
      agency_org_id: agencyId,
      client_org_id: orgA,
      access_level: "commercial",
    });
  if (linkError) throw linkError;

  const { anonClient } = await import("../helpers/supabase");
  anon = anonClient();
});

afterAll(async () => {
  if (orgA || orgB) {
    await admin
      .from("organizations")
      .delete()
      .in("id", [orgA, orgB].filter(Boolean));
  }
  await deleteTestUsers(admin, [ownerA, ownerB, agencyUser]);
});

describe("organizations", () => {
  it("un dueño ve solo su organización", async () => {
    const { data } = await ownerA.client.from("organizations").select("id");
    const ids = data?.map((o) => o.id) ?? [];
    expect(ids).toContain(orgA);
    expect(ids).not.toContain(orgB);
    expect(ids).not.toContain(agencyId);
  });

  it("un dueño no puede editar la organización de otro", async () => {
    const { data } = await ownerA.client
      .from("organizations")
      .update({ name: "hackeado" })
      .eq("id", orgB)
      .select("id");
    expect(data ?? []).toHaveLength(0);
  });

  it("un dueño no puede crear organizaciones a mano", async () => {
    const { error } = await ownerA.client
      .from("organizations")
      .insert({ kind: "client", name: "Otra", slug: `rls-otra-${id}` });
    expect(error).not.toBeNull();
  });

  it("sin sesión no se ve nada", async () => {
    const { data } = await anon.from("organizations").select("id");
    expect(data ?? []).toHaveLength(0);
  });
});

describe("properties", () => {
  it("un dueño ve solo sus alojamientos", async () => {
    const { data } = await ownerA.client.from("properties").select("id");
    const ids = data?.map((p) => p.id) ?? [];
    expect(ids).toContain(propA);
    expect(ids).not.toContain(propB);
  });

  it("un dueño no puede editar ni borrar alojamientos de otro", async () => {
    const upd = await ownerA.client
      .from("properties")
      .update({ name: "hackeado" })
      .eq("id", propB)
      .select("id");
    expect(upd.data ?? []).toHaveLength(0);
    const del = await ownerA.client
      .from("properties")
      .delete()
      .eq("id", propB)
      .select("id");
    expect(del.data ?? []).toHaveLength(0);
    const { data: still } = await admin
      .from("properties")
      .select("name")
      .eq("id", propB)
      .single();
    expect(still?.name).toBe("Hotel B");
  });

  it("un dueño no puede crear alojamientos en la organización de otro", async () => {
    const { error } = await ownerA.client
      .from("properties")
      .insert({ org_id: orgB, name: "Intruso", slug: `rls-intruso-${id}` });
    expect(error).not.toBeNull();
  });

  it("un dueño sí puede crear alojamientos en su organización", async () => {
    const { data, error } = await ownerA.client
      .from("properties")
      .insert({ org_id: orgA, name: "Anexo A", slug: `rls-anexo-a-${id}` })
      .select("id")
      .single();
    expect(error).toBeNull();
    expect(data?.id).toBeTruthy();
  });
});

describe("Full House", () => {
  it("ve los clientes que opera y no los demás", async () => {
    const { data } = await agencyUser.client.from("properties").select("id");
    const ids = data?.map((p) => p.id) ?? [];
    expect(ids).toContain(propA);
    expect(ids).not.toContain(propB);
  });

  it("con acceso solo comercial no tiene acceso a finanzas", async () => {
    const { data } = await agencyUser.client.rpc("has_finance_access", {
      target: orgA,
    });
    expect(data).toBe(false);
    const { data: owner } = await ownerA.client.rpc("has_finance_access", {
      target: orgA,
    });
    expect(owner).toBe(true);
  });

  it("no puede cambiar su propio nivel de acceso; el dueño sí", async () => {
    const byAgency = await agencyUser.client
      .from("agency_clients")
      .update({ access_level: "full" })
      .eq("client_org_id", orgA)
      .select("client_org_id");
    expect(byAgency.data ?? []).toHaveLength(0);

    const byOwner = await ownerA.client
      .from("agency_clients")
      .update({ access_level: "full" })
      .eq("client_org_id", orgA)
      .select("access_level");
    expect(byOwner.data?.[0]?.access_level).toBe("full");
  });

  it("un dueño no puede darse alta de clientes como agencia", async () => {
    const { error } = await ownerA.client.rpc("create_client_property", {
      p_client_name: "Truco",
      p_property_name: "Truco",
      p_property_slug: `rls-truco-${id}`,
      p_type: "hotel",
      p_city: "",
      p_province: "",
    });
    expect(error).not.toBeNull();
  });
});

describe("memberships", () => {
  it("un dueño no ve las membresías de otro hotel", async () => {
    const { data } = await ownerA.client.from("memberships").select("org_id");
    const orgs = data?.map((m) => m.org_id) ?? [];
    expect(orgs).not.toContain(orgB);
    expect(orgs).not.toContain(agencyId);
  });

  it("un dueño no puede sumarse a otro hotel", async () => {
    const { error } = await ownerA.client
      .from("memberships")
      .insert({ user_id: ownerA.id, org_id: orgB, role: "owner" });
    expect(error).not.toBeNull();
  });

  it("un dueño no puede darse rol de agencia en su hotel", async () => {
    const { error } = await ownerA.client
      .from("memberships")
      .insert({ user_id: ownerB.id, org_id: orgA, role: "agency_admin" });
    expect(error).not.toBeNull();
  });
});

describe("profiles", () => {
  it("se crea el perfil al crear el usuario y no se ven perfiles ajenos", async () => {
    const own = await ownerA.client
      .from("profiles")
      .select("user_id")
      .eq("user_id", ownerA.id);
    expect(own.data).toHaveLength(1);
    const other = await ownerA.client
      .from("profiles")
      .select("user_id")
      .eq("user_id", ownerB.id);
    expect(other.data ?? []).toHaveLength(0);
  });
});

describe("audit_log", () => {
  it("un dueño no puede escribir en la bitácora de otro hotel ni a nombre de otro", async () => {
    const ajeno = await ownerA.client
      .from("audit_log")
      .insert({
        org_id: orgB,
        user_id: ownerA.id,
        action: "test",
        entity: "test",
      });
    expect(ajeno.error).not.toBeNull();

    const suplantado = await ownerA.client
      .from("audit_log")
      .insert({
        org_id: orgA,
        user_id: ownerB.id,
        action: "test",
        entity: "test",
      });
    expect(suplantado.error).not.toBeNull();

    const propio = await ownerA.client
      .from("audit_log")
      .insert({
        org_id: orgA,
        user_id: ownerA.id,
        action: "test",
        entity: "test",
      });
    expect(propio.error).toBeNull();
  });

  it("un dueño no lee la bitácora de otro hotel", async () => {
    await admin
      .from("audit_log")
      .insert({ org_id: orgB, action: "secreto", entity: "test" });
    const { data } = await ownerA.client
      .from("audit_log")
      .select("org_id")
      .eq("org_id", orgB);
    expect(data ?? []).toHaveLength(0);
  });
});
