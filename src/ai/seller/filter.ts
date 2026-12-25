// Filtro final de lo que escribe el vendedor antes de mandarlo: frases prohibidas, nada de
// markdown ni guiones largos (salvo el total en negrita), máximo 2 mensajes y las palabras por
// turno del hotel, y el link de pago solo cuando corresponde: si el turno generó uno, tiene que
// estar; si no lo generó, no puede haber ninguno.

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
    re: /quedo a (tu |su |vuestra )?(entera )?disposici[oó]n|a (tu|su) (entera )?disposici[oó]n/i,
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
  // Trato: siempre de vos. "Ya le aviso a la persona" habla de otro y está bien.
  {
    re: /(?<!\p{L})usted(?!\p{L})|¿\s*(le (sirve|interesa|parece|gustar[ií]a|conviene|mando|reservo|aviso|paso|confirmo)|desea|quisiera|prefiere)(?!\p{L})|(?<!\p{L})(aguarde|disculpe|ind[ií]queme|av[ií]seme|d[ií]game|cu[eé]nteme|escr[ií]bame|conf[ií]rmeme|perm[ií]tame|le (comento|informo|recuerdo) que|le agradezco|le (recomiendo|sugiero|ofrezco|propongo)|qued[aá]ndose)(?!\p{L})/iu,
    label: "trato de usted (siempre de vos)",
  },
  {
    re: /(?<!\p{L})(tú|tienes|puedes|quieres|cuéntame|avísame|escríbeme|dime)(?!\p{L})/iu,
    label: "trato de tú (siempre de vos)",
  },
  {
    re: /(?<!\p{L})estimad[oa]s?(?!\p{L})|(?<!\p{L})aguardamos|(^|[.!?¡¿\n]\s*)bienvenid[oa]s?(?!\p{L})|\p{L}[oa]\/[oa]s?(?!\p{L})/iu,
    label: "tono de formulario (estimado, aguardamos, bienvenido/a)",
  },
  {
    re: /(^|[.!?¡¿,\n]\s*)(che|amigo|amiga|genio|genia|bro|crack)\s*([.,!?]|$)|(^|[.!?¡¿\n]\s*)che\s/iu,
    label: "tono demasiado suelto (che, amigo, genio)",
  },
  {
    re: /\p{Lu}{2,}(?:[ ,]+\p{Lu}{2,}){3,}/u,
    label: "frase en mayúsculas",
  },
  {
    re: /\[(total|se[ñn]a|link|web|rese[ñn]as|unidad|fechas|contacto)[^\]]*\]/i,
    label: "quedó un espacio sin completar",
  },
  {
    re: /(?<!\p{L})(TOTAL|SEÑA|LINK)(?!\p{L})/u,
    label: "TOTAL, SEÑA o LINK sin completar",
  },
  {
    re: /no (lo |la |los |las )?tengo cargad/i,
    label: "no lo tengo cargado (habla de datos)",
  },
  {
    re: /debe (de )?(tener|haber|ser) (una |alguna )?promo/i,
    label: "debe tener una promo",
  },
];

export type FilterResult =
  | { ok: true; messages: string[] }
  | {
      ok: false;
      problems: string[];
      messages: string[];
      /** Lo único malo es el largo: después de reintentar se manda igual. */
      onlyLength: boolean;
    };

const URL_RE = /https?:\/\/[^\s)>\]]+/g;
const EMOJI =
  /(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*)/gu;
/** Página propia de la seña o checkout de Mercado Pago. */
export const isPaymentLink = (url: string) =>
  /\/r\/pago\/|mercadopago|mpago\.la/i.test(url);
export const linksIn = (text: string) =>
  (text.match(URL_RE) ?? []).map((u) => u.replace(/[.,;:!?*]+$/, ""));

/** Palabras que lee la persona: los links no cuentan. */
export const countWords = (text: string) =>
  text
    .replace(URL_RE, " ")
    .split(/\s+/)
    .filter((w) => /[\p{L}\d]/u.test(w)).length;

/** Deja como mucho `max` emojis en el turno. */
export function limitEmojis(text: string, max: number): string {
  let left = max;
  return text
    .replace(EMOJI, (e) => (left-- > 0 ? e : ""))
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([.,!?\n])/g, "$1")
    .trim();
}

/** Pone el total en negrita de WhatsApp (*$ 722.000*), una sola vez en el turno. */
export function boldTotal(messages: string[], totals: string[]): string[] {
  let done = false;
  return messages.map((m) => {
    for (const t of totals) {
      if (done) continue;
      // La IA a veces lo escribe pegado ("$258.000"): vale igual y sale como lo escribe el sistema.
      const found = new RegExp(
        t
          .split(/\s+/)
          .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join("\\s*"),
      ).exec(m);
      if (!found) continue;
      const i = found.index;
      const after = m.slice(i + found[0].length);
      // "$ 722.000" no puede partir "$ 722.0001" ni quedar con doble asterisco.
      if (m[i - 1] === "*" || /^\d/.test(after)) continue;
      done = true;
      return `${m.slice(0, i)}*${t}*${after}`;
    }
    return m;
  });
}

/** Mensaje fijo del hotel después de cotizar: va antes de la pregunta de cierre. */
export function withQuoteNote(messages: string[], note: string): string[] {
  const text = note.trim();
  if (!text || messages.some((m) => m.includes(text))) return messages;
  const last = messages.at(-1) ?? "";
  const cut = last.search(/¿[^¿?]*\?[^¿?]*$/);
  const closed =
    cut > 0
      ? `${last.slice(0, cut).trim()}\n${text}\n${last.slice(cut).trim()}`
      : messages.length > 1 && cut === 0
        ? null
        : `${last}\n${text}`.trim();
  if (closed !== null) return [...messages.slice(0, -1), closed];
  return [...messages.slice(0, -2), `${messages.at(-2)}\n${text}`, last];
}

/** Saca markdown y guiones largos sin cambiar el sentido. */
export function cleanText(text: string): string {
  return (
    text
      .replace(/\*\*(.+?)\*\*/g, "*$1*")
      .replace(/__(.+?)__/g, "$1")
      // La negrita solo se usa para plata: *$ 722.000*.
      .replace(/\*([^*\n]+)\*/g, (all, inner: string) =>
        /^\s*(\$|USD|US\$)\s*[\d.,]+\s*$/.test(inner)
          ? `*${inner.trim()}*`
          : inner,
      )
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/^\s*[-•*]\s+/gm, "")
      .replace(/^\s*\d+[.)]\s+/gm, "")
      .replace(/\s*[—–]\s*/g, ", ")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1: $2")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

export function filterReply(
  raw: string,
  opts: {
    requiredLinks?: string[];
    /** Palabras por turno. Sin valor no se controla. */
    maxWords?: number;
    maxEmojis?: number;
    /** Un solo mensaje (respuesta reducida). */
    maxMessages?: number;
  } = {},
): FilterResult {
  const clean = cleanText(raw);
  const text =
    opts.maxEmojis === undefined ? clean : limitEmojis(clean, opts.maxEmojis);
  const problems: string[] = [];
  const lengthProblems: string[] = [];
  const links = opts.requiredLinks ?? [];
  if (
    opts.requiredLinks &&
    linksIn(text).some((u) => isPaymentLink(u) && !links.includes(u))
  )
    problems.push(
      "trae un link de pago que no corresponde a este turno: sacalo (el link va recién cuando la persona acepta la cotización)",
    );
  if (text && links.length && !links.some((l) => text.includes(l)))
    problems.push(`falta el link de pago de la cotización: ${links.at(-1)}`);
  if (!text) problems.push("respuesta vacía");
  // Un link no es texto: "/pago/a1..." no es una barra de género.
  const words_ = text.replace(URL_RE, " ");
  for (const b of BANNED)
    if (b.re.test(words_)) problems.push(`frase prohibida: ${b.label}`);

  let parts = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const maxMessages = opts.maxMessages ?? MAX_MESSAGES;
  if (parts.length > maxMessages)
    parts =
      maxMessages === 1
        ? [parts.join("\n")]
        : [parts[0]!, parts.slice(1).join("\n")];
  const words = countWords(text);
  if (opts.maxWords && words > opts.maxWords)
    lengthProblems.push(
      `${words} palabras (máximo ${opts.maxWords} en todo el turno)`,
    );
  for (const p of parts)
    if (p.length > MAX_CHARS)
      problems.push(`mensaje de ${p.length} caracteres (máximo ${MAX_CHARS})`);
  return problems.length || lengthProblems.length
    ? {
        ok: false,
        problems: [...problems, ...lengthProblems],
        messages: parts,
        onlyLength: !problems.length,
      }
    : { ok: true, messages: parts };
}
