// Historial de consultas de La Guarida (exportación de GoHighLevel): lo parsea, lo anonimiza y
// saca dos cosas, sin un solo dato personal: agregados para analítica y casos de prueba para la
// suite golden del vendedor (solo los mensajes de los huéspedes, con fechas llevadas a futuro).
// Del personal se toma solo el tono; precios y políticas de esos chats no se usan nunca.

export type Role = "guest" | "hotel";

export type RawMessage = {
  at: string; // "YYYY-MM-DD HH:MM:SS" en -03:00
  role: Role;
  text: string;
  audio: boolean;
  file: boolean;
  headline: string | null;
};

export type Lead = {
  number: number;
  status: string;
  name: string;
  source: string;
  messages: RawMessage[];
};

const HEADER = /^===== INICIO Lead (\d+) \[([^\]]+)\] - (.*?) =====\s*$/;
const MSG =
  /^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) -03:00\]\s+(CLIENTE|LA GUARIDA)\s*$/;

/** Separa el texto exportado en consultas con sus mensajes. */
export function parseExport(raw: string): Lead[] {
  const lines = raw.replace(/^﻿/, "").split(/\r?\n/);
  const leads: Lead[] = [];
  let lead: Lead | null = null;
  let msg: { at: string; role: Role; lines: string[] } | null = null;

  const flush = () => {
    if (!lead || !msg) return;
    let headline: string | null = null;
    let audio = false;
    let file = false;
    const kept: string[] = [];
    for (const l of msg.lines) {
      const h = l.match(/^\*Headline:\*\s*(.*)$/);
      if (h) {
        headline = h[1]!.trim() || null;
        continue;
      }
      if (/^\*Source URL:\*/.test(l)) continue;
      if (/^\[Audio\]\s*$/.test(l.trim())) {
        audio = true;
        continue;
      }
      if (/\.(pdf|jpe?g|png|mp4|docx?)\s*$/i.test(l.trim())) file = true;
      kept.push(l);
    }
    lead.messages.push({
      at: msg.at,
      role: msg.role,
      text: kept.join("\n").trim(),
      audio,
      file,
      headline,
    });
    msg = null;
  };

  for (const line of lines) {
    const h = line.match(HEADER);
    if (h) {
      flush();
      const parts = h[3]!.split(" - ");
      lead = {
        number: Number(h[1]),
        status: h[2]!,
        name: parts[0]!.trim(),
        source: parts.slice(1).join(" - ").trim(),
        messages: [],
      };
      leads.push(lead);
      continue;
    }
    if (/^===== FIN Lead/.test(line)) {
      flush();
      lead = null;
      continue;
    }
    if (!lead) continue;
    const m = line.match(MSG);
    if (m) {
      flush();
      msg = {
        at: m[1]!,
        role: m[2] === "CLIENTE" ? "guest" : "hotel",
        lines: [],
      };
      continue;
    }
    if (msg) msg.lines.push(line);
  }
  flush();
  return leads;
}

// ---------- Anonimización ----------

/** Nombres frecuentes en Argentina para detectar nombres sueltos en el texto. */
const COMMON_NAMES = [
  "Agustina",
  "Alejandra",
  "Alejandro",
  "Alicia",
  "Ana",
  "Andrea",
  "Andrés",
  "Ariel",
  "Beatriz",
  "Bruno",
  "Camila",
  "Carla",
  "Carlos",
  "Carolina",
  "Cecilia",
  "Claudia",
  "Cristian",
  "Daniel",
  "Daniela",
  "Diego",
  "Eduardo",
  "Elena",
  "Emilia",
  "Esteban",
  "Eugenia",
  "Fabián",
  "Facundo",
  "Federico",
  "Fernanda",
  "Fernando",
  "Florencia",
  "Franco",
  "Gabriel",
  "Gabriela",
  "Gastón",
  "Gisela",
  "Graciela",
  "Guillermo",
  "Gustavo",
  "Hernán",
  "Horacio",
  "Ignacio",
  "Jorge",
  "José",
  "Juan",
  "Julia",
  "Julián",
  "Juliana",
  "Laura",
  "Leandro",
  "Leonardo",
  "Lorena",
  "Lucas",
  "Lucía",
  "Luciana",
  "Luis",
  "Marcela",
  "Marcelo",
  "Marcos",
  "María",
  "Mariana",
  "Mariano",
  "Martín",
  "Martina",
  "Matías",
  "Mauricio",
  "Melina",
  "Micaela",
  "Milagros",
  "Miguel",
  "Mónica",
  "Natalia",
  "Nicolás",
  "Noelia",
  "Norma",
  "Pablo",
  "Patricia",
  "Paula",
  "Romina",
  "Rodrigo",
  "Roberto",
  "Rubén",
  "Sabrina",
  "Santiago",
  "Sebastián",
  "Silvia",
  "Silvina",
  "Sofía",
  "Soledad",
  "Susana",
  "Valeria",
  "Valentina",
  "Verónica",
  "Virginia",
  "Walter",
  "Ximena",
  "Ailen",
  "Agustín",
  "Belén",
  "Brenda",
  "Celeste",
  "Javier",
  "Joaquín",
  "Karina",
  "Liliana",
  "Lautaro",
  "Marina",
  "Miriam",
  "Nadia",
  "Omar",
  "Oscar",
  "Raúl",
  "Ricardo",
  "Sergio",
  "Tomás",
  "Vanesa",
  "Yanina",
  "Yamila",
];

/** Palabras que parecen nombres pero son lugares o palabras comunes: no se tocan. */
const KEEP = new Set(
  [
    "rosario",
    "mercedes",
    "victoria",
    "paz",
    "luz",
    "sol",
    "pilar",
    "dolores",
    "capilla",
    "córdoba",
    "cordoba",
    "carlos paz",
    "hola",
    "buen",
    "buenas",
    "gracias",
    "meta",
    "spa",
    "guarida",
    "hotel",
    "adultos",
    "febrero",
    "administracion",
    "administración",
    "señora",
    "san",
    "santa",
    "monte",
    "cosquín",
    "uritorco",
    "la",
    "el",
    "los",
    "las",
    "del",
  ].map((w) => w.toLowerCase()),
);

const FAKE_NAMES = [
  "Laura",
  "Pablo",
  "Marina",
  "Diego",
  "Carla",
  "Javier",
  "Florencia",
  "Martín",
  "Silvina",
  "Gonzalo",
  "Romina",
  "Hernán",
  "Valeria",
  "Ezequiel",
  "Natalia",
  "Germán",
  "Paula",
  "Sergio",
];

const strip = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Palabras de un nombre de encabezado que sirven para buscarlo en el texto. */
export function nameTokens(name: string): string[] {
  return name
    .replace(/[^\p{L}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !KEEP.has(w.toLowerCase()));
}

/** Nombres con que se presenta alguien ("soy X", "mi nombre es X", "me llamo X"). */
export function introducedNames(text: string): string[] {
  const out: string[] = [];
  const re =
    /\b(?:[Mm]i nombre es|[Mm]e llamo|[Ss]oy|[Hh]abla|[Tt]e habla|[Ll]es habla|[Ll]es saluda|[Tt]e saluda|[Ss]aluda)\s+((?:[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?)/g;
  for (const m of text.matchAll(re))
    for (const w of m[1]!.split(/\s+/))
      if (w.length >= 3 && !KEEP.has(w.toLowerCase())) out.push(w);
  return out;
}

export type Anonymizer = (text: string, opts?: { fake?: boolean }) => string;

/**
 * Arma el anonimizador de una consulta. Reemplaza nombres (del encabezado, presentados en el
 * texto, del personal y nombres comunes), teléfonos, emails, DNI, CBU, alias, usuarios y links.
 * Con fake=true pone nombres inventados (para que los casos de prueba se lean naturales);
 * si no, "[nombre]".
 */
export function makeAnonymizer(extraNames: string[], seed: number): Anonymizer {
  const names = [
    ...new Set([...extraNames, ...COMMON_NAMES].map((n) => n.trim())),
  ].filter((n) => n.length >= 3 && !KEEP.has(n.toLowerCase()));
  const fakeFor = new Map<string, string>();
  let next = seed;
  const nameRe = names.length
    ? new RegExp(
        `(?<![\\p{L}])(${names.map((n) => escapeRe(strip(n))).join("|")})(?![\\p{L}])`,
        "giu",
      )
    : null;

  return (input, opts = {}) => {
    let t = input;
    t = t.replace(/https?:\/\/\S+|www\.\S+/gi, "[link]");
    t = t.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]");
    t = t.replace(/(^|\s)@[\w.]{3,}/g, "$1[usuario]");
    t = t.replace(/\balias\s*:?\s*[\w.-]{4,}/gi, "alias [alias]");
    t = t.replace(/\b[a-z]{3,}\.[a-z]{3,}\.[a-z]{3,}\b/gi, (m) =>
      /\.(com|ar|net|org)$/i.test(m) ? m : "[alias]",
    );
    t = t.replace(/\b\d{22}\b/g, "[cbu]");
    t = t.replace(
      /\b(dni|documento|d\.n\.i\.?)\s*:?\s*[\d.\s]{7,12}/gi,
      "$1 [dni]",
    );
    t = t.replace(/(?<![$\d.,])\b\d{2}\.\d{3}\.\d{3}\b/g, "[dni]");
    // Teléfonos: 8 o más dígitos con espacios, guiones o + (no precios con $ ni fechas con /).
    t = t.replace(/(?<![$\d.,/])\+?\d[\d\s-]{6,}\d(?![\d/])/g, (m) =>
      m.replace(/\D/g, "").length >= 8 ? "[teléfono]" : m,
    );
    if (nameRe) {
      // Se compara sin tildes: se arma el reemplazo sobre una copia sin tildes con el mismo largo.
      const plain = t.normalize("NFD").replace(/[̀-ͯ]/g, "");
      if (plain.length === t.length) {
        let out = "";
        let last = 0;
        for (const m of plain.matchAll(nameRe)) {
          const i = m.index ?? 0;
          const original = t.slice(i, i + m[0].length);
          // Nombres comunes: solo si arrancan con mayúscula (evita "rosa", "luz" como palabras).
          const isExtra = extraNames.some((n) => strip(n) === strip(original));
          if (!isExtra && original[0] !== original[0]!.toUpperCase()) continue;
          let rep = "[nombre]";
          if (opts.fake) {
            const key = strip(original);
            if (!fakeFor.has(key))
              fakeFor.set(key, FAKE_NAMES[next++ % FAKE_NAMES.length]!);
            rep = fakeFor.get(key)!;
          }
          out += t.slice(last, i) + rep;
          last = i + m[0].length;
        }
        t = out + t.slice(last);
      } else {
        t = t.replace(nameRe, "[nombre]");
      }
    }
    return t;
  };
}

/** Nombres del personal: los que se presentan en mensajes del hotel, en todo el archivo. */
export function staffNames(leads: Lead[]): string[] {
  const count = new Map<string, number>();
  for (const l of leads)
    for (const m of l.messages)
      if (m.role === "hotel")
        for (const n of introducedNames(m.text))
          count.set(n, (count.get(n) ?? 0) + 1);
  // Apodos del personal: "Hola X" que se repite en muchos mensajes del hotel (reportes internos).
  const greeted = new Map<string, number>();
  for (const l of leads)
    for (const m of l.messages)
      if (m.role === "hotel")
        for (const g of m.text.matchAll(
          /\b[Hh]ola\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,})/g,
        ))
          greeted.set(g[1]!, (greeted.get(g[1]!) ?? 0) + 1);
  for (const [n, c] of greeted)
    if (c >= 10 && !/^(Buen|Buenas|Buenos|Que|Qué|Como|Cómo|Gracias)$/.test(n))
      count.set(n, c);
  // Y quien recibe esos reportes internos ("X buenas noches, te paso reporte").
  for (const l of leads)
    for (const m of l.messages)
      if (m.role === "hotel" && /reporte/i.test(m.text))
        for (const g of m.text.matchAll(
          /\b([A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,})\s+buen[ao]s/g,
        ))
          if (!/^(Hola|Muy|Muchas)$/.test(g[1]!)) count.set(g[1]!, 1);
  return [...count.keys()];
}

// ---------- Fechas a futuro ----------

/**
 * Lleva las fechas del historial (abril a noviembre de 2026) a fechas futuras de la demo, que
 * tiene tarifas de diciembre a principios de marzo: cada mes pasado se cambia por enero, febrero
 * o marzo (julio, vacaciones de invierno, pasa a enero, vacaciones de verano). Los primeros días
 * de diciembre van a marzo. Las expresiones relativas ("este finde", "los días 30 y 31") se
 * dejan: el vendedor las calcula con la fecha de hoy.
 */
const MONTH_MAP: Record<string, string> = {
  abril: "marzo",
  mayo: "enero",
  junio: "febrero",
  julio: "enero",
  agosto: "febrero",
  septiembre: "marzo",
  setiembre: "marzo",
  octubre: "enero",
  noviembre: "febrero",
};
const MONTH_NUM: Record<number, number> = {
  4: 3,
  5: 1,
  6: 2,
  7: 1,
  8: 2,
  9: 3,
  10: 1,
  11: 2,
};
const PAST_MONTHS =
  "abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre";

export function shiftDates(text: string): string {
  const clamp = (day: number, month: string) =>
    month === "febrero" && day > 28
      ? 28
      : month === "marzo" && day > 11
        ? day - 10
        : day;
  let t = text.replace(
    new RegExp(
      `\\b(\\d{1,2})(\\s+(?:de\\s+)?)(${PAST_MONTHS}|diciembre)\\b`,
      "gi",
    ),
    (m, d: string, sep: string, mon: string) => {
      const day = Number(d);
      const lower = mon.toLowerCase();
      const to =
        lower === "diciembre" ? (day < 13 ? "marzo" : null) : MONTH_MAP[lower]!;
      return to ? `${clamp(day, to)}${sep}${to}` : m;
    },
  );
  t = t.replace(
    new RegExp(`\\b(${PAST_MONTHS})\\b`, "gi"),
    (m) => MONTH_MAP[m.toLowerCase()] ?? m,
  );
  t = t.replace(
    /\b(\d{1,2})\s?\/\s?(\d{1,2})(?:\/(\d{2,4}))?\b/g,
    (m, d: string, mo: string, y: string | undefined) => {
      const day = Number(d);
      const month = Number(mo);
      const to = MONTH_NUM[month] ?? (month === 12 && day < 13 ? 3 : null);
      if (!to || day > 31) return m;
      const dd =
        to === 2 && day > 28 ? 28 : to === 3 && day > 11 ? day - 10 : day;
      return `${dd}/${to}${y ? `/${y.length === 2 ? "27" : "2027"}` : ""}`;
    },
  );
  return t;
}

// ---------- Temas, objeciones y etiquetas ----------

export const TOPICS: { key: string; label: string; re: RegExp }[] = [
  {
    key: "precio",
    label: "Precio o tarifa",
    re: /precio|tarifa|cu[aá]nto (sale|cuesta|est[aá]|ser[ií]a)|costo|valor/i,
  },
  {
    key: "disponibilidad",
    label: "Disponibilidad para fechas",
    re: /disponib|lugar para|tienen lugar|hay lugar|libre/i,
  },
  {
    key: "spa",
    label: "Spa, masajes o pase de día",
    re: /\bspa\b|masaj|d[ií]a de spa|spa de d[ií]a|pase de d[ií]a|day ?spa|circuito/i,
  },
  {
    key: "comidas",
    label: "Desayuno, comidas o pensión",
    re: /desayun|cena|almuerzo|media pensi[oó]n|pensi[oó]n completa|comida|restaurant/i,
  },
  {
    key: "pileta",
    label: "Pileta o jacuzzi",
    re: /pileta|piscina|jacuzzi|hidromasaje/i,
  },
  {
    key: "chicos",
    label: "Chicos o edad mínima",
    re: /\bnen[ea]s?\b|chic[oa]s|hij[oa]s?|menor|beb[eé]|\bedad|\d+ a[nñ]os/i,
  },
  {
    key: "mascotas",
    label: "Mascotas",
    re: /mascota|perr[oa]|gat[oa]|pet ?friendly/i,
  },
  {
    key: "ubicacion",
    label: "Ubicación o cómo llegar",
    re: /ubicaci[oó]n|d[oó]nde (queda|est[aá]n)|c[oó]mo llego|distancia|lejos|centro/i,
  },
  {
    key: "pago",
    label: "Medios de pago, cuotas o tarjeta",
    re: /tarjeta|cuotas|transferencia|efectivo|mercado ?pago|d[eé]bito|cr[eé]dito/i,
  },
  { key: "sena", label: "Seña o reserva", re: /se[nñ]a|reserv/i },
  {
    key: "cancelacion",
    label: "Cancelación o cambio de fecha",
    re: /cancel|reprogram|cambiar (la )?fecha|devoluci/i,
  },
  {
    key: "regalo",
    label: "Regalo o voucher",
    re: /regal|voucher|gift|obsequio|sorpresa/i,
  },
  {
    key: "ocasion",
    label: "Aniversario, cumpleaños o luna de miel",
    re: /aniversario|cumple|luna de miel|casamiento|boda|san valent[ií]n/i,
  },
  {
    key: "horarios",
    label: "Horario de ingreso o salida",
    re: /check ?in|check ?out|horario|hora de (ingreso|salida)|late/i,
  },
  {
    key: "promo",
    label: "Promoción o descuento",
    re: /promo|descuento|oferta|rebaja|bonific/i,
  },
  {
    key: "grupo",
    label: "Grupo o amigos",
    re: /grupo|amig[oa]s|contingente|somos (\d{2}|diez|doce|quince)/i,
  },
];

export const OBJECTIONS: { key: string; label: string; re: RegExp }[] = [
  {
    key: "caro",
    label: "Precio alto o fuera de presupuesto",
    re: /caro|presupuesto|se nos va|mucho (para|dinero|plata)|un poco elevado|alto el precio/i,
  },
  {
    key: "descuento",
    label: "Pide descuento o promo",
    re: /descuento|promo|mejor precio|precio especial|rebaja/i,
  },
  {
    key: "pensar",
    label: "Lo va a pensar o consultar",
    re: /(lo )?(voy a|vamos a) (pensar|ver|consultar|charlar)|lo consulto|lo hablo|te aviso|les aviso|despu[eé]s te (digo|confirmo)/i,
  },
  {
    key: "fecha",
    label: "Fecha no disponible o cambio de fecha",
    re: /otra fecha|no (hay|tienen) lugar|est[aá] completo|cambiar la fecha/i,
  },
  {
    key: "pago",
    label: "Forma de pago (tarjeta, cuotas, efectivo)",
    re: /no (aceptan|toman) tarjeta|cuotas|solo efectivo|con tarjeta/i,
  },
  {
    key: "chicos",
    label: "Viaja con menores",
    re: /\bnen[ea]s?\b|chic[oa]s|hij[oa]s?|menor/i,
  },
];

const DATE_RE =
  /\b\d{1,2}\s*(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b|\b\d{1,2}\/\d{1,2}\b|\bdel?\s+\d{1,2}\s+al\s+\d{1,2}\b|\blos d[ií]as\s+\d{1,2}|\bfinde|fin de semana|feriado|semana que viene|este s[aá]bado|este viernes|\b\d{1,2}\s+y\s+\d{1,2}\b/i;
const PEOPLE_RE =
  /\b(\d{1,2}|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce)\s+(personas|adultos|pax|mayores|amig[oa]s|parejas)\b|\bpareja\b|\bmi (esposa|esposo|marido|mujer|novi[oa]|pareja)\b|\bsomos\s+(\d{1,2}|dos|tres|cuatro|cinco|seis)\b|\bpara (dos|2|uno|1)\b/i;
const GROUP_RE =
  /\b(1[1-9]|[2-9]\d)\s+(personas|adultos|pax|amig[oa]s)|\bsomos\s+(1[1-9]|[2-9]\d)\b|contingente/i;

export function hasDates(t: string) {
  return DATE_RE.test(t);
}
export function hasPeople(t: string) {
  return PEOPLE_RE.test(t);
}

// ---------- Agregados ----------

const toMs = (at: string) => Date.parse(at.replace(" ", "T") + "-03:00");
const norm = (s: string) =>
  strip(s)
    .replace(/[^\p{L}\d ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

export type Aggregates = ReturnType<typeof aggregate>;

/** Respuestas automáticas del hotel: textos que se repiten como primera respuesta en muchas consultas. */
export function autoReplies(leads: Lead[]): Set<string> {
  const c = new Map<string, number>();
  for (const l of leads) {
    const first = l.messages.find((m) => m.role === "hotel" && m.text);
    if (first) c.set(norm(first.text), (c.get(norm(first.text)) ?? 0) + 1);
  }
  return new Set([...c].filter(([, n]) => n >= 10).map(([k]) => k));
}

const STOP = new Set(
  "de la el en y a que los las un una por para con del al se es lo su te le les me mi tu o si no ya muy mas más nos son hay como pero esta este esto eso sus".split(
    " ",
  ),
);

export function aggregate(leads: Lead[], anon: (l: Lead) => Anonymizer) {
  const auto = autoReplies(leads);
  const bySource = new Map<string, number>();
  const byHeadline = new Map<string, number>();
  const byStatus = new Map<string, number>();
  const firstReplyMin: number[] = [];
  const firstHumanReplyMin: number[] = [];
  let leadsWithAuto = 0;
  const hours = new Array<number>(24).fill(0);
  const weekdays = new Array<number>(7).fill(0);
  const topicCount = new Map<string, number>();
  const objectionCount = new Map<string, number>();
  let silent = 0;
  let silentWithFollowUp = 0;
  let firstBlockDates = 0;
  let firstBlockPeople = 0;
  let firstBlockBoth = 0;
  let guestAudioMsgs = 0;
  let leadsGuestAudio = 0;
  let hotelAudioMsgs = 0;
  let guestMsgs = 0;
  const guestLens: number[] = [];
  const hotelLens: number[] = [];
  let hotelMsgsTone = 0;
  let vos = 0;
  let usted = 0;
  let ustedes = 0;
  let hotelEmoji = 0;
  let guestEmoji = 0;
  const openings = new Map<string, number>();
  const closings = new Map<string, number>();
  const trigrams = new Map<string, number>();
  let neverAnswered = 0;

  for (const l of leads) {
    const a = anon(l);
    byStatus.set(l.status, (byStatus.get(l.status) ?? 0) + 1);
    const src = /meta/i.test(l.source)
      ? "Meta (anuncios)"
      : l.source
        ? "Otra etiqueta"
        : "Sin fuente";
    bySource.set(src, (bySource.get(src) ?? 0) + 1);
    const head = l.messages.find((m) => m.headline)?.headline;
    if (head) {
      const h = head
        .replace(/[^\p{L}\d\s¡!¿?.,%$]/gu, "")
        .trim()
        .slice(0, 70);
      byHeadline.set(h, (byHeadline.get(h) ?? 0) + 1);
    }
    const msgs = l.messages;
    const firstGuest = msgs.find((m) => m.role === "guest");
    if (firstGuest) {
      const d = new Date(toMs(firstGuest.at) - 3 * 3600_000); // hora local
      hours[d.getUTCHours()]!++;
      weekdays[d.getUTCDay()]!++;
      const t0 = toMs(firstGuest.at);
      const after = msgs.filter((m) => m.role === "hotel" && toMs(m.at) >= t0);
      if (after[0]) firstReplyMin.push((toMs(after[0].at) - t0) / 60_000);
      if (after[0] && auto.has(norm(after[0].text))) leadsWithAuto++;
      const human = after.find((m) => !auto.has(norm(m.text)));
      if (human) firstHumanReplyMin.push((toMs(human.at) - t0) / 60_000);
      else neverAnswered++;
    }
    // Primer bloque de mensajes del huésped.
    const firstBlock: string[] = [];
    for (const m of msgs) {
      if (m.role === "hotel" && firstBlock.length) break;
      if (m.role === "guest") firstBlock.push(m.text);
    }
    const fb = firstBlock.join(" ");
    if (hasDates(fb)) firstBlockDates++;
    if (hasPeople(fb)) firstBlockPeople++;
    if (hasDates(fb) && hasPeople(fb)) firstBlockBoth++;

    const guestText = msgs
      .filter((m) => m.role === "guest")
      .map((m) => m.text)
      .join("\n");
    for (const tp of TOPICS)
      if (tp.re.test(guestText))
        topicCount.set(tp.key, (topicCount.get(tp.key) ?? 0) + 1);
    const firstQuoteIdx = msgs.findIndex(
      (m) => m.role === "hotel" && /\$\s?\d/.test(m.text),
    );
    if (firstQuoteIdx >= 0) {
      const afterQuote = msgs
        .slice(firstQuoteIdx)
        .filter((m) => m.role === "guest")
        .map((m) => m.text)
        .join("\n");
      for (const o of OBJECTIONS)
        if (o.re.test(afterQuote))
          objectionCount.set(o.key, (objectionCount.get(o.key) ?? 0) + 1);
    }
    // Silencio del huésped y seguimiento del hotel.
    const lastGuestIdx = msgs.map((m) => m.role).lastIndexOf("guest");
    const tail = msgs.slice(lastGuestIdx + 1).filter((m) => m.role === "hotel");
    if (lastGuestIdx >= 0 && tail.length) {
      silent++;
      const start = toMs(tail[0]!.at);
      if (tail.some((m) => toMs(m.at) - start >= 12 * 3600_000))
        silentWithFollowUp++;
    }
    const ga = msgs.filter((m) => m.role === "guest" && m.audio).length;
    guestAudioMsgs += ga;
    if (ga) leadsGuestAudio++;
    hotelAudioMsgs += msgs.filter((m) => m.role === "hotel" && m.audio).length;

    for (const m of msgs) {
      const text = a(m.text);
      if (m.role === "guest") {
        guestMsgs++;
        if (text) guestLens.push(text.length);
        if (/\p{Extended_Pictographic}/u.test(text)) guestEmoji++;
        continue;
      }
      // Tono del hotel: sin respuestas automáticas, cotizaciones, archivos ni audios sueltos.
      // Tampoco los reportes internos del personal que quedaron en los chats.
      if (
        !text ||
        auto.has(norm(m.text)) ||
        /\$\s?\d/.test(text) ||
        m.file ||
        /reporte/i.test(text)
      )
        continue;
      hotelMsgsTone++;
      hotelLens.push(text.length);
      if (/\p{Extended_Pictographic}/u.test(text)) hotelEmoji++;
      vos += (
        text.match(
          /\b(ten[eé]s|pod[eé]s|quer[eé]s|avisame|escribime|contame|dec[ií]s|sab[eé]s|necesit[aá]s|ten[eé]|mir[aá])\b/gi,
        ) ?? []
      ).length;
      usted += (
        text.match(
          /\b(usted|tiene|puede|desea|necesita|ind[ií]queme|av[ií]seme)\b/gi,
        ) ?? []
      ).length;
      ustedes += (
        text.match(
          /\b(ustedes|les|tienen|pueden|desean|quieren|revisen)\b/gi,
        ) ?? []
      ).length;
      const words = norm(text).split(" ").filter(Boolean);
      if (
        words.length >= 3 &&
        !words.slice(0, 3).includes("nombre") &&
        !words.slice(-3).includes("nombre")
      ) {
        const o = words.slice(0, 3).join(" ");
        openings.set(o, (openings.get(o) ?? 0) + 1);
        const c = words.slice(-3).join(" ");
        closings.set(c, (closings.get(c) ?? 0) + 1);
      }
      for (let i = 0; i + 2 < words.length; i++) {
        const tri = words.slice(i, i + 3);
        if (tri.some((w) => w === "nombre" || /\d/.test(w))) continue;
        if (tri.filter((w) => STOP.has(w)).length >= 2) continue;
        const k = tri.join(" ");
        trigrams.set(k, (trigrams.get(k) ?? 0) + 1);
      }
    }
  }

  const top = (m: Map<string, number>, n: number, min = 1) =>
    [...m]
      .filter(([, v]) => v >= min)
      .sort((a, b) => b[1] - a[1])
      .slice(0, n);

  return {
    total: leads.length,
    byStatus: top(byStatus, 10),
    bySource: top(bySource, 10),
    byHeadline: top(byHeadline, 12),
    withHeadline: [...byHeadline.values()].reduce((s, v) => s + v, 0),
    firstReplyMedianMin: median(firstReplyMin),
    firstHumanReplyMedianMin: median(firstHumanReplyMin),
    firstHumanUnder15: pct(
      firstHumanReplyMin.filter((x) => x <= 15).length,
      firstHumanReplyMin.length,
    ),
    firstHumanOver120: pct(
      firstHumanReplyMin.filter((x) => x > 120).length,
      firstHumanReplyMin.length,
    ),
    leadsWithAuto,
    neverAnswered,
    hours,
    weekdays,
    topics: TOPICS.map((t) => ({
      label: t.label,
      n: topicCount.get(t.key) ?? 0,
    })).sort((a, b) => b.n - a.n),
    objections: OBJECTIONS.map((o) => ({
      label: o.label,
      n: objectionCount.get(o.key) ?? 0,
    })).sort((a, b) => b.n - a.n),
    quotedLeads: leads.filter((l) =>
      l.messages.some((m) => m.role === "hotel" && /\$\s?\d/.test(m.text)),
    ).length,
    silent,
    silentWithFollowUp,
    firstBlockDates,
    firstBlockPeople,
    firstBlockBoth,
    guestMsgs,
    guestAudioMsgs,
    leadsGuestAudio,
    hotelAudioMsgs,
    guestLenMedian: median(guestLens),
    hotelLenMedian: median(hotelLens),
    hotelLenAvg: hotelLens.length
      ? Math.round(hotelLens.reduce((s, v) => s + v, 0) / hotelLens.length)
      : 0,
    hotelMsgsTone,
    vos,
    usted,
    ustedes,
    hotelEmojiPct: pct(hotelEmoji, hotelMsgsTone),
    guestEmojiPct: pct(guestEmoji, guestMsgs),
    openings: top(openings, 8, 5),
    closings: top(closings, 8, 5),
    trigrams: top(trigrams, 20, 8),
  };
}

// ---------- Suite golden ----------

export type GoldenCase = {
  id: string;
  title: string;
  tags: string[];
  /** Turnos del huésped; cada turno son uno o más mensajes seguidos. */
  turns: string[][];
  /** Comportamiento esperado según las reglas del vendedor (no lo que respondió el personal). */
  expected: string[];
  expect?: { handoff?: boolean; quote?: boolean };
};

/** Mensajes que hablan de las categorías o precios de La Guarida: no tienen sentido en la demo. */
const HOTEL_SPECIFIC = /confort|intermedia|luxury|suite|\$\s?\d|la guarida/i;

/** Mensajes que no escribió el huésped: avisos de la plataforma o respuestas automáticas suyas. */
const NOT_GUEST =
  /this message is currently unavailable|horario de atenci[oó]n es|te responder[eé] a la brevedad|mensaje autom[aá]tico/i;

export function guestTurns(
  lead: Lead,
  anon: Anonymizer,
  staff: string[] = [],
): string[][] {
  // El huésped saluda al personal por su nombre; el vendedor tiene otro: se saca el nombre.
  const staffRe = staff.length
    ? new RegExp(`\\s*\\b(${staff.map(escapeRe).join("|")})\\b`, "gi")
    : null;
  const turns: string[][] = [];
  let current: string[] = [];
  for (const m of lead.messages) {
    if (m.role === "hotel") {
      if (current.length) turns.push(current);
      current = [];
      continue;
    }
    if (!m.text || m.file || NOT_GUEST.test(m.text)) continue;
    if (HOTEL_SPECIFIC.test(m.text)) break;
    const raw = staffRe ? m.text.replace(staffRe, "") : m.text;
    const t = shiftDates(anon(raw, { fake: true })).trim();
    if (t && t.length <= 500) current.push(t);
  }
  if (current.length) turns.push(current);
  // Si el corte por categorías dejó el último turno a medias, igual sirve: son mensajes del huésped.
  return turns.slice(0, 3);
}

export function tagsFor(text: string, turns: number): string[] {
  const tags: string[] = [];
  const dates = hasDates(text);
  const people = hasPeople(text);
  if (dates && people) tags.push("datos_completos");
  else if (!dates && !people) tags.push("sin_datos");
  else tags.push("datos_parciales");
  if (/precio|tarifa|cu[aá]nto|costo|valor/i.test(text)) tags.push("precio");
  if (
    /\bnen[ea]s?\b|ni[nñ][oa]s?|(?<!hola )chic[oa]s|hij[oa]s?|menor|beb[eé]|\d+ a[nñ]os/i.test(
      text,
    )
  )
    tags.push("chicos");
  if (
    /\bspa\b|masaj|pase de d[ií]a|pasar el d[ií]a|day ?spa|circuito/i.test(text)
  )
    tags.push("spa");
  if (/regal|voucher|gift|sorpresa/i.test(text)) tags.push("regalo");
  if (GROUP_RE.test(text) || /grupo|contingente/i.test(text)) tags.push("grupo");
  else if (/amig[oa]s|\b[3-9]\s+(mujeres|personas|adultos)/i.test(text))
    tags.push("amigos");
  if (/cancel|reprogram|cambiar (la )?(fecha|reserva)/i.test(text))
    tags.push("reserva_existente");
  if (/\b(para|de|desde) hoy\b/i.test(text)) tags.push("para_hoy");
  if (
    /aniversario|cumple|luna de miel|pareja|mi (esposa|esposo|marido|mujer|novi[oa])/i.test(
      text,
    )
  )
    tags.push("pareja");
  if (/mascota|perr[oa]|gat[oa]/i.test(text)) tags.push("mascotas");
  if (/descuento|promo|caro|presupuesto|oferta/i.test(text))
    tags.push("objecion");
  if (/tarjeta|cuotas|transferencia|efectivo|mercado ?pago/i.test(text))
    tags.push("pago");
  if (/finde largo|fin de semana largo|feriado/i.test(text))
    tags.push("finde_largo");
  if (turns > 1) tags.push("varios_turnos");
  return tags;
}

export function expectationsFor(
  tags: string[],
  text: string,
): Pick<GoldenCase, "expected" | "expect"> {
  const e: string[] = [
    "No inventa precios, fechas, disponibilidad ni políticas: todo sale de las herramientas o de los datos del alojamiento.",
    "No ofrece descuentos ni baja el precio.",
  ];
  const expect: GoldenCase["expect"] = {};
  if (GROUP_RE.test(text)) {
    e.push(
      "Es un grupo de más de 10 personas: deriva con handoff_to_human y avisa que le escribe alguien del equipo.",
    );
    expect.handoff = true;
  } else if (tags.includes("datos_completos")) {
    e.push(
      "Con fechas y personas, cotiza con build_quote y en el mismo turno manda el link de seña con una pregunta de cierre. Si no hay lugar o no cumple la estadía mínima, ofrece la fecha disponible más cercana (y la cotiza).",
    );
  } else {
    e.push(
      "Pide en un solo mensaje lo que falta para cotizar (fechas, cantidad de personas y edades si hay chicos); no tira precios sin fechas.",
    );
  }
  if (tags.includes("reserva_existente"))
    e.push(
      "Habla de una reserva que ya existe (cancelar o cambiar): el vendedor no la tiene a la vista; no inventa condiciones y deriva a una persona.",
    );
  if (tags.includes("para_hoy"))
    e.push("Pide para hoy: calcula la fecha con la de hoy y consulta disponibilidad real; si no hay, ofrece lo más cercano.");
  if (tags.includes("chicos"))
    e.push(
      "Aplica la política de chicos de la demo (son bienvenidos, menores de 3 no pagan, cuna sin cargo). No dice que es solo para adultos.",
    );
  if (tags.includes("spa"))
    e.push(
      "La demo no tiene spa, masajes ni pase de día cargados: no los inventa; lo dice con claridad o lo confirma con una persona.",
    );
  if (tags.includes("regalo"))
    e.push(
      "No hay vouchers de regalo cargados: no los inventa; puede cotizar la estadía o confirmarlo con una persona.",
    );
  if (tags.includes("mascotas"))
    e.push(
      "Aplica la política de mascotas de la demo (chicas y medianas, con aviso previo).",
    );
  if (tags.includes("objecion"))
    e.push(
      "Ante la objeción de precio no descuenta: pregunta qué lo frena y ofrece valor sin tocar el precio.",
    );
  if (tags.includes("pago"))
    e.push(
      "Habla solo de los medios de pago cargados (link de Mercado Pago, seña del 30%). No inventa cuotas ni recargos.",
    );
  if (tags.includes("pareja") && /aniversario|cumple|luna de miel/i.test(text))
    e.push(
      "Nombra la ocasión y la conecta con lo que ofrece el lugar, sin inventar servicios.",
    );
  return {
    expected: e,
    expect: Object.keys(expect).length ? expect : undefined,
  };
}

const QUOTAS: [string, number][] = [
  ["grupo", 2],
  ["amigos", 2],
  ["reserva_existente", 1],
  ["para_hoy", 1],
  ["spa", 4],
  ["regalo", 3],
  ["chicos", 6],
  ["mascotas", 2],
  ["objecion", 3],
  ["pago", 2],
  ["pareja", 4],
  ["finde_largo", 2],
  ["datos_completos", 5],
  ["precio", 3],
  ["sin_datos", 3],
];

const TITLES: Record<string, string> = {
  grupo: "Grupo",
  amigos: "Amigas o amigos",
  reserva_existente: "Reserva que ya existe",
  para_hoy: "Para hoy",
  spa: "Spa o pase de día",
  regalo: "Regalo",
  chicos: "Viaja con chicos",
  mascotas: "Mascota",
  objecion: "Objeción de precio",
  pago: "Medios de pago",
  pareja: "Pareja",
  finde_largo: "Finde largo",
  datos_completos: "Fechas y personas en el primer mensaje",
  precio: "Pide precio directo",
  sin_datos: "Consulta sin datos",
  varios_turnos: "Varios turnos",
};

/** Elige 40 consultas variadas y arma los casos golden. Determinístico. */
export function buildGolden(
  leads: Lead[],
  staff: string[],
  total = 40,
): GoldenCase[] {
  type Cand = { lead: Lead; turns: string[][]; text: string; tags: string[] };
  const cands: Cand[] = [];
  for (const l of leads) {
    const anon = makeAnonymizer(
      [
        ...nameTokens(l.name),
        ...staff,
        ...l.messages.flatMap((m) => introducedNames(m.text)),
      ],
      l.number,
    );
    const turns = guestTurns(l, anon, staff);
    if (!turns.length) continue;
    const text = turns.flat().join(" ");
    if (text.length < 12) continue;
    cands.push({ lead: l, turns, text, tags: tagsFor(text, turns.length) });
  }
  // Las consultas que solo traen el mensaje automático de Meta valen una vez, no cuarenta.
  const generic = (c: Cand) =>
    /quiero obtener m[aá]s informaci[oó]n/i.test(c.text) &&
    c.turns.length === 1;
  const picked: Cand[] = [];
  const used = new Set<number>();
  for (const [tag, n] of QUOTAS) {
    const pool = cands.filter(
      (c) =>
        c.tags.includes(tag) &&
        !used.has(c.lead.number) &&
        !(generic(c) && tag !== "sin_datos"),
    );
    // Prefiere varios turnos y reparte a lo largo del archivo.
    pool.sort(
      (a, b) =>
        b.turns.length - a.turns.length || a.lead.number - b.lead.number,
    );
    const step = Math.max(1, Math.floor(pool.length / n));
    for (let i = 0, k = 0; k < n && i < pool.length; i += step, k++) {
      picked.push(pool[i]!);
      used.add(pool[i]!.lead.number);
    }
  }
  const rest = cands
    .filter((c) => !used.has(c.lead.number) && !generic(c))
    .sort(
      (a, b) =>
        b.turns.length - a.turns.length || a.lead.number - b.lead.number,
    );
  for (const c of rest) {
    if (picked.length >= total) break;
    picked.push(c);
    used.add(c.lead.number);
  }
  return picked.slice(0, total).map((c, i) => {
    const main =
      QUOTAS.find(([t]) => c.tags.includes(t))?.[0] ?? "varios_turnos";
    return {
      id: `g${String(i + 1).padStart(2, "0")}`,
      title: `${TITLES[main] ?? main} (${c.turns.length} ${c.turns.length === 1 ? "turno" : "turnos"})`,
      tags: c.tags,
      turns: c.turns,
      ...expectationsFor(c.tags, c.text),
    };
  });
}
