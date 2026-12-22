// Si una lectura falla, cada pantalla del panel avisa y deja reintentar; nunca muestra una lista vacía.
// La falla es real: con la cookie "probar-falla" se le pide a la base algo que no existe.
// Esa cookie solo funciona en desarrollo: en la app publicada se prueba justamente que no hace nada.
import { expect, test, type Page } from "@playwright/test";
import { deleteTestUsers, type TestUser } from "../helpers/supabase";
import {
  adminClient,
  createAgencyAdmin,
  loginAs,
  openPage,
  pickProperty,
  demoCampaign,
  demoCreative,
} from "./helpers";
import { SCREENS, type Ids } from "./pantallas";

const admin = adminClient();
const published = Boolean(process.env.E2E_BASE_URL);
const NOTICE = "No se pudieron cargar los datos, reintentá";
let user: TestUser;
let ids: Ids;

test.beforeAll(async () => {
  user = await createAgencyAdmin(admin);
  const { data: prop } = await admin
    .from("properties")
    .select("id")
    .eq("name", "Complejo Sierras Demo")
    .single();
  const { data: r } = await admin
    .from("reservations")
    .select("id, guest_id")
    .eq("property_id", prop!.id)
    .eq("status", "confirmed")
    .not("guest_id", "is", null)
    .limit(1)
    .single();
  ids = {
    reservation: r!.id,
    campaign: await demoCampaign(admin, prop!.id),
    creative: await demoCreative(admin, prop!.id),
    emailCampaign: "",
    emailSend: "",
    signup: "",
    guest: r!.guest_id!,
    token: "",
    unitCode: "",
    quote: "",
    webQuote: "",
    slug: "",
    webSearch: "",
  };
});

test.afterAll(() => deleteTestUsers(admin, [user]));

const fail = (page: Page, what: string) =>
  page
    .context()
    .addCookies([
      { name: "probar-falla", value: what, url: new URL("/", page.url()).href },
    ]);
const restore = (page: Page) =>
  page.context().clearCookies({ name: "probar-falla" });
const notice = (page: Page) => page.getByTestId("load-error");

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
}

// Solo arman un formulario o usan nada más que la lista de alojamientos, que se prueba abajo.
const ONLY_PROPERTIES = [
  "/alojamientos",
  "/alojamientos/nuevo",
  "/conserje",
  "/recepcion/configuracion",
];

test("cada pantalla del panel avisa si falla una lectura", async ({ page }) => {
  test.setTimeout(400_000);
  await loginAs(page, user);
  await pickProperty(page, "Complejo Sierras Demo");
  await fail(page, "*");
  const routes = Object.keys(SCREENS).filter(
    (r) => SCREENS[r]!.access === "panel",
  );
  for (const route of routes) {
    const tab = await page.context().newPage();
    await openPage(tab, SCREENS[route]!.url(ids));
    if (published || ONLY_PROPERTIES.includes(route)) {
      await expect.soft(tab.locator("h1, h2").first(), route).toBeVisible();
      await expect.soft(notice(tab), route).toHaveCount(0);
    } else {
      await expect.soft(notice(tab), route).toContainText(NOTICE);
      await expect
        .soft(tab.getByRole("main").getByText(/Todavía no hay|No hay/), route)
        .toHaveCount(0);
      await noOverflow(tab);
    }
    await tab.close();
  }
});

test("en Consola, un alojamiento que no se puede leer no tapa la pantalla", async ({
  page,
}) => {
  await loginAs(page, user);
  await pickProperty(page, "Complejo Sierras Demo");
  const broken = page.getByTestId("fila-falla");
  if (!published) await fail(page, "revenue_panel");
  await page.goto("/consola");
  if (!published) {
    await expect(
      broken.filter({ hasText: "Complejo Sierras Demo" }),
    ).toContainText("No se pudieron cargar sus números.");
    await expect(notice(page)).toHaveCount(0);
    await noOverflow(page);
    await restore(page);
    await broken.first().getByRole("button", { name: "Reintentar" }).click();
  }
  await expect(
    page.getByTestId("fila").filter({ hasText: "Complejo Sierras Demo" }),
  ).toBeVisible();
  await expect(broken).toHaveCount(0);
});

test("Reintentar vuelve a pedir los datos", async ({ page }, info) => {
  await loginAs(page, user);
  await pickProperty(page, "Complejo Sierras Demo");
  const rows = page.getByTestId("reservation-list").locator("tbody tr");
  if (!published) {
    await fail(page, "reservations");
    await page.goto("/reservas");
    await expect(notice(page)).toContainText(NOTICE);
    await page.screenshot({ path: info.outputPath("aviso.png") });
    // Sigue fallando: el aviso no se va.
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(
      page.getByRole("button", { name: "Reintentar" }),
    ).toBeEnabled();
    await expect(notice(page)).toBeVisible();
    await restore(page);
    await page.getByRole("button", { name: "Reintentar" }).click();
  } else await page.goto("/reservas");
  await expect(rows.first()).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});

test("si falla la lista de alojamientos también avisa", async ({
  page,
}, info) => {
  await loginAs(page, user);
  for (const route of published ? [] : ONLY_PROPERTIES) {
    await fail(page, "properties");
    await page.goto(route);
    await expect(notice(page), route).toContainText(NOTICE);
    await noOverflow(page);
    if (route === "/alojamientos")
      await page.screenshot({ path: info.outputPath("aviso-completo.png") });
    await restore(page);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(
      page.getByRole("combobox", { name: "Alojamiento", exact: true }),
      route,
    ).toBeVisible();
    await expect(notice(page), route).toHaveCount(0);
  }
});

test("en Nueva reserva avisa ahí mismo y no se pierde lo cargado", async ({
  page,
}, info) => {
  await loginAs(page, user);
  await pickProperty(page, "Complejo Sierras Demo");
  await page.goto("/reservas/nueva");
  const picker = page.getByTestId("guest-picker");
  const search = page.getByTestId("guest-search");
  if (!published) {
    await fail(page, "guests");
    await expect(async () => {
      await search.fill("");
      await search.fill("González");
      await expect(picker.getByRole("alert")).toContainText(NOTICE, {
        timeout: 4_000,
      });
    }).toPass();
    await expect(picker).not.toContainText("No encontré a nadie así");
    await noOverflow(page);
    await page.screenshot({ path: info.outputPath("buscador.png") });
    await restore(page);
    await picker.getByRole("button", { name: "Reintentar" }).click();
    await expect(search).toHaveValue("González");
  } else await search.fill("González");
  await expect(
    picker.getByRole("button", { name: /González/ }).first(),
  ).toBeVisible();
});

test("si falla una lectura al guardar, el formulario avisa y conserva el texto", async ({
  page,
}) => {
  await loginAs(page, user);
  await pickProperty(page, "Complejo Sierras Demo");
  await page.goto(`/reservas/${ids.reservation}`);
  // En la app publicada no se toca: cancelaría de verdad una reserva de la demo.
  await expect(page.getByTestId("cancel-policy")).toBeVisible();
  if (published) return;
  await fail(page, "reservations");
  await page.getByLabel("Motivo").fill("Prueba de falla");
  await page.getByRole("button", { name: "Cancelar reserva" }).click();
  await expect(page.getByTestId("action-error")).toContainText(NOTICE);
  await expect(page.getByLabel("Motivo")).toHaveValue("Prueba de falla");
  const { data } = await admin
    .from("reservations")
    .select("status")
    .eq("id", ids.reservation)
    .single();
  expect(data!.status).toBe("confirmed");
});

// El paso que hace Matías en la app publicada: sin internet, el buscador avisa; al volver, reintenta.
async function menu(page: Page, name: string) {
  const open = page.getByRole("button", { name: "Abrir menú" });
  if (await open.isVisible()) await open.click();
  await page.getByRole("link", { name, exact: true }).click();
}

test("sin internet, el buscador de huéspedes avisa y Reintentar lo trae", async ({
  page,
  context,
}) => {
  await loginAs(page, user);
  await pickProperty(page, "Complejo Sierras Demo");
  await menu(page, "Reservas");
  await page.getByRole("link", { name: "Nueva reserva" }).click();
  const picker = page.getByTestId("guest-picker");
  await expect(picker).toBeVisible();
  await context.setOffline(true);
  await picker.getByTestId("guest-search").fill("González");
  await expect(picker.getByRole("alert")).toContainText(NOTICE);
  await context.setOffline(false);
  await picker.getByRole("button", { name: "Reintentar" }).click();
  await expect(
    picker.getByRole("button", { name: /González/ }).first(),
  ).toBeVisible();
});
