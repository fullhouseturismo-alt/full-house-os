"use server";
// Acciones de servidor de Channex para la pantalla de Canales: conectar (aprovisionar), crear lo
// que falte, guardar un mapeo a mano, sincronizar ahora y cambiar la fuente de verdad de la
// disponibilidad. Solo dueño, encargado o administrador de Full House (canManage). Validan con zod
// y escriben con la clave secreta (las tablas de canales solo las escriben el sistema y estas
// acciones), siempre acotadas al alojamiento que la persona puede gestionar.
import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  ensureBookingWebhook,
  provisionChannexProperty,
  type ProvisionSummary,
} from "@/domain/channels/channex-provision";
import {
  activeChannexConnection,
  fullSync,
  type PushOutcome,
} from "@/domain/channels/channex-push";
import { UUID_RE } from "@/domain/channels/channex-port";
import { channexApi, channexMode, ChannexError } from "@/integrations/channex";
import { channexNotices } from "@/integrations/channex/notices";
import {
  pullBookingFeed,
  type PullSummary,
} from "@/integrations/channex/webhook";
import { appUrl } from "@/integrations/mercadopago";
import { getPanelContext } from "@/lib/auth";
import { canManage } from "@/lib/permissions";
import { createServiceClient } from "@/lib/supabase/service";

export type ActionResult<T> =
  { ok: true; value: T } | { ok: false; message: string };

const NO_PERMISSION =
  "No tenés permiso para cambiar los canales de este alojamiento.";
const INVALID = "Revisá los datos: hay algún campo inválido.";

async function managedProperty(propertyId: string) {
  const ctx = await getPanelContext();
  const prop = ctx.properties.find((p) => p.id === propertyId);
  if (!prop || !canManage(ctx, prop.orgId, prop.id)) return null;
  return prop;
}

/** Mensaje entendible para la persona; el detalle técnico va a Sentry. */
function failure(err: unknown, area: string): { ok: false; message: string } {
  Sentry.captureException(err, { tags: { area } });
  if (err instanceof ChannexError) {
    if (err.status === 401)
      return {
        ok: false,
        message: "Channex no aceptó la clave de acceso. Avisá a Full House.",
      };
    if (err.status === 429)
      return {
        ok: false,
        message: "Channex pidió esperar un minuto. Probá de nuevo en un rato.",
      };
    return {
      ok: false,
      message: "Channex no respondió bien. Probá de nuevo en unos minutos.",
    };
  }
  return {
    ok: false,
    message: "No se pudo completar. Probá de nuevo en un rato.",
  };
}

const PropertyInput = z.object({ propertyId: z.uuid() });

export type ConnectResult = {
  provision: ProvisionSummary;
  webhook:
    | "creado"
    | "ya estaba"
    | "no hace falta (simulado)"
    | "sin secreto"
    | "sin dirección pública";
  push: PushOutcome["status"];
};

/**
 * Conecta el alojamiento con Channex: crea propiedad, tipos y planes que falten, guarda los
 * mapeos, registra el webhook de reservas y manda la disponibilidad y tarifas completas.
 */
export async function connectChannexAction(input: {
  propertyId: string;
}): Promise<ActionResult<ConnectResult>> {
  const parsed = PropertyInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: INVALID };
  if (!(await managedProperty(parsed.data.propertyId)))
    return { ok: false, message: NO_PERMISSION };
  const db = createServiceClient();
  try {
    const { client, mode } = channexApi();
    const provision = await provisionChannexProperty(
      db,
      client,
      parsed.data.propertyId,
    );
    let webhook: ConnectResult["webhook"] = "no hace falta (simulado)";
    if (mode !== "mock") {
      const secret = process.env.CHANNEX_WEBHOOK_SECRET || null;
      const base = appUrl();
      if (!secret && mode === "live") webhook = "sin secreto";
      // Channex no puede avisar a una dirección local: las reservas entran igual por la lectura de
      // respaldo cada 2 minutos.
      else if (!/^https:\/\//.test(base)) webhook = "sin dirección pública";
      else {
        const w = await ensureBookingWebhook(
          client,
          provision.externalPropertyId,
          `${base}/api/webhooks/channex`,
          secret,
        );
        webhook = w.created ? "creado" : "ya estaba";
      }
    }
    const push = await fullSync(db, client, parsed.data.propertyId);
    revalidatePath("/canales");
    return { ok: true, value: { provision, webhook, push: push.status } };
  } catch (err) {
    return failure(err, "channex-connect");
  }
}

/** Crea en Channex los tipos y planes que falten y completa los mapeos (sin enviar ARI). */
export async function createMissingInChannexAction(input: {
  propertyId: string;
}): Promise<ActionResult<ProvisionSummary>> {
  const parsed = PropertyInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: INVALID };
  if (!(await managedProperty(parsed.data.propertyId)))
    return { ok: false, message: NO_PERMISSION };
  try {
    const value = await provisionChannexProperty(
      createServiceClient(),
      channexApi().client,
      parsed.data.propertyId,
    );
    revalidatePath("/canales");
    return { ok: true, value };
  } catch (err) {
    return failure(err, "channex-provision");
  }
}

const MappingInput = z
  .object({
    propertyId: z.uuid(),
    kind: z.enum(["unit_type", "rate_plan"]),
    localId: z.uuid(),
    /** Para planes de tarifa: el tipo de unidad (en Channex cada plan cuelga de un tipo). */
    unitTypeId: z.uuid().nullable().optional(),
    /** Id de Channex. Vacío o null borra el mapeo. */
    externalId: z.string().trim().max(64).nullable(),
  })
  .refine((m) => m.kind === "unit_type" || !!m.unitTypeId, {
    message: "Falta el tipo de unidad del plan",
  });
export type SaveMappingInput = z.input<typeof MappingInput>;

/** Guarda (o borra) a mano el id de Channex de un tipo de unidad o de un plan por tipo. */
export async function saveChannelMappingAction(
  input: SaveMappingInput,
): Promise<ActionResult<{ saved: boolean }>> {
  const parsed = MappingInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: INVALID };
  const m = parsed.data;
  const prop = await managedProperty(m.propertyId);
  if (!prop) return { ok: false, message: NO_PERMISSION };
  const externalId = m.externalId || null;
  if (externalId && !UUID_RE.test(externalId))
    return {
      ok: false,
      message:
        "El id de Channex tiene el formato de un código largo (uuid). Copialo de Channex.",
    };
  const db = createServiceClient();
  // Lo local tiene que ser de este alojamiento.
  const localTable = m.kind === "unit_type" ? "unit_types" : "rate_plans";
  const { data: local } = await db
    .from(localTable)
    .select("id")
    .eq("id", m.localId)
    .eq("property_id", m.propertyId)
    .maybeSingle();
  if (!local) return { ok: false, message: INVALID };
  const unitTypeId = m.kind === "rate_plan" ? (m.unitTypeId ?? null) : null;
  if (unitTypeId) {
    const { data: t } = await db
      .from("unit_types")
      .select("id")
      .eq("id", unitTypeId)
      .eq("property_id", m.propertyId)
      .maybeSingle();
    if (!t) return { ok: false, message: INVALID };
  }
  let { data: conn } = await db
    .from("channel_connections")
    .select("id")
    .eq("property_id", m.propertyId)
    .eq("provider", "channex")
    .maybeSingle();
  if (!conn) {
    const { data, error } = await db
      .from("channel_connections")
      .insert({
        org_id: prop.orgId,
        property_id: m.propertyId,
        provider: "channex",
        status: "pending",
      })
      .select("id")
      .single();
    if (error || !data) return failure(error, "channex-mapping");
    conn = data;
  }
  let del = db
    .from("channel_mappings")
    .delete()
    .eq("connection_id", conn.id)
    .eq("local_kind", m.kind)
    .eq("local_id", m.localId);
  del = unitTypeId
    ? del.eq("unit_type_id", unitTypeId)
    : del.is("unit_type_id", null);
  await del;
  if (externalId) {
    const { error } = await db.from("channel_mappings").insert({
      org_id: prop.orgId,
      property_id: m.propertyId,
      connection_id: conn.id,
      local_kind: m.kind,
      local_id: m.localId,
      unit_type_id: unitTypeId,
      external_id: externalId,
      // Un plan mapeado a mano puede ser "por habitación": se manda un solo precio.
      meta: m.kind === "rate_plan" ? { sell_mode: "per_room" } : {},
    });
    if (error?.code === "23505")
      return {
        ok: false,
        message: "Ese id de Channex ya está usado en otro mapeo.",
      };
    if (error) return failure(error, "channex-mapping");
  }
  revalidatePath("/canales");
  return { ok: true, value: { saved: !!externalId } };
}

export type SyncResult = { push: PushOutcome; pull: PullSummary | null };

/** Manda ya todo (envío completo) y trae las reservas pendientes de este alojamiento. */
export async function syncChannexNowAction(input: {
  propertyId: string;
}): Promise<ActionResult<SyncResult>> {
  const parsed = PropertyInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: INVALID };
  if (!(await managedProperty(parsed.data.propertyId)))
    return { ok: false, message: NO_PERMISSION };
  const db = createServiceClient();
  try {
    const conn = await activeChannexConnection(db, parsed.data.propertyId);
    if (!conn)
      return {
        ok: false,
        message: "El alojamiento no está conectado con Channex todavía.",
      };
    const { client } = channexApi();
    const push = await fullSync(db, client, parsed.data.propertyId);
    const pull = await pullBookingFeed(
      db,
      { port: client, notices: channexNotices(db) },
      conn.external_property_id,
    );
    revalidatePath("/canales");
    return { ok: true, value: { push, pull } };
  } catch (err) {
    return failure(err, "channex-sync");
  }
}

const SourceInput = z.object({
  propertyId: z.uuid(),
  source: z.enum(["internal", "channex", "pxsol", "ical_only"]),
});

/** Cambia de dónde sale la verdad de la disponibilidad (y con eso la marca de verificada). */
export async function setSourceOfTruthAction(
  input: z.input<typeof SourceInput>,
): Promise<ActionResult<{ source: string }>> {
  const parsed = SourceInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: INVALID };
  if (!(await managedProperty(parsed.data.propertyId)))
    return { ok: false, message: NO_PERMISSION };
  const db = createServiceClient();
  if (parsed.data.source === "channex") {
    const conn = await activeChannexConnection(db, parsed.data.propertyId);
    if (!conn)
      return {
        ok: false,
        message: "Primero conectá el alojamiento con Channex.",
      };
    const { data: p } = await db
      .from("properties")
      .select("is_demo")
      .eq("id", parsed.data.propertyId)
      .single();
    if (channexMode() === "mock" && !p?.is_demo)
      return {
        ok: false,
        message:
          "Channex está en modo simulado: no puede ser la fuente de verdad de un hotel real.",
      };
  }
  const { error } = await db
    .from("properties")
    .update({ source_of_truth: parsed.data.source })
    .eq("id", parsed.data.propertyId);
  if (error) return failure(error, "source-of-truth");
  revalidatePath("/canales");
  revalidatePath("/canales/migracion");
  return { ok: true, value: { source: parsed.data.source } };
}
