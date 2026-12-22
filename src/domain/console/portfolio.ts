// Consola de Full House: salud del asistente, orden por urgencia y comparación anónima de cada
// alojamiento contra otros del mismo tipo y provincia. Lógica pura.
import type { BotMode } from "@/domain/sales/bot-settings";

export type AssistantHealth = {
  level: "ok" | "check" | "bad" | "off";
  text: string;
};

/** Con menos respuestas que estas en la semana, una falla suelta no alcanza para decir que anda mal. */
const MIN_RUNS = 5;
const BAD_SHARE = 0.1;
const MANY_QUESTIONS = 5;

export function assistantHealth(f: {
  mode: BotMode;
  /** Llamadas del vendedor en 7 días y cuántas fallaron. */
  runs: number;
  failed: number;
  /** Preguntas que no supo contestar y nadie respondió todavía. */
  questions: number;
}): AssistantHealth {
  if (f.mode === "off") return { level: "off", text: "Apagado" };
  if (f.runs >= MIN_RUNS && f.failed / f.runs > BAD_SHARE)
    return { level: "bad", text: `Falló ${f.failed} de ${f.runs} veces` };
  if (f.questions >= MANY_QUESTIONS)
    return { level: "check", text: `${f.questions} preguntas sin respuesta` };
  if (f.failed > 0)
    return {
      level: "check",
      text: `${f.failed} ${f.failed === 1 ? "falla" : "fallas"} en 7 días`,
    };
  return f.runs
    ? { level: "ok", text: "Bien" }
    : { level: "off", text: "Sin actividad en 7 días" };
}

/** Primero lo que tiene más avisos importantes; después más avisos; después menos ocupación. */
export function byUrgency<
  T extends { high: number; medium: number; occupancy: number | null },
>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      b.high - a.high ||
      b.medium - a.medium ||
      (a.occupancy ?? 2) - (b.occupancy ?? 2),
  );
}

export type Comparable = {
  id: string;
  type: string;
  province: string | null;
  isDemo: boolean;
  currency: string;
  occupancy: number | null;
  adrCents: number | null;
  directShare: number | null;
  depositRate: number | null;
};
export const COMPARED = [
  "occupancy",
  "adrCents",
  "directShare",
  "depositRate",
] as const;
export type ComparedKey = (typeof COMPARED)[number];

/** Con menos parecidos se podría adivinar de quién es cada número. */
export const MIN_PEERS = 3;

export type PeerView = {
  /** Cuántos parecidos hay, sin contar al propio. */
  peers: number;
  /** Mediana de los parecidos, o null si no alcanza para mostrarla sin delatar a nadie. */
  median: Record<ComparedKey, number | null>;
};

function median(values: number[]): number | null {
  if (values.length < MIN_PEERS) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Nunca devuelve nombres: solo cuántos son y la mediana. La demo no se mezcla con hoteles reales. */
export function comparePeers(
  me: Comparable,
  all: readonly Comparable[],
): PeerView {
  const peers = all.filter(
    (x) =>
      x.id !== me.id &&
      x.isDemo === me.isDemo &&
      x.type === me.type &&
      x.province !== null &&
      x.province === me.province,
  );
  const of = (k: ComparedKey) =>
    median(
      peers
        // Una tarifa en dólares no se compara con una en pesos.
        .filter((x) => k !== "adrCents" || x.currency === me.currency)
        .flatMap((x) => x[k] ?? []),
    );
  return {
    peers: peers.length,
    median: {
      occupancy: of("occupancy"),
      adrCents: of("adrCents"),
      directShare: of("directShare"),
      depositRate: of("depositRate"),
    },
  };
}
