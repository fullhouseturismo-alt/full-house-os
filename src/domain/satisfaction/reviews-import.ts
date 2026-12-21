// Reseñas pegadas desde una planilla (CSV): fecha, plataforma, puntaje, texto y autor. Cada una lleva
// una clave hecha con su contenido, así subir dos veces el mismo archivo no repite nada.
import { createHash } from "node:crypto";
import { normalizeText, parseCsv, parseImportDate } from "@/domain/pms/import";

export const PLATFORM_LABEL = {
  google: "Google",
  booking: "Booking",
  tripadvisor: "Tripadvisor",
  airbnb: "Airbnb",
} as const;
export type Platform = keyof typeof PLATFORM_LABEL;
/** Puntaje máximo de cada una. */
export const MAX_RATING: Record<Platform, number> = {
  google: 5,
  booking: 10,
  tripadvisor: 5,
  airbnb: 5,
};
export const MAX_REVIEWS = 500;

const COLUMNS = {
  date: ["fecha", "date", "publicada", "dia"],
  platform: ["plataforma", "sitio", "origen", "canal", "platform"],
  rating: ["puntaje", "estrellas", "nota", "calificacion", "rating", "score"],
  text: ["texto", "comentario", "resena", "opinion", "text", "review"],
  author: ["autor", "nombre", "huesped", "author"],
};

export type ReviewRow = {
  platform: Platform;
  external_id: string;
  rating: number | null;
  text: string;
  author: string | null;
  published_at: string;
};
export type ReviewParse =
  | { ok: false; error: string }
  | {
      ok: true;
      rows: ReviewRow[];
      errors: { line: number; message: string }[];
    };

function platformOf(raw: string): Platform | null {
  const v = normalizeText(raw).replace(/ /g, "");
  return (
    (Object.keys(PLATFORM_LABEL) as Platform[]).find((p) => v.includes(p)) ??
    null
  );
}

export function parseReviews(csv: string, today: string): ReviewParse {
  const [head, ...body] = parseCsv(csv);
  if (!head) return { ok: false, error: "El archivo está vacío." };
  const headers = head.map(normalizeText);
  const col = (k: keyof typeof COLUMNS) =>
    headers.findIndex((x) => COLUMNS[k].includes(x));
  const at = {
    date: col("date"),
    platform: col("platform"),
    rating: col("rating"),
    text: col("text"),
    author: col("author"),
  };
  if (at.date < 0 || at.platform < 0 || at.text < 0)
    return {
      ok: false,
      error:
        "La primera fila tiene que decir fecha, plataforma, puntaje, texto y autor.",
    };
  if (body.length > MAX_REVIEWS)
    return { ok: false, error: `Subí hasta ${MAX_REVIEWS} reseñas por vez.` };
  const rows = new Map<string, ReviewRow>();
  const errors: { line: number; message: string }[] = [];
  body.forEach((r, i) => {
    const line = i + 2;
    const fail = (message: string) => errors.push({ line, message });
    const date = parseImportDate(r[at.date] ?? "");
    if (!date || date > today) return fail("la fecha no es válida");
    const platform = platformOf(r[at.platform] ?? "");
    if (!platform)
      return fail(
        "la plataforma tiene que ser Google, Booking, Tripadvisor o Airbnb",
      );
    const text = (r[at.text] ?? "").slice(0, 5000);
    const raw = at.rating < 0 ? "" : (r[at.rating] ?? "").replace(",", ".");
    const rating = raw ? Number(raw) : null;
    if (rating !== null && !(rating > 0 && rating <= MAX_RATING[platform]))
      return fail(
        `el puntaje de ${PLATFORM_LABEL[platform]} va de 1 a ${MAX_RATING[platform]}`,
      );
    if (!text && rating === null) return fail("no tiene texto ni puntaje");
    const author = at.author < 0 ? "" : (r[at.author] ?? "").slice(0, 120);
    const id = `csv-${createHash("sha256")
      .update(
        [
          platform,
          date,
          normalizeText(author),
          normalizeText(text),
          rating ?? "",
        ].join("|"),
      )
      .digest("hex")
      .slice(0, 32)}`;
    rows.set(id, {
      platform,
      external_id: id,
      rating,
      text,
      author: author || null,
      published_at: `${date}T15:00:00Z`,
    });
  });
  return { ok: true, rows: [...rows.values()], errors };
}
