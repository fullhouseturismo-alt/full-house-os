// Atajos de la CLI de Supabase contra fhos-dev, sin preguntas interactivas.
// Usa SUPABASE_ACCESS_TOKEN y SUPABASE_DEV_PROJECT_REF de .env.local (los carga dotenv-cli
// desde package.json). La CLI entra por la API de Supabase con el token, sin la contraseña
// de la base. Nunca imprime los valores.
// Uso: node scripts/supabase.mjs link | push [--dry-run] | types
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const ref = process.env.SUPABASE_DEV_PROJECT_REF;
const comando = process.argv[2];

for (const nombre of ["SUPABASE_ACCESS_TOKEN", "SUPABASE_DEV_PROJECT_REF"]) {
  if (!process.env[nombre]) {
    console.error(`Falta ${nombre} en .env.local`);
    process.exit(1);
  }
}

function correr(args, opciones = {}) {
  const cli = resolve(root, "node_modules/supabase/dist/supabase.js");
  const env = { ...process.env };
  delete env.SUPABASE_DB_PASSWORD;
  // Sin shell: así ningún valor pasa por la consola.
  const r = spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: opciones.capturar ? ["ignore", "pipe", "inherit"] : "inherit",
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
  return r.stdout;
}

switch (comando) {
  case "link":
    correr(["link", "--project-ref", ref]);
    break;
  case "push":
    correr(["link", "--project-ref", ref]);
    correr(["db", "push", "--remote", ...process.argv.slice(3)]);
    break;
  case "types": {
    const tipos = correr(
      ["gen", "types", "typescript", `--remote=${ref}`, "--schema", "public"],
      { capturar: true },
    );
    const destino = resolve(root, "src/lib/supabase/database.types.ts");
    writeFileSync(destino, tipos);
    console.log(`Tipos escritos en ${destino}`);
    break;
  }
  default:
    console.error("Uso: node scripts/supabase.mjs link | push | types");
    process.exit(1);
}
