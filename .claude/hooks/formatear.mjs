// Hook posterior a cada edición: formatea con Prettier el archivo tocado.
// Nunca bloquea: si Prettier no está instalado todavía, no hace nada.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const extensiones = /\.(ts|tsx|js|jsx|mjs|json|css|md|sql)$/i;

let entrada = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (entrada += c));
process.stdin.on("end", () => {
  try {
    const datos = JSON.parse(entrada || "{}");
    const archivo = datos?.tool_input?.file_path;
    const hayPrettier = existsSync(join(root, "node_modules", "prettier"));
    if (archivo && extensiones.test(archivo) && hayPrettier && !archivo.includes("node_modules")) {
      spawnSync("npx", ["prettier", "--write", archivo], {
        cwd: root,
        shell: true,
        stdio: "ignore",
      });
    }
  } catch {
    // silencio: formatear nunca debe frenar el trabajo
  }
  process.exit(0);
});
