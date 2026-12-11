import type { Metadata } from "next";
import { KanbanSquare } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader } from "@/components/panel/page-header";
import { STAGE_ORDER } from "@/domain/sales/stage";
import { getPanelContext } from "@/lib/auth";
import { CONVERSATION_CHANNEL, SENDER } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { Board, type Card } from "./board";

export const metadata: Metadata = { title: "Pipeline" };

const CLOSED_DAYS = 30;
const BANDS = ["madrugada", "mañana", "tarde", "noche"] as const;
const BAND_LABEL: Record<string, string> = {
  madrugada: "Madrugada (0 a 8)",
  mañana: "Mañana (8 a 13)",
  tarde: "Tarde (13 a 20)",
  noche: "Noche (20 a 24)",
};

function since(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function ageLabel(iso: string): string {
  const hours = Math.max(
    0,
    Math.round((Date.now() - new Date(iso).getTime()) / 3_600_000),
  );
  if (hours < 1) return "recién";
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return `hace ${days} ${days === 1 ? "día" : "días"}`;
}

function duration(seconds: number | null): string {
  if (seconds === null) return "Sin dato";
  if (seconds < 90) return `${Math.round(seconds)} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(1).replace(".", ",")} h`;
}

const shortDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export default async function PipelinePage() {
  const ctx = await getPanelContext();
  if (!ctx.current) {
    return (
      <EmptyState
        className="mt-8"
        icon={<KanbanSquare />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  }
  const property = ctx.current;
  const supabase = await createClient();
  const cols =
    "id, stage, check_in, check_out, estimated_value_cents, lost_reason, created_at, conversation_id, guests(display_name, phone_e164), conversations(channel, referral)";
  const closedSince = since(CLOSED_DAYS);

  const [open, won, lost, counts, times] = await Promise.all([
    supabase
      .from("opportunities")
      .select(cols)
      .eq("property_id", property.id)
      .in("stage", ["new", "qualified", "quoted", "deposit_pending"])
      .order("updated_at", { ascending: false })
      .limit(200),
    supabase
      .from("opportunities")
      .select(cols)
      .eq("property_id", property.id)
      .eq("stage", "confirmed")
      .gte("won_at", closedSince)
      .order("won_at", { ascending: false })
      .limit(30),
    supabase
      .from("opportunities")
      .select(cols)
      .eq("property_id", property.id)
      .eq("stage", "lost")
      .gte("lost_at", closedSince)
      .order("lost_at", { ascending: false })
      .limit(30),
    Promise.all(
      STAGE_ORDER.map(async (stage) => {
        let q = supabase
          .from("opportunities")
          .select("id", { count: "exact", head: true })
          .eq("property_id", property.id)
          .eq("stage", stage);
        if (stage === "confirmed") q = q.gte("won_at", closedSince);
        if (stage === "lost") q = q.gte("lost_at", closedSince);
        const { count } = await q;
        return [stage, count ?? 0] as const;
      }),
    ),
    supabase.rpc("response_times", {
      p_property_id: property.id,
      p_from: closedSince,
    }),
  ]);

  const cards: Card[] = [
    ...(open.data ?? []),
    ...(won.data ?? []),
    ...(lost.data ?? []),
  ].map((o) => ({
    id: o.id,
    stage: o.stage,
    name: o.guests?.display_name ?? o.guests?.phone_e164 ?? "Sin nombre",
    channel: o.conversations
      ? CONVERSATION_CHANNEL[o.conversations.channel]
      : "Sin canal",
    dates: o.check_in
      ? `${shortDate(o.check_in)} al ${o.check_out ? shortDate(o.check_out) : "?"}`
      : null,
    value: o.estimated_value_cents
      ? formatMoney(o.estimated_value_cents, property.currency)
      : null,
    age: ageLabel(o.created_at),
    fromAd: Boolean(o.conversations?.referral),
    lostReason: o.lost_reason,
    conversationId: o.conversation_id,
  }));
  const totals = Object.fromEntries(counts);

  // Tiempos por franja: primera respuesta y respuesta en general, por responsable.
  const rows = times.data ?? [];
  const byBand = BANDS.map((band) => {
    const inBand = rows.filter((r) => r.band === band);
    const pick = (responder: "ai" | "human") => {
      const r = inBand.filter((x) => x.responder === responder);
      const replies = r.reduce((s, x) => s + Number(x.replies), 0);
      // Mediana aproximada entre canales: ponderada por cantidad de respuestas.
      const median = replies
        ? r.reduce(
            (s, x) => s + Number(x.median_seconds ?? 0) * Number(x.replies),
            0,
          ) / replies
        : null;
      return { replies, median };
    };
    return { band, ai: pick("ai"), human: pick("human") };
  });

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Pipeline"
        description={`Cada consulta es una oportunidad. Arrastrala de columna o usá "Mover a". Confirmadas y perdidas: últimos ${CLOSED_DAYS} días.`}
      />
      <Board stages={STAGE_ORDER} cards={cards} totals={totals} />

      <section className="mt-8" aria-labelledby="tiempos">
        <h2
          id="tiempos"
          className="flex items-center gap-2 font-heading text-lg font-semibold"
        >
          Tiempos de respuesta por franja <ConfidenceBadge level="verified" />
        </h2>
        <p className="text-sm text-muted-foreground">
          Desde que el huésped escribe hasta la primera respuesta, últimos{" "}
          {CLOSED_DAYS} días. Valores aproximados por mediana de cada canal.
        </p>
        <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-card">
          <table
            className="w-full min-w-[32rem] text-sm"
            data-testid="response-times"
          >
            <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Franja</th>
                <th className="px-4 py-2 text-right font-medium">
                  {SENDER.ai}
                </th>
                <th className="px-4 py-2 text-right font-medium">
                  {SENDER.human}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {byBand.map((b) => (
                <tr key={b.band}>
                  <td className="px-4 py-2">{BAND_LABEL[b.band]}</td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {duration(b.ai.median)}{" "}
                    <span className="text-xs text-muted-foreground">
                      ({b.ai.replies})
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {duration(b.human.median)}{" "}
                    <span className="text-xs text-muted-foreground">
                      ({b.human.replies})
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
