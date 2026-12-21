// Los pasos de prueba del día 14, tal como se los pasamos a Matías en PROGRESS.md: solo con el menú y
// los botones por el nombre que se lee en pantalla. Usa un alojamiento de demostración propio y lo
// borra al final: los envíos son simulados.
// En la app publicada: E2E_BASE_URL=https://full-house-os.vercel.app npm run e2e -- recorrido-dia-14
import { expect, test, type Page } from "@playwright/test";
import { reactivationFor } from "@/domain/contact/gaps";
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
const CAMPAIGN = "Reservá tu verano";

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  // Como en la demo: ex huéspedes de verano con permiso de email y una campaña ya enviada.
  for (const n of [1, 2, 3]) await seedStay(admin, h, { n, month: 1 });
  const { data: seg } = await admin
    .from("segments")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      name: "Vinieron en verano",
      definition: { reglas: [{ campo: "season", valor: "summer" }] },
    })
    .select("id")
    .single()
    .throwOnError();
  const blocks = reactivationFor(12, { name: h.name }).blocks;
  await admin
    .from("email_campaigns")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      name: CAMPAIGN,
      subject: "Tu verano en las sierras",
      preview_text: "Tenemos lugar.",
      topic: "offers",
      segment_id: seg!.id,
      content: { blocks },
      status: "sent",
      sent_at: new Date(Date.now() - 40 * 86_400_000).toISOString(),
      is_demo: true,
    })
    .throwOnError();
  matias = await createAgencyAdmin(admin);
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [matias]);
  await deleteWebHotel(admin, h);
});

async function menu(page: Page, name: string, title = name) {
  const open = page.getByRole("button", { name: "Abrir menú" });
  if (await open.isVisible()) await open.click();
  await page.getByRole("link", { name, exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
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
const day = (n: number) =>
  new Date(Date.now() - 3 * 3_600_000 + n * 86_400_000)
    .toISOString()
    .slice(0, 10);

test("los pasos del día 14", async ({ page }, info) => {
  test.setTimeout(840_000);
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  await loginAs(page, matias);
  await pickProperty(page, h.name);

  await test.step("1. prender el modo acelerado", async () => {
    await menu(page, "Contacto y viaje");
    await tab(page, "Viajes", "Viajes del huésped");
    await expect(page.getByLabel("Un día dura")).toHaveValue("1");
    await page.getByRole("button", { name: "Prender modo acelerado" }).click();
    await expect(page.getByTestId("acelerado-prendido")).toContainText(
      "1 minuto",
    );
  });

  await test.step("2. una reserva que llega en 3 días", async () => {
    await menu(page, "Reservas");
    await page
      .getByRole("link", { name: "Nueva reserva", exact: true })
      .click();
    await page
      .getByPlaceholder("Nombre, teléfono o email")
      .fill("Prueba Viaje");
    await page.getByRole("button", { name: "Cargar como nuevo" }).click();
    await page
      .getByLabel("Email", { exact: true })
      .fill(`viaje-${h.run}@example.com`);
    await page.getByLabel("Llegada").fill(day(3));
    await page.getByLabel("Salida").fill(day(5));
    await page.getByLabel("Tipo de unidad").selectOption({ index: 0 });
    await page
      .getByLabel("Unidad", { exact: true })
      .selectOption({ label: "Arroyo 1" });
    await page.getByLabel(/^Total/).fill("150.000");
    await page
      .getByLabel("Estado")
      .selectOption("Confirmada (seña o garantía)");
    await page.getByRole("button", { name: "Crear reserva" }).click();
    await expect(
      page.getByRole("link", { name: "Cuenta y check-in", exact: true }),
    ).toBeVisible();
  });

  await test.step("3. mirar la secuencia en orden", async () => {
    await menu(page, "Contacto y viaje");
    await tab(page, "Viajes", "Viajes del huésped");
    const run = page.getByTestId("corrida").filter({ hasText: "Prueba Viaje" });
    await expect(run.getByTestId("paso-confirmacion")).toContainText(
      "Enviado",
      { timeout: 60_000 },
    );
    // Con un día por minuto, la salida (en 5 días, 18 h del día antes) llega en menos de 6 minutos.
    await expect(run.getByTestId("paso-pre_salida")).toBeVisible({
      timeout: 420_000,
    });
    await expect(run).toContainText("Terminado", { timeout: 300_000 });
    const steps = await run
      .locator("[data-testid^=paso-]")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    expect(steps).toEqual([
      "paso-confirmacion",
      "paso-checkin_online",
      "paso-oferta_previa",
      "paso-pre_llegada",
      "paso-bienvenida",
      "paso-pulso",
      "paso-pre_salida",
      "paso-encuesta",
      "paso-resena",
    ]);
    // Cargada desde el panel no tiene permiso de marketing: la oferta se saltea con su motivo.
    await expect(run.getByTestId("paso-oferta_previa")).toContainText(
      "Salteado",
    );
    await fits(page);
    await shot("viaje");
    await page
      .getByLabel("Un día dura")
      .selectOption("Apagar el modo acelerado");
    await page.getByRole("button", { name: "Cambiar" }).click();
    await expect(page.getByTestId("acelerado-apagado")).toBeVisible();
  });

  await test.step("4. la ficha del huésped muestra el viaje", async () => {
    await menu(page, "Huéspedes");
    await page
      .getByRole("link", { name: /Prueba Viaje/ })
      .first()
      .click();
    await expect(
      page.getByText("Mensaje del viaje enviado").first(),
    ).toBeVisible();
  });

  await test.step("5. leer las plantillas y mandarlas a Meta", async () => {
    await menu(page, "Contacto y viaje");
    await tab(page, "Plantillas", "Plantillas de WhatsApp");
    await expect(page.getByTestId("plantilla-checkin_online")).toContainText(
      "Servicio",
    );
    await page
      .getByRole("button", { name: /Mandar \d+ plantillas a Meta/ })
      .click();
    await expect(page.getByTestId("mandar-plantillas")).toContainText(
      "simulado",
    );
    await shot("plantillas");
  });

  await test.step("6. objetivos de ocupación y cuántos días mirar", async () => {
    await tab(page, "Reglas", "Reglas de contacto");
    await expect(
      page.getByLabel("Ocupación objetivo, días de semana (%)"),
    ).toHaveValue("70");
    await expect(
      page.getByLabel("Ocupación objetivo, fin de semana (%)"),
    ).toHaveValue("70");
    await expect(
      page.getByLabel("Fechas flojas: mirar los próximos (días)"),
    ).toHaveValue("30");
    await page.getByLabel("Ocupación objetivo, fin de semana (%)").fill("85");
    await page.getByRole("button", { name: "Guardar reglas" }).click();
    await expect(page.getByTestId("guardar-reglas")).toContainText("Guardado.");
  });

  await test.step("7. fechas flojas: aprobar la campaña", async () => {
    await tab(page, "Fechas flojas");
    await expect(
      page.getByText(/el fin de semana por debajo del 85%/),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Buscar fechas flojas ahora" })
      .click();
    await expect(page.getByTestId("buscar-fechas")).toContainText(
      "fechas flojas nuevas",
    );
    const first = page.getByTestId("propuesta").first();
    await expect(first).toContainText("Vinieron en verano y no tienen reserva");
    await expect(first.getByTestId("ocupacion")).toContainText(
      "Fin de semana:",
    );
    await expect(first.getByTestId("ocupacion")).toContainText("de 85%");
    await fits(page);
    await shot("fechas-flojas");
    await first.getByRole("button", { name: "Aprobar y mandar" }).click();
    await expect(page.getByTestId("decididas")).toContainText("Aprobada", {
      timeout: 30_000,
    });
  });

  await test.step("8. dos campañas más el mismo día: no sale ninguna", async () => {
    for (let i = 0; i < 2; i++) {
      await menu(page, "Email");
      await page.getByRole("link", { name: CAMPAIGN }).first().click();
      await page.getByRole("button", { name: "Hacer una copia" }).click();
      await page.getByRole("button", { name: "Enviar campaña" }).click();
      await page.getByRole("button", { name: "Sí, confirmar" }).click();
      await expect(page.getByTestId("m-enviados")).toContainText("0", {
        timeout: 30_000,
      });
      await expect(page.getByTestId("rechazos")).toContainText(
        "Ya recibió un mensaje de marketing esta semana",
      );
    }
    await menu(page, "Contacto y viaje");
    await expect(page.getByTestId("motivos")).toContainText(
      "Ya recibió un mensaje de marketing esta semana",
    );
    await fits(page);
    await shot("resumen");
  });
});
