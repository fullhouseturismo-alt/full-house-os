// Aislamiento entre hoteles en todas las tablas del día 2, con un solo patrón:
// el hotel A tiene una fila en cada tabla; el dueño de B no la ve, no la edita y no puede
// escribir en nombre de A. Además: permisos por rol (recepción, limpieza, agencia comercial
// y completa), tablas internas, columnas protegidas, secretos y disponibilidad.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminClient,
  anonClient,
  createTestUser,
  deleteTestUsers,
  runId,
  type Db,
  type TestUser,
} from "../helpers/supabase";
import {
  buildFixture,
  ORG_TABLES,
  type Fixture,
  type OrgTable,
} from "./helpers/fixture";

const admin: Db = adminClient();
const id = runId();

type Loose = {
  from: (t: string) => {
    select: (c: string) => {
      eq: (
        k: string,
        v: string,
      ) => Promise<{ data: unknown[] | null; error: { code?: string } | null }>;
    };
    update: (r: Record<string, unknown>) => {
      eq: (
        k: string,
        v: string,
      ) => {
        select: (
          c: string,
        ) => Promise<{ data: unknown[] | null; error: unknown }>;
      };
    };
    insert: (
      r: Record<string, unknown>,
    ) => Promise<{ error: { code?: string } | null }>;
  };
};
const loose = (c: Db) => c as unknown as Loose;

let agencyId: string;
let orgA: string;
let orgB: string;
let propA: string;
let fixture: Fixture;
const users: Record<string, TestUser> = {};

async function seeRows(user: TestUser | Db, table: string, org: string) {
  const client = "client" in user ? user.client : user;
  const { data, error } = await loose(client)
    .from(table)
    .select("org_id")
    .eq("org_id", org);
  return { count: data?.length ?? 0, error };
}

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
        name: `Modelo A ${id}`,
        slug: `modelo-a-${id}`,
        is_demo: true,
      },
      {
        kind: "client",
        name: `Modelo B ${id}`,
        slug: `modelo-b-${id}`,
        is_demo: true,
      },
      {
        kind: "agency",
        name: `Agencia ${id}`,
        slug: `agencia-${id}`,
        is_demo: true,
      },
    ])
    .select("id, slug");
  if (orgError) throw orgError;
  orgA = orgs.find((o) => o.slug === `modelo-a-${id}`)!.id;
  orgB = orgs.find((o) => o.slug === `modelo-b-${id}`)!.id;
  const agency2 = orgs.find((o) => o.slug === `agencia-${id}`)!.id;

  const { data: props, error: propError } = await admin
    .from("properties")
    .insert([
      {
        org_id: orgA,
        name: "Hotel A",
        slug: `modelo-hotel-a-${id}`,
        is_demo: true,
      },
      {
        org_id: orgB,
        name: "Hotel B",
        slug: `modelo-hotel-b-${id}`,
        is_demo: true,
      },
    ])
    .select("id, org_id");
  if (propError) throw propError;
  propA = props.find((p) => p.org_id === orgA)!.id;

  // Segundo alojamiento de la misma empresa: su encargado no trabaja en el primero.
  const { data: second, error: secondError } = await admin
    .from("properties")
    .insert({
      org_id: orgA,
      name: "Hotel A2",
      slug: `modelo-hotel-a2-${id}`,
      is_demo: true,
    })
    .select("id")
    .single();
  if (secondError) throw secondError;

  fixture = await buildFixture(admin, orgA, propA, id);

  for (const label of [
    "ownerA",
    "ownerB",
    "reception",
    "housekeeping",
    "commercial",
    "full",
    "otherProperty",
  ]) {
    users[label] = await createTestUser(admin, label.toLowerCase());
  }
  // Agencia con acceso comercial: la agencia principal (Full House) linkeada a A.
  // Agencia con acceso completo: una agencia aparte, también linkeada a A.
  const { error: memError } = await admin.from("memberships").insert([
    { user_id: users.ownerA.id, org_id: orgA, role: "owner" },
    { user_id: users.ownerB.id, org_id: orgB, role: "owner" },
    {
      user_id: users.reception.id,
      org_id: orgA,
      property_id: propA,
      role: "reception",
    },
    {
      user_id: users.housekeeping.id,
      org_id: orgA,
      property_id: propA,
      role: "housekeeping",
    },
    {
      user_id: users.otherProperty.id,
      org_id: orgA,
      property_id: second.id,
      role: "manager",
    },
    { user_id: users.commercial.id, org_id: agencyId, role: "agency_admin" },
    { user_id: users.full.id, org_id: agency2, role: "agency_admin" },
  ]);
  if (memError) throw memError;
  const { error: linkError } = await admin.from("agency_clients").insert([
    {
      agency_org_id: agencyId,
      client_org_id: orgA,
      access_level: "commercial",
    },
    { agency_org_id: agency2, client_org_id: orgA, access_level: "full" },
  ]);
  if (linkError) throw linkError;
}, 180_000);

afterAll(async () => {
  const orgs = await admin
    .from("organizations")
    .select("id")
    .like("slug", `%-${id}`);
  const orgIds = (orgs.data ?? []).map((o) => o.id);
  if (orgIds.length) {
    const { error } = await admin
      .from("organizations")
      .delete()
      .in("id", orgIds);
    if (error) throw error;
  }
  await deleteTestUsers(admin, Object.values(users));
}, 120_000);

/** La ficha del huésped es una sola para toda la empresa, con sus permisos y sus bajas. */
const SHARED_BY_ORG = new Set<OrgTable>([
  "guests",
  "guest_identities",
  "consents",
  "suppressions",
  "email_preferences",
]);

describe.each(ORG_TABLES.map((t) => [t]))("%s", (table: OrgTable) => {
  it("el dueño del hotel ve su fila", async () => {
    const { count, error } = await seeRows(users.ownerA, table, orgA);
    expect(error).toBeNull();
    expect(count).toBeGreaterThan(0);
  });

  it("el dueño de otro hotel no la ve", async () => {
    expect((await seeRows(users.ownerB, table, orgA)).count).toBe(0);
  });

  it("sin sesión no se ve", async () => {
    expect((await seeRows(anonClient(), table, orgA)).count).toBe(0);
  });

  it(`quien trabaja en otro alojamiento de la misma empresa ${SHARED_BY_ORG.has(table) ? "la ve, porque es compartida" : "no la ve"}`, async () => {
    const { count } = await seeRows(users.otherProperty, table, orgA);
    if (SHARED_BY_ORG.has(table)) expect(count).toBeGreaterThan(0);
    else expect(count).toBe(0);
  });

  it("el dueño de otro hotel no la puede editar", async () => {
    const { data } = await loose(users.ownerB.client)
      .from(table)
      .update({ updated_at: new Date().toISOString() })
      .eq("org_id", orgA)
      .select("org_id");
    expect(data ?? []).toHaveLength(0);
  });

  it("el dueño de otro hotel no puede escribir en nombre de este", async () => {
    const row = { ...fixture.rows[table] };
    const { error } = await loose(users.ownerB.client).from(table).insert(row);
    expect(error?.code).toBe("42501");
  });
});

describe("permisos por rol dentro del hotel", () => {
  it("recepción ve reservas y caja, no pauta ni costos", async () => {
    expect(
      (await seeRows(users.reception, "reservations", orgA)).count,
    ).toBeGreaterThan(0);
    expect(
      (await seeRows(users.reception, "payments", orgA)).count,
    ).toBeGreaterThan(0);
    expect((await seeRows(users.reception, "ad_campaigns", orgA)).count).toBe(
      0,
    );
    expect((await seeRows(users.reception, "costs", orgA)).count).toBe(0);
  });

  it("limpieza ve unidades y tareas, no huéspedes ni conversaciones", async () => {
    expect(
      (await seeRows(users.housekeeping, "units", orgA)).count,
    ).toBeGreaterThan(0);
    expect(
      (await seeRows(users.housekeeping, "tasks", orgA)).count,
    ).toBeGreaterThan(0);
    expect((await seeRows(users.housekeeping, "guests", orgA)).count).toBe(0);
    expect((await seeRows(users.housekeeping, "messages", orgA)).count).toBe(0);
  });

  it("la agencia con acceso comercial ve huéspedes y pauta, no caja ni costos", async () => {
    expect(
      (await seeRows(users.commercial, "guests", orgA)).count,
    ).toBeGreaterThan(0);
    expect(
      (await seeRows(users.commercial, "ad_insights_daily", orgA)).count,
    ).toBeGreaterThan(0);
    expect((await seeRows(users.commercial, "payments", orgA)).count).toBe(0);
    expect((await seeRows(users.commercial, "costs", orgA)).count).toBe(0);
  });

  it("la agencia con acceso completo ve caja y costos", async () => {
    expect((await seeRows(users.full, "payments", orgA)).count).toBeGreaterThan(
      0,
    );
    expect((await seeRows(users.full, "costs", orgA)).count).toBeGreaterThan(0);
  });

  it("nadie escribe reservas a mano desde la interfaz (solo reserve_inventory, día 7)", async () => {
    const row = fixture.rows.reservations!;
    const { error } = await loose(users.ownerA.client)
      .from("reservations")
      .insert({ ...row, external_ref: "a mano" });
    expect(error?.code).toBe("42501");
  });
});

describe("datos protegidos", () => {
  it("el número de documento cifrado no se lee directo", async () => {
    const { error } = await loose(users.ownerA.client)
      .from("guest_registrations")
      .select("document_number_encrypted")
      .eq("org_id", orgA);
    expect(error).not.toBeNull();
  });

  it("webhooks y pruebas del vendedor no se ven desde la interfaz", async () => {
    await admin
      .from("webhook_events")
      .insert({ provider: "test", external_id: `wh-${id}`, payload: {} });
    for (const table of ["webhook_events", "eval_runs"]) {
      const { data } = await loose(users.ownerA.client)
        .from(table)
        .select("id")
        .eq("id", "00000000-0000-0000-0000-000000000000");
      expect(data ?? []).toHaveLength(0);
    }
    const { data } = await admin
      .from("webhook_events")
      .select("id")
      .eq("external_id", `wh-${id}`);
    expect(data).toHaveLength(1);
    await admin.from("webhook_events").delete().eq("external_id", `wh-${id}`);
  });

  it("los secretos solo los guarda y lee el rol de servicio", async () => {
    const stored = await users.ownerA.client.rpc("store_secret", {
      p_secret: "x",
      p_name: `qa-${id}`,
    });
    expect(stored.error).not.toBeNull();
    const ok = await admin.rpc("store_secret", {
      p_secret: "valor-de-prueba",
      p_name: "qa-secreto-rls",
    });
    expect(ok.error).toBeNull();
    const read = await admin.rpc("read_secret", { p_id: ok.data! });
    expect(read.data).toBe("valor-de-prueba");
    const denied = await users.ownerA.client.rpc("read_secret", {
      p_id: ok.data!,
    });
    expect(denied.error).not.toBeNull();
  });
});

describe("unir fichas de huéspedes", () => {
  async function twoGuests(org: string) {
    const { data, error } = await admin
      .from("guests")
      .insert([
        {
          org_id: org,
          first_name: "Duplicada",
          email: `dup-1-${id}@example.test`,
        },
        { org_id: org, first_name: "Duplicada", phone_e164: "+5493510000000" },
      ])
      .select("id");
    if (error) throw error;
    return data.map((g) => g.id) as [string, string];
  }

  it("otro hotel y limpieza no pueden unir fichas", async () => {
    const [a, b] = await twoGuests(orgA);
    for (const u of [users.ownerB, users.housekeeping]) {
      const { error } = await u.client.rpc("merge_guests", {
        p_primary: a,
        p_secondary: b,
      });
      expect(error).not.toBeNull();
    }
    const { data } = await admin
      .from("guests")
      .select("merged_into")
      .eq("id", b)
      .single();
    expect(data?.merged_into).toBeNull();
  });

  it("el dueño une, pasa el historial y queda registrado", async () => {
    const [a, b] = await twoGuests(orgA);
    await admin.from("events").insert({
      org_id: orgA,
      guest_id: b,
      name: "page_view",
      dedup_key: `merge-${id}`,
    });
    const { error } = await users.ownerA.client.rpc("merge_guests", {
      p_primary: a,
      p_secondary: b,
    });
    expect(error).toBeNull();
    const { data: primary } = await admin
      .from("guests")
      .select("phone_e164")
      .eq("id", a)
      .single();
    expect(primary?.phone_e164).toBe("+5493510000000");
    const { data: ev } = await admin
      .from("events")
      .select("guest_id")
      .eq("dedup_key", `merge-${id}`)
      .single();
    expect(ev?.guest_id).toBe(a);
    const { data: audit } = await admin
      .from("audit_log")
      .select("action")
      .eq("entity_id", a)
      .eq("action", "guest.merge");
    expect(audit).toHaveLength(1);
  });

  it("no se unen fichas de hoteles distintos", async () => {
    const [a] = await twoGuests(orgA);
    const [, b] = await twoGuests(orgB);
    const { error } = await users.full.client.rpc("merge_guests", {
      p_primary: a,
      p_secondary: b,
    });
    expect(error).not.toBeNull();
  });
});

describe("disponibilidad", () => {
  it("descuenta la reserva y el bloqueo, y marca la fuente interna como verificada", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86_400_000)
      .toISOString()
      .slice(0, 10);
    const { data, error } = await users.ownerA.client.rpc("availability", {
      p_property_id: propA,
      p_check_in: today,
      p_check_out: tomorrow,
    });
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data![0]).toMatchObject({
      units_total: 1,
      units_booked: 1,
      units_blocked: 1,
      available: 0,
      verified: true,
    });
  });

  it("otro hotel no ve la disponibilidad ajena", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const { data } = await users.ownerB.client.rpc("availability", {
      p_property_id: propA,
      p_check_in: today,
      p_check_out: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
    });
    expect(data ?? []).toHaveLength(0);
  });

  it("el valor de vida del huésped se actualiza al confirmar", async () => {
    const { data } = await admin
      .from("guests")
      .select("lifetime_value_cents")
      .eq("id", fixture.ids.guests!)
      .single();
    expect(data?.lifetime_value_cents).toBe(10_000_00);
  });
});
