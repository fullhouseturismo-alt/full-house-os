// Feriados de Argentina y fines de semana largos, calculados por regla (ley 27.399): los fijos quedan en
// su día y los trasladables se corren al lunes. Los puentes que decreta el gobierno cada año y las
// fiestas de la zona no salen de una regla: el hotel los carga como evento.
import { addDays } from "@/domain/booking/stay";

export type SpecialDate = {
  name: string;
  /** Primera y última noche que mueve. */
  from: string;
  to: string;
  kind: "long_weekend" | "event";
};

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const weekday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();

/** Domingo de Pascua (algoritmo gregoriano anónimo). */
export function easter(y: number): string {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const l = (32 + 2 * (b % 4) + 2 * i - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return iso(y, Math.floor(n / 31), (n % 31) + 1);
}

/** Trasladable: martes y miércoles pasan al lunes anterior; jueves y viernes, al siguiente. */
function movable(day: string): string {
  const w = weekday(day);
  if (w === 2 || w === 3) return addDays(day, 1 - w);
  if (w === 4 || w === 5) return addDays(day, 8 - w);
  return day;
}

export function holidays(y: number): { name: string; day: string }[] {
  const e = easter(y);
  return [
    { name: "Año Nuevo", day: iso(y, 1, 1) },
    { name: "Carnaval", day: addDays(e, -48) },
    { name: "Carnaval", day: addDays(e, -47) },
    { name: "Día de la Memoria", day: iso(y, 3, 24) },
    { name: "Malvinas", day: iso(y, 4, 2) },
    { name: "Semana Santa", day: addDays(e, -2) },
    { name: "Día del Trabajador", day: iso(y, 5, 1) },
    { name: "25 de Mayo", day: iso(y, 5, 25) },
    { name: "Güemes", day: movable(iso(y, 6, 17)) },
    { name: "Día de la Bandera", day: iso(y, 6, 20) },
    { name: "9 de Julio", day: iso(y, 7, 9) },
    { name: "San Martín", day: movable(iso(y, 8, 17)) },
    { name: "Diversidad Cultural", day: movable(iso(y, 10, 12)) },
    { name: "Soberanía Nacional", day: movable(iso(y, 11, 20)) },
    { name: "8 de Diciembre", day: iso(y, 12, 8) },
    { name: "Navidad", day: iso(y, 12, 25) },
  ];
}

/** Fines de semana largos: un feriado que cae viernes o lunes. Se cuentan las noches que se venden. */
export function longWeekends(from: string, to: string): SpecialDate[] {
  const out = new Map<string, SpecialDate>();
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++)
    for (const h of holidays(y)) {
      const w = weekday(h.day);
      // Jueves a sábado si es viernes; viernes a domingo si es lunes.
      const first =
        w === 5 ? addDays(h.day, -1) : w === 1 ? addDays(h.day, -3) : null;
      if (!first) continue;
      const last = addDays(first, 2);
      if (last < from || first > to) continue;
      out.set(first, {
        name: `Fin de semana largo (${h.name})`,
        from: first,
        to: last,
        kind: "long_weekend",
      });
    }
  return [...out.values()].sort((a, b) => a.from.localeCompare(b.from));
}
