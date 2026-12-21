// Los pasos de prueba del día 16, tal como se los pasamos a Matías en PROGRESS.md: solo con el menú y
// los botones por el nombre que se lee en pantalla. Usa un alojamiento descartable y lo borra al final.
// En la app publicada: E2E_BASE_URL=https://full-house-os.vercel.app npm run e2e -- recorrido-dia-16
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

test.use({ actionTimeout: 15_000 });

const admin = adminClient();
let h: WebHotel;
let matias: TestUser;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  matias = await createAgencyAdmin(admin);
  // El mismo WhatsApp simulado que tiene la demo.
  await admin
    .from("integrations")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      provider: "whatsapp",
      status: "active",
      external_ids: { mode: "mock", phone_number_id: `sim-d16-${h.run}` },
    })
    .throwOnError();
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [matias]);
  await deleteWebHotel(admin, h);
});

async function menu(page: Page, name: string) {
  const open = page.getByRole("button", { name: "Abrir menú" });
  if (await open.isVisible()) await open.click();
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}
const tab = async (page: Page, name: string, title = name) => {
  await page.getByRole("link", { name, exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
};
const day = (n: number) =>
  new Date(Date.now() - 3 * 3_600_000 + n * 86_400_000)
    .toISOString()
    .slice(0, 10);
const NAME = "Prueba Pulso";
const PHONE = "351 555 0199";

async function simulate(page: Page, text: string) {
  await menu(page, "Bandeja");
  await page.getByRole("button", { name: "Simular mensaje" }).click();
  const form = page.getByTestId("simulator-form");
  await form.getByLabel("Nombre").fill(NAME);
  await form.getByLabel("Teléfono").fill(PHONE);
  await form.getByLabel("Mensaje").fill(text);
  await form.getByRole("button", { name: "Mandar a la bandeja" }).click();
  await expect(form.getByRole("status")).toContainText("Mensaje simulado.");
  await page.getByRole("button", { name: "Cerrar" }).click();
  await page
    .getByRole("link", { name: new RegExp(NAME) })
    .first()
    .click();
  await expect(page.getByText(text, { exact: true }).last()).toBeVisible();
}

test("los pasos del día 16", async ({ page }, info) => {
  test.setTimeout(600_000);
  const shot = (p: Page, name: string) =>
    p.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  await loginAs(page, matias);
  await pickProperty(page, h.name);

  await test.step("1. prender el modo acelerado", async () => {
    await menu(page, "Contacto y viaje");
    await tab(page, "Viajes", "Viajes del huésped");
    await page.getByRole("button", { name: "Prender modo acelerado" }).click();
    await expect(page.getByTestId("acelerado-prendido")).toBeVisible();
  });

  await test.step("2. una estadía que empieza hoy", async () => {
    await menu(page, "Reservas");
    await page
      .getByRole("link", { name: "Nueva reserva", exact: true })
      .click();
    await page.getByPlaceholder("Nombre, teléfono o email").fill(NAME);
    await page.getByRole("button", { name: "Cargar como nuevo" }).click();
    await page.getByLabel("Teléfono", { exact: true }).fill(PHONE);
    await page.getByLabel("Llegada").fill(day(0));
    await page.getByLabel("Salida").fill(day(3));
    await page.getByLabel("Tipo de unidad").selectOption({ index: 0 });
    await page
      .getByLabel("Unidad", { exact: true })
      .selectOption({ label: "Arroyo 1" });
    await page.getByLabel(/^Total/).fill("150.000");
    await page
      .getByLabel("Estado")
      .selectOption("Confirmada (seña o garantía)");
    await page.getByRole("button", { name: "Crear reserva" }).click();
    await page
      .getByRole("link", { name: "Cuenta y check-in", exact: true })
      .click();
    await page.getByRole("button", { name: "Hacer el check-in" }).click();
    await expect(
      page.getByRole("heading", { name: "Check-out", exact: true }),
    ).toBeVisible({ timeout: 20_000 });
  });

  await test.step("3. el huésped escribe y recibe el pulso", async () => {
    await simulate(page, "Hola, ya llegamos");
    await menu(page, "Contacto y viaje");
    await tab(page, "Viajes", "Viajes del huésped");
    const run = page.getByTestId("corrida").filter({ hasText: NAME });
    await expect(run.getByTestId("paso-pulso")).toContainText("Enviado", {
      timeout: 240_000,
    });
    await shot(page, "viaje");
  });

  await test.step("4. contesta 2 y se le pregunta qué pasó", async () => {
    await simulate(page, "2");
    const chat = page.getByText("¿Qué pasó?").last();
    await expect(chat).toBeVisible({ timeout: 30_000 });
    // Los mensajes automáticos llevan links largos: no se tienen que cortar a los costados.
    const list = page.getByTestId("message-list");
    expect(
      await list.evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(1);
    await shot(page, "bandeja");
  });

  await test.step("5. la tarea de recuperación", async () => {
    await menu(page, "Limpieza y mantenimiento");
    const row = page
      .getByTestId("request-row")
      .filter({ hasText: "Huésped disconforme: puso 2 de 5" });
    await expect(row).toContainText("Arroyo 1");
    await shot(page, "tarea");
    await row.getByRole("button", { name: "Hecho" }).click();
    await expect(row).toHaveCount(0);
  });

  await test.step("6. el link para la reseña", async () => {
    await menu(page, "Satisfacción");
    await tab(page, "Reseñas y comentarios");
    await page
      .getByLabel("Link para dejar la reseña")
      .fill("https://g.page/r/prueba/review");
    await expect(page.getByLabel("Solo a quien puso 9 o 10")).toBeChecked();
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByText("Guardado.")).toBeVisible();
  });

  await test.step("7. cobrar, check-out y encuesta", async () => {
    await menu(page, "Recepción");
    await page
      .getByRole("link", { name: new RegExp(NAME) })
      .first()
      .click();
    const pay = page.getByTestId("payment-form");
    await pay
      .getByLabel("Medio de pago")
      .selectOption({ label: "Transferencia" });
    await pay.getByRole("button", { name: "Registrar cobro" }).click();
    await page
      .getByRole("button", { name: "Hacer el check-out", exact: true })
      .click();
    await page.getByRole("button", { name: "Sí, confirmar" }).click();
    const popup = page.waitForEvent("popup");
    await page.getByRole("link", { name: "Abrir la encuesta" }).click();
    const guest = await popup;
    await guest.getByText("4", { exact: true }).click();
    await guest.getByLabel("¿Qué fue lo mejor?").fill("La vista desde el deck");
    await guest
      .getByLabel("¿Qué mejorarías?")
      .fill("El desayuno, muy pobre y el café frío");
    await shot(guest, "encuesta");
    await guest.getByRole("button", { name: "Enviar" }).click();
    await expect(guest.getByText("Gracias por contarnos.")).toBeVisible();
    // Puso 4: no se le pide la reseña.
    await expect(
      guest.getByRole("link", { name: "Dejar mi reseña" }),
    ).toHaveCount(0);
    await guest.close();
  });

  await test.step("8. la crítica en el mapa", async () => {
    await menu(page, "Satisfacción");
    await expect(async () => {
      await page.reload();
      await expect(page.getByTestId("citas-malas")).toContainText("Desayuno", {
        timeout: 3_000,
      });
    }).toPass({ timeout: 90_000 });
    await expect(page.getByTestId("grid-unidad")).toContainText("Arroyo 1");
    await expect(page.getByTestId("nps-value")).toHaveText("-100");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    await shot(page, "mapa");
  });

  await test.step("9. apagar el modo acelerado", async () => {
    await menu(page, "Contacto y viaje");
    await tab(page, "Viajes", "Viajes del huésped");
    await page
      .getByLabel("Un día dura")
      .selectOption("Apagar el modo acelerado");
    await page.getByRole("button", { name: "Cambiar" }).click();
    await expect(page.getByTestId("acelerado-apagado")).toBeVisible();
  });
});
