// Cliente HTTP de Channex (API v1, encabezado user-api-key). Sin SDK: fetch directo, inyectable
// para tests y para el modo simulado. Reintenta con espera exponencial ante 429 y errores 5xx,
// respeta Retry-After, lee los encabezados RateLimit y nunca deja la clave en los errores.
import { z } from "zod";
import {
  AriResponseSchema,
  AvailabilityReadSchema,
  ChannexError,
  ListSchema,
  PropertySchema,
  RatePlanSchema,
  RestrictionsReadSchema,
  RevisionSchema,
  RoomTypeSchema,
  SingleSchema,
  type AriResponse,
  type AvailabilityValue,
  type BookingRevision,
  type ChannexProperty,
  type ChannexRatePlan,
  type ChannexRoomType,
  type FetchLike,
  type RestrictionValue,
} from "./types";

export type ClientOptions = {
  fetch?: FetchLike;
  /** Espera base entre reintentos en milisegundos (los tests usan 0). */
  backoffMs?: number;
  retries?: number;
  /** Tope de espera por Retry-After, en milisegundos. */
  maxRetryAfterMs?: number;
  /** Se llama con lo que queda de cada ventana de uso (encabezado RateLimit). */
  onRateLimit?: (r: RateLimitInfo) => void;
};

export type RateLimitInfo = { remaining: number; resetSeconds: number } | null;

/**
 * Lee el encabezado RateLimit (borrador IETF): `"api-key-minute";r=299;t=60, ...`. Devuelve la
 * ventana más ajustada (menos pedidos restantes). Los nombres de política pueden cambiar: se lee
 * genérico.
 */
export function parseRateLimit(
  header: string | null | undefined,
): RateLimitInfo {
  if (!header) return null;
  let best: { remaining: number; resetSeconds: number } | null = null;
  for (const part of header.split(",")) {
    const r = /;\s*r=(\d+)/.exec(part);
    const t = /;\s*t=(\d+)/.exec(part);
    if (!r) continue;
    const info = {
      remaining: Number(r[1]),
      resetSeconds: t ? Number(t[1]) : 60,
    };
    if (!best || info.remaining < best.remaining) best = info;
  }
  return best;
}

const sleep = (ms: number) =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();

/** Saca uuids y códigos largos de la ruta para que el mensaje no lleve datos. */
function safePath(path: string): string {
  return path
    .split("?")[0]
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      ":id",
    );
}

export class ChannexClient {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    private readonly opts: ClientOptions = {},
  ) {}

  private async call(path: string, init: RequestInit = {}): Promise<unknown> {
    const doFetch: FetchLike = this.opts.fetch ?? ((u, i) => fetch(u, i));
    const retries = this.opts.retries ?? 3;
    const base = this.opts.backoffMs ?? 500;
    const maxRetryAfter = this.opts.maxRetryAfterMs ?? 65_000;
    const method = init.method ?? "GET";
    let lastError: ChannexError | null = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      let res: Response;
      try {
        res = await doFetch(
          `${this.baseUrl.replace(/\/$/, "")}/api/v1${path}`,
          {
            ...init,
            headers: {
              "user-api-key": this.apiKey,
              "Content-Type": "application/json",
              accept: "application/json",
            },
            signal: AbortSignal.timeout(30_000),
          },
        );
      } catch (err) {
        lastError = new ChannexError(
          `Sin respuesta de Channex en ${method} ${safePath(path)}: ${err instanceof Error ? err.message : String(err)}`,
        );
        if (attempt < retries) await sleep(base * 2 ** attempt);
        continue;
      }
      this.opts.onRateLimit?.(parseRateLimit(res.headers.get("ratelimit")));
      const text = await res.text();
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = text.slice(0, 500);
      }
      if (res.ok) return body;
      const retryAfter = Number(res.headers.get("retry-after"));
      const bodyRetry =
        body && typeof body === "object" && "retry_after" in body
          ? Number((body as { retry_after: unknown }).retry_after)
          : NaN;
      const waitSeconds =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter
          : Number.isFinite(bodyRetry) && bodyRetry > 0
            ? bodyRetry
            : undefined;
      lastError = new ChannexError(
        `Channex respondió ${res.status} en ${method} ${safePath(path)}`,
        res.status,
        body,
        waitSeconds,
      );
      const retriable = res.status === 429 || res.status >= 500;
      if (!retriable || attempt === retries) break;
      // En 429 Channex no aplica nada hasta que vence el límite: se espera el Retry-After entero.
      if (
        res.status === 429 &&
        waitSeconds &&
        waitSeconds * 1000 > maxRetryAfter
      )
        break;
      await sleep(waitSeconds ? waitSeconds * 1000 : base * 2 ** attempt);
    }
    throw lastError ?? new ChannexError("Error desconocido de Channex");
  }

  private parse<T extends z.ZodTypeAny>(
    schema: T,
    raw: unknown,
    what: string,
  ): z.infer<T> {
    const r = schema.safeParse(raw);
    if (!r.success)
      throw new ChannexError(
        `Respuesta inesperada de Channex (${what})`,
        200,
        raw,
      );
    return r.data;
  }

  // ---------- Propiedades, tipos y planes (aprovisionamiento) ----------

  async listProperties(): Promise<ChannexProperty[]> {
    const raw = await this.call("/properties?pagination[limit]=100");
    return this.parse(ListSchema(PropertySchema), raw, "propiedades").data;
  }

  async getProperty(id: string): Promise<ChannexProperty> {
    const raw = await this.call(`/properties/${encodeURIComponent(id)}`);
    return this.parse(SingleSchema(PropertySchema), raw, "propiedad").data;
  }

  async createProperty(p: {
    title: string;
    currency: string;
    timezone: string;
    propertyType: string;
    country?: string | null;
    city?: string | null;
  }): Promise<ChannexProperty> {
    const raw = await this.call("/properties", {
      method: "POST",
      body: JSON.stringify({
        property: {
          title: p.title.slice(0, 255),
          currency: p.currency,
          timezone: p.timezone,
          property_type: p.propertyType,
          country: p.country ?? undefined,
          city: p.city ?? undefined,
        },
      }),
    });
    return this.parse(SingleSchema(PropertySchema), raw, "propiedad creada")
      .data;
  }

  async listRoomTypes(propertyId: string): Promise<ChannexRoomType[]> {
    const raw = await this.call(
      `/room_types?filter[property_id]=${encodeURIComponent(propertyId)}&pagination[limit]=100`,
    );
    return this.parse(ListSchema(RoomTypeSchema), raw, "tipos").data;
  }

  async createRoomType(r: {
    propertyId: string;
    title: string;
    countOfRooms: number;
    occAdults: number;
    occChildren: number;
    defaultOccupancy: number;
  }): Promise<ChannexRoomType> {
    const raw = await this.call("/room_types", {
      method: "POST",
      body: JSON.stringify({
        room_type: {
          property_id: r.propertyId,
          title: r.title.slice(0, 255),
          count_of_rooms: Math.max(1, r.countOfRooms),
          occ_adults: r.occAdults,
          occ_children: r.occChildren,
          occ_infants: 0,
          default_occupancy: Math.min(r.defaultOccupancy, r.occAdults),
          room_kind: "room",
        },
      }),
    });
    return this.parse(SingleSchema(RoomTypeSchema), raw, "tipo creado").data;
  }

  async updateRoomTypeCount(id: string, countOfRooms: number): Promise<void> {
    await this.call(`/room_types/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify({
        room_type: { count_of_rooms: Math.max(1, countOfRooms) },
      }),
    });
  }

  async listRatePlans(propertyId: string): Promise<ChannexRatePlan[]> {
    const raw = await this.call(
      `/rate_plans?filter[property_id]=${encodeURIComponent(propertyId)}&pagination[limit]=100`,
    );
    return this.parse(ListSchema(RatePlanSchema), raw, "planes").data;
  }

  /**
   * Plan por persona: una opción por cantidad de adultos (1 a máximo), primaria en la ocupación
   * por defecto. Así el precio para 3 o más adultos sale de nuestro adicional por adulto.
   */
  async createRatePlan(r: {
    propertyId: string;
    roomTypeId: string;
    title: string;
    currency: string;
    maxAdults: number;
    defaultOccupancy: number;
  }): Promise<ChannexRatePlan> {
    const primary = Math.min(r.defaultOccupancy, r.maxAdults);
    const options = Array.from({ length: r.maxAdults }, (_, i) => ({
      occupancy: i + 1,
      is_primary: i + 1 === primary,
    }));
    const raw = await this.call("/rate_plans", {
      method: "POST",
      body: JSON.stringify({
        rate_plan: {
          title: r.title.slice(0, 255),
          property_id: r.propertyId,
          room_type_id: r.roomTypeId,
          currency: r.currency,
          sell_mode: "per_person",
          rate_mode: "manual",
          options,
        },
      }),
    });
    return this.parse(SingleSchema(RatePlanSchema), raw, "plan creado").data;
  }

  // ---------- ARI ----------

  /** POST /availability. Hasta 10 por minuto por propiedad. */
  async updateAvailability(values: AvailabilityValue[]): Promise<AriResponse> {
    const raw = await this.call("/availability", {
      method: "POST",
      body: JSON.stringify({ values }),
    });
    return this.parse(AriResponseSchema, raw ?? {}, "disponibilidad");
  }

  /** POST /restrictions (tarifas y restricciones). Hasta 10 por minuto por propiedad. */
  async updateRestrictions(values: RestrictionValue[]): Promise<AriResponse> {
    const raw = await this.call("/restrictions", {
      method: "POST",
      body: JSON.stringify({ values }),
    });
    return this.parse(AriResponseSchema, raw ?? {}, "restricciones");
  }

  async readAvailability(
    propertyId: string,
    from: string,
    to: string,
  ): Promise<Record<string, Record<string, number>>> {
    const raw = await this.call(
      `/availability?filter[property_id]=${encodeURIComponent(propertyId)}&filter[date][gte]=${from}&filter[date][lte]=${to}`,
    );
    return this.parse(AvailabilityReadSchema, raw, "lectura de disponibilidad")
      .data;
  }

  async readRestrictions(
    propertyId: string,
    from: string,
    to: string,
    fields: string[] = [
      "rate",
      "min_stay_arrival",
      "max_stay",
      "closed_to_arrival",
      "closed_to_departure",
      "stop_sell",
    ],
  ): Promise<Record<string, Record<string, Record<string, unknown>>>> {
    const raw = await this.call(
      `/restrictions?filter[property_id]=${encodeURIComponent(propertyId)}&filter[date][gte]=${from}&filter[date][lte]=${to}&filter[restrictions]=${fields.join(",")}`,
    );
    return this.parse(RestrictionsReadSchema, raw, "lectura de restricciones")
      .data;
  }

  // ---------- Reservas ----------

  async getBookingRevision(id: string): Promise<BookingRevision> {
    const raw = await this.call(`/booking_revisions/${encodeURIComponent(id)}`);
    return this.parse(SingleSchema(RevisionSchema), raw, "revisión").data;
  }

  /** Revisiones sin confirmar, de la más vieja a la más nueva. */
  async bookingRevisionsFeed(propertyId?: string): Promise<BookingRevision[]> {
    const q = new URLSearchParams({ "order[inserted_at]": "asc" });
    if (propertyId) q.set("filter[property_id]", propertyId);
    const raw = await this.call(`/booking_revisions/feed?${q.toString()}`);
    return this.parse(ListSchema(RevisionSchema), raw, "feed de revisiones")
      .data;
  }

  /** Confirma la recepción: Channex deja de mandarla. */
  async ackBookingRevision(id: string): Promise<void> {
    await this.call(`/booking_revisions/${encodeURIComponent(id)}/ack`, {
      method: "POST",
    });
  }

  // ---------- Webhooks ----------

  async listWebhooks(): Promise<
    { id: string; attributes: Record<string, unknown> }[]
  > {
    const raw = await this.call("/webhooks?pagination[limit]=100");
    return this.parse(
      ListSchema(
        z.object({
          id: z.string(),
          attributes: z.record(z.string(), z.unknown()),
        }),
      ),
      raw,
      "webhooks",
    ).data;
  }

  /** Webhook de reservas de una propiedad, con un encabezado secreto propio. */
  async createWebhook(w: {
    propertyId: string;
    callbackUrl: string;
    secretHeader: string | null;
  }): Promise<{ id: string }> {
    const raw = await this.call("/webhooks", {
      method: "POST",
      body: JSON.stringify({
        webhook: {
          property_id: w.propertyId,
          callback_url: w.callbackUrl,
          event_mask: "booking",
          is_active: true,
          send_data: true,
          headers: w.secretHeader
            ? { "x-fhos-webhook-secret": w.secretHeader }
            : {},
        },
      }),
    });
    return this.parse(
      SingleSchema(z.object({ id: z.string() })),
      raw,
      "webhook",
    ).data;
  }

  /** Instala una aplicación de Channex en la propiedad (en staging: booking_crs para pruebas). */
  async installApplication(propertyId: string, code: string): Promise<void> {
    try {
      await this.call("/applications/install", {
        method: "POST",
        body: JSON.stringify({
          application_installation: {
            property_id: propertyId,
            application_code: code,
          },
        }),
      });
    } catch (err) {
      // Ya instalada: Channex responde 422. No es un error para nosotros.
      if (err instanceof ChannexError && err.status === 422) return;
      throw err;
    }
  }

  /**
   * Booking CRS (solo pruebas en staging): crea una reserva como si viniera de una OTA. La
   * propiedad tiene que tener instalada la aplicación "Booking CRS".
   */
  async createCrsBooking(booking: Record<string, unknown>): Promise<{
    id: string;
    revisionId: string | null;
  }> {
    const raw = await this.call("/bookings", {
      method: "POST",
      body: JSON.stringify({ booking }),
    });
    const parsed = this.parse(
      SingleSchema(
        z.object({
          id: z.string(),
          attributes: z.looseObject({ revision_id: z.string().nullish() }),
        }),
      ),
      raw,
      "reserva de prueba",
    ).data;
    return { id: parsed.id, revisionId: parsed.attributes.revision_id ?? null };
  }

  /**
   * Booking CRS (solo pruebas en staging): cambia o cancela una reserva creada con
   * createCrsBooking. status "modified" para cambiarla y "cancelled" para cancelarla.
   */
  async updateCrsBooking(id: string, booking: Record<string, unknown>): Promise<{
    status: string;
    revisionId: string | null;
  }> {
    const raw = await this.call(`/bookings/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify({ booking }),
    });
    const parsed = this.parse(
      SingleSchema(
        z.object({
          id: z.string(),
          attributes: z.looseObject({
            status: z.string().nullish(),
            revision_id: z.string().nullish(),
          }),
        }),
      ),
      raw,
      "cambio de reserva de prueba",
    ).data;
    return {
      status: parsed.attributes.status ?? "",
      revisionId: parsed.attributes.revision_id ?? null,
    };
  }
}
