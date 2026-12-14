// Día 8, pantallas de Canales: estado y fuente de verdad, mapeo y salud sin scroll horizontal,
// agregar y borrar un calendario iCal de una unidad, y el asistente de migración.
// Necesita la demo cargada ("Complejo Sierras Demo"). Borra lo que crea.
import { expect, test, type Page } from "@playwright/test";
import { deleteTestUsers, runId, type TestUser } from "../helpers/supabase";
import { adminClient, createAgencyAdmin, loginAs } from "./helpers";

test.describe.configure({ mode: "serial" });

const admin = adminClient();
const run = runId();
let user: TestUser;
let propertyId: string;
let unitId: string;

async function selectDemo(page: Page) {
  const switcher = page.getByLabel("Alojamiento");
  const value = await switcher
    .locator("option", { hasText: "Complejo Sierras Demo" })
    .getAttribute("value");
  await switcher.selectOption(value!);
}

async function noHorizontalScroll(page: Page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1);
}

async function shot(page: Page, project: string, name: string) {
  await page.screenshot({
    path: `test-results/capturas/${project}-${name}.png`,
    fullPage: true,
  });
}

const feedUrl = (project: string) =>
  `https://calendarios.example.test/qa-${run}-${project}.ics`;

test.beforeAll(async () => {
  user = await createAgencyAdmin(admin);
  const { data: prop } = await admin
    .from("properties")
    .select("id")
    .eq("name", "Complejo Sierras Demo")
    .single();
  propertyId = prop!.id;
  const { data: units } = await admin
    .from("units")
    .select("id, name")
    .eq("property_id", propertyId)
    .eq("active", true)
    .order("name", { ascending: false })
    .limit(1);
  unitId = units![0]!.id;
});

test.afterAll(async () => {
  // Por si un test falló antes de borrar el calendario (los bloqueos se van en cascada).
  await admin
    .from("ical_feeds")
    .delete()
    .eq("property_id", propertyId)
    .like("url", `%qa-${run}-%`);
  await deleteTestUsers(admin, [user]);
});

test("Canales: estado, salud y mapeo", async ({ page }, info) => {
  await loginAs(page, user);
  await selectDemo(page);

  await page.goto("/canales");
  await expect(
    page.getByRole("heading", { name: "Canales", level: 1 }),
  ).toBeVisible();
  await expect(page.getByTestId("channel-status")).toBeVisible();
  await expect(page.getByTestId("channel-status")).toContainText(
    "La disponibilidad sale de",
  );

  // Salud (pestaña por defecto)
  await expect(page.getByTestId("health-last-push")).toBeVisible();
  await expect(page.getByTestId("overbooking-list")).toBeVisible();
  await expect(page.getByTestId("health-availability")).toBeVisible();
  await expect(page.getByTestId("sync-now")).toBeVisible();
  await expect(page.locator("[data-confidence]").first()).toBeVisible();
  await noHorizontalScroll(page);
  await shot(page, info.project.name, "canales-salud");

  // Mapeo
  await page.getByTestId("tab-mapeo").click();
  await expect(page).toHaveURL(/seccion=mapeo/);
  const rows = page.locator('[data-testid^="mapping-row-"]');
  const empty = page.getByText("No hay nada para mapear");
  await expect(rows.first().or(empty)).toBeVisible();
  if ((await rows.count()) > 0) {
    await expect(page.getByTestId("mapping-summary")).toContainText("mapeados");
    await expect(rows.first()).toContainText(/Mapeado|Falta/);
  }
  await noHorizontalScroll(page);
  await shot(page, info.project.name, "canales-mapeo");
});

test("Canales: agregar y borrar un calendario iCal", async ({ page }, info) => {
  await loginAs(page, user);
  await selectDemo(page);
  await page.goto("/canales?seccion=ical");

  const card = page.getByTestId(`ical-unit-${unitId}`);
  await expect(card).toBeVisible();
  await expect(card.getByText("Link para exportar esta unidad")).toBeVisible();

  const url = feedUrl(info.project.name);
  await page.getByTestId(`ical-add-url-${unitId}`).fill(url);
  await page.getByTestId(`ical-add-${unitId}`).click();
  const feed = card.locator('[data-testid^="ical-feed-"]', { hasText: url });
  await expect(feed).toBeVisible({ timeout: 20_000 });
  await noHorizontalScroll(page);
  await shot(page, info.project.name, "canales-ical");

  // Link de exportación: si no existe, se crea.
  const exportInput = card.getByTestId("ical-export-url");
  if ((await exportInput.count()) === 0) {
    await page.getByTestId(`ical-rotate-${unitId}`).click();
  }
  await expect(card.getByTestId("ical-export-url")).toHaveValue(
    /\/api\/ical\/[a-f0-9]+\.ics$/,
  );

  // Borrar (pide confirmación)
  page.once("dialog", (d) => d.accept());
  const feedId = (await feed.getAttribute("data-testid"))!.replace(
    "ical-feed-",
    "",
  );
  await page.getByTestId(`ical-delete-${feedId}`).click();
  await expect(card.locator(`[data-testid="ical-feed-${feedId}"]`)).toHaveCount(
    0,
    { timeout: 15_000 },
  );
});

test("Asistente de migración", async ({ page }, info) => {
  await loginAs(page, user);
  await selectDemo(page);
  await page.goto("/canales");
  await page.getByTestId("open-migration").click();
  await expect(page).toHaveURL(/\/canales\/migracion/);
  await expect(page.getByTestId("migration-progress")).toContainText(
    "pasos listos",
  );
  for (let n = 1; n <= 7; n++)
    await expect(page.getByTestId(`migration-step-${n}`)).toBeVisible();
  const step3 = page.getByTestId("migration-step-3");
  if ((await step3.getAttribute("data-status")) !== "done")
    await expect(
      step3.getByRole("link", { name: "Importar reservas" }),
    ).toHaveAttribute("href", "/reservas/importar");
  // El paso 7 no se puede activar si falta algo antes.
  const step7 = page.getByTestId("migration-step-7");
  if ((await step7.getAttribute("data-status")) === "blocked") {
    await expect(page.getByTestId("migration-activate")).toBeDisabled();
  }
  await noHorizontalScroll(page);
  await shot(page, info.project.name, "canales-migracion");
});
