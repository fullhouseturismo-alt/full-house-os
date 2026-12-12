// Importador de reservas (migración de un hotel): lee un CSV, adivina qué columna es cada dato,
// y valida fila por fila (fechas, tipo o unidad que existan, montos) antes de crear nada. Todo
// puro: la creación de cada reserva pasa después por createReservation y el candado.
import { parseMoneyToCents } from "@/lib/money";
import type { Database } from "@/lib/supabase/database.types";
import { addDays, diffDays, isIsoDate } from "./calendar";

type Channel = Database["public"]["Enums"]["booking_channel"];

export const MAX_IMPORT_ROWS = 500;

export const IMPORT_FIELDS = [
  "guestName",
  "phone",
  "email",
  "checkIn",
  "checkOut",
  "unit",
  "channel",
  "total",
  "paid",
  "reference",
  "adults",
  "notes",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export const IMPORT_FIELD_LABEL: Record<
  ImportField,
  { label: string; required: boolean; hint: string }
> = {
  guestName: { label: "Huésped", required: true, hint: "Nombre del titular" },
  phone: { label: "Teléfono", required: false, hint: "Con código de área" },
  email: { label: "Email", required: false, hint: "" },
  checkIn: { label: "Llegada", required: true, hint: "Ej. 15/01/2027" },
  checkOut: {
    label: "Salida",
    required: true,
    hint: "Día en que se van",
  },
  unit: {
    label: "Unidad o tipo",
    required: true,
    hint: "Ej. Cabaña 3 o Cabaña Familiar",
  },
  channel: {
    label: "Canal",
    required: false,
    hint: "Booking, Airbnb, directo",
  },
  total: { label: "Total", required: false, hint: "En pesos" },
  paid: { label: "Pagado", required: false, hint: "Seña o lo cobrado" },
  reference: {
    label: "Referencia",
    required: false,
    hint: "Número de reserva del sistema anterior",
  },
  adults: { label: "Personas", required: false, hint: "Adultos" },
  notes: { label: "Notas", required: false, hint: "" },
};

/** Columna del archivo elegida para cada dato (índice), o null si no se usa. */
export type ImportMapping = Record<ImportField, number | null>;

// ---------------------------------------------------------------- CSV

function detectDelimiter(firstLine: string): string {
  const counts = [";", ",", "\t"].map((d) => ({
    d,
    n: firstLine.split(d).length - 1,
  }));
  counts.sort((a, b) => b.n - a.n);
  return counts[0].n > 0 ? counts[0].d : ",";
}

/** Lee un CSV (coma, punto y coma o tabulación, con comillas) como filas de texto. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const delim = detectDelimiter(firstLine);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === "") quoted = true;
    else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows
    .map((r) => r.map((c) => c.trim()))
    .filter((r) => r.some((c) => c !== ""));
}

// ---------------------------------------------------------------- columnas

export function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const ALIASES: Record<ImportField, string[]> = {
  guestName: [
    "huesped",
    "nombre",
    "titular",
    "cliente",
    "pasajero",
    "guest",
    "name",
    "apellido y nombre",
    "nombre y apellido",
  ],
  phone: ["telefono", "tel", "celular", "whatsapp", "movil", "phone"],
  email: ["email", "mail", "correo", "e mail"],
  checkIn: [
    "llegada",
    "check in",
    "checkin",
    "ingreso",
    "entrada",
    "desde",
    "arrival",
    "fecha de llegada",
    "fecha ingreso",
  ],
  checkOut: [
    "salida",
    "check out",
    "checkout",
    "egreso",
    "hasta",
    "departure",
    "fecha de salida",
    "fecha egreso",
  ],
  unit: [
    "unidad",
    "cabana",
    "habitacion",
    "depto",
    "departamento",
    "tipo",
    "room",
    "unit",
    "alojamiento",
  ],
  channel: ["canal", "origen", "fuente", "channel", "source", "ota"],
  total: ["total", "importe", "monto", "precio", "tarifa", "amount"],
  paid: [
    "pagado",
    "sena",
    "cobrado",
    "abonado",
    "anticipo",
    "deposito",
    "paid",
  ],
  reference: [
    "referencia",
    "codigo",
    "numero de reserva",
    "nro reserva",
    "reserva",
    "id",
    "localizador",
    "ref",
  ],
  adults: ["personas", "pax", "adultos", "huespedes", "cantidad"],
  notes: ["notas", "observaciones", "comentarios", "obs", "pedidos"],
};

/** Adivina la columna de cada dato por el nombre del encabezado. */
export function guessMapping(headers: string[]): ImportMapping {
  const norm = headers.map(normalizeText);
  const used = new Set<number>();
  const mapping = Object.fromEntries(
    IMPORT_FIELDS.map((f) => [f, null]),
  ) as ImportMapping;
  // Primero coincidencias exactas, después parciales.
  for (const exact of [true, false]) {
    for (const field of IMPORT_FIELDS) {
      if (mapping[field] !== null) continue;
      const idx = norm.findIndex(
        (h, i) =>
          !used.has(i) &&
          h !== "" &&
          ALIASES[field].some((a) =>
            exact
              ? h === a
              : a.length > 3 && (h.startsWith(a) || h.includes(` ${a}`)),
          ),
      );
      if (idx >= 0) {
        mapping[field] = idx;
        used.add(idx);
      }
    }
  }
  return mapping;
}

// ---------------------------------------------------------------- valores

/** Fecha en formatos comunes de planilla: 2027-01-15, 15/01/2027, 15-01-27, número de Excel. */
export function parseImportDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return validDate(+iso[1], +iso[2], +iso[3]);
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (dmy) {
    const year = dmy[3].length === 2 ? 2000 + +dmy[3] : +dmy[3];
    return validDate(year, +dmy[2], +dmy[1]);
  }
  // Número de serie de Excel (días desde 1899-12-30).
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial > 30000 && serial < 80000) return addDays("1899-12-30", serial);
  }
  return null;
}

function validDate(y: number, m: number, d: number): string | null {
  const v = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isIsoDate(v) ? v : null;
}

/** Monto en centavos: "$ 150.000", "150000", "150.000,50", "150000.5". */
export function parseImportAmount(raw: string): number | null {
  const s = raw.trim().replace(/^(ARS|AR\$)\s*/i, "");
  if (!s) return 0;
  const ar = parseMoneyToCents(s);
  if (ar !== null) return Number(ar);
  const plain = s.replace(/[$\s]/g, "");
  if (/^\d+\.\d{1,2}$/.test(plain)) return Math.round(Number(plain) * 100);
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(plain))
    return Math.round(Number(plain.replace(/,/g, "")) * 100);
  return null;
}

const CHANNEL_ALIASES: [string, Channel][] = [
  ["booking", "booking"],
  ["airbnb", "airbnb"],
  ["expedia", "expedia"],
  ["despegar", "despegar"],
  ["google", "google"],
  ["agoda", "agoda"],
  ["hostelworld", "hostelworld"],
  ["agencia", "agency"],
  ["whatsapp", "direct_whatsapp"],
  ["instagram", "direct_instagram"],
  ["telefono", "direct_phone"],
  ["mail", "direct_email"],
  ["web", "direct_web"],
  ["mostrador", "walk_in"],
  ["puerta", "walk_in"],
  ["directo", "direct_phone"],
  ["particular", "direct_phone"],
];

/** Canal a partir del texto de la planilla. Vacío: teléfono (directo). Desconocido: otro. */
export function parseImportChannel(raw: string): Channel {
  const s = normalizeText(raw);
  if (!s) return "direct_phone";
  return CHANNEL_ALIASES.find(([k]) => s.includes(k))?.[1] ?? "other";
}

// ---------------------------------------------------------------- validación

export type ImportCatalog = {
  unitTypes: { id: string; name: string }[];
  units: { id: string; name: string; code: string; unitTypeId: string }[];
};

export type ImportRow = {
  /** Número de fila en el archivo (1 = encabezado). */
  line: number;
  guestName: string;
  phone: string | null;
  email: string | null;
  checkIn: string;
  checkOut: string;
  unitTypeId: string;
  unitId: string | null;
  channel: Channel;
  totalCents: number;
  paidCents: number;
  reference: string | null;
  adults: number;
  notes: string | null;
};

export type ImportProblem = { line: number; problems: string[] };

export type ImportValidation = {
  rows: ImportRow[];
  problems: ImportProblem[];
};

/** Qué datos obligatorios faltan mapear. Salida o noches: alcanza con uno. */
export function missingFields(mapping: ImportMapping): ImportField[] {
  return IMPORT_FIELDS.filter(
    (f) => IMPORT_FIELD_LABEL[f].required && mapping[f] === null,
  );
}

function matchUnit(
  raw: string,
  catalog: ImportCatalog,
): { unitTypeId: string; unitId: string | null } | null {
  const s = normalizeText(raw);
  if (!s) return null;
  const unit = catalog.units.find(
    (u) => normalizeText(u.name) === s || normalizeText(u.code) === s,
  );
  if (unit) return { unitTypeId: unit.unitTypeId, unitId: unit.id };
  const type = catalog.unitTypes.find((t) => normalizeText(t.name) === s);
  if (type) return { unitTypeId: type.id, unitId: null };
  return null;
}

export function validateImport(
  data: string[][],
  mapping: ImportMapping,
  catalog: ImportCatalog,
  opts: { hasHeader?: boolean; today?: string } = {},
): ImportValidation {
  const hasHeader = opts.hasHeader ?? true;
  const body = (hasHeader ? data.slice(1) : data).slice(0, MAX_IMPORT_ROWS);
  const offset = hasHeader ? 2 : 1;
  const rows: ImportRow[] = [];
  const problems: ImportProblem[] = [];
  const seenRefs = new Set<string>();
  const cell = (r: string[], f: ImportField) => {
    const idx = mapping[f];
    return idx === null ? "" : (r[idx] ?? "").trim();
  };

  body.forEach((r, i) => {
    const line = i + offset;
    const errs: string[] = [];
    const guestName = cell(r, "guestName").slice(0, 120);
    if (!guestName) errs.push("Falta el nombre del huésped.");

    const checkIn = parseImportDate(cell(r, "checkIn"));
    if (!checkIn)
      errs.push(`La llegada "${cell(r, "checkIn")}" no es una fecha.`);
    const checkOut = parseImportDate(cell(r, "checkOut"));
    if (!checkOut)
      errs.push(`La salida "${cell(r, "checkOut")}" no es una fecha.`);
    if (checkIn && checkOut) {
      const nights = diffDays(checkIn, checkOut);
      if (nights < 1)
        errs.push("La salida tiene que ser después de la llegada.");
      else if (nights > 60) errs.push("Más de 60 noches: revisá las fechas.");
      else if (opts.today && checkOut <= opts.today)
        errs.push(
          "Esa estadía ya terminó. El importador carga reservas que todavía no terminaron.",
        );
    }

    const unitRaw = cell(r, "unit");
    const unit = matchUnit(unitRaw, catalog);
    if (!unit)
      errs.push(
        unitRaw
          ? `No hay una unidad ni un tipo llamado "${unitRaw}".`
          : "Falta la unidad o el tipo.",
      );

    const totalCents = parseImportAmount(cell(r, "total"));
    if (totalCents === null)
      errs.push(`El total "${cell(r, "total")}" no es un monto.`);
    const paidCents = parseImportAmount(cell(r, "paid"));
    if (paidCents === null)
      errs.push(`Lo pagado "${cell(r, "paid")}" no es un monto.`);

    const adultsRaw = cell(r, "adults");
    const adults = adultsRaw ? Number.parseInt(adultsRaw, 10) : 2;
    if (!Number.isFinite(adults) || adults < 1 || adults > 30)
      errs.push(`La cantidad de personas "${adultsRaw}" no es válida.`);

    const email = cell(r, "email");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      errs.push(`El email "${email}" no parece válido.`);

    const reference = cell(r, "reference").slice(0, 120) || null;
    if (reference) {
      if (seenRefs.has(reference))
        errs.push(`La referencia ${reference} está repetida en el archivo.`);
      seenRefs.add(reference);
    }

    if (errs.length || !checkIn || !checkOut || !unit) {
      problems.push({ line, problems: errs });
      return;
    }
    rows.push({
      line,
      guestName,
      phone: cell(r, "phone") || null,
      email: email || null,
      checkIn,
      checkOut,
      unitTypeId: unit.unitTypeId,
      unitId: unit.unitId,
      channel: parseImportChannel(cell(r, "channel")),
      totalCents: totalCents ?? 0,
      paidCents: paidCents ?? 0,
      reference,
      adults,
      notes: cell(r, "notes").slice(0, 1000) || null,
    });
  });
  return { rows, problems };
}
