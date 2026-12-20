// Revisión de una plantilla de WhatsApp antes de mandarla a Meta, con las reglas que hacen que Meta la
// rechace: nombre en minúsculas con guiones bajos, cuerpo de hasta 1.024 caracteres, variables
// {{1}}, {{2}}... seguidas, ninguna al principio ni al final del texto, y un ejemplo por variable.
// La categoría la decide el contenido: si hay venta o invitación a volver, es marketing aunque se
// mande como utility (Meta la reclasifica y la cobra como marketing).

export type TemplateDraft = {
  name: string;
  category: string;
  body: string;
  examples: string[];
};

const SALE_WORDS =
  /\b(oferta|promo|promoci[oó]n|descuento|volv[eé]|reserv[aá] ya|aprovech[aá]|últimos lugares|beneficio)\b/i;

export function templateProblems(t: TemplateDraft): string[] {
  const out: string[] = [];
  if (!/^[a-z0-9_]{1,512}$/.test(t.name))
    out.push(
      "El nombre va en minúsculas, sin espacios ni acentos (usá guiones bajos).",
    );
  const body = t.body.trim();
  if (!body) out.push("Falta el texto.");
  if (body.length > 1024) out.push("El texto pasa los 1.024 caracteres.");
  const vars = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  const distinct = [...new Set(vars)].sort((a, b) => a - b);
  if (distinct.some((v, i) => v !== i + 1))
    out.push("Las variables tienen que ir en orden: {{1}}, {{2}}, {{3}}...");
  if (/^\{\{\d+\}\}/.test(body) || /\{\{\d+\}\}[.!?]?$/.test(body))
    out.push(
      "Meta rechaza las plantillas que empiezan o terminan con una variable.",
    );
  if (
    t.examples.length !== distinct.length ||
    t.examples.some((e) => !e.trim())
  )
    out.push("Falta un ejemplo para cada variable.");
  if (t.category === "utility" && SALE_WORDS.test(body))
    out.push(
      "Tiene palabras de venta: Meta la va a cobrar como marketing. Cambiá la categoría o el texto.",
    );
  return out;
}

/** El texto con los ejemplos en lugar de las variables, como lo va a ver Meta. */
export function withExamples(
  body: string,
  examples: readonly string[],
): string {
  return body.replace(
    /\{\{(\d+)\}\}/g,
    (m, n: string) => examples[Number(n) - 1] ?? m,
  );
}
