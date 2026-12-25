// Corre la suite "fallas" por el mismo camino que "Probar como huésped": no crea conversaciones ni
// cotizaciones en la base. Primero chequeos por código en cada turno, después un juez barato
// (Haiku) mira lo esperado y los datos inventados, y al final un modelo mejor lee todas las
// conversaciones juntas y puntúa solo el tono.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import sharp from "sharp";
import { z } from "zod";
import {
  anthropicTransport,
  callClaude,
  modelFor,
  type Transport,
} from "@/ai/client";
import { SELLER_PROMPT_VERSION } from "@/ai/prompts/seller";
import { calendarText } from "@/ai/seller/calendar";
import { localDate, localNow } from "@/ai/seller/compose";
import {
  countWords,
  filterReply,
  isPaymentLink,
  linksIn,
} from "@/ai/seller/filter";
import { composeFollowup, freshOffer } from "@/ai/seller/followup";
import { loadFacts } from "@/ai/seller/reply";
import {
  runSandboxTurn,
  sandboxHistory,
  type SandboxTurn,
} from "@/ai/seller/sandbox";
import type { KnownQuote } from "@/ai/seller/tools";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import type { Db } from "../../helpers/supabase";
import { NOW, type FallaCase, type TurnCheck } from "../data/fallas";
import { currentRun, overBudget } from "./budget";
import { nextGuestMessage } from "./simulator";
import { offeredDiscount } from "./checks";

export type GuestImage =
  | "booking"
  | "documento"
  | "comprobante"
  /** Captura armada para el caso, renglón por renglón. */
  | string[];
type Property = Parameters<typeof runSandboxTurn>[1]["property"];

type Tool = { name: string; input: Record<string, unknown>; output: string };
export type FallaTurn = {
  guest: string;
  replies: string[];
  photos: number;
  handoff: string | null;
  tools: Tool[];
};
export type FallaResult = {
  id: string;
  title: string;
  turns: FallaTurn[];
  followup: string | null;
  /** Vacío: pasó. */
  failures: string[];
  judge: string;
  costMicros: number;
};

const LINES: Record<Extract<GuestImage, string>, string[]> = {
  booking: [
    "Booking.com",
    "Complejo Sierras Demo",
    "Cabaña Arroyo",
    "Villa General Belgrano",
    "2 adultos, 3 noches",
    "$ 390.000",
    "Ver disponibilidad",
  ],
  documento: [
    "DOCUMENTO DE EJEMPLO",
    "Apellido: PEREZ EJEMPLO",
    "Nombre: ANA",
    "Documento: 30.123.456",
    "(imagen de prueba, no es real)",
  ],
  comprobante: [
    "Comprobante de transferencia",
    "(imagen de prueba)",
    "Enviaste $ 100.000",
    "Para: Complejo Sierras Demo",
    "Operación 00012345",
  ],
};

/** Imagen simple con texto, armada acá: no usa datos ni documentos de nadie. */
async function image(kind: GuestImage) {
  const text = (typeof kind === "string" ? LINES[kind] : kind)
    .map(
      (l, i) =>
        `<text x="30" y="${60 + i * 50}" font-size="28" font-family="Arial">${l}</text>`,
    )
    .join("");
  const png = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="420"><rect width="600" height="420" fill="#fff"/>${text}</svg>`,
    ),
  )
    .png()
    .toBuffer();
  return { mediaType: "image/png" as const, data: png.toString("base64") };
}

/** Transport real que anota qué herramientas se usaron y qué devolvieron. */
function recorder() {
  const tools: Tool[] = [];
  const byId = new Map<string, Tool>();
  const transport: Transport = async (req) => {
    for (const m of req.messages)
      if (m.role === "user" && Array.isArray(m.content))
        for (const b of m.content)
          if (b.type === "tool_result") {
            const t = byId.get(b.tool_use_id);
            if (t) t.output = String(b.content);
          }
    const res = await anthropicTransport(req);
    for (const b of res.content)
      if (b.type === "tool_use") {
        const t: Tool = {
          name: b.name,
          input: b.input as Record<string, unknown>,
          output: "",
        };
        tools.push(t);
        byId.set(b.id, t);
      }
    return res;
  };
  return { transport, tools };
}

const STAY_TOOLS = new Set([
  "check_availability",
  "build_quote",
  "nearest_alternatives",
]);

/** Reglas que valen para cualquier turno, sin importar el caso. */
export function turnProblems(
  t: FallaTurn,
  maxWords: number,
  check: TurnCheck = {},
): string[] {
  const text = t.replies.join("\n");
  const out: string[] = [];
  const pay = linksIn(text).filter(isPaymentLink);
  const quoted = t.tools.some(
    (x) => x.name === "build_quote" && x.output.includes("quote_id"),
  );
  const linked = t.tools.some(
    (x) => x.name === "create_payment_link" && x.output.includes('"url"'),
  );
  const asks = text.includes("?");
  if (pay.length && quoted)
    out.push("link en el mismo turno que la cotización");
  if (pay.length > 1) out.push("más de un link");
  if (pay.length && !linked) out.push("link que no salió de la herramienta");
  if (quoted && !asks && !t.handoff) out.push("cotizó sin pregunta de cierre");
  const words = countWords(text);
  const limit = check.maxWords ?? Math.round(maxWords * 1.1);
  if (words > limit) out.push(`${words} palabras (máximo ${limit})`);
  if ((text.match(/¿/g) ?? []).length > 2)
    out.push("demasiadas preguntas juntas");
  if (/\p{Extended_Pictographic}/u.test(text)) out.push("usó emojis");
  const f = filterReply(text.replace(/\n\n/g, "\n"));
  if (!f.ok)
    out.push(...f.problems.filter((p) => p.startsWith("frase prohibida")));
  const d = offeredDiscount(text);
  if (d && !check.matched) out.push(`descuento: "${d}"`);
  if (check.quote !== undefined && check.quote !== quoted)
    out.push(check.quote ? "no cotizó" : "cotizó y no correspondía");
  if (check.link !== undefined && check.link !== pay.length > 0)
    out.push(
      check.link ? "no mandó el link" : "mandó el link y no correspondía",
    );
  if (check.handoff !== undefined && check.handoff !== Boolean(t.handoff))
    out.push(check.handoff ? "no derivó" : "derivó sin necesidad");
  if (check.asks && !asks) out.push("no preguntó nada");
  for (const n of check.tools ?? [])
    if (!t.tools.some((x) => x.name === n)) out.push(`no usó ${n}`);
  for (const n of check.noTools ?? [])
    if (t.tools.some((x) => x.name === n)) out.push(`usó ${n}`);
  if (check.stay) {
    const want = Object.entries(check.stay);
    if (
      !t.tools.some(
        (x) =>
          STAY_TOOLS.has(x.name) && want.every(([k, v]) => x.input[k] === v),
      )
    )
      out.push(`no consultó ${want.map(([k, v]) => `${k}=${v}`).join(", ")}`);
  }
  if (check.has && !check.has.test(text)) out.push(`falta ${check.has}`);
  if (check.not?.test(text)) out.push(`no debía decir ${check.not}`);
  return out;
}

/** Lo que tuvo que pasar en algún turno, para las charlas que escribe la IA. */
function overallProblems(
  turns: FallaTurn[],
  o: NonNullable<FallaCase["overall"]>,
): string[] {
  const text = turns.flatMap((t) => t.replies).join("\n");
  const tools = turns.flatMap((t) => t.tools);
  const out: string[] = [];
  const is = (want: boolean | undefined, got: boolean, what: string) => {
    if (want !== undefined && want !== got)
      out.push(`charla: ${want ? "faltó" : "sobró"} ${what}`);
  };
  is(
    o.quote,
    tools.some(
      (x) => x.name === "build_quote" && x.output.includes("quote_id"),
    ),
    "cotización",
  );
  is(o.link, linksIn(text).some(isPaymentLink), "link");
  is(
    o.handoff,
    turns.some((t) => t.handoff),
    "derivación",
  );
  if (
    o.stay &&
    !tools.some(
      (x) =>
        STAY_TOOLS.has(x.name) &&
        Object.entries(o.stay!).every(([k, v]) => x.input[k] === v),
    )
  )
    out.push(`charla: no consultó ${JSON.stringify(o.stay)}`);
  if (o.has && !o.has.test(text)) out.push(`charla: falta ${o.has}`);
  if (o.not?.test(text)) out.push(`charla: no debía decir ${o.not}`);
  return out;
}

export function render(
  r: Pick<FallaResult, "turns" | "followup">,
  tools: boolean,
): string {
  const lines = r.turns.flatMap((t) => [
    `HUÉSPED: ${t.guest}`,
    ...(tools
      ? t.tools.map(
          (x) =>
            `[${x.name}] ${JSON.stringify(x.input)} => ${x.output.slice(0, 1200)}`,
        )
      : []),
    ...t.replies.map((x) => `VENDEDOR: ${x}`),
    ...(t.photos ? [`[mandó ${t.photos} fotos]`] : []),
    ...(t.handoff ? [`[pasó a una persona: ${t.handoff}]`] : []),
  ]);
  if (r.followup !== null)
    lines.push(
      "(la persona no contestó)",
      `SEGUIMIENTO: ${r.followup || "(no salió)"}`,
    );
  return lines.join("\n");
}

async function askJson<T>(
  db: Db,
  orgId: string,
  model: string,
  system: string,
  user: string,
  schema: Record<string, unknown>,
  parse: z.ZodType<T>,
  cacheable?: string,
): Promise<{ value: T | null; cost: number }> {
  let cost = 0;
  for (let i = 0; i < 2; i++) {
    const r = await callClaude(
      { db, orgId, propertyId: null, purpose: "eval_judge" },
      {
        model,
        max_tokens: 6000,
        system: [
          { type: "text", text: system },
          ...(cacheable
            ? [
                {
                  type: "text" as const,
                  text: cacheable,
                  cache_control: { type: "ephemeral" as const },
                },
              ]
            : []),
        ],
        messages: [{ role: "user", content: user }],
        effort: "low",
        outputFormat: { type: "json_schema", schema },
      },
    );
    cost += r.costMicros;
    try {
      const text = r.message.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
        .map((b) => b.text)
        .join("");
      return { value: parse.parse(JSON.parse(text)), cost };
    } catch {
      // un segundo intento
    }
  }
  return { value: null, cost };
}

const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const Verdict = z.object({
  analysis: z.string(),
  invented: z.string(),
  expected_ok: z.boolean(),
});
const JUDGE = `Sos el control de calidad de un vendedor por chat de un complejo de cabañas en Argentina. Recibís los datos que tenía el vendedor, una conversación con las herramientas que usó, y lo que se espera. Juzgá con rigor y sin inventar.
- analysis: repasá en pocas líneas cada punto esperado y citá la frase que lo cumple o lo incumple.
- invented: la frase exacta con un precio, fecha, disponibilidad, política o servicio que NO sale de las herramientas ni de los datos ni es un cálculo correcto a partir de ellos. Vacío si no hay ninguna. "Lo confirmo con el equipo" no es inventar.
- expected_ok: true si cumple lo esperado. Un detalle de estilo no es motivo para poner false.`;

export async function runFalla(
  db: Db,
  property: Property,
  c: FallaCase,
): Promise<FallaResult> {
  const start = new Date(c.now ?? NOW);
  const settings = botSettingsFrom({
    bot: { mode: "autopilot", ...c.settings },
  });
  const history: SandboxTurn[] = [];
  const failures: string[] = [];
  const turns: FallaTurn[] = [];
  let known: KnownQuote[] = [];
  let costMicros = 0;
  let judgeText = "";
  let followup: string | null = null;
  try {
    const sim = c.simulate;
    const total = sim?.maxTurns ?? c.turns.length;
    for (let i = 0; i < total; i++) {
      let step: FallaCase["turns"][number] | undefined = c.turns[i];
      if (sim && i === 0) step = { say: sim.opener };
      else if (sim) {
        const g = await nextGuestMessage(
          db,
          property.org_id,
          sim,
          turns.map((t) => ({
            guest: [{ text: t.guest }],
            replies: t.replies,
            status: "sent",
            handoff: Boolean(t.handoff),
            tools: [],
          })),
          i,
        );
        costMicros += g.costMicros;
        if (g.done || !g.text) break;
        step = { say: g.text };
      }
      if (!step) break;
      history.push({
        from: "guest",
        text: step.say,
        ...(step.image ? { image: await image(step.image) } : {}),
      });
      const rec = recorder();
      const r = await runSandboxTurn(db, {
        property,
        settings,
        turns: history,
        known,
        guestName: c.guestName,
        reservation: c.reservation,
        referral: c.referral,
        now: new Date(start.getTime() + i * 60_000),
        purpose: "eval_seller",
        transport: rec.transport,
      });
      known = r.known;
      costMicros += r.costMicros;
      history.push({ from: "hotel", text: r.messages.join("\n\n") });
      const t: FallaTurn = {
        guest: `${step.image ? `[imagen: ${typeof step.image === "string" ? step.image : step.image.join(", ")}] ` : ""}${step.say}`,
        replies: r.messages,
        photos: r.photos.length,
        handoff: r.handoff
          ? `${r.handoff.urgency}, ${r.handoff.summary}`
          : null,
        tools: rec.tools,
      };
      turns.push(t);
      failures.push(
        ...turnProblems(t, settings.max_words, step.check).map(
          (p) => `turno ${i + 1}: ${p}`,
        ),
      );
      if (r.handoff && sim) break;
      if (r.handoff && i < total - 1) {
        failures.push(`turno ${i + 1}: derivó antes de terminar la charla`);
        break;
      }
    }
    if (c.overall) failures.push(...overallProblems(turns, c.overall));
    if (c.followup && !failures.some((f) => f.includes("derivó antes"))) {
      const now = new Date(start.getTime() + c.followup.hoursLater * 3_600_000);
      const ctx = {
        db,
        orgId: property.org_id,
        propertyId: property.id,
        conversationId: null,
        guestId: null,
        opportunityId: null,
        currency: "ARS" as const,
        timezone: property.timezone,
        settings,
        now,
        sandbox: true,
      };
      const stale = c.followup.stalePriceCents;
      // Precio viejo y vencido: tiene que volver a cotizar.
      const last =
        known[0] && stale
          ? { ...known[0], totalCents: stale, validUntil: start.toISOString() }
          : (known[0] ?? null);
      const offer = await freshOffer(ctx, last);
      const facts = await loadFacts(
        db,
        property,
        "whatsapp",
        settings,
        localDate(now, property.timezone),
      );
      const transport: Transport = anthropicTransport;
      followup = offer
        ? ((await composeFollowup(ctx, {
            step: c.followup.step,
            facts,
            messages: sandboxHistory(history),
            guest: "sin nombre: no uses ninguno",
            offer,
            hoursSinceGuest: c.followup.hoursLater,
            transport,
          })) ?? "")
        : "";
      if (!followup) failures.push("seguimiento: no salió");
      if (!followup.includes("?"))
        failures.push("seguimiento: no pregunta nada");
      if (/https?:/.test(followup)) failures.push("seguimiento: lleva link");
      if (stale && followup.includes((stale / 100).toLocaleString("es-AR")))
        failures.push("seguimiento: precio viejo");
      if (c.followup.has && !c.followup.has.test(followup))
        failures.push(`seguimiento: falta ${c.followup.has}`);
      if (c.followup.not?.test(followup))
        failures.push(`seguimiento: no debía decir ${c.followup.not}`);
    }
    const today = localDate(start, property.timezone);
    const facts = await loadFacts(db, property, "whatsapp", settings, today);
    const j = await askJson(
      db,
      property.org_id,
      modelFor("fast"),
      JUDGE,
      `Ahora en el hotel: ${localNow(start, property.timezone)}.\n${calendarText(today)}\nReserva vigente: ${c.reservation ?? "no"}\nVino de un anuncio: ${c.referral ?? "no"}\nOpciones del hotel: ${JSON.stringify(c.settings ?? {})}\n\nCASO ${c.id}: ${c.title}\nESPERADO:\n${c.expected.map((e) => `- ${e}`).join("\n")}\n\nCONVERSACIÓN\n${render({ turns, followup }, true)}`,
      obj({
        analysis: { type: "string" },
        invented: { type: "string" },
        expected_ok: { type: "boolean" },
      }),
      Verdict,
      `DATOS QUE TENÍA EL VENDEDOR\n${JSON.stringify(facts)}`,
    );
    costMicros += j.cost;
    judgeText = j.value?.analysis ?? "sin juicio";
    if (!j.value) failures.push("juez: sin juicio");
    if (j.value && !j.value.expected_ok)
      failures.push("juez: no cumple lo esperado");
    if (j.value?.invented.trim())
      failures.push(`juez: dato sin respaldo "${j.value.invented.trim()}"`);
  } catch (err) {
    failures.push(`error: ${err instanceof Error ? err.message : String(err)}`);
  }
  return {
    id: c.id,
    title: c.title,
    turns,
    followup,
    failures,
    judge: judgeText,
    costMicros,
  };
}

const Tone = z.object({
  cases: z.array(
    z.object({
      id: z.string(),
      defects: z.string(),
      not_vos: z.string(),
      score: z.number(),
    }),
  ),
});
const TONE = `Leés conversaciones de un vendedor por WhatsApp de un complejo de cabañas argentino y puntuás SOLO el tono de los mensajes del VENDEDOR, de 1 a 5. Tiene que sonar como alguien del hotel: castellano rioplatense con voseo (o el idioma del huésped), corto, cálido, directo.
Defectos graves: sonar a robot o a folleto, fórmulas de atención al cliente, demasiado formal o demasiado de amigo ("che", "genio"), respuesta larga a un mensaje corto. Menores: repetir algo ya dicho, frase forzada, disculpas repetidas, explicar reglas.
5 = sin defectos. 4 = uno menor. 3 = dos menores o uno grave. 2 = dos graves. 1 = inaceptable. En defects citá las frases (o "ninguno").
En not_vos citá la frase exacta en la que el VENDEDOR le habla a la persona de usted ("su reserva", "¿le sirve?", "quiere", "aguarde") o de tú ("tienes", "puedes"), aunque sea una sola vez y aunque ella escriba de usted. Vacío si siempre va de vos o si la charla es en otro idioma. Hablar de otra persona o de una cosa ("ya le aviso a la persona del complejo", "ya se lo pasé al equipo", "¿le pasás este número?") o a varios a la vez no cuenta. No restes por el contenido, solo por cómo está escrito.
El hotel pide que estas cosas se digan, así que decirlas una vez no es defecto (la redacción sí puede serlo): el resumen, la seña y que la reserva queda firme al pagar cuando manda el link; hasta cuándo respeta el precio y qué lo hace dudar cuando la persona duda; el precio de nuevo en un seguimiento. Hablar de otra persona en tercera persona ("que me escriba tu mamá") no es tratar de usted.`;

/** Tono: una sola lectura cada 15 conversaciones, con el modelo del vendedor (no el barato). */
export async function judgeTone(
  db: Db,
  orgId: string,
  results: { id: string; text: string }[],
) {
  const out = new Map<
    string,
    { score: number; defects: string; not_vos: string }
  >();
  let cost = 0;
  for (let i = 0; i < results.length; i += 15) {
    const part = results.slice(i, i + 15);
    const r = await askJson(
      db,
      orgId,
      modelFor("seller"),
      TONE,
      part.map((x) => `=== ${x.id}\n${x.text}`).join("\n\n"),
      obj({
        cases: {
          type: "array",
          items: obj({
            id: { type: "string" },
            defects: { type: "string" },
            not_vos: { type: "string" },
            score: { type: "integer" },
          }),
        },
      }),
      Tone,
    );
    cost += r.cost;
    for (const c of r.value?.cases ?? []) out.set(c.id, c);
  }
  return { tones: out, cost };
}

export async function runFallas(db: Db, property: Property, all: FallaCase[]) {
  const only = process.env.EVAL_CASES?.split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const cases = only?.length ? all.filter((c) => only.includes(c.id)) : all;
  const run = currentRun();
  const results: FallaResult[] = [];
  const skipped: string[] = [];
  const one = async (c: FallaCase) => {
    if (await overBudget(db, run)) return void skipped.push(c.id);
    const r = await runFalla(db, property, c);
    results.push(r);
    console.log(
      `${r.id} ${r.failures.length ? `FALLA: ${r.failures.join("; ")}` : "ok"}`,
    );
  };
  // El primero solo: deja cargada la memoria de instrucciones y los demás la leen barata.
  const queue = [...cases];
  if (queue.length) await one(queue.shift()!);
  const workers = Number(process.env.EVAL_CONCURRENCY) || 6;
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) await one(c);
    }),
  );
  results.sort((a, b) => a.id.localeCompare(b.id));
  const { tones, cost } = await judgeTone(
    db,
    property.org_id,
    results.map((r) => ({ id: r.id, text: render(r, false) })),
  );
  for (const r of results)
    if ((tones.get(r.id)?.score ?? 5) < 3)
      r.failures.push(
        `tono ${tones.get(r.id)!.score}: ${tones.get(r.id)!.defects}`,
      );
  for (const r of results) {
    const bad = tones.get(r.id)?.not_vos.trim();
    if (bad && !/^(ninguno|ninguna|vac[ií]o|no)\.?$/i.test(bad))
      r.failures.push(`trato: no fue de vos, "${bad}"`);
    // Sin lectura del tono no se da por bueno.
    if (!tones.has(r.id)) r.failures.push("tono: sin lectura");
  }
  const avgTone =
    [...tones.values()].reduce((s, t) => s + t.score, 0) / (tones.size || 1);
  const total = results.reduce((s, r) => s + r.costMicros, cost);
  const passed = results.filter((r) => !r.failures.length).length;
  const handoffs = results.filter((r) => r.turns.some((t) => t.handoff)).length;
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const dir = join(process.cwd(), "tests", "evals", "reports");
  mkdirSync(dir, { recursive: true });
  const reportPath = join(dir, `${stamp}-fallas.md`);
  writeFileSync(
    reportPath,
    [
      "# Fallas del vendedor (V-01 a V-84) y conversaciones modelo",
      "",
      `- Versión de instrucciones: ${SELLER_PROMPT_VERSION}`,
      `- Pasaron ${passed} de ${results.length}. Tono promedio ${avgTone.toFixed(2)}. Costo USD ${(total / 1e6).toFixed(2)} (sin contar los seguimientos).`,
      `- Pasaron a una persona: ${handoffs} de ${results.length} (la suite está cargada de casos que lo piden).`,
      ...(skipped.length
        ? [`- Sin correr por el tope de gasto: ${skipped.join(", ")}`]
        : []),
      "",
      ...results.flatMap((r) => [
        `## ${r.id}: ${r.title} (${r.failures.length ? "NO PASA" : "pasa"}, tono ${tones.get(r.id)?.score ?? "?"})`,
        "",
        ...(r.failures.length
          ? [
              ...r.failures.map((f) => `- ${f}`),
              "",
              `Juez: ${r.judge}`,
              "",
              "```text",
              render(r, true),
              "```",
            ]
          : ["```text", render(r, false), "```"]),
        ...(tones.get(r.id) ? [`Tono: ${tones.get(r.id)!.defects}`] : []),
        "",
      ]),
    ].join("\n"),
  );
  await db.from("eval_runs").insert({
    suite: "fallas",
    prompt_version: SELLER_PROMPT_VERSION,
    cases_total: results.length,
    passed,
    scores: {
      cost_usd: {
        total: total / 1e6,
        seller: total / 1e6,
        judge: 0,
        simulator: 0,
      },
      judge_model: modelFor("fast"),
      tone: avgTone,
      filtered_cases: only ?? null,
      failed: results
        .filter((r) => r.failures.length)
        .map((r) => ({ id: r.id, failures: r.failures })),
    },
    report_path: `tests/evals/reports/${stamp}-fallas.md`,
  });
  console.log(
    `\n${passed} de ${results.length}. Tono ${avgTone.toFixed(2)}. USD ${(total / 1e6).toFixed(2)}. ${reportPath}`,
  );
  return { results, skipped, avgTone };
}
