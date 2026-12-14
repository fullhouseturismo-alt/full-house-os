// Respaldo iCal y Pxsol sin base: lector de calendarios (fechas, plegado, zonas, eventos raros),
// generador de exportación (sin datos personales, plegado a 75 bytes), descarga segura (sin
// direcciones internas, tamaño máximo, errores), comparación de bloqueos (alta, cambio, baja),
// conversión de reservas de Pxsol y aviso de riesgo. Usa calendarios grabados en tests/fixtures/ical.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  changedRanges,
  diffBlocks,
  type StoredBlock,
} from "@/domain/channels/external-blocks";
import { eventsToBlocks, feedHost } from "@/domain/channels/ical-sync";
import { isExportToken } from "@/domain/channels/ical-export";
import { icalExportUrl } from "@/domain/channels/ical-view";
import { reservationsToBlocks } from "@/domain/channels/pxsol-sync";
import { channelRiskNotice } from "@/domain/channels/risk";
import { fetchIcal, validIcalUrl } from "@/integrations/ical/client";
import { buildIcal, foldLine } from "@/integrations/ical/generator";
import { mockIcalText } from "@/integrations/ical/mock";
import {
  durationDays,
  parseIcal,
  unfoldLines,
} from "@/integrations/ical/parser";
import { mockPxsolReservations } from "@/integrations/pxsol/mock";
import { PxsolReservationListSchema } from "@/integrations/pxsol/types";

const fixture = (name: string) =>
  readFileSync(join(__dirname, "../fixtures/ical", name), "utf8");
const TODAY = "2026-12-14";
const TZ = "America/Argentina/Buenos_Aires";

describe("lector de iCal", () => {
  it("lee un calendario de Airbnb (CRLF, fechas sin hora)", () => {
    const r = parseIcal(fixture("airbnb.ics"), { timeZone: TZ, today: TODAY });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.events).toEqual([
      {
        uid: "1418fb94e984-a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6@airbnb.com",
        startsOn: "2027-01-10",
        endsOn: "2027-01-15",
        summary: "Reserved",
      },
      {
        uid: "7f662ec65913-1234567890abcdef1234567890abcdef@airbnb.com",
        startsOn: "2027-02-01",
        endsOn: "2027-02-03",
        summary: "Airbnb (Not available)",
      },
    ]);
  });

  it("lee un calendario de Booking (solo LF)", () => {
    const r = parseIcal(fixture("booking.ics"), { timeZone: TZ, today: TODAY });
    expect(r.ok && r.events).toEqual([
      {
        uid: "1234567890@booking.com",
        startsOn: "2027-01-20",
        endsOn: "2027-01-22",
        summary: "CLOSED - Not available",
      },
    ]);
  });

  it("tolera plegado, TZID, UTC, alarmas, duración, eventos sin fin ni UID y descarta lo raro", () => {
    const r = parseIcal(fixture("raro.ics"), { timeZone: TZ, today: TODAY });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const byUid = new Map(r.events.map((e) => [e.uid, e]));
    // Plegado, escapes y TZID: la alarma de adentro no pisa el SUMMARY.
    expect(byUid.get("plegado-123@pms.test")).toEqual({
      uid: "plegado-123@pms.test",
      startsOn: "2027-03-01",
      endsOn: "2027-03-04",
      summary: "Reserva de Juan Pérez, familia; 4 personas",
    });
    // 02:00 UTC es 23:00 del día anterior en Argentina.
    expect(byUid.get("utc@pms.test")).toMatchObject({
      startsOn: "2027-03-09",
      endsOn: "2027-03-12",
    });
    // Sin DTEND: un día. Zona de Windows desconocida: se toma la fecha escrita.
    expect(byUid.get("solo-inicio@pms.test")).toMatchObject({
      startsOn: "2027-04-20",
      endsOn: "2027-04-21",
    });
    expect(byUid.get("windows-tz@pms.test")).toMatchObject({
      startsOn: "2027-05-01",
      endsOn: "2027-05-03",
    });
    // Dentro del mismo día: ocupa esa noche.
    expect(byUid.get("mismo-dia@pms.test")).toMatchObject({
      startsOn: "2027-06-01",
      endsOn: "2027-06-02",
    });
    // Sin UID: uno estable armado con fechas y resumen.
    const sinUid = r.events.find((e) => e.uid.startsWith("sin-uid-"));
    expect(sinUid).toMatchObject({
      startsOn: "2027-04-10",
      endsOn: "2027-04-13",
    });
    const again = parseIcal(fixture("raro.ics"), {
      timeZone: TZ,
      today: TODAY,
    });
    expect(
      again.ok && again.events.find((e) => e.uid.startsWith("sin-uid-"))?.uid,
    ).toBe(sinUid?.uid);
    expect(r.events).toHaveLength(6);
    expect(r.skipped).toEqual({
      cancelled: 1,
      recurring: 1,
      bad_date: 1,
      past: 1,
    });
  });

  it("rechaza lo que no es iCal (página de error)", () => {
    expect(parseIcal(fixture("no-ical.html"))).toEqual({
      ok: false,
      reason: "not_ical",
    });
    expect(parseIcal("")).toEqual({ ok: false, reason: "not_ical" });
  });

  it("calendario vacío es válido y no trae eventos", () => {
    expect(
      parseIcal("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"),
    ).toEqual({ ok: true, events: [], skipped: {} });
  });

  it("mantiene la llegada de un evento en curso (no la recorta a hoy)", () => {
    const text =
      "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:a\nDTSTART;VALUE=DATE:20261210\nDTEND;VALUE=DATE:20261216\nEND:VEVENT\nEND:VCALENDAR";
    const r = parseIcal(text, { today: TODAY });
    expect(r.ok && r.events[0]).toMatchObject({
      startsOn: "2026-12-10",
      endsOn: "2026-12-16",
    });
  });

  it("descarta eventos larguísimos o muy lejanos", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:largo",
      "DTSTART;VALUE=DATE:20270101",
      "DTEND;VALUE=DATE:20300101",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:lejos",
      "DTSTART;VALUE=DATE:20300101",
      "DTEND;VALUE=DATE:20300105",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");
    const r = parseIcal(text, { today: TODAY });
    expect(r.ok && r.skipped).toEqual({ too_long: 1, too_far: 1 });
  });

  it("despliega líneas y lee duraciones", () => {
    expect(unfoldLines("A:uno\r\n dos\r\n\ttres\r\nB:x")).toEqual([
      "A:unodostres",
      "B:x",
    ]);
    expect(durationDays("P2D")).toBe(2);
    expect(durationDays("P1W")).toBe(7);
    expect(durationDays("PT36H")).toBe(2);
    expect(durationDays("-P1D")).toBeNull();
    expect(durationDays("cualquiera")).toBeNull();
  });
});

describe("exportación iCal", () => {
  const events = [
    {
      id: "11111111-1111-1111-1111-111111111111",
      kind: "reservation" as const,
      startsOn: "2027-01-10",
      endsOn: "2027-01-12",
    },
    {
      id: "22222222-2222-2222-2222-222222222222",
      kind: "block" as const,
      startsOn: "2027-01-05",
      endsOn: "2027-01-06",
    },
  ];
  it("arma un calendario válido, ordenado, solo con fechas y textos neutros", () => {
    const text = buildIcal(events, {
      now: new Date("2026-12-14T12:00:00Z"),
      calendarName: "Disponibilidad",
    });
    expect(text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(text).toContain("DTSTART;VALUE=DATE:20270110");
    expect(text).toContain("SUMMARY:Reservado");
    expect(text).toContain("SUMMARY:No disponible");
    expect(text).toContain("DTSTAMP:20261214T120000Z");
    expect(text.indexOf("20270105")).toBeLessThan(text.indexOf("20270110"));
    expect(text).not.toMatch(
      /DESCRIPTION|ATTENDEE|ORGANIZER|@[a-z]+\.(com|ar)/i,
    );
    // Lo que exportamos lo vuelve a leer nuestro propio lector.
    const back = parseIcal(text, { today: TODAY });
    expect(back.ok && back.events.map((e) => [e.startsOn, e.endsOn])).toEqual([
      ["2027-01-05", "2027-01-06"],
      ["2027-01-10", "2027-01-12"],
    ]);
  });

  it("pliega líneas largas a 75 bytes sin cortar letras con tilde", () => {
    const long = `X-WR-CALNAME:${"ñ".repeat(80)}`;
    const folded = foldLine(long);
    for (const l of folded.split("\r\n"))
      expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(unfoldLines(folded)).toEqual([long]);
  });

  it("solo acepta tokens largos en hexadecimal y arma la URL pública", () => {
    expect(isExportToken("a".repeat(48))).toBe(true);
    expect(isExportToken("abc")).toBe(false);
    expect(isExportToken(`${"a".repeat(47)}'`)).toBe(false);
    expect(icalExportUrl("https://app.test/", "ab12")).toBe(
      "https://app.test/api/ical/ab12.ics",
    );
  });
});

describe("descarga de calendarios", () => {
  const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const ok = (body: string, headers: Record<string, string> = {}) =>
    (async () =>
      new Response(body, { status: 200, headers })) as unknown as typeof fetch;

  it("valida direcciones: http, https y webcal; nada interno", () => {
    expect(
      validIcalUrl("https://www.airbnb.com/calendar/ical/1.ics?s=abc"),
    ).toBe("https://www.airbnb.com/calendar/ical/1.ics?s=abc");
    expect(validIcalUrl("webcal://calendar.test.com/x.ics")).toBe(
      "https://calendar.test.com/x.ics",
    );
    expect(validIcalUrl("ftp://x.com/a.ics")).toBeNull();
    expect(validIcalUrl("http://localhost/a.ics")).toBeNull();
    expect(validIcalUrl("https://user:pass@x.com/a.ics")).toBeNull();
    expect(validIcalUrl("https://x.com:8080/a.ics")).toBeNull();
  });

  it("baja un calendario público (respuesta grabada)", async () => {
    const r = await fetchIcal("https://www.airbnb.com/calendar/ical/1.ics", {
      lookup: publicLookup,
      fetchImpl: ok(fixture("airbnb.ics"), { "content-type": "text/calendar" }),
    });
    expect(r.ok && r.text).toContain("BEGIN:VCALENDAR");
  });

  it("frena direcciones que resuelven a la red interna", async () => {
    const r = await fetchIcal("https://interno.ejemplo.com/a.ics", {
      lookup: async () => [{ address: "10.0.0.5", family: 4 }],
      fetchImpl: ok("BEGIN:VCALENDAR"),
    });
    expect(r).toEqual({ ok: false, reason: "blocked_host" });
    const ip = await fetchIcal("http://169.254.169.254/latest", {
      lookup: publicLookup,
      fetchImpl: ok("x"),
    });
    expect(ip).toEqual({ ok: false, reason: "blocked_host" });
  });

  it("frena una redirección hacia la red interna", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      return new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1/secreto" },
      });
    }) as unknown as typeof fetch;
    const r = await fetchIcal("https://cdn.ejemplo.com/a.ics", {
      lookup: publicLookup,
      fetchImpl,
    });
    expect(r.ok).toBe(false);
    expect(calls).toBe(1);
  });

  it("corta calendarios demasiado grandes", async () => {
    const r = await fetchIcal("https://x.ejemplo.com/a.ics", {
      lookup: publicLookup,
      fetchImpl: ok("x", { "content-length": String(50_000_000) }),
    });
    expect(r).toEqual({ ok: false, reason: "too_large" });
  });

  it("caso de error: la plataforma responde 404", async () => {
    const r = await fetchIcal(
      "https://www.airbnb.com/calendar/ical/viejo.ics",
      {
        lookup: publicLookup,
        fetchImpl: (async () =>
          new Response(fixture("no-ical.html"), {
            status: 404,
          })) as unknown as typeof fetch,
      },
    );
    expect(r).toEqual({ ok: false, reason: "http_error", detail: "404" });
  });

  it("caso de error: el sitio no existe", async () => {
    const r = await fetchIcal("https://no-existe.ejemplo.com/a.ics", {
      lookup: async () => {
        throw new Error("ENOTFOUND");
      },
      fetchImpl: ok("x"),
    });
    expect(r).toEqual({ ok: false, reason: "dns_failed" });
  });

  it("el simulado devuelve siempre lo mismo para la misma URL", () => {
    const today = new Date("2026-12-14T12:00:00Z");
    const a = mockIcalText("https://x.test/1.ics", today);
    expect(mockIcalText("https://x.test/1.ics", today)).toBe(a);
    const r = parseIcal(a, { today: TODAY });
    expect(r.ok && r.events.length).toBeGreaterThanOrEqual(2);
  });
});

describe("comparación de bloqueos", () => {
  const stored = (
    uid: string,
    s: string,
    e: string,
    extra: Partial<StoredBlock> = {},
  ): StoredBlock => ({
    id: `id-${uid}`,
    external_uid: uid,
    unit_type_id: "T",
    unit_id: "U",
    starts_on: s,
    ends_on: e,
    ...extra,
  });
  const inc = (uid: string, s: string, e: string) => ({
    uid,
    unitTypeId: "T",
    unitId: "U",
    startsOn: s,
    endsOn: e,
  });

  it("alta, cambio de fechas, baja y sin cambios", () => {
    const d = diffBlocks(
      [
        stored("a", "2027-01-01", "2027-01-03"),
        stored("b", "2027-01-05", "2027-01-07"),
        stored("c", "2027-02-01", "2027-02-02"),
      ],
      [
        inc("a", "2027-01-01", "2027-01-03"),
        inc("b", "2027-01-05", "2027-01-08"),
        inc("d", "2027-03-01", "2027-03-02"),
      ],
    );
    expect(d.unchanged).toBe(1);
    expect(d.toUpdate.map((u) => u.id)).toEqual(["id-b"]);
    expect(d.toInsert.map((b) => b.uid)).toEqual(["d"]);
    expect(d.toDelete.map((b) => b.id)).toEqual(["id-c"]);
    const ranges = changedRanges(d);
    // "to" es la última noche bloqueada: el día de salida (02/03) no se manda.
    expect(ranges.get("T")).toEqual({ from: "2027-01-05", to: "2027-03-01" });
  });

  it("limpia duplicados guardados y no repite UIDs entrantes", () => {
    const d = diffBlocks(
      [
        stored("a", "2027-01-01", "2027-01-03"),
        { ...stored("a", "2027-01-01", "2027-01-03"), id: "id-a2" },
      ],
      [
        inc("a", "2027-01-01", "2027-01-03"),
        inc("a", "2027-01-01", "2027-01-04"),
      ],
    );
    expect(d.toDelete.map((b) => b.id)).toEqual(["id-a2"]);
    expect(d.unchanged).toBe(1);
    expect(d.toInsert).toEqual([]);
  });

  it("un calendario vacío da de baja todo; nada cambiado, nada que avisar", () => {
    const d = diffBlocks([stored("a", "2027-01-01", "2027-01-03")], []);
    expect(d.toDelete).toHaveLength(1);
    expect(changedRanges(diffBlocks([], [])).size).toBe(0);
  });

  it("convierte eventos al tipo y unidad del calendario y nombra el origen", () => {
    expect(
      eventsToBlocks(
        [
          {
            uid: "x",
            startsOn: "2027-01-01",
            endsOn: "2027-01-02",
            summary: "Juan",
          },
        ],
        { unit_type_id: "T", unit_id: "U" },
      ),
    ).toEqual([
      {
        uid: "x",
        unitTypeId: "T",
        unitId: "U",
        startsOn: "2027-01-01",
        endsOn: "2027-01-02",
      },
    ]);
    expect(feedHost("https://www.airbnb.com.ar/calendar/ical/1.ics")).toBe(
      "airbnb.com.ar",
    );
    expect(feedHost("rota")).toBe("calendario externo");
  });
});

describe("Pxsol simulado", () => {
  it("reservas plausibles y estables que pasan la validación", () => {
    const range = { from: "2026-12-14", to: "2027-12-14" };
    const a = mockPxsolReservations("hotel", ["R1", "R2"], range);
    expect(a).toEqual(mockPxsolReservations("hotel", ["R1", "R2"], range));
    expect(a.length).toBeGreaterThanOrEqual(4);
    expect(PxsolReservationListSchema.safeParse(a).success).toBe(true);
    expect(a.some((r) => r.status === "cancelled")).toBe(true);
  });

  it("caso de error: una respuesta con fechas al revés no pasa la validación", () => {
    const bad = [
      {
        id: "1",
        roomTypeId: "R",
        checkIn: "2027-01-05",
        checkOut: "2027-01-01",
        status: "confirmed",
        rooms: 1,
      },
    ];
    expect(PxsolReservationListSchema.safeParse(bad).success).toBe(false);
  });

  it("convierte solo reservas activas y mapeadas; varias habitaciones son varios bloqueos", () => {
    const map = new Map([["R1", "tipo-1"]]);
    const { blocks, unmapped } = reservationsToBlocks(
      [
        {
          id: "A",
          roomTypeId: "R1",
          checkIn: "2027-01-01",
          checkOut: "2027-01-03",
          status: "confirmed",
          rooms: 2,
          channel: null,
        },
        {
          id: "B",
          roomTypeId: "R1",
          checkIn: "2027-01-05",
          checkOut: "2027-01-06",
          status: "cancelled",
          rooms: 1,
          channel: null,
        },
        {
          id: "C",
          roomTypeId: "R9",
          checkIn: "2027-01-05",
          checkOut: "2027-01-06",
          status: "pending",
          rooms: 1,
          channel: null,
        },
      ],
      map,
    );
    expect(blocks.map((b) => b.uid)).toEqual(["A#1", "A#2"]);
    expect(
      blocks.every((b) => b.unitTypeId === "tipo-1" && b.unitId === null),
    ).toBe(true);
    expect(unmapped).toEqual(["R9"]);
  });
});

describe("aviso de riesgo", () => {
  it("avisa con iCal y Pxsol, no con Channex ni sin canales", () => {
    expect(channelRiskNotice("ical_only")?.text).toContain(
      "iCal tarda minutos, no segundos: el riesgo de doble venta es mayor",
    );
    expect(channelRiskNotice("pxsol")?.level).toBe("warning");
    expect(channelRiskNotice("channex")).toBeNull();
    expect(channelRiskNotice("internal")).toBeNull();
  });
});
