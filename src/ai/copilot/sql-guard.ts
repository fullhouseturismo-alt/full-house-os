// Revisa la consulta que escribió la IA antes de mandarla a la base: una sola, de lectura, sobre las
// vistas ask_* y con funciones de una lista corta. La base vuelve a cortar por su lado
// (public.copilot_query): este filtro no es la única puerta.
import { VIEW_NAMES } from "./views";

const FUNCTIONS = new Set(
  (
    "sum count avg min max round abs ceil floor coalesce nullif greatest least date_trunc extract to_char " +
    "make_date date_part cast mode percentile_cont percentile_disc stddev variance corr bool_and bool_or " +
    "string_agg array_agg row_number rank dense_rank ntile lag lead first_value last_value lower upper initcap " +
    "trim length concat concat_ws left right replace split_part position substring generate_series numeric decimal"
  ).split(" "),
);
/** Palabras que pueden ir pegadas a un paréntesis sin ser una función. */
const WORDS = new Set(
  (
    "select from where and or not in exists any all some as on using join left right inner outer cross full lateral " +
    "over filter within group by order having union intersect except with recursive materialized case when then " +
    "else end between like ilike is distinct values interval limit offset partition rows range preceding"
  ).split(" "),
);
const FORBIDDEN =
  /\b(insert|update|delete|merge|into|copy|create|alter|drop|grant|revoke|set|reset|call|do|execute|prepare|listen|notify|lock|vacuum|analyze|truncate|table|show|explain|begin|commit|rollback|declare|fetch)\b/;

export type GuardResult =
  { ok: true; sql: string } | { ok: false; reason: string };

export function guardSql(raw: string): GuardResult {
  const sql = raw.trim().replace(/;\s*$/, "").trim();
  const no = (reason: string): GuardResult => ({ ok: false, reason });
  if (!sql) return no("La consulta está vacía.");
  if (sql.length > 5000) return no("La consulta es demasiado larga.");
  if (/[$\\]|\bu&|\be'/i.test(sql))
    return no("No uses $, barras invertidas ni textos con escape.");
  // Los textos entre comillas simples no se analizan: se reemplazan enteros.
  let code = sql.replace(/'(?:[^']|'')*'/g, "''");
  if ((code.match(/'/g) ?? []).length % 2)
    return no("Falta cerrar una comilla.");
  if (/;|--|\/\*/.test(sql))
    return no("Una sola consulta, sin punto y coma ni comentarios.");
  // Un nombre entre comillas dobles solo puede ser un alias: nada de "tabla". ni "funcion"(.
  if (/"[^"]*"\s*[.(]|\.\s*"/.test(code))
    return no("Las comillas dobles van solo en los alias.");
  code = code.replace(/"[\p{L}\p{N}_ %.]*"/gu, " alias ").toLowerCase();
  if (code.includes('"'))
    return no("Hay un alias con caracteres no permitidos.");
  if (!/^(select|with)\b/.test(code)) return no("Solo select o with.");
  const bad = FORBIDDEN.exec(code);
  if (bad) return no(`"${bad[1]}" no está permitido.`);
  if (/\b(pg_|lo_|information_schema|set_config|current_)\w*/.test(code))
    return no("No se puede leer la configuración ni el sistema.");
  let views = 0;
  for (const m of code.matchAll(
    /\b([\p{L}_][\p{L}\p{N}_]*)\s*\.\s*([\p{L}_][\p{L}\p{N}_]*)/gu,
  )) {
    if (m[1] !== "analytics") continue;
    if (!VIEW_NAMES.has(m[2]!))
      return no(`No existe la vista analytics.${m[2]}.`);
    views++;
  }
  if (!views) return no("Falta leer alguna vista de analytics.");
  // Después de from o join solo puede venir una vista de analytics, un with o una subconsulta.
  const own = new Set(
    [
      ...code.matchAll(
        /(?:\bwith|\brecursive|,)\s*([\p{L}_][\p{L}\p{N}_]*)\s+as\s*(?:not\s+|materialized\s*)*\(/gu,
      ),
    ].map((m) => m[1]),
  );
  for (const m of code.matchAll(
    /\b(from|join)\s+(?:lateral\s+)?([\p{L}_][\p{L}\p{N}_]*)\s*(\.)?/gu,
  )) {
    const inside = /\b(extract|trim|substring)\s*\([^()]*$/.test(
      code.slice(0, m.index),
    );
    if (
      inside ||
      m[2] === "analytics" ||
      (!m[3] && own.has(m[2]!)) ||
      m[2] === "generate_series"
    )
      continue;
    return no(`No se puede leer de "${m[2]}". Usá las vistas analytics.ask_*.`);
  }
  for (const m of code.matchAll(/([\p{L}_][\p{L}\p{N}_]*)\s*\(/gu)) {
    const name = m[1]!;
    if (FUNCTIONS.has(name) || WORDS.has(name)) continue;
    return no(`La función "${name}" no está permitida.`);
  }
  return { ok: true, sql };
}
