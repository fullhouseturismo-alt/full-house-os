// Los pasos de prueba del día 13, tal como se los pasamos a Matías en PROGRESS.md: solo con el menú y
// los botones por el nombre que se lee en pantalla. Usa un alojamiento de demostración propio y lo
// borra al final: los envíos son simulados. El borrador sí lo escribe Claude (cerca de un centavo).
// En la app publicada: E2E_BASE_URL=https://full-house-os.vercel.app npm run e2e -- recorrido-dia-13
import { expect, test, type Page } from "@playwright/test";
import { seedStay } from "../helpers/email";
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
  for (const n of [1, 2, 3]) await seedStay(admin, h, { n });
  await seedStay(admin, h, { n: 4, consent: false });
  await seedStay(admin, h, { n: 5, children: 2 });
  await seedStay(admin, h, { n: 6, month: 7 });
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
const tab = async (page: Page, name: string, title = name) => {
  await page.getByRole("link", { name, exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
};
const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);

const SEGMENT = "Parejas que vinieron en verano";

test("los pasos del día 13", async ({ page }, info) => {
  test.setTimeout(300_000);
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });

  await test.step("armar el segmento y ver a cuántos se les puede escribir", async () => {
    await loginAs(page, matias);
    await pickProperty(page, h.name);
    await menu(page, "Email");
    await tab(page, "Segmentos");
    await page.getByLabel("Nombre", { exact: true }).fill(SEGMENT);
    await page.getByRole("button", { name: "Agregar condición" }).click();
    await page
      .getByLabel("Condición 1", { exact: true })
      .selectOption("Con quién vinieron");
    await page.getByLabel("Valor de la condición 1").selectOption("Parejas");
    await page.getByRole("button", { name: "Agregar condición" }).click();
    await page
      .getByLabel("Condición 2", { exact: true })
      .selectOption("En qué época vinieron");
    await page.getByLabel("Valor de la condición 2").selectOption("verano");
    await expect(page.getByTestId("cuenta")).toHaveText(
      "Son 4. Se les puede escribir a 3.",
    );
    await page.getByRole("button", { name: "Guardar segmento" }).click();
    const row = page.getByTestId("segmento").filter({ hasText: SEGMENT });
    await expect(row).toContainText("Son 4. Se les puede escribir a 3.");
    await expect(row).toContainText("1 no aceptaron recibir emails");
    await fits(page);
    await shot("segmentos");
  });

  await test.step("crear la campaña, con borrador de Claude", async () => {
    await tab(page, "Campañas", "Email");
    await page.getByLabel("Nombre", { exact: true }).fill("Escapada de marzo");
    await page.getByRole("button", { name: "Crear campaña" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Escapada de marzo" }),
    ).toBeVisible();
    await page.getByLabel("A quién le llega").selectOption(SEGMENT);
    await expect(page.getByTestId("alcance")).toContainText("a 3:");
    await page
      .getByLabel("Qué querés lograr")
      .fill(
        "Que las parejas que ya vinieron vuelvan un fin de semana de marzo",
      );
    await page.getByRole("button", { name: "Escribir borrador" }).click();
    await expect(page.getByTestId("ia-ok")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByLabel("Asunto", { exact: true })).not.toHaveValue(
      "",
    );
    await expect(
      page
        .frameLocator('iframe[title="Vista previa del email"]')
        .getByText("Darme de baja"),
    ).toBeVisible();
    await expect(page.getByTestId("faltantes")).toHaveCount(0);
    await page.getByRole("button", { name: "Computadora" }).click();
    await page.getByRole("button", { name: "Celular" }).click();
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByTestId("guardar-ok")).toBeVisible();
    await fits(page);
    await shot("editor");
  });

  await test.step("enviarla, simulada", async () => {
    await page.getByRole("button", { name: "Enviar campaña" }).click();
    await expect(page.getByTestId("confirmar-envio")).toContainText(
      `3 personas de ${SEGMENT}`,
    );
    await page.getByRole("button", { name: "Sí, confirmar" }).click();
    await expect(page.getByTestId("m-enviados")).toContainText("3", {
      timeout: 60_000,
    });
    await expect(page.getByTestId("m-enviados")).toContainText("HIPÓTESIS");
    await expect(page.getByTestId("simulada")).toBeVisible();
    await expect(page.getByTestId("destinatario")).toHaveCount(3);
    await fits(page);
    await shot("resultados");
  });

  await test.step("abrir el email de una persona y darla de baja", async () => {
    const opening = page.waitForEvent("popup");
    await page
      .getByRole("link", { name: "Ver el email de Pareja1 Prueba" })
      .click();
    const email = await opening;
    await email.getByRole("link", { name: "Darme de baja" }).click();
    // El link puede abrir en la misma pestaña o en otra: se sigue donde haya quedado.
    await expect
      .poll(() =>
        page
          .context()
          .pages()
          .some((p) => p.url().includes("/e/")),
      )
      .toBe(true);
    const out = page
      .context()
      .pages()
      .find((p) => p.url().includes("/e/"))!;
    await out.getByRole("button", { name: "Darme de baja" }).click();
    await expect(out.getByTestId("baja-hecha")).toBeVisible();
    await fits(out);
    for (const p of page.context().pages()) if (p !== page) await p.close();
    await page.reload();
    await expect(page.getByTestId("m-bajas")).toContainText("1");
  });

  await test.step("la siguiente campaña ya no la incluye", async () => {
    await page.getByRole("button", { name: "Hacer una copia" }).click();
    await expect(page.getByTestId("alcance")).toContainText("a 2:");
    await page.getByRole("button", { name: "Enviar campaña" }).click();
    await page.getByRole("button", { name: "Sí, confirmar" }).click();
    await expect(page.getByTestId("destinatario")).toHaveCount(2, {
      timeout: 60_000,
    });
    await expect(page.getByTestId("destinatarios")).not.toContainText(
      "Pareja1 Prueba",
    );
    // Los otros dos ya recibieron uno esta semana.
    await expect(page.getByTestId("rechazos")).toContainText("2 no:");
    await expect(page.getByTestId("m-enviados")).toContainText("0");
    await page.getByRole("link", { name: "Volver a Email" }).click();
    await expect(page.getByTestId("campana")).toHaveCount(2);
    await fits(page);
    await shot("campanas");
  });

  await test.step("anotarse desde la web del hotel", async () => {
    await tab(page, "Ajustes", "Ajustes de email");
    await fits(page);
    const opening = page.waitForEvent("popup");
    await page.getByRole("link", { name: "Ver el formulario" }).click();
    const web = await opening;
    await web.getByLabel("Nombre").fill("Lucía");
    await web
      .getByLabel("Email", { exact: true })
      .fill(`alta-${h.run}@example.com`);
    const box = web.getByRole("checkbox");
    await expect(box).not.toBeChecked();
    await box.check();
    await web.getByRole("button", { name: "Quiero recibirlas" }).click();
    await expect(web.getByTestId("alta-ok")).toBeVisible();
    await web.getByRole("link", { name: /Demostración/ }).click();
    await web.getByRole("button", { name: "Confirmar mi email" }).click();
    await expect(web.getByTestId("alta-lista")).toBeVisible();
    await fits(web);
    await web.close();
    await tab(page, "Segmentos");
    // 6 que se alojaron más Lucía; no se le escribe a la que no aceptó ni a la que se dio de baja.
    await expect(page.getByTestId("cuenta")).toHaveText(
      "Son 7. Se les puede escribir a 5.",
    );
  });
});
