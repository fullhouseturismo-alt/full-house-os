// Motor de contacto: los tests obligatorios de docs/MOTOR-CONTACTO.md (topes, consentimiento,
// canal más barato, horario, alojado, baja) y los del día 14 (silencios, valor esperado, presión,
// competencia del mismo día, invitación a escribir, retargeting y servicio).
import { describe, expect, it } from "vitest";
import {
  countRecent,
  decideContact,
  DEFAULT_POLICY,
  nextAllowedTime,
  type DecisionInput,
  type GuestFacts,
  type ValueInput,
} from "@/domain/contact/decide";
import { contactPressure } from "@/domain/contact/pressure";
import { probabilityFor } from "@/domain/contact/value";
import { localToUtc } from "@/lib/dates";

const TZ = "America/Argentina/Buenos_Aires";
// Miércoles 16/12/2026 15:00 en Argentina.
const NOW = localToUtc("2026-12-16", "15:00", TZ);
const H = 3_600_000;
// Reserva de ARS 300.000, dólar a 1.450, 8% de chance: valor esperado alto.
const VALUE_HIGH: ValueInput = {
  marginCents: 30_000_000,
  centsPerUsd: 145_000,
  probability: () => 0.08,
};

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
    const d = decideContact(
      input(guest({ hasEmail: false }), { value: VALUE_HIGH }),
    );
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

describe("motor de contacto: día 14", () => {
  const ALL: DecisionInput["allowedChannels"] = [
    "whatsapp_session",
    "email",
    "whatsapp_invite",
    "retargeting",
    "whatsapp_template_marketing",
  ];
  const slot = (
    id: string,
    hoursFromNow: number,
    ev: number,
    pending = true,
  ) => ({
    id,
    sendAt: new Date(NOW.getTime() + hoursFromNow * H),
    expectedValueCents: ev,
    pending,
  });

  it("tres campañas el mismo día: gana la de más valor y reemplaza a la programada", () => {
    // La primera (valor bajo) quedó programada para más tarde: la segunda, más valiosa, la reemplaza.
    const g = guest({
      recent: {
        marketingLast7d: 1,
        marketingLast30d: 1,
        whatsappMarketingLast30d: 0,
      },
      marketingSlots: [slot("baja", 3, 100)],
    });
    const fuerte = decideContact(
      input(g, { value: { ...VALUE_HIGH, probability: () => 0.05 } }),
    );
    expect(fuerte).toMatchObject({
      decision: "scheduled",
      channel: "email",
      replaces: "baja",
    });
    // La tercera, con menos valor que la que quedó, no entra.
    const g2 = guest({
      recent: {
        marketingLast7d: 1,
        marketingLast30d: 1,
        whatsappMarketingLast30d: 0,
      },
      marketingSlots: [slot("fuerte", 3, 1_500_000)],
    });
    const debil = decideContact(
      input(g2, { value: { ...VALUE_HIGH, probability: () => 0.001 } }),
    );
    expect(debil).toEqual({ decision: "rejected", reason: "weekly_cap" });
  });

  it("uno ya enviado no se reemplaza aunque el nuevo valga más", () => {
    const g = guest({
      recent: {
        marketingLast7d: 1,
        marketingLast30d: 1,
        whatsappMarketingLast30d: 0,
      },
      marketingSlots: [slot("enviado", -2, 1, false)],
    });
    expect(decideContact(input(g, { value: VALUE_HIGH }))).toEqual({
      decision: "rejected",
      reason: "weekly_cap",
    });
  });

  it("si solo choca el día (tope semanal más alto), se corre al día siguiente dentro de la ventana", () => {
    const g = guest({
      recent: {
        marketingLast7d: 1,
        marketingLast30d: 1,
        whatsappMarketingLast30d: 0,
      },
      marketingSlots: [slot("otro", 1, 9_999_999, false)],
    });
    const d = decideContact(
      input(g, {
        policy: { ...DEFAULT_POLICY, weeklyCap: 3 },
        value: VALUE_HIGH,
      }),
    );
    expect(d.decision).toBe("scheduled");
    if (d.decision === "scheduled")
      expect(d.sendAt.toISOString()).toBe(
        localToUtc("2026-12-17", "10:00", TZ).toISOString(),
      );
  });

  it("plantilla paga solo si el valor esperado supera 20 veces su costo", () => {
    const g = guest({ hasEmail: false });
    // 0,1% de ARS 300.000 = ARS 300, menos que 20 × USD 0,071 (≈ ARS 2.059): no se paga.
    const bajo = decideContact(
      input(g, { value: { ...VALUE_HIGH, probability: () => 0.001 } }),
    );
    expect(bajo).toEqual({ decision: "rejected", reason: "low_value" });
    // Sin valor calculado, nunca se paga.
    expect(decideContact(input(g))).toEqual({
      decision: "rejected",
      reason: "low_value",
    });
    const alto = decideContact(input(g, { value: VALUE_HIGH }));
    expect(alto).toMatchObject({
      decision: "scheduled",
      channel: "whatsapp_template_marketing",
    });
  });

  it("con reserva por delante: nada de venta salvo una oferta antes de llegar", () => {
    const g = guest({ upcomingStay: { preArrivalOffers: 0 } });
    expect(decideContact(input(g))).toEqual({
      decision: "rejected",
      reason: "future_stay",
    });
    expect(decideContact(input(g, { topic: "pre_arrival" }))).toMatchObject({
      decision: "scheduled",
    });
    const yaTuvo = guest({ upcomingStay: { preArrivalOffers: 1 } });
    expect(decideContact(input(yaTuvo, { topic: "pre_arrival" }))).toEqual({
      decision: "rejected",
      reason: "future_stay",
    });
    expect(
      decideContact(
        input(g, { purpose: "service", allowedChannels: ["email"] }),
      ),
    ).toMatchObject({ decision: "scheduled", channel: "email" });
    // Lo que la persona misma empezó (otra reserva a medias, una cotización) sí se sigue.
    expect(
      decideContact(
        input(g, { purpose: "relationship", source: "abandoned_booking" }),
      ),
    ).toMatchObject({ decision: "scheduled" });
    expect(decideContact(input(g, { source: "quote_followup" }))).toMatchObject(
      {
        decision: "scheduled",
      },
    );
    expect(decideContact(input(g, { source: "campaign" }))).toEqual({
      decision: "rejected",
      reason: "future_stay",
    });
  });

  it("queja o pulso bajo: solo recuperación", () => {
    const g = guest({ recentComplaint: true });
    expect(decideContact(input(g))).toEqual({
      decision: "rejected",
      reason: "recovery_only",
    });
    expect(decideContact(input(g, { purpose: "relationship" }))).toEqual({
      decision: "rejected",
      reason: "recovery_only",
    });
    expect(decideContact(input(g, { purpose: "recovery" }))).toMatchObject({
      decision: "scheduled",
    });
  });

  it("ignoró dos WhatsApp seguidos: WhatsApp en pausa, sigue el email", () => {
    const paused = new Date(NOW.getTime() + 60 * 24 * H);
    const sinEmail = guest({ hasEmail: false, whatsappPausedUntil: paused });
    expect(decideContact(input(sinEmail, { value: VALUE_HIGH }))).toEqual({
      decision: "rejected",
      reason: "whatsapp_paused",
    });
    const conEmail = guest({ whatsappPausedUntil: paused });
    expect(decideContact(input(conEmail, { value: VALUE_HIGH }))).toMatchObject(
      {
        decision: "scheduled",
        channel: "email",
      },
    );
  });

  it("emails sin abrir: a los 6 pasa a uno por mes y a los 12 deja de enviar", () => {
    const seis = guest({
      unopenedEmailsInARow: 6,
      recent: {
        marketingLast7d: 0,
        marketingLast30d: 1,
        whatsappMarketingLast30d: 0,
      },
    });
    expect(decideContact(input(seis, { allowedChannels: ["email"] }))).toEqual({
      decision: "rejected",
      reason: "chosen_frequency",
    });
    const doce = guest({ unopenedEmailsInARow: 12 });
    expect(decideContact(input(doce, { allowedChannels: ["email"] }))).toEqual({
      decision: "rejected",
      reason: "emails_unopened",
    });
  });

  it("presión por encima del umbral: el motor espera aunque los topes lo permitan", () => {
    expect(decideContact(input(guest({ pressure: 6 })))).toEqual({
      decision: "rejected",
      reason: "pressure",
    });
    expect(decideContact(input(guest({ pressure: 5.9 })))).toMatchObject({
      decision: "scheduled",
    });
  });

  it("sin email de marketing pero con permiso de anuncios: retargeting antes que la plantilla paga", () => {
    const g = guest({
      consents: {
        marketingEmail: false,
        marketingWhatsapp: true,
        retargeting: true,
      },
    });
    const d = decideContact(
      input(g, { allowedChannels: ALL, value: VALUE_HIGH }),
    );
    expect(d).toMatchObject({
      decision: "scheduled",
      channel: "retargeting",
      countsAsMarketing: false,
    });
  });

  it("sin permiso de anuncios nunca entra en retargeting", () => {
    const g = guest({
      hasEmail: false,
      consents: {
        marketingEmail: false,
        marketingWhatsapp: false,
        retargeting: false,
      },
    });
    expect(
      decideContact(input(g, { allowedChannels: ["retargeting"] })),
    ).toEqual({
      decision: "rejected",
      reason: "no_consent",
    });
  });

  it("invitación a escribir: email con botón de WhatsApp, solo si el hotel tiene número", () => {
    const sinNumero = decideContact(
      input(guest(), { allowedChannels: ["whatsapp_invite"] }),
    );
    expect(sinNumero).toEqual({ decision: "rejected", reason: "no_channel" });
    const conNumero = decideContact(
      input(guest({ hotelWhatsapp: true }), {
        allowedChannels: ["whatsapp_invite"],
      }),
    );
    expect(conNumero).toMatchObject({
      decision: "scheduled",
      channel: "whatsapp_invite",
      costMicros: 0,
    });
  });

  it("servicio: conversación, email y la plantilla utility solo cuando no hay otra", () => {
    const service = (g: GuestFacts) =>
      decideContact(
        input(g, {
          purpose: "service",
          allowedChannels: [
            "whatsapp_session",
            "email",
            "whatsapp_template_utility",
          ],
        }),
      );
    expect(service(guest())).toMatchObject({ channel: "email", costMicros: 0 });
    const soloTelefono = service(guest({ hasEmail: false, hasPhone: true }));
    expect(soloTelefono).toMatchObject({
      channel: "whatsapp_template_utility",
    });
    if (soloTelefono.decision === "scheduled")
      expect(soloTelefono.costMicros).toBe(29_900);
    // Servicio no pasa por topes ni silencios de venta.
    expect(
      service(
        guest({
          staying: true,
          pressure: 99,
          recent: {
            marketingLast7d: 9,
            marketingLast30d: 9,
            whatsappMarketingLast30d: 9,
          },
        }),
      ),
    ).toMatchObject({ decision: "scheduled", countsAsMarketing: false });
  });

  it("la presión pesa más el WhatsApp que el email y resta respuestas", () => {
    const iso = (h: number) => new Date(NOW.getTime() - h * H).toISOString();
    const row = (
      channel: "email" | "whatsapp_template_marketing",
      h: number,
      outcome: string | null = null,
    ) => ({
      channel,
      purpose: "marketing",
      decision: "sent",
      send_at: iso(h),
      created_at: iso(h),
      outcome,
    });
    expect(contactPressure([row("email", 24)], NOW)).toBe(2);
    expect(contactPressure([row("email", 20 * 24)], NOW)).toBe(1);
    expect(contactPressure([row("whatsapp_template_marketing", 24)], NOW)).toBe(
      6,
    );
    expect(
      contactPressure([row("whatsapp_template_marketing", 24, "replied")], NOW),
    ).toBe(4);
  });

  it("la probabilidad arranca en la regla y se corre con lo aprendido", () => {
    expect(probabilityFor("quote_followup", "email")).toBeCloseTo(0.08);
    expect(probabilityFor("campaign", "whatsapp_session")).toBeCloseTo(0.02);
    // 20 contactos sin reserva: baja a la mitad.
    expect(
      probabilityFor("quote_followup", "email", {}, { alpha: 1, beta: 21 }),
    ).toBeCloseTo(0.04);
    // Regla del hotel por encima de la del código.
    expect(
      probabilityFor("campaign", "email", { base: { campaign: 0.05 } }),
    ).toBeCloseTo(0.05);
  });
});
