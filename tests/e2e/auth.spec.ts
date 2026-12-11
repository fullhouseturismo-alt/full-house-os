import { expect, test } from "@playwright/test";

test("la pantalla de login se ve con la marca", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Entrá con tu email" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByRole("button", { name: "Mandame el link" })).toBeVisible();
});

test("un email inválido muestra un error claro", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("esto-no-es-un-email");
  await page.getByRole("button", { name: "Mandame el link" }).click();
  await expect(page.getByText("Ese email no parece válido.")).toBeVisible();
});

for (const path of ["/", "/alojamientos", "/alojamientos/nuevo", "/consola"]) {
  test(`sin sesión, ${path} redirige al login`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  });
}

test("un link vencido explica qué hacer", async ({ page }) => {
  await page.goto("/auth/callback#error=access_denied&error_description=expired");
  await expect(page.getByText("El link venció o ya se usó. Pedí uno nuevo.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Volver a entrar" })).toBeVisible();
});
