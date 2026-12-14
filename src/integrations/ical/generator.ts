// Arma el calendario de exportación de una unidad (iCalendar, RFC 5545) para que Airbnb, Booking
// y otros bloqueen lo que se vendió acá. Sin datos personales: cada evento dice solo "Reservado"
// o "No disponible", con un UID estable. Líneas con CRLF y plegadas a 75 bytes, como pide la norma.

export type ExportEvent = {
  /** Identificador estable (no personal): sirve de UID. */
  id: string;
  kind: "reservation" | "block";
  /** Primera noche ocupada (YYYY-MM-DD). */
  startsOn: string;
  /** Día de salida, no incluido (YYYY-MM-DD). */
  endsOn: string;
};

export const EXPORT_SUMMARY: Record<ExportEvent["kind"], string> = {
  reservation: "Reservado",
  block: "No disponible",
};

function escapeText(v: string): string {
  return v
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Pliega una línea a 75 bytes sin cortar caracteres de varios bytes. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      out.push(cur);
      cur = "";
      curBytes = 0;
      limit = 74; // las líneas de continuación llevan un espacio adelante
    }
    cur += ch;
    curBytes += b;
  }
  if (cur) out.push(cur);
  return out.join("\r\n ");
}

const compactDate = (iso: string) => iso.replace(/-/g, "");

function stamp(now: Date): string {
  return now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** Calendario completo en texto, listo para servir como text/calendar. */
export function buildIcal(
  events: ExportEvent[],
  opts: { calendarName?: string; now?: Date } = {},
): string {
  const now = stamp(opts.now ?? new Date());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Full House OS//Calendario de disponibilidad//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];
  if (opts.calendarName)
    lines.push(`X-WR-CALNAME:${escapeText(opts.calendarName)}`);
  const sorted = [...events].sort((a, b) =>
    a.startsOn === b.startsOn
      ? a.id.localeCompare(b.id)
      : a.startsOn < b.startsOn
        ? -1
        : 1,
  );
  for (const e of sorted) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.kind}-${e.id}@fullhouse-os`,
      `DTSTAMP:${now}`,
      `DTSTART;VALUE=DATE:${compactDate(e.startsOn)}`,
      `DTEND;VALUE=DATE:${compactDate(e.endsOn)}`,
      `SUMMARY:${escapeText(EXPORT_SUMMARY[e.kind])}`,
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
