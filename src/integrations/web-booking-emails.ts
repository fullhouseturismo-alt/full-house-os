// Emails de la web de reservas (confirmación, seña sin lugar y recordatorio) con la marca y el idioma
// que corresponde. Salen por Resend; sin dominio verificado quedan simulados y anotados como evento.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { bookingEngineSettings, langFrom, readableOn } from "@/domain/booking-engine/settings";
import { dayText, HTML_LANG, moneyText, TEXTS } from "@/domain/booking-engine/texts";
import { track } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";
import { appUrl } from "./mercadopago";
import { sendEmail, type EmailResult } from "./resend";

type Db = SupabaseClient<Database>;
export type BookingEmailKind = "confirmed" | "no_room" | "reminder";

const Items = z.looseObject({
  unit_type: z.string().catch(""),
  check_in: z.string(),
  check_out: z.string(),
  contact: z.object({ email: z.email(), first_name: z.string().catch("") }),
});

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Arma y manda el email. Devuelve también el texto, para mostrarlo en el panel. */
export async function sendBookingEmail(
  db: Db,
  quoteId: string,
  kind: BookingEmailKind,
  opts: { amountCents?: number; guestLink?: string | null } = {},
): Promise<EmailResult & { text: string }> {
  const { data: q } = await db
    .from("quotes")
    .select("id, org_id, property_id, guest_id, language, currency, deposit_cents, items, properties(name, slug, settings)")
    .eq("id", quoteId)
    .maybeSingle();
  const items = Items.safeParse(q?.items);
  if (!q?.properties || !items.success)
    return { status: "failed", error: "La reserva no tiene email de contacto", text: "" };
  const lang = langFrom(q.language);
  const t = TEXTS[lang];
  const engine = bookingEngineSettings(q.properties.settings);
  const hotel = q.properties.name;
  const d = items.data;
  const amount = moneyText(lang, opts.amountCents ?? Number(q.deposit_cents), q.currency === "USD" ? "USD" : "ARS");
  const page = `${appUrl()}/r/${q.properties.slug}/reserva/${q.id}`;
  const stay = `${d.unit_type}: ${dayText(lang, d.check_in)} - ${dayText(lang, d.check_out)}`;

  const content = {
    confirmed: {
      subject: t.mail.confirmedSubject(hotel),
      lines: [t.mail.confirmed(hotel, amount), stay],
      button: { label: t.checkinButton, url: opts.guestLink ?? page },
      foot: "",
      stop: false,
    },
    no_room: {
      subject: t.mail.noRoomSubject(hotel),
      lines: [`${t.noRoomTitle}.`, t.noRoomText(amount), stay],
      button: null,
      foot: "",
      stop: false,
    },
    reminder: {
      subject: t.mail.reminderSubject(hotel),
      lines: [t.mail.reminder, stay],
      button: { label: t.mail.reminderButton, url: page },
      foot: t.mail.reminderFoot,
      stop: true,
    },
  }[kind];
  const lines = [t.mail.hi(d.contact.first_name), ...content.lines];
  const html = `<!doctype html><html lang="${HTML_LANG[lang]}"><body style="margin:0;background:#f5f5f4;font-family:Arial,sans-serif;color:#1c1917"><div style="max-width:600px;margin:0 auto;background:#ffffff"><div style="background:${engine.color};color:${readableOn(engine.color)};padding:20px 24px;font-size:20px;font-weight:bold">${esc(hotel)}</div><div style="padding:24px;font-size:16px;line-height:1.5">${lines.map((l) => `<p style="margin:0 0 16px">${esc(l)}</p>`).join("")}${content.button ? `<p style="margin:24px 0"><a href="${esc(content.button.url)}" style="background:${engine.color};color:${readableOn(engine.color)};padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">${esc(content.button.label)}</a></p>` : ""}${content.foot ? `<p style="margin:0;font-size:13px;color:#57534e">${esc(content.foot)}</p>` : ""}${content.stop ? `<p style="margin:8px 0 0;font-size:13px"><a href="${esc(page)}?baja=1" style="color:#57534e">${esc(t.mail.stop)}</a></p>` : ""}</div></div></body></html>`;

  const result = await sendEmail({
    to: [d.contact.email],
    subject: content.subject,
    html,
    idempotencyKey: `web-${kind}-${q.id}`,
  });
  if (result.status !== "failed")
    await track(db, {
      orgId: q.org_id,
      propertyId: q.property_id,
      guestId: q.guest_id,
      name: "email_sent",
      dedupKey: `email:web-${kind}:${q.id}`,
      source: "system",
      channel: "email",
      confidence: result.status === "sent" ? "verified" : "hypothesis",
      properties: { quote_id: q.id, kind: `web_${kind}`, simulated: result.status === "simulated" },
    });
  return {
    ...result,
    text: [content.subject, ...lines, content.button ? `${content.button.label}: ${content.button.url}` : "", content.foot]
      .filter(Boolean)
      .join("\n"),
  };
}
