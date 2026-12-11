// Dispara la tarea de prueba "hello" y espera el resultado. Uso: npx tsx --env-file=.env.local scripts/trigger-hello.mts
import { runs, tasks } from "@trigger.dev/sdk";
import type { hello } from "../src/trigger/hello";

const handle = await tasks.trigger<typeof hello>("hello", { from: "script de prueba" });
console.log("Run:", handle.id);
for (let i = 0; i < 30; i++) {
  const run = await runs.retrieve(handle.id);
  if (run.isCompleted) {
    console.log("Estado:", run.status, "Salida:", JSON.stringify(run.output));
    process.exit(run.isSuccess ? 0 : 1);
  }
  await new Promise((r) => setTimeout(r, 2000));
}
console.log("No terminó en 60 segundos");
process.exit(1);
