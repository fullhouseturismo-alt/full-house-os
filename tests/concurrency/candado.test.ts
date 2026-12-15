// Candado contra la doble venta (docs/PMS.md): 20 confirmaciones simultáneas por la última unidad
// libre dejan pasar una sola; la exclusión impide dos reservas en la misma unidad; mover a una
// unidad ocupada se rechaza; cancelar libera; un bloqueo de mantenimiento cuenta como ocupado.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cancelReservation,
  createReservation,
  moveReservation,
} from "@/domain/pms/inventory";
import { holdForQuote } from "@/domain/pms/hold";
import { adminClient, runId } from "../helpers/supabase";

const db = adminClient();
const id = runId();
let org: string;
let prop: string;
let typeA: string;
let typeB: string;
const units: string[] = [];
const actor = { source: "system" as const };

beforeAll(async () => {
  const { data: o, error } = await db
    .from("organizations")
    .insert({
      kind: "client",
      name: `Candado ${id}`,
      slug: `candado-${id}`,
      is_demo: true,
    })
    .select("id")
    .single();
  if (error) throw error;
  org = o.id;
  const { data: p, error: pe } = await db
    .from("properties")
    .insert({
      org_id: org,
      name: `Candado ${id}`,
      slug: `candado-${id}`,
      is_demo: true,
    })
    .select("id")
    .single();
  if (pe) throw pe;
  prop = p.id;
  const { data: t } = await db
    .from("unit_types")
    .insert([
      { org_id: org, property_id: prop, name: "Cabaña A" },
      { org_id: org, property_id: prop, name: "Cabaña B" },
    ])
    .select("id, name");
  typeA = t!.find((x) => x.name === "Cabaña A")!.id;
  typeB = t!.find((x) => x.name === "Cabaña B")!.id;
  const { data: u } = await db
    .from("units")
    .insert([
      { org_id: org, property_id: prop, unit_type_id: typeA, name: "A1" },
      { org_id: org, property_id: prop, unit_type_id: typeA, name: "A2" },
      { org_id: org, property_id: prop, unit_type_id: typeB, name: "B1" },
    ])
    .select("id, name")
    .order("name");
  units.push(...u!.map((x) => x.id));
});

afterAll(async () => {
  await db.from("outbox").delete().eq("org_id", org);
  await db.from("organizations").delete().eq("id", org);
});

describe("candado contra la doble venta", () => {
  it("20 pedidos simultáneos por la última unidad: pasa uno solo", async () => {
    // A1 ocupada; queda A2 como última unidad del tipo A.
    const first = await createReservation(
      db,
      {
        propertyId: prop,
        unitTypeId: typeA,
        unitId: units[0],
        checkIn: "2030-03-01",
        checkOut: "2030-03-04",
        channel: "direct_phone",
        isDemo: true,
      },
      actor,
    );
    expect(first.ok).toBe(true);
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        createReservation(
          db,
          {
            propertyId: prop,
            unitTypeId: typeA,
            checkIn: "2030-03-02",
            checkOut: "2030-03-05",
            channel: i % 2 ? "booking" : "direct_web",
            status: "confirmed",
            isDemo: true,
          },
          actor,
        ),
      ),
    );
    const ok = results.filter((r) => r.ok);
    expect(ok).toHaveLength(1);
    expect(
      results.filter((r) => !r.ok && r.error === "sin_lugar"),
    ).toHaveLength(19);
  }, 60_000);

  it("la base no deja dos reservas activas en la misma unidad aunque se escriba directo", async () => {
    const r = await createReservation(
      db,
      {
        propertyId: prop,
        unitTypeId: typeB,
        unitId: units[2],
        checkIn: "2030-04-01",
        checkOut: "2030-04-03",
        channel: "direct_phone",
        isDemo: true,
      },
      actor,
    );
    expect(r.ok).toBe(true);
    const { data: other } = await db
      .from("reservations")
      .insert({
        org_id: org,
        property_id: prop,
        unit_type_id: typeB,
        check_in: "2030-04-02",
        check_out: "2030-04-04",
        channel: "other",
        status: "confirmed",
      })
      .select("id")
      .single();
    const { error } = await db.from("reservation_units").insert({
      org_id: org,
      property_id: prop,
      reservation_id: other!.id,
      unit_id: units[2],
      stay: "[2030-04-02,2030-04-04)",
    });
    expect(error?.code).toBe("23P01");
    await db.from("reservations").delete().eq("id", other!.id);
  });

  it("mover a una unidad ocupada se rechaza; a una libre, anda", async () => {
    const a = await createReservation(
      db,
      {
        propertyId: prop,
        unitTypeId: typeA,
        unitId: units[0],
        checkIn: "2030-05-10",
        checkOut: "2030-05-12",
        channel: "direct_phone",
        isDemo: true,
      },
      actor,
    );
    const b = await createReservation(
      db,
      {
        propertyId: prop,
        unitTypeId: typeA,
        unitId: units[1],
        checkIn: "2030-05-11",
        checkOut: "2030-05-13",
        channel: "direct_phone",
        isDemo: true,
      },
      actor,
    );
    if (!a.ok || !b.ok) throw new Error("no se pudieron crear");
    const clash = await moveReservation(
      db,
      {
        reservationId: b.value.reservationId,
        checkIn: "2030-05-11",
        checkOut: "2030-05-13",
        unitId: units[0],
      },
      actor,
    );
    expect(clash).toMatchObject({ ok: false, error: "unidad_ocupada" });
    const later = await moveReservation(
      db,
      {
        reservationId: b.value.reservationId,
        checkIn: "2030-05-12",
        checkOut: "2030-05-14",
        unitId: units[0],
      },
      actor,
    );
    expect(later.ok).toBe(true);
    const { data: log } = await db
      .from("audit_log")
      .select("action")
      .eq("entity_id", b.value.reservationId);
    expect(log!.map((l) => l.action)).toContain("reservation_moved");
  });

  it("cancelar libera la noche y un bloqueo de mantenimiento la ocupa", async () => {
    const r = await createReservation(
      db,
      {
        propertyId: prop,
        unitTypeId: typeB,
        checkIn: "2030-06-01",
        checkOut: "2030-06-03",
        channel: "direct_phone",
        isDemo: true,
      },
      actor,
    );
    if (!r.ok) throw new Error(r.error);
    const full = await createReservation(
      db,
      {
        propertyId: prop,
        unitTypeId: typeB,
        checkIn: "2030-06-02",
        checkOut: "2030-06-04",
        channel: "direct_phone",
        isDemo: true,
      },
      actor,
    );
    expect(full).toMatchObject({ ok: false, error: "sin_lugar" });
    expect(
      (await cancelReservation(db, r.value.reservationId, "prueba", actor)).ok,
    ).toBe(true);
    await db.from("inventory_blocks").insert({
      org_id: org,
      property_id: prop,
      unit_type_id: typeB,
      unit_id: units[2],
      starts_on: "2030-06-02",
      ends_on: "2030-06-03",
      source: "maintenance",
    });
    const blocked = await createReservation(
      db,
      {
        propertyId: prop,
        unitTypeId: typeB,
        checkIn: "2030-06-02",
        checkOut: "2030-06-04",
        channel: "direct_phone",
        isDemo: true,
      },
      actor,
    );
    expect(blocked).toMatchObject({ ok: false, error: "sin_lugar" });
  });

  it("10 personas guardando la fecha en la web y 10 reservas a la vez por la última unidad: pasa una", async () => {
    const { data: quotes, error } = await db
      .from("quotes")
      .insert(
        Array.from({ length: 10 }, () => ({
          org_id: org,
          property_id: prop,
          status: "sent",
          created_by_type: "web",
          items: {
            unit_type_id: typeB,
            check_in: "2030-09-01",
            check_out: "2030-09-04",
          },
        })),
      )
      .select("id");
    if (error) throw error;
    const book = (quoteId?: string) =>
      createReservation(
        db,
        {
          propertyId: prop,
          unitTypeId: typeB,
          checkIn: "2030-09-02",
          checkOut: "2030-09-05",
          channel: "direct_phone",
          quoteId,
          isDemo: true,
        },
        actor,
      );
    const results = await Promise.all(
      quotes.flatMap((q) => [holdForQuote(db, q.id), book()]),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(
      results.filter((r) => !r.ok && r.error === "sin_lugar"),
    ).toHaveLength(19);
  });

  it("vence justo cuando paga y otra persona la pide: queda una sola reserva", async () => {
    for (let i = 0; i < 5; i++) {
      const from = `2030-10-${String(1 + i * 4).padStart(2, "0")}`;
      const to = `2030-10-${String(3 + i * 4).padStart(2, "0")}`;
      const { data: q, error } = await db
        .from("quotes")
        .insert({
          org_id: org,
          property_id: prop,
          status: "sent",
          created_by_type: "web",
          items: { unit_type_id: typeB, check_in: from, check_out: to },
        })
        .select("id")
        .single();
      if (error) throw error;
      expect((await holdForQuote(db, q.id)).ok).toBe(true);
      await db
        .from("inventory_blocks")
        .update({ expires_at: new Date().toISOString() })
        .eq("quote_id", q.id);
      const r = {
        propertyId: prop,
        unitTypeId: typeB,
        checkIn: from,
        checkOut: to,
        isDemo: true,
      };
      const results = await Promise.all([
        createReservation(
          db,
          { ...r, channel: "direct_web", quoteId: q.id, status: "confirmed" },
          actor,
        ),
        createReservation(db, { ...r, channel: "direct_phone" }, actor),
        holdForQuote(db, q.id),
      ]);
      expect(results.filter((x) => x.ok).length).toBeGreaterThanOrEqual(1);
      const { count } = await db
        .from("reservation_units")
        .select("id", { count: "exact", head: true })
        .eq("unit_id", units[2]!)
        .eq("active", true)
        .overlaps("stay", `[${from},${to})`);
      expect(count).toBeLessThanOrEqual(1);
    }
  });
});
