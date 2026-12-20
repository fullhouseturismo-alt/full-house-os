// Conserje del huésped, en celular y en escritorio: QR con apellido, pedido que ve limpieza, chat que
// llega a la bandeja y pulso. Usa un hotel descartable.
import { expect, test, type Page } from "@playwright/test";
import { seedInHouse, type TestStay } from "../helpers/stay";
import {
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from "../helpers/supabase";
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

test.use({ actionTimeout: 15_000 });
const admin = adminClient();
let h: WebHotel;
let s: TestStay;
let boss: TestUser;
let cleaner: TestUser;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  s = await seedInHouse(admin, h, { children: 1 });
  boss = await createAgencyAdmin(admin);
  cleaner = await createTestUser(admin, "limpieza");
  await admin
    .from("memberships")
    .insert({
      user_id: cleaner.id,
      org_id: h.orgId,
      property_id: h.propertyId,
      role: "housekeeping",
    })
    .throwOnError();
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [boss, cleaner]);
  await deleteWebHotel(admin, h);
});
const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);

test("del QR al pedido, y limpieza lo cierra", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(240_000);
  // 1. El hotel carga la información.
  await loginAs(page, boss);
  await pickProperty(page, h.name);
  await page.goto("/conserje");
  await page.getByLabel("Nombre del wifi").fill("Arroyo-Huespedes");
  await page.getByLabel("Clave del wifi").fill("sierras2026");
  await page.getByLabel("Recomendado 1").fill("Granja de los chicos");
  await page.getByLabel("Ideal para chicos").first().check();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(
    page.getByText("Guardado. Tus huéspedes ya lo ven"),
  ).toBeVisible();
  await fits(page);
  await page.screenshot({
    path: info.outputPath("panel-conserje.png"),
    fullPage: true,
  });
  await page.getByRole("link", { name: "Códigos QR", exact: true }).click();
  const card = page.getByTestId("qr-card");
  await expect(card).toHaveCount(1);
  const link = (await card
    .getByRole("link", { name: "Abrir como huésped" })
    .getAttribute("href"))!;
  expect(link).toContain(`/u/${s.code}`);
  const pdf = await page.request.get(
    `/api/conserje/qr?alojamiento=${h.propertyId}`,
  );
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
  await page.screenshot({
    path: info.outputPath("panel-qr.png"),
    fullPage: true,
  });

  // 2. El huésped escanea en su celular: sin apellido no ve wifi ni nombres.
  const phone = await (await browser.newContext(info.project.use)).newPage();
  await phone.goto(`/u/${s.code}`);
  await expect(phone.getByRole("heading", { name: "Arroyo 1" })).toBeVisible();
  await expect(phone.getByText("sierras2026")).toHaveCount(0);
  await expect(phone.getByText("Paula")).toHaveCount(0);
  await phone.getByLabel("Apellido de la reserva").fill("Pérez");
  await phone.getByRole("button", { name: "Entrar a mi estadía" }).click();
  await expect(phone.getByTestId("qr-error")).toContainText("no coincide");
  await phone.screenshot({
    path: info.outputPath("qr-apellido.png"),
    fullPage: true,
  });
  await phone.getByLabel("Apellido de la reserva").fill("gimenez");
  await phone.getByRole("button", { name: "Entrar a mi estadía" }).click();
  await phone.waitForURL(`**/g/${s.token}`);
  await expect(
    phone.getByRole("heading", {
      name: "Hola, Paula. Te damos la bienvenida.",
    }),
  ).toBeVisible();
  await expect(phone.getByTestId("info-wifi")).toContainText("sierras2026");
  await expect(phone.getByTestId("info-kids")).toContainText(
    "Granja de los chicos",
  );
  await fits(phone);
  await phone.screenshot({
    path: info.outputPath("conserje.png"),
    fullPage: true,
  });
  // Vuelve a escanear: entra directo.
  await phone.goto(`/u/${s.code}`);
  await phone.waitForURL(`**/g/${s.token}`);

  // 3. Pide toallas.
  await phone.getByText("Toallas limpias", { exact: true }).click();
  await phone.getByLabel("Alguna aclaración (opcional)").fill("Dos grandes");
  await phone.getByRole("button", { name: "Pedir", exact: true }).click();
  await expect(
    phone.getByText("Listo, ya le avisamos al equipo."),
  ).toBeVisible();
  await expect(phone.getByTestId("guest-tasks")).toContainText("Recibido");

  // 4. Escribe a recepción y contesta cómo va todo.
  await phone
    .getByLabel("Mensaje para recepción")
    .fill("Hola, ¿la pileta abre hoy?");
  await phone.getByRole("button", { name: "Enviar" }).last().click();
  await expect(
    phone.getByTestId("guest-chat").getByRole("listitem"),
  ).toHaveText(["Hola, ¿la pileta abre hoy?"]);
  await phone
    .getByTestId("guest-pulse")
    .getByText("2", { exact: true })
    .click();
  await phone.getByLabel("¿Qué podemos resolver ahora?").fill("Hay ruido");
  await phone
    .getByTestId("guest-pulse")
    .getByRole("button", { name: "Enviar" })
    .click();
  await expect(phone.getByTestId("pulse-done")).toBeVisible();

  // 5. Limpieza ve las toallas y no ve lo de recepción.
  const staff = await (await browser.newContext(info.project.use)).newPage();
  await loginAs(staff, cleaner);
  await staff.goto("/operaciones");
  const rows = staff.getByTestId("request-row");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Toallas limpias");
  await expect(rows).toContainText("Arroyo 1");
  await expect(rows).toContainText("Dos grandes");
  await fits(staff);
  await staff.screenshot({
    path: info.outputPath("limpieza.png"),
    fullPage: true,
  });
  await rows.getByRole("button", { name: "Hecho" }).click();
  await expect(rows).toHaveCount(0);
  await phone.reload();
  await expect(phone.getByTestId("guest-tasks")).toContainText("Listo");

  // 6. El encargado ve al huésped disconforme y el mensaje en la bandeja.
  await page.goto("/operaciones");
  await expect(
    page
      .getByTestId("request-row")
      .filter({ hasText: "Huésped disconforme: puso 2 de 5" }),
  ).toBeVisible();
  await page.goto("/bandeja");
  await page.getByRole("link", { name: /Paula Giménez/ }).click();
  await expect(page.getByText("¿la pileta abre hoy?").first()).toBeVisible();
});

test("un link inventado, un código inventado y el PDF de otro no abren nada", async ({
  page,
}) => {
  expect((await page.goto("/u/noexiste123"))?.status()).toBe(404);
  expect((await page.goto(`/g/${"a".repeat(48)}`))?.status()).toBe(404);
  const res = await page.request.get(
    `/api/conserje/qr?alojamiento=${h.propertyId}`,
    { maxRedirects: 0 },
  );
  expect(res.status()).toBeGreaterThanOrEqual(300);
  const chat = await page.request.post(`/api/g/${"a".repeat(48)}/chat`, {
    data: { id: crypto.randomUUID(), text: "hola" },
  });
  expect(chat.status()).toBe(404);
});
