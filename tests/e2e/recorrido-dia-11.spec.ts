// Los pasos de prueba del día 11, tal como se los pasamos a Matías en PROGRESS.md: solo con el menú y
// los botones por el nombre que se lee en pantalla. Usa un alojamiento propio y lo borra al final.
// En la app publicada: E2E_BASE_URL=https://full-house-os.vercel.app npm run e2e -- recorrido-dia-11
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
const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);

/** De la búsqueda de fechas a la página de la seña. */
async function book(web: Page, from: number) {
  await web.getByLabel("Llegada").fill(h.day(from));
  await web.getByLabel("Salida").fill(h.day(from + 2));
  await web.getByRole("button", { name: "Ver disponibilidad" }).click();
  await web.getByRole("link", { name: "Elegir Cabaña Arroyo" }).click();
  await web.getByLabel("Nombre", { exact: true }).fill("Lucía");
  await web.getByLabel("Apellido").fill("Prueba");
  await web
    .getByLabel("Email", { exact: true })
    .fill(`lucia-${h.run}@example.com`);
  await web.getByLabel("Teléfono").fill("+54 9 351 555 8811");
  await web
    .getByRole("button", { name: "Continuar al pago de la seña" })
    .click();
  await expect(web.getByTestId("pay")).toBeVisible();
}

test("los pasos del día 11", async ({ page, context }, info) => {
  test.setTimeout(240_000);
  const from = info.project.name === "celular" ? 5 : 15;

  await test.step("ver el estado de las cuentas", async () => {
    await loginAs(page, matias);
    await pickProperty(page, h.name);
    await menu(page, "Integraciones");
    for (const p of ["google", "tiktok", "ga4"])
      await expect(page.getByTestId(`estado-${p}`)).toHaveText("Simulada");
    await expect(page.getByTestId("estado-meta")).toHaveText(
      /^(Simulada|De prueba)$/,
    );
    await fits(page);
    await page.screenshot({
      path: info.outputPath("integraciones.png"),
      fullPage: true,
    });
  });

  await test.step("reservar por la web y pagar la seña de prueba", async () => {
    await menu(page, "Reservas web");
    const opened = context.waitForEvent("page");
    await page.getByRole("link", { name: "Abrir mi web de reservas" }).click();
    const web = await opened;
    await book(web, from);
    await web.getByRole("button", { name: /^Simular/ }).click();
    await expect(web.getByTestId("confirmed")).toBeVisible();
  });

  await test.step("ver salir las conversiones", async () => {
    await menu(page, "Conversiones");
    await page.getByRole("button", { name: "Enviar ahora" }).click();
    await expect(page.getByTestId("enviar-ahora-ok")).toBeVisible({
      timeout: 40_000,
    });
    const list = page.getByTestId("ultimas").getByTestId("conversion");
    const paid = list.filter({ hasText: "Seña pagada" });
    for (const p of ["Meta", "Google Ads", "TikTok", "Google Analytics"]) {
      const row = paid.filter({ hasText: `hacia ${p}` }).first();
      // El total de la reserva (dos noches de 100.000), no la seña.
      await expect(row).toContainText("200.000");
      await expect(row).toContainText(/Simulada|Aceptada/);
    }
    // Empezar la reserva no se le manda a Google Ads.
    const started = list.filter({ hasText: "Reserva empezada" });
    await expect(
      started.filter({ hasText: "hacia Meta" }).first(),
    ).toBeVisible();
    await expect(started.filter({ hasText: "hacia Google Ads" })).toHaveCount(
      0,
    );
    await expect(page.getByTestId("cobertura")).toContainText(
      "Web de reservas",
    );
    await fits(page);
    await page.screenshot({
      path: info.outputPath("conversiones.png"),
      fullPage: true,
    });
  });
});

test("una conversión rechazada avisa en Inicio y se puede reenviar", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { error } = await admin.from("outbox").upsert(
    {
      org_id: h.orgId,
      property_id: h.propertyId,
      kind: "tiktok_event",
      dedup_key: `tiktok:deposit_paid:rechazada-${h.run}`,
      status: "dead",
      attempts: 8,
      last_error: "TikTok respondió 503",
      payload: {
        event: "deposit_paid",
        event_id: "deposit:x",
        event_time: new Date().toISOString(),
        guest_id: null,
        quote_id: null,
        opportunity_id: null,
        conversation_id: null,
        value_cents: 100,
        currency: "ARS",
        test: true,
      },
    },
    { onConflict: "dedup_key" },
  );
  expect(error).toBeNull();
  await loginAs(page, matias);
  await pickProperty(page, h.name);
  await expect(
    page.getByText("Una conversión no llegó a su plataforma."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Ver qué pasó" }).click();
  const row = page.getByTestId("errores").getByTestId("conversion");
  await expect(row).toContainText("TikTok respondió 503");
  await row.getByRole("button", { name: "Reenviar" }).click();
  await expect(page.getByTestId("errores")).toHaveCount(0, { timeout: 30_000 });
});

test("las cuentas se guardan, la clave no vuelve a la pantalla y los píxeles cargan en la web", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await loginAs(page, matias);
  await pickProperty(page, h.name);
  await menu(page, "Integraciones");

  const meta = page.getByTestId("form-meta");
  await meta.getByLabel("ID del píxel").fill("no-es");
  await meta.getByRole("button", { name: "Guardar Meta" }).click();
  await expect(page.getByTestId("form-meta-error")).toContainText(
    "son solo números",
  );
  await meta.getByLabel("ID del píxel").fill("1234567890");
  await meta
    .getByLabel("Token de la API de conversiones")
    .fill("clave-de-mentira-123");
  await meta.getByRole("button", { name: "Guardar Meta" }).click();
  await expect(page.getByTestId("form-meta-ok")).toBeVisible();
  const tiktok = page.getByTestId("form-tiktok");
  await tiktok.getByLabel("Código del píxel").fill("CPRUEBA1234567");
  await tiktok.getByRole("button", { name: "Guardar TikTok" }).click();
  await expect(page.getByTestId("form-tiktok-ok")).toBeVisible();
  const ga4 = page.getByTestId("form-ga4");
  await ga4.getByLabel("ID de medición").fill("G-PRUEBA123");
  await ga4.getByRole("button", { name: "Guardar Google Analytics" }).click();
  await expect(page.getByTestId("form-ga4-ok")).toBeVisible();

  await page.reload();
  await expect(meta.getByLabel("ID del píxel")).toHaveValue("1234567890");
  await expect(meta.getByLabel("Token de la API de conversiones")).toHaveValue(
    "",
  );
  expect(await page.content()).not.toContain("clave-de-mentira-123");

  // Los scripts de las plataformas se cortan: se mira qué iba a mandar cada píxel.
  const web = await page.context().newPage();
  const asked: string[] = [];
  await web.route(
    /connect\.facebook\.net|analytics\.tiktok\.com|googletagmanager\.com/,
    (r) => {
      asked.push(new URL(r.request().url()).host);
      return r.abort();
    },
  );
  const quote = await web.goto(new URL(`/r/${h.slug}`, page.url()).href);
  expect(quote!.ok()).toBe(true);
  await book(web, test.info().project.name === "celular" ? 25 : 35);
  const id = `booking_started:${web.url().match(/reserva\/([0-9a-f-]+)/)![1]}`;
  const queues = () =>
    web.evaluate(() =>
      JSON.stringify([
        (window as unknown as { fbq?: { queue: unknown[] } }).fbq?.queue,
        [...((window as unknown as { ttq?: unknown[] }).ttq ?? [])],
      ]),
    );
  await expect.poll(queues).toContain(`{"eventID":"${id}"}`);
  expect(await queues()).toContain(`{"event_id":"${id}"}`);
  expect(await queues()).toContain('"value":200000');
  expect([...new Set(asked)].sort()).toEqual([
    "analytics.tiktok.com",
    "connect.facebook.net",
    "www.googletagmanager.com",
  ]);
});
