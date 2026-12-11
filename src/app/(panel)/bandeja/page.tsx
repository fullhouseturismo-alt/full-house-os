import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Inbox, Megaphone } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { Pagination, pageFrom } from "@/components/panel/pagination";
import { Badge } from "@/components/ui/badge";
import { getPanelContext } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/dates";
import { CONVERSATION_CHANNEL, OPPORTUNITY_STAGE, SENDER } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Bandeja" };

const PAGE_SIZE = 30;
const UUID = /^[0-9a-f-]{36}$/;

export default async function BandejaPage({
  searchParams,
}: PageProps<"/bandeja">) {
  const ctx = await getPanelContext();
  const sp = await searchParams;
  const page = pageFrom(sp.pagina);
  const selectedParam = textParam(sp.c);
  const selectedId = UUID.test(selectedParam) ? selectedParam : null;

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

  const supabase = await createClient();
  const [{ data: conversations, count }, selected] = await Promise.all([
    supabase
      .from("conversations")
      .select(
        "id, channel, status, last_message_at, summary, referral, guests(display_name)",
        { count: "exact" },
      )
      .eq("property_id", ctx.current.id)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    selectedId
      ? Promise.all([
          supabase
            .from("conversations")
            .select(
              "id, channel, status, summary, referral, guests(display_name, phone_e164), opportunities(stage, lost_reason)",
            )
            .eq("id", selectedId)
            .maybeSingle(),
          supabase
            .from("messages")
            .select("id, direction, sender_type, body, sent_at")
            .eq("conversation_id", selectedId)
            .order("sent_at"),
        ])
      : null,
  ]);
  const detail = selected?.[0].data ?? null;
  const messages = selected?.[1].data ?? [];
  const listHref = (extra?: string) => {
    const p = new URLSearchParams();
    if (page > 1) p.set("pagina", String(page));
    if (extra) p.set("c", extra);
    const qs = p.toString();
    return qs ? `/bandeja?${qs}` : "/bandeja";
  };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Bandeja"
        description="Todas las conversaciones de WhatsApp, Instagram y el chat web. Solo lectura por ahora: pronto vas a responder desde acá."
      />

      {!conversations || conversations.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={<Inbox />}
          title="Todavía no hay conversaciones"
          description="Aparecen cuando alguien escribe."
        />
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <section
            aria-label="Conversaciones"
            className={cn(detail && "hidden md:block")}
          >
            <ul
              className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
              data-testid="conversation-list"
            >
              {conversations.map((c) => (
                <li key={c.id}>
                  <Link
                    href={listHref(c.id)}
                    aria-current={c.id === selectedId ? "true" : undefined}
                    className={cn(
                      "block px-4 py-3 hover:bg-muted",
                      c.id === selectedId && "bg-muted",
                    )}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate font-medium">
                        {c.guests?.display_name ?? "Sin nombre"}
                      </p>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {c.last_message_at ? formatDate(c.last_message_at) : ""}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">
                      {c.summary ?? "Sin resumen"}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <Badge variant="outline">
                        {CONVERSATION_CHANNEL[c.channel]}
                      </Badge>
                      {c.status === "open" && (
                        <Badge variant="secondary">Abierta</Badge>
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
              params={{}}
            />
          </section>

          <section
            aria-label="Conversación"
            className={cn(!detail && "hidden md:block")}
          >
            {!detail ? (
              <EmptyState
                icon={<Inbox />}
                title="Elegí una conversación"
                description="A la izquierda, para leerla completa."
              />
            ) : (
              <div className="rounded-xl border border-border bg-card">
                <header className="border-b border-border px-4 py-3">
                  <Link
                    href={listHref()}
                    className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground md:hidden"
                  >
                    <ArrowLeft className="size-4" /> Volver
                  </Link>
                  <h2 className="font-heading text-lg font-semibold">
                    {detail.guests?.display_name ?? "Sin nombre"}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {CONVERSATION_CHANNEL[detail.channel]}
                    {detail.guests?.phone_e164 &&
                      ` · ${detail.guests.phone_e164}`}
                    {detail.opportunities[0] &&
                      ` · ${OPPORTUNITY_STAGE[detail.opportunities[0].stage]}`}
                    {detail.opportunities[0]?.lost_reason &&
                      `: ${detail.opportunities[0].lost_reason}`}
                  </p>
                  {isReferral(detail.referral) && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Llegó desde el anuncio: {detail.referral.headline}
                    </p>
                  )}
                </header>
                <ol
                  className="flex flex-col gap-3 p-4"
                  data-testid="message-list"
                >
                  {messages.map((m) =>
                    m.sender_type === "system" ? (
                      <li
                        key={m.id}
                        className="self-center text-xs text-muted-foreground"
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
                        )}
                      >
                        <p className="whitespace-pre-wrap">{m.body}</p>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {m.direction === "out" &&
                            `${SENDER[m.sender_type]} · `}
                          {formatDateTime(m.sent_at)}
                        </p>
                      </li>
                    ),
                  )}
                </ol>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function isReferral(value: unknown): value is { headline: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { headline?: unknown }).headline === "string"
  );
}
