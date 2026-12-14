// Tipos de la lectura de Pxsol (plan B para hoteles en transición). La forma de la reserva es
// PROPIA: la referencia de endpoints de la API pública v2 de Pxsol no es pública sin cuenta, así
// que esto es la interfaz que espera el resto del sistema. Cuando haya credenciales, client.ts
// traduce la respuesta real a este formato (validada con zod) y nada más cambia.
import { z } from "zod";

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const PxsolReservationSchema = z
  .object({
    /** Id de la reserva en Pxsol (único por hotel). */
    id: z.string().min(1).max(200),
    /** Id del tipo de habitación en Pxsol (se mapea con channel_mappings). */
    roomTypeId: z.string().min(1).max(200),
    checkIn: IsoDate,
    checkOut: IsoDate,
    status: z.enum([
      "confirmed",
      "pending",
      "cancelled",
      "no_show",
      "checked_in",
      "checked_out",
    ]),
    /** Cantidad de habitaciones de ese tipo en la reserva. */
    rooms: z.number().int().min(1).max(50).default(1),
    /** Canal de origen según Pxsol (Booking, motor propio, etc.). Solo informativo. */
    channel: z.string().max(100).nullish(),
  })
  .refine(
    (r) => r.checkOut > r.checkIn,
    "La salida tiene que ser después de la llegada",
  );
export type PxsolReservation = z.infer<typeof PxsolReservationSchema>;

export const PxsolReservationListSchema = z.array(PxsolReservationSchema);

export type PxsolRange = { from: string; to: string };

/** Lo único que necesitamos de Pxsol en el MVP: reservas que tocan un rango de fechas. */
export interface PxsolReader {
  readonly kind: "mock" | "live";
  listReservations(range: PxsolRange): Promise<PxsolReservation[]>;
}

export class PxsolError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "PxsolError";
  }
}
