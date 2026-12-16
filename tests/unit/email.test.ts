// Email marketing: qué puede salir, a dónde lleva cada botón, el ritmo de envío, los segmentos, la firma
// de Resend, el dominio y el borrador de Claude. Sin base ni llamadas reales.
import { afterEach, describe, expect, it, vi } from "vitest";
import { draftEmail, type DraftFacts } from "@/ai/email/draft";
import type { Transport } from "@/ai/client";
import { decideContact, DEFAULT_POLICY } from "@/domain/contact";
import {
  BASE_TEMPLATES,
  Blocks,
  blocksFrom,
  contentProblems,
  isSafeUrl,
  linkFor,
  personalize,
  withUtm,
  wordingProblems,
  type Block,
} from "@/domain/email/content";
import { healthProblem, remainingToday } from "@/domain/email/pace";
import { describeRules, rulesFrom } from "@/domain/email/segments";
import { emailBrand, emailSettings } from "@/domain/email/settings";
import { renderCampaign } from "@/emails/campaign";
import { sendEmail } from "@/integrations/resend";
import {
  checkDomain,
  createDomain,
  hasDmarc,
} from "@/integrations/resend/domains";
import { signResend, verifyResend } from "@/integrations/resend/signature";
import { localToUtc } from "@/lib/dates";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ctx = {
  bookingUrl: "https://app.test/r/cabanas",
  whatsapp: "+5493515550000",
};
const good: Block[] = [
  {
    type: "text",
    text: "Hola {{nombre}}, marzo está tranquilo en las sierras.",
  },
  { type: "button", label: "Ver fechas", url: "" },
];

describe("contenido", () => {
  it("pone el nombre, y sin nombre no deja el hueco", () => {
    expect(personalize("Hola {{nombre}}, ¿cómo va?", "Ana")).toBe(
      "Hola Ana, ¿cómo va?",
    );
    expect(personalize("Hola {{ nombre }}, ¿cómo va?", null)).toBe(
      "Hola, ¿cómo va?",
    );
    expect(personalize("{{nombre}}", "$& $1")).toBe("$& $1");
  });

  it("los botones llevan a la web, a WhatsApp o a una dirección segura", () => {
    expect(linkFor(good, 1, ctx)).toBe("https://app.test/r/cabanas");
    expect(linkFor(good, 0, ctx)).toBeNull();
    expect(linkFor(good, 9, ctx)).toBeNull();
    const wa: Block[] = [
      { type: "whatsapp", label: "Escribinos", message: "Hola, ¿hay lugar?" },
    ];
    expect(linkFor(wa, 0, ctx)).toBe(
      "https://wa.me/5493515550000?text=Hola%2C%20%C2%BFhay%20lugar%3F",
    );
    expect(linkFor(wa, 0, { ...ctx, whatsapp: "" })).toBeNull();
    for (const bad of [
      "http://a.com",
      "javascript:alert(1)",
      "data:text/html,x",
      "https://u:p@a.com",
      "a.com",
    ])
      expect(isSafeUrl(bad), bad).toBe(false);
    expect(
      Blocks.safeParse([
        { type: "button", label: "x", url: "javascript:alert(1)" },
      ]).success,
    ).toBe(false);
  });

  it("marca de qué campaña y envío vino, salvo en WhatsApp", () => {
    const u = new URL(
      withUtm("https://app.test/r/cabanas?lang=es", "camp", "envio"),
    );
    expect(Object.fromEntries(u.searchParams)).toEqual({
      lang: "es",
      utm_source: "email",
      utm_medium: "email",
      utm_campaign: "camp",
      utm_content: "envio",
    });
    expect(withUtm("https://wa.me/549?text=a", "c", "e")).toBe(
      "https://wa.me/549?text=a",
    );
  });

  it("frena descuentos y vocabulario prohibido", () => {
    for (const t of [
      "20% off",
      "un descuento para vos",
      "precio especial",
      "llevate 3x2",
      "noche gratis",
      "10 % menos",
    ])
      expect(wordingProblems([t]), t).toHaveLength(1);
    for (const t of [
      "optimizar tu viaje",
      "potenciar",
      "No es una cabaña, es un refugio",
      "sierras — arroyo",
      "una experiencia única",
    ])
      expect(wordingProblems([t]), t).toHaveLength(1);
    expect(
      wordingProblems([
        "Salida tardía hasta las 14, sin cargo. El 100% de las cabañas tiene parrilla.",
      ]),
    ).toEqual([]);
  });

  it("dice qué falta antes de mandar", () => {
    expect(
      contentProblems({ subject: "Marzo en las sierras", blocks: good }, ctx),
    ).toEqual([]);
    const all = contentProblems(
      { subject: "", blocks: [{ type: "image", path: "", alt: "" }] },
      ctx,
    );
    expect(all.join(" ")).toMatch(/asunto.*texto.*foto.*botón/i);
    expect(
      contentProblems(
        { subject: "a", blocks: good },
        { ...ctx, bookingUrl: null },
      )[0],
    ).toContain("publicá la web");
    for (const t of BASE_TEMPLATES)
      expect(Blocks.safeParse(t.blocks).success, t.key).toBe(true);
  });

  it("descarta bloques que no entiende", () => {
    expect(
      blocksFrom({
        blocks: [{ type: "hero" }, { type: "text", text: "hola" }],
      }),
    ).toEqual([{ type: "text", text: "hola" }]);
    expect(blocksFrom(null)).toEqual([]);
  });
});

describe("email armado", () => {
  const brand = emailBrand({
    name: "Cabañas <Sur>",
    slug: "cabanas",
    city: "Villa General Belgrano",
    province: "Córdoba",
    settings: {
      booking_engine: {
        enabled: true,
        color: "#1f4d3a",
        whatsapp: "+5493515550000",
      },
      fiscal: { razon_social: "Sierras SRL", cuit: "30-00000000-0" },
    },
  });
  it("lleva siempre quién manda y cómo darse de baja, y escapa lo que carga el hotel", async () => {
    const m = await renderCampaign({
      brand,
      subject: "{{nombre}}, marzo",
      previewText: "Sierras",
      blocks: [
        ...good,
        {
          type: "offer",
          title: "<b>Paquete</b>",
          text: "",
          includes: ["Leña"],
        },
      ],
      firstName: "Ana",
      links: {
        button: (i) => `https://app.test/clic/${i}`,
        image: (p) => p,
        unsubscribe: "https://app.test/e/1",
        preferences: "https://app.test/e/1#p",
        view: "https://app.test/ver/1",
      },
    });
    expect(m.subject).toBe("Ana, marzo");
    expect(m.html).toContain('href="https://app.test/clic/1"');
    expect(m.html).toContain('href="https://app.test/e/1"');
    expect(m.html).toContain("Sierras SRL, CUIT 30-00000000-0");
    expect(m.html).toContain("&lt;b&gt;Paquete");
    expect(m.html).not.toContain("<Sur>");
    expect(m.text).toContain("https://app.test/e/1");
    expect(m.text).toContain("Hola Ana");
  });
  it("usa la dirección cargada y arranca con confirmación de altas", () => {
    expect(brand.legal[1]).toBe("Villa General Belgrano, Córdoba");
    expect(emailSettings({}).double_opt_in).toBe(true);
    expect(
      emailSettings({ email: { address: "Calle 1", double_opt_in: false } }),
    ).toEqual({ address: "Calle 1", double_opt_in: false });
  });
});

describe("ritmo y salud", () => {
  it("arranca con 50, duplica por día de envío y respeta el tope de la cuenta", () => {
    const u = { sentToday: 0, sendDays: 0, accountToday: 0 };
    expect(remainingToday(u, 1000)).toBe(50);
    expect(remainingToday({ ...u, sentToday: 50 }, 1000)).toBe(0);
    expect(remainingToday({ ...u, sendDays: 2, sentToday: 20 }, 1000)).toBe(
      180,
    );
    expect(remainingToday({ ...u, sendDays: 5, accountToday: 90 }, 100)).toBe(
      10,
    );
    expect(remainingToday({ ...u, sendDays: 900 }, 100)).toBe(100);
  });
  it("pausa por rebotes o quejas, no por un caso suelto", () => {
    expect(healthProblem({ sent: 0, bounced: 0, complained: 0 })).toBeNull();
    expect(healthProblem({ sent: 10, bounced: 2, complained: 1 })).toBeNull();
    expect(healthProblem({ sent: 100, bounced: 4, complained: 0 })).toBeNull();
    expect(healthProblem({ sent: 100, bounced: 5, complained: 0 })).toContain(
      "5 de 100",
    );
    expect(healthProblem({ sent: 1000, bounced: 0, complained: 2 })).toContain(
      "spam",
    );
  });
});

describe("segmentos", () => {
  it("una regla que no se entiende invalida todo el segmento", () => {
    expect(
      rulesFrom({
        reglas: [
          { campo: "party", valor: "couple" },
          { campo: "season", valor: "summer" },
        ],
      }),
    ).toHaveLength(2);
    expect(rulesFrom({ reglas: [] })).toEqual([]);
    for (const r of [
      { campo: "nada", valor: "1" },
      { campo: "party", valor: "x" },
      { campo: "stays_count", valor: "1; drop" },
      { campo: "city", valor: 3 },
    ])
      expect(rulesFrom({ reglas: [r] }), JSON.stringify(r)).toBeNull();
    expect(rulesFrom({})).toBeNull();
  });
  it("se lee en criollo", () => {
    expect(
      describeRules([
        { campo: "party", valor: "couple" },
        { campo: "season", valor: "summer" },
      ]),
    ).toBe("Parejas; vinieron en verano.");
    expect(describeRules([])).toContain("Todos");
    expect(describeRules(null)).toContain("no entiende");
  });
});

describe("preferencias en el motor de contacto", () => {
  const TZ = "America/Argentina/Buenos_Aires";
  const now = localToUtc("2026-12-16", "15:00", TZ);
  const decide = (over: object, topic = "offers") =>
    decideContact({
      purpose: "marketing",
      topic,
      allowedChannels: ["email"],
      window: {
        notBefore: now,
        notAfter: new Date(now.getTime() + 86_400_000),
      },
      now,
      policy: DEFAULT_POLICY,
      guest: {
        timezone: TZ,
        hasEmail: true,
        suppressed: new Set(),
        consents: { marketingEmail: true, marketingWhatsapp: false },
        whatsappReplied: false,
        serviceWindowExpiresAt: null,
        staying: false,
        recent: {
          marketingLast7d: 0,
          marketingLast30d: 0,
          whatsappMarketingLast30d: 0,
        },
        ...over,
      },
    });
  it("respeta los temas que no quiere y el máximo de uno por mes", () => {
    expect(decide({})).toMatchObject({
      decision: "scheduled",
      channel: "email",
    });
    expect(decide({ mutedTopics: new Set(["offers"]) })).toEqual({
      decision: "rejected",
      reason: "topic_muted",
    });
    expect(decide({ mutedTopics: new Set(["events"]) })).toMatchObject({
      decision: "scheduled",
    });
    const recent = {
      marketingLast7d: 0,
      marketingLast30d: 1,
      whatsappMarketingLast30d: 0,
    };
    expect(decide({ recent })).toMatchObject({ decision: "scheduled" });
    expect(decide({ recent, emailMonthly: true })).toEqual({
      decision: "rejected",
      reason: "chosen_frequency",
    });
  });
});

describe("Resend", () => {
  const secret = `whsec_${Buffer.from("clave de prueba").toString("base64")}`;
  const headers = (sig: string, ts = "1000") =>
    new Headers({
      "svix-id": "msg_1",
      "svix-timestamp": ts,
      "svix-signature": sig,
    });
  it("acepta solo avisos firmados y recientes", () => {
    const sig = `v1,${signResend(secret, "msg_1", "1000", "{}")}`;
    const check = (h: Headers, rawBody = "{}", now = 1000, s = secret) =>
      verifyResend({ secret: s, rawBody, headers: h, nowSeconds: now });
    expect(check(headers(sig))).toBe(true);
    expect(check(headers(`v1,otra ${sig}`))).toBe(true);
    expect(check(headers(sig), '{"a":1}')).toBe(false);
    expect(check(headers(sig), "{}", 2000)).toBe(false);
    expect(check(headers(sig), "{}", 1000, "")).toBe(false);
    expect(check(headers(sig.replace("v1", "v2")))).toBe(false);
    expect(check(new Headers())).toBe(false);
  });

  it("manda con la dirección del hotel, los encabezados de baja y la clave para no repetir", async () => {
    vi.stubEnv("RESEND_MODE", "live");
    vi.stubEnv("RESEND_API_KEY", "re_prueba");
    const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ id: "em_1" }),
    );
    vi.stubGlobal("fetch", fetch);
    const mail = {
      from: '"Hotel" <hola@mail.hotel.test>',
      to: ["ana@example.com"],
      subject: "Hola",
      html: "<p>",
      idempotencyKey: "send:1",
      headers: { "List-Unsubscribe": "<https://x>" },
    };
    expect(await sendEmail(mail)).toEqual({ status: "sent", id: "em_1" });
    const init = fetch.mock.calls[0]![1];
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe(
      "send:1",
    );
    expect(JSON.parse(init.body as string)).toMatchObject({
      from: mail.from,
      headers: mail.headers,
    });
    fetch.mockResolvedValueOnce(
      Response.json({ message: "lento" }, { status: 429 }),
    );
    expect(await sendEmail(mail)).toMatchObject({
      status: "failed",
      retry: true,
    });
    fetch.mockResolvedValueOnce(
      Response.json({ message: "mal" }, { status: 422 }),
    );
    expect(await sendEmail(mail)).toMatchObject({
      status: "failed",
      retry: false,
    });
    vi.stubEnv("RESEND_MODE", "mock");
    expect(await sendEmail(mail)).toEqual({ status: "simulated" });
  });

  it("sin envío real, el dominio trae registros de ejemplo y nunca queda verificado", async () => {
    vi.stubEnv("RESEND_MODE", "mock");
    const d = await createDomain("mail.hotel.com");
    expect(d).toMatchObject({ status: "pending", simulated: true });
    expect(d.records.map((r) => r.record)).toEqual([
      "DKIM",
      "SPF",
      "SPF",
      "DMARC",
    ]);
    expect((await checkDomain("mail.hotel.com", d.resendId)).status).toBe(
      "pending",
    );
  });

  it("busca DMARC en el subdominio y después en el dominio principal", async () => {
    const asked: string[] = [];
    const lookup = async (name: string) => {
      asked.push(name);
      if (name === "_dmarc.hotel.com") return [["v=DMARC1; ", "p=none"]];
      throw new Error("ENOTFOUND");
    };
    expect(await hasDmarc("mail.hotel.com", lookup)).toBe(true);
    expect(asked).toEqual(["_dmarc.mail.hotel.com", "_dmarc.hotel.com"]);
    expect(await hasDmarc("otro.com", lookup)).toBe(false);
  });
});

describe("borrador con Claude", () => {
  const facts: DraftFacts = {
    hotel: "Cabañas",
    place: "Villa General Belgrano",
    tagline: "",
    benefit: "salida tardía",
    units: [],
    extras: [],
    levers: [],
    housePhrases: [],
    photo: { path: "a/b.webp", alt: "Cabaña" },
    hasWhatsapp: true,
    hasBookingPage: true,
  };
  const answer = (body: string) => ({
    subject: "Marzo en las sierras",
    preview_text: "Dos noches junto al arroyo",
    heading: "Marzo, sin apuro",
    body,
    offer: {
      title: "Escapada de marzo",
      text: "Dos noches",
      includes: ["Salida tardía"],
    },
    button_label: "Ver fechas",
    whatsapp_message: "Hola, quería consultar por la escapada",
    to_confirm: [],
  });
  // La base solo se usa para anotar el gasto: alcanza con una que no guarda nada.
  const db = new Proxy(
    {},
    {
      get: () => () => {
        const chain: unknown = new Proxy(() => {}, {
          get: (_t, k) =>
            k === "then"
              ? (ok: (v: unknown) => void) =>
                  ok({ data: null, error: null, count: 0 })
              : () => chain,
        });
        return chain;
      },
    },
  ) as never;
  const run = async (bodies: string[]) => {
    const prompts: string[] = [];
    const transport = (async (req: { messages: unknown }) => {
      prompts.push(JSON.stringify(req.messages));
      return {
        id: "m",
        type: "message",
        role: "assistant",
        model: "claude-sonnet-5-5",
        stop_reason: "end_turn",
        content: [
          {
            type: "text",
            text: JSON.stringify(answer(bodies[prompts.length - 1] ?? "")),
          },
        ],
        usage: { input_tokens: 10, output_tokens: 10 },
      };
    }) as unknown as Transport;
    const draft = await draftEmail(db, {
      orgId: "00000000-0000-0000-0000-000000000001",
      propertyId: "00000000-0000-0000-0000-000000000002",
      goal: "llenar marzo",
      audience: "Parejas",
      facts,
      transport,
    });
    return { draft, prompts };
  };

  it("arma los bloques con foto, propuesta y los dos botones", async () => {
    const { draft, prompts } = await run([
      "Hola {{nombre}},\n\nEn marzo el arroyo está ideal.",
    ]);
    expect(prompts).toHaveLength(1);
    expect(draft.blocks.map((b) => b.type)).toEqual([
      "image",
      "heading",
      "text",
      "offer",
      "button",
      "whatsapp",
    ]);
    expect(draft.problems).toEqual([]);
    expect(
      contentProblems({ subject: draft.subject, blocks: draft.blocks }, ctx),
    ).toEqual([]);
  });
  it("si baja precios lo manda a corregir una sola vez, y si insiste avisa", async () => {
    const ok = await run([
      "Hola, 20% off en marzo para vos y tu pareja.",
      "Hola {{nombre}},\n\nEn marzo el arroyo está ideal.",
    ]);
    expect(ok.prompts[1]).toContain("El precio no se toca");
    expect(ok.draft.problems).toEqual([]);
    const bad = await run([
      "Hola, 20% off en marzo para todos.",
      "Hola, un descuento en marzo para todos.",
    ]);
    expect(bad.prompts).toHaveLength(2);
    expect(bad.draft.problems).toHaveLength(1);
  });
});
