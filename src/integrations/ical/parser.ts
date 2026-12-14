// Lector de iCalendar (RFC 5545) acotado a lo que mandan Airbnb, Booking, Vrbo y otros PMS:
// VEVENT con DTSTART, DTEND o DURATION, UID, SUMMARY y STATUS. Tolera saltos de línea CRLF, LF o
// CR, líneas plegadas (continuación con espacio o tabulación), parámetros entre comillas, TZID,
// horas en UTC y horas "flotantes". Sin librería: node-ical trae rrule y zonas que no usamos.
// Los eventos repetitivos (RRULE) se ignoran y se cuentan: las OTAs no los usan para reservas.
import { addDays, format, parseISO } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { createHash } from "node:crypto";
import type { IcalEvent, IcalParseResult, IcalSkipReason } from "./types";

export const ICAL_LIMITS = {
  maxEvents: 5000,
  /** No se aceptan bloqueos de más de este largo (un evento de 10 años es un error del feed). */
  maxNights: 400,
  /** Horizonte hacia adelante, en días. */
  horizonDays: 730,
};

type Prop = { name: string; params: Record<string, string>; value: string };

/** Despliega líneas plegadas y separa en líneas lógicas. */
export function unfoldLines(text: string): string[] {
  const raw = text.replace(/^﻿/, "").split(/\r\n|\n|\r/);
  const out: string[] = [];
  for (const line of raw) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && out.length > 0) {
      out[out.length - 1] += line.slice(1);
    } else if (line.length > 0) {
      out.push(line);
    }
  }
  return out;
}

/** Separa "NOMBRE;PARAM=valor;PARAM2=\"a:b\":valor" respetando comillas. */
export function parseContentLine(line: string): Prop | null {
  let i = 0;
  let inQuotes = false;
  let colon = -1;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuotes = !inQuotes;
    else if (c === ":" && !inQuotes) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts: string[] = [];
  let cur = "";
  inQuotes = false;
  for (const c of head) {
    if (c === '"') inQuotes = !inQuotes;
    if (c === ";" && !inQuotes) {
      parts.push(cur);
      cur = "";
    } else cur += c;
  }
  parts.push(cur);
  const name = (parts.shift() ?? "").trim().toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  for (const p of parts) {
    const eq = p.indexOf("=");
    if (eq < 0) continue;
    params[p.slice(0, eq).trim().toUpperCase()] = p
      .slice(eq + 1)
      .trim()
      .replace(/^"|"$/g, "");
  }
  return { name, params, value };
}

/** Texto de iCal sin escapes (\n, \, \; \\). */
export function unescapeText(v: string): string {
  return v.replace(/\\([nN,;\\])/g, (_, c: string) =>
    c === "n" || c === "N" ? "\n" : c,
  );
}

function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function isRealDate(y: number, m: number, d: number): boolean {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Convierte un valor DATE o DATE-TIME a fecha calendario (YYYY-MM-DD) en la zona del alojamiento.
 * - Fecha sola: tal cual.
 * - Con Z: instante UTC, pasado a la zona del alojamiento.
 * - Con TZID válido: hora local de esa zona, pasada a la zona del alojamiento.
 * - Flotante o TZID desconocido (por ejemplo nombres de Windows): se toma la fecha escrita.
 * También devuelve si tenía hora, para calcular la salida.
 */
export function toLocalDate(
  prop: Prop,
  propertyTz: string,
): { date: string; hasTime: boolean; time: string } | null {
  const v = prop.value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i);
  if (!m) return null;
  const [, ys, ms, ds, hh, mm, ss, z] = m;
  const y = Number(ys);
  const mo = Number(ms);
  const d = Number(ds);
  if (!isRealDate(y, mo, d)) return null;
  const date = `${ys}-${ms}-${ds}`;
  if (!hh) return { date, hasTime: false, time: "00:00:00" };
  if (Number(hh) > 23 || Number(mm) > 59 || Number(ss ?? "0") > 60) return null;
  const time = `${hh}:${mm}:${ss ?? "00"}`;
  let instant: Date | null = null;
  if (z) instant = new Date(`${date}T${time}Z`);
  else if (prop.params.TZID) {
    const tz = prop.params.TZID.replace(/^\//, "");
    if (validTimeZone(tz)) instant = fromZonedTime(`${date}T${time}`, tz);
  }
  if (!instant || Number.isNaN(instant.getTime()))
    return { date, hasTime: true, time };
  const tz = validTimeZone(propertyTz)
    ? propertyTz
    : "America/Argentina/Buenos_Aires";
  return {
    date: formatInTimeZone(instant, tz, "yyyy-MM-dd"),
    hasTime: true,
    time: formatInTimeZone(instant, tz, "HH:mm:ss"),
  };
}

/** Días de una duración iCal (P1D, P2W, PT36H, P1DT2H). Las horas sueltas suben al día siguiente. */
export function durationDays(v: string): number | null {
  const m = v
    .trim()
    .match(
      /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i,
    );
  if (!m || m[1] === "-") return null;
  const days = Number(m[2] ?? 0) * 7 + Number(m[3] ?? 0);
  const secs =
    Number(m[4] ?? 0) * 3600 + Number(m[5] ?? 0) * 60 + Number(m[6] ?? 0);
  return days + Math.ceil(secs / 86400);
}

function plusDays(iso: string, n: number): string {
  return format(addDays(parseISO(iso), n), "yyyy-MM-dd");
}

function syntheticUid(
  start: string,
  end: string,
  summary: string | null,
): string {
  return `sin-uid-${createHash("sha256")
    .update(`${start}|${end}|${summary ?? ""}`)
    .digest("hex")
    .slice(0, 24)}`;
}

export type ParseOptions = {
  /** Zona del alojamiento, para pasar horas a fechas. */
  timeZone?: string;
  /** Hoy en la zona del alojamiento (YYYY-MM-DD). Los eventos que ya terminaron se descartan. */
  today?: string;
};

/** Lee un calendario y devuelve los eventos como noches ocupadas. */
export function parseIcal(
  text: string,
  opts: ParseOptions = {},
): IcalParseResult {
  const tz = opts.timeZone ?? "America/Argentina/Buenos_Aires";
  const lines = unfoldLines(text);
  if (!lines.some((l) => /^BEGIN:VCALENDAR$/i.test(l.trim())))
    return { ok: false, reason: "not_ical" };

  const today = opts.today ?? formatInTimeZone(new Date(), tz, "yyyy-MM-dd");
  const horizon = plusDays(today, ICAL_LIMITS.horizonDays);
  const skipped: Partial<Record<IcalSkipReason, number>> = {};
  const skip = (r: IcalSkipReason) => {
    skipped[r] = (skipped[r] ?? 0) + 1;
  };
  const byKey = new Map<string, IcalEvent>();
  let rawCount = 0;

  // Pila de componentes: solo se leen propiedades del VEVENT (no de VALARM ni otros adentro).
  const stack: string[] = [];
  let ev: Map<string, Prop> | null = null;

  for (const line of lines) {
    const p = parseContentLine(line);
    if (!p) continue;
    if (p.name === "BEGIN") {
      const comp = p.value.trim().toUpperCase();
      stack.push(comp);
      if (comp === "VEVENT" && stack.length >= 2) ev = new Map();
      continue;
    }
    if (p.name === "END") {
      const comp = stack.pop();
      if (comp === "VEVENT" && ev) {
        rawCount++;
        if (rawCount > ICAL_LIMITS.maxEvents)
          return { ok: false, reason: "too_many_events" };
        const out = buildEvent(ev, tz, today, horizon, skip);
        if (out) byKey.set(out.key, out.event);
        ev = null;
      }
      continue;
    }
    if (ev && stack[stack.length - 1] === "VEVENT" && !ev.has(p.name))
      ev.set(p.name, p);
  }
  return { ok: true, events: [...byKey.values()], skipped };
}

function buildEvent(
  ev: Map<string, Prop>,
  tz: string,
  today: string,
  horizon: string,
  skip: (r: IcalSkipReason) => void,
): { key: string; event: IcalEvent } | null {
  const status = ev.get("STATUS")?.value.trim().toUpperCase();
  if (status === "CANCELLED") {
    skip("cancelled");
    return null;
  }
  if (ev.has("RRULE")) {
    skip("recurring");
    return null;
  }
  const dtStart = ev.get("DTSTART");
  if (!dtStart) {
    skip("no_start");
    return null;
  }
  const start = toLocalDate(dtStart, tz);
  if (!start) {
    skip("bad_date");
    return null;
  }
  let endsOn: string;
  const dtEnd = ev.get("DTEND");
  const duration = ev.get("DURATION");
  if (dtEnd) {
    const end = toLocalDate(dtEnd, tz);
    if (!end) {
      skip("bad_date");
      return null;
    }
    endsOn = end.date;
  } else if (duration) {
    const days = durationDays(duration.value);
    if (days === null) {
      skip("bad_date");
      return null;
    }
    endsOn = plusDays(start.date, Math.max(days, 1));
  } else {
    endsOn = plusDays(start.date, 1);
  }
  // Un evento con horas dentro del mismo día (o salida antes de la llegada) ocupa esa noche.
  if (endsOn <= start.date) endsOn = plusDays(start.date, 1);

  // No se recorta la llegada a hoy: así el bloqueo no cambia todos los días y no se reenvía
  // disponibilidad de más. Lo que ya terminó se descarta.
  const startsOn = start.date;
  if (endsOn <= today) {
    skip("past");
    return null;
  }
  if (startsOn > horizon) {
    skip("too_far");
    return null;
  }
  const from = startsOn < today ? today : startsOn;
  const nights = Math.round(
    (parseISO(endsOn).getTime() - parseISO(from).getTime()) / 86_400_000,
  );
  if (nights > ICAL_LIMITS.maxNights) {
    skip("too_long");
    return null;
  }

  const summaryRaw = ev.get("SUMMARY")?.value;
  const summary = summaryRaw
    ? unescapeText(summaryRaw).trim().slice(0, 500) || null
    : null;
  const uidRaw = ev.get("UID")?.value.trim();
  const baseUid = uidRaw
    ? unescapeText(uidRaw).slice(0, 400)
    : syntheticUid(start.date, endsOn, summary);
  const recurrence = ev.get("RECURRENCE-ID")?.value.trim();
  const uid = recurrence ? `${baseUid}#${recurrence}`.slice(0, 500) : baseUid;
  return { key: uid, event: { uid, startsOn, endsOn, summary } };
}
