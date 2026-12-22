// Creativos y reglas de pauta: nombre estándar, control de textos y de briefs, condiciones, presupuesto,
// comparación anónima y que un anuncio nuevo viaje siempre en pausa.
import { describe, expect, it } from "vitest";
import { adWording, briefProblems } from "@/ai/creative/brief";
import {
  check,
  limitOf,
  nextBudget,
  ruleProblem,
  targetsFrom,
  TEMPLATES,
  type Condition,
} from "@/domain/ad-rules/rules";
import {
  assistantHealth,
  byUrgency,
  comparePeers,
  type Comparable,
} from "@/domain/console/portfolio";
import {
  adName,
  DEFAULT_WA,
  fileKind,
  waProblems,
  waWithCode,
  winners,
} from "@/domain/creatives/library";
import { extractRefCode } from "@/domain/identity/ref-code";
import { adMetrics, NO_SPEND, type LeadFacts } from "@/domain/metrics/ads";
import { newAdCode } from "@/integrations/ad-publish";
import { createPausedAd, creativePayload } from "@/integrations/meta/publish";

const lead = (deposit: boolean): LeadFacts =>
  ({
    qualified: true,
    deposit,
    origin_confidence: "verified",
    deposit_confidence: "verified",
    revenue_ars_cents: deposit ? 100_000 : 0,
    revenue_usd_cents: 0,
  }) as LeadFacts;
const metrics = (spend: number, qualified: number, deposits: number) =>
  adMetrics(
    { ...NO_SPEND, spend_cents: spend },
    Array.from({ length: qualified }, (_, i) => lead(i < deposits)),
    "ARS",
  );

describe("nombre y código del anuncio", () => {
  it("arma la nomenclatura fija y no deja que una barra la rompa", () => {
    expect(
      adName({
        hotel: "Complejo | Sierras",
        persona: "Parejas",
        angle: null,
        format: "reel",
        day: "2026-12-22",
      }),
    ).toBe("FH | Complejo Sierras | Parejas | Sin ángulo | Reel | 20261222");
  });
  it("el código que sale en el mensaje es el que lee la bandeja", () => {
    for (let i = 0; i < 50; i++) {
      const code = newAdCode();
      expect(extractRefCode(waWithCode(DEFAULT_WA, code))).toBe(code);
    }
  });
  it("el mensaje pide fechas y personas", () => {
    expect(waProblems(DEFAULT_WA)).toEqual([]);
    expect(waProblems("Hola, quiero info")).toHaveLength(2);
  });
});

describe("archivos", () => {
  it("mira el contenido, no el nombre", () => {
    expect(fileKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image");
    expect(fileKind(new TextEncoder().encode("\0\0\0\x18ftypmp42"))).toBe(
      "video",
    );
    expect(fileKind(new TextEncoder().encode("<html><script>"))).toBeNull();
  });
});

describe("textos", () => {
  it("frena descuentos, precios y frases prohibidas", () => {
    for (const bad of [
      "20% de descuento este finde",
      "Desde $ 90.000 la noche",
      "Una estadía inolvidable",
      "Potenciá tu descanso",
    ])
      expect(adWording([bad]), bad).not.toEqual([]);
    expect(
      adWording(["Si son una pareja que duerme poco, acá no suena nada."]),
    ).toEqual([]);
  });

  const brief = {
    title: "Silencio",
    angle: "Silencio y descanso",
    hook: "¿Hace cuánto no dormís de corrido?",
    why: "Lo más valorado es la tranquilidad.",
    scenes: (
      [
        [0, 3, "gancho"],
        [3, 8, "agitacion"],
        [8, 18, "desarrollo"],
        [18, 22, "remate"],
      ] as const
    ).map(([from, to, part]) => ({
      from,
      to,
      part,
      shot: "Plano fijo",
      screen: "",
      voice: "",
    })),
    composition: null,
    copies: (["paquete", "nombre", "escasez", "bonus", "riesgo"] as const).map(
      (lever) => ({
        lever,
        headline: "Dormir sin ruido",
        first_line: "Si son una pareja que duerme poco",
        body: "Escribinos con las fechas y cuántos son.",
      }),
    ),
    whatsapp: DEFAULT_WA,
  };
  it("acepta un reel completo y señala huecos, orden y palancas que faltan", () => {
    expect(briefProblems(brief, "reel")).toEqual([]);
    const gap = {
      ...brief,
      scenes: brief.scenes.map((s, i) => (i === 1 ? { ...s, from: 4 } : s)),
    };
    expect(briefProblems(gap, "reel").join()).toContain("huecos");
    const swapped = { ...brief, scenes: brief.scenes.slice(0, 3) };
    expect(briefProblems(swapped, "reel").join()).toContain("cuatro partes");
    const few = { ...brief, copies: brief.copies.slice(0, 4) };
    expect(briefProblems(few, "reel").join()).toContain("cinco textos");
    expect(briefProblems(brief, "static").join()).toContain("composición");
    const says = (body: string) =>
      briefProblems(
        { ...brief, copies: brief.copies.map((c) => ({ ...c, body })) },
        "reel",
      ).join();
    expect(says("Son las que primero se ocupan.")).toContain("demanda");
    expect(says("Del otro lado te contesta una persona.")).toContain("persona");
    expect(says("Hay 4 cabañas para dos.")).toBe("");
  });
});

describe("mejor anuncio", () => {
  const row = (adId: string, adsetId: string, m = metrics(100_000, 6, 1)) => ({
    adId,
    adsetId,
    creativeId: null,
    name: adId,
    metrics: m,
  });
  it("elige uno por conjunto y nunca cruza conjuntos", () => {
    const best = winners([
      row("a", "1", metrics(100_000, 6, 1)),
      row("b", "1", metrics(100_000, 6, 3)),
      row("c", "2", metrics(1_000, 6, 6)),
    ]);
    expect(best.map((w) => w.adId)).toEqual(["b"]);
  });
  it("con pocas consultas no hay ganador", () => {
    expect(
      winners([
        row("a", "1", metrics(1, 1, 1)),
        row("b", "1", metrics(1, 2, 1)),
      ]),
    ).toEqual([]);
  });
});

describe("reglas", () => {
  const targets = targetsFrom({
    ad_targets: { deposit_cents: 1000, qualified_cents: 500 },
  });
  const [noDeposit, cheap] = TEMPLATES.map((t) => t.condition) as [
    Condition,
    Condition,
  ];
  it("gastó 2 veces el objetivo sin seña", () => {
    const limit = limitOf(noDeposit, targets)!;
    expect(limit).toBe(2000);
    expect(check(noDeposit, limit, [metrics(2001, 3, 0)]).matched).toBe(true);
    expect(check(noDeposit, limit, [metrics(2000, 3, 0)]).matched).toBe(false);
    expect(check(noDeposit, limit, [metrics(9000, 3, 1)]).matched).toBe(false);
  });
  it("calificada barata: los tres días seguidos, y un día sin consultas corta la racha", () => {
    const limit = limitOf(cheap, targets)!;
    expect(limit).toBe(350);
    const good = metrics(300, 1, 0);
    expect(check(cheap, limit, [good, good, good]).matched).toBe(true);
    expect(check(cheap, limit, [good, metrics(400, 1, 0), good]).matched).toBe(
      false,
    );
    expect(check(cheap, limit, [good, metrics(0, 0, 0), good]).matched).toBe(
      false,
    );
    expect(check(cheap, limit, []).matched).toBe(false);
  });
  it("sin objetivo cargado no hay contra qué comparar", () => {
    expect(limitOf(noDeposit, targetsFrom({}))).toBeNull();
    expect(targetsFrom({ ad_targets: { deposit_cents: -4 } })).toEqual({
      depositCents: null,
      qualifiedCents: null,
    });
  });
  it("el presupuesto sube hasta el techo y no más", () => {
    expect(nextBudget(1000, { pct: 20, max_daily_cents: 1100 })).toEqual({
      cents: 1100,
    });
    expect(nextBudget(1100, { pct: 20, max_daily_cents: 1100 })).toHaveProperty(
      "blocked",
    );
    expect(nextBudget(null, { pct: -10 })).toHaveProperty("blocked");
    expect(nextBudget(1000, { pct: -10 })).toEqual({ cents: 900 });
  });
  it("rechaza las combinaciones que no tienen sentido", () => {
    const base = { condition: cheap, params: null };
    expect(
      ruleProblem({ ...base, scope: { level: "adset" }, action: "pause" }),
    ).toContain("por anuncio");
    expect(
      ruleProblem({
        ...base,
        scope: { level: "adset" },
        action: "scale_budget",
        params: { pct: 20 },
      }),
    ).toContain("techo");
    for (const t of TEMPLATES.filter((x) => x.action !== "scale_budget"))
      expect(ruleProblem({ ...t, params: null }), t.key).toBeNull();
  });
});

describe("Meta", () => {
  it("un anuncio nuevo viaja en pausa", async () => {
    const sent: { url: string; body: string }[] = [];
    const id = await createPausedAd(
      {
        token: "t",
        fetch: async (url: string | URL | Request, init?: RequestInit) => {
          sent.push({ url: String(url), body: String(init?.body) });
          return new Response(JSON.stringify({ id: "9" }), { status: 200 });
        },
      } as never,
      "act_1",
      { name: "FH", adsetId: "2", creativeId: "3" },
    );
    expect(id).toBe("9");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toContain("act_1/ads");
    expect(sent[0]!.body).toContain("PAUSED");
    expect(sent[0]!.body).not.toContain("ACTIVE");
  });
  it("el creativo lleva a WhatsApp con el mensaje ya escrito", () => {
    const p = creativePayload({
      name: "FH",
      pageId: "7",
      headline: "Título",
      body: "Texto",
      waMessage: "Hola ref:ABC234",
      greeting: "Hola",
      media: { kind: "image", hash: "h" },
    });
    const text = JSON.stringify(p);
    expect(text).toContain("WHATSAPP_MESSAGE");
    expect(text).toContain("ref:ABC234");
  });
});

describe("consola", () => {
  const hotel = (id: string, over: Partial<Comparable> = {}): Comparable => ({
    id,
    type: "cabins",
    province: "Córdoba",
    isDemo: false,
    currency: "ARS",
    occupancy: 0.5,
    adrCents: 100,
    directShare: 0.5,
    depositRate: 0.5,
    ...over,
  });
  it("con menos de tres parecidos no muestra ningún número", () => {
    const me = hotel("yo");
    const v = comparePeers(me, [me, hotel("a"), hotel("b")]);
    expect(v.peers).toBe(2);
    expect(Object.values(v.median).every((x) => x === null)).toBe(true);
  });
  it("mediana de los parecidos, sin la demo, otras provincias ni otra moneda", () => {
    const me = hotel("yo", { occupancy: 0.9 });
    const v = comparePeers(me, [
      me,
      hotel("a", { occupancy: 0.2 }),
      hotel("b", { occupancy: 0.4 }),
      hotel("c", { occupancy: 0.6, currency: "USD" }),
      hotel("d", { isDemo: true, occupancy: 1 }),
      hotel("e", { province: "Salta", occupancy: 1 }),
      hotel("f", { type: "hotel", occupancy: 1 }),
    ]);
    expect(v.peers).toBe(3);
    expect(v.median.occupancy).toBe(0.4);
    // Queda uno en dólares: con dos en pesos no alcanza.
    expect(v.median.adrCents).toBeNull();
  });
  it("ordena por urgencia y lee la salud del asistente", () => {
    const r = (high: number, medium: number, occupancy: number) => ({
      high,
      medium,
      occupancy,
    });
    expect(byUrgency([r(0, 3, 0.1), r(1, 0, 0.9), r(0, 3, 0)])).toEqual([
      r(1, 0, 0.9),
      r(0, 3, 0),
      r(0, 3, 0.1),
    ]);
    const base = {
      mode: "autopilot",
      runs: 20,
      failed: 0,
      questions: 0,
    } as const;
    expect(assistantHealth(base).level).toBe("ok");
    expect(assistantHealth({ ...base, runs: 0 }).level).toBe("off");
    expect(assistantHealth({ ...base, failed: 3 }).level).toBe("bad");
    expect(assistantHealth({ ...base, questions: 5 }).level).toBe("check");
    expect(assistantHealth({ ...base, mode: "off" }).level).toBe("off");
  });
});
