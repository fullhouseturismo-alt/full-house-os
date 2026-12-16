// Email transaccional con Resend (API REST). Con RESEND_MODE distinto de "live" no sale nada: se
// informa "simulado". La clave de idempotencia evita mandar dos veces el mismo email en 24 horas.
export type EmailResult = { status: "sent"; id: string } | { status: "simulated" } | { status: "failed"; error: string; retry?: boolean };

/** true si los emails no salen de verdad (sin dominio verificado o sin clave). */
export function isEmailSimulated(): boolean {
  return process.env.RESEND_MODE !== "live" || !process.env.RESEND_API_KEY || !process.env.RESEND_FROM;
}

/** true si la cuenta puede mandar de verdad (la dirección de cada hotel sale de su dominio). */
export const isResendLive = () =>
  process.env.RESEND_MODE === "live" && !!process.env.RESEND_API_KEY;

export async function sendEmail(e: {
  to: string[];
  subject: string;
  html: string;
  idempotencyKey: string;
  text?: string;
  /** Dirección del hotel; sin ella sale desde la de Full House. */
  from?: string;
  headers?: Record<string, string>;
  tags?: { name: string; value: string }[];
}): Promise<EmailResult> {
  const key = process.env.RESEND_API_KEY;
  const from = e.from ?? process.env.RESEND_FROM;
  if (process.env.RESEND_MODE !== "live" || !key || !from) return { status: "simulated" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": e.idempotencyKey },
      body: JSON.stringify({ from, to: e.to, subject: e.subject, html: e.html, text: e.text, headers: e.headers, tags: e.tags }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok || !body.id) return { status: "failed", error: body.message ?? `Resend respondió ${res.status}`, retry: res.status === 429 || res.status >= 500 };
    return { status: "sent", id: body.id };
  } catch (err) {
    return { status: "failed", error: err instanceof Error ? err.message : "Error de red", retry: true };
  }
}
