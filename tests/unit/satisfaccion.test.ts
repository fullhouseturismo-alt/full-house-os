// Satisfacción sin base: respuesta al pulso, a quién se le pide la reseña, planilla de reseñas, mapa y
// cita textual.
import { describe, expect, it } from "vitest";
import { signed } from "@/components/satisfaction/grid";
import { isLiteral } from "@/ai/feedback/read";
import { JOURNEYS, journeyPlan } from "@/domain/journeys/steps";
import { templateProblems } from "@/domain/journeys/templates";
import { JOURNEY_TEMPLATES } from "@/domain/journeys/texts";
import { isComplaint } from "@/domain/satisfaction/complaint";
import {
  buildGrid,
  buildStages,
  monthsBack,
  mostValued,
  npsOf,
  tone,
  topProblems,
  type SatisfactionData,
} from "@/domain/satisfaction/map";
import { parsePulse, pulseButtons } from "@/domain/satisfaction/pulse-answer";
import { parseReviews } from "@/domain/satisfaction/reviews-import";
import {
  isGoogleUrl,
  reviewLinkFor,
  satisfactionSettings,
} from "@/domain/satisfaction/settings";
import { surveyOpen } from "@/domain/satisfaction/survey";

describe("respuesta al pulso", () => {
  it.each([
    ["2", 2, ""],
    [" 5! ", 5, ""],
    ["5 😊", 5, ""],
    ["3 de 5", 3, ""],
    ["4/5", 4, ""],
    ["2: Mal", 2, ""],
    ["2, no anda el agua caliente", 2, "no anda el agua caliente"],
    ["1\nhay ruido", 1, "hay ruido"],
  ])("%j es una nota", (text, score, comment) => {
    expect(parsePulse(text)).toEqual({ score, comment });
  });
  it.each([
    "2 toallas por favor",
    "6",
    "10",
    "4.5",
    "hola",
    "",
    "a las 5",
    "2-3",
    null,
  ])("%j no es una nota", (text) => expect(parsePulse(text)).toBeNull());
  it("el botón manda sobre el texto y entra en el largo de Meta", () => {
    expect(parsePulse("lo que sea", "pulse:1")).toEqual({
      score: 1,
      comment: "",
    });
    expect(pulseButtons()).toHaveLength(5);
    for (const b of pulseButtons())
      expect(b.title.length).toBeLessThanOrEqual(24);
  });
});

describe("pedido de reseña", () => {
  const url = "https://g.page/r/abc/review";
  const read = (o: object) => satisfactionSettings({ satisfaction: o });
  it("por defecto, solo a quien puso 9 o 10", () => {
    const s = read({ review_url: url });
    expect([0, 6, 7, 8].map((n) => reviewLinkFor(s, n))).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect([9, 10].map((n) => reviewLinkFor(s, n))).toEqual([url, url]);
    expect(reviewLinkFor(s, null)).toBeNull();
  });
  it("se puede cambiar a todos; sin link no se pide", () => {
    expect(
      reviewLinkFor(read({ review_url: url, review_audience: "all" }), 2),
    ).toBe(url);
    expect(reviewLinkFor(read({}), 10)).toBeNull();
  });
  it("solo acepta links de Google", () => {
    for (const ok of [
      url,
      "https://search.google.com/local/writereview?placeid=x",
      "https://maps.app.goo.gl/x",
      "https://www.google.com.ar/maps",
    ])
      expect(isGoogleUrl(ok), ok).toBe(true);
    for (const bad of [
      "http://g.page/x",
      "https://google.com.estafa.net",
      "https://migoogle.com",
      "javascript:alert(1)",
      "x",
    ])
      expect(isGoogleUrl(bad), bad).toBe(false);
  });
});

describe("viaje", () => {
  const plan = (checkOut: string) =>
    journeyPlan(
      "estadia",
      {
        timezone: "America/Argentina/Buenos_Aires",
        booked: new Date("2027-01-05T15:00:00Z"),
        checkIn: "2027-01-20",
        checkOut,
      },
      { startedAt: new Date("2027-01-05T15:00:00Z"), minutesPerDay: null },
    );
  it("pulso el segundo día, encuesta al otro día de irse y reseña a los tres", () => {
    const at = Object.fromEntries(
      plan("2027-01-23").map((p) => [p.step.key, p.dueAt.toISOString()]),
    );
    expect(at.pulso).toBe("2027-01-21T14:00:00.000Z");
    expect(at.encuesta).toBe("2027-01-24T14:00:00.000Z");
    expect(at.resena).toBe("2027-01-26T14:00:00.000Z");
  });
  it("una sola noche no lleva pulso", () => {
    expect(plan("2027-01-21").map((p) => p.step.key)).not.toContain("pulso");
  });
  it("las plantillas nuevas pasan la revisión de Meta", () => {
    for (const s of JOURNEYS.estadia.steps) {
      const t = s.template ? JOURNEY_TEMPLATES[s.template] : null;
      if (t)
        expect(templateProblems({ name: s.template!, ...t }), s.key).toEqual(
          [],
        );
    }
    for (const b of JOURNEY_TEMPLATES.pulso!.buttons!)
      expect(b.length).toBeLessThanOrEqual(25);
  });
});

describe("encuesta", () => {
  it("se abre el día de salida o con el check-out hecho", () => {
    const r = { status: "checked_in", check_out: "2027-01-23" };
    expect(surveyOpen(r, "2027-01-22")).toBe(false);
    expect(surveyOpen(r, "2027-01-23")).toBe(true);
    expect(surveyOpen({ ...r, status: "checked_out" }, "2027-01-21")).toBe(
      true,
    );
    expect(surveyOpen({ ...r, status: "cancelled" }, "2027-01-24")).toBe(false);
  });
});

describe("planilla de reseñas", () => {
  const today = "2026-12-21";
  it("lee fechas argentinas, puntajes con coma y textos con comas", () => {
    const r = parseReviews(
      'Fecha;Plataforma;Puntaje;Texto;Autor\n03/11/2026;Google;5;"Hermoso, impecable";Ana\n10/11/2026;Booking.com;8,5;Buen desayuno;',
      today,
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.rows).toMatchObject([
      {
        platform: "google",
        rating: 5,
        text: "Hermoso, impecable",
        author: "Ana",
        published_at: "2026-11-03T15:00:00Z",
      },
      { platform: "booking", rating: 8.5, author: null },
    ]);
    expect(r.errors).toEqual([]);
  });
  it("avisa la fila mala y no repite las iguales", () => {
    const r = parseReviews(
      "fecha,plataforma,puntaje,texto\n01/11/2026,Google,9,x\n40/11/2026,Google,5,x\n01/11/2026,Yelp,5,x\n01/12/2027,Google,5,x\n01/11/2026,Google,4,Lindo\n01/11/2026,Google,4,Lindo",
      today,
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.errors.map((e) => e.line)).toEqual([2, 3, 4, 5]);
    expect(r.rows).toHaveLength(1);
  });
  it("sin las columnas necesarias explica qué falta", () => {
    expect(parseReviews("a,b\n1,2", today)).toMatchObject({ ok: false });
  });
});

describe("mapa", () => {
  const cell = (
    aspect: string,
    n: number,
    total: number,
    negative: number,
  ) => ({ aspect, n, total, negative });
  const data: SatisfactionData = {
    nps: [],
    pulse: [],
    months: [
      { month: "2026-11", ...cell("wifi", 4, -5, 4) },
      { month: "2026-12", ...cell("wifi", 2, 1, 0) },
      { month: "2026-12", ...cell("desayuno", 2, -2, 2) },
    ],
    units: [
      { unit_id: "a", unit: "Cabaña 1", ...cell("wifi", 3, -4, 3) },
      { unit_id: "b", unit: "Cabaña 2", ...cell("wifi", 1, -1, 1) },
    ],
    segments: [
      { segment: "parejas", ...cell("limpieza", 5, 8, 0), positive: 5 },
      { segment: "parejas", ...cell("wifi", 6, -4, 5), positive: 1 },
      { segment: "familias", ...cell("limpieza", 2, 4, 0), positive: 2 },
    ],
    stages: [
      { stage: "estadia", ...cell("wifi", 6, -4, 4), positive: 2 },
      { stage: "estadia", ...cell("limpieza", 5, 8, 0), positive: 5 },
    ],
  };
  it("NPS: promotores menos detractores, en puntos", () => {
    expect(
      npsOf([
        { n: 6, promoters: 4, detractors: 1 },
        { n: 4, promoters: 1, detractors: 2 },
      ]),
    ).toEqual({ value: 20, n: 10 });
    expect(npsOf([])).toBeNull();
  });
  it("promedia por menciones y deja vacío lo que no tiene", () => {
    const g = buildGrid(
      data.months,
      [
        { key: "2026-11", label: "nov" },
        { key: "2026-12", label: "dic" },
      ],
      (r) => r.month,
    );
    expect(g.rows.map((r) => r.aspect)).toEqual(["wifi", "desayuno"]);
    expect(g.rows[0]!.total).toEqual({ n: 6, avg: -4 / 6, negative: 4 });
    expect(g.rows[1]!.cells).toEqual([null, { n: 2, avg: -1, negative: 2 }]);
  });
  it("lo primero a resolver pide 3 quejas y dice en qué unidad se repite", () => {
    expect(topProblems(data)).toEqual([
      {
        aspect: "wifi",
        negative: 4,
        n: 6,
        units: [{ name: "Cabaña 1", negative: 3 }],
      },
    ]);
  });
  it("lo más valorado pide 3 elogios y promedio a favor", () => {
    expect(mostValued(data.segments)).toEqual([
      { segment: "parejas", top: [{ aspect: "limpieza", positive: 5, n: 5 }] },
    ]);
  });
  it("recorrido: qué suma y qué resta en cada momento", () => {
    const s = buildStages(data.stages);
    expect(s).toHaveLength(9);
    expect(s.find((x) => x.stage === "estadia")).toEqual({
      stage: "estadia",
      positive: 7,
      negative: 4,
      adds: "limpieza",
      subtracts: "wifi",
    });
  });
  it("tonos y meses", () => {
    expect([-2, -0.5, 0, 0.5, 1.5].map(tone)).toEqual([-2, -1, 0, 1, 2]);
    expect(monthsBack("2027-01", 3)).toEqual(["2026-11", "2026-12", "2027-01"]);
  });
});

describe("número con signo", () => {
  it("lo que redondea a cero va sin signo", () => {
    expect([-0.04, 0.04, 0, -0.5, 1.25].map(signed)).toEqual([
      "0,0",
      "0,0",
      "0,0",
      expect.stringMatching(/^[-−]0,5$/),
      "+1,3",
    ]);
  });
});

describe("queja", () => {
  it("3 de 5 y 6 de 10 frenan las ventas; 4 y 7 no", () => {
    const pulse = (score: unknown) =>
      isComplaint({ name: "pulse_answered", properties: { score } });
    const nps = (n: unknown) =>
      isComplaint({ name: "nps_answered", properties: { nps: n } });
    expect([pulse(3), pulse(4), nps(6), nps(0), nps(7)]).toEqual([
      true,
      false,
      true,
      true,
      false,
    ]);
    expect([pulse(undefined), nps(null)]).toEqual([false, false]);
  });
});

describe("cita textual", () => {
  it("perdona mayúsculas, acentos y puntuación, no palabras cambiadas", () => {
    const t = "El café estaba frío, y Marta un amor.";
    expect(isLiteral("el cafe estaba frio", t)).toBe(true);
    expect(isLiteral("Marta, un amor", t)).toBe(true);
    expect(isLiteral("el café estaba helado", t)).toBe(false);
    expect(isLiteral("", t)).toBe(false);
  });
});
