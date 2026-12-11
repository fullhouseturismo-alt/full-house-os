// Azar con semilla fija, ids estables y fechas en hora argentina para la demo.
// Con la misma semilla, la demo sale siempre igual (relativa al día en que se carga).

export function crearAzar(semilla: number) {
  let s = semilla >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const entre = (min: number, max: number) =>
    min + Math.floor(next() * (max - min + 1));
  const elegir = <T>(lista: readonly T[]): T =>
    lista[Math.floor(next() * lista.length)]!;
  const chance = (p: number) => next() < p;
  /** Elige según pesos: [[valor, peso], ...]. */
  const pesado = <T>(opciones: readonly (readonly [T, number])[]): T => {
    const total = opciones.reduce((a, [, w]) => a + w, 0);
    let r = next() * total;
    for (const [v, w] of opciones) {
      r -= w;
      if (r <= 0) return v;
    }
    return opciones[opciones.length - 1]![0];
  };
  const uuid = () => {
    const h = Array.from({ length: 16 }, () => Math.floor(next() * 256));
    h[6] = (h[6]! & 0x0f) | 0x40;
    h[8] = (h[8]! & 0x3f) | 0x80;
    const x = h.map((b) => b.toString(16).padStart(2, "0")).join("");
    return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
  };
  return { next, entre, elegir, chance, pesado, uuid };
}

export type Azar = ReturnType<typeof crearAzar>;

const DIA = 86_400_000;

/** Fecha local (YYYY-MM-DD) de hoy en Buenos Aires. */
export function hoyLocal(): string {
  return new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
}

export function sumarDias(fecha: string, dias: number): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * DIA)
    .toISOString()
    .slice(0, 10);
}

export function diasEntre(desde: string, hasta: string): number {
  return Math.round(
    (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / DIA,
  );
}

/** Día de la semana: 0 domingo ... 6 sábado. */
export function diaSemana(fecha: string): number {
  return new Date(`${fecha}T00:00:00Z`).getUTCDay();
}

/** Instante UTC (ISO) de una fecha y hora de Buenos Aires (UTC-3, sin horario de verano). */
export function momento(fecha: string, hora: number, minuto = 0): string {
  const hh = String(Math.floor(hora)).padStart(2, "0");
  const mm = String(minuto).padStart(2, "0");
  return new Date(`${fecha}T${hh}:${mm}:00-03:00`).toISOString();
}

export function sumarMinutos(iso: string, minutos: number): string {
  return new Date(Date.parse(iso) + minutos * 60_000).toISOString();
}
