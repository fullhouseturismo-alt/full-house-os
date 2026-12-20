// Envío de campañas de email. Cada persona pasa por el motor de contacto justo antes de que salga su
// email, y la base saca de la cola a quien se dio de baja. En la demo el envío siempre es simulado:
// queda todo anotado pero no sale nada.
import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_POLICY,
  markContact,
  nextAllowedTime,
  policyFrom,
  requestContact,
} from "@/domain/contact";
import {
  blocksFrom,
  contentProblems,
  linkFor,
  type Block,
} from "@/domain/email/content";
import { healthProblem, remainingToday } from "@/domain/email/pace";
import { emailBrand, type EmailBrand } from "@/domain/email/settings";
import { track } from "@/domain/events/track";
import { renderCampaign, type EmailLinks } from "@/emails/campaign";
import type { Database } from "@/lib/supabase/database.types";
import { strictReads } from "@/lib/supabase/strict-reads";
import { appUrl } from "./mercadopago";
import { isResendLive, sendEmail, type EmailResult } from "./resend";

type Db = SupabaseClient<Database>;
type Tables = Database["public"]["Tables"];
type Send = Tables["email_sends"]["Row"];
export type SendEmail = typeof sendEmail;

export const EMAIL_PROPERTY_COLS =
  "id, org_id, name, slug, city, province, settings, timezone, is_demo";
const MAX_ATTEMPTS = 3;
/** Resend deja 10 pedidos por segundo para toda la cuenta. */
const LIVE_PARALLEL = 3;
const SIMULATED_PARALLEL = 10;

export type Sender = { kind: "simulated" } | { kind: "live"; from: string };

/** Con qué dirección sale, o por qué todavía no puede salir. */
export async function senderFor(
  db: Db,
  p: { id: string; is_demo: boolean; name: string },
): Promise<Sender | { kind: "blocked"; why: string }> {
  if (p.is_demo) return { kind: "simulated" };
  const { data: d } = await db
    .from("email_domains")
    .select("status, from_name, from_email")
    .eq("property_id", p.id)
    .order("verified_at", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  if (d?.status !== "verified" || !d.from_email)
    return {
      kind: "blocked",
      why: "Falta verificar el dominio de email. Se hace en Email, en la pestaña Ajustes.",
    };
  if (!isResendLive())
    return {
      kind: "blocked",
      why: "El envío de emails todavía no está activado en Full House OS.",
    };
  const name = (d.from_name || p.name).replace(/["<>\r\n]/g, "");
  return { kind: "live", from: `"${name}" <${d.from_email}>` };
}

const image = (path: string) => `${appUrl()}/api/email/foto/${path}`;

export function sendLinks(sendId: string): EmailLinks {
  const base = appUrl();
  return {
    button: (i) => `${base}/api/email/clic/${sendId}/${i}`,
    image,
    unsubscribe: `${base}/e/${sendId}`,
    preferences: `${base}/e/${sendId}#preferencias`,
    view: `${base}/api/email/ver/${sendId}`,
  };
}

export const linkContext = (
  b: Pick<EmailBrand, "bookingPath" | "whatsapp">,
) => ({
  bookingUrl: b.bookingPath && `${appUrl()}${b.bookingPath}`,
  whatsapp: b.whatsapp,
});

/** Vista previa y prueba: los botones van a su destino sin contar clics y la baja no hace nada. */
export function previewLinks(
  blocks: readonly Block[],
  brand: EmailBrand,
): EmailLinks {
  const ctx = linkContext(brand);
  return {
    button: (i) => linkFor(blocks, i, ctx) ?? "#",
    image,
    unsubscribe: "#",
    preferences: "#",
    view: "#",
  };
}

type Context = {
  db: Db;
  campaign: {
    id: string;
    subject: string | null;
    preview_text: string | null;
    content: unknown;
    topic: string;
    /** manual, gap_fill o reactivation: el motor lo anota como fuente del pedido. */
    source: string;
  };
  brand: EmailBrand;
  sender: Sender;
  now: Date;
  send: SendEmail;
};

async function finish(
  db: Db,
  id: string,
  patch: Tables["email_sends"]["Update"],
) {
  const { error } = await db.from("email_sends").update(patch).eq("id", id);
  if (error) throw new Error(`email_sends: ${error.message}`);
}

async function sendOne(
  c: Context,
  s: Send,
): Promise<"sent" | "rejected" | "waiting" | "failed"> {
  const { db, campaign, now, sender } = c;
  const contact = await requestContact(db, {
    orgId: s.org_id,
    propertyId: s.property_id,
    guestId: s.guest_id,
    purpose: "marketing",
    source:
      campaign.source === "gap_fill" || campaign.source === "reactivation"
        ? campaign.source
        : "campaign",
    topic: campaign.topic,
    priority: 50,
    allowedChannels: ["email"],
    window: {
      notBefore: now,
      notAfter: new Date(now.getTime() + 7 * 86_400_000),
    },
    dedupKey: `campaign:${campaign.id}:${s.recipient_key}`,
    now,
  });
  const log = { contact_log_id: contact.logId };
  if (contact.decision === "rejected") {
    await finish(db, s.id, {
      ...log,
      status: "rejected",
      reason: contact.reason,
    });
    return "rejected";
  }
  if (sender.kind === "live" && new Date(contact.sendAt) > now) {
    await finish(db, s.id, {
      ...log,
      status: "queued",
      not_before: contact.sendAt,
      attempts: s.attempts - 1,
    });
    return "waiting";
  }
  const { data: guest } = await db
    .from("guests")
    .select("email, first_name")
    .eq("id", s.guest_id)
    .single();
  if (!guest?.email) {
    await markContact(db, contact.logId, {
      decision: "cancelled",
      reason: "no_email",
    });
    await finish(db, s.id, { ...log, status: "cancelled", reason: "no_email" });
    return "rejected";
  }

  let result: EmailResult = { status: "simulated" };
  if (sender.kind === "live") {
    const mail = await renderCampaign({
      brand: c.brand,
      subject: campaign.subject ?? "",
      previewText: campaign.preview_text ?? "",
      blocks: blocksFrom(campaign.content),
      firstName: guest.first_name,
      links: sendLinks(s.id),
    });
    result = await c.send({
      from: sender.from,
      to: [guest.email],
      ...mail,
      idempotencyKey: `send:${s.id}`,
      headers: {
        "List-Unsubscribe": `<${appUrl()}/api/email/baja/${s.id}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      tags: [{ name: "send_id", value: s.id }],
    });
  }
  if (result.status === "failed") {
    const again = Boolean(result.retry) && s.attempts < MAX_ATTEMPTS;
    if (!again)
      await markContact(db, contact.logId, {
        decision: "cancelled",
        reason: "send_failed",
      });
    await finish(db, s.id, {
      ...log,
      status: again ? "queued" : "failed",
      reason: result.error.slice(0, 300),
      not_before: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    return again ? "waiting" : "failed";
  }

  const at = new Date().toISOString();
  const providerId = result.status === "sent" ? result.id : null;
  await finish(db, s.id, {
    ...log,
    status: result.status,
    reason: null,
    sent_at: at,
    provider_id: providerId,
  });
  await markContact(db, contact.logId, { decision: "sent" });
  const { error } = await db.from("email_events").upsert(
    {
      org_id: s.org_id,
      campaign_id: campaign.id,
      guest_id: s.guest_id,
      send_id: s.id,
      message_id: providerId,
      kind: "sent",
      external_id: `enviado:${s.id}`,
      at,
    },
    { onConflict: "external_id", ignoreDuplicates: true },
  );
  if (error) throw new Error(`email_events: ${error.message}`);
  await track(db, {
    orgId: s.org_id,
    propertyId: s.property_id,
    guestId: s.guest_id,
    name: "email_sent",
    dedupKey: `email_sent:${s.id}`,
    source: "system",
    channel: "email",
    campaignId: campaign.id,
    confidence: providerId ? "verified" : "hypothesis",
    properties: { send_id: s.id, kind: "campaign", simulated: !providerId },
  });
  return "sent";
}

async function inParallel<T, R>(
  items: T[],
  n: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += n)
    out.push(...(await Promise.all(items.slice(i, i + n).map(work))));
  return out;
}

/** Pausa la campaña si rebota mucho o la marcan como spam. Devuelve el motivo. */
export async function pauseIfUnhealthy(
  db: Db,
  campaignId: string,
): Promise<string | null> {
  const count = async (col: "sent_at" | "bounced_at" | "complained_at") => {
    const { count: n, error } = await db
      .from("email_sends")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", campaignId)
      .not(col, "is", null);
    if (error) throw new Error(`email_sends: ${error.message}`);
    return n ?? 0;
  };
  const [sent, bounced, complained] = await Promise.all([
    count("sent_at"),
    count("bounced_at"),
    count("complained_at"),
  ]);
  const why = healthProblem({ sent, bounced, complained });
  if (!why) return null;
  const { data, error } = await db
    .from("email_campaigns")
    .update({ status: "paused", paused_reason: why })
    .eq("id", campaignId)
    .eq("status", "sending")
    .select("id");
  if (error) throw new Error(`email_campaigns: ${error.message}`);
  if (data.length)
    Sentry.captureMessage("Campaña de email en pausa", {
      level: "warning",
      tags: { area: "email" },
      extra: { campaignId, why },
    });
  return why;
}

export type RunResult = {
  state: "done" | "sending" | "not_due" | "blocked" | "paused";
  sent: number;
  rejected: number;
  failed: number;
  pending: number;
  why?: string;
  /** Cuándo sigue, si está fuera de horario. */
  nextAt?: string;
};

/** Manda lo que se pueda de una campaña programada o en curso. */
export async function runCampaign(
  raw: Db,
  campaignId: string,
  opts: { now?: Date; send?: SendEmail; budgetMs?: number } = {},
): Promise<RunResult> {
  const db = strictReads(raw);
  const started = Date.now();
  const total = { sent: 0, rejected: 0, failed: 0, pending: 0 };
  const { data: campaign } = await db
    .from("email_campaigns")
    .select(
      "id, property_id, subject, preview_text, content, status, topic, scheduled_at, source",
    )
    .eq("id", campaignId)
    .maybeSingle();
  if (!campaign || !["scheduled", "sending"].includes(campaign.status))
    return { state: "not_due", ...total };
  const [{ data: property }, { data: policyRow }] = await Promise.all([
    db
      .from("properties")
      .select(EMAIL_PROPERTY_COLS)
      .eq("id", campaign.property_id)
      .single(),
    db
      .from("contact_policies")
      .select(
        "weekly_cap, monthly_cap, whatsapp_marketing_monthly_cap, send_from, send_to",
      )
      .eq("property_id", campaign.property_id)
      .maybeSingle(),
  ]);
  if (!property) return { state: "not_due", ...total };

  const sender = await senderFor(db, property);
  if (sender.kind === "blocked")
    return { state: "blocked", why: sender.why, ...total };
  const brand = emailBrand(property);
  const problem = contentProblems(
    { subject: campaign.subject ?? "", blocks: blocksFrom(campaign.content) },
    linkContext(brand),
  )[0];
  if (problem) return { state: "blocked", why: problem, ...total };

  // Si ya llegó la hora, anota a quiénes les toca.
  if (campaign.status === "scheduled") {
    const { data, error } = await db.rpc("start_email_campaign", {
      p_campaign_id: campaignId,
    });
    if (error) throw new Error(`start_email_campaign: ${error.message}`);
    if (data === null) return { state: "not_due", ...total };
  }

  // Fuera de horario se espera. El envío simulado no molesta a nadie: hace de cuenta que ya es hora.
  const real = opts.now ?? new Date();
  const allowed = nextAllowedTime(
    real,
    property.timezone,
    policyRow ? policyFrom(policyRow) : DEFAULT_POLICY,
  );
  const now = sender.kind === "simulated" ? allowed : real;

  let health: string | null = null;
  while (now >= allowed && Date.now() - started < (opts.budgetMs ?? 45_000)) {
    let limit = 100;
    if (sender.kind === "live") {
      const { data } = await db.rpc("email_usage", {
        p_property_id: property.id,
      });
      const u = data?.[0];
      limit = Math.min(
        30,
        remainingToday({
          sentToday: u?.sent_today ?? 0,
          sendDays: u?.send_days ?? 0,
          accountToday: u?.account_today ?? 0,
        }),
      );
    }
    if (limit <= 0) break;
    const { data: batch, error } = await db.rpc("claim_email_sends", {
      p_campaign_id: campaignId,
      p_limit: limit,
    });
    if (error) throw new Error(`claim_email_sends: ${error.message}`);
    if (!batch?.length) break;
    const ctx: Context = {
      db,
      campaign,
      brand,
      sender,
      now,
      send: opts.send ?? sendEmail,
    };
    const results = await inParallel(
      batch,
      sender.kind === "live" ? LIVE_PARALLEL : SIMULATED_PARALLEL,
      async (s) => {
        try {
          return await sendOne(ctx, s);
        } catch (err) {
          // Queda tomado: a los 15 minutos se reintenta, con la misma clave para no mandar dos veces.
          Sentry.captureException(err, {
            tags: { area: "email" },
            extra: { campaignId, sendId: s.id },
          });
          return "waiting" as const;
        }
      },
    );
    for (const r of results) if (r !== "waiting") total[r]++;
    health = await pauseIfUnhealthy(db, campaignId);
    if (health) break;
  }

  const { count } = await db
    .from("email_sends")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaignId)
    .in("status", ["queued", "sending"]);
  total.pending = count ?? 0;
  if (health) return { state: "paused", why: health, ...total };
  if (total.pending > 0)
    return {
      state: "sending",
      ...total,
      ...(now < allowed ? { nextAt: allowed.toISOString() } : {}),
    };
  const { error } = await db
    .from("email_campaigns")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("id", campaignId)
    .eq("status", "sending");
  if (error) throw new Error(`email_campaigns: ${error.message}`);
  return { state: "done", ...total };
}

/** Todas las campañas que tienen algo para mandar. La falla de una no frena a las demás. */
export async function runDueCampaigns(
  raw: Db,
  now = new Date(),
): Promise<{ id: string; state: string }[]> {
  const { data } = await strictReads(raw)
    .from("email_campaigns")
    .select("id")
    .or(
      `status.eq.sending,and(status.eq.scheduled,scheduled_at.lte.${now.toISOString()})`,
    )
    .order("scheduled_at")
    .limit(50);
  const out: { id: string; state: string }[] = [];
  for (const c of data ?? []) {
    try {
      out.push({
        id: c.id,
        state: (await runCampaign(raw, c.id, { now })).state,
      });
    } catch (err) {
      Sentry.captureException(err, {
        tags: { area: "email" },
        extra: { campaignId: c.id },
      });
      out.push({ id: c.id, state: "failed" });
    }
  }
  return out;
}
