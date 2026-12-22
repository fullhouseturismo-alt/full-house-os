// Filtro final de lo que escribe el vendedor antes de mandarlo: frases prohibidas, nada de
// markdown ni guiones largos, máximo 2 mensajes de 600 caracteres cada uno, y si hubo link de
// pago en el turno, que el texto lo traiga.

export const MAX_MESSAGES = 2;
export const MAX_CHARS = 600;

const BANNED: { re: RegExp; label: string }[] = [
  { re: /excelente pregunta/i, label: "¡Excelente pregunta!" },
  { re: /estoy aqu[ií] para ayudarte/i, label: "Estoy aquí para ayudarte" },
  {
    re: /no dudes en (consultar|escribir|contactar)/i,
    label: "No dudes en consultar",
  },
  { re: /quedo atent[oa]/i, label: "Quedo atento" },
  {
    re: /quedo a (tu |su |vuestra )?(entera )?disposici[oó]n/i,
    label: "Quedo a disposición",
  },
  {
    re: /(^|[.!?¡¿]\s*)(entiendo que|te entiendo|lo entiendo)\b/i,
    label: "Entiendo que",
  },
  { re: /como asistente virtual/i, label: "Como asistente virtual" },
  { re: /en qu[eé] puedo ayudarte hoy/i, label: "¿En qué puedo ayudarte hoy?" },
  { re: /\bengagement\b/i, label: "engagement" },
  { re: /\boptimi[zc]/i, label: "optimizar" },
  { re: /\bpotenci(ar|amos|á)/i, label: "potenciar" },
  { re: /soluciones integrales/i, label: "soluciones integrales" },
  { re: /\bsinergia/i, label: "sinergia" },
  {
    re: /\bno es (solo |solamente )?[^,.]{1,40}, sino\b/i,
    label: "no es X sino Y",
  },
  {
    re: /\b(la única|lo único|la última) (opción|cabaña|unidad|disponible|que (hay|queda|tenemos))/i,
    label: "la única opción (escasez no verificada)",
  },
];

export type FilterResult =
  | { ok: true; messages: string[] }
  | { ok: false; problems: string[]; messages: string[] };

/** Saca markdown y guiones largos sin cambiar el sentido. */
export function cleanText(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/(^|\s)\*(\S.*?\S|\S)\*(?=\s|$|[.,!?])/g, "$1$2")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-•*]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1: $2")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function filterReply(
  raw: string,
  opts: { requiredLinks?: string[] } = {},
): FilterResult {
  const text = cleanText(raw);
  const problems: string[] = [];
  const links = opts.requiredLinks ?? [];
  if (text && links.length && !links.some((l) => text.includes(l)))
    problems.push(`falta el link de pago de la cotización: ${links.at(-1)}`);
  if (!text) problems.push("respuesta vacía");
  for (const b of BANNED)
    if (b.re.test(text)) problems.push(`frase prohibida: ${b.label}`);

  let parts = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > MAX_MESSAGES)
    parts = [parts[0]!, parts.slice(1).join("\n")];
  for (const p of parts)
    if (p.length > MAX_CHARS)
      problems.push(`mensaje de ${p.length} caracteres (máximo ${MAX_CHARS})`);
  return problems.length
    ? { ok: false, problems, messages: parts }
    : { ok: true, messages: parts };
}
