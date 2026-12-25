// Piezas del vendedor que no necesitan base ni Claude: calendario, nombres, combinación de
// unidades, filtro del link y del largo, mensajes de pausa, formulario de Asistente y el aviso
// "Ya te confirmo" cuando una herramienta tarda. Los códigos V-XX son de
// docs/VENDEDOR-FALLAS-Y-ESTILO.md.
import { afterEach, describe, expect, it, vi } from "vitest";
import { calendarText, freeRuns } from "@/ai/seller/calendar";
import { localDate, localNow } from "@/ai/seller/compose";
import {
  boldTotal,
  countWords,
  filterReply,
  withQuoteNote,
} from "@/ai/seller/filter";
import { usableFirstName } from "@/ai/seller/names";
import { distribute } from "@/domain/booking/combine";
import type { UnitTypeInfo } from "@/domain/booking/stay";
import {
  BotSettingsSchema,
  botSettingsFrom,
  DEFAULT_GUIDELINES,
  FOLLOWUP_TIERS,
  pauseMessage,
} from "@/domain/sales/bot-settings";
import { settingsFromForm } from "@/domain/sales/bot-settings-form";
import { sellerStaticPrompt, type PropertyFacts } from "@/ai/prompts/seller";
import { depositConfirmedText } from "@/domain/pms/deposit-message";

const FACTS: PropertyFacts = {
  name: "Hotel",
  city: "Córdoba",
  timezone: "America/Argentina/Buenos_Aires",
  currency: "ARS",
  channelLabel: "WhatsApp",
  knowledge: [],
  policies: [],
  unitTypes: [],
  ratePlans: [],
  rateSummary: "",
  paymentMethods: "",
  extras: [],
  web: null,
  reviewsUrl: null,
};

describe("fechas (V-10, V-12, V-14, V-63)", () => {
  it("el calendario dice hoy, este finde y los feriados con su día", () => {
    const t = calendarText("2026-12-24");
    expect(t).toContain("Hoy: jue 24/12/2026");
    expect(t).toContain("vie 01/01");
    expect(t).toMatch(/Carnaval[^;]*06\/02\/2027 al mar 09\/02\/2027/);
  });
  it("preguntado un domingo, el finde que viene es el siguiente", () => {
    expect(calendarText("2027-02-28")).toMatch(
      /El finde que viene: viernes 05\/03 a domingo 07\/03/,
    );
  });
  it("un feriado suelto en la semana no es finde largo", () => {
    const names = freeRuns("2027-01-01", 365).flatMap((r) => r.names);
    expect(names).toContain("Semana Santa");
    expect(names).not.toContain("Día de la Memoria");
  });
  it("la fecha es la del hotel, no la del servidor", () => {
    const now = new Date("2027-03-01T02:50:00Z");
    const tz = "America/Argentina/Buenos_Aires";
    expect(localDate(now, tz)).toBe("2027-02-28");
    expect(localNow(now, tz)).toMatch(/domingo.*23:50/);
  });
});

describe("nombre del huésped (V-03)", () => {
  it.each([
    ["Lucía Gómez", "Lucía"],
    ["JUAN", "Juan"],
    ["Lu 💕", null],
    ["Ventas Juan", null],
    ["Cabañas del Sol", null],
    ["+54 351", null],
    ["", null],
    [null, null],
  ])("%s", (raw, out) => expect(usableFirstName(raw)).toBe(out));
});

describe("grupos grandes (V-18)", () => {
  const unit = (id: string, a: number, c: number, max: number) =>
    ({
      id,
      name: id,
      maxAdults: a,
      maxChildren: c,
      maxOccupancy: max,
    }) as UnitTypeInfo;
  it("reparte sin pasarse y con un adulto en cada unidad", () => {
    const r = distribute(
      [unit("grande", 6, 2, 7), unit("familiar", 4, 2, 5)],
      8,
      [4, 9],
    )!;
    expect(r.reduce((s, u) => s + u.adults, 0)).toBe(8);
    expect(r.flatMap((u) => u.childrenAges)).toHaveLength(2);
    expect(r.every((u) => u.adults >= 1)).toBe(true);
  });
  it("si no entran, no hay combinación", () => {
    expect(
      distribute([unit("a", 2, 1, 3), unit("b", 2, 1, 3)], 6, []),
    ).toBeNull();
    expect(
      distribute([unit("a", 2, 1, 3), unit("b", 2, 1, 3)], 1, [5, 6]),
    ).toBeNull();
  });
});

describe("filtro del turno", () => {
  const pay = "https://x.test/r/pago/1";
  it("V-01 y V-02: sin link pedido en el turno, no pasa ninguno de pago", () => {
    expect(filterReply(`Listo: ${pay}`, { requiredLinks: [] }).ok).toBe(false);
    expect(filterReply(`Listo: ${pay}`, { requiredLinks: [pay] }).ok).toBe(
      true,
    );
    expect(
      filterReply("Mirá https://x.test/fotos", { requiredLinks: [] }).ok,
    ).toBe(true);
  });
  it("cuenta palabras sin el link y avisa si lo único malo es el largo", () => {
    expect(countWords(`Dos palabras ${pay}`)).toBe(2);
    expect(filterReply("uno dos tres cuatro", { maxWords: 3 })).toMatchObject({
      ok: false,
      onlyLength: true,
    });
  });
  it("respuesta reducida: un solo mensaje", () => {
    expect(filterReply("Uno.\n\nDos.", { maxMessages: 1 }).messages).toEqual([
      "Uno.\nDos.",
    ]);
  });
  it("negrita solo en el total y una vez", () => {
    expect(boldTotal(["Son $ 90.000, sí, $ 90.000"], ["$ 90.000"])).toEqual([
      "Son *$ 90.000*, sí, $ 90.000",
    ]);
    expect(boldTotal(["El total es $90.000."], ["$ 90.000"])).toEqual([
      "El total es *$ 90.000*.",
    ]);
    expect(boldTotal(["Es $90.0001"], ["$ 90.000"])).toEqual(["Es $90.0001"]);
    expect(filterReply("Es **hermosa** y sale **$ 90.000**").messages).toEqual([
      "Es hermosa y sale *$ 90.000*",
    ]);
  });
  it("el mensaje fijo va antes de la pregunta de cierre", () => {
    expect(
      withQuoteNote(["Son $ 9. ¿Te la reservo?"], "Saldo al llegar."),
    ).toEqual(["Son $ 9.\nSaldo al llegar.\n¿Te la reservo?"]);
    expect(withQuoteNote(["Son $ 9.", "¿Va?"], "Nota.")).toEqual([
      "Son $ 9.\nNota.",
      "¿Va?",
    ]);
  });
});

describe("siempre de vos", () => {
  it.each([
    "¿Le sirve del 9 al 12?",
    "Quedamos a su disposición.",
    "Estimada Carla, tengo lugar.",
    "Usted puede entrar a las 14.",
    "Le comento que tengo lugar.",
    "Bienvenido, ¿para qué fechas?",
    "¿Tienes fechas?",
    "Dale, genio, te la reservo.",
    "Che, tengo lugar.",
    "Hola/bienvenido/a",
    "POR FAVOR CONFIRMAME LA RECEPCIÓN DE ESTE MENSAJE",
    "Son [total]. ¿Te la reservo?",
    "3 noches, TOTAL. ¿Te la reservo?",
    "En Booking debe tener una promo.",
    // Vistas en la corrida del 25/12/2026.
    "Para los dos le recomiendo la Cabaña Arroyo.",
    "Quedándose una noche más son 4 noches.",
    "Pasar el día no lo tengo cargado.",
    "Te entiendo, pero la seña es del 30%.",
  ])("no pasa: %s", (t) => expect(filterReply(t).ok).toBe(false));
  it.each([
    "Ya le aviso a la persona del complejo para que te escriba.",
    "¿Le pasás este número a tu mamá?",
    "Los chicos son bienvenidos. ¿Qué edades tienen?",
    "¿Venís con amigos? Contame y lo vemos.",
    "Te la guardo: https://x.test/r/pago/a1b2",
    "Le paso tu consulta al equipo y te escriben.",
    "Tenemos WIFI, TV y DVD.",
  ])("pasa: %s", (t) => expect(filterReply(t)).toMatchObject({ ok: true }));
  it("las instrucciones piden vos aunque escriban de usted, y una config vieja no rompe nada", () => {
    const s = botSettingsFrom({
      bot: { mode: "copilot", tone: { formal: true } },
    });
    expect(s.mode).toBe("copilot");
    expect(s.tone).not.toHaveProperty("formal");
    const p = sellerStaticPrompt(FACTS, s);
    expect(p).toContain("Siempre de vos");
    expect(p).not.toMatch(/tratá de usted/i);
  });
});

describe("datos del hotel en las instrucciones", () => {
  it("lo vacío no aparece y lo cargado sí", () => {
    expect(sellerStaticPrompt(FACTS, botSettingsFrom(null))).not.toContain(
      "Datos del hotel y la zona",
    );
    const p = sellerStaticPrompt(
      { ...FACTS, reviewsUrl: "https://g.page/x" },
      botSettingsFrom({ bot: { hotel: { zone_road: "todo asfalto" } } }),
    );
    expect(p).toContain("- Camino hasta el alojamiento: todo asfalto");
    expect(p).toContain("- Reseñas en Google: https://g.page/x");
    expect(p).not.toContain("Supermercado:");
  });
  it("V-79: frente a Booking pide una captura, y con la opción de derivar pasa a una persona", () => {
    const line = (bot: object) =>
      sellerStaticPrompt(FACTS, botSettingsFrom({ bot }))
        .split("\n")
        .find(
          (l) =>
            l.includes("En Booking u otro portal") ||
            l.includes("en Booking u otro portal"),
        )!;
    const fees = { booking_commission_pct: 17.5, mp_fee_pct: 6.5 };
    expect(line({})).toContain("captura donde se vean");
    expect(line({})).toContain("match_booking_price");
    expect(line({ quoting: { direct_benefit: "salida tardía" } })).toContain(
      "salida tardía",
    );
    const derive = line({ hotel: { booking_rule: "derive" } });
    expect(derive).toContain("lo consultás con el equipo");
    expect(derive).not.toContain("¿Me mandás una captura");
    // Las comisiones no llegan nunca a las instrucciones.
    expect(
      sellerStaticPrompt(FACTS, botSettingsFrom({ bot: { hotel: fees } })),
    ).toBe(sellerStaticPrompt(FACTS, botSettingsFrom({ bot: {} })));
  });

  it("Frente a Booking: de fábrica iguala, lo guardado antes también, y las comisiones aceptan coma", () => {
    const hotel = (h: object) => botSettingsFrom({ bot: { hotel: h } }).hotel;
    expect(hotel({}).booking_rule).toBe("match");
    expect(hotel({ booking_rule: "benefit", contact: "Marta" })).toMatchObject({
      booking_rule: "match",
      contact: "Marta",
      booking_commission_pct: null,
      mp_fee_pct: null,
    });
    expect(hotel({ booking_rule: "derive" }).booking_rule).toBe("derive");
  });
});

describe("edad mínima en las instrucciones", () => {
  it("con edad mínima cargada avisa que manda sobre la política de chicos", () => {
    const p = (hotel: object) =>
      sellerStaticPrompt(FACTS, botSettingsFrom({ bot: { hotel } }));
    expect(p({ min_guest_age: 15 })).toContain(
      "desde los 15 años, y eso manda",
    );
    expect(p({})).not.toContain("manda sobre la política de Chicos");
  });
});

describe("confirmación de la seña (R-12)", () => {
  const base = {
    guestName: "Carla",
    hotel: "Complejo Prueba",
    unitType: "Cabaña Arroyo",
    checkIn: "2027-03-09",
    checkOut: "2027-03-12",
    paid: "$ 60.000",
    balance: "$ 140.000",
    guestLink: "https://x.test/g/1",
  };
  it("lleva fechas con día, horarios, saldo, contacto, ubicación y factura", () => {
    const t = depositConfirmedText({
      ...base,
      settings: {
        reception: { check_in_time: "15:00", check_out_time: "11:00" },
        bot: {
          hotel: {
            balance: "efectivo o tarjeta al llegar",
            contact: "Marta, 351 555 1234",
            location: "Ruta 5 km 80",
            ask_invoice: true,
          },
        },
      },
    });
    for (const x of [
      "quedó confirmada",
      "3 noches: entrás el martes 09/03/2027 desde las 15:00 y salís el viernes 12/03/2027 hasta las 11:00",
      "Saldo: $ 140.000 (efectivo o tarjeta al llegar)",
      "Te recibe: Marta",
      "Ruta 5 km 80",
      "¿Necesitás factura A o B?",
      base.guestLink,
    ])
      expect(t).toContain(x);
    expect(filterReply(t).ok).toBe(true);
  });
  it("lo que no está cargado no aparece", () => {
    const t = depositConfirmedText({ ...base, balance: null, settings: null });
    expect(t).not.toMatch(/Te recibe|Cómo llegar|factura|undefined|null/);
    expect(t).toContain("desde las 14:00");
  });
});

describe("mensaje de pausa", () => {
  const p = botSettingsFrom({
    bot: { pause: { message: "A", alt_message: "B" } },
  }).pause;
  it("fuera de horario va el alternativo", () => {
    expect(pauseMessage(p, { hour: 10, monthDay: "01-10" })).toBe("A");
    expect(pauseMessage(p, { hour: 22, monthDay: "01-10" })).toBe("B");
  });
  it("temporada baja que cruza el año", () => {
    const low = {
      ...p,
      alt_when: "low_season" as const,
      season_from: "11-01",
      season_to: "02-28",
    };
    expect(pauseMessage(low, { hour: 22, monthDay: "01-10" })).toBe("B");
    expect(pauseMessage(low, { hour: 22, monthDay: "06-10" })).toBe("A");
  });
});

describe("opciones de Asistente", () => {
  const d = BotSettingsSchema.parse({});
  const form = (over: Record<string, string> = {}) => {
    const f = new FormData();
    const base: Record<string, string> = {
      mode: "copilot",
      assistant_name: "Sol",
      manager_name: "Marta",
      max_group: "10",
      reply_delay_min: "4",
      reply_delay_max: "20",
      guidelines: DEFAULT_GUIDELINES.replace(/\n/g, "\r\n"),
      max_words: "60",
      max_options: "1",
      quote_order: "best_fit",
      quote_detail: "short",
      price_format: "total",
      taxes: "unset",
      photos: "on_request",
      offer_nearest: "on",
      booking_rule: "match",
      pause_alt_when: "off_hours",
      office_from: "9",
      office_to: "21",
      season_from: "1/5",
      season_to: "30/06",
      followups_enabled: "on",
      followups_from: "9",
      followups_to: "21",
      human_pause_hours: "12",
    };
    for (const t of FOLLOWUP_TIERS) {
      base[`followup_${t}_first`] = String(d.followups[t].first);
      base[`followup_${t}_second`] = String(d.followups[t].second);
    }
    for (const [k, v] of Object.entries({ ...base, ...over })) f.set(k, v);
    return f;
  };
  it("sin tocar nada queda todo de fábrica", () => {
    const r = settingsFromForm(form());
    expect(r).toEqual({
      ok: true,
      settings: {
        ...d,
        mode: "copilot",
        assistant_name: "Sol",
        manager_name: "Marta",
        manager_phone: null,
        bank_transfer: null,
      },
    });
  });
  it("comisiones: aceptan coma y signo, y vacías quedan sin cargar", () => {
    const r = settingsFromForm(
      form({ booking_commission_pct: "17,5", mp_fee_pct: "6.55 %" }),
    );
    expect(r.ok && r.settings.hotel).toMatchObject({
      booking_commission_pct: 17.5,
      mp_fee_pct: 6.55,
    });
  });
  it.each([
    [{ booking_commission_pct: "175" }, "La comisión de Booking va de 0 a 40"],
    [{ mp_fee_pct: "seis" }, "Lo que cobra Mercado Pago va de 0 a 20"],
    [{ max_words: "10" }, "de 25 a 150"],
    [{ season_from: "31/02" }, "día y mes"],
    [{ followup_today_first: "6", followup_today_second: "6" }, "Para hoy"],
    [
      { followups_from: "20", followups_to: "15" },
      "horario de los seguimientos",
    ],
    [{ pause_max_nights: "0" }, "tope de noches"],
    [{ min_guest_age: "40" }, "edad mínima"],
    [{ zone_rivers: "a".repeat(201) }, "Ríos y balnearios"],
    [{ office_from: "" }, "empieza a atender"],
  ] as [Record<string, string>, string][])(
    "%o explica qué está mal",
    (over, msg) => {
      const r = settingsFromForm(form(over));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toContain(msg);
    },
  );
  it("un grupo mal guardado vuelve al de fábrica sin perder el resto", () => {
    const s = botSettingsFrom({
      bot: { mode: "copilot", max_words: 9999, quoting: { max_options: 8 } },
    });
    expect(s).toMatchObject({
      mode: "copilot",
      max_words: 60,
      quoting: { max_options: 1 },
    });
  });
  it("V-23: sin beneficio propio usa el de la web de reservas", () => {
    expect(
      botSettingsFrom({ booking_engine: { benefit: "desayuno" } }).quoting
        .direct_benefit,
    ).toBe("desayuno");
  });
});

describe("V-62: una herramienta que tarda", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("@/ai/seller/tools");
    vi.doUnmock("@/ai/client");
    vi.resetModules();
  });
  it("avisa una sola vez y después contesta", async () => {
    vi.resetModules();
    const replies = ["tool_use", "tool_use", "end_turn"];
    vi.doMock("@/ai/client", () => ({
      modelFor: () => "prueba",
      callClaude: async () => {
        const stop = replies.shift()!;
        return {
          runId: "r",
          costMicros: 1,
          message: {
            stop_reason: stop,
            content:
              stop === "tool_use"
                ? [
                    {
                      type: "tool_use",
                      id: "t",
                      name: "check_availability",
                      input: {},
                    },
                  ]
                : [{ type: "text", text: "Tengo lugar. ¿Te la reservo?" }],
          },
        };
      },
    }));
    vi.doMock("@/ai/seller/tools", async (original) => ({
      ...(await original<typeof import("@/ai/seller/tools")>()),
      runSellerTool: () =>
        new Promise((ok) =>
          setTimeout(() => ok({ result: {}, isError: false }), 9000),
        ),
    }));
    const { composeReply } = await import("@/ai/seller/compose");
    const { emptyEffects } = await import("@/ai/seller/tools");
    vi.useFakeTimers();
    const onSlow = vi.fn(async () => undefined);
    const facts = {
      name: "Hotel",
      city: "Córdoba",
      currency: "ARS",
      channelLabel: "WhatsApp",
      unitTypes: [],
      ratePlans: [],
      timezone: "America/Argentina/Buenos_Aires",
      extras: [],
      knowledge: [],
      policies: [],
      rateSummary: "",
      paymentMethods: "",
    };
    const run = composeReply({
      ctx: {
        settings: botSettingsFrom(null),
        effects: emptyEffects(),
        now: new Date(),
        timezone: "America/Argentina/Buenos_Aires",
        today: "2026-12-24",
        channel: "whatsapp",
        currency: "ARS",
        known: [],
      } as never,
      facts: facts as never,
      messages: [{ role: "user", content: "hola" }],
      state: {
        now: "",
        timezone: "",
        calendar: "",
        guest: "",
        opportunity: "",
        quotes: [],
        reservation: null,
        referralHeadline: null,
      },
      guestText: "hola",
      lastText: "hola",
      purpose: "p",
      conversationId: null,
      onSlow,
    });
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await run).replies).toEqual(["Tengo lugar. ¿Te la reservo?"]);
    expect(onSlow).toHaveBeenCalledTimes(1);
  });
});
