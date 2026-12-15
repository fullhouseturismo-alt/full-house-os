// Ficha de pasajeros: qué datos pide cada alojamiento, validación y hasta cuándo se guardan.
import { addMonths, format, parseISO } from "date-fns";
import { z } from "zod";
import {
  EXTRA_FIELDS,
  type ReceptionSettings,
  type RegistrationField,
} from "./reception-settings";

export const DOCUMENT_TYPES = {
  dni: "DNI",
  passport: "Pasaporte",
  other: "Otro documento",
} as const;
export type DocumentType = keyof typeof DOCUMENT_TYPES;

const text = (max: number) => z.string().trim().max(max).default("");
export const PersonInput = z.object({
  id: z.uuid().nullable().default(null),
  first_name: z.string().trim().min(1).max(80),
  last_name: z.string().trim().min(1).max(80),
  document_type: z.enum(["dni", "passport", "other"]).default("dni"),
  document_number: text(30),
  /** Ya había un número guardado: no hace falta volver a escribirlo. */
  has_document: z.boolean().default(false),
  nationality: text(60),
  birth_date: z.union([z.iso.date(), z.literal("")]).default(""),
  address: text(200),
  vehicle_plate: text(15),
  occupation: text(80),
  origin: text(80),
  destination: text(80),
});
export type Person = z.infer<typeof PersonInput>;

export const RegistrationInput = z.object({
  people: z.array(PersonInput).min(1).max(30),
  arrival_time: z
    .union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), z.literal("")])
    .default(""),
  rules_accepted: z.boolean().default(false),
});
export type RegistrationInput = z.infer<typeof RegistrationInput>;

/** Datos que se piden una vez por estadía: se cargan solo en el primer pasajero. */
export const PRIMARY_ONLY: RegistrationField[] = [
  "address",
  "vehicle_plate",
  "occupation",
  "origin",
  "destination",
];

const MISSING: Record<RegistrationField, string> = {
  document: "el documento",
  nationality: "la nacionalidad",
  birth_date: "la fecha de nacimiento",
  address: "el domicilio",
  vehicle_plate: "la patente",
  occupation: "la ocupación",
  origin: "de dónde viene",
  destination: "el próximo destino",
};

/** Primer dato que falta o no cierra, en criollo. null: está completa. */
export function registrationProblem(
  people: Person[],
  s: ReceptionSettings,
  today: string,
): string | null {
  for (const [i, p] of people.entries()) {
    const who =
      i === 0 ? "quien hizo la reserva" : `${p.first_name} ${p.last_name}`;
    for (const f of Object.keys(s.fields) as RegistrationField[]) {
      if (s.fields[f] !== "required" || (i > 0 && PRIMARY_ONLY.includes(f)))
        continue;
      const value =
        f === "document"
          ? p.document_number || (p.id && p.has_document ? "guardado" : "")
          : p[f];
      if (!value) return `Falta ${MISSING[f]} de ${who}.`;
    }
    if (
      p.document_number &&
      p.document_type === "dni" &&
      !/^\d{7,8}$/.test(p.document_number.replace(/[.\s]/g, ""))
    )
      return `El DNI de ${who} tiene que tener 7 u 8 números.`;
    if (p.birth_date && (p.birth_date > today || p.birth_date < "1900-01-01"))
      return `Revisá la fecha de nacimiento de ${who}.`;
  }
  return null;
}

/** Último día que se guarda la ficha. */
export function retainUntil(checkOut: string, months: number): string {
  return format(addMonths(parseISO(checkOut), months), "yyyy-MM-dd");
}

/** Arma lo que recibe save_guest_registrations. Los campos ocultos no se guardan aunque lleguen. */
export function toRows(
  people: Person[],
  s: ReceptionSettings,
  files: { photos: (string | null)[]; signature: string | null },
) {
  return people.map((p, i) => {
    const on = (f: RegistrationField) =>
      s.fields[f] !== "hidden" && (i === 0 || !PRIMARY_ONLY.includes(f));
    const val = (f: RegistrationField, v: string) => (on(f) && v ? v : null);
    const extra: Record<string, string> = {};
    for (const f of EXTRA_FIELDS) if (on(f) && p[f]) extra[f] = p[f];
    return {
      id: p.id,
      first_name: p.first_name,
      last_name: p.last_name,
      document_type: on("document") ? p.document_type : null,
      document_number: val(
        "document",
        p.document_type === "dni"
          ? p.document_number.replace(/[.\s]/g, "")
          : p.document_number,
      ),
      nationality: val("nationality", p.nationality),
      birth_date: val("birth_date", p.birth_date),
      address: val("address", p.address),
      vehicle_plate: val("vehicle_plate", p.vehicle_plate.toUpperCase()),
      document_photo_path: files.photos[i] ?? null,
      signature_path: i === 0 ? files.signature : null,
      extra,
    };
  });
}
