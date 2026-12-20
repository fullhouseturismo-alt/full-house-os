// Los pasos de prueba del día 15, tal como se los pasamos a Matías en PROGRESS.md: solo con el menú y
// los botones por el nombre que se lee en pantalla. Usa un alojamiento descartable y lo borra al final.
// En la app publicada: E2E_BASE_URL=https://full-house-os.vercel.app npm run e2e -- recorrido-dia-15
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
const day = (n: number) =>
  new Date(Date.now() - 3 * 3_600_000 + n * 86_400_000)
    .toISOString()
    .slice(0, 10);
const tab = async (page: Page, name: string) => {
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
};

test("los pasos del día 15", async ({ page }, info) => {
  test.setTimeout(300_000);
  const shot = (p: Page, name: string) =>
    p.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  await loginAs(page, matias);
  await pickProperty(page, h.name);

  await test.step("1. una reserva para hoy, con su check-in", async () => {
    await menu(page, "Reservas");
    await page
      .getByRole("link", { name: "Nueva reserva", exact: true })
      .click();
    await page
      .getByPlaceholder("Nombre, teléfono o email")
      .fill("Paula Giménez");
    await page.getByRole("button", { name: "Cargar como nuevo" }).click();
    await page.getByLabel("Llegada").fill(day(0));
    await page.getByLabel("Salida").fill(day(3));
    await page.getByLabel("Tipo de unidad").selectOption({ index: 0 });
    await page
      .getByLabel("Unidad", { exact: true })
      .selectOption({ label: "Arroyo 1" });
    await page.getByLabel(/^Total/).fill("240.000");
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

  await test.step("2. cargar el wifi", async () => {
    await menu(page, "Conserje y ofertas");
    await page.getByLabel("Nombre del wifi").fill("Sierras-Huespedes");
    await page.getByLabel("Clave del wifi").fill("sierras2026");
    await page.getByLabel("Recomendado 1").fill("Granja de los chicos");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(
      page.getByText("Guardado. Tus huéspedes ya lo ven"),
    ).toBeVisible();
  });

  await test.step("3. crear una oferta", async () => {
    await tab(page, "Ofertas");
    await page.getByText("Crear una oferta", { exact: true }).click();
    const form = page.getByTestId("offer-new");
    await form.getByLabel("Nombre").fill("Picada serrana");
    await form
      .getByLabel("Descripción")
      .fill("Fiambres y quesos de la zona para dos.");
    await form.getByLabel("Precio").fill("28.000");
    await form.getByLabel("Costo").fill("13.000");
    await form.getByLabel("El día que llega").check();
    await form.getByLabel("La primera tarde").check();
    await form.getByLabel("Durante la estadía").check();
    await form.getByRole("button", { name: "Crear", exact: true }).click();
    await expect(page.getByText("Oferta creada.")).toBeVisible();
  });

  const phone = await test.step("4. los QR y entrar como huésped", async () => {
    await tab(page, "Códigos QR");
    const pdf = page
      .getByRole("link", { name: "PDF para imprimir" })
      .or(page.getByRole("button", { name: "PDF para imprimir" }));
    await expect(pdf).toBeVisible();
    const file = await page.request.get(
      `/api/conserje/qr?alojamiento=${h.propertyId}`,
    );
    expect((await file.body()).subarray(0, 4).toString()).toBe("%PDF");
    const popup = page.waitForEvent("popup");
    await page
      .locator(`[data-testid="qr-card"][data-unit="Arroyo 1"]`)
      .getByRole("link", { name: "Abrir como huésped" })
      .click();
    const guest = await popup;
    await guest.getByLabel("Apellido de la reserva").fill("gimenez");
    await guest.getByRole("button", { name: "Entrar a mi estadía" }).click();
    await expect(
      guest.getByRole("heading", {
        name: "Hola, Paula. Te damos la bienvenida.",
      }),
    ).toBeVisible();
    await expect(guest.getByText("sierras2026")).toBeVisible();
    return guest;
  });

  await test.step("5. pedir toallas y verlas en limpieza", async () => {
    await phone.getByText("Toallas limpias", { exact: true }).click();
    await phone.getByRole("button", { name: "Pedir", exact: true }).click();
    await expect(
      phone.getByText("Listo, ya le avisamos al equipo."),
    ).toBeVisible();
    await menu(page, "Limpieza y mantenimiento");
    const row = page
      .getByTestId("request-row")
      .filter({ hasText: "Toallas limpias" });
    await expect(row).toContainText("Arroyo 1");
    await shot(page, "limpieza");
    await row.getByRole("button", { name: "Hecho" }).click();
    await expect(row).toHaveCount(0);
  });

  await test.step("6. sumar la oferta", async () => {
    const card = phone
      .getByTestId("offer")
      .or(phone.getByTestId("offer-featured"))
      .filter({ hasText: "Picada serrana" })
      .first();
    await card.getByRole("button", { name: "Lo quiero" }).click();
    await card.getByRole("button", { name: "Confirmar por $ 28.000" }).click();
    await expect(phone.getByTestId("guest-orders")).toContainText(
      "Picada serrana",
    );
    await shot(phone, "huesped");
  });

  await test.step("7. verlo en Pedidos, en la ficha y en la cuenta", async () => {
    await menu(page, "Conserje y ofertas");
    await tab(page, "Pedidos");
    const row = page.getByTestId("order-row");
    await expect(row).toContainText("Por entregar, en su cuenta");
    await shot(page, "pedidos");
    await row.getByRole("link", { name: "Paula Giménez" }).click();
    await page.getByRole("link", { name: "Consumos", exact: true }).click();
    await expect(page.getByText("Picada serrana").first()).toBeVisible();
    await shot(page, "ficha");
    await menu(page, "Recepción");
    await page
      .getByRole("link", { name: /Paula Giménez/ })
      .first()
      .click();
    await expect(page.getByTestId("folio-balance")).toContainText("268.000");
    await shot(page, "cuenta");
    const { data } = await admin
      .from("reservations")
      .select("extras_revenue_cents")
      .eq("property_id", h.propertyId)
      .single();
    expect(data!.extras_revenue_cents).toBe(28_000_00);
  });
});
