// Tocar en el menú la misma pantalla a la que una acción te acaba de llevar. Con Next 16.5.1, entrar
// al sistema y tocar "Inicio" enseguida dejaba la pantalla en blanco hasta recargar.
import { expect, test, type Page } from "@playwright/test";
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
  user = await createAgencyAdmin(admin);
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [user]);
  await deleteWebHotel(admin, h);
});

async function menuTwice(page: Page, name: string) {
  for (let i = 0; i < 2; i++) {
    const open = page.getByRole("button", { name: "Abrir menú" });
    if (await open.isVisible()) await open.click();
    await page.getByRole("link", { name, exact: true }).click();
    // La falla aparecía un momento después de haberse visto la pantalla.
    await page.waitForTimeout(1_500);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
}

test("entrar y tocar Inicio enseguida no deja la pantalla en blanco", async ({
  page,
}) => {
  await loginAs(page, user);
  await menuTwice(page, "Inicio");
});

test("borrar un borrador y tocar Email no deja la pantalla en blanco", async ({
  page,
}) => {
  await loginAs(page, user);
  await pickProperty(page, h.name);
  await page.goto("/email");
  await page.getByLabel("Nombre", { exact: true }).fill(`Prueba ${h.run}`);
  await page.getByRole("button", { name: "Crear campaña" }).click();
  await page.waitForURL(/\/email\/.+/);
  await page.getByRole("button", { name: "Borrar borrador" }).click();
  const yes = page.getByRole("button", { name: /^Sí/ });
  await expect(yes.or(page.getByTestId("nueva-campana"))).toBeVisible();
  if (await yes.isVisible()) await yes.click();
  await page.waitForURL(/\/email$/);
  await menuTwice(page, "Email");
});
