// Tipos del respaldo iCal: el evento ya convertido a noches (fechas calendario del alojamiento)
// y los resultados de bajar un calendario externo.
import { z } from "zod";

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Evento de un calendario externo, ya en noches: startsOn es la primera noche, endsOn el día de salida. */
export const IcalEventSchema = z
  .object({
    uid: z.string().min(1).max(500),
    startsOn: IsoDate,
    endsOn: IsoDate,
    summary: z.string().max(500).nullable(),
  })
  .refine(
    (e) => e.endsOn > e.startsOn,
    "La salida tiene que ser después de la llegada",
  );
export type IcalEvent = z.infer<typeof IcalEventSchema>;

export type IcalSkipReason =
  | "cancelled"
  | "no_start"
  | "bad_date"
  | "recurring"
  | "past"
  | "too_far"
  | "too_long";

export type IcalParseResult =
  | {
      ok: true;
      events: IcalEvent[];
      skipped: Partial<Record<IcalSkipReason, number>>;
    }
  | { ok: false; reason: "not_ical" | "too_many_events" };

export type IcalFetchResult =
  | { ok: true; text: string; url: string }
  | {
      ok: false;
      reason:
        | "invalid_url"
        | "blocked_host"
        | "dns_failed"
        | "timeout"
        | "too_large"
        | "http_error"
        | "bad_redirect";
      detail?: string;
    };

/** Texto corto para last_error y para la pantalla. */
export const ICAL_ERROR_TEXT: Record<string, string> = {
  invalid_url:
    "La dirección no es válida (tiene que empezar con http o https).",
  blocked_host: "La dirección apunta a una red interna y no se puede usar.",
  dns_failed: "No se encontró el sitio del calendario.",
  timeout: "El calendario tardó demasiado en responder.",
  too_large: "El calendario es demasiado grande.",
  http_error: "El sitio del calendario respondió con error.",
  bad_redirect: "El calendario redirige a una dirección no permitida.",
  not_ical: "La dirección no devolvió un calendario iCal.",
  too_many_events: "El calendario tiene demasiados eventos.",
};
