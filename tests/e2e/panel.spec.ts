import { expect, test } from "@playwright/test";
import { runId, deleteTestUsers, type TestUser } from "../helpers/supabase";
import { adminClient, createAgencyAdmin, loginAs } from "./helpers";

const admin = adminClient();
let user: TestUser;
const id = runId();
const hotelName = `E2E Hotel ${id}`;

test.beforeAll(async () => {
  user = await createAgencyAdmin(admin);
});

test.afterAll(async () => {
  await admin.from("organizations").delete().like("slug", `e2e-hotel-${id}%`);
  await deleteTestUsers(admin, [user]);
});

test("Full House entra, crea un alojamiento y lo ve en la lista", async ({
  page,
  isMobile,
}, info) => {
  await loginAs(page, user);
  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/capturas/${info.project.name}-${name}.png`,
      fullPage: true,
    });

  if (isMobile) {
    await page.getByRole("button", { name: "Abrir menú" }).click();
  }
  const nav = page.getByRole("navigation", { name: "Módulos" }).last();
  await expect(nav.getByRole("link", { name: "Consola" })).toBeVisible();
  await shot("inicio-menu");
  await nav.getByRole("link", { name: "Alojamientos" }).click();

  await expect(
    page.getByRole("heading", { name: "Alojamientos" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Nuevo alojamiento" }).first().click();

  await page.getByLabel("Nombre del alojamiento").fill(hotelName);
  await page.getByLabel("Ciudad").fill("Villa Gesell");
  await page.getByLabel("Provincia").fill("Buenos Aires");
  await page.getByLabel("Tipo").selectOption("cabins");
  await shot("nuevo-alojamiento");
  await page.getByRole("button", { name: "Crear alojamiento" }).click();

  await expect(page).toHaveURL(/\/alojamientos\/puesta-en-marcha\?creado=1/);
  if (isMobile) await page.getByRole("button", { name: "Abrir menú" }).click();
  await page.getByRole("link", { name: "Alojamientos", exact: true }).click();
  await expect(
    page.getByTestId("property-list").getByText(hotelName).first(),
  ).toBeVisible();
  await expect(page.getByLabel("Alojamiento")).toHaveValue(/.+/);
  await shot("alojamientos");

  await page.goto("/consola");
  await expect(
    page.getByRole("heading", { name: "Cartera de clientes" }),
  ).toBeVisible();
  // Está en la comparación y en la lista de clientes.
  await expect(
    page.getByTestId("fila").filter({ hasText: hotelName }),
  ).toBeVisible();
  await shot("consola");
});

test("el modo oscuro se activa y se mantiene", async ({
  page,
  isMobile,
}, info) => {
  await loginAs(page, user);
  if (isMobile) await page.getByRole("button", { name: "Abrir menú" }).click();
  await page
    .getByRole("button", { name: "Pasar a modo oscuro" })
    .last()
    .click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  if (isMobile) await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-oscuro.png`,
    fullPage: true,
  });
});
