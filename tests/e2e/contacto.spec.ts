// Contacto y viaje: el resumen muestra lo enviado, lo frenado con su motivo y quién recibió más, y las
// reglas se guardan y frenan lo que no tiene sentido. Alojamiento descartable; nada sale de verdad.
import { expect, test, type Page } from "@playwright/test";
import { seedStay } from "../helpers/email";
import { deleteTestUsers, type TestUser } from "../helpers/supabase";
import {
  createWebHotel,
  deleteWebHotel,
  type WebHotel,
} from "../helpers/web-hotel";
import {
  adminClient,
  createAgencyAdmin,
  loginAs,
  pickProperty,
} from "./helpers";

const admin = adminClient();
let h: WebHotel;
let user: TestUser;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  const guest = await seedStay(admin, h, { n: 1 });
  const at = new Date(Date.now() - 3_600_000).toISOString();
  const row = (k: string, decision: string, reason: string | null) => ({
    org_id: h.orgId,
    property_id: h.propertyId,
    guest_id: guest,
    purpose: "marketing" as const,
    source: "campaign",
    priority: 50,
    requested_channels: ["email" as const],
    decision,
    reason,
    channel: decision === "sent" ? ("email" as const) : null,
    send_at: decision === "sent" ? at : null,
    cost_micros: decision === "sent" ? 0 : null,
    dedup_key: `e2e-${k}-${h.run}`,
  });
  await admin
    .from("contact_log")
    .insert([
      row("1", "sent", null),
      row("2", "rejected", "weekly_cap"),
      row("3", "rejected", "weekly_cap"),
    ])
    .throwOnError();
  user = await createAgencyAdmin(admin);
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [user]);
  await deleteWebHotel(admin, h);
});

async function menu(page: Page, name: string) {
  const open = page.getByRole("button", { name: "Abrir menú" });
  if (await open.isVisible()) await open.click();
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}
const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);

test("resumen y reglas del motor de contacto", async ({ page }, info) => {
  test.setTimeout(120_000);
  await loginAs(page, user);
  await pickProperty(page, h.name);
  await menu(page, "Contacto y viaje");

  await expect(page.getByTestId("enviados")).toContainText("1");
  await expect(page.getByTestId("frenados")).toContainText("2");
  await expect(page.getByTestId("motivos")).toContainText(
    "Ya recibió un mensaje de marketing esta semana",
  );
  await expect(page.getByTestId("por-origen")).toContainText(
    "Campañas de email",
  );
  await expect(page.getByTestId("presion")).toContainText("Pareja1 Prueba");
  await expect(page.getByTestId("demo-note")).toBeVisible();
  await fits(page);
  await page.screenshot({
    path: info.outputPath("resumen.png"),
    fullPage: true,
  });

  await page.getByRole("link", { name: "Reglas", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Reglas de contacto" }),
  ).toBeVisible();
  // Un horario al revés se explica y no se guarda.
  await page.getByLabel("Hasta").fill("09:00");
  await page.getByRole("button", { name: "Guardar reglas" }).click();
  await expect(page.getByTestId("guardar-reglas")).toContainText(
    "El horario tiene que terminar después de empezar.",
  );
  await page.getByLabel("Hasta").fill("20:30");
  await page.getByLabel("Mensajes de venta por semana").fill("2");
  await page.getByLabel("Ocupación objetivo (%)").fill("75");
  await page.getByRole("button", { name: "Guardar reglas" }).click();
  await expect(page.getByTestId("guardar-reglas")).toContainText("Guardado.");
  await page.reload();
  await expect(page.getByLabel("Mensajes de venta por semana")).toHaveValue(
    "2",
  );
  await expect(page.getByLabel("Ocupación objetivo (%)")).toHaveValue("75");
  await fits(page);
  await page.screenshot({
    path: info.outputPath("reglas.png"),
    fullPage: true,
  });
});
