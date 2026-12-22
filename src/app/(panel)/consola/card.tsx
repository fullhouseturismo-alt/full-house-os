// Tarjeta de un alojamiento en la Consola: avisos primero, después los números del mes.
import { dec, pct, roas } from "@/components/ads/parts";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { cash } from "@/components/revenue/parts";
import {
  MIN_PEERS,
  type Comparable,
  type ComparedKey,
  type PeerView,
} from "@/domain/console/portfolio";
import { waitText } from "@/domain/revenue/panel";
import type { Confidence } from "@/components/metrics/confidence-badge";
import { cn } from "@/lib/utils";
import type { Card } from "./data";

const HEALTH = {
  ok: "bg-success",
  check: "bg-warning",
  bad: "bg-destructive",
  off: "bg-muted-foreground",
} as const;
const BUDGET = { ai: "Presupuesto de IA", whatsapp: "Presupuesto de WhatsApp" };

const PEER_LABEL: Record<ComparedKey, string> = {
  occupancy: "Ocupación",
  adrCents: "ADR",
  directShare: "Directas",
  depositRate: "Cotización a seña",
};
const TYPE: Record<string, string> = {
  hotel: "hoteles",
  cabins: "complejos de cabañas",
  apart_hotel: "aparts",
  boutique: "hoteles boutique",
  hostel: "hostels",
  other: "alojamientos del mismo tipo",
};

function Peers({
  me,
  view,
  currency,
}: {
  me: Comparable;
  view: PeerView;
  currency: Card["d"]["currency"];
}) {
  const kind = TYPE[me.type] ?? TYPE.other;
  const where = me.province ?? "su provincia";
  const show = (k: ComparedKey, v: number | null) =>
    k === "adrCents" ? cash(v, currency) : pct(v);
  return (
    <details
      className="mt-4 rounded-lg border border-border"
      data-testid="pares"
    >
      <summary className="cursor-pointer px-3 py-2 text-sm">
        Contra otros {kind} de {where}
      </summary>
      <div className="border-t border-border p-3 text-sm">
        {view.peers < MIN_PEERS ? (
          <p className="text-muted-foreground">
            Hacen falta al menos {MIN_PEERS} parecidos para comparar sin que se
            sepa de quién es cada número. Por ahora hay {view.peers}.
          </p>
        ) : (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(Object.keys(PEER_LABEL) as ComparedKey[]).map((k) => (
              <div key={k} className="min-w-0">
                <dt className="text-xs text-muted-foreground">
                  {PEER_LABEL[k]}
                </dt>
                <dd className="mt-0.5 font-medium tabular-nums">
                  {show(k, me[k])}
                </dd>
                <dd className="text-xs text-muted-foreground">
                  Los demás: {show(k, view.median[k])}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </details>
  );
}

export function PropertyCard({
  card,
  peers,
  open,
}: {
  card: Card;
  peers: PeerView;
  /** Botón para entrar al alojamiento. */
  open: React.ReactNode;
}) {
  const { p, d, k, ads, health } = card;
  const facts: { label: string; value: string; badge?: Confidence }[] = [
    { label: "Ocupación", value: pct(k.occupancy) },
    { label: "Señas del mes", value: String(d.funnel.stages.deposits) },
    {
      label: "Costo por calificada",
      value: cash(ads?.cpqlCents.value ?? null, d.currency),
      badge: ads?.cpqlCents.value ? ads.cpqlCents.confidence : undefined,
    },
    {
      label: "ROAS real",
      value: roas(ads?.verifiedRoas ?? null),
      badge: ads?.verifiedRoas != null ? "verified" : undefined,
    },
    { label: "Facturación", value: cash(k.revenueCents, d.currency) },
    { label: "ADR", value: cash(k.adrCents, d.currency) },
    { label: "RevPAR", value: cash(k.revparCents, d.currency) },
    { label: "Directas", value: pct(k.directShare) },
    { label: "Cotización a seña", value: pct(k.depositRate) },
    { label: "Primera respuesta", value: waitText(d.response.median) },
    {
      label: "Señas del asistente",
      value: String(d.assistant.count),
      badge: d.assistant.count ? d.assistant.confidence : undefined,
    },
  ];
  return (
    <li
      className={cn(
        "rounded-xl border p-4",
        card.high ? "border-destructive/60" : "border-border",
      )}
      data-testid="fila"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{p.name}</h3>
        {p.isDemo && (
          <span className="text-xs text-muted-foreground">Demostración</span>
        )}
        <div className="ml-auto">{open}</div>
      </div>
      {card.alerts.length ? (
        <ul className="mt-2 space-y-1 text-sm" data-testid="alertas">
          {card.alerts.map((a) => (
            <li key={a.key} className="flex items-start gap-2">
              <span
                aria-hidden
                className={cn(
                  "mt-1.5 size-2 shrink-0 rounded-full",
                  a.severity === "high" ? "bg-destructive" : "bg-warning",
                )}
              />
              <span>
                {a.severity === "high" && (
                  <span className="font-medium">Urgente. </span>
                )}
                {a.title}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">Sin avisos.</p>
      )}
      <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4 text-sm sm:grid-cols-4 lg:grid-cols-6">
        {facts.map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{f.label}</dt>
            <dd className="mt-0.5 font-medium break-words tabular-nums">
              {f.value}
            </dd>
            {f.badge && <ConfidenceBadge level={f.badge} className="mt-1" />}
          </div>
        ))}
        <div className="min-w-0" data-testid="asistente">
          <dt className="text-xs text-muted-foreground">Salud del asistente</dt>
          <dd className="mt-0.5 flex items-center gap-2 font-medium">
            <span
              aria-hidden
              className={cn(
                "size-2 shrink-0 rounded-full",
                HEALTH[health.level],
              )}
            />
            {health.text}
          </dd>
        </div>
        {(["ai", "whatsapp"] as const).map((kind) => {
          const b = card.budgets.find((x) => x.kind === kind);
          return (
            <div key={kind} className="min-w-0" data-testid={`tope-${kind}`}>
              <dt className="text-xs text-muted-foreground">{BUDGET[kind]}</dt>
              <dd className="mt-0.5 font-medium tabular-nums">
                {b && b.limit > 0
                  ? `Usado ${dec((b.used / b.limit) * 100, 0)}%`
                  : "Sin tope"}
              </dd>
              {b && b.limit > 0 && (
                <ConfidenceBadge level="proxy" className="mt-1" />
              )}
            </div>
          );
        })}
      </dl>
      <Peers me={card.compare} view={peers} currency={d.currency} />
    </li>
  );
}
