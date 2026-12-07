// Hook de inicio de sesión: le muestra a Claude Code el estado de la bitácora
// para que retome donde quedó sin que Matías tenga que explicarlo.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const ruta = join(root, "PROGRESS.md");

if (existsSync(ruta)) {
  const lineas = readFileSync(ruta, "utf8").split("\n").slice(0, 90).join("\n");
  console.log(
    "Contexto del proyecto (primeras líneas de PROGRESS.md). Retomá desde acá y respetá CLAUDE.md:\n\n" +
      lineas
  );
}
process.exit(0);
