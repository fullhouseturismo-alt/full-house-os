// Números del negocio contra la base, con cuentas hechas a mano: mes cerrado, neto por canal, comisión de
// contrato, equilibrio, caja, sugerencias de tarifa y quién los puede ver. El copiloto, con el mismo rol
// de solo lectura que usa la app, no ve otro hotel ni puede escribir.
import type Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generatePersonas } from "@/ai/personas/generate";
import { askCopilot, runCopilotSql } from "@/ai/copilot/ask";
import { VIEW_NAMES } from "@/ai/copilot/views";
import type { ClaudeRequest, Transport } from "@/ai/client";
import { loadAlerts } from "@/domain/alerts/load";
import { addDays, nightsBetween } from "@/domain/booking/stay";
import {
  kpisOf,
  monthOf,
  OutlookData,
  PanelData,
  shiftMonth,
} from "@/domain/revenue/panel";
import {
  decideSuggestion,
  refreshSuggestions,
} from "@/domain/revenue/suggestions";
import { generateWeeklyReport } from "@/integrations/weekly-report";
import {
  adminClient,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from "../helpers/supabase";
import {
  createWebHotel,
  deleteWebHotel,
  NIGHT_CENTS,
  type WebHotel,
} from "../helpers/web-hotel";

const db = adminClient();
const P = (pesos: number) => pesos * 100;
let h: WebHotel;
let other: WebHotel;
let unitId: string;
let month: ReturnType<typeof monthOf>;
let days: number;
const users: Record<string, TestUser> = {};

async function reservation(o: {
  from: string;
  nights: number;
  room: number;
  extras?: number;
  channel: "direct_whatsapp" | "booking";
  children?: number;
  status: "checked_out" | "confirmed" | "cancelled";
  paid?: { amount: number; fee: number };
}) {
  const base = { org_id: h.orgId, property_id: h.propertyId };
  const { data: g } = await db
    .from("guests")
    .insert({
      org_id: h.orgId,
      first_name: "Ana",
      last_name: "Prueba",
      display_name: "Ana Prueba",
      phone_e164: null,
      is_demo: true,
    })
    .select("id")
    .single()
    .throwOnError();
  const { data: r } = await db
    .from("reservations")
    .insert({
      ...base,
      guest_id: g.id,
      unit_type_id: h.typeId,
      check_in: o.from,
      check_out: addDays(o.from, o.nights),
      adults: 2,
      children: o.children ?? 0,
      status: o.status,
      channel: o.channel,
      ota_commission_pct: o.channel === "booking" ? 15 : 0,
      room_revenue_cents: P(o.room),
      extras_revenue_cents: P(o.extras ?? 0),
      total_cents: P(o.room + (o.extras ?? 0)),
      paid_cents: P(o.paid?.amount ?? 0),
      currency: "ARS",
      is_demo: true,
    })
    .select("id")
    .single()
    .throwOnError();
  if (o.status !== "cancelled")
    await db
      .from("reservation_units")
      .insert({
        ...base,
        reservation_id: r.id,
        unit_id: unitId,
        stay: `[${o.from},${addDays(o.from, o.nights)})`,
      })
      .throwOnError();
  if (o.paid)
    await db
      .from("payments")
      .insert({
        ...base,
        reservation_id: r.id,
        provider: "transfer",
        amount_cents: P(o.paid.amount),
        fee_cents: P(o.paid.fee),
        status: "approved",
        paid_at: new Date().toISOString(),
      })
      .throwOnError();
}

const panel = async (client = db) =>
  PanelData.parse(
    (
      await client
        .rpc("revenue_panel", {
          p_property_id: h.propertyId,
          p_from: month.from,
          p_to: month.to,
        })
        .throwOnError()
    ).data,
  );
const outlook = async () =>
  OutlookData.parse(
    (
      await db
        .rpc("revenue_outlook", { p_property_id: h.propertyId })
        .throwOnError()
    ).data,
  );

beforeAll(async () => {
  h = await createWebHotel(db);
  other = await createWebHotel(db);
  unitId = (
    await db
      .from("units")
      .select("id")
      .eq("property_id", h.propertyId)
      .single()
      .throwOnError()
  ).data.id;
  month = monthOf(shiftMonth(h.today.slice(0, 7), -1), h.today);
  days = nightsBetween(month.from, month.to) + 1;
  // Mes cerrado: 4 noches por WhatsApp (440.000 con extras, 20.000 de costo de cobro) y 5 por Booking.
  await reservation({
    from: `${month.key}-05`,
    nights: 4,
    room: 400_000,
    extras: 40_000,
    channel: "direct_whatsapp",
    children: 1,
    status: "checked_out",
    paid: { amount: 440_000, fee: 20_000 },
  });
  await reservation({
    from: `${month.key}-10`,
    nights: 5,
    room: 500_000,
    channel: "booking",
    status: "checked_out",
  });
  // Cancelada: no cuenta en ningún lado.
  await reservation({
    from: `${month.key}-20`,
    nights: 3,
    room: 900_000,
    channel: "direct_whatsapp",
    status: "cancelled",
  });
  // Por venir: 300.000 con 90.000 de seña, dentro de 10 días; y otra dentro de 45.
  await reservation({
    from: h.day(10),
    nights: 2,
    room: 300_000,
    channel: "direct_whatsapp",
    status: "confirmed",
    paid: { amount: 90_000, fee: 0 },
  });
  await reservation({
    from: h.day(45),
    nights: 2,
    room: 200_000,
    channel: "direct_whatsapp",
    status: "confirmed",
  });
  await db
    .from("costs")
    .insert(
      [
        { category: "payroll", name: "Sueldos", amount_cents: P(300_000) },
        { category: "variable", name: "Limpieza", amount_cents: P(90_000) },
      ].map((c) => ({
        ...c,
        org_id: h.orgId,
        property_id: h.propertyId,
        currency: "ARS",
        period_month: month.from,
        recurring: true,
      })),
    )
    .throwOnError();
  for (const [key, hotel, role] of [
    ["owner", h, "owner"],
    ["reception", h, "reception"],
    ["otherOwner", other, "owner"],
  ] as const) {
    users[key] = await createTestUser(db, `revenue-${key}`);
    await db
      .from("memberships")
      .insert({ user_id: users[key].id, org_id: hotel.orgId, role })
      .throwOnError();
  }
}, 120_000);
afterAll(async () => {
  await deleteTestUsers(db, Object.values(users));
  await deleteWebHotel(db, h);
  await deleteWebHotel(db, other);
}, 60_000);

describe("números del mes, contra la cuenta hecha a mano", () => {
  it("sin contrato de Booking, su comisión es una hipótesis", async () => {
    const d = await panel();
    expect(d.channels.find((c) => c.channel === "booking")).toMatchObject({
      commission: P(75_000),
      net: P(425_000),
      confidence: "hypothesis",
    });
  });

  it("ocupación, tarifa, ingresos y neto por canal", async () => {
    await db
      .from("channel_commissions")
      .insert({
        org_id: h.orgId,
        property_id: h.propertyId,
        channel: "booking",
        pct: 18,
      })
      .throwOnError();
    const d = await panel();
    const k = kpisOf(d);
    expect(k.nights).toBe(9);
    expect(k.occupancy).toBeCloseTo(9 / days, 6);
    expect(k.adrCents).toBe(P(100_000));
    expect(k.revparCents).toBe(Math.round(P(900_000) / days));
    expect(k.trevparCents).toBe(Math.round(P(940_000) / days));
    expect(k.revenueCents).toBe(P(940_000));
    expect(
      d.channels.find((c) => c.channel === "direct_whatsapp"),
    ).toMatchObject({
      reservations: 1,
      nights: 4,
      total: P(440_000),
      commission: 0,
      fee: P(20_000),
      net: P(420_000),
      confidence: "verified",
    });
    // 18% de 500.000.
    expect(d.channels.find((c) => c.channel === "booking")).toMatchObject({
      reservations: 1,
      commission: P(90_000),
      net: P(410_000),
      confidence: "verified",
    });
    // 15% de referencia sobre los 440.000 directos.
    expect(k.avoided).toEqual({ value: P(66_000), confidence: "proxy" });
    expect(d.extras).toEqual(
      expect.arrayContaining([
        { segment: "familias", stays: 1, with_extras: 1, cents: P(40_000) },
        { segment: "parejas", stays: 1, with_extras: 0, cents: 0 },
      ]),
    );
  });

  it("equilibrio y margen por noche", async () => {
    const m = (await outlook()).months.find((x) => x.month === month.from)!;
    // (900.000 + 40.000 de extras - 90.000 comisión - 20.000 de cobro - 90.000 variables) / 9 noches.
    expect(m.margin_per_night_cents).toBe(Math.round(P(740_000) / 9));
    // Se redondea a cuatro decimales.
    expect(m.break_even_occupancy).toBeCloseTo(
      300_000 / (740_000 / 9) / days,
      3,
    );
    expect(m.break_even_confidence).toBe("verified");
  });

  it("caja que viene y ritmo", async () => {
    const o = await outlook();
    expect(o.cash).toMatchObject({
      due_30d_cents: P(210_000),
      due_60d_cents: P(410_000),
      due_90d_cents: P(410_000),
      deposits_30d_cents: P(90_000),
    });
    expect(o.pace.reduce((n, x) => n + x.nights, 0)).toBe(4);
  });
});

describe("quién ve los números", () => {
  const TABLES = [
    "costs",
    "channel_commissions",
    "calendar_events",
    "rate_suggestions",
    "reports",
    "alert_states",
  ] as const;

  it("el dueño ve los suyos; recepción y otro hotel, nada", async () => {
    expect(kpisOf(await panel(users.owner!.client)).nights).toBe(9);
    for (const key of ["reception", "otherOwner"]) {
      const c = users[key]!.client;
      for (const r of [
        await c.rpc("revenue_panel", {
          p_property_id: h.propertyId,
          p_from: month.from,
          p_to: month.to,
        }),
        await c.rpc("revenue_outlook", { p_property_id: h.propertyId }),
        await c.rpc("rate_facts", { p_property_id: h.propertyId }),
      ])
        expect(r.error?.code, key).toBe("42501");
    }
  });

  it("cada tabla nueva: aislada por hotel y cerrada para recepción", async () => {
    const base = { org_id: h.orgId, property_id: h.propertyId };
    await db
      .from("calendar_events")
      .insert({
        ...base,
        name: "Fiesta",
        starts_on: h.day(20),
        ends_on: h.day(22),
      })
      .throwOnError();
    await db
      .from("alert_states")
      .insert({ ...base, key: "pulse:low" })
      .throwOnError();
    await db
      .from("reports")
      .insert({
        ...base,
        period_from: "2026-01-05",
        period_to: "2026-01-11",
        facts: {},
        owner_text: {},
        technical_text: {},
      })
      .throwOnError();
    await db
      .from("rate_suggestions")
      .insert({
        ...base,
        unit_type_id: h.typeId,
        date_from: h.day(30),
        date_to: h.day(31),
        pct: 5,
      })
      .throwOnError();
    for (const t of TABLES) {
      const count = async (u: TestUser) =>
        (await u.client.from(t).select("id").eq("property_id", h.propertyId))
          .data?.length ?? 0;
      expect(await count(users.owner!), t).toBeGreaterThan(0);
      expect(await count(users.reception!), t).toBe(0);
      expect(await count(users.otherOwner!), t).toBe(0);
    }
    const cost = {
      ...base,
      category: "fixed",
      name: "Colado",
      amount_cents: 1,
      period_month: month.from,
    };
    for (const key of ["reception", "otherOwner"])
      expect(
        (await users[key]!.client.from("costs").insert(cost)).error?.code,
      ).toBe("42501");
    // Las sugerencias y los informes los escribe el sistema.
    const up = await users
      .owner!.client.from("rate_suggestions")
      .update({ pct: 30 })
      .eq("property_id", h.propertyId)
      .select("id");
    expect(up.data ?? []).toEqual([]);
  });

  it("las preguntas al copiloto las ve solo quien las hizo", async () => {
    const second = await createTestUser(db, "revenue-manager");
    users.manager = second;
    await db
      .from("memberships")
      .insert({ user_id: second.id, org_id: h.orgId, role: "manager" })
      .throwOnError();
    await db
      .from("copilot_questions")
      .insert({
        org_id: h.orgId,
        property_id: h.propertyId,
        user_id: users.owner!.id,
        question: "¿Cuánto?",
        answer: {},
      })
      .throwOnError();
    const seen = async (u: TestUser) =>
      (await u.client.from("copilot_questions").select("id")).data?.length;
    expect(await seen(users.owner!)).toBe(1);
    expect(await seen(second)).toBe(0);
    expect(await seen(users.otherOwner!)).toBe(0);
  });
});

describe("sugerencias de tarifa", () => {
  it("sube solo al aprobar, una vez, y no insiste con lo descartado", async () => {
    // Evento cargado más la mitad vendida: hay una sola unidad, así que se suman dos.
    await db
      .from("units")
      .insert(
        [2, 3, 4, 5].map((n) => ({
          org_id: h.orgId,
          property_id: h.propertyId,
          unit_type_id: h.typeId,
          name: `Arroyo ${n}`,
        })),
      )
      .throwOnError();
    const { data: units } = await db
      .from("units")
      .select("id")
      .eq("property_id", h.propertyId)
      .neq("id", unitId)
      .order("name")
      .limit(3)
      .throwOnError();
    for (const u of units) {
      const { data: r } = await db
        .from("reservations")
        .insert({
          org_id: h.orgId,
          property_id: h.propertyId,
          unit_type_id: h.typeId,
          check_in: h.day(20),
          check_out: h.day(22),
          adults: 2,
          status: "confirmed",
          channel: "direct_web",
          total_cents: P(200_000),
          room_revenue_cents: P(200_000),
          currency: "ARS",
          is_demo: true,
        })
        .select("id")
        .single()
        .throwOnError();
      await db
        .from("reservation_units")
        .insert({
          org_id: h.orgId,
          property_id: h.propertyId,
          reservation_id: r.id,
          unit_id: u.id,
          stay: `[${h.day(20)},${h.day(22)})`,
        })
        .throwOnError();
    }
    await refreshSuggestions(db, h.propertyId);
    const open = async () =>
      (
        await db
          .from("rate_suggestions")
          .select("id, date_from, date_to, pct, reasons")
          .eq("property_id", h.propertyId)
          .eq("status", "proposed")
          .order("date_from")
          .throwOnError()
      ).data;
    const s = (await open()).find((x) => x.date_from === h.day(20))!;
    expect(s).toMatchObject({ date_to: h.day(21), pct: 10 });
    expect(JSON.stringify(s.reasons)).toContain(
      "Fiesta: ya está vendido el 60%",
    );
    const price = async (d: string) =>
      (
        await db
          .from("rates")
          .select("price_cents")
          .eq("unit_type_id", h.typeId)
          .eq("date", d)
          .single()
          .throwOnError()
      ).data.price_cents;
    expect(await price(h.day(20))).toBe(NIGHT_CENTS);
    const decide = (approve: boolean) =>
      decideSuggestion(
        users.owner!.client,
        db,
        {
          id: s.id,
          propertyId: h.propertyId,
          userId: users.owner!.id,
          approve,
        },
        { ariDb: db },
      );
    // Dos clics a la vez: sube una sola vez.
    const both = await Promise.all([decide(true), decide(true)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(await price(h.day(20))).toBe(110_000_00);
    expect(await price(h.day(21))).toBe(110_000_00);
    expect(await price(h.day(19))).toBe(NIGHT_CENTS);
    await refreshSuggestions(db, h.propertyId);
    expect(
      (await open()).some(
        (x) => x.date_from <= h.day(21) && x.date_to >= h.day(20),
      ),
    ).toBe(false);
  });
});

describe("copiloto: solo lee, y solo el hotel elegido", () => {
  it("ve lo suyo y nada del otro", async () => {
    const own = await runCopilotSql(
      db,
      h.propertyId,
      "select sum(reservations) as n from analytics.ask_channels",
    );
    expect(own).toMatchObject({ rows: [{ n: 7 }] });
    // El otro hotel está vacío: cualquier fila con plata o huéspedes sería una fuga.
    for (const view of [...VIEW_NAMES].filter(
      (v) => !["ask_days", "ask_months", "ask_pace", "ask_offers"].includes(v),
    ))
      expect(
        await runCopilotSql(
          db,
          other.propertyId,
          `select count(*) as n from analytics.${view}`,
        ),
        view,
      ).toMatchObject({ rows: [{ n: 0 }] });
    expect(
      await runCopilotSql(
        db,
        other.propertyId,
        "select sum(room_revenue) as n from analytics.ask_days",
      ),
    ).toMatchObject({ rows: [{ n: 0 }] });
  });

  it("la base también corta lo que el filtro dejaría pasar", async () => {
    for (const sql of [
      "select * from public.guests",
      "select * from analytics.v_months",
      "select set_config('app.property_id', 'x', true)",
      "delete from analytics.ask_costs",
      "select 1; select 2",
      "select rolname from pg_roles",
    ])
      expect(
        (
          await db.rpc("copilot_query", {
            p_property_id: h.propertyId,
            p_sql: sql,
          })
        ).error,
        sql,
      ).not.toBeNull();
    const direct = await users.owner!.client.rpc("copilot_query", {
      p_property_id: h.propertyId,
      p_sql: "select 1",
    });
    expect(direct.error).not.toBeNull();
  });

  it("corrige una consulta rechazada y baja la etiqueta a la de sus datos", async () => {
    const calls: ClaudeRequest[] = [];
    const turns = [
      [
        {
          type: "tool_use",
          id: "t1",
          name: "query_analytics",
          input: { sql: "select * from public.reservations" },
        },
      ],
      [
        {
          type: "tool_use",
          id: "t2",
          name: "query_analytics",
          input: {
            sql: "select channel, net, 'hypothesis' as confidence from analytics.ask_channels",
          },
        },
      ],
      [
        {
          type: "text",
          text: JSON.stringify({
            answer: "WhatsApp dejó $ 420.000.",
            period: "el mes pasado",
            confidence: "verified",
            confidence_note: null,
            views: ["ask_channels"],
            chart: null,
            missing: null,
          }),
        },
      ],
    ];
    const transport: Transport = async (req) => {
      calls.push(structuredClone(req));
      return {
        id: "msg",
        type: "message",
        role: "assistant",
        model: req.model,
        content: turns[calls.length - 1],
        stop_reason: calls.length < 3 ? "tool_use" : "end_turn",
        stop_sequence: null,
        usage: {
          input_tokens: 10,
          output_tokens: 10,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
        },
      } as unknown as Anthropic.Beta.BetaMessage;
    };
    const r = await askCopilot(db, {
      orgId: h.orgId,
      propertyId: h.propertyId,
      propertyName: h.name,
      question: "¿Cuánto dejó cada canal?",
      today: h.today,
      transport,
    });
    if (r.status !== "done") throw new Error(JSON.stringify(r));
    expect(r.answer.confidence).toBe("hypothesis");
    expect(r.queries[0]!.error).toBeTruthy();
    expect(JSON.stringify(calls[2]!.messages.at(-1))).toContain(
      "direct_whatsapp",
    );
  });
});

describe("informe, avisos y tipos de huésped", () => {
  const broken: Transport = async () => {
    throw new Error("sin IA");
  };

  it("sin IA sale igual, con la plantilla; uno por semana y se manda una sola vez", async () => {
    const first = await generateWeeklyReport(db, h.propertyId, {
      transport: broken,
    });
    expect(first).toMatchObject({ writtenBy: "template", sent: true });
    const again = await generateWeeklyReport(db, h.propertyId, {
      transport: broken,
    });
    expect(again).toMatchObject({ id: first.id, sent: false });
  });

  it("un número inventado por la IA no llega al informe", async () => {
    const version = {
      title: "Gran semana",
      summary: "Facturaste $ 99.999.999.",
      points: ["Todo bien."],
      todo: [],
    };
    let calls = 0;
    const liar: Transport = async (req) => {
      calls++;
      return {
        id: "m",
        type: "message",
        role: "assistant",
        model: req.model,
        content: [
          {
            type: "text",
            text: JSON.stringify({ owner: version, technical: version }),
          },
        ],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: {
          input_tokens: 1,
          output_tokens: 1,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
        },
      } as unknown as Anthropic.Beta.BetaMessage;
    };
    const r = await generateWeeklyReport(db, h.propertyId, { transport: liar });
    expect(calls).toBe(2);
    expect(r.writtenBy).toBe("template");
  });

  it("un pulso bajo aparece en los avisos", async () => {
    const base = { org_id: h.orgId, property_id: h.propertyId };
    const { data: survey } = await db
      .from("surveys")
      .insert({ ...base, kind: "pulse", questions: [] })
      .select("id")
      .single()
      .throwOnError();
    await db
      .from("survey_responses")
      .insert({ ...base, survey_id: survey.id, score: 2 })
      .throwOnError();
    const { active } = await loadAlerts(db, h.propertyId);
    expect(active.find((a) => a.kind === "pulse")).toMatchObject({
      severity: "high",
      title: "1 huésped la está pasando mal",
    });
  });

  it("con menos de 8 huéspedes no arma tipos", async () => {
    expect(
      await generatePersonas(db, other.propertyId, { transport: broken }),
    ).toEqual({ personas: 0, writtenBy: "template" });
  });
});
