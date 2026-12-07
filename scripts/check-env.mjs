// Revisa qué claves de .env.local están completas o vacías.
// Imprime SOLO el nombre de cada variable y su estado. Nunca muestra valores.
// Uso: node scripts/check-env.mjs
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const examplePath = resolve(root, ".env.example");
const localPath = resolve(root, ".env.local");

function parseEnv(text) {
  const values = new Map();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const name = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    values.set(name, value);
  }
  return values;
}

// Agrupa las variables según los títulos "# --- Servicio ---" de .env.example
function parseGroups(text) {
  const groups = [];
  let current = { title: "General", names: [] };
  groups.push(current);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const title = line.match(/^#\s*---\s*(.+?)\s*---\s*$/);
    if (title) {
      current = { title: title[1], names: [] };
      groups.push(current);
      continue;
    }
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq > 0) current.names.push(line.slice(0, eq).trim());
  }
  return groups.filter((g) => g.names.length > 0);
}

if (!existsSync(localPath)) {
  console.log("No existe .env.local. Copiá .env.example como .env.local y completalo.");
  process.exit(1);
}

const exampleText = readFileSync(examplePath, "utf8");
const groups = parseGroups(exampleText);
const local = parseEnv(readFileSync(localPath, "utf8"));
const known = new Set(groups.flatMap((g) => g.names));

let filled = 0;
let empty = 0;
let missing = 0;

for (const group of groups) {
  console.log(`\n## ${group.title}`);
  for (const name of group.names) {
    if (!local.has(name)) {
      console.log(`  [FALTA ] ${name} (no está en .env.local)`);
      missing++;
    } else if (local.get(name) === "") {
      console.log(`  [vacía ] ${name}`);
      empty++;
    } else {
      console.log(`  [  ok  ] ${name}`);
      filled++;
    }
  }
}

const extra = [...local.keys()].filter((n) => !known.has(n));
if (extra.length > 0) {
  console.log("\n## Variables que no están en .env.example");
  for (const name of extra) console.log(`  [extra ] ${name}`);
}

console.log(`\nResumen: ${filled} completas, ${empty} vacías, ${missing} que faltan en el archivo.`);
