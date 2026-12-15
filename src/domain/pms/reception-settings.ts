// Configuración de recepción de cada alojamiento (properties.settings.reception): qué pide la ficha
// de pasajeros, cuánto tiempo se guarda, qué pasa con los no-shows y las normas de la casa.
import { z } from "zod";

/** Campos que cada municipio o provincia pide distinto. Nombre y apellido van siempre. */
export const REGISTRATION_FIELDS = {
  document: "Tipo y número de documento",
  nationality: "Nacionalidad",
  birth_date: "Fecha de nacimiento",
  address: "Domicilio",
  vehicle_plate: "Patente del vehículo",
  occupation: "Ocupación",
  origin: "De dónde viene",
  destination: "Próximo destino",
} as const;
export type RegistrationField = keyof typeof REGISTRATION_FIELDS;
export const FIELD_MODES = ["required", "optional", "hidden"] as const;
export type FieldMode = (typeof FIELD_MODES)[number];

/** Campos que se guardan en "extra" porque no tienen columna propia. */
export const EXTRA_FIELDS = ["occupation", "origin", "destination"] as const;

const DEFAULT_FIELDS: Record<RegistrationField, FieldMode> = {
  document: "required",
  nationality: "required",
  birth_date: "required",
  address: "required",
  vehicle_plate: "optional",
  occupation: "hidden",
  origin: "hidden",
  destination: "hidden",
};

const mode = (d: FieldMode) => z.enum(FIELD_MODES).catch(d).default(d);
export const ReceptionSettings = z.object({
  fields: z
    .object({
      document: mode(DEFAULT_FIELDS.document),
      nationality: mode(DEFAULT_FIELDS.nationality),
      birth_date: mode(DEFAULT_FIELDS.birth_date),
      address: mode(DEFAULT_FIELDS.address),
      vehicle_plate: mode(DEFAULT_FIELDS.vehicle_plate),
      occupation: mode(DEFAULT_FIELDS.occupation),
      origin: mode(DEFAULT_FIELDS.origin),
      destination: mode(DEFAULT_FIELDS.destination),
    })
    .catch(DEFAULT_FIELDS)
    .default(DEFAULT_FIELDS),
  ask_photo: z.boolean().catch(false).default(false),
  retention_months: z.number().int().min(1).max(120).catch(12).default(12),
  auto_no_show: z.boolean().catch(true).default(true),
  daily_close: z.boolean().catch(true).default(true),
  check_in_time: z.string().regex(/^\d{2}:\d{2}$/).catch("14:00").default("14:00"),
  check_out_time: z.string().regex(/^\d{2}:\d{2}$/).catch("10:00").default("10:00"),
  house_rules: z.string().max(4000).catch("").default(""),
});
export type ReceptionSettings = z.infer<typeof ReceptionSettings>;

export function receptionSettings(settings: unknown): ReceptionSettings {
  const raw = settings && typeof settings === "object" ? (settings as Record<string, unknown>).reception : null;
  return ReceptionSettings.parse(raw && typeof raw === "object" ? raw : {});
}
