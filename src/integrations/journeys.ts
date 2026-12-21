// Motor del viaje del huésped (día 14). Inscribe cada reserva confirmada (y los cumpleaños y
// aniversarios del día), arma su calendario con las fechas de la reserva de ese momento, y en cada
// vuelta manda lo que ya toca: pide permiso a requestContact() y entrega por el canal que eligió el
// motor. La espera es durable: cada corrida guarda en la base cuándo le toca el próximo paso
// (next_run_at) y la tarea de Trigger.dev la retoma aunque se reinicie. Si la reserva se cancela,
// el viaje se corta y lo programado se cancela. Todo queda en la línea de tiempo del huésped.
import type { SupabaseClient } from "@supabase/supabase-js";
import { bookingEngineSettings } from "@/domain/booking-engine/settings";
import {
  markContact,
  requestContact,
  type ContactChannel,
} from "@/domain/contact";
import { track } from "@/domain/events/track";
import {
  recordOutbound,
  loadConversationForSend,
} from "@/domain/messaging/outbound";
import { nextOffers, recordShown, type OfferStay } from "@/domain/offers/next";
import { receptionSettings } from "@/domain/pms/reception-settings";
import {
  isLate,
  journeyPlan,
  JOURNEYS,
  type Anchors,
  type JourneyKey,
  type StepPlan,
} from "@/domain/journeys/steps";
import {
  JOURNEY_TEMPLATES,
  plainText,
  stepText,
  type JourneyFacts,
  type StepText,
} from "@/domain/journeys/texts";
import { pulseToday } from "@/domain/concierge/pulse";
import { pulseButtons } from "@/domain/satisfaction/pulse-answer";
import {
  reviewLinkFor,
  satisfactionSettings,
} from "@/domain/satisfaction/settings";
import { surveyAnswer, trackReviewRequest } from "@/domain/satisfaction/survey";
import { formatInTimeZone } from "date-fns-tz";
import type { Database, Json } from "@/lib/supabase/database.types";
import { sendToConversation } from "./channels";
import { appUrl } from "./mercadopago";
import { sendEmail } from "./resend";
import { addToRetargeting } from "./retargeting";
import { costMicros } from "./whatsapp/pricing";

type Db = SupabaseClient<Database>;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export type StepLog = {
  step: string;
  label: string;
  status: "sent" | "skipped";
  channel?: ContactChannel | null;
  reason?: string;
  at: string;
  simulated?: boolean;
};

/** Deja los tres viajes del alojamiento (prendidos la primera vez; después respeta lo que eligió). */
export async function ensureJourneys(
  db: Db,
  orgId: string,
  propertyId: string,
): Promise<void> {
  const kind: Record<JourneyKey, string> = {
    estadia: "reservation",
    cumpleanos: "birthday",
    aniversario: "stay_anniversary",
  };
  const { error } = await db.from("journeys").upsert(
    (Object.keys(JOURNEYS) as JourneyKey[]).map((key) => ({
      org_id: orgId,
      property_id: propertyId,
      key,
      name: JOURNEYS[key].name,
      kind: kind[key],
      trigger: { evento: kind[key] } as NonNullable<Json>,
      steps: JOURNEYS[key].steps.map((s) => ({
        key: s.key,
        label: s.label,
        purpose: s.purpose,
      })) as NonNullable<Json>,
      active: true,
    })),
    { onConflict: "property_id,key", ignoreDuplicates: true },
  );
  if (error) throw new Error(`viajes: ${error.message}`);
}

/** Deja las plantillas de WhatsApp de los pasos de servicio como borrador (idempotente). */
export async function ensureJourneyTemplates(
  db: Db,
  orgId: string,
  propertyId: string,
): Promise<void> {
  const { error } = await db.from("message_templates").upsert(
    Object.entries(JOURNEY_TEMPLATES).map(([name, t]) => ({
      org_id: orgId,
      property_id: propertyId,
      key: name,
      name,
      language: "es_AR",
      category: t.category,
      body: t.body,
      variables: t.variables as NonNullable<Json>,
      examples: t.examples as NonNullable<Json>,
      status: "draft",
    })),
    { onConflict: "property_id,name,language", ignoreDuplicates: true },
  );
  if (error) throw new Error(`plantillas: ${error.message}`);
}

type PropertyRow = {
  id: string;
  org_id: string;
  name: string;
  timezone: string;
  is_demo: boolean;
  settings: Json;
};

async function loadProperty(db: Db, propertyId: string) {
  const [{ data: p }, { data: policy }] = await Promise.all([
    db
      .from("properties")
      .select("id, org_id, name, timezone, is_demo, settings")
      .eq("id", propertyId)
      .maybeSingle(),
    db
      .from("contact_policies")
      .select("accelerated_minutes_per_day")
      .eq("property_id", propertyId)
      .maybeSingle(),
  ]);
  return p
    ? {
        property: p as PropertyRow,
        minutesPerDay: policy?.accelerated_minutes_per_day ?? null,
      }
    : null;
}

/**
 * Inscribe en el viaje de estadía las reservas confirmadas de los últimos días que todavía no
 * tienen corrida. En modo acelerado la corrida guarda los minutos por día con los que arrancó.
 */
export async function enrolReservations(
  db: Db,
  propertyId: string,
  now: Date,
): Promise<number> {
  const loaded = await loadProperty(db, propertyId);
  if (!loaded) return 0;
  const { property, minutesPerDay } = loaded;
  await ensureJourneys(db, property.org_id, property.id);
  const { data: journey } = await db
    .from("journeys")
    .select("id, active")
    .eq("property_id", propertyId)
    .eq("key", "estadia")
    .single();
  if (!journey?.active) return 0;
  const today = formatInTimeZone(now, property.timezone, "yyyy-MM-dd");
  const { data: reservations } = await db
    .from("reservations")
    .select("id, guest_id")
    .eq("property_id", propertyId)
    .in("status", ["confirmed", "checked_in"])
    .gte("check_out", today)
    .gte("created_at", new Date(now.getTime() - 2 * DAY).toISOString())
    .not("guest_id", "is", null)
    .limit(200);
  if (!reservations?.length) return 0;
  const { data, error } = await db
    .from("journey_runs")
    .upsert(
      reservations.map((r) => ({
        org_id: property.org_id,
        property_id: property.id,
        journey_id: journey.id,
        guest_id: r.guest_id,
        reservation_id: r.id,
        run_key: r.id,
        started_at: now.toISOString(),
        accelerated_minutes: minutesPerDay,
        next_run_at: now.toISOString(),
        status: "scheduled",
      })),
      { onConflict: "journey_id,run_key", ignoreDuplicates: true },
    )
    .select("id");
  if (error) throw new Error(`viajes: ${error.message}`);
  return data?.length ?? 0;
}

/** Cumpleaños de hoy y aniversarios (un año de su llegada) de huéspedes que se alojaron acá. */
export async function enrolDates(
  db: Db,
  propertyId: string,
  now: Date,
): Promise<number> {
  const loaded = await loadProperty(db, propertyId);
  if (!loaded) return 0;
  const { property } = loaded;
  await ensureJourneys(db, property.org_id, property.id);
  const { data: journeys } = await db
    .from("journeys")
    .select("id, key, active")
    .eq("property_id", propertyId)
    .in("key", ["cumpleanos", "aniversario"]);
  const byKey = new Map((journeys ?? []).map((j) => [j.key, j]));
  const today = formatInTimeZone(now, property.timezone, "yyyy-MM-dd");
  const year = today.slice(0, 4);
  const lastYear = `${Number(year) - 1}${today.slice(4)}`;
  const rows: Database["public"]["Tables"]["journey_runs"]["Insert"][] = [];
  const base = {
    org_id: property.org_id,
    property_id: property.id,
    started_at: now.toISOString(),
    next_run_at: now.toISOString(),
    status: "scheduled",
  };

  const anniversary = byKey.get("aniversario");
  if (anniversary?.active) {
    const { data } = await db
      .from("reservations")
      .select("id, guest_id")
      .eq("property_id", propertyId)
      .eq("check_in", lastYear)
      .eq("status", "checked_out")
      .not("guest_id", "is", null)
      .limit(200);
    for (const r of data ?? [])
      rows.push({
        ...base,
        journey_id: anniversary.id,
        guest_id: r.guest_id,
        reservation_id: r.id,
        run_key: `${r.guest_id}:${year}`,
      });
  }
  const birthday = byKey.get("cumpleanos");
  if (birthday?.active) {
    const { data } = await db
      .from("reservations")
      .select("guest_id, guests!inner(birthday)")
      .eq("property_id", propertyId)
      .eq("status", "checked_out")
      .not("guests.birthday", "is", null)
      .limit(1000);
    const seen = new Set<string>();
    for (const r of data ?? []) {
      const b = r.guests?.birthday;
      if (
        !r.guest_id ||
        !b ||
        b.slice(5) !== today.slice(5) ||
        seen.has(r.guest_id)
      )
        continue;
      seen.add(r.guest_id);
      rows.push({
        ...base,
        journey_id: birthday.id,
        guest_id: r.guest_id,
        run_key: `${r.guest_id}:${year}`,
      });
    }
  }
  if (!rows.length) return 0;
  const { data, error } = await db
    .from("journey_runs")
    .upsert(rows, { onConflict: "journey_id,run_key", ignoreDuplicates: true })
    .select("id");
  if (error) throw new Error(`viajes: ${error.message}`);
  return data?.length ?? 0;
}

const RUN_SELECT =
  "id, org_id, property_id, journey_id, guest_id, reservation_id, status, started_at, accelerated_minutes, log, created_at, " +
  "journeys(key, active), " +
  "reservations(id, status, check_in, check_out, created_at, guest_token, adults, children, currency, reservation_units(unit_id, active)), " +
  "guests(id, first_name, display_name, email, phone_e164, birthday)";

type RunRow = {
  id: string;
  org_id: string;
  property_id: string | null;
  journey_id: string;
  guest_id: string | null;
  reservation_id: string | null;
  status: string;
  started_at: string;
  accelerated_minutes: number | null;
  log: Json;
  created_at: string;
  journeys: { key: string; active: boolean } | null;
  reservations: {
    id: string;
    status: string;
    check_in: string;
    check_out: string;
    created_at: string;
    guest_token: string | null;
    adults: number;
    children: number;
    currency: string;
    reservation_units: { unit_id: string; active: boolean }[];
  } | null;
  guests: {
    id: string;
    first_name: string | null;
    display_name: string | null;
    email: string | null;
    phone_e164: string | null;
    birthday: string | null;
  } | null;
};

const logOf = (raw: Json): StepLog[] =>
  Array.isArray(raw) ? (raw as unknown as StepLog[]) : [];

const ddmm = (d: string) =>
  `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;

function anchorsFor(run: RunRow, tz: string): Anchors | null {
  const key = run.journeys?.key as JourneyKey | undefined;
  if (key === "estadia") {
    if (!run.reservations) return null;
    return {
      timezone: tz,
      booked: new Date(run.reservations.created_at),
      checkIn: run.reservations.check_in,
      checkOut: run.reservations.check_out,
    };
  }
  // Cumpleaños y aniversario: el día en que se inscribió.
  const day = formatInTimeZone(new Date(run.started_at), tz, "yyyy-MM-dd");
  return {
    timezone: tz,
    booked: new Date(run.started_at),
    birthday: key === "cumpleanos" ? day : undefined,
    anniversary: key === "aniversario" ? day : undefined,
  };
}

async function cancelRun(db: Db, run: RunRow, reason: string) {
  await db
    .from("journey_runs")
    .update({ status: "cancelled", cancel_reason: reason, next_run_at: null })
    .eq("id", run.id);
  // Lo que el motor dejó programado y no salió, se cancela.
  await db
    .from("contact_log")
    .update({ decision: "cancelled", reason: "journey_cancelled" })
    .like("dedup_key", `journey:${run.id}:%`)
    .eq("decision", "scheduled");
}

async function guestConversation(db: Db, run: RunRow) {
  if (!run.guest_id || !run.property_id) return null;
  const { data } = await db
    .from("conversations")
    .select("id")
    .eq("guest_id", run.guest_id)
    .eq("property_id", run.property_id)
    .eq("channel", "whatsapp")
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(1);
  return data?.[0]?.id ?? null;
}

function emailHtml(property: PropertyRow, t: StepText): string {
  const engine = bookingEngineSettings(property.settings);
  const esc = (s: string) =>
    s.replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c]!,
    );
  const button = t.button
    ? `<p style="margin:24px 0"><a href="${esc(t.button.url)}" style="background:${engine.color};color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">${esc(t.button.label)}</a></p>`
    : "";
  return `<!doctype html><html lang="es"><body style="margin:0;background:#f5f5f4;font-family:Arial,sans-serif;color:#1c1917"><div style="max-width:600px;margin:0 auto;background:#ffffff"><div style="background:${engine.color};color:#ffffff;padding:20px 24px;font-size:20px;font-weight:bold">${esc(property.name)}</div><div style="padding:24px;font-size:16px;line-height:1.5">${t.lines.map((l) => `<p style="margin:0 0 16px">${esc(l)}</p>`).join("")}${button}</div></div></body></html>`;
}

/** El pulso, la encuesta y la reseña salen solo si todavía tienen sentido. */
async function satisfactionGate(
  db: Db,
  run: RunRow,
  property: PropertyRow,
  step: string,
  now: Date,
): Promise<{ skip?: string; reviewUrl?: string }> {
  const r = run.reservations;
  if (!r || !["pulso", "encuesta", "resena"].includes(step)) return {};
  // En modo acelerado los días son minutos: no se espera a que recepción haga el check-in.
  const quick = Boolean(run.accelerated_minutes);
  if (step === "pulso") {
    if (r.status !== "checked_in" && !(quick && r.status === "confirmed"))
      return { skip: "not_staying" };
    const answered = await pulseToday(
      db,
      stayRef(run, r),
      formatInTimeZone(now, property.timezone, "yyyy-MM-dd"),
    );
    return answered ? { skip: "already_answered" } : {};
  }
  if (r.status === "confirmed" && !quick) return { skip: "not_staying" };
  const answer = await surveyAnswer(db, r.id);
  if (step === "encuesta") return answer ? { skip: "already_answered" } : {};
  const settings = satisfactionSettings(property.settings);
  if (!settings.review_url) return { skip: "no_review_link" };
  if (!answer) return { skip: "no_answer" };
  const reviewUrl = reviewLinkFor(settings, answer.nps);
  return reviewUrl ? { reviewUrl } : { skip: "not_promoter" };
}

const stayRef = (run: RunRow, r: NonNullable<RunRow["reservations"]>) => ({
  orgId: run.org_id,
  propertyId: run.property_id!,
  reservationId: r.id,
  guestId: run.guest_id,
  unitId: r.reservation_units.find((u) => u.active)?.unit_id ?? null,
});

type Delivery =
  { ok: true; simulated: boolean } | { ok: false; reason: string };

async function deliver(
  db: Db,
  ctx: {
    run: RunRow;
    property: PropertyRow;
    channel: ContactChannel;
    plan: StepPlan;
    facts: JourneyFacts;
    conversationId: string | null;
    logId: string;
  },
): Promise<Delivery> {
  const { run, property, channel, plan, facts, conversationId } = ctx;
  let text = stepText(plan.step.key, facts);
  const guest = run.guests;
  // Con esta marca se reconoce la respuesta cuando llega.
  const survey: Record<string, string> | undefined =
    plan.step.key === "pulso" && run.reservation_id
      ? { survey: "pulse", reservation_id: run.reservation_id }
      : undefined;
  if (channel === "email" || channel === "whatsapp_invite") {
    if (!guest?.email) return { ok: false, reason: "no_email" };
    if (channel === "whatsapp_invite") {
      const phone = bookingEngineSettings(property.settings).whatsapp;
      if (!phone) return { ok: false, reason: "no_channel" };
      text = {
        ...text,
        button: {
          label: "Escribinos por WhatsApp",
          url: `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(`Hola, soy ${facts.firstName ?? ""}. Quería consultar por mi estadía.`.replace("  ", " "))}`,
        },
      };
    }
    // A los huéspedes de la demo nunca les llega un email de verdad.
    const result = property.is_demo
      ? ({ status: "simulated" } as const)
      : await sendEmail({
          to: [guest.email],
          subject: text.subject,
          html: emailHtml(property, text),
          text: plainText(text),
          idempotencyKey: `journey-${run.id}-${plan.step.key}`,
        });
    if (result.status === "failed")
      return { ok: false, reason: "email_failed" };
    await track(db, {
      orgId: run.org_id,
      propertyId: property.id,
      guestId: run.guest_id,
      name: "email_sent",
      dedupKey: `email:journey:${run.id}:${plan.step.key}`,
      source: "system",
      channel: "email",
      confidence: result.status === "sent" ? "verified" : "hypothesis",
      properties: {
        kind: `journey_${plan.step.key}`,
        simulated: result.status === "simulated",
      },
    });
    return { ok: true, simulated: result.status === "simulated" };
  }
  if (channel === "whatsapp_session") {
    if (!conversationId) return { ok: false, reason: "no_conversation" };
    const r = await sendToConversation(db, {
      orgId: run.org_id,
      conversationId,
      senderType: "system",
      // En la charla se contesta tocando: el link sobra.
      content: survey
        ? {
            type: "text",
            body: plainText({ ...text, button: undefined }),
            options: { button: "Elegir del 1 al 5", items: pulseButtons() },
          }
        : { type: "text", body: plainText(text) },
      meta: survey,
    });
    return r.ok
      ? { ok: true, simulated: process.env.WHATSAPP_MODE !== "live" }
      : { ok: false, reason: r.reason };
  }
  if (channel === "whatsapp_template_utility") {
    const name = plan.step.template;
    const def = name ? JOURNEY_TEMPLATES[name] : undefined;
    if (!name || !def) return { ok: false, reason: "template_missing" };
    if (!conversationId) return { ok: false, reason: "no_conversation" };
    await ensureJourneyTemplates(db, run.org_id, property.id);
    const { data: t } = await db
      .from("message_templates")
      .select("id, status, body")
      .eq("property_id", property.id)
      .eq("name", name)
      .eq("language", "es_AR")
      .single();
    if (!t) return { ok: false, reason: "template_missing" };
    const params = def.params(facts);
    if (t.status === "approved") {
      const r = await sendToConversation(db, {
        orgId: run.org_id,
        conversationId,
        senderType: "system",
        content: { type: "template", templateId: t.id, params },
        meta: survey,
      });
      return r.ok
        ? { ok: true, simulated: false }
        : { ok: false, reason: r.reason };
    }
    if (process.env.WHATSAPP_MODE === "live")
      return { ok: false, reason: "template_not_approved" };
    // WhatsApp simulado: queda en la charla como envío de prueba, con el costo que tendría.
    const conv = await loadConversationForSend(db, conversationId, run.org_id);
    if (!conv) return { ok: false, reason: "no_conversation" };
    await recordOutbound(db, {
      conversation: conv,
      senderType: "system",
      body: params.reduce((b, p, i) => b.replace(`{{${i + 1}}}`, p), t.body),
      externalId: null,
      status: "sent",
      category: "utility",
      costMicros: costMicros("utility"),
      meta: {
        ...survey,
        template: name,
        simulated: true,
        template_status: t.status,
      },
    });
    return { ok: true, simulated: true };
  }
  if (channel === "retargeting") {
    if (!run.guest_id) return { ok: false, reason: "no_guest" };
    await addToRetargeting(db, {
      orgId: run.org_id,
      propertyId: property.id,
      guestId: run.guest_id,
      until: new Date(Date.now() + 14 * DAY),
    });
    return { ok: true, simulated: true };
  }
  return { ok: false, reason: "channel_not_supported" };
}

/** Avanza una corrida: manda todo lo que ya toca y deja anotado cuándo le toca lo siguiente. */
export async function processRun(
  db: Db,
  run: RunRow,
  now: Date,
): Promise<"done" | "waiting" | "cancelled"> {
  if (!run.property_id || !run.guests) {
    await cancelRun(db, run, "no_guest");
    return "cancelled";
  }
  const loaded = await loadProperty(db, run.property_id);
  if (!loaded) {
    await cancelRun(db, run, "no_property");
    return "cancelled";
  }
  const { property } = loaded;
  const key = run.journeys?.key as JourneyKey | undefined;
  if (!key || !(key in JOURNEYS)) {
    await cancelRun(db, run, "unknown_journey");
    return "cancelled";
  }
  if (!run.journeys?.active) {
    await cancelRun(db, run, "journey_off");
    return "cancelled";
  }
  const r = run.reservations;
  if (
    key === "estadia" &&
    (!r || r.status === "cancelled" || r.status === "no_show")
  ) {
    await cancelRun(
      db,
      run,
      r?.status === "no_show" ? "no_show" : "reservation_cancelled",
    );
    return "cancelled";
  }
  const anchors = anchorsFor(run, property.timezone);
  if (!anchors) {
    await cancelRun(db, run, "no_dates");
    return "cancelled";
  }
  const minutes = run.accelerated_minutes;
  const plan = journeyPlan(key, anchors, {
    startedAt: new Date(run.started_at),
    minutesPerDay: minutes,
  });
  const log = logOf(run.log);
  const done = new Set(log.map((l) => l.step));
  const reception = receptionSettings(property.settings);
  const engine = bookingEngineSettings(property.settings);
  const facts: JourneyFacts = {
    firstName:
      run.guests.first_name ?? run.guests.display_name?.split(" ")[0] ?? null,
    propertyName: property.name,
    checkIn: r ? ddmm(r.check_in) : undefined,
    checkOut: r ? ddmm(r.check_out) : undefined,
    checkInTime: reception.check_in_time,
    checkOutTime: reception.check_out_time,
    guestLink: r?.guest_token ? `${appUrl()}/g/${r.guest_token}` : null,
    benefit: engine.benefit || null,
  };
  const conversationId = await guestConversation(db, run);

  const save = async (
    patch: Database["public"]["Tables"]["journey_runs"]["Update"],
  ) => {
    const { error } = await db
      .from("journey_runs")
      .update({ ...patch, log: log as unknown as NonNullable<Json> })
      .eq("id", run.id);
    if (error) throw new Error(`viajes: ${error.message}`);
  };
  const note = async (
    p: StepPlan,
    entry: Omit<StepLog, "step" | "label" | "at">,
  ) => {
    log.push({
      step: p.step.key,
      label: p.step.label,
      at: now.toISOString(),
      ...entry,
    });
    done.add(p.step.key);
    await track(db, {
      orgId: run.org_id,
      propertyId: property.id,
      guestId: run.guest_id,
      name:
        entry.status === "sent" ? "journey_step_sent" : "journey_step_skipped",
      dedupKey: `journey:${run.id}:${p.step.key}`,
      source: "system",
      channel: entry.channel ?? null,
      confidence: entry.simulated ? "hypothesis" : "verified",
      properties: {
        journey: key,
        step: p.step.key,
        label: p.step.label,
        reason: entry.reason,
        simulated: entry.simulated,
        reservation_id: run.reservation_id ?? undefined,
      },
    });
  };

  for (const p of plan) {
    if (done.has(p.step.key)) continue;
    if (p.dueAt > now) {
      await save({
        status: "scheduled",
        next_run_at: p.dueAt.toISOString(),
        current_step: p.index,
      });
      return "waiting";
    }
    if (isLate(p, now, minutes)) {
      await note(p, { status: "skipped", reason: "late" });
      continue;
    }
    const gate = await satisfactionGate(db, run, property, p.step.key, now);
    if (gate.skip) {
      await note(p, { status: "skipped", reason: gate.skip });
      continue;
    }
    const contact = await requestContact(db, {
      orgId: run.org_id,
      propertyId: property.id,
      guestId: run.guests.id,
      conversationId,
      purpose: p.step.purpose,
      source: "journey",
      topic: p.step.topic,
      priority: p.step.purpose === "service" ? 90 : 40,
      allowedChannels: p.step.channels,
      window: {
        notBefore: now,
        notAfter: new Date(
          now.getTime() + (minutes ? HOUR : p.step.skipIfLateHours * HOUR),
        ),
      },
      dedupKey: `journey:${run.id}:${p.step.key}`,
      now,
      ignoreHours: Boolean(minutes),
    });
    if (contact.decision === "rejected") {
      await note(p, { status: "skipped", reason: contact.reason });
      continue;
    }
    if (new Date(contact.sendAt).getTime() > now.getTime() + MIN) {
      // El motor la corrió (horario o día): se retoma a esa hora.
      await save({
        status: "scheduled",
        next_run_at: contact.sendAt,
        current_step: p.index,
      });
      return "waiting";
    }
    // La oferta antes de llegar la elige el motor de ofertas, una sola.
    const stay: OfferStay | null =
      p.step.key === "oferta_previa" && r
        ? {
            orgId: run.org_id,
            propertyId: property.id,
            reservationId: r.id,
            guestId: run.guests.id,
            unitId: r.reservation_units.find((u) => u.active)?.unit_id ?? null,
            status: r.status,
            checkIn: r.check_in,
            checkOut: r.check_out,
            timezone: property.timezone,
            adults: r.adults,
            children: r.children,
            currency: r.currency,
            today: formatInTimeZone(now, property.timezone, "yyyy-MM-dd"),
          }
        : null;
    const next = stay ? await nextOffers(db, stay, { now }) : null;
    const sent = await deliver(db, {
      run,
      property,
      channel: contact.channel,
      plan: p,
      facts: {
        ...facts,
        offer: next?.featured ?? null,
        reviewUrl: gate.reviewUrl,
      },
      conversationId,
      logId: contact.logId,
    });
    if (!sent.ok) {
      await markContact(db, contact.logId, {
        decision: "cancelled",
        reason: sent.reason,
      });
      await note(p, {
        status: "skipped",
        channel: contact.channel,
        reason: sent.reason,
      });
      continue;
    }
    await markContact(db, contact.logId, { decision: "sent" });
    if (gate.reviewUrl && r)
      await trackReviewRequest(
        db,
        stayRef(run, r),
        contact.channel === "email" ? "email" : "whatsapp",
      );
    if (stay && next?.featured)
      await recordShown(db, stay, {
        offerId: next.featured.id,
        window: next.window,
        segment: next.segment,
        channel: contact.channel === "whatsapp_session" ? "whatsapp" : "email",
      }).catch((err: unknown) =>
        // El mensaje ya salió: si esto falla no se vuelve a mandar.
        console.error("oferta mostrada sin anotar", run.id, err),
      );
    await note(p, {
      status: "sent",
      channel: contact.channel,
      simulated: sent.simulated,
    });
  }
  await save({ status: "done", next_run_at: null, current_step: plan.length });
  return "done";
}

/** Una vuelta: inscribe y avanza las corridas que ya tocan (de un alojamiento o de todos). */
export async function runJourneys(
  db: Db,
  opts: { propertyId?: string; now?: Date; limit?: number } = {},
): Promise<{ enrolled: number; processed: Record<string, number> }> {
  const now = opts.now ?? new Date();
  let enrolled = 0;
  let props = db.from("properties").select("id");
  if (opts.propertyId) props = props.eq("id", opts.propertyId);
  const { data: properties } = await props;
  for (const p of properties ?? []) {
    enrolled += await enrolReservations(db, p.id, now);
    enrolled += await enrolDates(db, p.id, now);
  }
  // Las corridas que quedaron "en curso" más de 10 minutos (se cortó la vuelta) se retoman.
  const stale = new Date(now.getTime() - 10 * MIN).toISOString();
  let q = db
    .from("journey_runs")
    .select(RUN_SELECT)
    .or(`status.eq.scheduled,and(status.eq.running,updated_at.lt.${stale})`)
    .lte("next_run_at", now.toISOString())
    .order("next_run_at")
    .limit(opts.limit ?? 100);
  if (opts.propertyId) q = q.eq("property_id", opts.propertyId);
  const { data: runs, error } = await q.overrideTypes<
    RunRow[],
    { merge: false }
  >();
  if (error) throw new Error(`viajes: ${error.message}`);
  const processed: Record<string, number> = {
    done: 0,
    waiting: 0,
    cancelled: 0,
    failed: 0,
    busy: 0,
  };
  for (const run of runs ?? []) {
    // La toma una sola vuelta a la vez.
    const { data: claimed } = await db
      .from("journey_runs")
      .update({ status: "running" })
      .eq("id", run.id)
      .eq("status", run.status)
      .select("id");
    if (!claimed?.length) {
      processed.busy!++;
      continue;
    }
    try {
      processed[await processRun(db, run, now)]!++;
    } catch (err) {
      processed.failed!++;
      await db
        .from("journey_runs")
        .update({
          status: "scheduled",
          next_run_at: new Date(now.getTime() + 5 * MIN).toISOString(),
        })
        .eq("id", run.id);
      console.error(
        "viaje falló",
        run.id,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return { enrolled, processed };
}
