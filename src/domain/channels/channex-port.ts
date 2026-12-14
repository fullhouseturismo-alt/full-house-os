// Lo que el dominio del channel manager necesita de Channex. Se inyecta (cliente real, staging o
// simulado) para que domain/ no llame APIs directo y los tests usen el servidor en memoria.
import type { ChannexClient } from "@/integrations/channex/client";

export type ChannexPort = Pick<
  ChannexClient,
  | "listProperties"
  | "getProperty"
  | "createProperty"
  | "listRoomTypes"
  | "createRoomType"
  | "updateRoomTypeCount"
  | "listRatePlans"
  | "createRatePlan"
  | "updateAvailability"
  | "updateRestrictions"
  | "readAvailability"
  | "readRestrictions"
  | "getBookingRevision"
  | "bookingRevisionsFeed"
  | "ackBookingRevision"
  | "listWebhooks"
  | "createWebhook"
>;

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
