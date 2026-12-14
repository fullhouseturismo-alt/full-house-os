// Respaldo iCal y Pxsol contra la base: un calendario externo se vuelve bloqueos (alta, cambio de
// fechas, baja), avisa a los canales, anota el último sync o el error sin tocar lo guardado, y si
// ocupa noches ya vendidas acá NO borra nada y crea una sola alerta de overbooking. La exportación
// no lleva datos personales y deja afuera los bloqueos del propio calendario. Pxsol simulado
// llena bloqueos y marca la última lectura. Crea un hotel propio y lo borra al final.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadIcalExport } from "@/domain/channels/ical-export";
import { syncIcalFeeds } from "@/domain/channels/ical-sync";
import { syncPxsol } from "@/domain/channels/pxsol-sync";
import { createReservation } from "@/domain/pms/inventory";
import { buildIcal } from "@/integrations/ical/generator";
import type { IcalFetchResult } from "@/integrations/ical/types";
import { mockPxsolReader } from "@/integrations/pxsol/mock";
import { adminClient, runId } from "../helpers/supabase";

const db = adminClient();
const id = runId();
let org: string;
let prop: string;
let typeA: string;
let typeS: string;
let a1: string;
let feedId: string;
let feedToken: string;
let reservationId: string;

const notices: string[] = [];
let calendar: IcalFetchResult = { ok: true, text: "", url: "" };
const deps = {
  fetchCalendar: async () => calendar,
  notices: {
    manager: async (n: { text: string }) => {
      notices.push(n.text);
    },
  },
};

function cal(...events: [string, string, string][]): IcalFetchResult {
  const body = events
    .map(([uid, s, e]) =>
      [
        "BEGIN:VEVENT",
        `UID:${uid}`,
        `DTSTART;VALUE=DATE:${s.replace(/-/g, "")}`,
        `DTEND;VALUE=DATE:${e.replace(/-/g, "")}`,
        "SUMMARY:Reserved",
        "END:VEVENT",
      ].join("\r\n"),
    )
    .join("\r\n");
  return {
    ok: true,
    url: "https://www.airbnb.com/calendar/ical/1.ics",
    text: `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}\r\nEND:VCALENDAR\r\n`,
  };
}

async function feedBlocks() {
  const { data } = await db
    .from("inventory_blocks")
    .select("id, external_uid, starts_on, ends_on, source, reason, unit_id")
    .eq("feed_id", feedId)
    .order("starts_on");
  return data ?? [];
}

beforeAll(async () => {
  const { data: o, error } = await db
    .from("organizations")
    .insert({
      kind: "client",
      name: `iCal ${id}`,
      slug: `ical-${id}`,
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
      name: `iCal ${id}`,
      slug: `ical-${id}`,
      is_demo: true,
      source_of_truth: "ical_only",
    })
    .select("id")
    .single();
  if (pe) throw pe;
  prop = p.id;
  const { data: t } = await db
    .from("unit_types")
    .insert([
      { org_id: org, property_id: prop, name: "Tipo A" },
      { org_id: org, property_id: prop, name: "Suite" },
    ])
    .select("id, name");
  typeA = t!.find((x) => x.name === "Tipo A")!.id;
  typeS = t!.find((x) => x.name === "Suite")!.id;
  const { data: u } = await db
    .from("units")
    .insert([
      { org_id: org, property_id: prop, unit_type_id: typeA, name: "A1" },
      { org_id: org, property_id: prop, unit_type_id: typeA, name: "A2" },
      { org_id: org, property_id: prop, unit_type_id: typeS, name: "S1" },
    ])
    .select("id, name");
  a1 = u!.find((x) => x.name === "A1")!.id;
  const { data: f, error: fe } = await db
    .from("ical_feeds")
    .insert({
      org_id: org,
      property_id: prop,
      unit_id: a1,
      unit_type_id: typeA,
      direction: "import",
      url: "https://www.airbnb.com/calendar/ical/1.ics",
    })
    .select("id, export_token")
    .single();
  if (fe) throw fe;
  feedId = f.id;
  feedToken = f.export_token!;
  const r = await createReservation(
    db,
    {
      propertyId: prop,
      unitTypeId: typeA,
      unitId: a1,
      checkIn: "2027-03-20",
      checkOut: "2027-03-22",
      channel: "direct_web",
      status: "confirmed",
      specialRequests: "Juana Secreta llega tarde",
      isDemo: true,
    },
    { source: "panel" },
  );
  if (!r.ok) throw new Error(`${r.error} ${r.detail ?? ""}`);
  reservationId = r.value.reservationId;
});

afterAll(async () => {
  await db.from("outbox").delete().eq("org_id", org);
  await db.from("audit_log").delete().eq("org_id", org);
  await db.from("organizations").delete().eq("id", org);
});

describe("importación iCal", () => {
  it("alta: un evento libre se vuelve bloqueo sin datos del huésped y avisa a los canales", async () => {
    calendar = cal(["x@airbnb.com", "2027-03-10", "2027-03-12"]);
    const [r] = await syncIcalFeeds(db, deps, { propertyId: prop });
    expect(r).toMatchObject({
      ok: true,
      inserted: 1,
      updated: 0,
      deleted: 0,
      clashes: 0,
    });
    const blocks = await feedBlocks();
    expect(blocks).toEqual([
      expect.objectContaining({
        external_uid: "x@airbnb.com",
        starts_on: "2027-03-10",
        ends_on: "2027-03-12",
        source: "ical",
        unit_id: a1,
        reason: "Calendario externo (airbnb.com)",
      }),
    ]);
    const { data: feed } = await db
      .from("ical_feeds")
      .select("last_synced_at, last_error")
      .eq("id", feedId)
      .single();
    expect(feed?.last_synced_at).not.toBeNull();
    expect(feed?.last_error).toBeNull();
    const { data: ari } = await db
      .from("outbox")
      .select("payload")
      .eq("org_id", org)
      .eq("kind", "channex_ari");
    expect(
      ari?.some((o) => JSON.stringify(o.payload).includes("2027-03-10")),
    ).toBe(true);
    const { data: conn } = await db
      .from("channel_connections")
      .select("status, last_pull_at")
      .eq("property_id", prop)
      .eq("provider", "ical")
      .single();
    expect(conn?.status).toBe("active");
  });

  it("cambio de fechas: actualiza el mismo bloqueo; repetir no cambia nada", async () => {
    const before = await feedBlocks();
    calendar = cal(["x@airbnb.com", "2027-03-10", "2027-03-13"]);
    const [r] = await syncIcalFeeds(db, deps, { propertyId: prop });
    expect(r).toMatchObject({ ok: true, inserted: 0, updated: 1, deleted: 0 });
    const after = await feedBlocks();
    expect(after).toHaveLength(1);
    expect(after[0]!.id).toBe(before[0]!.id);
    expect(after[0]!.ends_on).toBe("2027-03-13");
    const [again] = await syncIcalFeeds(db, deps, { propertyId: prop });
    expect(again).toMatchObject({
      ok: true,
      inserted: 0,
      updated: 0,
      deleted: 0,
      unchanged: 1,
    });
  });

  it("choque con una reserva propia: guarda el bloqueo, no borra nada y alerta una sola vez", async () => {
    calendar = cal(
      ["x@airbnb.com", "2027-03-10", "2027-03-13"],
      ["y@airbnb.com", "2027-03-21", "2027-03-23"],
    );
    const [r] = await syncIcalFeeds(db, deps, { propertyId: prop });
    expect(r).toMatchObject({ ok: true, inserted: 1, clashes: 1 });
    const { data: res } = await db
      .from("reservations")
      .select("status, reservation_units(unit_id, active)")
      .eq("id", reservationId)
      .single();
    expect(res?.status).toBe("confirmed");
    expect(res?.reservation_units).toEqual([{ unit_id: a1, active: true }]);
    const { data: alerts } = await db
      .from("overbooking_alerts")
      .select("reservation_id, resolution")
      .eq("property_id", prop);
    expect(alerts).toEqual([
      { reservation_id: reservationId, resolution: "pending" },
    ]);
    const { data: tasks } = await db
      .from("tasks")
      .select("type, priority, reservation_id, unit_id")
      .eq("property_id", prop);
    expect(tasks).toEqual([
      {
        type: "overbooking",
        priority: "urgent",
        reservation_id: reservationId,
        unit_id: a1,
      },
    ]);
    const { data: ev } = await db
      .from("events")
      .select("name")
      .eq("property_id", prop)
      .eq("name", "overbooking_alert");
    expect(ev).toHaveLength(1);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("A1");

    // La corrida siguiente no repite la alerta.
    const [again] = await syncIcalFeeds(db, deps, { propertyId: prop });
    expect(again).toMatchObject({ ok: true, clashes: 0, unchanged: 2 });
    const { count } = await db
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("property_id", prop);
    expect(count).toBe(1);
  });

  it("un calendario que no baja o no es iCal anota el error y no toca los bloqueos", async () => {
    calendar = { ok: false, reason: "http_error", detail: "404" };
    const [r] = await syncIcalFeeds(db, deps, { propertyId: prop });
    expect(r).toMatchObject({ ok: false });
    expect(await feedBlocks()).toHaveLength(2);
    const { data: feed } = await db
      .from("ical_feeds")
      .select("last_error")
      .eq("id", feedId)
      .single();
    expect(feed?.last_error).toContain("404");
    const { data: conn } = await db
      .from("channel_connections")
      .select("status, last_error")
      .eq("property_id", prop)
      .eq("provider", "ical")
      .single();
    expect(conn?.status).toBe("error");

    calendar = { ok: true, url: "x", text: "<html>Not found</html>" };
    const [r2] = await syncIcalFeeds(db, deps, { propertyId: prop });
    expect(r2).toMatchObject({ ok: false });
    expect(await feedBlocks()).toHaveLength(2);
  });

  it("exportación: con datos de la reserva propia, sin datos personales y sin devolver el propio calendario", async () => {
    // Token del propio calendario de importación: deja afuera sus bloqueos (x, y).
    const own = await loadIcalExport(db, feedToken);
    expect(own?.events.map((e) => [e.kind, e.startsOn, e.endsOn])).toEqual([
      ["reservation", "2027-03-20", "2027-03-22"],
    ]);
    const text = buildIcal(own!.events);
    expect(text).not.toContain("Juana");
    expect(text).not.toContain("airbnb");
    // Link general de la unidad: incluye lo bloqueado por otros calendarios.
    const { data: exp } = await db
      .from("ical_feeds")
      .insert({
        org_id: org,
        property_id: prop,
        unit_id: a1,
        unit_type_id: typeA,
        direction: "export",
      })
      .select("export_token")
      .single();
    const all = await loadIcalExport(db, exp!.export_token!);
    expect(all?.events).toHaveLength(3);
    expect(await loadIcalExport(db, "f".repeat(48))).toBeNull();
    expect(await loadIcalExport(db, "no-es-token")).toBeNull();
  });

  it("baja: lo que ya no está en el calendario se libera", async () => {
    calendar = cal(["y@airbnb.com", "2027-03-21", "2027-03-23"]);
    const [r] = await syncIcalFeeds(db, deps, { propertyId: prop });
    expect(r).toMatchObject({ ok: true, deleted: 1, unchanged: 1 });
    expect((await feedBlocks()).map((b) => b.external_uid)).toEqual([
      "y@airbnb.com",
    ]);
    const { data: feed } = await db
      .from("ical_feeds")
      .select("last_error")
      .eq("id", feedId)
      .single();
    expect(feed?.last_error).toBeNull();
  });

  it("el índice único no deja duplicar un evento del mismo calendario", async () => {
    const { error } = await db.from("inventory_blocks").insert({
      org_id: org,
      property_id: prop,
      unit_type_id: typeA,
      unit_id: a1,
      starts_on: "2027-03-21",
      ends_on: "2027-03-23",
      source: "ical",
      external_uid: "y@airbnb.com",
      feed_id: feedId,
    });
    expect(error?.code).toBe("23505");
  });
});

describe("Pxsol simulado", () => {
  it("lee reservas, las vuelve bloqueos del tipo mapeado y marca la última lectura", async () => {
    await db
      .from("properties")
      .update({ source_of_truth: "pxsol" })
      .eq("id", prop);
    const { data: conn } = await db
      .from("channel_connections")
      .insert({
        org_id: org,
        property_id: prop,
        provider: "pxsol",
        status: "active",
      })
      .select("id")
      .single();
    await db
      .from("channel_mappings")
      .insert({
        org_id: org,
        property_id: prop,
        connection_id: conn!.id,
        local_kind: "unit_type",
        local_id: typeS,
        external_id: "PX-SUITE",
      });
    const pxDeps = {
      readerFor: async (p: string, ids: string[]) => mockPxsolReader(p, ids),
      notices: deps.notices,
    };
    const [r] = await syncPxsol(db, pxDeps, { propertyId: prop });
    expect(r).toMatchObject({ ok: true, mode: "mock", unmapped: [] });
    if (!r?.ok) return;
    expect(r.inserted).toBeGreaterThanOrEqual(1);
    const { data: blocks } = await db
      .from("inventory_blocks")
      .select("unit_type_id, unit_id, feed_id, reason")
      .eq("property_id", prop)
      .eq("source", "pxsol");
    expect(blocks?.length).toBe(r.inserted);
    expect(
      blocks?.every(
        (b) =>
          b.unit_type_id === typeS && b.unit_id === null && b.feed_id === null,
      ),
    ).toBe(true);
    const { data: c } = await db
      .from("channel_connections")
      .select("last_pull_at, status")
      .eq("id", conn!.id)
      .single();
    expect(c?.last_pull_at).not.toBeNull();
    const [again] = await syncPxsol(db, pxDeps, { propertyId: prop });
    expect(again).toMatchObject({
      ok: true,
      inserted: 0,
      updated: 0,
      deleted: 0,
    });
  });

  it("caso de error: si la lectura falla, anota el error y deja los bloqueos", async () => {
    const before = await db
      .from("inventory_blocks")
      .select("id", { count: "exact", head: true })
      .eq("property_id", prop)
      .eq("source", "pxsol");
    const [r] = await syncPxsol(
      db,
      {
        readerFor: async () => ({
          kind: "live" as const,
          listReservations: async () => {
            throw new Error("Pxsol respondió 503");
          },
        }),
        notices: deps.notices,
      },
      { propertyId: prop },
    );
    expect(r).toMatchObject({ ok: false, error: "Pxsol respondió 503" });
    const after = await db
      .from("inventory_blocks")
      .select("id", { count: "exact", head: true })
      .eq("property_id", prop)
      .eq("source", "pxsol");
    expect(after.count).toBe(before.count);
    const { data: c } = await db
      .from("channel_connections")
      .select("status, last_error")
      .eq("property_id", prop)
      .eq("provider", "pxsol")
      .single();
    expect(c).toEqual({ status: "error", last_error: "Pxsol respondió 503" });
  });
});
