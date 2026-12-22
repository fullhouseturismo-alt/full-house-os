// Informe semanal: los números los arma este archivo desde los paneles, ya escritos como texto y con su
// etiqueta. La IA solo los cuenta: si en su texto aparece un número que no está acá, se descarta y sale
// la versión armada con la plantilla.
import { z } from "zod";
import type { Alert } from "@/domain/alerts/rules";
import type { Confidence } from "@/components/metrics/confidence-badge";
import { formatMoney } from "@/lib/money";
import { addDays } from "@/domain/booking/stay";
import {
  cashWindows,
  kpisOf,
  waitText,
  type OutlookData,
  type PanelData,
} from "./panel";

const confidence = z.enum(["verified", "proxy", "hypothesis"]);
export const ReportFacts = z.object({
  facts: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      value: z.string(),
      before: z.string().nullable(),
      confidence,
      /** owner: va en las dos versiones; technical: solo en la técnica. */
      audience: z.enum(["owner", "technical"]),
    }),
  ),
  notes: z.array(z.string()),
});
export type ReportFacts = z.infer<typeof ReportFacts>;

export const ReportText = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  points: z.array(z.string().min(1)).min(1).max(6),
  todo: z.array(z.string().min(1)).max(4),
});
export type ReportText = z.infer<typeof ReportText>;

/** Última semana completa, de lunes a domingo. */
export function lastWeek(today: string): { from: string; to: string } {
  const day = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addDays(today, -day - 7);
  return { from: monday, to: addDays(monday, 6) };
}

const pct = (v: number | null) =>
  v === null ? null : `${Math.round(v * 100)}%`;

export function buildReportFacts(o: {
  now: PanelData;
  before: PanelData;
  outlook: OutlookData;
  alerts: readonly Alert[];
  /** Fechas flojas con propuesta y sugerencias de tarifa que esperan decisión. */
  weakDates: number;
  rateSuggestions: number;
}): ReportFacts {
  const c = o.now.currency;
  const money = (v: number | null) =>
    v === null ? null : formatMoney(v, c, { cents: "never" });
  const a = kpisOf(o.now);
  const b = kpisOf(o.before);
  const facts: ReportFacts["facts"] = [];
  const add = (
    audience: "owner" | "technical",
    key: string,
    label: string,
    value: string | null,
    before: string | null,
    level: Confidence = "verified",
  ) => {
    if (value !== null)
      facts.push({ key, label, value, before, confidence: level, audience });
  };
  const owner = add.bind(null, "owner");
  const tech = add.bind(null, "technical");
  owner("occupancy", "Ocupación", pct(a.occupancy), pct(b.occupancy));
  owner("revenue", "Facturación", money(a.revenueCents), money(b.revenueCents));
  owner(
    "inquiries",
    "Consultas nuevas",
    String(o.now.funnel.inquiries),
    String(o.before.funnel.inquiries),
  );
  owner(
    "assistant",
    "Señas que cerró el asistente",
    String(o.now.assistant.count),
    String(o.before.assistant.count),
    o.now.assistant.confidence,
  );
  if (o.now.assistant.count > 0)
    owner(
      "assistant_money",
      "Plata de esas señas",
      money(o.now.assistant.deposits),
      money(o.before.assistant.deposits),
      o.now.assistant.confidence,
    );
  owner(
    "avoided",
    "Comisiones que no pagaste",
    money(a.avoided.value),
    money(b.avoided.value),
    a.avoided.confidence,
  );
  for (const w of cashWindows(o.outlook.cash).slice(0, 1))
    owner(
      "cash_30",
      "Por cobrar en los próximos 30 días",
      money(w.dueCents),
      null,
      "proxy",
    );
  tech(
    "adr",
    "Tarifa promedio por noche (ADR)",
    money(a.adrCents),
    money(b.adrCents),
  );
  tech(
    "revpar",
    "Ingreso por unidad disponible (RevPAR)",
    money(a.revparCents),
    money(b.revparCents),
  );
  tech(
    "trevpar",
    "Ingreso total por unidad disponible (TRevPAR)",
    money(a.trevparCents),
    money(b.trevparCents),
  );
  tech("direct", "Reservas directas", pct(a.directShare), pct(b.directShare));
  tech(
    "commission",
    "Comisiones de portales",
    money(a.commission.value),
    money(b.commission.value),
    a.commission.confidence,
  );
  tech(
    "quotes",
    "Consultas calificadas que recibieron cotización",
    pct(a.quoteRate),
    pct(b.quoteRate),
  );
  tech(
    "deposits",
    "Cotizaciones que terminaron en seña",
    pct(a.depositRate),
    pct(b.depositRate),
  );
  tech(
    "response",
    "Primera respuesta (la mitad tardó menos que esto)",
    o.now.response.median === null ? null : waitText(o.now.response.median),
    o.before.response.median === null
      ? null
      : waitText(o.before.response.median),
  );
  const bought = (d: PanelData) => {
    const stays = d.extras.reduce((t, e) => t + e.stays, 0);
    return stays
      ? `${d.extras.reduce((t, e) => t + e.with_extras, 0)} de ${stays}`
      : null;
  };
  tech(
    "extras",
    "Estadías que compraron algún extra",
    bought(o.now),
    bought(o.before),
  );
  tech(
    "ad_spend",
    "Gasto en pauta",
    money(o.now.stay.ad_spend),
    money(o.before.stay.ad_spend),
  );
  tech(
    "pickup",
    "Reservas nuevas en 7 días",
    String(o.outlook.pickup.reservations),
    null,
  );

  const notes = o.alerts.slice(0, 5).map((x) => `${x.title}. ${x.text}`);
  if (o.weakDates > 0)
    notes.push(
      o.weakDates === 1
        ? "Hay 1 tramo de fechas flojas con una campaña lista para aprobar (Contacto y viaje, Fechas flojas)."
        : `Hay ${o.weakDates} tramos de fechas flojas con una campaña lista para aprobar (Contacto y viaje, Fechas flojas).`,
    );
  if (o.rateSuggestions > 0)
    notes.push(
      o.rateSuggestions === 1
        ? "Hay 1 sugerencia para subir una tarifa esperando tu decisión (Revenue y finanzas, Sugerencias)."
        : `Hay ${o.rateSuggestions} sugerencias para subir tarifas esperando tu decisión (Revenue y finanzas, Sugerencias).`,
    );
  return { facts, notes };
}

const numbers = (t: string) =>
  [...t.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0]);

/** Números del texto que no están en los datos. Vacío: el texto no inventó nada. */
export function inventedNumbers(
  texts: readonly string[],
  f: ReportFacts,
  period: string,
): string[] {
  const known = new Set(
    numbers(
      [
        period,
        ...f.notes,
        ...f.facts.flatMap((x) => [x.label, x.value, x.before ?? ""]),
      ].join(" "),
    ),
  );
  return numbers(texts.join(" ")).filter((x) => !known.has(x));
}

/** Versión sin IA: los mismos datos en oraciones fijas. */
export function templateReport(
  f: ReportFacts,
  audience: "owner" | "technical",
  period: string,
): ReportText {
  const list = f.facts.filter(
    (x) => audience === "technical" || x.audience === "owner",
  );
  const line = (x: ReportFacts["facts"][number]) =>
    `${x.label}: ${x.value}${x.before ? ` (la semana anterior, ${x.before})` : ""}.`;
  const lead = list.filter((x) => x.key === "occupancy" || x.key === "revenue");
  const rest = (
    audience === "technical"
      ? list.filter((x) => x.audience === "technical")
      : list
  ).filter((x) => !lead.includes(x));
  return {
    title: `Semana ${period}`,
    summary:
      lead.map(line).join(" ") || "Esta semana no hubo movimiento para contar.",
    points: rest
      .slice(0, 6)
      .map(line)
      .concat(rest.length ? [] : ["Sin más datos esta semana."]),
    todo: f.notes.slice(0, 4),
  };
}
