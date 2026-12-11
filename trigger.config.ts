import { defineConfig } from "@trigger.dev/sdk";

const project = process.env.TRIGGER_PROJECT_REF;
if (!project) throw new Error("Falta TRIGGER_PROJECT_REF en .env.local");

// Tareas en segundo plano de Full House OS (carpeta src/trigger).
export default defineConfig({
  project,
  dirs: ["./src/trigger"],
  maxDuration: 3600,
  retries: {
    enabledInDev: true,
    default: { maxAttempts: 3, minTimeoutInMs: 1000, maxTimeoutInMs: 10000, factor: 2, randomize: true },
  },
});
