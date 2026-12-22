// Qué tiene adentro un email: los bloques, las plantillas de arranque, a dónde lleva cada botón y qué
// no se puede mandar (vocabulario prohibido y bajas de precio). Lógica pura.
import { z } from "zod";

const line = (max: number) => z.string().trim().max(max);

export const Block = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("image"),
    /** Foto ya subida por el hotel (carpeta pública de fotos). */
    path: z
      .string()
      .max(300)
      .regex(/^[\w./-]*$/),
    alt: line(160),
  }),
  z.object({ type: z.literal("heading"), text: line(120) }),
  z.object({ type: z.literal("text"), text: line(1500) }),
  z.object({
    type: z.literal("offer"),
    title: line(120),
    text: line(600),
    includes: z.array(line(120)).max(8),
  }),
  z.object({
    type: z.literal("button"),
    label: line(40),
    /** Vacío: la web de reservas del hotel. */
    url: line(500).refine((v) => v === "" || isSafeUrl(v)),
  }),
  z.object({
    type: z.literal("whatsapp"),
    label: line(40),
    /** Lo que le aparece escrito al huésped. */
    message: line(300),
  }),
]);
export type Block = z.infer<typeof Block>;
export type BlockType = Block["type"];

export const MAX_BLOCKS = 15;
export const Blocks = z.array(Block).max(MAX_BLOCKS);

export const BLOCK_LABEL: Record<BlockType, string> = {
  image: "Foto",
  heading: "Título",
  text: "Texto",
  offer: "Propuesta",
  button: "Botón",
  whatsapp: "Botón de WhatsApp",
};

export const TOPICS = {
  offers: "Propuestas y paquetes",
  news: "Novedades del alojamiento",
  events: "Eventos y fechas especiales",
} as const;
export type Topic = keyof typeof TOPICS;
export const TopicSchema = z.enum(["offers", "news", "events"]);

export function isSafeUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** Bloques guardados en la base. Lo que no se entiende no se muestra. */
export function blocksFrom(content: unknown): Block[] {
  const raw =
    content && typeof content === "object" && !Array.isArray(content)
      ? (content as Record<string, unknown>).blocks
      : content;
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((b) => {
      const r = Block.safeParse(b);
      return r.success ? [r.data] : [];
    })
    .slice(0, MAX_BLOCKS);
}

export function emptyBlock(type: BlockType): Block {
  switch (type) {
    case "image":
      return { type, path: "", alt: "" };
    case "offer":
      return { type, title: "", text: "", includes: [] };
    case "button":
      return { type, label: "Ver fechas y precios", url: "" };
    case "whatsapp":
      return {
        type,
        label: "Escribinos por WhatsApp",
        message: "Hola, vi el email y quería consultar.",
      };
    default:
      return { type, text: "" };
  }
}

export const BASE_TEMPLATES: { key: string; name: string; blocks: Block[] }[] =
  [
    {
      key: "propuesta",
      name: "Propuesta con foto",
      blocks: [
        emptyBlock("image"),
        { type: "heading", text: "" },
        { type: "text", text: "Hola {{nombre}}," },
        emptyBlock("offer"),
        emptyBlock("button"),
        emptyBlock("whatsapp"),
      ],
    },
    {
      key: "novedad",
      name: "Novedad con foto",
      blocks: [
        emptyBlock("image"),
        { type: "heading", text: "" },
        { type: "text", text: "Hola {{nombre}}," },
        emptyBlock("button"),
      ],
    },
    {
      key: "carta",
      name: "Carta corta",
      blocks: [
        { type: "text", text: "Hola {{nombre}}," },
        emptyBlock("whatsapp"),
      ],
    },
  ];

/** "Hola {{nombre}}, ..." Sin nombre queda "Hola, ...". */
export function personalize(text: string, firstName: string | null): string {
  const name = firstName?.trim();
  return name
    ? text.replace(/\{\{\s*nombre\s*\}\}/gi, () => name)
    : text.replace(/\s*\{\{\s*nombre\s*\}\}/gi, "");
}

export type LinkContext = {
  /** Web de reservas del hotel, o null si no está publicada. */
  bookingUrl: string | null;
  /** +549... o vacío. */
  whatsapp: string;
};

/** Dirección final del botón `i`, o null si ese bloque no es un botón o no tiene a dónde ir. */
export function linkFor(
  blocks: readonly Block[],
  i: number,
  ctx: LinkContext,
): string | null {
  const b = blocks[i];
  if (b?.type === "button") return b.url || ctx.bookingUrl;
  if (b?.type === "whatsapp" && ctx.whatsapp)
    return `https://wa.me/${ctx.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(b.message)}`;
  return null;
}

/** Marca el link para saber de qué campaña y de qué envío vino la visita. */
export function withUtm(
  url: string,
  campaignId: string,
  sendId: string,
): string {
  const u = new URL(url);
  if (u.hostname === "wa.me") return url;
  u.searchParams.set("utm_source", "email");
  u.searchParams.set("utm_medium", "email");
  u.searchParams.set("utm_campaign", campaignId);
  u.searchParams.set("utm_content", sendId);
  return u.href;
}

// ---------- Lo que no sale ----------

const BANNED: { re: RegExp; label: string }[] = [
  { re: /\bengagement\b/i, label: "engagement" },
  { re: /\boptimi[zc]/i, label: "optimizar" },
  { re: /\bpotenci(a|ar|amos|á|e|en)(?![a-zñáéíóú])/i, label: "potenciar" },
  { re: /soluciones integrales/i, label: "soluciones integrales" },
  { re: /\bsinergia/i, label: "sinergia" },
  { re: /excelente pregunta/i, label: "¡Excelente pregunta!" },
  { re: /estoy aqu[ií] para ayudarte/i, label: "Estoy aquí para ayudarte" },
  {
    re: /\bno es (solo |solamente )?[^,.]{1,40}, (sino|es)\b/i,
    label: "no es X sino Y",
  },
  { re: /experiencia (única|inolvidable)/i, label: "experiencia única" },
  { re: /[—–]/, label: "guion largo" },
];
const PRICE_CUTS: RegExp[] = [
  /\bdescuentos?\b/i,
  /\brebajas?\b/i,
  /\brebajad[oa]s?\b/i,
  /\bofert[oó]n/i,
  /\bprecio (especial|promocional|reducido)\b/i,
  /\bliquidaci[oó]n\b/i,
  /\b\d{1,2}\s?% (off|menos|de ahorro)/i,
  /\b(2|3|4)\s?x\s?(1|2|3)\b/i,
  /\bnoches? (gratis|bonificada)/i,
];

export function textsOf(blocks: readonly Block[]): string[] {
  return blocks.flatMap((b) => {
    switch (b.type) {
      case "image":
        return [b.alt];
      case "offer":
        return [b.title, b.text, ...b.includes];
      case "button":
        return [b.label];
      case "whatsapp":
        return [b.label, b.message];
      default:
        return [b.text];
    }
  });
}

/** Frases que no van: vocabulario prohibido y bajas de precio (el precio no se toca). */
export function wordingProblems(texts: readonly string[]): string[] {
  const all = texts.join("\n");
  const out = BANNED.filter((b) => b.re.test(all)).map(
    (b) => `Sacá "${b.label}": no va con el tono de la marca.`,
  );
  const cut = PRICE_CUTS.map((re) => all.match(re)?.[0]).find(Boolean);
  if (cut)
    out.push(
      `Dice "${cut}". El precio no se toca: ofrecé un regalo o un paquete.`,
    );
  return out;
}

/** Qué le falta a la campaña para poder salir. */
export function contentProblems(
  c: { subject: string; blocks: readonly Block[] },
  ctx: LinkContext,
): string[] {
  const out: string[] = [];
  if (!c.subject.trim()) out.push("Falta el asunto.");
  if (!c.blocks.some((b) => b.type === "text" && b.text.length > 25))
    out.push("Falta el texto del email.");
  c.blocks.forEach((b, i) => {
    const where = `${BLOCK_LABEL[b.type]} (bloque ${i + 1})`;
    if (b.type === "image" && !b.path) out.push(`${where}: elegí una foto.`);
    if (b.type === "heading" && !b.text) out.push(`${where}: está vacío.`);
    if (b.type === "offer" && !b.title) out.push(`${where}: falta el título.`);
    if (b.type === "button" || b.type === "whatsapp") {
      if (!b.label) out.push(`${where}: falta el texto.`);
      if (!linkFor(c.blocks, i, ctx))
        out.push(
          b.type === "whatsapp"
            ? `${where}: cargá el WhatsApp en Reservas web.`
            : `${where}: publicá la web de reservas o poné otra dirección.`,
        );
    }
  });
  if (!c.blocks.some((b) => b.type === "button" || b.type === "whatsapp"))
    out.push("Falta un botón: sin eso el huésped no tiene cómo seguir.");
  return [...out, ...wordingProblems([c.subject, ...textsOf(c.blocks)])];
}
