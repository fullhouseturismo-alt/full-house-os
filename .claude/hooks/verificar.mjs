// Hook de cierre (Stop): antes de que Claude Code dé por terminada una respuesta,
// corre `npm run check` (tipos + lint + tests) si hubo cambios en el código.
// Si falla, devuelve código 2: Claude Code recibe el error y tiene que arreglarlo.
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();

function leerEntrada() {
  return new Promise((resolve) => {
    let datos = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => (datos += c));
    process.stdin.on("end", () => resolve(datos));
    setTimeout(() => resolve(datos), 2000);
  });
}

function tieneScriptCheck() {
  const pkg = join(root, "package.json");
  if (!existsSync(pkg)) return false;
  try {
    const json = JSON.parse(readFileSync(pkg, "utf8"));
    return Boolean(json.scripts && json.scripts.check);
  } catch {
    return false;
  }
}

function huboCambiosDeCodigo() {
  try {
    const salida = execSync("git status --porcelain", { cwd: root, encoding: "utf8" });
    return salida
      .split("\n")
      .some((linea) => /(src\/|supabase\/|tests\/|package\.json)/.test(linea));
  } catch {
    // Sin git todavía: verificamos igual
    return true;
  }
}

const entrada = await leerEntrada();
let datos = {};
try {
  datos = JSON.parse(entrada || "{}");
} catch {
  datos = {};
}

// Evita bucles: si ya estamos dentro de una continuación forzada por este hook, no insistimos.
if (datos.stop_hook_active) process.exit(0);
if (!tieneScriptCheck()) process.exit(0);
if (!huboCambiosDeCodigo()) process.exit(0);

try {
  execSync("npm run -s check", { cwd: root, stdio: "pipe", encoding: "utf8" });
  process.exit(0);
} catch (error) {
  const salida = `${error.stdout || ""}\n${error.stderr || ""}`.trim();
  console.error(
    "La verificación automática falló (npm run check). Arreglalo antes de terminar y explicale a Matías en una línea qué pasó.\n\n" +
      salida.slice(-6000)
  );
  process.exit(2);
}
