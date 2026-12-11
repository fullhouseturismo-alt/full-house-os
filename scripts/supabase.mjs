// Atajos de Supabase contra fhos-dev, sin preguntas interactivas y sin la contraseña de la base.
// Usa SUPABASE_ACCESS_TOKEN y SUPABASE_DEV_PROJECT_REF de .env.local (los carga dotenv-cli).
// Nunca imprime los valores.
//
//   push [--dry-run]  aplica las migraciones de supabase/migrations que falten, cada una en una
//                     transacción, y las anota en supabase_migrations.schema_migrations
//   types             regenera src/lib/supabase/database.types.ts
//   sql "<consulta>"  corre una consulta (solo para diagnóstico)
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const ref = process.env.SUPABASE_DEV_PROJECT_REF;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const comando = process.argv[2];

if (!ref || !token) {
  console.error(
    "Faltan SUPABASE_ACCESS_TOKEN o SUPABASE_DEV_PROJECT_REF en .env.local",
  );
  process.exit(1);
}

async function query(sql) {
  const res = await fetch(
    `https://api.supabase.com/v1/projects/${ref}/database/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: sql }),
    },
  );
  const text = await res.text();
  if (!res.ok)
    throw new Error(`Supabase respondió ${res.status}: ${text.slice(0, 2000)}`);
  return text ? JSON.parse(text) : [];
}

const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function push(dryRun) {
  const aplicadas = new Set(
    (
      await query("select version from supabase_migrations.schema_migrations")
    ).map((r) => r.version),
  );
  const dir = resolve(root, "supabase/migrations");
  const archivos = readdirSync(dir)
    .filter((f) => /^\d{14}_.+\.sql$/.test(f))
    .sort();
  const pendientes = archivos.filter((f) => !aplicadas.has(f.slice(0, 14)));
  if (pendientes.length === 0) {
    console.log("La base ya tiene todas las migraciones.");
    return;
  }
  for (const f of pendientes) {
    const version = f.slice(0, 14);
    const name = f.slice(15, -4);
    if (dryRun) {
      console.log(`Pendiente: ${f}`);
      continue;
    }
    const sql = readFileSync(resolve(dir, f), "utf8");
    process.stdout.write(`Aplicando ${f}... `);
    await query(
      `begin;\n${sql}\n;\ninsert into supabase_migrations.schema_migrations (version, name, statements) values (${lit(version)}, ${lit(name)}, array[${lit(sql)}]);\ncommit;`,
    );
    console.log("listo");
  }
}

function types() {
  const cli = resolve(root, "node_modules/supabase/dist/supabase.js");
  const r = spawnSync(
    process.execPath,
    [
      cli,
      "gen",
      "types",
      "typescript",
      `--remote=${ref}`,
      "--schema",
      "public",
    ],
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  if (r.status !== 0) process.exit(r.status ?? 1);
  const destino = resolve(root, "src/lib/supabase/database.types.ts");
  writeFileSync(destino, r.stdout);
  console.log(`Tipos escritos en ${destino}`);
}

try {
  switch (comando) {
    case "push":
      await push(process.argv.includes("--dry-run"));
      break;
    case "types":
      types();
      break;
    case "sql":
      console.log(JSON.stringify(await query(process.argv[3]), null, 2));
      break;
    default:
      console.error(
        "Uso: node scripts/supabase.mjs push [--dry-run] | types | sql <consulta>",
      );
      process.exit(1);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
