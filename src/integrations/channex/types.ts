// Tipos y validación (zod) de todo lo que entra desde Channex: respuestas de la API, revisiones de
// reservas y avisos del webhook. API v1 (docs.channex.io), verificada el 14/12/2026.
import { z } from "zod";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export class ChannexError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly body?: unknown,
    /** Segundos a esperar antes de reintentar (429), si Channex los indicó. */
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ChannexError";
  }
}

/** Recurso JSON:API de Channex: { type, id, attributes }. */
export const resource = <T extends z.ZodTypeAny>(attributes: T) =>
  z.object({
    type: z.string().optional(),
    id: z.string(),
    attributes,
  });

export const PropertyAttrs = z.looseObject({
  title: z.string(),
  currency: z.string().nullish(),
  timezone: z.string().nullish(),
  property_type: z.string().nullish(),
});
export const PropertySchema = resource(PropertyAttrs);
export type ChannexProperty = z.infer<typeof PropertySchema>;

export const RoomTypeAttrs = z.looseObject({
  title: z.string(),
  count_of_rooms: z.number().int().nullish(),
  occ_adults: z.number().int().nullish(),
  occ_children: z.number().int().nullish(),
  default_occupancy: z.number().int().nullish(),
});
export const RoomTypeSchema = resource(RoomTypeAttrs).extend({
  relationships: z
    .looseObject({
      property: z.object({ data: z.object({ id: z.string() }) }).optional(),
    })
    .optional(),
});
export type ChannexRoomType = z.infer<typeof RoomTypeSchema>;

export const RatePlanAttrs = z.looseObject({
  title: z.string(),
  sell_mode: z.string().nullish(),
  currency: z.string().nullish(),
  options: z
    .array(
      z.looseObject({
        occupancy: z.number().int(),
        is_primary: z.boolean().nullish(),
      }),
    )
    .nullish(),
});
export const RatePlanSchema = resource(RatePlanAttrs).extend({
  relationships: z
    .looseObject({
      room_type: z.object({ data: z.object({ id: z.string() }) }).optional(),
      property: z.object({ data: z.object({ id: z.string() }) }).optional(),
    })
    .optional(),
});
export type ChannexRatePlan = z.infer<typeof RatePlanSchema>;

export const ListSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    data: z.array(item),
    meta: z
      .looseObject({
        total: z.number().optional(),
        page: z.number().optional(),
        limit: z.number().optional(),
      })
      .optional(),
  });

export const SingleSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ data: item });

/** Respuesta de POST /availability y /restrictions: tareas en segundo plano y advertencias. */
export const AriResponseSchema = z.looseObject({
  data: z
    .array(
      z.looseObject({ id: z.string().optional(), type: z.string().optional() }),
    )
    .nullish(),
  meta: z
    .looseObject({
      message: z.string().optional(),
      warnings: z.array(z.unknown()).optional(),
    })
    .nullish(),
});
export type AriResponse = z.infer<typeof AriResponseSchema>;

/** GET /availability: { data: { room_type_id: { fecha: número } } }. */
export const AvailabilityReadSchema = z.object({
  data: z.record(z.string(), z.record(z.string(), z.number())),
});

/** GET /restrictions: { data: { rate_plan_id: { fecha: { rate, stop_sell, ... } } } }. */
export const RestrictionsReadSchema = z.object({
  data: z.record(
    z.string(),
    z.record(z.string(), z.record(z.string(), z.unknown())),
  ),
});

const Money = z.union([z.string(), z.number()]).transform((v) => String(v));

export const OccupancySchema = z.looseObject({
  adults: z.number().int().min(0).default(0),
  children: z.number().int().min(0).default(0),
  infants: z.number().int().min(0).default(0),
  ages: z.array(z.number().int()).nullish(),
});

export const RevisionRoomSchema = z.looseObject({
  amount: Money.nullish(),
  checkin_date: z.string(),
  checkout_date: z.string(),
  rate_plan_id: z.string().nullish(),
  room_type_id: z.string().nullish(),
  ota_unique_id: z.string().nullish(),
  days: z.record(z.string(), Money).nullish(),
  occupancy: OccupancySchema.nullish(),
});
export type RevisionRoom = z.infer<typeof RevisionRoomSchema>;

export const CustomerSchema = z.looseObject({
  name: z.string().nullish(),
  surname: z.string().nullish(),
  mail: z.string().nullish(),
  phone: z.string().nullish(),
  country: z.string().nullish(),
  city: z.string().nullish(),
  language: z.string().nullish(),
});

export const RevisionAttrs = z.looseObject({
  id: z.string().optional(),
  property_id: z.string(),
  booking_id: z.string(),
  unique_id: z.string().nullish(),
  ota_reservation_code: z.string().nullish(),
  ota_name: z.string().nullish(),
  status: z.enum(["new", "modified", "cancelled"]),
  rooms: z.array(RevisionRoomSchema).default([]),
  customer: CustomerSchema.nullish(),
  occupancy: OccupancySchema.nullish(),
  arrival_date: z.string().nullish(),
  departure_date: z.string().nullish(),
  arrival_hour: z.string().nullish(),
  amount: Money.nullish(),
  ota_commission: Money.nullish(),
  currency: z.string().nullish(),
  notes: z.string().nullish(),
  payment_collect: z.string().nullish(),
  inserted_at: z.string().nullish(),
});
export const RevisionSchema = resource(RevisionAttrs);
export type BookingRevision = z.infer<typeof RevisionSchema>;

/** Aviso del webhook: { event, property_id, user_id, timestamp, payload? }. */
export const WebhookBodySchema = z.looseObject({
  event: z.string(),
  property_id: z.string().nullish(),
  user_id: z.string().nullish(),
  timestamp: z.string().nullish(),
  payload: z
    .looseObject({
      booking_id: z.string().nullish(),
      revision_id: z.string().nullish(),
      property_id: z.string().nullish(),
    })
    .nullish(),
});
export type ChannexWebhookBody = z.infer<typeof WebhookBodySchema>;

/** Cambio de disponibilidad (POST /availability). */
export type AvailabilityValue = {
  property_id: string;
  room_type_id: string;
  availability: number;
} & ({ date: string } | { date_from: string; date_to: string });

/** Cambio de tarifa y restricciones (POST /restrictions). */
export type RestrictionValue = {
  property_id: string;
  rate_plan_id: string;
  rate?: string;
  rates?: { occupancy: number; rate: string }[];
  min_stay_arrival?: number;
  max_stay?: number;
  closed_to_arrival?: boolean;
  closed_to_departure?: boolean;
  stop_sell?: boolean;
} & ({ date: string } | { date_from: string; date_to: string });

/** Pesos con dos decimales en texto ("12345.60") a centavos, sin float. */
export function decimalToCents(v: string | number | null | undefined): number {
  if (v == null || v === "") return 0;
  const s = String(v).trim();
  const m = /^(-)?(\d+)(?:\.(\d{1,}))?$/.exec(s);
  if (!m) throw new ChannexError(`Monto inválido: ${s.slice(0, 20)}`);
  const frac = (m[3] ?? "").padEnd(2, "0");
  // Más de dos decimales: se redondea al centavo, mitades para arriba.
  let cents = BigInt(m[2]) * 100n + BigInt(frac.slice(0, 2));
  if (frac.length > 2 && Number(frac[2]) >= 5) cents += 1n;
  const n = Number(cents);
  return m[1] ? -n : n;
}

/** Centavos a texto decimal ("12345.60"), como lo acepta Channex en rate. */
export function centsToDecimal(cents: number | bigint): string {
  const c = BigInt(cents);
  const neg = c < 0n;
  const abs = neg ? -c : c;
  return `${neg ? "-" : ""}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}`;
}
