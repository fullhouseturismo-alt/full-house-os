// Satisfacción: el mapa de la demo entra en la pantalla y se lee, las reseñas se importan sin repetirse,
// el equipo anota, y la reseña se le ofrece a quien puso 10 y no a quien puso 2.
import { expect, test, type Page } from "@playwright/test";
import { seedInHouse, type TestStay } from "../helpers/stay";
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
const REVIEW = "https://g.page/r/prueba/review";
let h: WebHotel;
let user: TestUser;
let happy: TestStay;
let angry: TestStay;
let early: TestStay;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  user = await createAgencyAdmin(admin);
  happy = await seedInHouse(admin, h, {
    firstName: "Contenta",
    from: -4,
    nights: 1,
  });
  angry = await seedInHouse(admin, h, {
    firstName: "Enojada",
    from: -3,
    nights: 1,
  });
  await admin
    .from("reservations")
    .update({ status: "checked_out" })
    .in("id", [happy.reservationId, angry.reservationId])
    .throwOnError();
  early = await seedInHouse(admin, h, { from: -1, nights: 3 });
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [user]);
  await deleteWebHotel(admin, h);
});

const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);

test("el mapa de la demo", async ({ page }, info) => {
  await loginAs(page, user);
  await pickProperty(page, "Complejo Sierras Demo");
  await page.goto("/satisfaccion");
  await expect(page.getByTestId("demo-note")).toBeVisible();
  for (const id of [
    "nps",
    "pulso",
    "problemas",
    "valorado",
    "mapa-mes",
    "mapa-unidad",
    "mapa-segmento",
    "recorrido",
    "citas-malas",
    "citas-buenas",
  ])
    await expect(page.getByTestId(id), id).toBeVisible();
  await expect(page.getByTestId("nps-value")).toHaveText(/^-?\d+$/);
  await fits(page);
  await page.screenshot({ path: info.outputPath("mapa.png"), fullPage: true });
  await page.getByRole("link", { name: "12 meses" }).click();
  await expect(page.getByRole("link", { name: "12 meses" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await fits(page);
});

test("reseñas, notas y pedido de reseña", async ({ page }, info) => {
  await loginAs(page, user);
  await pickProperty(page, h.name);
  await page.goto("/satisfaccion");
  await expect(
    page.getByText("Todavía no hay respuestas en este período"),
  ).toBeVisible();
  await page.getByRole("link", { name: "Subir reseñas" }).click();

  const settings = page.getByTestId("review-settings");
  await settings
    .getByLabel("Link para dejar la reseña")
    .fill("https://ejemplo.com/x");
  await settings.getByRole("button", { name: "Guardar" }).click();
  await expect(settings).toContainText("Google");
  await settings.getByLabel("Link para dejar la reseña").fill(REVIEW);
  await settings.getByRole("button", { name: "Guardar" }).click();
  await expect(settings).toContainText("Guardado.");

  const csv = {
    name: "resenas.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "fecha,plataforma,puntaje,texto,autor\n03/11/2026,Google,5,Impecable la limpieza,Ana\n40/11/2026,Google,5,x,\n",
    ),
  };
  const form = page.getByTestId("reviews-import");
  for (let i = 0; i < 2; i++) {
    await form.getByLabel("Archivo CSV").setInputFiles(csv);
    await form.getByRole("button", { name: "Subir" }).click();
    await expect(form).toContainText(i ? "ya estaba" : "3");
    await expect(page.getByTestId("review-row")).toHaveCount(1);
  }

  await page
    .getByLabel("Qué dijo el huésped")
    .fill("Le encantó el fogón a la noche");
  await page
    .getByLabel("Unidad (opcional)")
    .selectOption({ label: "Arroyo 1" });
  await page.getByRole("button", { name: "Anotar", exact: true }).click();
  await expect(page.getByTestId("note-row")).toContainText(
    "Le encantó el fogón",
  );
  await fits(page);
  await page.screenshot({
    path: info.outputPath("resenas.png"),
    fullPage: true,
  });
});

test("la encuesta del huésped", async ({ page }, info) => {
  await admin
    .from("properties")
    .update({ settings: { satisfaction: { review_url: REVIEW } } })
    .eq("id", h.propertyId)
    .throwOnError();
  await page.goto(`/g/${early.token}/encuesta`);
  await expect(page.getByTestId("survey-closed")).toBeVisible();
  for (const [stay, score, asks] of [
    [happy, "10", true],
    [angry, "2", false],
  ] as const) {
    await page.goto(`/g/${stay.token}`);
    await page.getByTestId("guest-survey-card").getByRole("link").click();
    await page
      .getByTestId("guest-survey")
      .getByText(score, { exact: true })
      .click();
    await fits(page);
    await page.screenshot({
      path: info.outputPath(`encuesta-${score}.png`),
      fullPage: true,
    });
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(page.getByTestId("survey-done")).toBeVisible();
    const link = page.getByTestId("review-link");
    if (asks) await expect(link).toHaveAttribute("href", REVIEW);
    else await expect(link).toHaveCount(0);
    // Al volver no se puede contestar otra vez.
    await page.reload();
    await expect(page.getByTestId("survey-done")).toBeVisible();
  }
});
