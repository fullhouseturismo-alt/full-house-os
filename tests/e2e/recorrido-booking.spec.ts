// Los pasos para probar la igualación de precio con Booking, tal como se los pasamos a Matías:
// cargar las comisiones, cotizar en "Probar como huésped" y mandar la captura.
// En un alojamiento descartable: 3 noches a $ 300.000, límite $ 250.000 (Booking 20%, Mercado Pago 4%).
// La segunda prueba usa Claude de verdad: unos 10 centavos de dólar por tamaño de pantalla.
import { format, parseISO } from "date-fns";
import { expect, test, type Page } from "@playwright/test";
import { bookingCapture } from "../helpers/booking-capture";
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

const capture = (total: string) => {
  const day = (n: number) => format(parseISO(h.day(n)), "dd/MM/yyyy");
  return bookingCapture([
    "Booking.com",
    h.name,
    "Cabaña Arroyo",
    `Entrada: ${day(5)}`,
    `Salida: ${day(8)}`,
    "2 adultos",
    `Total ${total} (impuestos incluidos)`,
  ]);
};

/** Entra por el menú y carga las dos comisiones sin guardar: la prueba usa lo que está en pantalla. */
async function openWithFees(page: Page, project: string) {
  await loginAs(page, matias);
  await pickProperty(page, h.name);
  const open = page.getByRole("button", { name: "Abrir menú" });
  if (await open.isVisible()) await open.click();
  await page.getByRole("link", { name: "Asistente", exact: true }).click();
  const form = page.getByTestId("bot-settings");
  await form.getByText("Datos del hotel para vender").click();
  await expect(form.getByLabel("Frente a Booking")).toHaveValue("match");
  await form.getByLabel("Comisión que te cobra Booking (%)").fill("20");
  await form.getByLabel("Lo que te cobra Mercado Pago (%)").fill("4");
  if (project === "celular")
    await page.getByRole("button", { name: "Probar como huésped" }).click();
  return page.getByTestId("test-chat");
}

const attach = async (
  chat: Awaited<ReturnType<typeof openWithFees>>,
  page: Page,
  total: string,
) => {
  const chooser = page.waitForEvent("filechooser");
  await chat.getByRole("button", { name: "Adjuntar imagen" }).click();
  await (
    await chooser
  ).setFiles({
    name: "captura.png",
    mimeType: "image/png",
    buffer: await capture(total),
  });
  await expect(chat.getByAltText("Imagen por mandar")).toBeVisible();
};

test("cargar las comisiones y adjuntar la captura", async ({ page }, info) => {
  test.setTimeout(120_000);
  const chat = await openWithFees(page, info.project.name);
  await attach(chat, page, "$ 260.000");
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-booking-adjunta.png`,
  });
  await chat.getByRole("button", { name: "Quitar imagen" }).click();
  await expect(chat.getByAltText("Imagen por mandar")).toHaveCount(0);
});

test("iguala por encima del límite y deriva por debajo, con IA", async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  const chat = await openWithFees(page, info.project.name);
  const replies = chat.getByTestId("test-reply");
  const send = async (text: string, n: number) => {
    await chat.getByLabel("Mensaje del huésped").fill(text);
    await chat.getByRole("button", { name: "Mandar" }).click();
    await expect(replies).toHaveCount(n, { timeout: 90_000 });
  };
  const opener = `Hola! Precio para 2 adultos del ${h.day(5)} al ${h.day(8)}?`;

  await send(opener, 1);
  await expect(replies.nth(0)).toContainText("300.000");
  await attach(chat, page, "$ 260.000");
  await send("En Booking me sale menos, mirá", 2);
  await expect(replies.nth(1)).toContainText("260.000");
  await expect(replies.nth(1)).not.toContainText("Acá frena");
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-booking-iguala.png`,
  });

  await chat.getByRole("button", { name: "Empezar de nuevo" }).click();
  await send(opener, 1);
  await attach(chat, page, "$ 240.000");
  await send("En Booking me sale menos, mirá", 2);
  await expect(replies.nth(1)).toContainText("Acá frena y avisa al equipo");
  await expect(replies.nth(1)).not.toContainText("250.000");
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-booking-deriva.png`,
  });
});
