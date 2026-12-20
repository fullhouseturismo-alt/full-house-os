// Contacto y viaje, día 14: modo acelerado con una reserva que arranca su secuencia sola, plantillas de
// WhatsApp mandadas a Meta (simulado) y fechas flojas propuestas y aprobadas con un toque. Alojamiento
// descartable; ningún huésped recibe nada de verdad.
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

const admin = adminClient();
let h: WebHotel;
let user: TestUser;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  // Un ex huésped de verano con permiso de email: es a quien le llega la campaña de fechas flojas.
  await seedStay(admin, h, { n: 1, month: 1 });
  user = await createAgencyAdmin(admin);
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [user]);
  await deleteWebHotel(admin, h);
});

async function openContact(page: Page, tab: string, heading: string) {
  const open = page.getByRole("button", { name: "Abrir menú" });
  if (await open.isVisible()) await open.click();
  await page
    .getByRole("link", { name: "Contacto y viaje", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Contacto y viaje" }),
  ).toBeVisible();
  await page.getByRole("link", { name: tab, exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: heading }),
  ).toBeVisible();
}
const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);

async function bookIn3Days() {
  const { data: g } = await admin
    .from("guests")
    .insert({
      org_id: h.orgId,
      first_name: "Viajera",
      display_name: "Viajera Prueba",
      email: `viajera-${h.run}@example.com`,
      is_demo: true,
    })
    .select("id")
    .single()
    .throwOnError();
  await admin
    .from("reservations")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      guest_id: g!.id,
      unit_type_id: h.typeId,
      check_in: h.day(3),
      check_out: h.day(5),
      adults: 2,
      status: "confirmed",
      channel: "direct_web",
      total_cents: 150_000_00,
      currency: "ARS",
      is_demo: true,
    })
    .throwOnError();
}

test("modo acelerado: una reserva nueva arranca su viaje", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  await loginAs(page, user);
  await pickProperty(page, h.name);
  await openContact(page, "Viajes", "Viajes del huésped");
  await expect(page.getByTestId("acelerado-apagado")).toBeVisible();
  await expect(page.getByTestId("recorrido-estadia")).toContainText(
    "Check-in online",
  );
  await expect(page.getByTestId("recorrido-estadia")).toContainText(
    "3 días antes de llegar, 11 h",
  );

  await page.getByRole("button", { name: "Prender modo acelerado" }).click();
  await expect(page.getByTestId("guardar-acelerado")).toContainText(
    "Modo acelerado prendido",
  );
  await expect(page.getByTestId("acelerado-prendido")).toContainText(
    "1 minuto",
  );

  await bookIn3Days();
  await page.reload();
  // La pantalla avanza sola: primero la confirmación, después el check-in online (al minuto).
  const run = page.getByTestId("corrida").filter({ hasText: "Viajera Prueba" });
  await expect(run.getByTestId("paso-confirmacion")).toContainText("Enviado", {
    timeout: 60_000,
  });
  await expect(run.getByTestId("paso-confirmacion")).toContainText(
    "Email (simulado)",
  );
  await expect(run).toContainText("Acelerado");
  await fits(page);
  await page.screenshot({
    path: info.outputPath("viajes.png"),
    fullPage: true,
  });

  await page.getByLabel("Un día dura").selectOption("0");
  await page.getByRole("button", { name: "Cambiar" }).click();
  await expect(page.getByTestId("guardar-acelerado")).toContainText(
    "Modo acelerado apagado",
  );
});

test("plantillas de WhatsApp listas para Meta", async ({ page }, info) => {
  test.setTimeout(120_000);
  await loginAs(page, user);
  await pickProperty(page, h.name);
  await openContact(page, "Plantillas", "Plantillas de WhatsApp");
  const t = page.getByTestId("plantilla-reserva_confirmada");
  await expect(t).toContainText("Servicio");
  await expect(t).toContainText("Borrador");
  await expect(t.getByTestId("texto-plantilla")).not.toContainText("{{");
  await expect(page.getByTestId("problemas")).toHaveCount(0);
  await page
    .getByRole("button", { name: /Mandar \d+ plantillas a Meta/ })
    .click();
  await expect(page.getByTestId("mandar-plantillas")).toContainText("simulado");
  await expect(t).toContainText("En revisión de Meta (simulado)");
  await fits(page);
  await page.screenshot({
    path: info.outputPath("plantillas.png"),
    fullPage: true,
  });
});

test("fechas flojas: propone la campaña y se aprueba con un toque", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await loginAs(page, user);
  await pickProperty(page, h.name);
  await openContact(page, "Fechas flojas", "Fechas flojas");
  await page
    .getByRole("button", { name: "Buscar fechas flojas ahora" })
    .click();
  await expect(page.getByTestId("buscar-fechas")).toContainText(
    "fechas flojas nuevas",
  );
  const proposals = page.getByTestId("propuesta");
  await expect(proposals).toHaveCount(2);
  await expect(proposals.first().getByTestId("ocupacion")).toContainText(
    "Fin de semana:",
  );
  await expect(proposals.first().getByTestId("ocupacion")).toContainText(
    "de 70% (floja)",
  );
  await expect(proposals.first()).toContainText(
    "Vinieron en verano y no tienen reserva",
  );
  await expect(proposals.first()).not.toContainText("Escasez real");
  await fits(page);
  await page.screenshot({
    path: info.outputPath("fechas-flojas.png"),
    fullPage: true,
  });

  await proposals
    .first()
    .getByRole("button", { name: "Aprobar y mandar" })
    .click();
  await expect(page.getByTestId("propuesta")).toHaveCount(1, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("decididas")).toContainText("Aprobada");

  await page.getByRole("button", { name: "Descartar" }).click();
  await expect(page.getByTestId("sin-propuestas")).toBeVisible();
  await expect(page.getByTestId("decididas")).toContainText("Descartada");
});
