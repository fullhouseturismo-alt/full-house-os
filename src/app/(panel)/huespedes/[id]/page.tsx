import { contactPressure } from "@/domain/contact/pressure";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Megaphone } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import {
  ConfidenceBadge,
  type Confidence,
} from "@/components/metrics/confidence-badge";
import { textParam } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getPanelContext } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/dates";
import {
  BOOKING_CHANNEL,
  CONSENT_KIND,
  CONVERSATION_CHANNEL,
  EVENT_LABEL,
  IDENTITY_KIND,
  OPPORTUNITY_STAGE,
  RESERVATION_STATUS,
} from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { ActionForm } from "@/components/desk/action-form";
import { canManageOrg } from "@/lib/permissions";
import { eraseGuestAction, mergeGuestsAction } from "../actions";

export const metadata: Metadata = { title: "Ficha del huésped" };

const UUID = /^[0-9a-f-]{36}$/;
const TABS = [
  { key: "linea", label: "Línea de tiempo" },
  { key: "conversaciones", label: "Conversaciones" },
  { key: "reservas", label: "Reservas" },
  { key: "consumos", label: "Consumos" },
  { key: "opiniones", label: "Opiniones" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const CLICK_KINDS = new Set(["fbclid", "gclid", "ttclid", "ctwa_clid"]);
const WRITE_ROLES = new Set(["owner", "manager", "reception", "sales"]);

/** Fecha de hace N días, en ISO. Fuera del componente porque depende del reloj. */
function daysAgo(n: number): string {
  return new Date(Date.now() - n * 86_400_000).toISOString();
}

function asRecord(v: unknown): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(
    Object.entries(v).filter(([, x]) => typeof x === "string"),
  ) as Record<string, string>;
}

export default async function FichaPage({
  params,
  searchParams,
}: PageProps<"/huespedes/[id]">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const sp = await searchParams;
  const tabParam = textParam(sp.ver);
  const tab: Tab = TABS.some((t) => t.key === tabParam)
    ? (tabParam as Tab)
    : "linea";
  const ctx = await getPanelContext();
  const supabase = await createClient();

  const { data: guest } = await supabase
    .from("guests")
    .select("*, personas(name)")
    .eq("id", id)
    .maybeSingle();
  if (!guest) notFound();
  if (guest.merged_into) redirect(`/huespedes/${guest.merged_into}`);

  const currency =
    ctx.properties.find((p) => p.orgId === guest.org_id)?.currency ?? "ARS";
  const canWrite =
    !guest.erased_at &&
    (ctx.isAgencyAdmin ||
      ctx.roles.some(
        (r) => r.orgId === guest.org_id && WRITE_ROLES.has(r.role),
      ));
  const canPrivacy = !guest.erased_at && canManageOrg(ctx, guest.org_id);
  const since30 = daysAgo(30);
  const since7 = daysAgo(7);

  const [
    identities,
    consents,
    contacts,
    firstTouch,
    events,
    conversations,
    reservations,
    orders,
    surveys,
    feedback,
  ] = await Promise.all([
    supabase
      .from("guest_identities")
      .select("kind, value, first_seen_at")
      .eq("guest_id", id)
      .order("first_seen_at"),
    supabase
      .from("consents")
      .select("kind, granted, source, at")
      .eq("guest_id", id)
      .order("at", { ascending: false }),
    supabase
      .from("contact_log")
      .select("created_at, decision, channel, purpose, send_at, outcome")
      .eq("guest_id", id)
      .gte("created_at", since30),
    supabase
      .from("events")
      .select("occurred_at, ad_platform, utm, click_ids, confidence")
      .eq("guest_id", id)
      .not("ad_platform", "is", null)
      .order("occurred_at")
      .limit(1),
    tab === "linea"
      ? supabase
          .from("events")
          .select(
            "id, name, occurred_at, channel, source, confidence, utm, ad_platform, value_cents, currency, properties",
          )
          .eq("guest_id", id)
          .order("occurred_at", { ascending: false })
          .limit(150)
      : null,
    tab === "conversaciones"
      ? supabase
          .from("conversations")
          .select(
            "id, channel, status, summary, last_message_at, referral, opportunities(stage, lost_reason)",
          )
          .eq("guest_id", id)
          .order("last_message_at", { ascending: false })
      : null,
    tab === "reservas"
      ? supabase
          .from("reservations")
          .select(
            "id, check_in, check_out, nights, status, channel, total_cents, balance_cents, currency, unit_types(name)",
          )
          .eq("guest_id", id)
          .order("check_in", { ascending: false })
      : null,
    tab === "consumos"
      ? supabase
          .from("orders")
          .select("id, items, total_cents, currency, status, created_at")
          .eq("guest_id", id)
          .order("created_at", { ascending: false })
      : null,
    tab === "opiniones"
      ? supabase
          .from("survey_responses")
          .select("id, nps, created_at")
          .eq("guest_id", id)
          .order("created_at", { ascending: false })
      : null,
    tab === "opiniones"
      ? supabase
          .from("feedback_items")
          .select("id, aspect, sentiment, quote, created_at")
          .eq("guest_id", id)
          .order("created_at", { ascending: false })
      : null,
  ]);

  // Consentimiento vigente por canal: el último registro de cada tipo.
  const consentNow = new Map<string, { granted: boolean; at: string }>();
  for (const c of consents.data ?? [])
    if (!consentNow.has(c.kind))
      consentNow.set(c.kind, { granted: c.granted, at: c.at });
  const sent = (contacts.data ?? []).filter(
    (c) => c.decision === "sent" && c.purpose === "marketing",
  );
  const pressure = contactPressure(contacts.data ?? [], new Date());
  const origin = firstTouch.data?.[0];
  const originUtm = asRecord(origin?.utm);
  const name =
    guest.display_name ??
    ([guest.first_name, guest.last_name].filter(Boolean).join(" ") ||
      "Sin nombre");

  // Fichas para unir: búsqueda por nombre, teléfono o email dentro del mismo cliente.
  const mergeTerm = textParam(sp.unir)
    .replace(/[^\p{L}\p{N}@.+\s-]/gu, "")
    .slice(0, 60);
  const mergeWith = textParam(sp.unir_con);
  const [candidates, mergeTarget] = await Promise.all([
    canWrite && mergeTerm
      ? supabase
          .from("guests")
          .select("id, display_name, email, phone_e164, stays_count")
          .eq("org_id", guest.org_id)
          .is("merged_into", null)
          .is("erased_at", null)
          .neq("id", id)
          .or(
            `display_name.ilike.%${mergeTerm}%,email.ilike.%${mergeTerm}%,phone_e164.ilike.%${mergeTerm}%`,
          )
          .limit(8)
      : null,
    canWrite && UUID.test(mergeWith)
      ? supabase
          .from("guests")
          .select("id, display_name, email, phone_e164")
          .eq("id", mergeWith)
          .eq("org_id", guest.org_id)
          .maybeSingle()
      : null,
  ]);

  const tabHref = (key: Tab) =>
    key === "linea" ? `/huespedes/${id}` : `/huespedes/${id}?ver=${key}`;

  return (
    <div className="mx-auto max-w-6xl">
      <Link
        href="/huespedes"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Huéspedes
      </Link>

      {sp.unida && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-success/40 bg-success/10 px-4 py-3 text-sm"
        >
          Fichas unidas. Todo el historial quedó en esta ficha.
        </p>
      )}
      {sp.error && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm"
        >
          {sp.error === "permiso"
            ? "No tenés permiso para unir fichas."
            : "No se pudieron unir las fichas. Probá de nuevo."}
        </p>
      )}

      {guest.erased_at && (
        <p
          role="status"
          data-testid="guest-erased"
          className="mt-4 rounded-lg border border-border bg-muted px-4 py-3 text-sm"
        >
          Los datos personales de esta persona se borraron el{" "}
          {formatDate(guest.erased_at)}. Quedan las reservas y los números, sin
          nombre.
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold" data-testid="guest-name">
            {name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {[guest.city, guest.segment, guest.personas?.name]
              .filter(Boolean)
              .join(" · ") || "Sin segmento todavía"}
            {` · Primer contacto ${formatDate(guest.first_seen_at)}`}
          </p>
          {guest.tags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {guest.tags.map((t) => (
                <Badge key={t} variant="outline">
                  {t}
                </Badge>
              ))}
            </div>
          )}
        </div>
        {guest.is_demo && <Badge variant="secondary">Demo</Badge>}
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Valor de vida"
          value={formatMoney(guest.lifetime_value_cents, currency)}
          confidence="verified"
        />
        <Stat
          label="Estadías"
          value={String(guest.stays_count)}
          confidence="verified"
        />
        <Stat
          label="Contactos de marketing (30 días)"
          value={`${sent.length}`}
          detail={`${sent.filter((c) => c.created_at >= since7).length} en los últimos 7 días · presión ${pressure.toLocaleString("es-AR")}`}
          confidence="verified"
        />
        <Card size="sm" data-testid="guest-origin">
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              De dónde vino
            </CardTitle>
          </CardHeader>
          <CardContent>
            {origin ? (
              <div className="space-y-1">
                <p className="flex items-center gap-2 font-medium">
                  <Megaphone className="size-4" />
                  {origin.ad_platform === "meta"
                    ? "Meta"
                    : origin.ad_platform === "google"
                      ? "Google"
                      : "TikTok"}
                  <ConfidenceBadge level={origin.confidence} />
                </p>
                <p className="text-xs text-muted-foreground">
                  {[
                    originUtm.utm_campaign &&
                      `Campaña ${originUtm.utm_campaign}`,
                    formatDate(origin.occurred_at),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Sin dato de anuncio
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card size="sm">
          <CardHeader>
            <CardTitle className="text-base">
              Datos de contacto e identidades
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1.5 text-sm" data-testid="guest-identities">
              {(identities.data ?? []).map((i) => (
                <li
                  key={`${i.kind}-${i.value}`}
                  className="flex flex-wrap items-center gap-x-2"
                >
                  <span className="text-muted-foreground">
                    {IDENTITY_KIND[i.kind] ?? i.kind}:
                  </span>
                  <span className="font-medium break-all">
                    {i.kind === "anonymous_id"
                      ? `${i.value.slice(0, 8)}…`
                      : i.value}
                  </span>
                  {CLICK_KINDS.has(i.kind) && (
                    <ConfidenceBadge level="verified" />
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardTitle className="text-base">Permisos de contacto</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1.5 text-sm" data-testid="guest-consents">
              {[
                "marketing_email",
                "marketing_whatsapp",
                "retargeting",
                "data_processing",
              ].map((k) => {
                const c = consentNow.get(k);
                return (
                  <li
                    key={k}
                    className="flex items-center justify-between gap-2"
                  >
                    <span>{CONSENT_KIND[k]}</span>
                    <span
                      className={cn(
                        "text-xs",
                        c?.granted ? "text-success" : "text-muted-foreground",
                      )}
                    >
                      {c
                        ? c.granted
                          ? `Sí, desde ${formatDate(c.at)}`
                          : `No, desde ${formatDate(c.at)}`
                        : "Sin pedir"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      </div>

      <nav
        aria-label="Secciones de la ficha"
        className="mt-8 flex gap-2 overflow-x-auto border-b border-border"
      >
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={tabHref(t.key)}
            aria-current={t.key === tab ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap",
              t.key === tab
                ? "border-primary font-medium"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      <section className="mt-4">
        {tab === "linea" &&
          (events?.data?.length ? (
            <ol
              className="relative space-y-3 border-l border-border pl-5"
              data-testid="guest-timeline"
            >
              {events.data.map((e) => {
                const utm = asRecord(e.utm);
                return (
                  <li key={e.id} className="relative">
                    <span className="absolute top-1.5 -left-[25px] size-2.5 rounded-full bg-primary" />
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">
                        {EVENT_LABEL[e.name] ?? e.name}
                      </p>
                      <ConfidenceBadge level={e.confidence as Confidence} />
                      {e.value_cents != null && (
                        <span className="text-sm tabular-nums">
                          {formatMoney(
                            e.value_cents,
                            e.currency === "USD" ? "USD" : "ARS",
                          )}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {[
                        formatDateTime(e.occurred_at),
                        e.channel &&
                          (BOOKING_CHANNEL[
                            e.channel as keyof typeof BOOKING_CHANNEL
                          ] ??
                            CONVERSATION_CHANNEL[
                              e.channel as keyof typeof CONVERSATION_CHANNEL
                            ] ??
                            e.channel),
                        utm.utm_source && `Fuente ${utm.utm_source}`,
                        utm.utm_campaign && `Campaña ${utm.utm_campaign}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </li>
                );
              })}
            </ol>
          ) : (
            <EmptyState
              title="Todavía no hay eventos"
              description="Aparecen cuando visita la web, escribe, reserva o responde una encuesta."
            />
          ))}

        {tab === "conversaciones" &&
          (conversations?.data?.length ? (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {conversations.data.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/bandeja?c=${c.id}`}
                    className="block px-4 py-3 hover:bg-muted"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">
                        {CONVERSATION_CHANNEL[c.channel]}
                      </Badge>
                      {c.opportunities[0] && (
                        <Badge variant="secondary">
                          {OPPORTUNITY_STAGE[c.opportunities[0].stage]}
                        </Badge>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {c.last_message_at
                          ? formatDateTime(c.last_message_at)
                          : ""}
                      </span>
                    </div>
                    <p className="mt-1 text-sm">{c.summary ?? "Sin resumen"}</p>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Sin conversaciones" />
          ))}

        {tab === "reservas" &&
          (reservations?.data?.length ? (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {reservations.data.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                >
                  <div>
                    <p className="font-medium">
                      {formatDate(`${r.check_in}T12:00:00Z`)} al{" "}
                      {formatDate(`${r.check_out}T12:00:00Z`)} · {r.nights}{" "}
                      {r.nights === 1 ? "noche" : "noches"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {r.unit_types?.name} · {BOOKING_CHANNEL[r.channel]} ·{" "}
                      {RESERVATION_STATUS[r.status]}
                    </p>
                  </div>
                  <p className="font-medium tabular-nums">
                    {formatMoney(
                      r.total_cents,
                      r.currency === "USD" ? "USD" : "ARS",
                    )}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Sin reservas" />
          ))}

        {tab === "consumos" &&
          (orders?.data?.length ? (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {orders.data.map((o) => {
                const items = Array.isArray(o.items) ? o.items : [];
                const label = items
                  .map((it) =>
                    it &&
                    typeof it === "object" &&
                    !Array.isArray(it) &&
                    typeof it.name === "string"
                      ? it.name
                      : null,
                  )
                  .filter(Boolean)
                  .join(", ");
                return (
                  <li
                    key={o.id}
                    className="flex items-center justify-between gap-2 px-4 py-3"
                  >
                    <div>
                      <p className="font-medium">{label || "Pedido"}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(o.created_at)}
                        {o.status === "cancelled" && ", anulado"}
                        {o.status === "delivered" && ", entregado"}
                      </p>
                    </div>
                    <p className="tabular-nums">
                      {formatMoney(
                        o.total_cents,
                        o.currency === "USD" ? "USD" : "ARS",
                      )}
                    </p>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              title="Sin consumos"
              description="Acá aparecen los pedidos y extras de sus estadías."
            />
          ))}

        {tab === "opiniones" &&
          (surveys?.data?.length || feedback?.data?.length ? (
            <div className="space-y-3">
              {(surveys?.data ?? []).map((s) => (
                <p key={s.id} className="text-sm">
                  Encuesta del {formatDate(s.created_at)}:{" "}
                  <span className="font-medium">
                    recomendaría {s.nps ?? "sin dato"} de 10
                  </span>
                </p>
              ))}
              <ul className="space-y-2">
                {(feedback?.data ?? []).map((f) => (
                  <li
                    key={f.id}
                    className="rounded-lg border border-border bg-card px-4 py-2 text-sm"
                  >
                    <span
                      className={cn(
                        "font-medium",
                        f.sentiment < 0 ? "text-destructive" : "text-success",
                      )}
                    >
                      {f.aspect}
                    </span>
                    {f.quote && (
                      <span className="text-muted-foreground">
                        {" "}
                        · “{f.quote}”
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <EmptyState title="Sin opiniones" />
          ))}
      </section>

      {canWrite && (
        <section
          className="mt-10 rounded-xl border border-dashed border-border p-4"
          aria-label="Unir fichas"
        >
          <h2 className="font-heading text-lg font-semibold">
            ¿Es la misma persona que otra ficha?
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Buscá la otra ficha y unila acá. Todo su historial pasa a esta y
            queda registrado quién lo hizo.
          </p>
          {mergeTarget?.data ? (
            <form
              action={mergeGuestsAction}
              className="mt-4 space-y-3 rounded-lg bg-muted/50 p-4"
            >
              <input type="hidden" name="primary" value={id} />
              <input
                type="hidden"
                name="secondary"
                value={mergeTarget.data.id}
              />
              <p className="text-sm">
                Vas a unir{" "}
                <strong>{mergeTarget.data.display_name ?? "Sin nombre"}</strong>{" "}
                (
                {[mergeTarget.data.phone_e164, mergeTarget.data.email]
                  .filter(Boolean)
                  .join(" · ") || "sin datos"}
                ) dentro de <strong>{name}</strong>. Desde la pantalla no se
                puede deshacer.
              </p>
              <div className="flex gap-2">
                <Button type="submit">Unir fichas</Button>
                <Link
                  href={`/huespedes/${id}`}
                  className="inline-flex items-center px-3 text-sm text-muted-foreground"
                >
                  Cancelar
                </Link>
              </div>
            </form>
          ) : (
            <>
              <form className="mt-4 flex max-w-md gap-2" role="search">
                <label htmlFor="unir" className="sr-only">
                  Buscar otra ficha
                </label>
                <Input
                  id="unir"
                  name="unir"
                  defaultValue={mergeTerm}
                  placeholder="Nombre, email o teléfono"
                />
                <Button type="submit" variant="outline">
                  Buscar
                </Button>
              </form>
              {candidates && (
                <ul className="mt-3 space-y-2">
                  {(candidates.data ?? []).length === 0 && (
                    <li className="text-sm text-muted-foreground">
                      No hay otras fichas con ese dato.
                    </li>
                  )}
                  {(candidates.data ?? []).map((c) => (
                    <li
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm"
                    >
                      <span>
                        <strong>{c.display_name ?? "Sin nombre"}</strong>{" "}
                        <span className="text-muted-foreground">
                          {[c.phone_e164, c.email].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <Link
                        href={`/huespedes/${id}?unir_con=${c.id}`}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        Unir con esta
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      )}

      {canPrivacy && (
        <section
          className="mt-6 rounded-xl border border-dashed border-border p-4"
          aria-label="Datos personales"
        >
          <h2 className="font-heading text-lg font-semibold">
            Datos personales
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Por ley, cada persona puede pedir una copia de sus datos o que los
            borres. Queda registrado quién lo hizo.
          </p>
          <a
            href={`/huespedes/${id}/exportar`}
            download
            className={cn(buttonVariants({ variant: "outline" }), "mt-4")}
          >
            Bajar sus datos en Excel
          </a>
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-medium">
              Borrar sus datos
            </summary>
            <div className="mt-3 space-y-3 text-sm">
              <p>
                Se borran nombre, contacto, mensajes, audios y opiniones
                escritas. No se puede deshacer. Las reservas y la plata quedan
                sin nombre. Las facturas y el registro de pasajeros se guardan
                hasta que vence el plazo legal.
              </p>
              <ActionForm
                action={eraseGuestAction}
                submit="Borrar sus datos"
                variant="destructive"
                confirm="¿Seguro? Se borra para siempre."
                hidden={{ guestId: id }}
                testId="erase-guest"
              >
                <label className="block max-w-xs space-y-1">
                  <span>Escribí BORRAR para confirmar</span>
                  <Input name="word" autoComplete="off" required />
                </label>
              </ActionForm>
            </div>
          </details>
        </section>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  detail,
  confidence,
}: {
  label: string;
  value: string;
  detail?: string;
  confidence: Confidence;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2 text-sm font-medium text-muted-foreground">
          {label} <ConfidenceBadge level={confidence} />
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tabular-nums">{value}</p>
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </CardContent>
    </Card>
  );
}
