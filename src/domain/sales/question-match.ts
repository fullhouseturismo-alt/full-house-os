// Agrupa preguntas que el bot no supo responder: "¿tienen cochera?" y "Tienen cochera??" son la
// misma pregunta. Normaliza el texto (minúsculas, sin acentos, sin signos ni palabras vacías) y
// compara por palabras en común. Lógica pura.

const STOPWORDS = new Set(
  (
    "a al algo algun alguna alguno algunos con como cual cuales de del el ella en es esta este " +
    "esto hay la las le les lo los me mi mis o para pero por puedo puede pueden que se si sin " +
    "su sus te tiene tienen tengo tu un una unas uno unos y ya hola buenas buen dia dias tardes " +
    "noches gracias consulta pregunta queria quiero saber sabes saben ustedes vos usted"
  ).split(" "),
);

/** Palabras clave de la pregunta, sin acentos ni signos, en orden y sin repetir. */
export function questionTokens(text: string): string[] {
  const words = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w))
    // Plural simple: "cocheras" y "cochera" cuentan igual.
    .map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w));
  return [...new Set(words)];
}

export function normalizeQuestion(text: string): string {
  return questionTokens(text).join(" ");
}

/** Parecido entre dos preguntas: palabras en común sobre el total (de 0 a 1). */
export function questionSimilarity(a: string, b: string): number {
  const ta = new Set(questionTokens(a));
  const tb = new Set(questionTokens(b));
  if (!ta.size || !tb.size)
    return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common++;
  return common / (ta.size + tb.size - common);
}

export const SIMILARITY_THRESHOLD = 0.6;

/** La pregunta ya cargada más parecida, si pasa el umbral. */
export function findSimilarQuestion<T extends { question: string }>(
  question: string,
  existing: T[],
  threshold = SIMILARITY_THRESHOLD,
): T | null {
  let best: T | null = null;
  let bestScore = 0;
  for (const e of existing) {
    const s = questionSimilarity(question, e.question);
    if (s > bestScore) {
      best = e;
      bestScore = s;
    }
  }
  return bestScore >= threshold ? best : null;
}
