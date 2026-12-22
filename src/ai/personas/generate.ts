// Tipos de huésped: la base agrupa a los que ya vinieron por con quién viajan y si volvieron, y cuenta
// cuánto gastan, qué compran, qué valoran y por dónde llegan. Claude le pone nombre y lo escribe como
// una ficha. Los números que se muestran son siempre los de la base.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { modelFor, withinAiBudget, type Transport } from "@/ai/client";
import { cleanText } from "@/ai/seller/filter";
import { callClaudeJson } from "@/ai/structured";
import { wordingProblems } from "@/domain/email/content";
import { SEGMENT_LABEL, type Segment } from "@/domain/offers/moments";
import { aspectLabel } from "@/domain/satisfaction/aspects";
import { BOOKING_CHANNEL } from "@/lib/labels";
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;
const n = z.coerce.number();
const Top = z.array(z.object({ name: z.string(), n })).optional();

export const Cluster = z.object({
  key: z.string(),
  segment: z.string(),
  returning: z.boolean(),
  guests: n,
  stays: n,
  value_per_guest: n,
  top_value_guests: n,
  nights: n,
  adults: n,
  children: n,
  weekend_share: n,
  lead_days: n,
  direct_share: n,
  extras_per_stay: n,
  top: z
    .object({
      city: Top,
      channel: Top,
      occasion: Top,
      month: Top,
      extra: Top,
      valued: Top,
    })
    .nullable()
    .transform((t) => t ?? {}),
});
export type Cluster = z.infer<typeof Cluster>;

const Card = z.object({
  key: z.string(),
  name: z.string().min(3).max(60),
  who: z.string().min(1),
  values: z.string().min(1),
  buys: z.string().min(1),
  approach: z.string().min(1),
  offers: z.array(z.string()).max(4),
});
type Card = z.infer<typeof Card>;

const SYSTEM = `Escribís fichas de tipos de huésped para el dueño de un alojamiento turístico en Argentina, a partir de datos reales de los que ya vinieron. Castellano rioplatense con voseo, concreto, sin siglas.

Por cada grupo:
- key: la misma que recibís.
- name: de 2 a 5 palabras que lo pinten ("Familias cordobesas de octubre"). Distinto para cada grupo.
- who: 1 o 2 oraciones. Quiénes son, de dónde vienen, con cuánta anticipación reservan, cuánto se quedan.
- values: 1 oración con lo que valoran, según lo que ellos mismos escribieron. Si no hay datos, decilo.
- buys: 1 oración con lo que compran además de la estadía. Si no hay datos, decilo.
- approach: 1 oración con cómo hablarles y por dónde llegarles.
- offers: hasta 3 nombres del catálogo que recibís, copiados igual.

REGLAS
- Solo lo que dicen los datos. No inventes edades, profesiones ni motivos.
- Si un grupo es chico (menos de 20 huéspedes), decí que es una primera pista.
- No escribas montos ni porcentajes: la pantalla ya los muestra.
- Nada de descuentos ni de bajar precios.
- Sin guiones largos ni "experiencia única", "optimizar", "potenciar", "engagement", "no es X sino Y".`;

const text = { type: "string" };
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["cards"],
  properties: {
    cards: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "key",
          "name",
          "who",
          "values",
          "buys",
          "approach",
          "offers",
        ],
        properties: {
          key: text,
          name: text,
          who: text,
          values: text,
          buys: text,
          approach: text,
          offers: { type: "array", items: text },
        },
      },
    },
  },
};

const MONTHS =
  "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(
    " ",
  );
const top = (
  t: z.infer<typeof Top>,
  label: (s: string) => string = (s) => s,
  max = 3,
) =>
  (t ?? [])
    .slice(0, max)
    .map((x) => label(x.name))
    .join(", ");
const channel = (c: string) =>
  BOOKING_CHANNEL[c as keyof typeof BOOKING_CHANNEL] ?? c;
export const segmentText = (c: Pick<Cluster, "segment" | "returning">) =>
  `${SEGMENT_LABEL[c.segment as Segment] ?? "Huéspedes"} que ${c.returning ? "ya volvieron" : "vinieron una vez"}`;

/** Lo que se muestra en la ficha, en palabras. */
function traitsOf(c: Cluster): Record<string, string> {
  const out: Record<string, string> = {
    grupo: segmentText(c),
    estadia: `${String(c.nights).replace(".", ",")} noches en promedio`,
    anticipacion: `Reservan ${c.lead_days} días antes`,
    directo: `${Math.round(c.direct_share * 100)}% reserva directo`,
    extras_cents: String(c.extras_per_stay),
  };
  const add = (k: string, v: string) => {
    if (v) out[k] = v;
  };
  add("origen", top(c.top.city));
  add("llegan_por", top(c.top.channel, channel));
  add(
    "meses",
    top(c.top.month, (m) => MONTHS[Number(m) - 1] ?? m),
  );
  add("ocasion", top(c.top.occasion));
  return out;
}

/** Ficha sin IA: si no hay presupuesto o el texto no sirve. */
function plainCard(c: Cluster, offers: string[]): Card {
  const from = top(c.top.city, undefined, 2);
  return {
    key: c.key,
    name: segmentText(c),
    who: `Se quedan ${String(c.nights).replace(".", ",")} noches y reservan ${c.lead_days} días antes${from ? `. Vienen sobre todo de ${from}` : ""}.`,
    values: top(c.top.valued, aspectLabel)
      ? `Lo que más destacan: ${top(c.top.valued, aspectLabel)}.`
      : "Todavía no hay comentarios suyos.",
    buys: top(c.top.extra)
      ? `Suelen sumar: ${top(c.top.extra)}.`
      : "Todavía no compraron extras.",
    approach: `Llegan más por ${top(c.top.channel, channel, 2) || "distintos canales"}.`,
    offers,
  };
}

export async function generatePersonas(
  db: Db,
  propertyId: string,
  opts: { transport?: Transport; now?: Date } = {},
): Promise<{ personas: number; writtenBy: "ai" | "template" }> {
  const [{ data: p, error }, clusters, catalog, existing] = await Promise.all([
    db
      .from("properties")
      .select("id, org_id, name")
      .eq("id", propertyId)
      .single(),
    db.rpc("persona_clusters", { p_property_id: propertyId }),
    db
      .from("offers")
      .select("name")
      .eq("property_id", propertyId)
      .eq("active", true)
      .order("name")
      .limit(100),
    db
      .from("personas")
      .select("id, name, cluster_key")
      .eq("property_id", propertyId)
      .order("created_at")
      .limit(200),
  ]);
  const failed = error ?? clusters.error ?? catalog.error ?? existing.error;
  if (failed || !p) throw new Error(`tipos de huésped: ${failed?.message}`);
  const list = z.array(Cluster).parse(clusters.data);
  if (!list.length) return { personas: 0, writtenBy: "template" };
  const offers = catalog.data!.map((o) => o.name);
  const bought = (c: Cluster) =>
    (c.top.extra ?? [])
      .map((x) => x.name)
      .filter((x) => offers.includes(x))
      .slice(0, 3);
  const cards = new Map(list.map((c) => [c.key, plainCard(c, bought(c))]));
  let writtenBy: "ai" | "template" = "template";
  if (await withinAiBudget(db, p.org_id, p.id)) {
    try {
      const { data } = await callClaudeJson(
        {
          db,
          orgId: p.org_id,
          propertyId: p.id,
          purpose: "personas",
          transport: opts.transport,
        },
        {
          model: modelFor("strategy"),
          max_tokens: 6000,
          effort: "low",
          system: [{ type: "text", text: SYSTEM }],
          messages: [
            {
              role: "user",
              content: `Alojamiento: ${p.name}\nCATÁLOGO: ${offers.join(", ") || "(vacío)"}\n\nGRUPOS\n${list
                .map(
                  (c) =>
                    `key ${c.key}: ${segmentText(c)}. ${c.guests} huéspedes, ${c.nights} noches, ${c.adults} adultos y ${c.children} chicos en promedio, reservan ${c.lead_days} días antes, ${Math.round(c.weekend_share * 100)}% llega de jueves a sábado. Vienen de: ${top(c.top.city) || "sin dato"}. Meses: ${top(c.top.month, (m) => MONTHS[Number(m) - 1] ?? m) || "sin dato"}. Ocasión: ${top(c.top.occasion) || "sin dato"}. Llegan por: ${top(c.top.channel, channel) || "sin dato"}. Compran: ${top(c.top.extra) || "nada todavía"}. Destacan para bien: ${top(c.top.valued, aspectLabel) || "sin comentarios"}.`,
                )
                .join("\n")}`,
            },
          ],
          schema: SCHEMA,
        },
        z.object({ cards: z.array(Card) }),
      );
      for (const raw of data.cards) {
        if (!cards.has(raw.key)) continue;
        const card: Card = {
          ...raw,
          name: cleanText(raw.name),
          who: cleanText(raw.who),
          values: cleanText(raw.values),
          buys: cleanText(raw.buys),
          approach: cleanText(raw.approach),
          offers: raw.offers.filter((o) => offers.includes(o)),
        };
        if (
          wordingProblems([
            card.name,
            card.who,
            card.values,
            card.buys,
            card.approach,
          ]).length
        )
          continue;
        cards.set(card.key, card);
        writtenBy = "ai";
      }
    } catch (err) {
      console.error(
        `[personas] ${err instanceof Error ? err.message : "error"}`,
      );
    }
  }
  // Las fichas cargadas a mano antes de este cálculo se aprovechan: hay segmentos de email que las usan.
  const free = existing.data!.filter((x) => !x.cluster_key);
  for (const c of list) {
    const card = cards.get(c.key)!;
    const at = c.returning
      ? -1
      : free.findIndex((x) => x.name.toLowerCase().includes(c.segment));
    const id =
      existing.data!.find((x) => x.cluster_key === c.key)?.id ??
      (at >= 0 ? free.splice(at, 1)[0]!.id : undefined);
    const row = {
      org_id: p.org_id,
      property_id: p.id,
      cluster_key: c.key,
      name: card.name,
      description: card.who,
      size: c.guests,
      avg_value_cents: Math.round(c.value_per_guest),
      traits: traitsOf(c) as NonNullable<Json>,
      best_offers: card.offers as NonNullable<Json>,
      brief: {
        values: card.values,
        buys: card.buys,
        approach: card.approach,
      } as NonNullable<Json>,
      generated_at: (opts.now ?? new Date()).toISOString(),
    };
    const { error: notSaved } = id
      ? await db.from("personas").update(row).eq("id", id)
      : await db.from("personas").insert(row);
    if (notSaved) throw new Error(`tipos de huésped: ${notSaved.message}`);
  }
  const { error: notAssigned } = await db.rpc("assign_personas", {
    p_property_id: p.id,
  });
  if (notAssigned) throw new Error(`tipos de huésped: ${notAssigned.message}`);
  return { personas: list.length, writtenBy };
}
