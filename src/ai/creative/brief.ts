// Briefs y textos de anuncios: junta el tipo de huésped, lo que más valoran, los extras del catálogo y
// los anuncios que ganaron en su conjunto, y Claude arma el brief, cinco textos y el mensaje de
// WhatsApp. Todo texto pasa por el control de vocabulario, precios y datos inventados antes de guardarse.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { modelFor, withinAiBudget, type Transport } from "@/ai/client";
import { cleanText } from "@/ai/seller/filter";
import { callClaudeJson } from "@/ai/structured";
import { addDays } from "@/domain/booking/stay";
import {
  DEFAULT_WA,
  MAX_WA,
  waProblems,
  winners,
} from "@/domain/creatives/library";
import { loadAdRows } from "@/domain/creatives/load";
import { wordingProblems } from "@/domain/email/content";
import { aspectLabel } from "@/domain/satisfaction/aspects";
import { toLocalDateString } from "@/lib/dates";
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export const LEVERS = {
  paquete: "Paquete",
  nombre: "Nombre o temática",
  escasez: "Escasez real",
  bonus: "Regalo de alto valor",
  riesgo: "Menos riesgo",
} as const;
export type Lever = keyof typeof LEVERS;
const LEVER_KEYS = Object.keys(LEVERS) as [Lever, ...Lever[]];

export const PARTS = {
  gancho: "Gancho",
  agitacion: "Agitación",
  desarrollo: "Desarrollo",
  remate: "Remate",
} as const;
type Part = keyof typeof PARTS;
const PART_KEYS = Object.keys(PARTS) as [Part, ...Part[]];

const Scene = z.object({
  from: z.number().min(0).max(90),
  to: z.number().min(0).max(90),
  part: z.enum(PART_KEYS),
  shot: z.string().min(1),
  screen: z.string(),
  voice: z.string(),
});
const Composition = z.object({
  scene: z.string().min(1),
  focus: z.string().min(1),
  light: z.string().min(1),
  text_on_image: z.string(),
  avoid: z.string(),
});
const Copy = z.object({
  lever: z.enum(LEVER_KEYS),
  headline: z.string().min(3).max(60),
  first_line: z.string().min(5),
  body: z.string().min(20).max(900),
});
const Output = z.object({
  title: z.string().min(3).max(80),
  angle: z.string().min(3).max(60),
  hook: z.string().min(3),
  why: z.string().min(3),
  scenes: z.array(Scene).max(14),
  composition: Composition.nullable(),
  copies: z.array(Copy).max(8),
  whatsapp: z.string().min(10).max(MAX_WA),
});
type Output = z.infer<typeof Output>;

/** Lo que queda guardado en `creatives.brief` y `creatives.copy_variants`. */
export const SavedBrief = z.object({
  title: z.string(),
  why: z.string(),
  hook: z.string(),
  scenes: z.array(Scene).default([]),
  composition: Composition.nullable().default(null),
});
export type SavedBrief = z.infer<typeof SavedBrief>;
export const SavedCopy = z.object({
  lever: z.string().nullable().default(null),
  headline: z.string(),
  body: z.string(),
});
export type SavedCopy = z.infer<typeof SavedCopy>;
export const copiesFrom = (v: unknown): SavedCopy[] =>
  z.array(SavedCopy).catch([]).parse(v);

const SYSTEM = `Sos director creativo de una agencia argentina que hace anuncios de Meta para alojamientos turísticos. Los anuncios llevan a WhatsApp. Escribís en castellano rioplatense con voseo, concreto y visual, como habla una persona.

Recibís datos reales: a quién le hablamos, qué valoró esa gente cuando vino, qué se puede sumar a la estadía y qué anuncios funcionaron. Devolvés UN brief y cinco textos.

BRIEF DE REEL (cuando el formato es reel; "composition" va en null)
- Entre 15 y 30 segundos, escena por escena, sin huecos: cada escena empieza en el segundo en que termina la anterior y la primera empieza en 0.
- Las cuatro partes, en este orden: gancho (primeros 3 segundos), agitacion, desarrollo, remate. Puede haber varias escenas de desarrollo.
- "shot": qué se filma y cómo, para que lo haga alguien con un celular (plano, movimiento, luz, sonido). "screen": texto en pantalla, corto, o vacío. "voice": lo que se dice, o vacío.
- El remate invita a escribir por WhatsApp con las fechas.

BRIEF DE FOTO (cuando el formato es foto; "scenes" va vacío)
- "scene": qué se ve. "focus": qué mira primero el ojo y dónde está. "light": luz y hora. "text_on_image": hasta 8 palabras. "avoid": qué no tiene que aparecer.

CINCO TEXTOS
- Uno por cada palanca, las cinco distintas: paquete (varias cosas juntas con un nombre), nombre (la estadía con un nombre o tema propio), escasez (solo la cantidad de lugares que recibís; no digas que se ocupan rápido, que son los más pedidos ni que quedan pocos), bonus (algo del catálogo, incluido o a sumar), riesgo (la política real que recibís, con su plazo, o que se puede preguntar sin compromiso).
- "first_line": le habla al cliente ideal y lo nombra ("Si son una pareja que..."). Es la primera línea del anuncio. No la repitas en "body".
- "body": lo que sigue. Hasta 60 palabras. Termina invitando a escribir por WhatsApp con las fechas y cuántos son.
- "headline": hasta 40 letras.

"whatsapp": el mensaje que la persona ya encuentra escrito al tocar el anuncio. Habla ella, en primera persona, y deja lugar para completar las fechas y cuántas personas son, por ejemplo "Hola, vi lo de la cabaña con hogar. Iríamos del __ al __ y somos __ personas." Hasta 200 letras.
"why": una oración para el dueño: por qué esta idea para esta gente, según los datos.
"angle": de 2 a 5 palabras.

REGLAS
- Usá solo lo que está en los datos. No inventes servicios, distancias, premios, cantidad de lugares, clima ni opiniones. Nada de citar huéspedes.
- No digas que algo del catálogo va incluido o es de regalo salvo que figure en REGALOS AUTORIZADOS: si no figura, decí que se puede sumar.
- No digas quién contesta el WhatsApp (ni que es una persona, ni que es al instante).
- No escribas precios ni porcentajes. Nunca bajes el precio: nada de descuentos, promociones, noches gratis, dos por uno.
- No adivines cosas personales de quien lee (plata, salud, cuerpo, creencias, separaciones). Meta lo rechaza.
- Prohibido: guiones largos, "experiencia única", "inolvidable", "optimizar", "potenciar", "engagement", "sinergia", "soluciones integrales", "no es X, es Y", "escapate de la rutina".`;

const text = { type: "string" };
const object = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const SCHEMA = object({
  title: text,
  angle: text,
  hook: text,
  why: text,
  scenes: {
    type: "array",
    items: object({
      from: { type: "number" },
      to: { type: "number" },
      part: { type: "string", enum: PART_KEYS },
      shot: text,
      screen: text,
      voice: text,
    }),
  },
  composition: {
    anyOf: [
      object({
        scene: text,
        focus: text,
        light: text,
        text_on_image: text,
        avoid: text,
      }),
      { type: "null" },
    ],
  },
  copies: {
    type: "array",
    items: object({
      lever: { type: "string", enum: LEVER_KEYS },
      headline: text,
      first_line: text,
      body: text,
    }),
  },
  whatsapp: text,
});

export type BriefFormat = "reel" | "static";

const MORE_BANNED: { re: RegExp; label: string }[] = [
  { re: /\binolvidables?\b/i, label: "inolvidable" },
  { re: /\bescapate de la rutina\b/i, label: "escapate de la rutina" },
  {
    re: /(\$|\bUSD\b|\bpesos\b)\s?\d|\d\s?%/i,
    label: "un precio o porcentaje",
  },
];
/** Problemas de un texto cualquiera del anuncio. También lo usa la pantalla cuando lo edita una persona. */
export function adWording(texts: readonly string[]): string[] {
  const all = texts.join("\n");
  return [
    ...wordingProblems(texts),
    ...MORE_BANNED.filter((b) => b.re.test(all)).map((b) => `Sacá ${b.label}.`),
  ];
}

/** Cosas que un texto generado no puede asegurar, porque nadie se las dio como dato. */
const UNPROVEN: { re: RegExp; label: string }[] = [
  {
    re: /\b(contesta|responde|atiende|escribe) una persona\b/i,
    label: "No digas que contesta una persona.",
  },
  {
    re: /\b(se (ocupan|llenan|agotan|van) (primero|r[aá]pido|enseguida|antes)|primero se (ocupan|llenan|agotan)|quedan? (muy )?poc[oa]s|[uú]ltim[oa]s (lugares|cabañas|fechas|unidades)|m[aá]s pedid[oa]s?)\b/i,
    label:
      "No asegures demanda ni que quedan pocos: solo la cantidad de lugares.",
  },
];

const tidy = (o: Output): Output => ({
  ...o,
  title: cleanText(o.title),
  angle: cleanText(o.angle),
  hook: cleanText(o.hook),
  why: cleanText(o.why),
  // Sin cleanText: toma los espacios para completar ("del __ al __") como si fueran negrita.
  whatsapp: o.whatsapp.replace(/\s*[—–]\s*/g, ", ").trim(),
  scenes: o.scenes.map((s) => ({
    ...s,
    shot: cleanText(s.shot),
    screen: cleanText(s.screen),
    voice: cleanText(s.voice),
  })),
  composition: o.composition && {
    scene: cleanText(o.composition.scene),
    focus: cleanText(o.composition.focus),
    light: cleanText(o.composition.light),
    text_on_image: cleanText(o.composition.text_on_image),
    avoid: cleanText(o.composition.avoid),
  },
  copies: o.copies.map((c) => ({
    ...c,
    headline: cleanText(c.headline),
    first_line: cleanText(c.first_line),
    body: cleanText(c.body),
  })),
});

/** Todo lo que está mal, en palabras que Claude puede corregir en el segundo intento. */
export function briefProblems(o: Output, format: BriefFormat): string[] {
  const out: string[] = [];
  if (format === "reel") {
    if (!o.scenes.length) out.push("Faltan las escenas del reel.");
    else {
      if (o.scenes[0]!.from !== 0) out.push("La primera escena empieza en 0.");
      if (o.scenes.some((s, i) => i > 0 && s.from !== o.scenes[i - 1]!.to))
        out.push("Las escenas tienen que ir pegadas, sin huecos.");
      if (o.scenes.some((s) => s.to <= s.from))
        out.push("Hay una escena que termina antes de empezar.");
      const end = o.scenes.at(-1)!.to;
      if (end < 15 || end > 30)
        out.push("El reel dura entre 15 y 30 segundos.");
      const order = o.scenes.map((s) => PART_KEYS.indexOf(s.part));
      if (order.some((n, i) => i > 0 && n < order[i - 1]!))
        out.push("El orden es gancho, agitacion, desarrollo y remate.");
      if (new Set(order).size < PART_KEYS.length)
        out.push("Falta alguna de las cuatro partes del reel.");
    }
  } else if (!o.composition) out.push("Falta la composición de la foto.");
  if (new Set(o.copies.map((c) => c.lever)).size !== LEVER_KEYS.length)
    out.push("Tiene que haber cinco textos, uno por palanca.");
  out.push(
    ...adWording([
      o.title,
      o.hook,
      ...o.scenes.flatMap((s) => [s.screen, s.voice]),
      o.composition?.text_on_image ?? "",
      ...o.copies.flatMap((c) => [c.headline, c.first_line, c.body]),
      o.whatsapp,
    ]),
    ...waProblems(o.whatsapp),
    ...UNPROVEN.filter((u) =>
      [
        o.hook,
        ...o.scenes.flatMap((s) => [s.screen, s.voice]),
        ...o.copies.flatMap((c) => [c.headline, c.first_line, c.body]),
      ].some((t) => u.re.test(t)),
    ).map((u) => u.label),
  );
  return out;
}

const Traits = z.record(z.string(), z.unknown()).catch({});
const say = (v: unknown) => (typeof v === "string" && v ? v : "sin dato");

export type BriefInput = {
  personaId: string;
  format: BriefFormat;
  /** Lo que pide la persona: "que salga la pileta", "para el finde largo". */
  note?: string;
  /** Regalo que se autoriza a prometer en este anuncio, además del que ya da la web de reservas. */
  gift?: string;
};

export class BriefError extends Error {}

/** Junta los datos reales y devuelve el pedido armado, sin llamar a Claude. */
export async function briefFacts(
  db: Db,
  propertyId: string,
  input: BriefInput,
  now = new Date(),
) {
  const { data: p, error } = await db
    .from("properties")
    .select("id, org_id, name, city, province, timezone, settings")
    .eq("id", propertyId)
    .single();
  if (error) throw new Error(`brief: ${error.message}`);
  const today = toLocalDateString(now, p.timezone);
  const [persona, offers, types, units, plans, map, ads] = await Promise.all([
    db
      .from("personas")
      .select("id, name, description, traits, brief, best_offers, cluster_key")
      .eq("id", input.personaId)
      .eq("property_id", p.id)
      .maybeSingle(),
    db
      .from("offers")
      .select("name, description")
      .eq("property_id", p.id)
      .eq("active", true)
      .order("name")
      .limit(40),
    db
      .from("unit_types")
      .select("id, name, description, max_occupancy, amenities")
      .eq("property_id", p.id)
      .order("name")
      .limit(30),
    db
      .from("units")
      .select("unit_type_id")
      .eq("property_id", p.id)
      .eq("active", true)
      .limit(1000),
    db
      .from("rate_plans")
      .select("name, cancellation_policy")
      .eq("property_id", p.id)
      .limit(10),
    db.rpc("satisfaction_map", {
      p_property_id: p.id,
      p_from: addDays(today, -365),
    }),
    loadAdRows(db, p.id, today),
  ]);
  const failed =
    persona.error ??
    offers.error ??
    types.error ??
    units.error ??
    plans.error ??
    map.error;
  if (failed) throw new Error(`brief: ${failed.message}`);
  if (!persona.data) throw new BriefError("No encontré ese tipo de huésped.");
  const segment = persona.data.cluster_key?.split(":")[0] ?? "";
  const valued = z
    .object({
      segments: z.array(
        z.object({
          segment: z.string(),
          aspect: z.string(),
          n: z.number(),
          positive: z.number(),
          negative: z.number(),
        }),
      ),
    })
    .parse(map.data)
    .segments.filter((s) => s.positive >= 2 && s.positive > s.negative);
  const mine = valued.filter((s) => s.segment === segment);
  const best = (mine.length ? mine : valued)
    .sort((a, b) => b.positive - b.negative - (a.positive - a.negative))
    .slice(0, 6);
  const complained = z
    .object({
      segments: z.array(
        z.object({
          aspect: z.string(),
          positive: z.number(),
          negative: z.number(),
        }),
      ),
    })
    .parse(map.data)
    .segments.filter((s) => s.negative >= 3 && s.negative > s.positive)
    .map((s) => aspectLabel(s.aspect));
  const policy = plans
    .data!.map((x) => {
      const v = x.cancellation_policy as { texto?: unknown } | null;
      return typeof v?.texto === "string" ? v.texto : "";
    })
    .find(Boolean);
  const t = Traits.parse(persona.data.traits);
  const b = Traits.parse(persona.data.brief);
  const top = winners(ads.rows);
  const settings = Traits.parse(p.settings);
  const benefit = Traits.parse(settings.booking_engine).benefit;
  const gifts = [
    input.gift?.trim(),
    typeof benefit === "string" && benefit
      ? `${benefit} (para quien reserva directo)`
      : "",
  ].filter(Boolean);
  const prompt = `FORMATO: ${input.format === "reel" ? "reel" : "foto"}
ALOJAMIENTO: ${p.name}, en ${[p.city, p.province].filter(Boolean).join(", ") || "Argentina"}
${input.note ? `PEDIDO DE LA PERSONA QUE LO ENCARGA (respetalo si no rompe las reglas): ${input.note}\n` : ""}
A QUIÉN LE HABLAMOS: ${persona.data.name}
- ${say(persona.data.description)}
- Qué valoran: ${say(b.values)}
- Qué compran: ${say(b.buys)}
- Cómo hablarles: ${say(b.approach)}
- Vienen de: ${say(t.origen)}. Meses: ${say(t.meses)}. ${say(t.estadia)}. ${say(t.anticipacion)}.

LO MÁS VALORADO EN SUS ENCUESTAS Y MENSAJES: ${best.map((s) => aspectLabel(s.aspect)).join(", ") || "sin datos todavía"}
DE ESTO HUBO QUEJAS, NO LO PROMETAS: ${[...new Set(complained)].join(", ") || "nada"}

DÓNDE DUERMEN
${types.data!.map((u) => `- ${u.name}: ${u.description ?? ""} Hasta ${u.max_occupancy} personas. ${z.array(z.string()).catch([]).parse(u.amenities).join(", ")}`).join("\n")}

ESCASEZ REAL (lo único que se puede decir): ${types
    .data!.map((u) => {
      const n = units.data!.filter((x) => x.unit_type_id === u.id).length;
      return `${n} ${n === 1 ? "unidad" : "unidades"} de ${u.name}`;
    })
    .join("; ")}
CATÁLOGO PARA SUMAR: ${offers.data!.map((o) => o.name).join(", ") || "vacío"}
REGALOS AUTORIZADOS: ${gifts.join(", ") || "ninguno"}
POLÍTICA DE CANCELACIÓN: ${policy ?? "sin dato: no la menciones"}

ANUNCIOS QUE GANARON EN SU CONJUNTO: ${top.map((a) => a.name).join("; ") || "todavía no hay un ganador claro"}`;
  return { property: p, persona: persona.data, prompt };
}

export async function generateBrief(
  db: Db,
  propertyId: string,
  input: BriefInput,
  opts: { transport?: Transport; userId?: string | null; now?: Date } = {},
): Promise<{ id: string; costMicros: number; output: Output }> {
  const f = await briefFacts(db, propertyId, input, opts.now);
  const { property: p } = f;
  if (!(await withinAiBudget(db, p.org_id, p.id)))
    throw new BriefError(
      "Se terminó el presupuesto de inteligencia artificial de este mes.",
    );
  let cost = 0;
  let problems: string[] = [];
  let output: Output | null = null;
  for (let i = 0; i < 2; i++) {
    const r = await callClaudeJson(
      {
        db,
        orgId: p.org_id,
        propertyId: p.id,
        purpose: "creative_brief",
        transport: opts.transport,
      },
      {
        model: modelFor("strategy"),
        max_tokens: 8000,
        effort: "medium",
        system: [{ type: "text", text: SYSTEM }],
        messages: [
          {
            role: "user",
            content: problems.length
              ? `${f.prompt}\n\nEN EL INTENTO ANTERIOR HUBO ESTOS PROBLEMAS. Hacelo de nuevo sin ellos:\n${problems.map((x) => `- ${x}`).join("\n")}`
              : f.prompt,
          },
        ],
        schema: SCHEMA,
      },
      Output,
    );
    cost += r.costMicros;
    const o = tidy(r.data);
    problems = briefProblems(o, input.format);
    if (!problems.length) {
      output = o;
      break;
    }
  }
  if (!output) {
    console.error(`[brief] no pasó el control: ${problems.join(" ")}`);
    throw new BriefError(
      "El texto no pasó el control de la marca dos veces seguidas. Probá de nuevo, o con otro pedido.",
    );
  }
  const { data: row, error } = await db
    .from("creatives")
    .insert({
      org_id: p.org_id,
      property_id: p.id,
      name: output.title,
      kind: input.format === "reel" ? "video" : "image",
      format: input.format,
      angle: output.angle,
      hook: output.hook,
      persona_id: f.persona.id,
      source: "ai",
      status: "idea",
      wa_message: output.whatsapp || DEFAULT_WA,
      brief: {
        title: output.title,
        why: output.why,
        hook: output.hook,
        scenes: input.format === "reel" ? output.scenes : [],
        composition: input.format === "static" ? output.composition : null,
      } as NonNullable<Json>,
      copy_variants: output.copies.map((c) => ({
        lever: c.lever,
        headline: c.headline,
        body: `${c.first_line}\n\n${c.body}`,
      })) as NonNullable<Json>,
      created_by: opts.userId ?? null,
    })
    .select("id")
    .single();
  if (error) throw new Error(`brief: ${error.message}`);
  return { id: row.id, costMicros: cost, output };
}
