// Si falla la lectura de un ajuste de precio no se cotiza: el panel y la web avisan y dejan reintentar.
// La falla se provoca con la cookie "probar-falla", que solo anda en desarrollo. En la app publicada
// se corta internet, que es lo que puede hacer Matías. Usa un alojamiento descartable.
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
const published = Boolean(process.env.E2E_BASE_URL);
const NOTICE = "No se pudo calcular el precio, reintentá";
let user: TestUser;
let h: WebHotel;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  user = await createAgencyAdmin(admin);
});
test.afterAll(async () => {
  await deleteWebHotel(admin, h);
  await deleteTestUsers(admin, [user]);
});

async function breakReads(page: Page, what: string) {
  if (published) await page.context().setOffline(true);
  else
    await page.context().addCookies([
      {
        name: "probar-falla",
        value: what,
        url: new URL("/", page.url()).href,
      },
    ]);
}
async function restore(page: Page) {
  if (published) await page.context().setOffline(false);
  else await page.context().clearCookies({ name: "probar-falla" });
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
}
async function open(page: Page, button: string, property = h.name) {
  await loginAs(page, user);
  await pickProperty(page, property);
  const menu = page.getByRole("button", { name: "Abrir menú" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("link", { name: "Reservas", exact: true }).click();
  await page.getByRole("link", { name: button }).click();
}

test("Nueva reserva: sin los ajustes no cotiza, avisa y deja reintentar", async ({
  page,
}, info) => {
  await open(page, "Nueva reserva");
  const total = page.getByTestId("res-total");
  const notice = page.getByTestId("quote-error");
  await expect(page.getByTestId("res-proposal")).toContainText("200.000");
  await expect(total).not.toHaveValue("");

  for (const read of published
    ? ["internet"]
    : ["channel_adjustments", "payment_price_rules"]) {
    await breakReads(page, read);
    await page
      .getByLabel("Salida")
      .fill(h.day(read === "payment_price_rules" ? 4 : 3));
    await expect(notice).toContainText(NOTICE);
    // No queda el precio de antes ni se puede guardar sin precio.
    await expect(total).toHaveValue("");
    await expect(page.getByTestId("res-proposal")).not.toContainText("$");
    await noOverflow(page);
    await notice.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`panel-${read}.png`) });
    await restore(page);
    await notice.getByRole("button", { name: "Reintentar" }).click();
    await expect(notice).toHaveCount(0);
    await expect(total).not.toHaveValue("");
  }
});

test("Reserva de grupo: si falla, no carga ningún precio y deja reintentar", async ({
  page,
}, info) => {
  await open(page, "Reserva de grupo");
  const notice = page.getByTestId("quote-error");
  const totals = page.getByTestId("group-line").getByLabel(/^Total/);
  const calculate = page.getByRole("button", {
    name: "Calcular precios de tarifa",
  });
  await expect(calculate).toBeVisible();
  await breakReads(page, "channel_adjustments");
  await calculate.click();
  await expect(notice).toContainText(NOTICE);
  for (const t of await totals.all()) await expect(t).toHaveValue("");
  await noOverflow(page);
  await notice.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("grupo.png") });
  await restore(page);
  await notice.getByRole("button", { name: "Reintentar" }).click();
  await expect(notice).toHaveCount(0);
  for (const t of await totals.all()) await expect(t).not.toHaveValue("");
});

test("web de reservas: avisa en el idioma del huésped y deja reintentar", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const url = (lang: string) =>
    `/r/${h.slug}?in=${h.day(12)}&out=${h.day(14)}&ad=2&lang=${lang}`;
  for (const [lang, title, retry] of [
    ["es", "No pudimos cargar los datos", "Reintentar"],
    ["en", "We could not load this page", "Try again"],
    ["pt", "Não conseguimos carregar os dados", "Tentar de novo"],
  ] as const) {
    await page.goto(url(lang));
    await expect(page.getByTestId("total")).toContainText(/200[.,]000/);
    // Publicada no se puede provocar la falla: se mira que la cotización siga saliendo.
    if (published) continue;
    const notice = page.getByTestId("load-error");
    await breakReads(page, "payment_price_rules");
    await page.reload();
    await expect(notice).toContainText(title);
    await expect(page.getByTestId("total")).toHaveCount(0);
    await noOverflow(page);
    await page.screenshot({ path: info.outputPath(`web-${lang}.png`) });
    await restore(page);
    await notice.getByRole("button", { name: retry }).click();
    await expect(page.getByTestId("total")).toContainText(/200[.,]000/);
    await expect(notice).toHaveCount(0);
  }
});

test("web de reservas: si falla al continuar, avisa y no pierde lo cargado", async ({
  page,
}) => {
  // Publicada no se puede provocar sin cortar toda la página.
  if (published) return;
  await page.goto(`/r/${h.slug}?in=${h.day(16)}&out=${h.day(18)}&ad=2&lang=es`);
  await page.getByRole("link", { name: /Elegir/ }).click();
  const name = page.getByLabel("Nombre", { exact: true });
  await name.fill("Ana");
  await page.getByLabel("Apellido").fill("Prueba");
  await page
    .getByLabel("Email", { exact: true })
    .fill(`ana-${h.run}@example.com`);
  await page.getByLabel("Teléfono").fill("+54 9 351 555 4321");
  await breakReads(page, "channel_adjustments");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(
    page.getByText(
      "No pudimos guardar tu reserva. Probá de nuevo en un momento.",
    ),
  ).toBeVisible();
  await expect(name).toHaveValue("Ana");
  const { count } = await admin
    .from("quotes")
    .select("id", { count: "exact", head: true })
    .eq("property_id", h.propertyId);
  expect(count).toBe(0);
});

// Los pasos que hace Matías sobre la demo. Solo mira: no guarda ninguna reserva.
test("sobre la demo, sin internet no queda un precio viejo y Reintentar lo trae", async ({
  page,
  context,
}) => {
  await open(page, "Nueva reserva", "Complejo Sierras Demo");
  const total = page.getByTestId("res-total");
  const notice = page.getByTestId("quote-error");
  await expect(page.getByTestId("res-proposal")).toContainText(
    "Precio de tarifa",
  );
  await expect(total).not.toHaveValue("");
  await context.setOffline(true);
  await page.getByLabel("Salida").fill(h.day(3));
  await expect(notice).toContainText(NOTICE);
  await expect(total).toHaveValue("");
  await context.setOffline(false);
  await notice.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByTestId("res-proposal")).toContainText("3 noches");
  await expect(total).not.toHaveValue("");
});
