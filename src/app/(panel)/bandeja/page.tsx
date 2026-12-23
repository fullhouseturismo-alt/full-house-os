import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  Bot,
  Check,
  CheckCheck,
  Hand,
  Inbox,
  Megaphone,
  UserRound,
  X,
} from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { Pagination, pageFrom } from "@/components/panel/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { windowState } from "@/domain/messaging/window";
import { getPanelContext } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/dates";
import {
  BOT_MODE,
  CONVERSATION_CHANNEL,
  OPPORTUNITY_STAGE,
  SENDER,
} from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { canConfirmPayments, canSell } from "@/lib/permissions";
import type { Database } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import {
  returnToBotAction,
  setConversationModeAction,
  takeControlAction,
} from "./actions";
import { ConfirmTransfer } from "./confirm-transfer";
import { DraftActions } from "./draft-actions";
import { Composer } from "./composer";
import { InboxRealtime } from "./realtime";
import { Simulator } from "./simulator";
import { failRead } from "@/lib/supabase/strict-reads";

export const metadata: Metadata = { title: "Bandeja" };

type Enums = Database["public"]["Enums"];
const PAGE_SIZE = 30;
const UUID = /^[0-9a-f-]{36}$/;
const FILTERS = [
  { key: "todas", label: "Todas" },
  { key: "sin-responder", label: "Sin responder" },
  { key: "mias", label: "Mías" },
  { key: "ayuda", label: "El bot necesita ayuda" },
] as const;
type Filter = (typeof FILTERS)[number]["key"];
const CHANNELS = [
  "whatsapp",
  "instagram",
  "webchat",
  "email",
] as const satisfies readonly Enums["channel"][];
const STAGES = [
  "new",
  "qualified",
  "quoted",
  "deposit_pending",
  "confirmed",
  "lost",
] as const satisfies readonly Enums["opportunity_stage"][];

const BOT_STATE: Record<string, string> = {
  active: "Bot activo",
  paused_by_human: "Atiende una persona",
  handoff_requested: "Pidió una persona",
};

function asRecord(v: unknown): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(
    Object.entries(v).filter(([, x]) => typeof x === "string"),
  ) as Record<string, string>;
}

export default async function BandejaPage({
  searchParams,
}: PageProps<"/bandeja">) {
  const ctx = await getPanelContext();
  const sp = await searchParams;
  const page = pageFrom(sp.pagina);
  const selectedParam = textParam(sp.c);
  const selectedId = UUID.test(selectedParam) ? selectedParam : null;
  const filterParam = textParam(sp.f);
  const filter: Filter = FILTERS.some((f) => f.key === filterParam)
    ? (filterParam as Filter)
    : "todas";
  const channelParam = textParam(sp.canal);
  const channel = (CHANNELS as readonly string[]).includes(channelParam)
    ? (channelParam as Enums["channel"])
    : null;
  const stageParam = textParam(sp.etapa);
  const stage = (STAGES as readonly string[]).includes(stageParam)
    ? (stageParam as Enums["opportunity_stage"])
    : null;

  if (!ctx.current) {
    return (
      <EmptyState
        className="mt-8"
        icon={<Inbox />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  }
  const property = ctx.current;
  const canWrite = canSell(ctx, property.orgId, property.id);
  const supabase = await createClient();

  const columns =
    "id, channel, status, bot_state, awaiting_reply, assigned_user_id, last_message_at, summary, referral, guests(display_name, phone_e164)";
  let list = supabase
    .from("conversations")
    .select(
      (stage
        ? `${columns}, opportunities!inner(stage)`
        : columns) as typeof columns,
      { count: "exact" },
    )
    .eq("property_id", property.id);
  if (filter === "sin-responder") list = list.eq("awaiting_reply", true);
  if (filter === "mias") list = list.eq("assigned_user_id", ctx.user.id);
  if (filter === "ayuda") list = list.eq("bot_state", "handoff_requested");
  if (channel) list = list.eq("channel", channel);
  if (stage) list = list.eq("opportunities.stage", stage);

  const [
    { data: conversations, count },
    detailRes,
    messagesRes,
    templatesRes,
    integrationsRes,
  ] = await Promise.all([
    list
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    selectedId
      ? supabase
          .from("conversations")
          .select(
            "id, org_id, channel, status, bot_state, bot_mode_override, assigned_user_id, summary, referral, created_at, last_inbound_at, free_entry_window_expires_at, guest_id, guests(id, display_name, phone_e164, email, city, lifetime_value_cents, stays_count), opportunities(id, stage, lost_reason, check_in, check_out, adults, children, created_at)",
          )
          .eq("id", selectedId)
          .eq("property_id", property.id)
          .maybeSingle()
      : null,
    selectedId
      ? supabase
          .from("messages")
          .select(
            "id, direction, sender_type, body, sent_at, status, media_type, media_path, transcript, draft_status, meta",
          )
          .eq("conversation_id", selectedId)
          .order("sent_at")
          .limit(300)
      : null,
    selectedId
      ? supabase
          .from("message_templates")
          .select("id, name, category, body")
          .eq("property_id", property.id)
          .eq("status", "approved")
          .order("name")
      : null,
    supabase
      .from("integrations")
      .select("provider, external_ids")
      .eq("property_id", property.id)
      .in("provider", ["whatsapp", "instagram"]),
  ]);

  const detail = detailRes?.data ?? null;
  const { data: propertyRow } = detail
    ? await supabase
        .from("properties")
        .select("settings")
        .eq("id", property.id)
        .single()
    : { data: null };
  const propertyMode = botSettingsFrom(propertyRow?.settings).mode;
  const messages = messagesRes?.data ?? [];
  const mockChannels = (integrationsRes.data ?? [])
    .filter((i) => asRecord(i.external_ids).mode === "mock")
    .map((i) => i.provider as "whatsapp" | "instagram")
    .sort();

  // Links firmados para audios e imágenes (RLS del espacio "media" decide).
  const mediaPaths = messages
    .map((m) => m.media_path)
    .filter((p): p is string => Boolean(p));
  const signed = new Map<string, string>();
  if (mediaPaths.length) {
    const { data, error } = await supabase.storage
      .from("media")
      .createSignedUrls(mediaPaths, 3600);
    if (error) failRead("archivos de mensajes", error);
    for (const s of data ?? [])
      if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }

  const opp =
    detail?.opportunities.sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    )[0] ?? null;
  // Cotización enviada sin pagar: habilita "Confirmar transferencia".
  const { data: openQuote } = opp
    ? await supabase
        .from("quotes")
        .select("id, deposit_cents, currency")
        .eq("opportunity_id", opp.id)
        .eq("status", "sent")
        .is("paid_at", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
    : { data: null };
  const firstOut =
    messages.find((m) => m.direction === "out" && !m.draft_status)?.sent_at ??
    null;
  const win = detail
    ? windowState({
        lastInboundAt: detail.last_inbound_at,
        createdAt: detail.created_at,
        freeEntryExpiresAt: detail.free_entry_window_expires_at,
        firstOutboundAt: firstOut,
      })
    : null;
  const referral = asRecord(detail?.referral);
  const windowOpen =
    detail?.channel === "webchat" ||
    Boolean(win?.serviceOpen || win?.freeEntryOpen);
  const costNote =
    detail?.channel !== "whatsapp"
      ? ""
      : win?.freeEntryOpen
        ? "Gratis: entró por un anuncio"
        : win?.serviceOpen
          ? `Ventana abierta hasta ${formatDateTime(win.serviceExpiresAt!)}`
          : "Utilidad USD 0,03 · Marketing USD 0,07";

  const href = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const base: Record<string, string | null> = {
      f: filter === "todas" ? null : filter,
      canal: channel,
      etapa: stage,
      pagina: page > 1 ? String(page) : null,
      c: selectedId,
      ...over,
    };
    for (const [k, v] of Object.entries(base)) if (v) p.set(k, v);
    const qs = p.toString();
    return qs ? `/bandeja?${qs}` : "/bandeja";
  };

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Bandeja"
        description="WhatsApp, Instagram y chat web en un solo lugar. Se actualiza sola cuando alguien escribe."
        actions={
          <div className="flex items-center gap-3">
            <InboxRealtime
              propertyId={property.id}
              conversationId={selectedId}
            />
            {canWrite && mockChannels.length > 0 && (
              <Simulator channels={mockChannels} />
            )}
          </div>
        }
      />

      <div
        className={cn(
          "mt-4 flex-wrap items-center gap-2",
          detail ? "hidden md:flex" : "flex",
        )}
        data-testid="inbox-filters"
      >
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={href({
              f: f.key === "todas" ? null : f.key,
              pagina: null,
              c: null,
            })}
            aria-current={f.key === filter ? "page" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              f.key === filter
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border hover:bg-muted",
            )}
          >
            {f.label}
          </Link>
        ))}
        <form className="flex flex-wrap gap-2" action="/bandeja">
          {filter !== "todas" && (
            <input type="hidden" name="f" value={filter} />
          )}
          <label className="sr-only" htmlFor="canal">
            Canal
          </label>
          <select
            id="canal"
            name="canal"
            defaultValue={channel ?? ""}
            className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm"
          >
            <option value="">Todos los canales</option>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>
                {CONVERSATION_CHANNEL[c]}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="etapa">
            Etapa
          </label>
          <select
            id="etapa"
            name="etapa"
            defaultValue={stage ?? ""}
            className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm"
          >
            <option value="">Todas las etapas</option>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {OPPORTUNITY_STAGE[s]}
              </option>
            ))}
          </select>
          <Button type="submit" variant="outline" size="sm">
            Filtrar
          </Button>
        </form>
      </div>

      {!conversations || conversations.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={<Inbox />}
          title={
            filter === "todas" && !channel && !stage
              ? "Todavía no hay conversaciones"
              : "No hay conversaciones con ese filtro"
          }
          description={
            filter === "todas"
              ? "Aparecen solas cuando alguien escribe."
              : "Probá con otro filtro."
          }
        />
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)_17rem]">
          <section
            aria-label="Conversaciones"
            className={cn(detail && "hidden md:block")}
          >
            <ul
              className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card md:max-h-[75vh] md:overflow-y-auto"
              data-testid="conversation-list"
            >
              {conversations.map((c) => (
                <li key={c.id}>
                  <Link
                    href={href({ c: c.id })}
                    aria-current={c.id === selectedId ? "true" : undefined}
                    className={cn(
                      "block px-4 py-3 hover:bg-muted",
                      c.id === selectedId && "bg-muted",
                    )}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <p
                        className={cn(
                          "truncate",
                          c.awaiting_reply ? "font-semibold" : "font-medium",
                        )}
                      >
                        {c.guests?.display_name ??
                          c.guests?.phone_e164 ??
                          "Sin nombre"}
                      </p>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {c.last_message_at ? formatDate(c.last_message_at) : ""}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">
                      {c.summary ?? "Conversación nueva"}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <Badge variant="outline">
                        {CONVERSATION_CHANNEL[c.channel]}
                      </Badge>
                      {c.awaiting_reply && <Badge>Sin responder</Badge>}
                      {c.bot_state === "handoff_requested" && (
                        <Badge variant="destructive">Pidió una persona</Badge>
                      )}
                      {c.bot_state === "paused_by_human" && (
                        <Badge variant="secondary">Atiende una persona</Badge>
                      )}
                      {c.referral && (
                        <Badge variant="outline">
                          <Megaphone /> Anuncio
                        </Badge>
                      )}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={count ?? 0}
              basePath="/bandeja"
              params={{
                f: filter === "todas" ? undefined : filter,
                canal: channel ?? undefined,
                etapa: stage ?? undefined,
              }}
            />
          </section>

          <section
            aria-label="Conversación"
            className={cn("min-w-0", !detail && "hidden md:block")}
          >
            {!detail ? (
              <EmptyState
                icon={<Inbox />}
                title="Elegí una conversación"
                description="A la izquierda, para leerla y responder."
              />
            ) : (
              <div className="flex flex-col rounded-xl border border-border bg-card">
                <header className="border-b border-border px-4 py-3">
                  <Link
                    href={href({ c: null })}
                    className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground md:hidden"
                  >
                    <ArrowLeft className="size-4" /> Volver
                  </Link>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2
                        className="font-heading text-lg font-semibold"
                        data-testid="conversation-title"
                      >
                        {detail.guests?.display_name ??
                          detail.guests?.phone_e164 ??
                          "Sin nombre"}
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        {CONVERSATION_CHANNEL[detail.channel]}
                        {detail.guests?.phone_e164 &&
                          ` · ${detail.guests.phone_e164}`}
                        {opp && ` · ${OPPORTUNITY_STAGE[opp.stage]}`}
                        {opp?.lost_reason && `: ${opp.lost_reason}`}
                      </p>
                    </div>
                    {canWrite && (
                      <form
                        action={
                          detail.bot_state !== "active"
                            ? returnToBotAction
                            : takeControlAction
                        }
                      >
                        <input
                          type="hidden"
                          name="conversationId"
                          value={detail.id}
                        />
                        {detail.bot_state !== "active" ? (
                          <Button type="submit" variant="outline" size="sm">
                            <Bot /> Devolver al bot
                          </Button>
                        ) : (
                          <Button type="submit" variant="outline" size="sm">
                            <Hand /> Tomar control
                          </Button>
                        )}
                      </form>
                    )}
                  </div>
                  <div
                    className="mt-2 flex flex-wrap gap-1.5 text-xs"
                    data-testid="conversation-state"
                  >
                    <Badge variant="outline">
                      {BOT_STATE[detail.bot_state] ?? detail.bot_state}
                    </Badge>
                    {detail.channel !== "webchat" && (
                      <Badge variant={windowOpen ? "secondary" : "destructive"}>
                        {win?.freeEntryOpen
                          ? "Entrada gratis por anuncio"
                          : windowOpen
                            ? "Ventana de 24 h abierta"
                            : "Ventana de 24 h cerrada"}
                      </Badge>
                    )}
                    {referral.headline && (
                      <Badge variant="outline">
                        <Megaphone /> {referral.headline}
                      </Badge>
                    )}
                  </div>
                  {canWrite && (
                    <form
                      action={setConversationModeAction}
                      className="mt-2 flex flex-wrap items-center gap-2 text-xs"
                      data-testid="bot-mode"
                    >
                      <input
                        type="hidden"
                        name="conversationId"
                        value={detail.id}
                      />
                      <label
                        htmlFor="bot-mode"
                        className="text-muted-foreground"
                      >
                        Vendedor IA en esta conversación
                      </label>
                      <NativeSelect
                        id="bot-mode"
                        name="mode"
                        size="sm"
                        defaultValue={detail.bot_mode_override ?? "default"}
                      >
                        <NativeSelectOption value="default">
                          Como el alojamiento (
                          {BOT_MODE[propertyMode].split(" (")[0]})
                        </NativeSelectOption>
                        {Object.entries(BOT_MODE).map(([k, label]) => (
                          <NativeSelectOption key={k} value={k}>
                            {label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                      <Button type="submit" variant="outline" size="xs">
                        Guardar
                      </Button>
                    </form>
                  )}
                </header>

                <ol
                  className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto p-4"
                  data-testid="message-list"
                >
                  {messages
                    .filter((m) => m.draft_status !== "rejected")
                    .map((m) =>
                      m.sender_type === "system" ? (
                        <li
                          key={m.id}
                          className="max-w-full self-center text-xs wrap-anywhere text-muted-foreground"
                        >
                          {m.body} · {formatDateTime(m.sent_at)}
                        </li>
                      ) : (
                        <li
                          key={m.id}
                          className={cn(
                            "max-w-[85%] rounded-2xl px-3 py-2 text-sm",
                            m.direction === "in"
                              ? "self-start bg-muted"
                              : "self-end bg-primary/10",
                            m.draft_status === "proposed" &&
                              "border border-dashed border-primary/50 bg-transparent",
                            m.status === "failed" &&
                              "border border-destructive/60",
                          )}
                        >
                          {m.media_type === "audio" && m.media_path && (
                            <div className="space-y-1">
                              <audio
                                controls
                                preload="none"
                                src={signed.get(m.media_path)}
                                className="h-9 max-w-full"
                              />
                              <p
                                className="whitespace-pre-wrap italic"
                                data-testid="transcript"
                              >
                                {m.transcript ?? "Transcribiendo..."}
                              </p>
                            </div>
                          )}
                          {m.media_type &&
                            m.media_type !== "audio" &&
                            m.media_path && (
                              <a
                                href={signed.get(m.media_path)}
                                target="_blank"
                                rel="noreferrer"
                                className="underline"
                              >
                                Ver{" "}
                                {m.media_type === "image"
                                  ? "imagen"
                                  : "archivo"}
                              </a>
                            )}
                          {m.body && (
                            <p className="whitespace-pre-wrap">{m.body}</p>
                          )}
                          <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                            {m.direction === "out" &&
                              `${SENDER[m.sender_type]}${m.draft_status === "proposed" ? " (borrador)" : ""} · `}
                            {formatDateTime(m.sent_at)}
                            {m.direction === "out" && (
                              <StatusIcon status={m.status} />
                            )}
                          </p>
                          {m.draft_status === "proposed" && canWrite && (
                            <DraftActions
                              messageId={m.id}
                              conversationId={detail.id}
                              body={m.body ?? ""}
                            />
                          )}
                          {m.status === "failed" &&
                            m.draft_status !== "proposed" && (
                              <p className="text-[11px] text-destructive">
                                No se envió:{" "}
                                {asRecord(m.meta).error ?? "error del canal"}
                              </p>
                            )}
                        </li>
                      ),
                    )}
                </ol>
                {canWrite && (
                  <Composer
                    key={detail.id}
                    conversationId={detail.id}
                    windowOpen={windowOpen}
                    templates={
                      detail.channel === "whatsapp"
                        ? (templatesRes?.data ?? [])
                        : []
                    }
                    costNote={costNote}
                  />
                )}
              </div>
            )}
          </section>

          {detail && (
            <aside
              aria-label="Datos del huésped"
              className="hidden space-y-3 xl:block"
              data-testid="guest-panel"
            >
              <div className="rounded-xl border border-border bg-card p-4 text-sm">
                <p className="flex items-center gap-2 font-medium">
                  <UserRound className="size-4" />{" "}
                  {detail.guests?.display_name ?? "Sin nombre"}
                </p>
                <dl className="mt-3 space-y-1.5">
                  <Row label="Teléfono" value={detail.guests?.phone_e164} />
                  <Row label="Email" value={detail.guests?.email} />
                  <Row label="Ciudad" value={detail.guests?.city} />
                  <Row
                    label="Estadías"
                    value={String(detail.guests?.stays_count ?? 0)}
                  />
                  <Row
                    label="Valor de vida"
                    value={
                      detail.guests && detail.guests.lifetime_value_cents > 0
                        ? formatMoney(
                            detail.guests.lifetime_value_cents,
                            property.currency,
                          )
                        : "Sin reservas"
                    }
                  />
                </dl>
                {detail.guests && (
                  <Link
                    href={`/huespedes/${detail.guests.id}`}
                    className="mt-3 inline-block text-primary underline-offset-4 hover:underline"
                  >
                    Ver ficha completa
                  </Link>
                )}
              </div>
              {opp && (
                <div className="rounded-xl border border-border bg-card p-4 text-sm">
                  <p className="font-medium">Oportunidad</p>
                  <dl className="mt-2 space-y-1.5">
                    <Row label="Etapa" value={OPPORTUNITY_STAGE[opp.stage]} />
                    <Row
                      label="Fechas"
                      value={
                        opp.check_in
                          ? `${opp.check_in} al ${opp.check_out ?? "?"}`
                          : null
                      }
                    />
                    <Row
                      label="Personas"
                      value={
                        opp.adults
                          ? `${opp.adults} adultos${opp.children ? ` y ${opp.children} menores` : ""}`
                          : null
                      }
                    />
                  </dl>
                  <Link
                    href="/pipeline"
                    className="mt-3 inline-block text-primary underline-offset-4 hover:underline"
                  >
                    Ver en el pipeline
                  </Link>
                  {openQuote &&
                    canConfirmPayments(ctx, detail.org_id, property.id) && (
                      <ConfirmTransfer
                        quoteId={openQuote.id}
                        defaultAmount={formatMoney(
                          openQuote.deposit_cents,
                          openQuote.currency === "USD" ? "USD" : "ARS",
                        ).replace(/[^\d.,]/g, "")}
                        depositLabel={formatMoney(
                          openQuote.deposit_cents,
                          openQuote.currency === "USD" ? "USD" : "ARS",
                        )}
                      />
                    )}
                </div>
              )}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

function Row({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="truncate text-right">{value || "Sin dato"}</dd>
    </div>
  );
}

function StatusIcon({ status }: { status: string }) {
  if (status === "failed")
    return <X className="size-3.5 text-destructive" aria-label="Falló" />;
  if (status === "read")
    return <CheckCheck className="size-3.5 text-sky-600" aria-label="Leído" />;
  if (status === "delivered")
    return <CheckCheck className="size-3.5" aria-label="Entregado" />;
  if (status === "sent")
    return <Check className="size-3.5" aria-label="Enviado" />;
  return null;
}
