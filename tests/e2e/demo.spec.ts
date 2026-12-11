// Recorrido de la demo "Complejo Sierras Demo": huéspedes, reservas y bandeja, con el aviso
// de datos de demostración. Necesita la demo cargada (npm run db:seed).
import { expect, test } from "@playwright/test";
import { deleteTestUsers, type TestUser } from "../helpers/supabase";
import { adminClient, createAgencyAdmin, loginAs } from "./helpers";

const admin = adminClient();
let user: TestUser;

test.beforeAll(async () => {
  user = await createAgencyAdmin(admin);
});

test.afterAll(async () => {
  await deleteTestUsers(admin, [user]);
});

test("Full House recorre la demo: huéspedes, reservas y conversaciones", async ({
  page,
  isMobile,
}, info) => {
  await loginAs(page, user);
  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/capturas/${info.project.name}-${name}.png`,
      fullPage: true,
    });

  const switcher = page.getByLabel("Alojamiento");
  const demoValue = await switcher
    .locator("option", { hasText: "Complejo Sierras Demo" })
    .getAttribute("value");
  await switcher.selectOption(demoValue!);
  await expect(page.getByRole("note")).toContainText("datos de demostración");

  await page.goto("/huespedes");
  await expect(page.getByRole("heading", { name: "Huéspedes" })).toBeVisible();
  await expect(page.getByRole("note")).toContainText("datos de demostración");
  await expect(page.getByTestId("guest-list").locator("tbody tr")).toHaveCount(
    25,
  );
  await shot("demo-huespedes");
  await page.getByLabel("Buscar huésped").fill("González");
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page).toHaveURL(/q=Gonz/);
  await expect(
    page.getByTestId("guest-list").getByText("González").first(),
  ).toBeVisible();

  await page.goto("/reservas");
  await expect(page.getByRole("heading", { name: "Reservas" })).toBeVisible();
  await expect(
    page.getByTestId("reservation-list").locator("tbody tr").first(),
  ).toBeVisible();
  await shot("demo-reservas");
  await page.getByRole("link", { name: /Pasadas/ }).click();
  await expect(page).toHaveURL(/ver=pasadas/);
  await expect(
    page.getByTestId("reservation-list").getByText("Se fue").first(),
  ).toBeVisible();

  await page.goto("/bandeja");
  await expect(page.getByRole("heading", { name: "Bandeja" })).toBeVisible();
  await page.getByTestId("conversation-list").getByRole("link").first().click();
  await expect(page).toHaveURL(/c=/);
  await expect(
    page.getByTestId("message-list").locator("li").first(),
  ).toBeVisible();
  if (isMobile)
    await expect(page.getByTestId("conversation-list")).toBeHidden();
  await shot("demo-bandeja");
});
