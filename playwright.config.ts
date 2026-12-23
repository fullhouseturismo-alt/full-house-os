import { defineConfig, devices } from "@playwright/test";

// Punta a punta contra la app local y la base fhos-dev. Escritorio y celular (390 px).
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  // La compu cargada tarda; la velocidad real la mide la prueba de 4G de motor-reservas.
  expect: { timeout: 15_000 },
  fullyParallel: false,
  // De a uno: el servidor de desarrollo compila cada página la primera vez y en paralelo se corta por tiempo.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    locale: "es-AR",
    timezoneId: "America/Argentina/Buenos_Aires",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "escritorio",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1366, height: 860 },
      },
    },
    {
      name: "celular",
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        // E2E_BUILT=1: usa la versión compilada (`npm run build` antes). Gasta mucha menos memoria.
        // lecturas*.spec.ts necesita la de desarrollo: ahí se provocan las fallas.
        command: process.env.E2E_BUILT ? "npm run start" : "npm run dev",
        url: "http://localhost:3000/login",
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
