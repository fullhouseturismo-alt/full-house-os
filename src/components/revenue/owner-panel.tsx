// Panel del dueño: cinco números en pesos y sin siglas, lo que pide atención y a dónde ir. Tiene que
// entenderlo cualquiera que maneje cabañas.
import { MessageCircleQuestion } from "lucide-react";
import Link from "next/link";
import { pct } from "@/components/ads/parts";
import { ButtonLink } from "@/components/button-link";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import type { Alert } from "@/domain/alerts/rules";
import {
  cashWindows,
  kpisOf,
  monthName,
  type OutlookData,
  type PanelData,
} from "@/domain/revenue/panel";
import { Big, cash } from "./parts";

export function OwnerPanel({
  month,
  now,
  before,
  outlook,
  alerts,
}: {
  month: string;
  now: PanelData;
  before: PanelData;
  outlook: OutlookData;
  alerts: Alert[];
}) {
  const k = kpisOf(now);
  const b = kpisOf(before);
  const money = (v: number | null) => cash(v, now.currency);
  const windows = cashWindows(outlook.cash);
  const name = monthName(month).split(" ")[0]!;
  return (
    <div className="space-y-6" data-testid="panel-dueno">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Big
          label={`Qué tan lleno está ${name}`}
          value={pct(k.occupancy)}
          confidence="verified"
          testId="d-ocupacion"
        >
          {k.nights} noches vendidas de {now.stay.available}. El mes pasado
          cerró en {pct(b.occupancy)}.
        </Big>
        <Big
          label={`Facturación de ${name}`}
          value={money(k.revenueCents)}
          confidence="verified"
          testId="d-facturacion"
        >
          Las noches del mes, con lo ya reservado. El mes pasado fueron{" "}
          {money(b.revenueCents)}.
        </Big>
        <Big
          label="Te queda por cobrar"
          value={money(windows[0]!.dueCents)}
          confidence="proxy"
          testId="d-caja"
        >
          De los que llegan en los próximos 30 días.
          <span className="mt-1 block">
            En 60 días, {money(windows[1]!.dueCents)}. En 90 días,{" "}
            {money(windows[2]!.dueCents)}.
          </span>
        </Big>
        <Big
          label="Comisiones que no pagaste"
          value={money(k.avoided.value)}
          confidence={k.avoided.confidence}
          testId="d-ahorro"
        >
          Por {now.avoided.reservations}{" "}
          {now.avoided.reservations === 1 ? "reserva" : "reservas"} de {name}{" "}
          que entraron directo y no por un portal.
        </Big>
        <Big
          label="Señas que cerró el asistente"
          value={String(now.assistant.count)}
          confidence={now.assistant.confidence}
          testId="d-asistente"
        >
          {now.assistant.count > 0
            ? `En ${name}, por ${money(now.assistant.deposits)}. Esas reservas suman ${money(now.assistant.total)}.`
            : `En ${name} todavía no cerró ninguna. El mes pasado fueron ${before.assistant.count}.`}
        </Big>
        <Link
          href="/copiloto"
          className="flex flex-col justify-between gap-4 rounded-xl border border-dashed border-border p-4 hover:bg-muted sm:p-5"
        >
          <MessageCircleQuestion className="size-6 text-brand" aria-hidden />
          <span>
            <span className="block font-medium">Preguntale a tus números</span>
            <span className="text-sm text-muted-foreground">
              Por ejemplo: ¿cuánto dejó cada canal el mes pasado?
            </span>
          </span>
        </Link>
      </div>

      <section
        className="rounded-xl border border-border bg-card p-4 sm:p-5"
        data-testid="d-atencion"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-lg font-semibold">Para mirar hoy</h2>
          <ButtonLink variant="outline" size="sm" href="/avisos">
            Ver avisos
          </ButtonLink>
        </div>
        {alerts.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Nada fuera de lugar.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-border">
            {alerts.slice(0, 3).map((a) => (
              <li
                key={a.key}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3"
              >
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium">{a.title}</p>
                  <p className="text-sm text-muted-foreground">{a.text}</p>
                </div>
                <ConfidenceBadge level={a.confidence} />
                <ButtonLink variant="ghost" size="sm" href={a.action.href}>
                  {a.action.label}
                </ButtonLink>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
