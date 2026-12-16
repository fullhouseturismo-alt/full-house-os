"use server";
// Acciones de Email. Todas revisan que la persona sea dueña, encargada o Full House en ese alojamiento
// y escriben con su sesión (RLS). El envío corre con la clave secreta, ya validado.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { draftEmail } from "@/ai/email/draft";
import {
  BASE_TEMPLATES,
  Blocks,
  blocksFrom,
  contentProblems,
  TopicSchema,
  type Block,
} from "@/domain/email/content";
import { describeRules, parseRule, type Rule } from "@/domain/email/segments";
import { emailSettings } from "@/domain/email/settings";
import { HOSTNAME } from "@/domain/booking-engine/settings";
import { renderCampaign } from "@/emails/campaign";
import {
  linkContext,
  previewLinks,
  runCampaign,
  senderFor,
  type RunResult,
} from "@/integrations/email-campaigns";
import { isResendLive, sendEmail } from "@/integrations/resend";
import { checkDomain, createDomain } from "@/integrations/resend/domains";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime, localToUtc } from "@/lib/dates";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { canManage } from "@/lib/permissions";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import {
  draftFacts,
  loadCampaign,
  loadEmailProperty,
  loadSegments,
  segmentSummary,
} from "./data";

const no = (message: string): { ok: false; message: string } => ({
  ok: false,
  message,
});
const FAILED = "No se pudo guardar. Probá de nuevo.";
const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};
const json = (v: unknown) => v as NonNullable<Json>;

async function open(propertyId: unknown) {
  const id = z.uuid().safeParse(propertyId);
  if (!id.success) return null;
  const ctx = await getPanelContext();
  const p = ctx.properties.find((x) => x.id === id.data);
  if (!p || !canManage(ctx, p.orgId, p.id)) return null;
  const db = await createClient();
  return { ctx, db, p, base: { org_id: p.orgId, property_id: p.id } };
}

const Draft = z.object({
  name: z.string().trim().min(1).max(120),
  subject: z.string().trim().max(150),
  previewText: z.string().trim().max(150),
  topic: TopicSchema,
  segmentId: z.uuid().nullable(),
  blocks: Blocks,
});
export type DraftInput = z.input<typeof Draft>;

// ---------- Campañas ----------

export async function createCampaignAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const name = str(fd, "name").slice(0, 120);
  if (!name) return no("Ponele un nombre para reconocerla.");
  const template = str(fd, "template");
  let blocks: Block[] | undefined = BASE_TEMPLATES.find(
    (t) => t.key === template,
  )?.blocks;
  let templateId: string | null = null;
  if (!blocks && z.uuid().safeParse(template).success) {
    const { data } = await o.db
      .from("email_templates")
      .select("id, blocks")
      .eq("id", template)
      .eq("property_id", o.p.id)
      .maybeSingle();
    blocks = data ? blocksFrom(data.blocks) : undefined;
    templateId = data?.id ?? null;
  }
  if (!blocks) return no("Elegí una plantilla.");
  const { data, error } = await o.db
    .from("email_campaigns")
    .insert({
      ...o.base,
      name,
      template_id: templateId,
      content: json({ blocks }),
      is_demo: o.p.isDemo,
    })
    .select("id")
    .single();
  if (error) return no(FAILED);
  redirect(`/email/${data.id}`);
}

async function saveDraft(
  o: NonNullable<Awaited<ReturnType<typeof open>>>,
  campaignId: string,
  input: DraftInput,
): Promise<
  { ok: true; draft: z.infer<typeof Draft> } | { ok: false; message: string }
> {
  const d = Draft.safeParse(input);
  if (!d.success) {
    const path = d.error.issues[0]?.path;
    return no(
      path?.[0] === "blocks" && typeof path[1] === "number"
        ? `Revisá el bloque ${path[1] + 1}: tiene un texto muy largo o una dirección que no empieza con https://`
        : path?.[0] === "name"
          ? "La campaña necesita un nombre."
          : "Revisá los datos: hay un texto demasiado largo.",
    );
  }
  if (d.data.segmentId) {
    const { data: s } = await o.db
      .from("segments")
      .select("id")
      .eq("id", d.data.segmentId)
      .eq("property_id", o.p.id)
      .maybeSingle();
    if (!s) return no("Ese segmento ya no existe. Elegí otro.");
  }
  const { data, error } = await o.db
    .from("email_campaigns")
    .update({
      name: d.data.name,
      subject: d.data.subject,
      preview_text: d.data.previewText,
      topic: d.data.topic,
      segment_id: d.data.segmentId,
      content: json({ blocks: d.data.blocks }),
    })
    .eq("id", campaignId)
    .eq("property_id", o.p.id)
    .eq("status", "draft")
    .select("id");
  if (error) return no(FAILED);
  if (!data.length) return no("Esta campaña ya no es un borrador.");
  return { ok: true, draft: d.data };
}

export async function saveCampaignAction(
  propertyId: string,
  campaignId: string,
  input: DraftInput,
): Promise<FormResult> {
  const o = await open(propertyId);
  if (!o) return no(NO_MANAGE);
  const r = await saveDraft(o, campaignId, input);
  if (!r.ok) return r;
  revalidatePath(`/email/${campaignId}`);
  return { ok: true, message: "Borrador guardado." };
}

export type PreviewResult =
  | { ok: true; html: string; subject: string; problems: string[] }
  | { ok: false; message: string };

export async function previewAction(
  propertyId: string,
  input: { subject: string; previewText: string; blocks: unknown },
): Promise<PreviewResult> {
  const o = await open(propertyId);
  if (!o) return no(NO_MANAGE);
  const blocks = blocksFrom(input.blocks);
  const { brand } = await loadEmailProperty(o.db, o.p.id);
  const subject = String(input.subject).slice(0, 150);
  const mail = await renderCampaign({
    brand,
    subject,
    previewText: String(input.previewText).slice(0, 150),
    blocks,
    firstName: "Ana",
    links: previewLinks(blocks, brand),
  });
  return {
    ok: true,
    html: mail.html,
    subject: mail.subject,
    problems: contentProblems({ subject, blocks }, linkContext(brand)),
  };
}

export type DraftResult =
  | {
      ok: true;
      subject: string;
      previewText: string;
      blocks: Block[];
      notes: string[];
    }
  | { ok: false; message: string };

export async function writeDraftAction(
  propertyId: string,
  goal: string,
  segmentId: string | null,
): Promise<DraftResult> {
  const o = await open(propertyId);
  if (!o) return no(NO_MANAGE);
  if (String(goal).trim().length < 10)
    return no("Contá en una o dos frases qué querés lograr con este email.");
  const [facts, segments] = await Promise.all([
    draftFacts(o.db, o.p.id),
    loadSegments(o.db, o.p.id),
  ]);
  const segment = segments.find((s) => s.id === segmentId);
  try {
    const d = await draftEmail(createServiceClient(), {
      orgId: o.p.orgId,
      propertyId: o.p.id,
      goal: String(goal),
      audience: segment
        ? `${segment.name}: ${segment.text}`
        : describeRules([]),
      facts,
    });
    return {
      ok: true,
      subject: d.subject,
      previewText: d.previewText,
      blocks: d.blocks,
      notes: [...d.toConfirm, ...d.problems],
    };
  } catch (err) {
    const m = err instanceof Error ? err.message : "";
    return no(
      m.includes("tope mensual")
        ? m
        : "Claude no pudo escribir el borrador. Probá de nuevo en un rato.",
    );
  }
}

/** La prueba va solo a la casilla de quien la pide. */
export async function sendTestAction(
  propertyId: string,
  input: { subject: string; previewText: string; blocks: unknown },
): Promise<FormResult> {
  const o = await open(propertyId);
  if (!o) return no(NO_MANAGE);
  const email = o.ctx.user.email;
  if (!email) return no("Tu usuario no tiene un email cargado.");
  const blocks = blocksFrom(input.blocks);
  const property = await loadEmailProperty(o.db, o.p.id);
  const subject = String(input.subject).trim().slice(0, 150);
  if (!subject) return no("Falta el asunto.");
  const mail = await renderCampaign({
    brand: property.brand,
    subject,
    previewText: String(input.previewText).slice(0, 150),
    blocks,
    firstName: "Ana",
    links: previewLinks(blocks, property.brand),
  });
  const sender = await senderFor(o.db, property);
  const r = await sendEmail({
    ...(sender.kind === "live" ? { from: sender.from } : {}),
    to: [email],
    ...mail,
    subject: `[Prueba] ${mail.subject}`,
    idempotencyKey: `prueba:${crypto.randomUUID()}`,
  });
  if (r.status === "failed") return no(`No salió: ${r.error}`);
  return {
    ok: true,
    message:
      r.status === "sent"
        ? `Te la mandamos a ${email}.`
        : `Prueba simulada: todavía no hay un dominio de email activado, así que no salió nada hacia ${email}.`,
  };
}

function runText(r: RunResult, simulated: boolean): string {
  const people = (n: number) => `${n} ${n === 1 ? "persona" : "personas"}`;
  const left =
    r.rejected > 0
      ? ` A ${people(r.rejected)} no, por las reglas de contacto.`
      : "";
  const sent = simulated
    ? `Envío simulado a ${people(r.sent)}: no salió ningún email.`
    : `Enviada a ${people(r.sent)}.`;
  switch (r.state) {
    case "done":
      return `${sent}${left}`;
    case "paused":
      return `Se pausó sola: ${r.why}.`;
    case "blocked":
      return r.why ?? "No puede salir todavía.";
    case "sending":
      return r.nextAt
        ? `Está fuera del horario de envío: sale desde el ${formatDateTime(r.nextAt)}.`
        : `${sent}${left} Quedan ${people(r.pending)} y siguen saliendo de a poco.`;
    default:
      return "Quedó programada.";
  }
}

async function runNow(
  campaignId: string,
  isDemo: boolean,
): Promise<FormResult> {
  const r = await runCampaign(createServiceClient(), campaignId);
  revalidatePath("/email", "layout");
  const message = runText(r, isDemo);
  return r.state === "blocked" ? no(message) : { ok: true, message };
}

/** Programa la campaña. Sin fecha, empieza a salir en el momento. */
/** "Ahora" con un minuto de margen: el reloj de la base puede venir apenas atrasado y la daría por futura. */
const justNow = () => new Date(Date.now() - 60_000).toISOString();

export async function launchCampaignAction(
  propertyId: string,
  campaignId: string,
  input: DraftInput,
  /** "AAAA-MM-DDTHH:MM" en la hora del alojamiento, o vacío para ahora. */
  when: string,
): Promise<FormResult> {
  const o = await open(propertyId);
  if (!o) return no(NO_MANAGE);
  const saved = await saveDraft(o, campaignId, input);
  if (!saved.ok) return saved;
  const { draft } = saved;
  const property = await loadEmailProperty(o.db, o.p.id);
  const problem = contentProblems(draft, linkContext(property.brand))[0];
  if (problem) return no(problem);
  if (!draft.segmentId) return no("Elegí a quién le llega.");
  const sender = await senderFor(o.db, property);
  if (sender.kind === "blocked") return no(sender.why);
  const segment = (await loadSegments(o.db, o.p.id)).find(
    (s) => s.id === draft.segmentId,
  );
  if (!segment?.rules) return no("Ese segmento no se entiende. Creá otro.");
  const { reachable } = await segmentSummary(
    createServiceClient(),
    o.p.id,
    segment.rules,
  );
  if (reachable === 0)
    return no("En ese segmento no hay nadie que haya aceptado recibir emails.");

  const now = new Date();
  let at = now;
  if (when) {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(when);
    if (!m) return no("Elegí el día y la hora.");
    at = localToUtc(m[1]!, m[2]!, property.timezone);
    if (at < now) return no("Esa hora ya pasó. Elegí otra o mandala ahora.");
  }
  const { data, error } = await o.db
    .from("email_campaigns")
    .update({
      status: "scheduled",
      scheduled_at: when ? at.toISOString() : justNow(),
    })
    .eq("id", campaignId)
    .eq("property_id", o.p.id)
    .eq("status", "draft")
    .select("id");
  if (error || !data.length) return no(FAILED);
  if (!when) return runNow(campaignId, o.p.isDemo);
  revalidatePath("/email", "layout");
  return {
    ok: true,
    message: `Programada para el ${formatDateTime(at, property.timezone)}.`,
  };
}

async function openCampaign(fd: FormData) {
  const o = await open(fd.get("propertyId"));
  if (!o) return null;
  const c = await loadCampaign(o.db, o.p.id, str(fd, "campaignId"));
  return c && { ...o, c };
}

async function move(
  o: NonNullable<Awaited<ReturnType<typeof openCampaign>>>,
  from: string[],
  status: string,
): Promise<boolean> {
  const { data, error } = await o.db
    .from("email_campaigns")
    .update({ status, paused_reason: null })
    .eq("id", o.c.id)
    .in("status", from)
    .select("id");
  return !error && data.length === 1;
}

/** Manda lo que está pendiente sin esperar a la tarea de cada 5 minutos. */
export async function continueCampaignAction(
  fd: FormData,
): Promise<FormResult> {
  const o = await openCampaign(fd);
  if (!o) return no(NO_MANAGE);
  if (o.c.status === "paused" && !(await move(o, ["paused"], "sending")))
    return no(FAILED);
  if (o.c.status === "scheduled") {
    const { error } = await o.db
      .from("email_campaigns")
      .update({ scheduled_at: justNow() })
      .eq("id", o.c.id)
      .eq("status", "scheduled");
    if (error) return no(FAILED);
  }
  return runNow(o.c.id, o.p.isDemo);
}

export async function backToDraftAction(fd: FormData): Promise<FormResult> {
  const o = await openCampaign(fd);
  if (!o) return no(NO_MANAGE);
  if (!(await move(o, ["scheduled"], "draft")))
    return no("Ya empezó a salir: la podés cancelar, pero no editar.");
  revalidatePath("/email", "layout");
  return { ok: true, message: "Volvió a borrador." };
}

export async function cancelCampaignAction(fd: FormData): Promise<FormResult> {
  const o = await openCampaign(fd);
  if (!o) return no(NO_MANAGE);
  if (!(await move(o, ["scheduled", "sending", "paused"], "cancelled")))
    return no("Esta campaña ya terminó.");
  const { error } = await createServiceClient()
    .from("email_sends")
    .update({ status: "cancelled", reason: "cancelled" })
    .eq("campaign_id", o.c.id)
    .eq("status", "queued");
  revalidatePath("/email", "layout");
  // La cola no avanza con la campaña cancelada, aunque esto falle.
  return {
    ok: true,
    message: error
      ? "Cancelada."
      : "Cancelada. A los que faltaban no les llega.",
  };
}

export async function duplicateCampaignAction(
  fd: FormData,
): Promise<FormResult> {
  const o = await openCampaign(fd);
  if (!o) return no(NO_MANAGE);
  const { data, error } = await o.db
    .from("email_campaigns")
    .insert({
      ...o.base,
      name: `${o.c.name} (copia)`.slice(0, 120),
      subject: o.c.subject,
      preview_text: o.c.preview_text,
      content: json({ blocks: o.c.blocks }),
      topic: o.c.topic,
      segment_id: o.c.segment_id,
      is_demo: o.p.isDemo,
    })
    .select("id")
    .single();
  if (error) return no(FAILED);
  redirect(`/email/${data.id}`);
}

export async function deleteDraftAction(fd: FormData): Promise<FormResult> {
  const o = await openCampaign(fd);
  if (!o) return no(NO_MANAGE);
  const { data, error } = await o.db
    .from("email_campaigns")
    .delete()
    .eq("id", o.c.id)
    .eq("status", "draft")
    .select("id");
  if (error || !data.length) return no("Solo se pueden borrar borradores.");
  redirect("/email");
}

// ---------- Plantillas ----------

export async function saveTemplateAction(
  propertyId: string,
  name: string,
  blocks: unknown,
): Promise<FormResult> {
  const o = await open(propertyId);
  if (!o) return no(NO_MANAGE);
  const clean = String(name).trim().slice(0, 80);
  if (!clean) return no("Ponele un nombre a la plantilla.");
  const parsed = Blocks.safeParse(blocks);
  if (!parsed.success || !parsed.data.length)
    return no("La plantilla está vacía o tiene un bloque con errores.");
  const { error } = await o.db
    .from("email_templates")
    .insert({ ...o.base, name: clean, blocks: json(parsed.data) });
  if (error) return no(FAILED);
  revalidatePath("/email/plantillas");
  return { ok: true, message: `Plantilla "${clean}" guardada.` };
}

export async function deleteTemplateAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const { data, error } = await o.db
    .from("email_templates")
    .delete()
    .eq("id", str(fd, "id"))
    .eq("property_id", o.p.id)
    .select("id");
  if (error || !data.length) return no("No se pudo borrar.");
  revalidatePath("/email/plantillas");
  return { ok: true, message: "Plantilla borrada." };
}

// ---------- Segmentos ----------

function cleanRules(raw: unknown): Rule[] | null {
  if (!Array.isArray(raw) || raw.length > 10) return null;
  const rules = raw.map((r) =>
    r && typeof r === "object" ? parseRule(r) : null,
  );
  return rules.every((r): r is Rule => r !== null) ? rules : null;
}

export async function countSegmentAction(propertyId: string, raw: unknown) {
  const o = await open(propertyId);
  const rules = cleanRules(raw);
  if (!o || !rules) return null;
  return segmentSummary(createServiceClient(), o.p.id, rules);
}

export async function createSegmentAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const name = str(fd, "name").slice(0, 80);
  if (!name) return no("Ponele un nombre al segmento.");
  let raw: unknown = null;
  try {
    raw = JSON.parse(str(fd, "rules"));
  } catch {
    // Queda en null y cae en el aviso de abajo.
  }
  const rules = cleanRules(raw);
  if (!rules) return no("Completá todas las condiciones.");
  const { error } = await o.db
    .from("segments")
    .insert({ ...o.base, name, definition: json({ reglas: rules }) });
  if (error) return no(FAILED);
  revalidatePath("/email", "layout");
  return { ok: true, message: `Segmento "${name}" guardado.` };
}

export async function deleteSegmentAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const id = str(fd, "id");
  const { data: used } = await o.db
    .from("email_campaigns")
    .select("name")
    .eq("property_id", o.p.id)
    .eq("segment_id", id)
    .eq("status", "scheduled")
    .limit(1);
  if (used?.[0]) return no(`Lo usa la campaña programada "${used[0].name}".`);
  const { data, error } = await o.db
    .from("segments")
    .delete()
    .eq("id", id)
    .eq("property_id", o.p.id)
    .select("id");
  if (error || !data.length) return no("No se pudo borrar.");
  revalidatePath("/email", "layout");
  return { ok: true, message: "Segmento borrado." };
}

// ---------- Ajustes ----------

export async function saveEmailSettingsAction(
  fd: FormData,
): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const property = await loadEmailProperty(o.db, o.p.id);
  const base =
    property.settings && typeof property.settings === "object"
      ? property.settings
      : {};
  const { data, error } = await o.db
    .from("properties")
    .update({
      settings: json({
        ...base,
        email: {
          ...emailSettings(property.settings),
          address: str(fd, "address").slice(0, 200),
          double_opt_in: fd.get("double_opt_in") === "on",
        },
      }),
    })
    .eq("id", o.p.id)
    .select("id");
  if (error || !data.length) return no(FAILED);
  revalidatePath("/email/ajustes");
  return { ok: true, message: "Guardado." };
}

const why = (err: unknown) =>
  `Resend respondió: ${err instanceof Error ? err.message : "sin detalle"}`;

export async function addDomainAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const domain = str(fd, "domain")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  if (!HOSTNAME.test(domain))
    return no("Revisá el dominio. Ejemplo: mail.tuhotel.com");
  const user = str(fd, "user").toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9._-]{0,38}[a-z0-9])?$/.test(user))
    return no("Revisá la dirección. Ejemplo: hola");
  // Un dominio es de un solo alojamiento: se mira en todos, no solo en los propios.
  const service = createServiceClient();
  const { data: taken, error: e0 } = await service
    .from("email_domains")
    .select("id")
    .or(`domain.eq.${domain},property_id.eq.${o.p.id}`)
    .limit(1);
  if (e0) return no(FAILED);
  if (taken.length)
    return no("Ese dominio ya está en uso, o el alojamiento ya tiene uno.");
  let state;
  try {
    state = await createDomain(domain, o.p.isDemo);
  } catch (err) {
    return no(why(err));
  }
  const { error } = await service.from("email_domains").insert({
    ...o.base,
    domain,
    resend_domain_id: state.resendId,
    status: state.status,
    records: json(state.records),
    spf_ok: state.spf,
    dkim_ok: state.dkim,
    dmarc_ok: state.dmarc,
    verified_at: state.status === "verified" ? new Date().toISOString() : null,
    last_checked_at: new Date().toISOString(),
    from_name: str(fd, "fromName").slice(0, 80) || o.p.name,
    from_email: `${user}@${domain}`,
  });
  if (error) return no(FAILED);
  revalidatePath("/email/ajustes");
  return {
    ok: true,
    message: "Listo. Ahora copiá los registros de abajo en tu dominio.",
  };
}

export async function checkDomainAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const { data: d } = await o.db
    .from("email_domains")
    .select("id, domain, resend_domain_id, verified_at")
    .eq("property_id", o.p.id)
    .limit(1)
    .maybeSingle();
  if (!d) return no("Todavía no hay un dominio cargado.");
  if (o.p.isDemo)
    return { ok: true, message: "En la demo el dominio es de ejemplo." };
  const service = createServiceClient();
  let state;
  try {
    // Si se cargó cuando Resend estaba apagado, recién ahora se da de alta de verdad.
    state =
      isResendLive() &&
      (!d.resend_domain_id || d.resend_domain_id.startsWith("simulado-"))
        ? await createDomain(d.domain)
        : await checkDomain(d.domain, d.resend_domain_id ?? "");
  } catch (err) {
    await service
      .from("email_domains")
      .update({
        last_error: why(err).slice(0, 300),
        last_checked_at: new Date().toISOString(),
      })
      .eq("id", d.id);
    revalidatePath("/email/ajustes");
    return no(why(err));
  }
  const { error } = await service
    .from("email_domains")
    .update({
      resend_domain_id: state.resendId,
      status: state.status,
      records: json(state.records),
      spf_ok: state.spf,
      dkim_ok: state.dkim,
      dmarc_ok: state.dmarc,
      verified_at:
        state.status === "verified"
          ? (d.verified_at ?? new Date().toISOString())
          : null,
      last_checked_at: new Date().toISOString(),
      last_error: null,
    })
    .eq("id", d.id);
  if (error) return no(FAILED);
  revalidatePath("/email/ajustes");
  if (state.simulated)
    return {
      ok: true,
      message:
        "Los registros son de ejemplo: falta activar el envío real en Full House OS.",
    };
  return {
    ok: true,
    message:
      state.status === "verified"
        ? state.dmarc
          ? "Dominio verificado. Ya podés mandar campañas."
          : "Dominio verificado. Falta el registro DMARC, que Gmail pide para llegar a la bandeja de entrada."
        : "Todavía no aparece. Los cambios de DNS pueden tardar unas horas: probá más tarde.",
  };
}
