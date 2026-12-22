// Biblioteca de creativos: qué es cada pieza, cómo se nombra el anuncio, el código que lo identifica en
// WhatsApp y cuáles funcionaron mejor. Lógica pura.
import { z } from "zod";
import { fourParts, type AdMetrics } from "@/domain/metrics/ads";

export const FORMATS = {
  reel: "Reel",
  static: "Foto",
  carousel: "Carrusel",
} as const;
export type Format = keyof typeof FORMATS;
export const FormatSchema = z.enum(["reel", "static", "carousel"]);

export const STATUS = {
  idea: "Idea",
  approved: "Lista para usar",
  published: "Publicada",
  archived: "Archivada",
} as const;
export type CreativeStatus = keyof typeof STATUS;
export const isStatus = (v: string): v is CreativeStatus => v in STATUS;

export const PUBLICATION = {
  draft: "Sin subir",
  uploading: "Subiendo",
  processing: "Meta procesa el video",
  paused: "En pausa, espera aprobación",
  active: "Activo",
  failed: "No se pudo subir",
  discarded: "Descartado",
} as const;
export type PublicationStatus = keyof typeof PUBLICATION;

export const CREATIVES_BUCKET = "creatives";
export const MAX_IMAGE_BYTES = 10_000_000;
export const MAX_VIDEO_BYTES = 50_000_000;
export const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

/** Mira los primeros bytes del archivo: no alcanza con lo que diga el navegador. */
export function fileKind(b: Uint8Array): "image" | "video" | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return "image";
  // MP4 y MOV: la segunda palabra del archivo es "ftyp" (o moov/mdat/wide en algunos MOV viejos).
  const tag = String.fromCharCode(...b.subarray(4, 8));
  return ["ftyp", "moov", "mdat", "wide"].includes(tag) ? "video" : null;
}

/** Ángulo, persona u hotel dentro del nombre: sin la barra que separa las partes. */
const part = (s: string, max: number) =>
  s
    .replace(/[|\n\r\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();

/** Nomenclatura fija: FH | hotel | persona | ángulo | formato | AAAAMMDD. */
export function adName(p: {
  hotel: string;
  persona: string | null;
  angle: string | null;
  format: Format;
  /** AAAA-MM-DD, en la hora del alojamiento. */
  day: string;
}): string {
  return [
    "FH",
    part(p.hotel, 60),
    part(p.persona ?? "", 50) || "General",
    part(p.angle ?? "", 50) || "Sin ángulo",
    FORMATS[p.format],
    p.day.replaceAll("-", ""),
  ].join(" | ");
}

export const MAX_WA = 300;
export const DEFAULT_WA =
  "Hola, vi el anuncio y quiero consultar. Iríamos del __ al __ y somos __ personas.";

/** Qué le falta al mensaje para que la consulta llegue con fechas y personas. */
export function waProblems(message: string): string[] {
  const out: string[] = [];
  if (!/\b(fechas?|del|desde|d[ií]as?|cu[aá]ndo)\b/i.test(message))
    out.push("El mensaje de WhatsApp tiene que preguntar o dejar la fecha.");
  if (!/\b(somos|personas?|cu[aá]ntos|adultos)\b/i.test(message))
    out.push("El mensaje de WhatsApp tiene que decir cuántas personas son.");
  return out;
}

/** El mensaje que sale: con el código, que la bandeja lee y esconde. */
export const waWithCode = (message: string, code: string) =>
  `${message.trim()} ref:${code}`;

export type AdRow = {
  adId: string;
  adsetId: string;
  creativeId: string | null;
  name: string;
  metrics: AdMetrics;
};

/** Con menos consultas calificadas que estas, no se dice que un anuncio ganó. */
export const MIN_TO_WIN = 5;

/**
 * El mejor anuncio de cada conjunto. Nunca se comparan conjuntos distintos: hay un ganador por
 * conjunto, y solo si compitió contra otro. Manda el costo por seña; si hay pocas, la calificada.
 */
export function winners(rows: readonly AdRow[]): AdRow[] {
  const out: AdRow[] = [];
  for (const list of Map.groupBy(rows, (r) => r.adsetId).values()) {
    const live = list.filter((r) => r.metrics.qualified >= MIN_TO_WIN);
    if (list.length < 2 || !live.length) continue;
    const read = fourParts(live.map((r) => ({ ad: r, metrics: r.metrics })));
    const byDeposit = live.every((r) => r.metrics.deposits > 0);
    const best = read.find((r) =>
      byDeposit ? r.position.costPerDeposit === 1 : r.position.cpql === 1,
    );
    if (best) out.push(best.ad);
  }
  return out;
}
