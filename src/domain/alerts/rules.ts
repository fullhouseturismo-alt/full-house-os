// Centro de avisos: qué se fue de rango en el alojamiento y dónde se resuelve. Lógica pura: recibe los
// números ya leídos y devuelve los avisos con su etiqueta de confianza. Un aviso desaparece solo cuando
// el número vuelve a su lugar.
import type { Database } from "@/lib/supabase/database.types";

type Confidence = Database["public"]["Enums"]["confidence"];

export type AlertKind =
  | "ads_cost"
  | "ad_fatigue"
  | "ad_rule"
  | "response"
  | "pulse"
  | "payment"
  | "budget"
  | "channel"
  | "booking_price";

export type Alert = {
  /** Identifica el aviso para silenciarlo o no repetirlo. */
  key: string;
  kind: AlertKind;
  severity: "high" | "medium";
  title: string;
  text: string;
  action: { label: string; href: string };
  confidence: Confidence;
};

export const ALERT_LABEL: Record<AlertKind, string> = {
  ads_cost: "Pauta",
  ad_fatigue: "Pauta",
  ad_rule: "Pauta",
  response: "Consultas",
  pulse: "Huéspedes",
  payment: "Cobros",
  budget: "Presupuesto",
  channel: "Canales",
  booking_price: "Tarifas",
};

/** Costo de una semana contra el de las cuatro anteriores. */
export const COST_JUMP = 1.5;
const MIN_BEFORE = 8;
/** Espera de una consulta sin responder y mediana de la semana a partir de las que se avisa. */
export const WAITING_MINUTES = 60;
export const SLOW_MEDIAN_SECONDS = 15 * 60;
const MIN_ANSWERED = 5;

export type AdCost = {
  accountId: string;
  name: string;
  currency: "ARS" | "USD";
  recent: { spendCents: number; qualified: number };
  before: { spendCents: number; qualified: number };
  confidence: Confidence;
};

export type AlertFacts = {
  ads: AdCost[];
  tiredAds: { id: string; name: string }[];
  /** Reglas activas (no en modo prueba) que se cumplieron en el último día. */
  adRules: { id: string; name: string; targets: string[]; failed: boolean }[];
  waiting: number;
  response: { answered: number; medianSeconds: number | null };
  lowPulses: number;
  unpaidLinks: number;
  budgets: {
    kind: "ai" | "whatsapp";
    used: number;
    limit: number;
    alertPct: number;
  }[];
  channels: {
    id: string;
    name: string;
    level: "warning" | "error";
    text: string;
  }[];
  /** Fechas en las que 2 o más huéspedes mostraron un precio más bajo en Booking (to: la salida). */
  bookingCheaper: { from: string; to: string; guests: number }[];
};

const n = (count: number, one: string, many: string) =>
  count === 1 ? one : many.replace("#", String(count));
const dayMonth = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${d}/${m}`;
};
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function alertsFrom(
  f: AlertFacts,
  money: (cents: number, currency: "ARS" | "USD") => string,
): Alert[] {
  const out: Alert[] = [];
  for (const c of f.channels)
    out.push({
      key: `channel:${c.id}`,
      kind: "channel",
      severity: c.level === "error" ? "high" : "medium",
      title:
        c.level === "error"
          ? `${c.name} dejó de sincronizar`
          : `Revisá la conexión con ${c.name}`,
      text: c.text,
      action: { label: "Ver canales", href: "/canales" },
      confidence: "verified",
    });
  if (f.waiting > 0)
    out.push({
      key: "response:waiting",
      kind: "response",
      severity: "high",
      title: n(
        f.waiting,
        "1 consulta espera respuesta",
        "# consultas esperan respuesta",
      ),
      text: `Hace más de ${WAITING_MINUTES} minutos que escribieron y nadie contestó.`,
      action: { label: "Ir a la bandeja", href: "/bandeja" },
      confidence: "verified",
    });
  const median = f.response.medianSeconds;
  if (
    f.response.answered >= MIN_ANSWERED &&
    median !== null &&
    median > SLOW_MEDIAN_SECONDS
  )
    out.push({
      key: "response:slow",
      kind: "response",
      severity: "medium",
      title: "Están tardando en contestar",
      text: `Esta semana, la mitad de las consultas esperó más de ${Math.round(median / 60)} minutos la primera respuesta.`,
      action: { label: "Ir a la bandeja", href: "/bandeja" },
      confidence: "verified",
    });
  for (const b of f.bookingCheaper)
    out.push({
      key: `booking_price:${b.from}:${b.to}`,
      kind: "booking_price",
      severity: "high",
      title: `Booking está más barato que tu precio directo del ${dayMonth(b.from)} al ${dayMonth(b.to)}`,
      text: `${b.guests} huéspedes mandaron una captura con un precio más bajo para esas fechas. Revisá tus tarifas y las promos de Booking, por ejemplo si hay descuentos que se suman.`,
      action: { label: "Ver las capturas", href: "/asistente#igualaciones" },
      // El precio sale de la captura que mandó el huésped.
      confidence: "proxy",
    });
  if (f.lowPulses > 0)
    out.push({
      key: "pulse:low",
      kind: "pulse",
      severity: "high",
      title: n(
        f.lowPulses,
        "1 huésped la está pasando mal",
        "# huéspedes la pasaron mal",
      ),
      text: "Contestaron 3 o menos en el pulso de estos 7 días. Una llamada a tiempo evita una reseña mala.",
      action: { label: "Ver qué dijeron", href: "/satisfaccion/resenas" },
      confidence: "verified",
    });
  if (f.unpaidLinks > 0)
    out.push({
      key: "payment:unpaid",
      kind: "payment",
      severity: "medium",
      title: n(
        f.unpaidLinks,
        "1 link de pago sin pagar",
        "# links de pago sin pagar",
      ),
      text: "Pasaron más de 24 horas desde que se mandaron. Un mensaje puede destrabar la seña.",
      action: { label: "Ver plata en la mesa", href: "/plata-en-la-mesa" },
      confidence: "verified",
    });
  for (const a of f.ads) {
    if (a.before.qualified < MIN_BEFORE || a.before.spendCents <= 0) continue;
    const usual = a.before.spendCents / a.before.qualified;
    // Sin consultas, se avisa cuando ya se gastó lo que normalmente traía tres.
    const jumped =
      a.recent.qualified > 0
        ? a.recent.spendCents / a.recent.qualified >= usual * COST_JUMP
        : a.recent.spendCents >= usual * 3;
    if (!jumped) continue;
    out.push({
      key: `ads_cost:${a.accountId}`,
      kind: "ads_cost",
      severity: "high",
      title: "Se encareció la pauta",
      text:
        a.recent.qualified > 0
          ? `En ${a.name}, cada consulta calificada costó ${money(Math.round(a.recent.spendCents / a.recent.qualified), a.currency)} esta semana. En las cuatro anteriores costaba ${money(Math.round(usual), a.currency)}.`
          : `En ${a.name} se gastaron ${money(a.recent.spendCents, a.currency)} esta semana sin traer ninguna consulta calificada.`,
      action: { label: "Ver pauta", href: "/pauta?dias=7" },
      confidence: a.confidence,
    });
  }
  if (f.tiredAds.length > 0)
    out.push({
      key: "ad_fatigue:all",
      kind: "ad_fatigue",
      severity: "medium",
      title: n(
        f.tiredAds.length,
        "1 anuncio está gastado",
        "# anuncios están gastados",
      ),
      text: `La gente ya lo vio muchas veces y hace menos clic: ${f.tiredAds
        .slice(0, 3)
        .map((a) => a.name)
        .join(
          ", ",
        )}${f.tiredAds.length > 3 ? " y otros" : ""}. Conviene una pieza nueva.`,
      action: { label: "Ver pauta", href: "/pauta" },
      confidence: "verified",
    });
  for (const r of f.adRules)
    out.push({
      key: `ad_rule:${r.id}`,
      kind: "ad_rule",
      severity: r.failed ? "high" : "medium",
      title: r.failed
        ? `Una regla no pudo actuar: ${r.name}`
        : `Se cumplió una regla: ${r.name}`,
      text: `Fue en las últimas 24 horas, en ${r.targets.slice(0, 3).join(", ")}${r.targets.length > 3 ? " y otros" : ""}.`,
      action: { label: "Ver qué pasó", href: "/pauta/reglas" },
      confidence: "verified",
    });
  for (const b of f.budgets) {
    if (b.limit <= 0 || b.used / b.limit < b.alertPct / 100) continue;
    const full = b.used >= b.limit;
    const what = b.kind === "ai" ? "inteligencia artificial" : "WhatsApp";
    out.push({
      key: `budget:${b.kind}`,
      kind: "budget",
      severity: full ? "high" : "medium",
      title: `${full ? "Se terminó" : "Se está terminando"} el presupuesto de ${what}`,
      text: `Este mes ya se usó el ${pct(b.used / b.limit)} del tope.`,
      action: { label: "Ver costos", href: "/revenue/costos" },
      // El tope está en pesos y el gasto en dólares: la cotización es estimada.
      confidence: "proxy",
    });
  }
  return out.sort(
    (a, b) => Number(b.severity === "high") - Number(a.severity === "high"),
  );
}
