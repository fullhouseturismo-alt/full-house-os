// Viaje del huésped contra la base (día 14): en modo acelerado una reserva con llegada en 3 días
// recorre toda la secuencia en orden y queda en la línea de tiempo; si la reserva se cancela, el viaje
// se corta; una corrida se inscribe una sola vez. Los emails son simulados.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { draftReactivation, scanGaps } from "@/integrations/gap-fill";
import { runJourneys, type StepLog } from "@/integrations/journeys";
import { submitTemplates } from "@/integrations/whatsapp-templates";
import { adminClient } from "../helpers/supabase";
import {
  createWebHotel,
  deleteWebHotel,
  type WebHotel,
} from "../helpers/web-hotel";

const db = adminClient();
let h: WebHotel;
const MIN = 60_000;
const DAY = 86_400_000;

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>) {
  const { data, error } = await p;
  if (error) throw error;
  return data as NonNullable<T>;
}

let seq = 0;
async function booking(opts: { consent: boolean; fromDays: number }) {
  const n = ++seq;
  const g = await must(
    db
      .from("guests")
      .insert({
        org_id: h.orgId,
        first_name: `Viaje${n}`,
        display_name: `Viaje${n} Prueba`,
        email: `viaje${n}-${h.run}@example.com`,
        is_demo: true,
      })
      .select("id")
      .single(),
  );
  if (opts.consent)
    await must(
      db
        .from("consents")
        .insert({
          org_id: h.orgId,
          guest_id: g.id,
          kind: "marketing_email",
          granted: true,
          source: "test",
          text_shown: "Quiero recibir novedades",
        })
        .select("id"),
    );
  const r = await must(
    db
      .from("reservations")
      .insert({
        org_id: h.orgId,
        property_id: h.propertyId,
        guest_id: g.id,
        unit_type_id: h.typeId,
        check_in: h.day(opts.fromDays),
        check_out: h.day(opts.fromDays + 2),
        adults: 2,
        status: "confirmed",
        channel: "direct_web",
        total_cents: 200_000_00,
        currency: "ARS",
        is_demo: true,
      })
      .select("id")
      .single(),
  );
  return { guestId: g.id, reservationId: r.id };
}

async function runOf(reservationId: string) {
  return must(
    db
      .from("journey_runs")
      .select("id, status, log, cancel_reason, next_run_at")
      .eq("reservation_id", reservationId)
      .single(),
  );
}

beforeAll(async () => {
  h = await createWebHotel(db);
  await must(
    db
      .from("contact_policies")
      .insert({
        org_id: h.orgId,
        property_id: h.propertyId,
        accelerated_minutes_per_day: 1,
      })
      .select("id"),
  );
}, 120_000);

afterAll(() => deleteWebHotel(db, h), 120_000);

describe("viaje del huésped en modo acelerado", () => {
  it("una reserva con llegada en 3 días recorre toda la secuencia en orden", async () => {
    const { guestId, reservationId } = await booking({
      consent: true,
      fromDays: 3,
    });
    // El reloj de la compu puede ir un par de segundos atrás del de la base.
    const t0 = new Date(Date.now() + 5_000);
    await runJourneys(db, { propertyId: h.propertyId, now: t0 });
    const first = await runOf(reservationId);
    const sentFirst = (first.log as unknown as StepLog[]).map((l) => l.step);
    // Al reservar sale la confirmación (el check-in online también, si ya pasaron las 11 de hoy).
    expect(sentFirst[0]).toBe("confirmacion");
    expect(sentFirst.length).toBeLessThanOrEqual(2);
    expect(first.status).toBe("scheduled");
    expect(new Date(first.next_run_at!).getTime()).toBeLessThan(
      t0.getTime() + 3 * MIN,
    );

    // Cada día dura un minuto: a los 10 minutos ya pasó todo.
    for (const m of [1, 2, 3, 4, 5, 6, 7, 8, 9, 12])
      await runJourneys(db, {
        propertyId: h.propertyId,
        now: new Date(t0.getTime() + m * MIN),
      });
    const end = await runOf(reservationId);
    const log = end.log as unknown as StepLog[];
    expect(end.status).toBe("done");
    expect(log.map((l) => l.step)).toEqual([
      "confirmacion",
      "checkin_online",
      "oferta_previa",
      "pre_llegada",
      "bienvenida",
      "pulso",
      "pre_salida",
      "encuesta",
      "resena",
    ]);
    // Sin link de Google cargado no se pide reseña.
    expect(log.pop()).toMatchObject({
      status: "skipped",
      reason: "no_review_link",
    });
    expect(log.every((l) => l.status === "sent")).toBe(true);
    expect(log.every((l) => l.channel === "email")).toBe(true);

    const { data: events } = await db
      .from("events")
      .select("name, properties")
      .eq("guest_id", guestId)
      .eq("name", "journey_step_sent");
    expect(events).toHaveLength(8);
    const { data: contacts } = await db
      .from("contact_log")
      .select("decision, purpose")
      .eq("guest_id", guestId)
      .eq("source", "journey");
    expect(contacts?.every((c) => c.decision === "sent")).toBe(true);
    expect(contacts?.filter((c) => c.purpose === "marketing")).toHaveLength(1);
  });

  it("sin permiso de email la oferta antes de llegar se saltea con su motivo y el resto sale", async () => {
    const { reservationId } = await booking({ consent: false, fromDays: 2 });
    // El reloj de la compu puede ir un par de segundos atrás del de la base.
    const t0 = new Date(Date.now() + 5_000);
    for (const m of [0, 1, 2, 3, 4, 5, 6, 8, 11])
      await runJourneys(db, {
        propertyId: h.propertyId,
        now: new Date(t0.getTime() + m * MIN),
      });
    const log = (await runOf(reservationId)).log as unknown as StepLog[];
    expect(log.find((l) => l.step === "oferta_previa")).toMatchObject({
      status: "skipped",
      reason: "no_consent",
    });
    expect(log.filter((l) => l.status === "sent")).toHaveLength(7);
  });

  it("si la reserva se cancela, el viaje se corta", async () => {
    const { reservationId } = await booking({ consent: true, fromDays: 6 });
    // El reloj de la compu puede ir un par de segundos atrás del de la base.
    const t0 = new Date(Date.now() + 5_000);
    await runJourneys(db, { propertyId: h.propertyId, now: t0 });
    await must(
      db
        .from("reservations")
        .update({ status: "cancelled", cancelled_at: t0.toISOString() })
        .eq("id", reservationId)
        .select("id"),
    );
    await runJourneys(db, {
      propertyId: h.propertyId,
      now: new Date(t0.getTime() + 8 * MIN),
    });
    const run = await runOf(reservationId);
    expect(run).toMatchObject({
      status: "cancelled",
      cancel_reason: "reservation_cancelled",
    });
    expect((run.log as unknown as StepLog[]).map((l) => l.step)).toEqual([
      "confirmacion",
    ]);
  });

  it("una reserva se inscribe una sola vez aunque corran dos vueltas a la vez", async () => {
    const { reservationId } = await booking({ consent: true, fromDays: 9 });
    const now = new Date();
    await Promise.all([
      runJourneys(db, { propertyId: h.propertyId, now }),
      runJourneys(db, { propertyId: h.propertyId, now }),
    ]);
    const { data } = await db
      .from("journey_runs")
      .select("id, log")
      .eq("reservation_id", reservationId);
    expect(data).toHaveLength(1);
    const steps = (data![0]!.log as unknown as StepLog[]).map((l) => l.step);
    expect(steps.filter((s) => s === "confirmacion")).toHaveLength(1);
  });
});

describe("viaje en modo normal", () => {
  it("con la llegada lejos, después de la confirmación espera al día que corresponde", async () => {
    await db
      .from("contact_policies")
      .update({ accelerated_minutes_per_day: null })
      .eq("property_id", h.propertyId);
    const { reservationId } = await booking({ consent: true, fromDays: 20 });
    const now = new Date();
    await runJourneys(db, { propertyId: h.propertyId, now });
    const run = await runOf(reservationId);
    const log = run.log as unknown as StepLog[];
    // La confirmación es servicio y sale enseguida si está en horario; si no, espera a las 10.
    expect(log.length).toBeLessThanOrEqual(1);
    expect(new Date(run.next_run_at!).getTime()).toBeGreaterThan(now.getTime());
    expect(new Date(run.next_run_at!).getTime()).toBeLessThan(
      now.getTime() + 20 * DAY,
    );
  });
});

describe("fechas flojas y plantillas", () => {
  it("un hotel vacío tiene fechas flojas: propone dos tramos con su campaña en borrador, una sola vez", async () => {
    const first = await scanGaps(db, h.propertyId);
    expect(first.proposals).toBe(2);
    const again = await scanGaps(db, h.propertyId);
    expect(again.proposals).toBe(0);
    const { data } = await db
      .from("gap_fill_proposals")
      .select(
        "status, occupancy, weekday_occupancy, weekend_occupancy, target, weekend_target, lever, campaign_id, email_campaigns(status, source, segment_id, subject)",
      )
      .eq("property_id", h.propertyId);
    expect(data).toHaveLength(2);
    for (const p of data ?? []) {
      expect(p.status).toBe("proposed");
      expect(Number(p.occupancy)).toBeLessThan(0.7);
      expect(p.weekend_occupancy).not.toBeNull();
      expect(Number(p.weekend_target)).toBe(0.7);
      expect(p.email_campaigns).toMatchObject({
        status: "draft",
        source: "gap_fill",
      });
      expect(p.email_campaigns?.segment_id).toBeTruthy();
      expect(p.email_campaigns?.subject).not.toMatch(/descuento|%/i);
    }
    // Al otro día los tramos se corren un día: no se repite una propuesta para las mismas fechas,
    // y la que ya quedó a menos de una semana vence.
    const tomorrow = await scanGaps(
      db,
      h.propertyId,
      new Date(Date.now() + 86_400_000),
    );
    expect(tomorrow.proposals).toBe(0);
    const { data: after } = await db
      .from("gap_fill_proposals")
      .select("status")
      .eq("property_id", h.propertyId);
    expect(after).toHaveLength(2);
  });

  it("la reactivación queda como borrador con su segmento", async () => {
    const { campaignId } = await draftReactivation(db, h.propertyId, 12);
    const { data } = await db
      .from("email_campaigns")
      .select("status, source, segments(definition)")
      .eq("id", campaignId)
      .single();
    expect(data).toMatchObject({ status: "draft", source: "reactivation" });
  });

  it("sin WhatsApp conectado, mandar las plantillas a Meta queda simulado y en revisión", async () => {
    const r = await submitTemplates(db, h.orgId, h.propertyId);
    expect(r).toMatchObject({ simulated: true, problems: [] });
    expect(r.submitted).toBeGreaterThanOrEqual(5);
    const { data } = await db
      .from("message_templates")
      .select("status, meta_template_id, category")
      .eq("property_id", h.propertyId);
    expect(
      data?.every(
        (t) =>
          t.status === "pending" && t.meta_template_id?.startsWith("simulado-"),
      ),
    ).toBe(true);
    expect(data?.every((t) => t.category === "utility")).toBe(true);
  });
});
