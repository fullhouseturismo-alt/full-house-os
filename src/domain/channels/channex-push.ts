// Envío de disponibilidad, tarifas y restricciones (ARI) a Channex. Dos entradas:
// - dispatchAriOutbox: toma los pedidos `channex_ari` pendientes del outbox (los encola el
//   candado, los bloqueos y las tarifas), los agrupa por alojamiento sin mezclarlos (cada pedido
//   es un segmento: disponibilidad o tarifas, tipos, planes y fechas) y manda solo las celdas que
//   cambiaron: un pedido a /availability si hay cambios de disponibilidad y uno a /restrictions si
//   hay de tarifas. Espera unos segundos sin cambios para juntar los del editor en un solo pedido. Respeta el límite de Channex (10 pedidos por minuto por
//   propiedad en cada endpoint) mirando ari_sync_log; si no hay lugar, deja el pedido para la
//   próxima vuelta. Reintenta con espera exponencial; sin conexión activa lo marca como omitido.
// - pushAri: un envío para un alojamiento (también lo usa la sincronización completa nocturna).
// Todo queda en ari_sync_log y en channel_connections (last_push_at, last_error).
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatInTimeZone } from "date-fns-tz";
import { track } from "@/domain/events/track";
import type { Database, Json } from "@/lib/supabase/database.types";
import {
  addDays,
  buildAriCalls,
  chunk,
  segmentFromPayload,
  segmentsSpan,
  type AriSegment,
  type RatePlanTarget,
} from "./channex-ari";
import { UUID_RE, type ChannexPort } from "./channex-port";

type Db = SupabaseClient<Database>;

/** Límite de Channex por propiedad y endpoint: 10 por minuto. Dejamos margen. */
export const ARI_CALLS_PER_MINUTE = 8;
/** Días de la sincronización completa (Channex pide 500 en la prueba de certificación). */
export const FULL_SYNC_DAYS = Number(process.env.CHANNEX_FULL_SYNC_DAYS ?? 500);
/** Cambios por pedido: un envío normal entra en un solo pedido. */
const VALUES_PER_REQUEST = 5000;
const MAX_ATTEMPTS = 8;

export type PushKind = "push_delta" | "push_full";

export type PushOutcome =
  | { status: "skipped"; reason: string }
  | { status: "deferred"; reason: string }
  | {
      status: "ok" | "partial";
      availabilityValues: number;
      restrictionValues: number;
      taskIds: string[];
      warnings: unknown[];
      from: string;
      to: string;
    }
  | { status: "failed"; error: string; retryAfterSeconds?: number };

export type ChannexConnection = {
  id: string;
  org_id: string;
  property_id: string;
  external_property_id: string;
  status: string;
};

/** Conexión de Channex usable (activa y con id real de Channex), o null. */
export async function activeChannexConnection(
  db: Db,
  propertyId: string,
): Promise<ChannexConnection | null> {
  const { data } = await db
    .from("channel_connections")
    .select("id, org_id, property_id, external_property_id, status")
    .eq("property_id", propertyId)
    .eq("provider", "channex")
    .maybeSingle();
  if (!data || data.status !== "active") return null;
  if (!data.external_property_id || !UUID_RE.test(data.external_property_id))
    return null;
  return { ...data, external_property_id: data.external_property_id };
}

type Mappings = {
  roomTypeByUnitType: Map<string, string>;
  targets: RatePlanTarget[];
};

export async function loadMappings(
  db: Db,
  connectionId: string,
): Promise<Mappings> {
  const { data } = await db
    .from("channel_mappings")
    .select("local_kind, local_id, unit_type_id, external_id, meta")
    .eq("connection_id", connectionId);
  const roomTypeByUnitType = new Map<string, string>();
  const targets: RatePlanTarget[] = [];
  for (const m of data ?? []) {
    if (!UUID_RE.test(m.external_id)) continue;
    if (m.local_kind === "unit_type")
      roomTypeByUnitType.set(m.local_id, m.external_id);
    else if (m.unit_type_id) {
      const meta = (m.meta ?? {}) as {
        sell_mode?: string;
        occupancies?: unknown;
      };
      const occ = Array.isArray(meta.occupancies)
        ? meta.occupancies.filter(
            (n): n is number => Number.isInteger(n) && n > 0,
          )
        : [];
      targets.push({
        unitTypeId: m.unit_type_id,
        ratePlanId: m.local_id,
        externalId: m.external_id,
        sellMode: meta.sell_mode === "per_room" ? "per_room" : "per_person",
        occupancies: occ,
      });
    }
  }
  return { roomTypeByUnitType, targets };
}

/** Hoy en la zona horaria del alojamiento (Channex no acepta fechas pasadas). */
export function todayIn(tz: string, now: Date = new Date()): string {
  return formatInTimeZone(now, tz, "yyyy-MM-dd");
}

/** Pedidos a cada endpoint ARI de esta propiedad en el último minuto. */
async function recentCalls(db: Db, propertyId: string, now: Date) {
  const { data } = await db
    .from("ari_sync_log")
    .select("response")
    .eq("property_id", propertyId)
    .in("kind", ["push_delta", "push_full"])
    .gte("at", new Date(now.getTime() - 60_000).toISOString());
  let availability = 0;
  let restrictions = 0;
  for (const r of data ?? []) {
    const calls = (
      r.response as {
        calls?: { availability?: number; restrictions?: number };
      } | null
    )?.calls;
    availability += calls?.availability ?? 1;
    restrictions += calls?.restrictions ?? 1;
  }
  return { availability, restrictions };
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message.slice(0, 500) : "Error desconocido";
}

export type PushRequest = {
  propertyId: string;
  /**
   * Lo que cambió. Se manda solo eso: un pedido a /availability si algún segmento es de
   * disponibilidad y uno a /restrictions si alguno es de tarifas, cada uno solo con sus celdas.
   */
  segments: AriSegment[];
  kind: PushKind;
  now?: Date;
};

export async function pushAri(
  db: Db,
  port: ChannexPort,
  req: PushRequest,
): Promise<PushOutcome> {
  const now = req.now ?? new Date();
  const conn = await activeChannexConnection(db, req.propertyId);
  if (!conn)
    return { status: "skipped", reason: "sin conexión activa con Channex" };
  const { data: prop } = await db
    .from("properties")
    .select("timezone")
    .eq("id", req.propertyId)
    .single();
  const today = todayIn(
    prop?.timezone ?? "America/Argentina/Buenos_Aires",
    now,
  );
  const maxTo = addDays(today, Math.max(FULL_SYNC_DAYS, 730) - 1);
  // Channex no acepta fechas pasadas ni muy lejanas: se recorta cada segmento.
  const segments = req.segments
    .map((seg) => ({
      ...seg,
      from: seg.from < today ? today : seg.from,
      to: seg.to > maxTo ? maxTo : seg.to,
    }))
    .filter((seg) => seg.from <= seg.to);
  const span = segmentsSpan(segments);
  if (!span) return { status: "skipped", reason: "rango en el pasado" };
  const { from, to } = span;

  const maps = await loadMappings(db, conn.id);
  const typeFilter = (id: string) =>
    !span.unitTypeIds || span.unitTypeIds.includes(id);
  const roomTypeByUnitType = new Map(
    [...maps.roomTypeByUnitType].filter(([id]) => typeFilter(id)),
  );
  const targets = maps.targets.filter((t) => typeFilter(t.unitTypeId));
  const wantsAvailability =
    roomTypeByUnitType.size > 0 &&
    segments.some((seg) => seg.scope !== "rates");
  const wantsRates =
    targets.length > 0 && segments.some((seg) => seg.scope !== "availability");
  if (!wantsAvailability && !wantsRates)
    return { status: "skipped", reason: "sin tipos mapeados" };

  const calls = await recentCalls(db, req.propertyId, now);
  if (
    (wantsAvailability && calls.availability >= ARI_CALLS_PER_MINUTE) ||
    (wantsRates && calls.restrictions >= ARI_CALLS_PER_MINUTE)
  )
    return { status: "deferred", reason: "límite de Channex por minuto" };

  const types = [
    ...new Set([
      ...roomTypeByUnitType.keys(),
      ...targets.map((t) => t.unitTypeId),
    ]),
  ];
  const none = Promise.resolve({ data: [], error: null });
  const [avail, buffers, rates, restrictions] = await Promise.all([
    !wantsAvailability ? none : fetchAllPages((a, b) =>
      db
        .rpc("availability", {
          p_property_id: req.propertyId,
          p_check_in: from,
          p_check_out: addDays(to, 1),
        })
        .range(a, b),
    ),
    !wantsAvailability ? none : db
      .from("inventory_blocks")
      .select("unit_type_id, starts_on, ends_on, channel")
      .eq("property_id", req.propertyId)
      .eq("source", "channel_buffer")
      .lte("starts_on", to)
      .gt("ends_on", from),
    !wantsRates ? none : fetchAllPages((a, b) =>
      db
        .from("rates")
        .select(
          "unit_type_id, rate_plan_id, date, price_cents, extra_adult_cents",
        )
        .eq("property_id", req.propertyId)
        .in("unit_type_id", types)
        .gte("date", from)
        .lte("date", to)
        .order("date")
        .order("unit_type_id")
        .order("rate_plan_id")
        .range(a, b),
    ),
    !wantsRates ? none : fetchAllPages((a, b) =>
      db
        .from("restrictions")
        .select(
          "unit_type_id, rate_plan_id, channel, date, min_nights, max_nights, closed, closed_to_arrival, closed_to_departure",
        )
        .eq("property_id", req.propertyId)
        .in("unit_type_id", types)
        .is("channel", null)
        .gte("date", from)
        .lte("date", to)
        .order("date")
        .order("unit_type_id")
        .order("rate_plan_id")
        .range(a, b),
    ),
  ]);
  if (avail.error) throw avail.error;

  const { availability: availabilityValues, restrictions: restrictionValues } =
    buildAriCalls({
      externalPropertyId: conn.external_property_id,
      segments,
      roomTypeByUnitType,
      targets,
      availability: (avail.data ?? []).map((a) => ({
        unit_type_id: a.unit_type_id,
        night: a.night,
        available: a.available,
      })),
      buffers: buffers.data ?? [],
      rates: (rates.data ?? []).map((r) => ({
        ...r,
        price_cents: Number(r.price_cents),
        extra_adult_cents: Number(r.extra_adult_cents),
      })),
      restrictions: restrictions.data ?? [],
      from,
      to,
    });

  const started = Date.now();
  const taskIds: string[] = [];
  const warnings: unknown[] = [];
  const sent = { availability: 0, restrictions: 0 };
  let outcome: PushOutcome;
  try {
    for (const part of chunk(availabilityValues, VALUES_PER_REQUEST)) {
      const r = await port.updateAvailability(part);
      sent.availability++;
      r.data?.forEach((t) => t.id && taskIds.push(t.id));
      warnings.push(...(r.meta?.warnings ?? []));
    }
    for (const part of chunk(restrictionValues, VALUES_PER_REQUEST)) {
      const r = await port.updateRestrictions(part);
      sent.restrictions++;
      r.data?.forEach((t) => t.id && taskIds.push(t.id));
      warnings.push(...(r.meta?.warnings ?? []));
    }
    outcome = {
      status: warnings.length > 0 ? "partial" : "ok",
      availabilityValues: availabilityValues.length,
      restrictionValues: restrictionValues.length,
      taskIds,
      warnings,
      from,
      to,
    };
  } catch (err) {
    const retryAfter =
      err && typeof err === "object" && "retryAfterSeconds" in err
        ? Number((err as { retryAfterSeconds?: number }).retryAfterSeconds) ||
          undefined
        : undefined;
    outcome = {
      status: "failed",
      error: errorText(err),
      retryAfterSeconds: retryAfter,
    };
  }

  const status =
    outcome.status === "failed"
      ? "failed"
      : outcome.status === "partial"
        ? "partial"
        : "ok";
  await db.from("ari_sync_log").insert({
    org_id: conn.org_id,
    property_id: req.propertyId,
    connection_id: conn.id,
    kind: req.kind,
    date_from: from,
    date_to: to,
    items: availabilityValues.length + restrictionValues.length,
    status,
    duration_ms: Date.now() - started,
    response: {
      calls: sent,
      task_ids: taskIds,
      warnings: warnings.slice(0, 20),
      error: outcome.status === "failed" ? outcome.error : undefined,
    } as Json,
  });
  await db
    .from("channel_connections")
    .update(
      outcome.status === "failed"
        ? { last_error: outcome.error }
        : {
            last_push_at: new Date().toISOString(),
            last_error:
              outcome.status === "partial"
                ? `Channex rechazó ${warnings.length} cambio(s): ${JSON.stringify(warnings[0]).slice(0, 300)}`
                : null,
          },
    )
    .eq("id", conn.id);
  if (outcome.status === "failed")
    await track(db, {
      orgId: conn.org_id,
      propertyId: req.propertyId,
      name: "channel_sync_failed",
      // Uno por alojamiento y hora: una caída larga no llena la lista de eventos.
      dedupKey: `channel_sync_failed:channex:${req.propertyId}:${now.toISOString().slice(0, 13)}`,
      source: "system",
      properties: { provider: "channex", kind: req.kind, error: outcome.error },
    });
  return outcome;
}

/** Supabase devuelve como máximo 1000 filas por pedido: esto trae todas las páginas. */
const PAGE_SIZE = 1000;
export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<{ data: T[]; error: unknown }> {
  const all: T[] = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    const { data, error } = await page(start, start + PAGE_SIZE - 1);
    if (error) return { data: all, error };
    all.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return { data: all, error: null };
  }
}

/** Sincronización completa: todos los tipos, de hoy a FULL_SYNC_DAYS días. */
export async function fullSync(
  db: Db,
  port: ChannexPort,
  propertyId: string,
  now: Date = new Date(),
): Promise<PushOutcome> {
  const { data: prop } = await db
    .from("properties")
    .select("timezone")
    .eq("id", propertyId)
    .single();
  const today = todayIn(
    prop?.timezone ?? "America/Argentina/Buenos_Aires",
    now,
  );
  return pushAri(db, port, {
    propertyId,
    segments: [
      {
        scope: "all",
        unitTypeIds: null,
        ratePlanIds: null,
        from: today,
        to: addDays(today, FULL_SYNC_DAYS - 1),
        dates: null,
      },
    ],
    kind: "push_full",
    now,
  });
}

type AriPayload = {
  property_id: string;
  unit_type_ids?: string[] | null;
  rate_plan_ids?: string[] | null;
  dates?: string[] | null;
  scope?: string;
  from: string;
  to: string;
};

/**
 * Espera desde el último cambio de un alojamiento antes de mandarlo: varios cambios seguidos del
 * editor salen juntos en un solo pedido (Channex lo pide en la certificación). Con cambios que no
 * paran, igual se manda cuando el más viejo tiene ARI_MAX_WAIT_SECONDS.
 */
export const ARI_QUIET_SECONDS = Number(process.env.CHANNEX_ARI_QUIET_SECONDS ?? 10);
/** Tope de espera para juntar cambios: pasado este tiempo desde el primero, se manda igual. */
export const ARI_MAX_WAIT_SECONDS = Number(process.env.CHANNEX_ARI_MAX_WAIT_SECONDS ?? 60);

export type DispatchSummary = {
  rows: number;
  properties: number;
  sent: number;
  skipped: number;
  deferred: number;
  /** Alojamientos con cambios muy recientes: esperan a que se junten. */
  waiting: number;
  failed: number;
};

/** Espera antes del próximo intento: 30 s, 1, 2, 4, 8... minutos (tope 1 hora). */
export function backoffSeconds(attempt: number): number {
  return Math.min(3600, 30 * 2 ** Math.max(0, attempt - 1));
}

export async function dispatchAriOutbox(
  db: Db,
  port: ChannexPort,
  /** orgId: solo la cola de esa organización (tests y acciones de un hotel). */
  opts: {
    now?: Date;
    limit?: number;
    orgId?: string;
    /** Segundos sin cambios antes de mandar (por omisión ARI_QUIET_SECONDS). */
    quietSeconds?: number;
  } = {},
): Promise<DispatchSummary> {
  const now = opts.now ?? new Date();
  let query = db
    .from("outbox")
    .select("id, payload, attempts, created_at")
    .eq("kind", "channex_ari")
    .in("status", ["pending", "failed"])
    // Margen por la diferencia de reloj entre la base (que pone next_attempt_at) y este servidor.
    .lte("next_attempt_at", new Date(now.getTime() + 5_000).toISOString());
  if (opts.orgId) query = query.eq("org_id", opts.orgId);
  const { data: rows } = await query.order("created_at").limit(opts.limit ?? 500);
  const summary: DispatchSummary = {
    rows: rows?.length ?? 0,
    properties: 0,
    sent: 0,
    skipped: 0,
    deferred: 0,
    waiting: 0,
    failed: 0,
  };
  const byProperty = new Map<
    string,
    { id: string; attempts: number; createdAt: string; p: AriPayload }[]
  >();
  for (const r of rows ?? []) {
    const p = r.payload as unknown as AriPayload;
    if (!p?.property_id || !p.from || !p.to) {
      await db
        .from("outbox")
        .update({
          status: "dead",
          last_error: "Pedido sin alojamiento o fechas",
        })
        .eq("id", r.id);
      continue;
    }
    const list = byProperty.get(p.property_id) ?? [];
    list.push({ id: r.id, attempts: r.attempts, createdAt: r.created_at, p });
    byProperty.set(p.property_id, list);
  }
  summary.properties = byProperty.size;

  for (const [propertyId, list] of byProperty) {
    const quiet = (opts.quietSeconds ?? ARI_QUIET_SECONDS) * 1000;
    const times = list.map((x) => new Date(x.createdAt).getTime());
    const newest = Math.max(...times);
    const oldest = Math.min(...times);
    // Solo los pedidos nuevos (los reintentos ya esperaron su turno).
    const fresh = list.some((x) => x.attempts === 0);
    if (
      quiet > 0 &&
      fresh &&
      now.getTime() - newest < quiet &&
      now.getTime() - oldest < ARI_MAX_WAIT_SECONDS * 1000
    ) {
      summary.waiting++;
      continue;
    }
    const ids = list.map((x) => x.id);
    let outcome: PushOutcome;
    try {
      outcome = await pushAri(db, port, {
        segments: list.map((x) => segmentFromPayload(x.p)),
        propertyId,
        kind: "push_delta",
        now,
      });
    } catch (err) {
      outcome = { status: "failed", error: errorText(err) };
    }
    if (outcome.status === "deferred") {
      summary.deferred++;
      continue;
    }
    if (outcome.status === "skipped") {
      summary.skipped++;
      await db
        .from("outbox")
        .update({
          status: "sent",
          sent_at: now.toISOString(),
          last_error: null,
          response: { omitido: outcome.reason } as Json,
        })
        .in("id", ids);
      continue;
    }
    if (outcome.status === "failed") {
      summary.failed++;
      for (const x of list) {
        const attempts = x.attempts + 1;
        const wait = Math.max(
          outcome.retryAfterSeconds ?? 0,
          backoffSeconds(attempts),
        );
        await db
          .from("outbox")
          .update({
            status: attempts >= MAX_ATTEMPTS ? "dead" : "failed",
            attempts,
            last_error: outcome.error,
            next_attempt_at: new Date(
              now.getTime() + wait * 1000,
            ).toISOString(),
          })
          .eq("id", x.id);
      }
      continue;
    }
    summary.sent++;
    await db
      .from("outbox")
      .update({
        status: "sent",
        sent_at: now.toISOString(),
        last_error: null,
        response: {
          status: outcome.status,
          task_ids: outcome.taskIds,
          from: outcome.from,
          to: outcome.to,
        } as Json,
      })
      .in("id", ids);
  }
  return summary;
}

/**
 * Disponibilidad que Channex tiene hoy para el alojamiento, leída de su API, por tipo nuestro y
 * noche ("unitTypeId:AAAA-MM-DD" -> libres). Null si no hay conexión activa o Channex no responde:
 * sirve para mostrar diferencias entre lo propio y lo informado.
 */
export async function reportedAvailability(
  db: Db,
  port: ChannexPort,
  propertyId: string,
  from: string,
  to: string,
): Promise<Map<string, number> | null> {
  const conn = await activeChannexConnection(db, propertyId);
  if (!conn) return null;
  const { roomTypeByUnitType } = await loadMappings(db, conn.id);
  if (roomTypeByUnitType.size === 0) return null;
  let remote: Record<string, Record<string, number>>;
  try {
    remote = await port.readAvailability(conn.external_property_id, from, to);
  } catch {
    return null;
  }
  const out = new Map<string, number>();
  for (const [unitTypeId, roomTypeId] of roomTypeByUnitType)
    for (const [date, n] of Object.entries(remote[roomTypeId] ?? {}))
      if (date >= from && date <= to) out.set(`${unitTypeId}:${date}`, n);
  return out;
}
