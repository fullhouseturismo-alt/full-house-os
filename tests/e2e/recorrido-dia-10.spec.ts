// Los pasos de prueba del día 10, tal como se los pasamos a Matías en PROGRESS.md: solo con el menú y
// los botones por el nombre que se lee en pantalla. Si un botón cambia de nombre o de lugar, falla.
// Usa un alojamiento propio y lo borra al final.
// En la app publicada: E2E_BASE_URL=https://full-house-os.vercel.app npm run e2e -- recorrido-dia-10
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
}

/** De "Ver disponibilidad" a la página de la seña. */
async function book(page: Page, from: number, name: string, phone: string) {
  await page.getByLabel("Llegada").fill(h.day(from));
  await page.getByLabel("Salida").fill(h.day(from + 2));
  await page.getByRole("button", { name: "Ver disponibilidad" }).click();
  await page.getByRole("link", { name: "Elegir Cabaña Arroyo" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Apellido").fill("Prueba");
  await page
    .getByLabel("Email", { exact: true })
    .fill(`${name.toLowerCase()}-${h.run}@example.com`);
  await page.getByLabel("Teléfono").fill(phone);
  await page
    .getByRole("button", { name: "Continuar al pago de la seña" })
    .click();
  await expect(page.getByTestId("pay")).toBeVisible();
}

test("los pasos del día 10", async ({ page, context }, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name === "celular";
  const [paid, unpaid] = phone ? [5, 9] : [15, 19];
  // Las dos reservas las hace la misma persona, como cuando se prueba con los datos propios.
  const ana = phone ? "Anacelu" : "Anacompu";
  const tel = phone ? "+54 9 351 555 1234" : "+54 9 351 555 4321";

  await test.step("entrar y abrir la web de reservas desde el menú", async () => {
    await loginAs(page, matias);
    await pickProperty(page, h.name);
    await menu(page, "Reservas web");
    await expect(page.getByText("Publicada", { exact: true })).toBeVisible({
      timeout: 20_000,
    });
  });

  const opened = context.waitForEvent("page");
  await page.getByRole("link", { name: "Abrir mi web de reservas" }).click();
  const web = await opened;

  await test.step("reservar y pagar la seña de prueba", async () => {
    await book(web, paid, ana, tel);
    await web.getByRole("button", { name: /^Simular/ }).click();
    await expect(
      web.getByTestId("confirmed").getByRole("heading"),
    ).toBeVisible();
  });

  await test.step("verla en el panel", async () => {
    await page.reload();
    const row = page
      .getByTestId("web-booking")
      .filter({ hasText: ana })
      .first();
    await expect(row).toContainText("Confirmada");
    await row.getByRole("link", { name: "Ver la reserva" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("main")).toContainText(`${ana} Prueba`);
  });

  await test.step("dejar otra sin pagar y generar su único recordatorio", async () => {
    await web.getByRole("banner").getByRole("link", { name: h.name }).click();
    await book(web, unpaid, ana, tel);
    await expect(web.getByText("Te guardamos la fecha por")).toBeVisible();
    await expect(web.getByRole("timer")).toHaveText(/^(15:00|14:\d\d)$/);
    await menu(page, "Reservas web");
    const row = page
      .getByTestId("web-booking")
      .filter({ hasText: ana })
      .filter({ hasText: "Sin pagar" });
    await expect(row).toBeVisible();
    await expect(row).toContainText(
      "Está pagando: la fecha queda guardada hasta el",
    );
    await row
      .getByRole("button", { name: "Generar el recordatorio ahora" })
      .click();
    // De noche queda para el próximo horario permitido: las dos respuestas son correctas.
    await expect(
      row
        .getByText("Recordatorio generado.", { exact: true })
        .or(row.getByText(/quedó para el próximo horario permitido/))
        .or(row.getByText("Ver el mensaje"))
        .first(),
    ).toBeVisible();
    await page.reload();
    const { data } = await admin
      .from("quote_followups")
      .select("status, step, quotes!inner(property_id, guests(first_name))")
      .eq("quotes.property_id", h.propertyId)
      .eq("step", "web_2h");
    const mine = data!.filter(
      (f) => f.quotes.guests?.first_name === ana && f.status !== "cancelled",
    );
    expect(mine).toHaveLength(1);
    if (mine[0]!.status === "sent") {
      await row.getByText("Ver el mensaje").click();
      await expect(row).toContainText(`/r/${h.slug}/reserva/`);
      await expect(
        row.getByRole("button", { name: "Generar el recordatorio ahora" }),
      ).toHaveCount(0);
    }
    await page.screenshot({
      path: info.outputPath("panel.png"),
      fullPage: true,
    });
  });

  await test.step("verla en inglés", async () => {
    await web.getByRole("banner").getByRole("link", { name: h.name }).click();
    await web.getByRole("link", { name: "English" }).click();
    await expect(
      web.getByRole("button", { name: "Check availability" }),
    ).toBeVisible();
    await expect(web.getByTestId("unit-type")).toContainText("Arroyo Cabin");
  });
});

test("los extras: con la seña o en el hotel", async ({ page }, info) => {
  test.setTimeout(120_000);
  const from = info.project.name === "celular" ? 30 : 34;
  await loginAs(page, matias);
  await pickProperty(page, h.name);
  await menu(page, "Reservas web");
  const form = page.getByTestId("engine-extras");
  const how = form.getByLabel("Cómo se cobra Desayuno serrano");
  const web = await page.context().newPage();
  const depositWith = async () => {
    await web.goto(new URL(`/r/${h.slug}`, page.url()).href);
    await web.getByLabel("Llegada").fill(h.day(from));
    await web.getByLabel("Salida").fill(h.day(from + 2));
    await web.getByRole("button", { name: "Ver disponibilidad" }).click();
    await web.getByRole("link", { name: "Elegir Cabaña Arroyo" }).click();
    await web.getByLabel("Cantidad de Desayuno serrano").selectOption("1");
    return web.getByTestId("deposit-now");
  };
  const save = async (label: string) => {
    await how.selectOption({ label });
    await form.getByRole("button", { name: "Guardar extras" }).click();
    await expect(form).toContainText(
      "Guardado. Vale para las reservas nuevas.",
    );
    await page.reload();
    await expect(how.locator("option:checked")).toHaveText(label);
  };
  await expect(how.locator("option:checked")).toHaveText(
    "Se cobra con la seña",
  );
  await expect(
    form
      .getByLabel("Cómo se cobra Vino de bienvenida")
      .locator("option:checked"),
  ).toHaveText("Se paga en el hotel");
  await expect(await depositWith()).toContainText("74.000");
  await form.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("extras-panel.png") });
  await web.screenshot({
    path: info.outputPath("extras-web.png"),
    fullPage: true,
  });
  await save("Se paga en el hotel");
  await expect(await depositWith()).toContainText("60.000");
  await expect(web.getByTestId("summary")).toContainText("214.000");
  await save("Se cobra con la seña");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
});

test("cancelar: los extras siguen la política de la seña", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const phone = info.project.name === "celular";
  const name = phone ? "Cancelacelu" : "Cancelacompu";
  const from = phone ? 40 : 44;
  await loginAs(page, matias);
  const web = await page.context().newPage();
  await web.goto(new URL(`/r/${h.slug}`, page.url()).href);
  await web.getByLabel("Llegada").fill(h.day(from));
  await web.getByLabel("Salida").fill(h.day(from + 2));
  await web.getByRole("button", { name: "Ver disponibilidad" }).click();
  await web.getByRole("link", { name: "Elegir Cabaña Arroyo" }).click();
  await web.getByLabel("Cantidad de Desayuno serrano").selectOption("1");
  await expect(web.getByTestId("summary")).toContainText(
    "Los extras pagos siguen la misma política que la seña.",
  );
  await web.getByLabel("Nombre", { exact: true }).fill(name);
  await web.getByLabel("Apellido").fill("Prueba");
  await web
    .getByLabel("Email", { exact: true })
    .fill(`${name.toLowerCase()}-${h.run}@example.com`);
  await web
    .getByLabel("Teléfono")
    .fill(phone ? "+54 9 351 555 7001" : "+54 9 351 555 7002");
  await web
    .getByRole("button", { name: "Continuar al pago de la seña" })
    .click();
  await web.getByRole("button", { name: /^Simular/ }).click();
  await expect(web.getByTestId("confirmed")).toBeVisible({ timeout: 20_000 });

  await pickProperty(page, h.name);
  await menu(page, "Reservas web");
  await page
    .getByTestId("web-booking")
    .filter({ hasText: name })
    .getByRole("link", { name: "Ver la reserva" })
    .click({ timeout: 20_000 });
  const paid = page.getByTestId("cancel-paid");
  await expect(paid).toContainText("74.000", { timeout: 20_000 });
  await expect(paid).toContainText("14.000 de extras");
  await expect(paid).toContainText("la misma política que la seña");
  await paid.scrollIntoViewIfNeeded();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await page.screenshot({ path: info.outputPath("cancelar.png") });
  await page.getByLabel("Motivo").fill("Cambió de planes");
  await page.getByRole("button", { name: "Cancelar reserva" }).click();
  await expect(page.getByTestId("res-status-badge")).toHaveText("Cancelada", {
    timeout: 20_000,
  });
});

test("configurar, subir una foto y despublicar", async ({ page }) => {
  test.setTimeout(120_000);
  await loginAs(page, matias);
  await pickProperty(page, h.name);
  await menu(page, "Reservas web");
  const settings = page.getByTestId("engine-settings");
  await settings
    .getByLabel("Beneficio por reservar directo")
    .fill("trago de bienvenida");
  await settings.getByRole("button", { name: "Guardar" }).click();
  await expect(settings).toContainText("está publicada");

  // 1 píxel en PNG: alcanza para probar el camino entero de la foto.
  const photos = page.getByTestId("unit-photos");
  const before = await photos.getByRole("img").count();
  await photos.getByLabel(/Subir fotos/).setInputFiles({
    name: "foto.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await expect(photos.getByRole("img")).toHaveCount(before + 1);
  await page.goto(`/r/${h.slug}`);
  await expect(page.getByTestId("benefit")).toContainText(
    "trago de bienvenida",
  );
  await expect(page.getByTestId("unit-type").getByRole("img")).toHaveCount(
    before + 1,
  );
  await page.goto("/motor-reservas");
  await photos.getByRole("button", { name: /Sacar imagen 1/ }).click();
  await expect(photos.getByRole("img")).toHaveCount(before);

  // Despublicada no se puede abrir; se vuelve a publicar para la otra pantalla.
  for (const [on, status] of [
    [false, 404],
    [true, 200],
  ] as const) {
    await page.goto("/motor-reservas");
    await settings.getByLabel(/Publicar la web de reservas/).setChecked(on);
    await settings
      .getByLabel("Beneficio por reservar directo")
      .fill("desayuno para dos");
    await settings.getByRole("button", { name: "Guardar" }).click();
    await expect(settings).toContainText(
      on ? "está publicada" : "no está publicada",
    );
    expect((await page.request.get(`/r/${h.slug}`)).status()).toBe(status);
  }
});
