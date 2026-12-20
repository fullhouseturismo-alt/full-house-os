// Contacto y viaje: qué le llegó a cada huésped en los últimos 30 días, por qué canal, qué frenó el
// motor y por qué, cuánto costó WhatsApp en el mes, qué reservas llegaron después y quiénes recibieron
// más de la cuenta (presión de contacto).
import type { Metadata } from "next";
import { Bell } from "lucide-react";
import Link from "next/link";
import { Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader } from "@/components/panel/page-header";
import {
  REJECT_REASON_TEXT,
  type ContactChannel,
  type ContactSource,
  type RejectReason,
} from "@/domain/contact";
import { formatDateTime } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { getPanelContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Stat } from "../email/parts";
import {
  CHANNEL_LABEL,
  CONTACT_TABS,
  loadContactPanel,
  SEND_REASON,
  SOURCE_LABEL,
} from "./data";

export const metadata: Metadata = { title: "Contacto y viaje" };

const DAYS = 30;

const reasonText = (r: string | null) =>
  (r && (REJECT_REASON_TEXT[r as RejectReason] ?? SEND_REASON[r])) ??
  "Sin motivo anotado";
const channelText = (c: string | null) =>
  (c && CHANNEL_LABEL[c as ContactChannel]) ?? "Sin canal";
const sourceText = (s: string) => SOURCE_LABEL[s as ContactSource] ?? s;

export default async function ContactPage() {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return (
      <EmptyState
        icon={<Bell />}
        title="Contacto y viaje"
        description="Elegí un alojamiento para ver a quién se le escribió y por qué."
      />
    );
  const db = await createClient();
  const d = await loadContactPanel(db, current.id, DAYS);

  const sent = d.by_week.reduce((s, r) => s + r.n, 0);
  const rejected = d.reasons
    .filter((r) => r.decision === "rejected")
    .reduce((s, r) => s + r.n, 0);
  const weeks = [...new Set(d.by_week.map((r) => r.week))].sort();
  const channels = [...new Set(d.by_week.map((r) => r.channel))];
  const cell = (w: string, c: string) =>
    d.by_week.find((r) => r.week === w && r.channel === c)?.n ?? 0;
  const bookings = d.bookings.reduce((s, r) => s + r.n, 0);
  const revenue = d.bookings.reduce((s, r) => s + (r.revenue_cents ?? 0), 0);
  const unsubs = (d.unsubscribes ?? []).reduce((s, r) => s + r.n, 0);
  const unsubRate = d.emails_sent ? unsubs / d.emails_sent : 0;
  const usd = (micros: number) =>
    `US$ ${(micros / 1_000_000).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const demo = current.isDemo;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Contacto y viaje"
        description="Cada mensaje de venta pasa por el motor: elige el canal más barato que sirve y frena lo que sería de más."
      />
      <Tabs items={CONTACT_TABS} current="/contacto" />
      {demo && (
        <p className="text-xs text-muted-foreground" data-testid="demo-note">
          Datos de demostración. Ningún huésped recibe estos mensajes.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label={`Mensajes enviados (${DAYS} días)`}
          value={String(sent)}
          confidence="verified"
          testId="enviados"
        />
        <Stat
          label="Frenados por el motor"
          value={String(rejected)}
          confidence="verified"
          note="Por tope, silencio, permiso o valor."
          testId="frenados"
        />
        <Stat
          label="WhatsApp pago este mes"
          value={usd(d.whatsapp_cost_micros)}
          confidence="proxy"
          note={`${d.whatsapp_paid} mensajes pagos. Precio de lista de Meta.`}
          testId="costo-whatsapp"
        />
        <Stat
          label="Reservas después de un contacto"
          value={String(bookings)}
          confidence={demo ? "hypothesis" : "proxy"}
          note={
            bookings
              ? `${formatMoney(revenue, current.currency)} en total. Hasta 14 días después.`
              : "Hasta 14 días después de un mensaje."
          }
          testId="reservas"
        />
      </div>

      <Section title="Mensajes por canal y semana" testId="por-canal">
        {weeks.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Todavía no salió ningún mensaje en los últimos {DAYS} días.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className={`w-full text-sm ${channels.length > 3 ? "min-w-[36rem]" : ""}`}>
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1.5 pr-3 font-normal">Semana del</th>
                  {channels.map((c) => (
                    <th key={c} className="py-1.5 pr-3 text-right font-normal">
                      {channelText(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {weeks.map((w) => (
                  <tr key={w} className="border-t border-border">
                    <td className="py-1.5 pr-3">
                      {w.slice(8, 10)}/{w.slice(5, 7)}
                    </td>
                    {channels.map((c) => (
                      <td
                        key={c}
                        className="py-1.5 pr-3 text-right tabular-nums"
                      >
                        {cell(w, c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Qué frenó el motor y por qué" testId="motivos">
          {d.reasons.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nada frenado.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {d.reasons.map((r) => (
                <li
                  key={`${r.decision}-${r.reason}`}
                  className="flex items-start justify-between gap-3 py-2"
                >
                  <span>
                    {reasonText(r.reason)}
                    {r.decision === "cancelled" && (
                      <span className="text-muted-foreground">
                        {" "}
                        (cancelado antes de salir)
                      </span>
                    )}
                  </span>
                  <span className="tabular-nums">{r.n}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Pedidos por origen" testId="por-origen">
          {d.by_source.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin pedidos.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {d.by_source.map((s) => (
                <li key={s.source} className="py-2">
                  <p className="font-medium">{sourceText(s.source)}</p>
                  <p className="text-muted-foreground">
                    {s.sent} enviados · {s.scheduled} programados · {s.rejected}{" "}
                    frenados
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section
          title="Reservas por origen"
          testId="reservas-origen"
          aside={<ConfidenceBadge level={demo ? "hypothesis" : "proxy"} />}
        >
          {d.bookings.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Ninguna reserva llegó dentro de los 14 días después de un mensaje.
            </p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {d.bookings.map((b) => (
                <li
                  key={`${b.source}-${b.channel}`}
                  className="flex items-start justify-between gap-3 py-2"
                >
                  <span>
                    {sourceText(b.source)}{" "}
                    <span className="text-muted-foreground">
                      por {channelText(b.channel).toLowerCase()}
                    </span>
                  </span>
                  <span className="tabular-nums">
                    {b.n} ·{" "}
                    {formatMoney(b.revenue_cents ?? 0, current.currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            Se une por ser la misma persona y se cuenta para el último mensaje
            antes de reservar.
          </p>
        </Section>

        <Section
          title="Bajas"
          testId="bajas"
          aside={<ConfidenceBadge level="verified" />}
        >
          <p className="text-sm">
            {unsubs === 0
              ? "Nadie pidió la baja en los últimos 30 días."
              : `${unsubs} ${unsubs === 1 ? "persona pidió" : "personas pidieron"} la baja (${(unsubRate * 100).toLocaleString("es-AR", { maximumFractionDigits: 2 })}% de los emails enviados).`}
          </p>
          {unsubRate > 0.005 && (
            <p
              className="mt-2 text-sm font-medium text-destructive"
              data-testid="alerta-bajas"
            >
              Pasa del 0,5%: conviene escribir menos o a menos gente.
            </p>
          )}
        </Section>
      </div>

      <Section
        title="Quiénes recibieron más"
        testId="presion"
        aside={
          <span className="text-xs text-muted-foreground">
            Presión máxima: {d.pressure_threshold}
          </span>
        }
      >
        {d.pressure.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nadie recibió mensajes de venta en los últimos 30 días.
          </p>
        ) : (
          <>
            <p className="mb-2 text-sm text-muted-foreground">
              {d.over_threshold === 0
                ? "Nadie llegó a la presión máxima: el motor no tuvo que esperar."
                : `${d.over_threshold} ${d.over_threshold === 1 ? "huésped llegó" : "huéspedes llegaron"} a la presión máxima: el motor espera antes de escribirles.`}
            </p>
            <ul className="divide-y divide-border text-sm">
              {d.pressure.map((g) => (
                <li
                  key={g.guest_id}
                  className="flex items-start justify-between gap-3 py-2"
                >
                  <Link
                    href={`/huespedes/${g.guest_id}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {g.name || "Sin nombre"}
                  </Link>
                  <span className="text-right tabular-nums">
                    {g.pressure}
                    {g.last && (
                      <span className="block text-xs text-muted-foreground">
                        último {formatDateTime(g.last)}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          Suma los mensajes de venta del mes (el WhatsApp pesa más que el email
          y los de esta semana cuentan doble) y resta las respuestas.
        </p>
      </Section>
    </div>
  );
}
