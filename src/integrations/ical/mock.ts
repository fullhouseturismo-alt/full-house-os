// Calendario simulado (ICAL_MODE=mock): para probar el respaldo sin salir a internet. Devuelve
// dos o tres reservas plausibles en las próximas semanas, siempre las mismas para la misma URL
// (así la sincronización no cambia nada en cada corrida).
import { addDays, format } from "date-fns";
import { createHash } from "node:crypto";
import type { IcalFetchResult } from "./types";

function seed(url: string): number[] {
  return [...createHash("sha256").update(url).digest()].slice(0, 6);
}

export function mockIcalText(url: string, today: Date = new Date()): string {
  const s = seed(url);
  const events: string[] = [];
  let offset = 3 + (s[0]! % 7);
  const count = 2 + (s[1]! % 2);
  for (let i = 0; i < count; i++) {
    const nights = 1 + (s[2 + i]! % 4);
    const start = addDays(today, offset);
    const end = addDays(start, nights);
    events.push(
      "BEGIN:VEVENT",
      `DTSTART;VALUE=DATE:${format(start, "yyyyMMdd")}`,
      `DTEND;VALUE=DATE:${format(end, "yyyyMMdd")}`,
      `UID:simulado-${s[0]}-${i}@ical.test`,
      "SUMMARY:Reserved",
      "END:VEVENT",
    );
    offset += nights + 4 + (s[5]! % 6);
  }
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Full House OS//Simulado//ES",
    ...events,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export async function mockFetchIcal(url: string): Promise<IcalFetchResult> {
  return { ok: true, text: mockIcalText(url), url };
}
