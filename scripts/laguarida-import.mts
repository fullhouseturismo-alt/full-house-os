// Lee la exportación de La Guarida (Imports/exportlaguaridatel.txt, fuera de git), la anonimiza y
// genera: docs/LA-GUARIDA-HISTORIAL.md (solo agregados) y tests/evals/data/private/golden.json
// (40 casos con los mensajes de los huéspedes, fuera de git). No carga nada en la base: eso
// espera la conformidad de la dueña.
// Uso: npx tsx scripts/laguarida-import.mts [ruta del export]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  aggregate,
  buildGolden,
  introducedNames,
  makeAnonymizer,
  nameTokens,
  parseExport,
  staffNames,
  type Lead,
} from "./laguarida/historial";

const input = resolve(process.argv[2] ?? "Imports/exportlaguaridatel.txt");
if (!existsSync(input)) {
  console.error(`No encuentro el archivo ${input}`);
  process.exit(1);
}
const leads = parseExport(readFileSync(input, "utf8"));
const staff = staffNames(leads);
const anonFor = (l: Lead) =>
  makeAnonymizer(
    [...nameTokens(l.name), ...staff, ...l.messages.flatMap((m) => introducedNames(m.text))],
    l.number,
  );
const a = aggregate(leads, anonFor);
const golden = buildGolden(leads, staff);

const n = (x: number) => x.toLocaleString("es-AR", { maximumFractionDigits: 1 });
const pc = (x: number, of: number) => (of ? `${n((x / of) * 100)}%` : "0%");
const mins = (m: number) => (m >= 120 ? `${n(m / 60)} h` : `${n(m)} min`);
const firstDate = leads.flatMap((l) => l.messages.map((m) => m.at)).sort()[0]?.slice(0, 10);
const lastDate = leads.flatMap((l) => l.messages.map((m) => m.at)).sort().at(-1)?.slice(0, 10);
const days = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const bucket = (from: number, to: number) => a.hours.slice(from, to).reduce((s, v) => s + v, 0);
const consultas = a.hours.reduce((s, v) => s + v, 0);

const doc = `# Historial de La Guarida: lo que dicen los números

Análisis de la exportación de GoHighLevel de La Guarida (${a.total} consultas, del ${firstDate} al ${lastDate}). Este documento tiene **solo agregados**: no hay nombres, teléfonos, emails ni frases textuales de huéspedes. Lo genera \`npx tsx scripts/laguarida-import.mts\`; el archivo original no está en git.

Reglas de uso (Matías):

- El historial se usa anonimizado, para analítica y como casos de prueba (los mensajes de los huéspedes).
- No se carga en la cuenta de La Guarida dentro del sistema hasta que la dueña esté de acuerdo.
- **No es un modelo de cómo vender.** Del personal se toma solo el tono (trato, largo, palabras de la casa). Precios y políticas de esos chats no se usan nunca: salen del sistema.

## Volumen y origen

| Dato | Valor |
| --- | --- |
| Consultas | ${a.total} |
${a.byStatus.map(([k, v]) => `| Etiqueta "${k}" | ${v} (${pc(v, a.total)}) |`).join("\n")}
${a.bySource.map(([k, v]) => `| Fuente: ${k} | ${v} (${pc(v, a.total)}) |`).join("\n")}
| Llegaron con el título de un anuncio | ${a.withHeadline} (${pc(a.withHeadline, a.total)}) |

Anuncios que más consultas trajeron (título del anuncio, sin emojis):

| Anuncio | Consultas |
| --- | --- |
${a.byHeadline.map(([k, v]) => `| ${k} | ${v} |`).join("\n")}

## Velocidad de respuesta

| Dato | Valor |
| --- | --- |
| Mediana hasta la primera respuesta (cualquiera) | ${mins(a.firstReplyMedianMin)} |
| Consultas que recibieron una respuesta automática primero | ${a.leadsWithAuto} (${pc(a.leadsWithAuto, a.total)}) |
| Mediana hasta la primera respuesta de una persona | ${mins(a.firstHumanReplyMedianMin)} |
| Respuesta de una persona en 15 minutos o menos | ${n(a.firstHumanUnder15)}% |
| Respuesta de una persona después de 2 horas | ${n(a.firstHumanOver120)}% |
| Consultas que nunca tuvieron respuesta de una persona | ${a.neverAnswered} |

## Cotización, silencio y seguimiento

| Dato | Valor |
| --- | --- |
| Consultas con al menos un precio enviado | ${a.quotedLeads} (${pc(a.quotedLeads, a.total)}) |
| Consultas donde el huésped dejó de contestar (el último mensaje es del hotel) | ${a.silent} (${pc(a.silent, a.total)}) |
| De esas, con seguimiento del hotel (otro mensaje 12 h o más después) | ${a.silentWithFollowUp} (${pc(a.silentWithFollowUp, a.silent)}) |
| De esas, sin ningún seguimiento | ${a.silent - a.silentWithFollowUp} (${pc(a.silent - a.silentWithFollowUp, a.silent)}) |

Lectura: la mayoría de las consultas que se enfriaron no tuvo un segundo contacto. Es la plata en la mesa que ataca el seguimiento a 24 h, 72 h y 7 días del día 6.

## Qué traen en el primer mensaje

| Dato | Consultas |
| --- | --- |
| Con fechas | ${a.firstBlockDates} (${pc(a.firstBlockDates, a.total)}) |
| Con cantidad de personas | ${a.firstBlockPeople} (${pc(a.firstBlockPeople, a.total)}) |
| Con las dos cosas (se puede cotizar de una) | ${a.firstBlockBoth} (${pc(a.firstBlockBoth, a.total)}) |

## De qué preguntan (consultas que tocan cada tema)

| Tema | Consultas |
| --- | --- |
${a.topics.map((t) => `| ${t.label} | ${t.n} (${pc(t.n, a.total)}) |`).join("\n")}

## Objeciones después de recibir precio

Sobre ${a.quotedLeads} consultas cotizadas:

| Objeción | Consultas |
| --- | --- |
${a.objections.map((o) => `| ${o.label} | ${o.n} |`).join("\n")}

## Audios

| Dato | Valor |
| --- | --- |
| Mensajes de huéspedes | ${a.guestMsgs} |
| Audios de huéspedes | ${a.guestAudioMsgs} (en ${a.leadsGuestAudio} consultas) |
| Audios del hotel | ${a.hotelAudioMsgs} |

El personal usaba mucho el audio para explicar la cotización. El vendedor responde por escrito (los audios del huésped llegan transcriptos).

## Cuándo escriben

| Franja (hora de Argentina) | Consultas |
| --- | --- |
| 0 a 8 | ${bucket(0, 8)} (${pc(bucket(0, 8), consultas)}) |
| 8 a 13 | ${bucket(8, 13)} (${pc(bucket(8, 13), consultas)}) |
| 13 a 18 | ${bucket(13, 18)} (${pc(bucket(13, 18), consultas)}) |
| 18 a 21 | ${bucket(18, 21)} (${pc(bucket(18, 21), consultas)}) |
| 21 a 24 | ${bucket(21, 24)} (${pc(bucket(21, 24), consultas)}) |

Por día: ${a.weekdays.map((v, i) => `${days[i]} ${v}`).join(", ")}.

## Tono de la casa (solo tono)

Medido sobre ${a.hotelMsgsTone} mensajes escritos por el personal (sin respuestas automáticas, cotizaciones ni archivos).

| Dato | Valor |
| --- | --- |
| Largo mediano de un mensaje del hotel | ${n(a.hotelLenMedian)} caracteres (promedio ${a.hotelLenAvg}) |
| Largo mediano de un mensaje del huésped | ${n(a.guestLenMedian)} caracteres |
| Formas de vos (tenés, podés, avisame...) | ${a.vos} |
| Formas de usted (tiene, puede, desea...) | ${a.usted} |
| Plural (ustedes, les, tienen...) | ${a.ustedes} |
| Mensajes del hotel con emoji | ${n(a.hotelEmojiPct)}% |
| Mensajes del huésped con emoji | ${n(a.guestEmojiPct)}% |

Arranques más repetidos: ${a.openings.map(([k, v]) => `"${k}" (${v})`).join(", ") || "sin datos"}.

Cierres más repetidos: ${a.closings.map(([k, v]) => `"${k}" (${v})`).join(", ") || "sin datos"}.

Fórmulas de la casa (grupos de tres palabras que más se repiten): ${a.trigrams.map(([k, v]) => `"${k}" (${v})`).join(", ") || "sin datos"}.

Qué tomamos para el vendedor: mensajes cortos, trato cálido y cercano, saludo según la hora, un emoji como mucho cuando la persona también los usa, y hablarle en plural cuando consultan por una pareja o una familia. **Qué no tomamos:** precios, listas de tarifas, edades mínimas ni políticas de esos chats (había versiones distintas para lo mismo) ni la forma de cerrar (casi nunca se pedía la seña ni se hacía seguimiento).

## Suite golden

El mismo script arma \`tests/evals/data/private/golden.json\` (fuera de git) con ${golden.length} consultas variadas: solo los mensajes de los huéspedes, anonimizados, con las fechas llevadas a fechas futuras de la demo. El comportamiento esperado de cada caso sale de las reglas del vendedor, no de lo que respondió el personal.

Etiquetas de los casos: ${Object.entries(
  golden.flatMap((g) => g.tags).reduce<Record<string, number>>((acc, t) => ((acc[t] = (acc[t] ?? 0) + 1), acc), {}),
)
  .sort((x, y) => y[1] - x[1])
  .map(([k, v]) => `${k} ${v}`)
  .join(", ")}.
`;

writeFileSync(resolve("docs/LA-GUARIDA-HISTORIAL.md"), doc);
const goldenPath = resolve("tests/evals/data/private/golden.json");
mkdirSync(dirname(goldenPath), { recursive: true });
writeFileSync(
  goldenPath,
  JSON.stringify(
    { generated_from: "La Guarida (anonimizado)", generated_at: new Date().toISOString(), cases: golden },
    null,
    2,
  ),
);
console.log(`Consultas: ${leads.length}. Personal detectado: ${staff.length} nombres (no se muestran).`);
console.log(`Escribí docs/LA-GUARIDA-HISTORIAL.md y ${golden.length} casos en tests/evals/data/private/golden.json`);
