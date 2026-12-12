// Puntaje de lead (reglas por código más ajuste acotado del modelo) y qué se guarda de lo que
// extrae la IA de una conversación.
import { describe, expect, it } from "vitest";
import {
  planExtraction,
  validStay,
  type CurrentOpportunity,
  type Extracted,
} from "@/domain/sales/extraction";
import {
  guestReplyMedianMinutes,
  leadScore,
  type LeadSignals,
} from "@/domain/sales/lead-score";

const empty: LeadSignals = {
  hasDates: false,
  hasPeople: false,
  childrenAgesKnown: false,
  hasOccasion: false,
  quoteSent: false,
  paymentLinkSent: false,
  guestReplyMedianMinutes: null,
  guestMessages: 1,
  objections: [],
  sentiment: 0,
  daysSinceLastInbound: 0,
  stage: "new",
  intent: "info",
};

describe("puntaje de lead", () => {
  it("una consulta vacía arranca bajo", () => {
    const r = leadScore(empty);
    expect(r.score).toBe(10);
    expect(r.reasons.map((x) => x.code)).toEqual(["base"]);
  });

  it("fechas, personas, cotización y link suben el puntaje", () => {
    const r = leadScore({
      ...empty,
      hasDates: true,
      hasPeople: true,
      quoteSent: true,
      paymentLinkSent: true,
      guestReplyMedianMinutes: 5,
      intent: "booking",
    });
    expect(r.score).toBe(10 + 20 + 15 + 15 + 10 + 10 + 5);
    expect(r.reasons.map((x) => x.code)).toContain("fast_reply");
  });

  it("la objeción de precio y el tono negativo restan", () => {
    const base = leadScore({ ...empty, hasDates: true, hasPeople: true });
    const r = leadScore({
      ...empty,
      hasDates: true,
      hasPeople: true,
      objections: ["precio"],
      sentiment: -1,
    });
    expect(r.score).toBe(base.score - 10 - 5);
  });

  it("el ajuste del modelo queda acotado a ±10 y deja su motivo", () => {
    const r = leadScore(empty, 50, "Dijo que confirma hoy");
    expect(r.score).toBe(20);
    expect(r.reasons.at(-1)).toEqual({
      code: "model",
      label: "Dijo que confirma hoy",
      points: 10,
    });
    expect(leadScore(empty, -50).score).toBe(0);
  });

  it("nunca sale de 0 a 100 y respeta ganada y perdida", () => {
    const all = leadScore(
      {
        ...empty,
        hasDates: true,
        hasPeople: true,
        childrenAgesKnown: true,
        hasOccasion: true,
        quoteSent: true,
        paymentLinkSent: true,
        guestReplyMedianMinutes: 1,
        guestMessages: 10,
        sentiment: 2,
        stage: "deposit_pending",
        intent: "booking",
      },
      10,
    );
    expect(all.score).toBe(100);
    expect(leadScore({ ...empty, stage: "confirmed" }).score).toBe(100);
    expect(leadScore({ ...empty, stage: "lost" }).score).toBe(0);
  });

  it("si hace una semana que no escribe, baja", () => {
    const r = leadScore({ ...empty, hasDates: true, daysSinceLastInbound: 8 });
    expect(r.score).toBe(10 + 20 - 20);
  });

  it("mide cuánto tarda el huésped en contestar", () => {
    const t = (min: number) =>
      new Date(Date.UTC(2026, 11, 12, 12, min)).toISOString();
    expect(
      guestReplyMedianMinutes([
        { direction: "in", sent_at: t(0) },
        { direction: "out", sent_at: t(1) },
        { direction: "in", sent_at: t(5) },
        { direction: "out", sent_at: t(10) },
        { direction: "out", sent_at: t(11) },
        { direction: "in", sent_at: t(40) },
      ]),
    ).toBe(17);
    expect(guestReplyMedianMinutes([{ direction: "in", sent_at: t(0) }])).toBe(
      null,
    );
  });
});

const x: Extracted = {
  check_in: "2027-01-20",
  check_out: "2027-01-23",
  adults: 2,
  children: 1,
  children_ages: [5],
  occasion: "vacaciones con chicos",
  objections: [{ type: "precio", text: "está caro" }],
  intent: "booking",
  sentiment: 1,
  suggested_stage: "qualified",
  summary: "Familia",
};

const opp: CurrentOpportunity = {
  stage: "new",
  owner_type: "ai",
  check_in: null,
  check_out: null,
  adults: null,
  children: null,
  children_ages: null,
  occasion: null,
  objections: [],
  qualified_at: null,
};

describe("qué se guarda de la extracción", () => {
  const today = "2026-12-12";

  it("completa la oportunidad y la pasa a calificada", () => {
    const p = planExtraction(
      x,
      opp,
      { has_children: null, children_ages: null },
      today,
    );
    expect(p.opportunity).toEqual({
      check_in: "2027-01-20",
      check_out: "2027-01-23",
      adults: 2,
      children: 1,
      children_ages: [5],
      occasion: "vacaciones con chicos",
      objections: ["precio"],
    });
    expect(p.qualify).toBe(true);
    expect(p.guest).toEqual({ children_ages: [5], has_children: true });
  });

  it("no pisa lo que cargó una persona ni la mueve de etapa", () => {
    const p = planExtraction(
      x,
      {
        ...opp,
        owner_type: "human",
        adults: 4,
        check_in: "2027-02-01",
        check_out: "2027-02-03",
      },
      null,
      today,
    );
    expect(p.opportunity.adults).toBeUndefined();
    expect(p.opportunity.check_in).toBeUndefined();
    expect(p.opportunity.children).toBe(1);
    expect(p.qualify).toBe(false);
  });

  it("una oportunidad ganada o perdida no se toca", () => {
    for (const stage of ["confirmed", "lost"]) {
      const p = planExtraction(x, { ...opp, stage }, null, today);
      expect(p.opportunity).toEqual({});
      expect(p.qualify).toBe(false);
    }
  });

  it("no vuelve atrás una cotizada", () => {
    expect(
      planExtraction(x, { ...opp, stage: "quoted" }, null, today).qualify,
    ).toBe(false);
  });

  it("la ficha del huésped solo se completa si falta", () => {
    const p = planExtraction(
      x,
      opp,
      { has_children: false, children_ages: [9] },
      today,
    );
    expect(p.guest).toEqual({});
  });

  it("descarta fechas pasadas, al revés o eternas", () => {
    expect(validStay("2026-12-01", "2026-12-03", today)).toBeNull();
    expect(validStay("2027-01-05", "2027-01-03", today)).toBeNull();
    expect(validStay("2027-01-01", "2027-04-01", today)).toBeNull();
    expect(validStay("2027-13-01", "2027-13-03", today)).toBeNull();
    expect(validStay("2027-01-01", "2027-01-04", today)).toEqual({
      check_in: "2027-01-01",
      check_out: "2027-01-04",
    });
    const p = planExtraction(
      { ...x, check_in: "2026-01-01", check_out: "2026-01-03" },
      opp,
      null,
      today,
    );
    expect(p.opportunity.check_in).toBeUndefined();
    expect(p.qualify).toBe(false);
  });
});
