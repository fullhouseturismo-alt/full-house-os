// Bloqueos de mantenimiento desde el calendario, grupos y huéspedes de reservas a mano, contra la
// base: un bloqueo solo entra si la unidad está libre y el tipo no queda vendido de más; deja
// registro y avisa a los canales; un grupo que no entra completo informa cuáles fallaron; cargar
// el mismo teléfono dos veces no duplica la ficha. Crea un hotel propio y lo borra al final.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUnitBlock, removeUnitBlock } from "@/domain/pms/blocks";
import { createGroupReservations } from "@/domain/pms/groups";
import { findOrCreateGuest } from "@/domain/pms/guests";
import { createReservation } from "@/domain/pms/inventory";
import { adminClient, runId } from "../helpers/supabase";

const db = adminClient();
const id = runId();
const actor = { source: "panel" as const };
let org: string;
let prop: string;
let otherProp: string;
let typeA: string;
let typeB: string;
let a1: string;
let a2: string;
let b1: string;
let otherUnit: string;

beforeAll(async () => {
  const { data: o, error } = await db
    .from("organizations")
    .insert({
      kind: "client",
      name: `Bloqueos ${id}`,
      slug: `bloqueos-${id}`,
      is_demo: true,
    })
    .select("id")
    .single();
  if (error) throw error;
  org = o.id;
  const { data: ps, error: pe } = await db
    .from("properties")
    .insert([
      {
        org_id: org,
        name: `Bloqueos ${id}`,
        slug: `bloqueos-${id}`,
        is_demo: true,
      },
      {
        org_id: org,
        name: `Bloqueos otro ${id}`,
        slug: `bloqueos-otro-${id}`,
        is_demo: true,
      },
    ])
    .select("id, slug");
  if (pe) throw pe;
  prop = ps!.find((p) => p.slug === `bloqueos-${id}`)!.id;
  otherProp = ps!.find((p) => p.slug !== `bloqueos-${id}`)!.id;
  const { data: t } = await db
    .from("unit_types")
    .insert([
      { org_id: org, property_id: prop, name: "Tipo A" },
      { org_id: org, property_id: prop, name: "Tipo B" },
      { org_id: org, property_id: otherProp, name: "Otro" },
    ])
    .select("id, name");
  typeA = t!.find((x) => x.name === "Tipo A")!.id;
  typeB = t!.find((x) => x.name === "Tipo B")!.id;
  const typeOther = t!.find((x) => x.name === "Otro")!.id;
  const { data: u } = await db
    .from("units")
    .insert([
      { org_id: org, property_id: prop, unit_type_id: typeA, name: "A1" },
      { org_id: org, property_id: prop, unit_type_id: typeA, name: "A2" },
      { org_id: org, property_id: prop, unit_type_id: typeB, name: "B1" },
      {
        org_id: org,
        property_id: otherProp,
        unit_type_id: typeOther,
        name: "X1",
      },
    ])
    .select("id, name");
  const byName = (n: string) => u!.find((x) => x.name === n)!.id;
  a1 = byName("A1");
  a2 = byName("A2");
  b1 = byName("B1");
  otherUnit = byName("X1");
});

afterAll(async () => {
  await db.from("outbox").delete().eq("org_id", org);
  await db.from("audit_log").delete().eq("org_id", org);
  await db.from("organizations").delete().eq("id", org);
});

describe("bloqueos de unidades", () => {
  it("bloquea una unidad libre, deja registro y avisa a los canales", async () => {
    const r = await createUnitBlock(
      db,
      {
        propertyId: prop,
        unitId: a1,
        startsOn: "2031-03-01",
        endsOn: "2031-03-04",
        reason: "Calefón",
      },
      actor,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const { data: block } = await db
      .from("inventory_blocks")
      .select("unit_type_id, source, reason")
      .eq("id", r.value.blockId)
      .single();
    expect(block).toEqual({
      unit_type_id: typeA,
      source: "maintenance",
      reason: "Calefón",
    });
    const { data: audit } = await db
      .from("audit_log")
      .select("action")
      .eq("entity", "inventory_block")
      .eq("entity_id", r.value.blockId);
    expect(audit?.map((a) => a.action)).toEqual(["block_created"]);
    const { data: ari } = await db
      .from("outbox")
      .select("payload")
      .eq("org_id", org)
      .eq("kind", "channex_ari");
    expect(
      ari?.some((x) => JSON.stringify(x.payload).includes("2031-03-01")),
    ).toBe(true);
  });

  it("no deja bloquear encima de otro bloqueo ni de una reserva", async () => {
    const pisa = await createUnitBlock(
      db,
      {
        propertyId: prop,
        unitId: a1,
        startsOn: "2031-03-03",
        endsOn: "2031-03-05",
      },
      actor,
    );
    expect(pisa).toMatchObject({ ok: false, error: "unidad_ocupada" });

    const res = await createReservation(
      db,
      {
        propertyId: prop,
        unitTypeId: typeB,
        unitId: b1,
        checkIn: "2031-04-10",
        checkOut: "2031-04-12",
        channel: "direct_phone",
        isDemo: true,
      },
      { source: "system" },
    );
    expect(res.ok).toBe(true);
    const sobreReserva = await createUnitBlock(
      db,
      {
        propertyId: prop,
        unitId: b1,
        startsOn: "2031-04-11",
        endsOn: "2031-04-13",
      },
      actor,
    );
    expect(sobreReserva).toMatchObject({ ok: false, error: "unidad_ocupada" });
    // El día de salida ya está libre.
    const despues = await createUnitBlock(
      db,
      {
        propertyId: prop,
        unitId: b1,
        startsOn: "2031-04-12",
        endsOn: "2031-04-13",
      },
      actor,
    );
    expect(despues.ok).toBe(true);
  });

  it("no bloquea si las reservas sin unidad necesitan esa unidad", async () => {
    // Dos reservas del tipo A sin unidad fija ocupan A1 y A2 (una en cada una).
    for (let i = 0; i < 2; i++) {
      const r = await createReservation(
        db,
        {
          propertyId: prop,
          unitTypeId: typeA,
          checkIn: "2031-05-10",
          checkOut: "2031-05-12",
          channel: "booking",
          isDemo: true,
        },
        { source: "system" },
      );
      expect(r.ok).toBe(true);
    }
    const r = await createUnitBlock(
      db,
      {
        propertyId: prop,
        unitId: a2,
        startsOn: "2031-05-10",
        endsOn: "2031-05-11",
      },
      actor,
    );
    expect(r.ok).toBe(false);
  });

  it("rechaza fechas al revés y unidades de otro alojamiento", async () => {
    expect(
      await createUnitBlock(
        db,
        {
          propertyId: prop,
          unitId: a2,
          startsOn: "2031-06-05",
          endsOn: "2031-06-05",
        },
        actor,
      ),
    ).toMatchObject({ ok: false, error: "fechas_invalidas" });
    expect(
      await createUnitBlock(
        db,
        {
          propertyId: prop,
          unitId: otherUnit,
          startsOn: "2031-06-01",
          endsOn: "2031-06-02",
        },
        actor,
      ),
    ).toMatchObject({ ok: false, error: "unidad_invalida" });
  });

  it("saca un bloqueo manual y deja la unidad libre; los externos no se sacan desde acá", async () => {
    const r = await createUnitBlock(
      db,
      {
        propertyId: prop,
        unitId: a2,
        startsOn: "2031-07-01",
        endsOn: "2031-07-03",
        source: "owner_use",
      },
      actor,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await removeUnitBlock(db, r.value.blockId, actor)).ok).toBe(true);
    const { data: free } = await db.rpc("unit_is_free", {
      p_unit_id: a2,
      p_check_in: "2031-07-01",
      p_check_out: "2031-07-03",
    });
    expect(free).toBe(true);

    const { data: ext } = await db
      .from("inventory_blocks")
      .insert({
        org_id: org,
        property_id: prop,
        unit_type_id: typeA,
        unit_id: a2,
        starts_on: "2031-08-01",
        ends_on: "2031-08-02",
        source: "ical",
      })
      .select("id")
      .single();
    expect(await removeUnitBlock(db, ext!.id, actor)).toMatchObject({
      ok: false,
      error: "bloqueo_externo",
    });
  });
});

describe("grupos y huéspedes", () => {
  it("crea las reservas del grupo en orden e informa la que no entró", async () => {
    const out = await createGroupReservations(
      db,
      {
        orgId: org,
        propertyId: prop,
        name: "Casamiento QA",
        contactGuestId: null,
        items: [
          {
            unitTypeId: typeA,
            unitId: a1,
            checkIn: "2031-09-01",
            checkOut: "2031-09-03",
            channel: "direct_phone",
          },
          {
            unitTypeId: typeA,
            unitId: a2,
            checkIn: "2031-09-01",
            checkOut: "2031-09-03",
            channel: "direct_phone",
          },
          // Ya no queda nada del tipo A.
          {
            unitTypeId: typeA,
            unitId: null,
            checkIn: "2031-09-01",
            checkOut: "2031-09-03",
            channel: "direct_phone",
          },
        ],
      },
      actor,
    );
    expect(out.created.map((c) => c.index)).toEqual([0, 1]);
    expect(out.failed).toEqual([{ index: 2, error: "sin_lugar" }]);
    const { data } = await db
      .from("reservations")
      .select("id")
      .eq("group_id", out.groupId);
    expect(data).toHaveLength(2);
  });

  it("el mismo teléfono no crea dos fichas; solo con nombre crea una nueva", async () => {
    const one = await findOrCreateGuest(db, org, {
      name: "Ana Pérez",
      phone: "351 555 0101",
    });
    const two = await findOrCreateGuest(db, org, {
      name: "Ana P.",
      phone: "+54 9 351 555-0101",
    });
    expect(two.guestId).toBe(one.guestId);
    expect(two.created).toBe(false);
    const onlyName = await findOrCreateGuest(db, org, {
      name: "Juan Sin Datos",
    });
    expect(onlyName.created).toBe(true);
    const { data } = await db
      .from("guests")
      .select("first_name, last_name")
      .eq("id", onlyName.guestId)
      .single();
    expect(data).toEqual({ first_name: "Juan Sin", last_name: "Datos" });
  });
});
