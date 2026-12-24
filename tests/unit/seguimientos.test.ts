// Seguimientos: a qué hora sale cada uno según la fecha consultada, cuándo el huésped pide la baja y
// qué dicen las plantillas de fuera de la ventana.
import { describe, expect, it } from "vitest";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import {
  FOLLOWUP_TEMPLATES,
  followupTier,
  followupTimes,
  intoHours,
  isOptOutText,
  templateParams,
} from "@/domain/sales/followups";
import { localHour } from "@/lib/dates";

const TZ = "America/Argentina/Buenos_Aires";
const settings = botSettingsFrom({}).followups;
/** Hora de Argentina (UTC-3) del 16/12/2026. */
const ar = (h: number, m = 0, day = 16) =>
  new Date(Date.UTC(2026, 11, day, h + 3, m));
const times = (now: Date, checkIn: string | null) =>
  followupTimes({
    now,
    lastInboundAt: now,
    checkIn,
    timezone: TZ,
    settings,
    randomMinutes: 7,
  });

describe("cercanía de la fecha", () => {
  it.each([
    ["2026-12-16", "today"],
    ["2026-12-17", "days3"],
    ["2026-12-19", "days3"],
    ["2026-12-20", "days7"],
    ["2026-12-23", "days7"],
    ["2026-12-24", "later"],
    ["2026-12-10", "none"],
    [null, "none"],
  ])("%s es %s", (checkIn, tier) =>
    expect(followupTier(checkIn, "2026-12-16")).toBe(tier),
  );
});

describe("a qué hora sale cada uno", () => {
  it("para hoy: 1 hora y 6 horas después", () => {
    expect(times(ar(11), "2026-12-16")).toEqual({ first: ar(12), second: ar(17) });
  });
  it("en 3 días: a las 4 horas, y el segundo dentro de las 24 h", () => {
    expect(times(ar(13), "2026-12-18")).toEqual({
      first: ar(17),
      second: ar(9, 0, 17),
    });
  });
  it("a la semana: a las 6 horas", () => {
    expect(times(ar(10), "2026-12-22").first).toEqual(ar(16));
  });
  it("lejos o sin fecha: 20 horas y 3 días", () => {
    expect(times(ar(15), "2027-03-09")).toEqual({
      first: ar(11, 0, 17),
      second: ar(15, 0, 19),
    });
    expect(times(ar(15), null).first).toEqual(ar(11, 0, 17));
  });
  it("si el segundo no entra en la ventana de 24 h, se adelanta", () => {
    const t = times(ar(9), "2026-12-18");
    // 20 h después son las 5: iría a las 9.07, con la ventana cerrada desde las 8.30.
    expect(t).toEqual({ first: ar(13), second: ar(20, 30) });
  });
  it("de cualquier hora del día, siempre entre las 9 y las 21 y con 2 horas entre uno y otro", () => {
    for (let h = 0; h < 24; h++)
      for (const d of ["2026-12-16", "2026-12-18", "2026-12-22", "2027-02-01", null]) {
        const t = times(ar(h, 20), d);
        for (const x of [t.first, t.second])
          if (x) {
            expect(localHour(x, TZ)).toBeGreaterThanOrEqual(9);
            expect(localHour(x, TZ)).toBeLessThan(21);
          }
        if (t.second)
          expect(t.second.getTime() - t.first.getTime()).toBeGreaterThanOrEqual(
            7_200_000,
          );
      }
  });
  it("V-63: usa la hora del hotel, no la del servidor", () => {
    // 23.30 UTC son las 20.30 en Argentina: todavía se puede.
    const at = new Date("2026-12-16T23:30:00Z");
    expect(intoHours(at, settings, TZ, 5)).toEqual(at);
    // 00.30 UTC son las 21.30: pasa a las 9.05 del día siguiente.
    expect(
      intoHours(new Date("2026-12-17T00:30:00Z"), settings, TZ, 5),
    ).toEqual(ar(9, 5, 17));
  });
});

describe("pedido de baja", () => {
  it.each([
    "No me escriban más",
    "por favor no me manden mas nada",
    "Quiero darme de baja",
    "dejen de escribirme",
    "BAJA",
    "no quiero recibir más mensajes",
  ])("detecta: %s", (t) => expect(isOptOutText(t)).toBe(true));

  it.each([
    "Hola, ¿tienen lugar para el finde?",
    "No me mandes la ubicación todavía, después te aviso",
    "La temperatura baja de noche?",
    "",
  ])("no confunde: %s", (t) => expect(isOptOutText(t)).toBe(false));
});

describe("plantillas de fuera de la ventana", () => {
  it("tantas variables como datos, sin precio, link ni descuento", () => {
    for (const t of Object.values(FOLLOWUP_TEMPLATES)) {
      const used = new Set(t.body.match(/\{\{\d+\}\}/g));
      expect(used.size).toBe(t.variables.length);
      expect(templateParams(null, "Cabañas")).toHaveLength(t.variables.length);
      expect(t.body).not.toMatch(/https?:|\$|descuento|promo/i);
    }
  });
});
