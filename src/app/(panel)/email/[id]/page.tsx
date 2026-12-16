// Una campaña: si es borrador se edita; si ya se programó o salió, se ve cómo le va y a quién le llegó.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { pct } from "@/components/ads/parts";
import { ActionForm } from "@/components/desk/action-form";
import { Section } from "@/components/desk/parts";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { TopicSchema, TOPICS } from "@/domain/email/content";
import { renderCampaign } from "@/emails/campaign";
import { previewLinks } from "@/integrations/email-campaigns";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { photoUrl } from "@/lib/photos";
import { createClient, createServiceReader } from "@/lib/supabase/server";
import {
  backToDraftAction,
  cancelCampaignAction,
  continueCampaignAction,
  deleteDraftAction,
  duplicateCampaignAction,
} from "../actions";
import {
  bookingsConfidence,
  CAMPAIGN_STATUS,
  loadCampaign,
  loadEmailProperty,
  loadPhotos,
  loadRecipients,
  loadRejections,
  loadSegments,
  loadStats,
  RECIPIENTS_PAGE,
  segmentSummary,
} from "../data";
import { Stat } from "../parts";
import { CampaignEditor } from "./editor";

export const metadata: Metadata = { title: "Campaña de email" };
export const maxDuration = 60;

const back = (
  <Link href="/email" className="text-sm underline underline-offset-4">
    Volver a Email
  </Link>
);

export default async function CampaignPage({
  params,
  searchParams,
}: PageProps<"/email/[id]">) {
  const ctx = await getPanelContext();
  const current = ctx.current;
  const { id } = await params;
  if (!current) notFound();
  const db = await createClient();
  const c = await loadCampaign(db, current.id, id);
  if (!c) notFound();
  const editable = canManage(ctx, current.orgId, current.id);
  const topic = TopicSchema.catch("offers").parse(c.topic);
  const segments = await loadSegments(db, current.id);
  const hidden = { propertyId: current.id, campaignId: c.id };

  if (c.status === "draft" && editable) {
    const service = await createServiceReader();
    const [photos, counts] = await Promise.all([
      loadPhotos(db, current.id),
      Promise.all(
        segments.map((s) =>
          s.rules ? segmentSummary(service, current.id, s.rules) : null,
        ),
      ),
    ]);
    return (
      <div className="mx-auto max-w-6xl space-y-5">
        {back}
        <PageHeader
          title={c.name}
          description="Borrador. No le llega a nadie hasta que confirmes el envío."
          actions={
            <ActionForm
              action={deleteDraftAction}
              submit="Borrar borrador"
              variant="ghost"
              size="sm"
              confirm="¿Borramos este borrador?"
              hidden={hidden}
            />
          }
        />
        <CampaignEditor
          propertyId={current.id}
          campaignId={c.id}
          isDemo={current.isDemo}
          testEmail={ctx.user.email}
          initial={{
            name: c.name,
            subject: c.subject ?? "",
            previewText: c.preview_text ?? "",
            topic,
            segmentId: c.segment_id ?? "",
            blocks: c.blocks,
          }}
          segments={segments.flatMap((s, i) => {
            const n = counts[i];
            return n
              ? [
                  {
                    id: s.id,
                    name: s.name,
                    text: s.text,
                    total: n.total,
                    reachable: n.reachable,
                  },
                ]
              : [];
          })}
          photos={photos.map((p) => ({ ...p, url: photoUrl(p.path) }))}
        />
      </div>
    );
  }

  const page = Math.max(
    1,
    Math.min(500, Number(textParam((await searchParams).pagina)) || 1),
  );
  const [stats, recipients, rejections, property] = await Promise.all([
    loadStats(db, current.id),
    loadRecipients(db, c.id, page),
    loadRejections(db, c.id),
    loadEmailProperty(db, current.id),
  ]);
  const s = stats.get(c.id);
  const out = (s?.sent ?? 0) + (s?.simulated ?? 0);
  const simulated = (s?.simulated ?? 0) > 0;
  const rate = (n: number | undefined) =>
    out ? `${pct((n ?? 0) / out, 1)} de los enviados` : "Todavía no salió";
  const preview = await renderCampaign({
    brand: property.brand,
    subject: c.subject ?? "",
    previewText: c.preview_text ?? "",
    blocks: c.blocks,
    firstName: "Ana",
    links: previewLinks(c.blocks, property.brand),
  });
  const segment = segments.find((x) => x.id === c.segment_id);
  const pages = Math.ceil(recipients.total / RECIPIENTS_PAGE);
  const running = ["scheduled", "sending", "paused"].includes(c.status);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {back}
      <PageHeader
        title={c.name}
        description={[
          segment?.name ?? "Segmento borrado",
          TOPICS[topic],
          c.status === "scheduled" && c.scheduled_at
            ? `sale el ${formatDateTime(c.scheduled_at)}`
            : c.sent_at && `terminó el ${formatDateTime(c.sent_at)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <Badge variant={c.status === "sent" ? "default" : "outline"}>
            {CAMPAIGN_STATUS[c.status] ?? c.status}
          </Badge>
        }
      />
      {simulated && (
        <p className="text-sm text-muted-foreground" data-testid="simulada">
          Envío simulado: a ningún huésped le llegó un email. Las aperturas y
          las entregas aparecen solo con envíos reales.
        </p>
      )}
      {c.is_demo && !simulated && (
        <p className="text-xs text-muted-foreground">
          Datos de demostración: los huéspedes y los números no son reales.
        </p>
      )}
      {c.status === "paused" && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
        >
          Se pausó sola: {c.paused_reason ?? "hay que revisarla"}. Revisá de
          dónde salieron esos contactos antes de seguir, porque Resend puede
          frenar el envío de todo el dominio.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Stat
          testId="m-enviados"
          label="Enviados"
          value={String(out)}
          confidence={simulated ? "hypothesis" : "verified"}
          note={s?.pending ? `Faltan ${s.pending}` : undefined}
        />
        <Stat
          testId="m-entregados"
          label="Entregados"
          value={String(s?.delivered ?? 0)}
          confidence="verified"
          note={`${rate(s?.delivered)}. Rebotaron ${s?.bounced ?? 0}.`}
        />
        <Stat
          testId="m-aperturas"
          label="Aperturas"
          value={String(s?.opened ?? 0)}
          confidence="proxy"
          note={`${rate(s?.opened)}. Aproximado: Gmail y Apple abren solos muchos emails.`}
        />
        <Stat
          testId="m-clics"
          label="Hicieron clic"
          value={String(s?.clicked ?? 0)}
          confidence="verified"
          note={rate(s?.clicked)}
        />
        <Stat
          testId="m-bajas"
          label="Bajas"
          value={String(s?.unsubscribed ?? 0)}
          confidence="verified"
          note={`${rate(s?.unsubscribed)}. Spam: ${s?.complained ?? 0}.`}
        />
        <Stat
          testId="m-reservas"
          label="Reservas que trajo"
          value={String(s?.bookings ?? 0)}
          confidence={s ? bookingsConfidence(s) : "verified"}
          note={[
            s?.revenue_ars_cents &&
              formatMoney(Number(s.revenue_ars_cents), "ARS"),
            s?.revenue_usd_cents &&
              formatMoney(Number(s.revenue_usd_cents), "USD"),
            "Directas con seña, hasta 30 días después del clic.",
          ]
            .filter(Boolean)
            .join(". ")}
        />
      </div>

      {editable && (
        <div className="flex flex-wrap items-start gap-2">
          {running && (
            <ActionForm
              action={continueCampaignAction}
              submit={
                c.status === "paused" ? "Seguir enviando" : "Mandar ahora"
              }
              hidden={hidden}
              testId="continuar"
              confirm={
                c.status === "paused"
                  ? "Si los problemas siguen, se vuelve a pausar. ¿Seguimos?"
                  : undefined
              }
            />
          )}
          {c.status === "scheduled" && (
            <ActionForm
              action={backToDraftAction}
              submit="Volver a borrador"
              variant="outline"
              hidden={hidden}
              testId="a-borrador"
            />
          )}
          {running && (
            <ActionForm
              action={cancelCampaignAction}
              submit="Cancelar campaña"
              variant="ghost"
              confirm="A los que faltan no les va a llegar. ¿La cancelamos?"
              hidden={hidden}
              testId="cancelar"
            />
          )}
          <ActionForm
            action={duplicateCampaignAction}
            submit="Hacer una copia"
            variant="outline"
            hidden={hidden}
            testId="copiar"
          />
        </div>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Section title="Destinatarios" testId="destinatarios">
          {recipients.total === 0 ? (
            <p className="text-sm text-muted-foreground">
              La lista se arma cuando empieza a salir, con los que cumplen el
              segmento en ese momento.
            </p>
          ) : (
            <>
              {c.audience_size !== null && (
                <p className="mb-2 text-sm text-muted-foreground">
                  El segmento tenía {c.audience_size}. Entraron los{" "}
                  {recipients.total} a los que se les podía escribir.
                </p>
              )}
              {rejections.length > 0 && (
                <ul
                  className="mb-3 space-y-1 rounded-lg bg-muted px-3 py-2 text-sm"
                  data-testid="rechazos"
                >
                  {rejections.map((r) => (
                    <li key={r.text}>
                      {r.n} no: {r.text}
                    </li>
                  ))}
                </ul>
              )}
              <ul className="divide-y divide-border">
                {recipients.rows.map((r) => (
                  <li
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 text-sm"
                    data-testid="destinatario"
                  >
                    <span className="min-w-0">
                      <Link
                        href={`/huespedes/${r.guestId}`}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {r.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {[r.state, r.detail].filter(Boolean).join(": ")}
                      </span>
                    </span>
                    {r.viewable && (
                      <a
                        href={`/api/email/ver/${r.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-4"
                        aria-label={`Ver el email de ${r.name}`}
                      >
                        Ver email
                      </a>
                    )}
                  </li>
                ))}
              </ul>
              {pages > 1 && (
                <nav
                  aria-label="Páginas"
                  className="mt-3 flex items-center justify-between text-sm"
                >
                  {page > 1 ? (
                    <Link href={`?pagina=${page - 1}`} className="underline">
                      Anterior
                    </Link>
                  ) : (
                    <span />
                  )}
                  <span className="text-muted-foreground">
                    {page} de {pages}
                  </span>
                  {page < pages ? (
                    <Link href={`?pagina=${page + 1}`} className="underline">
                      Siguiente
                    </Link>
                  ) : (
                    <span />
                  )}
                </nav>
              )}
            </>
          )}
        </Section>
        <Section title="El email" testId="el-email">
          <p className="mb-2 text-sm">
            <span className="text-muted-foreground">Asunto:</span>{" "}
            {preview.subject || "sin asunto"}
          </p>
          <iframe
            title="Email de la campaña"
            srcDoc={preview.html}
            sandbox=""
            className="block h-[32rem] w-full rounded-lg border border-border bg-muted"
          />
        </Section>
      </div>
      <p className="text-xs text-muted-foreground">
        <ConfidenceBadge level="verified" /> viene de nuestro registro o de un
        pago. <ConfidenceBadge level="proxy" /> es aproximado.{" "}
        <ConfidenceBadge level="hypothesis" /> es simulado o con pago de prueba.
      </p>
    </div>
  );
}
