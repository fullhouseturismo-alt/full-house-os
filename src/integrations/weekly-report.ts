// Informe semanal de un alojamiento: junta los números de la última semana completa, lo redacta, lo
// guarda en el panel y avisa por email y por WhatsApp al encargado (plantilla utility con el link). Uno
// por semana: si se vuelve a generar, se reemplaza y no se manda otra vez.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Transport } from "@/ai/client";
import { writeReport } from "@/ai/report/write";
import { loadAlerts } from "@/domain/alerts/load";
import { addDays } from "@/domain/booking/stay";
import { OutlookData, PanelData } from "@/domain/revenue/panel";
import {
  buildReportFacts,
  lastWeek,
  type ReportFacts,
  type ReportText,
} from "@/domain/revenue/report";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import { formatDate, toLocalDateString } from "@/lib/dates";
import type { Database, Json } from "@/lib/supabase/database.types";
import { appUrl } from "./mercadopago";
import { notifyManager } from "./notify-manager";
import { sendEmail } from "./resend";

type Db = SupabaseClient<Database>;

/** Emails que reciben el informe: settings.weekly_report.emails. */
export function reportEmails(settings: unknown): string[] {
  const s = z
    .looseObject({
      weekly_report: z.looseObject({ emails: z.array(z.email()).max(5) }),
    })
    .safeParse(settings);
  return s.success ? s.data.weekly_report.emails : [];
}

export const periodText = (from: string, to: string) =>
  `del ${formatDate(from, "UTC")} al ${formatDate(to, "UTC")}`;

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const LABEL = {
  verified: "VERIFICADO",
  proxy: "PROXY",
  hypothesis: "HIPÓTESIS",
};

export function reportHtml(o: {
  hotel: string;
  period: string;
  text: ReportText;
  facts: ReportFacts;
  url: string;
  isDemo: boolean;
}): string {
  const rows = o.facts.facts
    .filter((f) => f.audience === "owner")
    .map(
      (f) =>
        `<tr><td style="padding:8px 0;border-top:1px solid #e7e5e4">${esc(f.label)}<br><span style="font-size:11px;color:#57534e">${LABEL[f.confidence]}</span></td><td style="padding:8px 0;border-top:1px solid #e7e5e4;text-align:right"><b>${esc(f.value)}</b>${f.before ? `<br><span style="font-size:12px;color:#57534e">antes ${esc(f.before)}</span>` : ""}</td></tr>`,
    )
    .join("");
  const list = (items: string[]) =>
    `<ul style="padding-left:20px;margin:0 0 16px">${items.map((i) => `<li style="margin-bottom:8px">${esc(i)}</li>`).join("")}</ul>`;
  return `<!doctype html><html lang="es-AR"><body style="margin:0;background:#f5f5f4;font-family:Arial,sans-serif;color:#1c1917"><div style="max-width:600px;margin:0 auto;background:#fff;padding:24px;font-size:16px;line-height:1.5"><p style="margin:0;font-size:13px;color:#57534e">${esc(o.hotel)}, semana ${esc(o.period)}${o.isDemo ? " (datos de demostración)" : ""}</p><h1 style="font-size:22px;margin:4px 0 16px">${esc(o.text.title)}</h1><p style="margin:0 0 16px">${esc(o.text.summary)}</p><table style="width:100%;border-collapse:collapse;margin:0 0 20px">${rows}</table>${list(o.text.points)}${o.text.todo.length ? `<h2 style="font-size:17px;margin:0 0 8px">Para hacer esta semana</h2>${list(o.text.todo)}` : ""}<p style="margin:24px 0 0"><a href="${esc(o.url)}" style="background:#c2410c;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">Ver el informe completo</a></p></div></body></html>`;
}

/**
 * Día desde el que se cuenta la última semana. La demo no recibe consultas nuevas: usa su último día con
 * movimiento, así el informe tiene algo para contar.
 */
async function reportDay(
  db: Db,
  p: { id: string; timezone: string; is_demo: boolean },
  now: Date,
): Promise<string> {
  const today = toLocalDateString(now, p.timezone);
  if (!p.is_demo) return today;
  const { data, error } = await db
    .from("conversations")
    .select("created_at")
    .eq("property_id", p.id)
    .lte("created_at", now.toISOString())
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`consultas: ${error.message}`);
  const last = data[0]
    ? toLocalDateString(data[0].created_at, p.timezone)
    : null;
  return last && last < today ? last : today;
}

export async function generateWeeklyReport(
  db: Db,
  propertyId: string,
  opts: { now?: Date; transport?: Transport; deliver?: boolean } = {},
): Promise<{ id: string; writtenBy: "ai" | "template"; sent: boolean }> {
  const now = opts.now ?? new Date();
  const { data: p, error } = await db
    .from("properties")
    .select("id, org_id, name, timezone, settings, is_demo")
    .eq("id", propertyId)
    .single();
  if (error) throw new Error(`alojamiento: ${error.message}`);
  const { from, to } = lastWeek(await reportDay(db, p, now));
  const panel = async (a: string, b: string) => {
    const r = await db.rpc("revenue_panel", {
      p_property_id: p.id,
      p_from: a,
      p_to: b,
    });
    if (r.error) throw new Error(`números: ${r.error.message}`);
    return PanelData.parse(r.data);
  };
  const waiting = (table: "gap_fill_proposals" | "rate_suggestions") =>
    db
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("property_id", p.id)
      .eq("status", "proposed");
  const [current, before, outlook, alerts, weak, rates] = await Promise.all([
    panel(from, to),
    panel(addDays(from, -7), addDays(to, -7)),
    db.rpc("revenue_outlook", { p_property_id: p.id }),
    loadAlerts(db, p.id, now),
    waiting("gap_fill_proposals"),
    waiting("rate_suggestions"),
  ]);
  const failed = outlook.error ?? weak.error ?? rates.error;
  if (failed) throw new Error(`números: ${failed.message}`);
  const facts = buildReportFacts({
    now: current,
    before,
    outlook: OutlookData.parse(outlook.data),
    alerts: alerts.active,
    weakDates: weak.count ?? 0,
    rateSuggestions: rates.count ?? 0,
  });
  const period = periodText(from, to);
  const text = await writeReport(
    { db, orgId: p.org_id, propertyId: p.id, transport: opts.transport },
    { name: p.name, period, facts },
  );
  const { data: saved, error: notSaved } = await db
    .from("reports")
    .upsert(
      {
        org_id: p.org_id,
        property_id: p.id,
        period_from: from,
        period_to: to,
        facts: facts as unknown as NonNullable<Json>,
        owner_text: text.owner as unknown as NonNullable<Json>,
        technical_text: text.technical as unknown as NonNullable<Json>,
        written_by: text.writtenBy,
        is_demo: p.is_demo,
      },
      { onConflict: "property_id,period_from" },
    )
    .select("id, sent_at")
    .single();
  if (notSaved) throw new Error(`informe: ${notSaved.message}`);
  if (saved.sent_at || opts.deliver === false)
    return { id: saved.id, writtenBy: text.writtenBy, sent: false };

  const url = `${appUrl()}/informes?informe=${saved.id}`;
  const to_ = reportEmails(p.settings);
  // Los datos de demostración no mandan emails de verdad.
  const email = !to_.length
    ? "no_address"
    : p.is_demo
      ? "simulated"
      : (
          await sendEmail({
            to: to_,
            subject: `${p.name}: ${text.owner.title}`,
            html: reportHtml({
              hotel: p.name,
              period,
              text: text.owner,
              facts,
              url,
              isDemo: p.is_demo,
            }),
            text: [
              text.owner.summary,
              ...text.owner.points,
              ...text.owner.todo,
              url,
            ].join("\n\n"),
            idempotencyKey: `informe-${saved.id}`,
          })
        ).status;
  const phone = botSettingsFrom(p.settings).manager_phone;
  const whatsapp = !phone
    ? "no_phone"
    : (
          await notifyManager(db, {
            orgId: p.org_id,
            propertyId: p.id,
            conversationId: null,
            guestId: null,
            kind: "report",
            managerPhone: phone,
            text: `Ya está el informe de la semana ${period} de ${p.name}: ${url}`,
          })
        ).sent
      ? "sent"
      : "simulated";
  const { error: notMarked } = await db
    .from("reports")
    .update({
      email_status: email,
      whatsapp_status: whatsapp,
      // Si el email falló, la próxima vez que se genere se vuelve a intentar.
      sent_at: email === "failed" ? null : now.toISOString(),
    })
    .eq("id", saved.id);
  if (notMarked) throw new Error(`informe: ${notMarked.message}`);
  return { id: saved.id, writtenBy: text.writtenBy, sent: true };
}
