// Calendario que lee el vendedor: los próximos días con su día de la semana, este finde y el que
// viene, y los feriados y fines de semana largos de Argentina de los próximos 12 meses. Así no
// calcula fechas de memoria. Todo sale de la fecha del hotel, no de la del servidor. Lógica pura.
import { addDays } from "@/domain/booking/stay";
import { holidays } from "@/domain/revenue/holidays";

const DAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const label = (iso: string) => `${DAYS[weekday(iso)]} ${dm(iso)}`;
const full = (iso: string) => `${label(iso)}/${iso.slice(0, 4)}`;

/** Viernes del finde de la semana en curso. Sábado y domingo ya son "este finde". */
export function thisWeekendFriday(today: string): string {
  const w = weekday(today);
  return w === 6
    ? addDays(today, -1)
    : w === 0
      ? addDays(today, -2)
      : addDays(today, 5 - w);
}

/** Tres o más días libres seguidos (sábado, domingo y feriados pegados). */
export function freeRuns(
  from: string,
  days: number,
): { from: string; to: string; names: string[] }[] {
  const names = new Map(
    [0, 1]
      .flatMap((k) => holidays(Number(from.slice(0, 4)) + k))
      .map((h) => [h.day, h.name]),
  );
  const out: { from: string; to: string; names: string[] }[] = [];
  let run: string[] = [];
  // Se arranca unos días antes por si hoy ya es parte de un fin de semana largo.
  for (let i = -4; i <= days; i++) {
    const day = addDays(from, i);
    if ([0, 6].includes(weekday(day)) || names.has(day)) {
      run.push(day);
      continue;
    }
    const holiday = run.flatMap((d) => names.get(d) ?? []);
    if (run.length >= 3 && holiday.length && run.at(-1)! >= from)
      out.push({
        from: run[0]!,
        to: run.at(-1)!,
        names: [...new Set(holiday)],
      });
    run = [];
  }
  return out;
}

export function calendarText(today: string): string {
  const next = Array.from({ length: 21 }, (_, i) =>
    label(addDays(today, i)),
  ).join(", ");
  const friday = thisWeekendFriday(today);
  const w = weekday(today);
  const monday = addDays(today, w === 0 ? 1 : 8 - w);
  const until = addDays(today, 365);
  const long = freeRuns(today, 365)
    .map((l) => `${l.names.join(" y ")}: del ${full(l.from)} al ${full(l.to)}`)
    .join("; ");
  const years = [Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1];
  const days = years
    .flatMap((y) => [
      ...holidays(y),
      { name: "Reyes (no es feriado)", day: `${y}-01-06` },
    ])
    .filter((h) => h.day >= today && h.day <= until)
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((h) => `${h.name} ${full(h.day)}`)
    .join("; ");
  return `Hoy: ${full(today)}. Mañana: ${full(addDays(today, 1))}.
Próximos días: ${next}.
Este finde: viernes ${dm(friday)} a domingo ${dm(addDays(friday, 2))}. El finde que viene: viernes ${dm(addDays(friday, 7))} a domingo ${dm(addDays(friday, 9))}. La semana que viene empieza el lunes ${dm(monday)}.
Feriados de Argentina: ${days}.
Fines de semana largos (días libres seguidos; muchos llegan la noche anterior, así que confirmá llegada y salida): ${long}.`;
}
