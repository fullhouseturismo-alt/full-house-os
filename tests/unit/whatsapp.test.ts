// Ventanas y precios de WhatsApp, firma y lectura del webhook, estados que no retroceden.
import { describe, expect, it } from "vitest";
import { pricingFor, windowState } from "@/domain/messaging/window";
import { nextStatus } from "@/domain/messaging/status";
import { renderTemplate } from "@/domain/messaging/outbound";
import { costMicros } from "@/integrations/whatsapp/pricing";
import {
  parseWebhook,
  signBody,
  verifySignature,
  webhookEventId,
} from "@/integrations/whatsapp/webhook";
import {
  textPayload,
  audioPayload,
  statusPayload,
} from "../helpers/whatsapp-payloads";

const now = new Date("2026-12-12T15:00:00Z");
const hoursAgo = (h: number) =>
  new Date(now.getTime() - h * 3_600_000).toISOString();

describe("ventanas", () => {
  it("la ventana de servicio dura 24 h desde el último mensaje del huésped", () => {
    expect(
      windowState(
        {
          lastInboundAt: hoursAgo(23),
          createdAt: hoursAgo(30),
          freeEntryExpiresAt: null,
        },
        now,
      ).serviceOpen,
    ).toBe(true);
    expect(
      windowState(
        {
          lastInboundAt: hoursAgo(25),
          createdAt: hoursAgo(30),
          freeEntryExpiresAt: null,
        },
        now,
      ).serviceOpen,
    ).toBe(false);
    expect(
      windowState(
        {
          lastInboundAt: null,
          createdAt: hoursAgo(1),
          freeEntryExpiresAt: null,
        },
        now,
      ).serviceOpen,
    ).toBe(false);
  });

  it("la entrada gratuita del anuncio vale si el hotel respondió dentro de las 24 h", () => {
    const base = {
      lastInboundAt: hoursAgo(50),
      createdAt: hoursAgo(72),
      freeEntryExpiresAt: hoursAgo(-24 * 4),
    };
    expect(
      windowState({ ...base, firstOutboundAt: hoursAgo(71) }, now)
        .freeEntryOpen,
    ).toBe(true);
    expect(
      windowState({ ...base, firstOutboundAt: hoursAgo(40) }, now)
        .freeEntryOpen,
    ).toBe(false);
    expect(
      windowState(
        {
          ...base,
          freeEntryExpiresAt: hoursAgo(1),
          firstOutboundAt: hoursAgo(71),
        },
        now,
      ).freeEntryOpen,
    ).toBe(false);
  });
});

describe("categoría y costo", () => {
  const open = {
    serviceOpen: true,
    serviceExpiresAt: null,
    freeEntryOpen: false,
  };
  const closed = { ...open, serviceOpen: false };

  it("texto libre fuera de la ventana no se puede mandar", () => {
    expect(pricingFor({ type: "text" }, closed, 0, "AR", now)).toEqual({
      ok: false,
      reason: "window_closed",
    });
  });

  it("los primeros 1.000 mensajes de servicio del mes son gratis", () => {
    expect(pricingFor({ type: "text" }, open, 999, "AR", now)).toEqual({
      ok: true,
      category: "free_tier",
    });
    expect(pricingFor({ type: "text" }, open, 1000, "AR", now)).toEqual({
      ok: true,
      category: "service",
    });
  });

  it("las plantillas pagan su categoría aun dentro de la ventana, salvo entrada gratuita", () => {
    expect(
      pricingFor({ type: "template", category: "utility" }, open, 0, "AR", now),
    ).toEqual({ ok: true, category: "utility" });
    expect(
      pricingFor(
        { type: "template", category: "marketing" },
        closed,
        0,
        "AR",
        now,
      ),
    ).toEqual({ ok: true, category: "marketing" });
    expect(
      pricingFor(
        { type: "template", category: "marketing" },
        { ...closed, freeEntryOpen: true },
        0,
        "AR",
        now,
      ),
    ).toEqual({
      ok: true,
      category: "free_entry",
    });
  });

  it("costos en micro dólares", () => {
    expect(costMicros("service", "AR", now)).toBe(26_000);
    expect(costMicros("utility", "AR", now)).toBe(29_900);
    expect(costMicros("marketing", "AR", now)).toBe(71_070);
    expect(costMicros("free_tier", "AR", now)).toBe(0);
  });

  it("arma el texto de la plantilla", () => {
    expect(
      renderTemplate("Hola {{1}}, te esperamos el {{2}}.", ["Ana", "20/12"]),
    ).toBe("Hola Ana, te esperamos el 20/12.");
  });
});

describe("webhook", () => {
  it("la firma se calcula sobre el cuerpo crudo con el app secret", () => {
    const raw = JSON.stringify(
      textPayload({
        pid: "1",
        wamid: "wamid.A",
        from: "5493511234567",
        text: "hola",
      }),
    );
    const sig = signBody(raw, "secreto");
    expect(verifySignature(raw, sig, "secreto")).toBe(true);
    expect(verifySignature(raw, sig, "otro")).toBe(false);
    expect(verifySignature(`${raw} `, sig, "secreto")).toBe(false);
    expect(verifySignature(raw, null, "secreto")).toBe(false);
    expect(verifySignature(raw, sig, "")).toBe(false);
  });

  it("lee texto con anuncio, audio y estados", () => {
    const t = parseWebhook(
      textPayload({
        pid: "1",
        wamid: "wamid.A",
        from: "5493511234567",
        text: "hola",
        name: "Ana Pérez",
        referral: { source_id: "AD1", ctwa_clid: "C1" },
      }),
    );
    expect(t.messages[0]).toMatchObject({
      phoneNumberId: "1",
      waId: "5493511234567",
      profileName: "Ana Pérez",
      text: "hola",
    });
    expect(t.messages[0]!.referral).toMatchObject({
      source_id: "AD1",
      ctwa_clid: "C1",
    });

    const a = parseWebhook(
      audioPayload({
        pid: "1",
        wamid: "wamid.B",
        from: "5493511234567",
        mediaId: "M1",
      }),
    );
    expect(a.messages[0]!.media).toEqual({
      id: "M1",
      mime: "audio/ogg; codecs=opus",
      kind: "audio",
    });

    const s = parseWebhook(
      statusPayload({ pid: "1", wamid: "wamid.C", status: "read" }),
    );
    expect(s.statuses[0]).toMatchObject({ wamid: "wamid.C", status: "read" });
  });

  it("ignora lo que no es de WhatsApp y tipos que no conoce", () => {
    expect(parseWebhook({ object: "page", entry: [] }).messages).toHaveLength(
      0,
    );
    const odd = textPayload({
      pid: "1",
      wamid: "wamid.D",
      from: "549",
      text: "x",
    });
    (
      odd.entry[0]!.changes[0]!.value.messages![0] as Record<string, unknown>
    ).type = "reaction";
    expect(parseWebhook(odd).messages[0]!.type).toBe("reaction");
  });

  it("el id del evento es estable para un reenvío", () => {
    const body = textPayload({
      pid: "1",
      wamid: "wamid.E",
      from: "549",
      text: "x",
    });
    expect(webhookEventId(body, JSON.stringify(body))).toBe(
      webhookEventId(structuredClone(body), "otro texto"),
    );
  });
});

describe("estados", () => {
  it("avanzan y nunca retroceden", () => {
    expect(nextStatus("sent", "delivered")).toBe("delivered");
    expect(nextStatus("read", "delivered")).toBeNull();
    expect(nextStatus("delivered", "failed")).toBe("failed");
    expect(nextStatus("read", "failed")).toBeNull();
    expect(nextStatus("failed", "read")).toBeNull();
    expect(nextStatus("sent", "deleted")).toBeNull();
  });
});
