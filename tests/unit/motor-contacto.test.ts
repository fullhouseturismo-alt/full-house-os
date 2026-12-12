// Motor de contacto provisorio: los tests obligatorios de docs/MOTOR-CONTACTO.md que aplican a
// esta versión (topes, consentimiento, canal más barato, horario, alojado, baja).
import { describe, expect, it } from "vitest";
import {
  countRecent,
  decideContact,
  DEFAULT_POLICY,
  nextAllowedTime,
  type DecisionInput,
  type GuestFacts,
} from "@/domain/contact/decide";
import { localToUtc } from "@/lib/dates";

const TZ = "America/Argentina/Buenos_Aires";
// Miércoles 16/12/2026 15:00 en Argentina.
const NOW = localToUtc("2026-12-16", "15:00", TZ);
const H = 3_600_000;

function guest(over: Partial<GuestFacts> = {}): GuestFacts {
  return {
    timezone: TZ,
    hasEmail: true,
    suppressed: new Set(),
    consents: { marketingEmail: true, marketingWhatsapp: true },
    whatsappReplied: true,
    serviceWindowExpiresAt: null,
    staying: false,
    recent: {
      marketingLast7d: 0,
      marketingLast30d: 0,
      whatsappMarketingLast30d: 0,
    },
    ...over,
  };
}

function input(
  g: GuestFacts,
  over: Partial<DecisionInput> = {},
): DecisionInput {
  return {
    purpose: "marketing",
    allowedChannels: [
      "whatsapp_session",
      "email",
      "whatsapp_template_marketing",
    ],
    window: { notBefore: NOW, notAfter: new Date(NOW.getTime() + 48 * H) },
    now: NOW,
    policy: DEFAULT_POLICY,
    guest: g,
    ...over,
  };
}

describe("motor de contacto: decisiones", () => {
  it("con la ventana de 24 h abierta responde en la conversación, sin costo y sin sumar a los topes", () => {
    const d = decideContact(
      input(guest({ serviceWindowExpiresAt: new Date(NOW.getTime() + 3 * H) })),
    );
    expect(d).toMatchObject({
      decision: "scheduled",
      channel: "whatsapp_session",
      costMicros: 0,
      countsAsMarketing: false,
    });
  });

  it("con email válido y sin presión: nunca plantilla paga para el mismo propósito", () => {
    const d = decideContact(input(guest()));
    expect(d).toMatchObject({
      decision: "scheduled",
      channel: "email",
      costMicros: 0,
    });
  });

  it("sin consentimiento de WhatsApp: nunca plantilla de marketing", () => {
    const d = decideContact(
      input(
        guest({
          hasEmail: false,
          consents: { marketingEmail: false, marketingWhatsapp: false },
        }),
      ),
    );
    expect(d).toEqual({ decision: "rejected", reason: "no_consent" });
  });

  it("sin email ni ventana, con consentimiento de WhatsApp: plantilla de marketing con su costo", () => {
    const d = decideContact(input(guest({ hasEmail: false })));
    expect(d).toMatchObject({
      decision: "scheduled",
      channel: "whatsapp_template_marketing",
    });
    if (d.decision === "scheduled") expect(d.costMicros).toBeGreaterThan(0);
  });

  it("sin consentimiento de email no usa el email", () => {
    const d = decideContact(
      input(
        guest({
          consents: { marketingEmail: false, marketingWhatsapp: false },
        }),
      ),
    );
    expect(d).toEqual({ decision: "rejected", reason: "no_consent" });
  });

  it("baja: ningún envío posterior por ese canal", () => {
    const sinWhatsapp = guest({
      hasEmail: false,
      suppressed: new Set(["whatsapp"]),
      serviceWindowExpiresAt: new Date(NOW.getTime() + 3 * H),
    });
    expect(decideContact(input(sinWhatsapp))).toEqual({
      decision: "rejected",
      reason: "suppressed",
    });
    // Con baja de email y la ventana abierta, el email no se usa pero la conversación sí.
    const sinEmail = guest({
      suppressed: new Set(["email"]),
      consents: { marketingEmail: true, marketingWhatsapp: false },
    });
    expect(decideContact(input(sinEmail))).toEqual({
      decision: "rejected",
      reason: "suppressed",
    });
  });

  it("tres campañas el mismo día al mismo huésped: sale una", () => {
    let recent = {
      marketingLast7d: 0,
      marketingLast30d: 0,
      whatsappMarketingLast30d: 0,
    };
    const results = [1, 2, 3].map(() => {
      const d = decideContact(input(guest({ recent })));
      if (d.decision === "scheduled" && d.countsAsMarketing)
        recent = {
          ...recent,
          marketingLast7d: recent.marketingLast7d + 1,
          marketingLast30d: recent.marketingLast30d + 1,
        };
      return d.decision;
    });
    expect(results).toEqual(["scheduled", "rejected", "rejected"]);
  });

  it("tope mensual: 3 en el mes frena aunque la semana esté libre", () => {
    const d = decideContact(
      input(
        guest({
          recent: {
            marketingLast7d: 0,
            marketingLast30d: 3,
            whatsappMarketingLast30d: 0,
          },
        }),
      ),
    );
    expect(d).toEqual({ decision: "rejected", reason: "monthly_cap" });
  });

  it("WhatsApp de marketing: máximo 1 por mes", () => {
    const d = decideContact(
      input(
        guest({
          hasEmail: false,
          recent: {
            marketingLast7d: 0,
            marketingLast30d: 1,
            whatsappMarketingLast30d: 1,
          },
        }),
      ),
    );
    expect(d).toEqual({ decision: "rejected", reason: "whatsapp_monthly_cap" });
  });

  it("fuera de horario: se reprograma, no se manda", () => {
    const late = localToUtc("2026-12-16", "22:10", TZ);
    const d = decideContact(
      input(guest(), {
        now: late,
        window: {
          notBefore: late,
          notAfter: new Date(late.getTime() + 48 * H),
        },
      }),
    );
    expect(d.decision).toBe("scheduled");
    if (d.decision === "scheduled")
      expect(d.sendAt.toISOString()).toBe(
        localToUtc("2026-12-17", "10:00", TZ).toISOString(),
      );
  });

  it("fuera de horario y sin lugar en la ventana pedida: se rechaza", () => {
    const late = localToUtc("2026-12-16", "22:10", TZ);
    const d = decideContact(
      input(guest(), {
        now: late,
        window: { notBefore: late, notAfter: new Date(late.getTime() + H) },
      }),
    );
    expect(d).toEqual({ decision: "rejected", reason: "outside_window" });
  });

  it("si la reprogramación cae después del cierre de la ventana de 24 h, ya no usa la conversación", () => {
    const late = localToUtc("2026-12-16", "22:10", TZ);
    const d = decideContact(
      input(
        guest({ serviceWindowExpiresAt: new Date(late.getTime() + 2 * H) }),
        {
          now: late,
          window: {
            notBefore: late,
            notAfter: new Date(late.getTime() + 48 * H),
          },
        },
      ),
    );
    expect(d).toMatchObject({ decision: "scheduled", channel: "email" });
  });

  it("huésped alojado: ninguna venta", () => {
    expect(decideContact(input(guest({ staying: true })))).toEqual({
      decision: "rejected",
      reason: "guest_staying",
    });
  });
});

describe("motor de contacto: horario y conteo", () => {
  it("antes de las 10 espera a las 10; domingo espera a las 11", () => {
    expect(
      nextAllowedTime(localToUtc("2026-12-16", "08:30", TZ), TZ).toISOString(),
    ).toBe(localToUtc("2026-12-16", "10:00", TZ).toISOString());
    // 20/12/2026 es domingo.
    expect(
      nextAllowedTime(localToUtc("2026-12-20", "10:15", TZ), TZ).toISOString(),
    ).toBe(localToUtc("2026-12-20", "11:00", TZ).toISOString());
    // Sábado 22:00 pasa al domingo a las 11.
    expect(
      nextAllowedTime(localToUtc("2026-12-19", "22:00", TZ), TZ).toISOString(),
    ).toBe(localToUtc("2026-12-20", "11:00", TZ).toISOString());
    const inside = localToUtc("2026-12-16", "20:30", TZ);
    expect(nextAllowedTime(inside, TZ)).toEqual(inside);
  });

  it("cuenta solo marketing enviado o programado fuera de la conversación abierta", () => {
    const iso = (h: number) => new Date(NOW.getTime() - h * H).toISOString();
    const r = countRecent(
      [
        {
          channel: "email",
          purpose: "marketing",
          decision: "sent",
          send_at: iso(24),
          created_at: iso(24),
        },
        {
          channel: "whatsapp_template_marketing",
          purpose: "marketing",
          decision: "scheduled",
          send_at: iso(10 * 24),
          created_at: iso(10 * 24),
        },
        {
          channel: "whatsapp_session",
          purpose: "marketing",
          decision: "sent",
          send_at: iso(2),
          created_at: iso(2),
        },
        {
          channel: "email",
          purpose: "marketing",
          decision: "rejected",
          send_at: null,
          created_at: iso(2),
        },
        {
          channel: "email",
          purpose: "service",
          decision: "sent",
          send_at: iso(2),
          created_at: iso(2),
        },
        {
          channel: "email",
          purpose: "marketing",
          decision: "sent",
          send_at: iso(40 * 24),
          created_at: iso(40 * 24),
        },
      ],
      NOW,
    );
    expect(r).toEqual({
      marketingLast7d: 1,
      marketingLast30d: 2,
      whatsappMarketingLast30d: 1,
    });
  });
});
