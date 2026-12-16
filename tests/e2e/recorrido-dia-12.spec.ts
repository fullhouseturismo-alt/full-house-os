// Los pasos de prueba del día 12, tal como se los pasamos a Matías en PROGRESS.md: solo con el menú y
// los botones por el nombre que se lee en pantalla. Usa un alojamiento propio y lo borra al final.
// En la app publicada: E2E_BASE_URL=https://full-house-os.vercel.app npm run e2e -- recorrido-dia-12
import { expect, test, type Page } from "@playwright/test";
import { seedAds, seedLead, type TestAds } from "../helpers/ads";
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
let ads: TestAds;
let matias: TestUser;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  ads = await seedAds(admin, h);
  for (const n of [1, 2, 3, 4])
    await seedLead(admin, h, { adId: ads.ads[0], ago: 2 + n, n });
  await seedLead(admin, h, { adId: ads.ads[2], ago: 4, n: 5 });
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

test("los pasos del día 12", async ({ page }, info) => {
  test.setTimeout(300_000);
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });

  await test.step("ver la cuenta conectada", async () => {
    await loginAs(page, matias);
    await pickProperty(page, h.name);
    await menu(page, "Integraciones");
    const box = page.getByTestId("cuentas-publicitarias");
    await expect(box).toContainText("Cuenta de prueba");
    await expect(box).toContainText("Demo");
    await fits(page);
  });

  await test.step("actualizar y leer el resumen", async () => {
    await menu(page, "Pauta");
    await page.getByRole("button", { name: "Actualizar ahora" }).click();
    await expect(page.getByTestId("pauta-actualizar-ok")).toContainText(
      "Se encontró el anuncio de 5 consultas",
      { timeout: 60_000 },
    );
    // 3 anuncios × 30 días × $ 1.000, entre 5 calificadas.
    await expect(page.getByTestId("cpql")).toContainText("18.000");
    await expect(page.getByTestId("cpql")).toContainText("VERIFICADO");
    await expect(page.getByTestId("costo-por-sena")).toContainText("Sin dato");
    await expect(page.getByTestId("pocas-senas")).toBeVisible();
    await page.getByRole("link", { name: "7 días", exact: true }).click();
    await expect(page.getByTestId("cpql")).toContainText("4.200");
    await page.getByRole("link", { name: "30 días", exact: true }).click();
    await expect(page.getByTestId("cpql")).toContainText("18.000");
    await fits(page);
  });

  await test.step("la lectura de 4 partes separa los conjuntos", async () => {
    await page
      .getByTestId("campana")
      .getByRole("link", { name: `Escapadas ${h.run}` })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: `Escapadas ${h.run}` }),
    ).toBeVisible();
    const sets = page.getByTestId("conjunto");
    await expect(sets).toHaveCount(2);
    const first = sets.filter({ hasText: `Conjunto 1 ${h.run}` });
    await expect(first.getByTestId("anuncio")).toHaveCount(2);
    const ad = first
      .getByTestId("anuncio")
      .filter({ hasText: `Anuncio 1 ${h.run}` });
    await expect(ad).toContainText("50% del conjunto");
    // $ 30.000 entre 4 calificadas.
    await expect(ad).toContainText("7.500");
    // Solo en su conjunto: no hay contra quién comparar.
    const alone = sets
      .filter({ hasText: `Conjunto 2 ${h.run}` })
      .getByTestId("anuncio");
    await expect(alone).toContainText("100% del conjunto");
    await expect(alone).not.toContainText("º de");
    await fits(page);
    await shot("campana");
    await page.getByRole("link", { name: "Volver a Pauta" }).click();
  });

  await test.step("una reserva que entra por un anuncio suma a ese anuncio", async () => {
    const web = await page.context().newPage();
    await web.goto(
      new URL(
        `/r/${h.slug}?utm_source=facebook&utm_medium=paid&utm_content=${ads.ads[1]}&fbclid=prueba-${h.run}`,
        page.url(),
      ).href,
    );
    const from = info.project.name === "celular" ? 5 : 15;
    await web.getByLabel("Llegada").fill(h.day(from));
    await web.getByLabel("Salida").fill(h.day(from + 2));
    await web.getByRole("button", { name: "Ver disponibilidad" }).click();
    await web.getByRole("link", { name: "Elegir Cabaña Arroyo" }).click();
    await web.getByLabel("Nombre", { exact: true }).fill("Lucía");
    await web.getByLabel("Apellido").fill("Prueba");
    await web
      .getByLabel("Email", { exact: true })
      .fill(`lucia-${h.run}@example.com`);
    await web.getByLabel("Teléfono").fill("+54 9 351 555 8812");
    await web
      .getByRole("button", { name: "Continuar al pago de la seña" })
      .click();
    await web.getByRole("button", { name: /^Simular/ }).click();
    await expect(web.getByTestId("confirmed")).toBeVisible();
    await web.close();

    await page.getByRole("button", { name: "Actualizar ahora" }).click();
    await expect(page.getByTestId("pauta-actualizar-ok")).toContainText(
      "Se encontró el anuncio de 1 consulta.",
      { timeout: 60_000 },
    );
    await menu(page, "Reservas");
    await page
      .getByRole("link", { name: /Lucía Prueba/ })
      .first()
      .click();
    const origin = page.getByTestId("origen");
    await expect(origin).toContainText("Vino de la pauta de Meta");
    await expect(origin).toContainText(`Anuncio 2 ${h.run}`);
    await expect(origin).toContainText("VERIFICADO");
    await fits(page);

    // Pauta llega hasta ayer: se pasa la consulta a ayer para verla sumada.
    const { error } = await admin
      .from("opportunities")
      .update({
        created_at: new Date(Date.now() - 86_400_000).toISOString(),
      })
      .eq("property_id", h.propertyId)
      .is("conversation_id", null);
    expect(error).toBeNull();
    await menu(page, "Pauta");
    // $ 90.000 de gasto; la reserva son dos noches de $ 100.000. El pago es de prueba: HIPÓTESIS.
    const cost = page.getByTestId("costo-por-sena");
    await expect(cost).toContainText("90.000");
    await expect(cost).toContainText("HIPÓTESIS");
    const roas = page.getByTestId("roas-real");
    await expect(roas).toContainText("2,2x");
    await expect(roas).toContainText("Contando solo lo VERIFICADO: 0,0x");
    await fits(page);
    await shot("pauta");
  });

  await test.step("cargar lo que contó el huésped", async () => {
    const r = await admin
      .from("reservations")
      .select("id, opportunity_id")
      .eq("property_id", h.propertyId)
      .single();
    await admin
      .from("attributions")
      .delete()
      .eq("opportunity_id", r.data!.opportunity_id!);
    await menu(page, "Reservas");
    await page
      .getByRole("link", { name: /Lucía Prueba/ })
      .first()
      .click();
    await page
      .getByLabel("¿Qué contó el huésped?")
      .selectOption("Me lo recomendaron");
    await page.getByRole("button", { name: "Guardar respuesta" }).click();
    await expect(page.getByTestId("form-origen-ok")).toContainText("Guardado");
    await expect(page.getByTestId("origen")).toContainText("PROXY");
    await shot("origen");
  });
});

test("la demo muestra el anuncio cansado y entra por el menú", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await loginAs(page, matias);
  await pickProperty(page, "Complejo Sierras Demo");
  await menu(page, "Pauta");
  await expect(page.getByTestId("costo-por-sena")).toContainText("VERIFICADO");
  await expect(page.getByTestId("sin-historia")).toHaveCount(0);
  // A 90 días la demo tiene solo un mes del período anterior: lo dice, y una caída chica no alarma.
  await page.getByRole("link", { name: "90 días", exact: true }).click();
  await expect(page.getByTestId("sin-historia")).toBeVisible();
  await expect(page.getByTestId("aviso-calidad")).toHaveCount(0);
  await page.getByRole("link", { name: "30 días", exact: true }).click();
  await expect(page.getByTestId("sin-historia")).toHaveCount(0);
  const tired = page.getByTestId("aviso-fatiga");
  await expect(tired.getByRole("link")).toHaveCount(1);
  await page.screenshot({
    path: info.outputPath("demo-pauta.png"),
    fullPage: true,
  });
  await tired
    .getByRole("link", { name: "Carrusel: pileta y parrilla" })
    .click();
  const ad = page
    .getByTestId("anuncio")
    .filter({ hasText: "Carrusel: pileta y parrilla" });
  await expect(ad.getByText("Cansado", { exact: true })).toBeVisible();
  await fits(page);
  await page.screenshot({
    path: info.outputPath("demo-campana.png"),
    fullPage: true,
  });
});
