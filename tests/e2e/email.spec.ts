// Email, los casos que no están en el recorrido: registros del dominio, plantillas, programar y volver
// atrás, frenos del editor y preferencias. Nada sale de verdad ni le pide nada a Claude.
import { expect, test, type Page } from "@playwright/test";
import { seedCampaign, seedStay } from "../helpers/email";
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
let h: WebHotel;
let user: TestUser;
let sendId: string;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  const guest = await seedStay(admin, h, { n: 1 });
  sendId = (await seedCampaign(admin, h, guest)).sendId;
  user = await createAgencyAdmin(admin);
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [user]);
  await deleteWebHotel(admin, h);
});

const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);

test("el editor frena descuentos, guarda plantillas y programa", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await loginAs(page, user);
  await pickProperty(page, h.name);
  await page.goto("/email");
  await page.getByLabel("Nombre", { exact: true }).fill(`Prueba ${h.run}`);
  await page.getByRole("button", { name: "Crear campaña" }).click();
  await page.getByLabel("Asunto", { exact: true }).fill("20% off en marzo");
  await expect(page.getByTestId("faltantes")).toContainText(
    "El precio no se toca",
  );
  await page.getByRole("button", { name: "Enviar campaña" }).click();
  await expect(page.getByTestId("enviar-error")).toHaveText(
    "Elegí a quién le llega.",
  );
  await page.getByLabel("A quién le llega").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Enviar campaña" }).click();
  await page.getByRole("button", { name: "Sí, confirmar" }).click();
  await expect(page.getByTestId("enviar-error")).toBeVisible();

  // Un contenido que se puede mandar: un texto y un botón.
  await page.getByLabel("Asunto", { exact: true }).fill("Marzo en las sierras");
  const sacar = page.getByRole("button", { name: "Sacar bloque 1" });
  while (await sacar.count()) await sacar.click();
  await page.getByRole("button", { name: "Texto", exact: true }).click();
  await page
    .getByLabel("Texto del bloque 1")
    .fill("Hola {{nombre}}, marzo está ideal para volver.");
  await page
    .getByRole("button", { name: "Botón de WhatsApp", exact: true })
    .click();
  await expect(page.getByTestId("faltantes")).toHaveCount(0);
  await page.getByLabel("Guardar como plantilla").fill(`Corta ${h.run}`);
  await page.getByRole("button", { name: "Guardar plantilla" }).click();
  await expect(page.getByTestId("plantilla-ok")).toBeVisible();

  await page.getByLabel("En otro momento").check();
  await page.getByLabel("Día y hora").fill(`${h.day(5)}T11:00`);
  await page.getByRole("button", { name: "Programar envío" }).click();
  await page.getByRole("button", { name: "Sí, confirmar" }).click();
  await expect(page.getByText("Programada", { exact: true })).toBeVisible();
  await expect(page.getByTestId("m-enviados")).toContainText("0");
  await fits(page);
  await page.getByRole("button", { name: "Volver a borrador" }).click();
  await expect(page.getByLabel("Asunto", { exact: true })).toHaveValue(
    "Marzo en las sierras",
  );

  await page.goto("/email/plantillas");
  const row = page
    .getByTestId("plantilla")
    .filter({ hasText: `Corta ${h.run}` });
  await expect(row).toContainText("Texto, Botón de WhatsApp");
  await fits(page);
  await row.getByRole("link", { name: "Usar" }).click();
  await expect(page.getByLabel("Empezar desde")).toHaveValue(/[0-9a-f-]{36}/);
});

test("los registros del dominio se copian y entran en pantalla", async ({
  page,
}) => {
  await admin
    .from("properties")
    .update({ is_demo: false })
    .eq("id", h.propertyId)
    .throwOnError();
  await admin
    .from("email_domains")
    .upsert(
      {
        org_id: h.orgId,
        property_id: h.propertyId,
        domain: `mail-${h.run}.example.test`,
        from_name: "Cabañas",
        from_email: `hola@mail-${h.run}.example.test`,
        resend_domain_id: "simulado-prueba",
        records: [
          {
            record: "DKIM",
            type: "TXT",
            name: "resend._domainkey.mail",
            value: `p=${"M".repeat(216)}`,
            ok: false,
          },
        ],
      },
      { onConflict: "property_id,domain" },
    )
    .throwOnError();
  try {
    await loginAs(page, user);
    await pickProperty(page, h.name);
    await page.goto("/email/ajustes");
    await expect(page.getByTestId("dominio")).toContainText("Falta verificar");
    await expect(page.getByTestId("registros-ejemplo")).toBeVisible();
    await expect(page.getByTestId("registro-dns")).toHaveCount(1);
    await fits(page);
  } finally {
    await admin
      .from("properties")
      .update({ is_demo: true })
      .eq("id", h.propertyId)
      .throwOnError();
  }
});

test("el huésped elige temas y frecuencia, y abrir el link no lo da de baja", async ({
  page,
}) => {
  await page.goto(`/e/${sendId}`);
  await page.getByLabel("Como mucho uno por mes").check();
  await page.getByRole("checkbox").first().uncheck();
  await page.getByRole("button", { name: "Guardar preferencias" }).click();
  await expect(page.getByTestId("preferencias-ok")).toBeVisible();
  await page.goto(`/e/${sendId}`);
  await expect(page.getByLabel("Como mucho uno por mes")).toBeChecked();
  await expect(page.getByRole("checkbox").first()).not.toBeChecked();
  await expect(
    page.getByRole("button", { name: "Darme de baja" }),
  ).toBeVisible();
  await fits(page);
});
