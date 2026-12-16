// Email para confirmar un alta desde la web. Es una respuesta a lo que la persona acaba de pedir, no
// marketing: no pasa por el motor de contacto.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createElement } from "react";
import { render } from "react-email";
import type { WebProperty } from "@/domain/booking-engine/property";
import { SignupEmail } from "@/emails/signup";
import type { Database } from "@/lib/supabase/database.types";
import { senderFor } from "./email-campaigns";
import { appUrl } from "./mercadopago";
import { sendEmail, type EmailResult } from "./resend";

export async function sendSignupEmail(
  db: SupabaseClient<Database>,
  p: WebProperty,
  s: { id: string; email: string; firstName: string },
): Promise<EmailResult> {
  const sender = await senderFor(db, {
    id: p.id,
    is_demo: p.isDemo,
    name: p.name,
  });
  if (sender.kind !== "live") return { status: "simulated" };
  const el = createElement(SignupEmail, {
    hotel: p.name,
    color: p.engine.color,
    firstName: s.firstName,
    link: `${appUrl()}/r/${p.slug}/novedades/${s.id}`,
  });
  return sendEmail({
    from: sender.from,
    to: [s.email],
    subject: `Confirmá tu email para recibir novedades de ${p.name}`,
    html: await render(el),
    text: await render(el, { plainText: true }),
    idempotencyKey: `alta:${s.id}`,
  });
}
