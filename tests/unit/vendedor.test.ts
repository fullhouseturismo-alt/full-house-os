// Piezas puras del vendedor IA: filtro de salida, configuración por alojamiento, modos y costo.
import { describe, expect, it } from "vitest";
import { cleanText, filterReply, MAX_CHARS } from "@/ai/seller/filter";
import { costMicros } from "@/ai/pricing";
import {
  botSettingsFrom,
  effectiveMode,
  replyDelaySeconds,
  ReplyDelaySchema,
} from "@/domain/sales/bot-settings";

describe("filtro de salida", () => {
  it("si hubo link de pago en el turno, la respuesta lo tiene que traer", () => {
    const link = "https://x.test/r/pago/1";
    expect(
      filterReply("En un rato te escribe alguien.", { requiredLinks: [link] })
        .ok,
    ).toBe(false);
    expect(
      filterReply(`Sale $100.000. Seña: ${link}`, { requiredLinks: [link] }).ok,
    ).toBe(true);
  });

  it("no deja pasar escasez inventada", () => {
    expect(filterReply("La única opción con lugar es la Grande.").ok).toBe(
      false,
    );
  });

  it("saca markdown, viñetas y guiones largos", () => {
    expect(cleanText("**Total:** $100 — seña 30%\n- desayuno\n# Hola")).toBe(
      "Total: $100, seña 30%\ndesayuno\nHola",
    );
  });

  it("frena frases prohibidas", () => {
    const r = filterReply("¡Excelente pregunta! Te cuento.");
    expect(r.ok).toBe(false);
  });

  it("frena 'no es X sino Y'", () => {
    expect(filterReply("No es un hotel, sino una experiencia.").ok).toBe(false);
  });

  it("deja como mucho dos mensajes", () => {
    const r = filterReply("Uno.\n\nDos.\n\nTres.");
    expect(r.ok).toBe(true);
    expect(r.messages).toEqual(["Uno.", "Dos.\nTres."]);
  });

  it("frena mensajes demasiado largos", () => {
    expect(filterReply("a".repeat(MAX_CHARS + 1)).ok).toBe(false);
  });

  it("deja pasar una respuesta normal", () => {
    expect(
      filterReply("Hola Lucía! Del 8 al 12 tengo lugar. ¿Te paso el precio?"),
    ).toEqual({
      ok: true,
      messages: ["Hola Lucía! Del 8 al 12 tengo lugar. ¿Te paso el precio?"],
    });
  });
});

describe("configuración del vendedor", () => {
  it("sin nada cargado arranca en modo sombra", () => {
    expect(botSettingsFrom({ fiscal: {} }).mode).toBe("shadow");
    expect(botSettingsFrom(null).assistant_name).toBe("Sofía");
  });

  it("lo mal escrito vuelve a los valores por defecto", () => {
    expect(botSettingsFrom({ bot: { mode: "turbo" } }).mode).toBe("shadow");
  });

  it("lee lo cargado", () => {
    const s = botSettingsFrom({
      bot: { mode: "autopilot", manager_phone: "+5493515551234" },
    });
    expect(s.mode).toBe("autopilot");
    expect(s.manager_phone).toBe("+5493515551234");
  });
});

describe("modo efectivo", () => {
  const now = new Date("2026-12-15T15:00:00Z");
  const conv = {
    bot_mode_override: null,
    bot_state: "active",
    last_human_at: null,
  };

  it("la conversación manda sobre el alojamiento", () => {
    expect(
      effectiveMode("shadow", { ...conv, bot_mode_override: "autopilot" }, now)
        .mode,
    ).toBe("autopilot");
  });

  it("si pidió una persona, el bot no responde", () => {
    expect(
      effectiveMode(
        "autopilot",
        { ...conv, bot_state: "handoff_requested" },
        now,
      ).mode,
    ).toBe("off");
  });

  it("si atiende una persona, el bot espera 12 horas", () => {
    const paused = {
      ...conv,
      bot_state: "paused_by_human",
      last_human_at: "2026-12-15T10:00:00Z",
    };
    expect(effectiveMode("autopilot", paused, now)).toEqual({
      mode: "off",
      resumeBot: false,
    });
    const old = { ...paused, last_human_at: "2026-12-14T23:00:00Z" };
    expect(effectiveMode("autopilot", old, now)).toEqual({
      mode: "autopilot",
      resumeBot: true,
    });
  });

  it("la demora crece con el largo del mensaje", () => {
    expect(replyDelaySeconds("hola", { min: 4, max: 20 })).toBe(4);
    expect(replyDelaySeconds("a".repeat(600), { min: 4, max: 20 })).toBe(20);
  });

  it("la demora va de 2 a 30 segundos y de fábrica es de 4 a 20", () => {
    const read = (reply_delay?: unknown) =>
      botSettingsFrom({ bot: { mode: "copilot", reply_delay } });
    expect(read().reply_delay).toEqual({ min: 4, max: 20 });
    expect(read({ min: 2, max: 30 }).reply_delay).toEqual({ min: 2, max: 30 });
    for (const bad of [
      { min: 1, max: 20 },
      { min: 4, max: 31 },
      { min: 20, max: 4 },
      { min: 2.5, max: 10 },
    ]) {
      expect(ReplyDelaySchema.safeParse(bad).success).toBe(false);
      // Un dato mal guardado no arrastra el resto: el modo queda como estaba.
      expect(read(bad)).toMatchObject({
        mode: "copilot",
        reply_delay: { min: 4, max: 20 },
      });
    }
  });
});

describe("costo de Claude", () => {
  it("Sonnet 5.5 con caché", () => {
    // 1000 de entrada a $2, 10.000 leídos de caché a $0,10, 500 de salida a $10 (por millón).
    expect(
      costMicros("claude-sonnet-5-5", {
        input_tokens: 1000,
        output_tokens: 500,
        cache_read_input_tokens: 10_000,
        cache_creation_input_tokens: 0,
      }),
    ).toBe(2000 + 1000 + 5000);
  });
});

describe("ajustes del día 6", () => {
  it("el día de la semana sale del calendario", async () => {
    const { dayLabel } = await import("@/ai/seller/tools");
    expect(dayLabel("2027-02-21")).toBe("domingo 21/02/2027");
    expect(dayLabel("2026-12-12")).toBe("sábado 12/12/2026");
  });

  it("frena fórmulas de atención al cliente", () => {
    expect(
      filterReply("Quedo a tu disposición para lo que necesites.").ok,
    ).toBe(false);
    expect(filterReply("Entiendo que el precio es alto.").ok).toBe(false);
    expect(filterReply("Te entiendo, pasa seguido.").ok).toBe(false);
    expect(filterReply("No se entiende que la cabaña es para 4.").ok).toBe(
      true,
    );
  });
});
