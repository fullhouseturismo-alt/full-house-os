// Calendario del viaje del huésped: orden de los pasos, nada antes de reservar, cambio de fechas y
// modo acelerado (días como minutos).
import { describe, expect, it } from "vitest";
import {
  accelerate,
  isLate,
  journeyPlan,
  JOURNEYS,
  stepWhen,
} from "@/domain/journeys/steps";
import { templateProblems, withExamples } from "@/domain/journeys/templates";
import { JOURNEY_TEMPLATES, stepText } from "@/domain/journeys/texts";
import { localToUtc } from "@/lib/dates";

const TZ = "America/Argentina/Buenos_Aires";
const BOOKED = localToUtc("2027-01-05", "15:00", TZ);
const MIN = 60_000;

describe("calendario del viaje", () => {
  it("una reserva con tiempo: cada paso en su día y en orden", () => {
    const plan = journeyPlan(
      "estadia",
      {
        timezone: TZ,
        booked: BOOKED,
        checkIn: "2027-01-20",
        checkOut: "2027-01-23",
      },
      { startedAt: BOOKED, minutesPerDay: null },
    );
    expect(plan.map((p) => p.step.key)).toEqual([
      "confirmacion",
      "checkin_online",
      "oferta_previa",
      "pre_llegada",
      "bienvenida",
      "pulso",
      "pre_salida",
      "encuesta",
      "resena",
    ]);
    const at = (k: string) =>
      plan.find((p) => p.step.key === k)!.dueAt.toISOString();
    expect(at("checkin_online")).toBe(
      localToUtc("2027-01-17", "11:00", TZ).toISOString(),
    );
    expect(at("pre_llegada")).toBe(
      localToUtc("2027-01-19", "11:00", TZ).toISOString(),
    );
    expect(at("bienvenida")).toBe(
      localToUtc("2027-01-20", "15:00", TZ).toISOString(),
    );
    expect(at("pre_salida")).toBe(
      localToUtc("2027-01-22", "18:00", TZ).toISOString(),
    );
  });

  it("si cambian las fechas de la reserva, el calendario se corre solo", () => {
    const plan = journeyPlan(
      "estadia",
      {
        timezone: TZ,
        booked: BOOKED,
        checkIn: "2027-02-10",
        checkOut: "2027-02-12",
      },
      { startedAt: BOOKED, minutesPerDay: null },
    );
    expect(
      plan.find((p) => p.step.key === "bienvenida")!.dueAt.toISOString(),
    ).toBe(localToUtc("2027-02-10", "15:00", TZ).toISOString());
  });

  it("nada sale antes de reservar: lo atrasado sale al reservar", () => {
    const plan = journeyPlan(
      "estadia",
      {
        timezone: TZ,
        booked: BOOKED,
        checkIn: "2027-01-06",
        checkOut: "2027-01-08",
      },
      { startedAt: BOOKED, minutesPerDay: null },
    );
    const first = plan.slice(0, 3).map((p) => p.dueAt.getTime());
    expect(first.every((t) => t === BOOKED.getTime())).toBe(true);
  });

  it("modo acelerado: un día dura los minutos elegidos y nada llega tarde", () => {
    const due = new Date(BOOKED.getTime() + 3 * 86_400_000);
    expect(accelerate(due, BOOKED, 1).getTime()).toBe(
      BOOKED.getTime() + 3 * MIN,
    );
    expect(accelerate(due, BOOKED, null)).toEqual(due);
    const plan = journeyPlan(
      "estadia",
      {
        timezone: TZ,
        booked: BOOKED,
        checkIn: "2027-01-08",
        checkOut: "2027-01-10",
      },
      { startedAt: BOOKED, minutesPerDay: 1 },
    );
    const last = plan.at(-1)!;
    const exit = plan.find((p) => p.step.key === "pre_salida")!;
    expect(last.dueAt.getTime() - BOOKED.getTime()).toBeLessThan(9 * MIN);
    expect(isLate(last, new Date(BOOKED.getTime() + 999 * MIN), 1)).toBe(false);
    expect(
      isLate(exit, new Date(exit.dueAt.getTime() + 13 * 3_600_000), null),
    ).toBe(true);
  });

  it("los textos no hablan de precio y las plantillas tienen un ejemplo por variable", () => {
    const facts = {
      firstName: "Ana",
      propertyName: "Cabañas",
      checkIn: "8/1",
      checkOut: "10/1",
    };
    for (const k of [
      "confirmacion",
      "checkin_online",
      "oferta_previa",
      "pre_llegada",
      "bienvenida",
      "pre_salida",
    ]) {
      const t = stepText(k, facts);
      expect(t.lines.join(" ")).not.toMatch(
        /\$|descuento|% off|oferta especial/i,
      );
    }
    for (const t of Object.values(JOURNEY_TEMPLATES)) {
      const vars = t.body.match(/\{\{\d+\}\}/g) ?? [];
      expect(vars).toHaveLength(t.variables.length);
      expect(t.examples).toHaveLength(t.variables.length);
    }
  });
});

describe("plantillas de WhatsApp antes de Meta", () => {
  it("las del viaje pasan todas las reglas de Meta", () => {
    for (const [name, t] of Object.entries(JOURNEY_TEMPLATES))
      expect(
        templateProblems({
          name,
          category: t.category,
          body: t.body,
          examples: t.examples,
        }),
      ).toEqual([]);
  });

  it("frena lo que Meta rechaza", () => {
    const p = (
      o: Partial<{
        name: string;
        category: string;
        body: string;
        examples: string[];
      }>,
    ) =>
      templateProblems({
        name: "ok",
        category: "utility",
        body: "Hola {{1}}, gracias.",
        examples: ["Ana"],
        ...o,
      });
    expect(p({})).toEqual([]);
    expect(p({ name: "Con Espacios" })[0]).toMatch(/minúsculas/);
    expect(p({ body: "Hola, tu link: {{1}}" })[0]).toMatch(
      /empiezan o terminan/,
    );
    expect(p({ body: "Hola {{2}}, gracias." })[0]).toMatch(/en orden/);
    expect(p({ examples: [] })[0]).toMatch(/ejemplo/);
    expect(p({ body: "Hola {{1}}, tenemos una promo para vos." })[0]).toMatch(
      /marketing/,
    );
    expect(withExamples("Hola {{1}} en {{2}}.", ["Ana", "Cabañas"])).toBe(
      "Hola Ana en Cabañas.",
    );
  });
});

describe("cuándo sale cada paso, en palabras", () => {
  it("los pasos de la estadía", () => {
    expect(JOURNEYS.estadia.steps.map(stepWhen)).toEqual([
      "al reservar",
      "3 días antes de llegar, 11 h",
      "2 días antes de llegar, 11 h",
      "el día antes de llegar, 11 h",
      "el día que llega, 15 h",
      "1 día después de llegar, 11 h",
      "el día antes de irse, 18 h",
      "1 día después de irse, 11 h",
      "3 días después de irse, 11 h",
    ]);
  });
});
