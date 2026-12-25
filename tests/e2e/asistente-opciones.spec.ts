// Asistente: las opciones de cómo escribe, cotiza, frena y hace seguimiento se guardan y se vuelven
// a leer; un dato mal cargado se explica sin perder lo escrito; y "Probar como huésped" está al
// lado (compu) o en pantalla completa (celular). No usa Claude: el tope de gasto está en cero.
import { expect, test } from "@playwright/test";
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
  user = await createAgencyAdmin(admin);
  await admin
    .from("budgets")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      kind: "ai",
      monthly_limit_cents: 0,
    })
    .throwOnError();
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [user]);
  await deleteWebHotel(admin, h);
});

test("las opciones se guardan y se prueban al lado", async ({ page }, info) => {
  test.setTimeout(180_000);
  const phone = info.project.name === "celular";
  await loginAs(page, user);
  await pickProperty(page, h.name);
  await page.goto("/asistente");
  const form = page.getByTestId("bot-settings");
  const save = form.getByRole("button", { name: "Guardar" });
  const status = form.getByRole("status");
  const open = (id: string) => form.getByTestId(id).locator("summary").click();

  await open("options-style");
  await expect(form.getByLabel("Pautas de comunicación")).toHaveValue(
    /Trato cercano/,
  );
  await expect(form.getByLabel("Largo máximo por turno")).toHaveValue("60");
  await form.getByLabel("Largo máximo por turno").fill("45");
  await form.getByLabel("Respuesta reducida").check();
  await open("options-quote");
  await form.getByLabel("Cómo escribe el precio").selectOption({
    label: "Total y valor por noche",
  });
  await form.getByLabel("Qué incluye el precio").fill("ropa blanca y wifi");
  await form
    .getByLabel("Mensaje fijo después de cotizar")
    .fill("El saldo se paga al llegar.");
  await form.getByLabel("ofrecer la fecha más cercana").uncheck();
  await open("options-hotel");
  await expect(form.getByLabel("Tratar de usted")).toHaveCount(0);
  await expect(
    form.getByLabel("Si dicen que en Booking está más barato"),
  ).toHaveValue("benefit");
  await form.getByLabel("Edad mínima para alojarse").fill("15");
  await form.getByLabel("Ríos y balnearios").fill("Balneario a 5 km");
  await form.getByLabel("Quién recibe al huésped").fill("Marta");
  await form.getByLabel("Preguntar si necesita factura").check();
  await open("options-pause");
  await form.getByLabel("Freno cuando").fill("Casamientos\nEventos");
  await form.getByLabel("Frenar en estadías de más").fill("10");
  await form.getByLabel("Temporada baja desde").fill("31/02");
  await save.click();
  await expect(status).toContainText("día y mes");
  // El error no borra lo que ya estaba escrito.
  await expect(form.getByLabel("Freno cuando")).toHaveValue(
    "Casamientos\nEventos",
  );
  await form.getByLabel("Temporada baja desde").fill("1/4");
  await open("options-followups");
  await form.getByLabel("Para hoy: primer seguimiento, en horas").fill("2");
  await save.click();
  await expect(status).toHaveText("Guardado.");
  const width = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(width).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-asistente-opciones.png`,
    fullPage: true,
  });

  const { data } = await admin
    .from("properties")
    .select("bot:settings->bot")
    .eq("id", h.propertyId)
    .single()
    .throwOnError();
  expect(data!.bot).toMatchObject({
    max_words: 45,
    brief: true,
    guidelines: "",
    offer_nearest: false,
    stop_when: ["Casamientos", "Eventos"],
    quoting: {
      price_format: "total_and_night",
      includes: "ropa blanca y wifi",
    },
    hotel: {
      min_guest_age: 15,
      zone_rivers: "Balneario a 5 km",
      contact: "Marta",
      ask_invoice: true,
      booking_rule: "benefit",
      zone_road: "",
    },
    auto_pause: { max_nights: 10 },
    pause: { season_from: "04-01" },
    followups: { today: { first: 2, second: 6 } },
  });

  // Precio según el medio de pago: se guarda, se vuelve a leer y se borra vaciándolo.
  const prices = page.getByTestId("payment-prices");
  await prices.getByLabel("Efectivo (%)").fill("-10");
  await prices.getByRole("button", { name: "Guardar" }).click();
  await expect(prices.getByRole("status")).toHaveText("Guardado.");
  const rules = async () =>
    (
      await admin
        .from("payment_price_rules")
        .select("method, adjustment_pct")
        .eq("property_id", h.propertyId)
        .throwOnError()
    ).data;
  expect(await rules()).toEqual([{ method: "cash", adjustment_pct: -10 }]);
  await page.reload();
  await expect(prices.getByLabel("Efectivo (%)")).toHaveValue("-10");
  await prices.getByLabel("Efectivo (%)").fill("");
  await prices.getByRole("button", { name: "Guardar" }).click();
  await expect(prices.getByRole("status")).toHaveText("Guardado.");
  await expect.poll(rules).toEqual([]);

  // Al volver a entrar están como quedaron, y un número fuera de rango en un grupo cerrado lo abre.
  await page.reload();
  await open("options-style");
  await expect(form.getByLabel("Largo máximo por turno")).toHaveValue("45");
  await form.getByLabel("Largo máximo por turno").fill("500");
  await open("options-style");
  await save.click();
  await expect(form.getByLabel("Largo máximo por turno")).toBeVisible();
  await form.getByLabel("Largo máximo por turno").fill("45");

  const chat = page.getByTestId("test-chat");
  if (phone) {
    await expect(chat).toBeHidden();
    await page.getByRole("button", { name: "Probar como huésped" }).click();
  }
  await expect(chat).toBeVisible();
  await expect(chat).toBeInViewport({ ratio: phone ? 1 : 0.5 });
  await chat.getByLabel("Mensaje del huésped").fill("Hola, ¿tienen lugar?");
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-asistente-prueba.png`,
  });
  await chat.getByRole("button", { name: "Mandar" }).click();
  await expect(chat.getByRole("alert")).toContainText("tope de gasto de IA");
  // Lo escrito vuelve al campo para reintentar.
  await expect(chat.getByLabel("Mensaje del huésped")).toHaveValue(
    "Hola, ¿tienen lugar?",
  );
  await chat.getByRole("button", { name: "Empezar de nuevo" }).click();
  await expect(chat.getByRole("alert")).toHaveCount(0);
  if (phone) {
    await chat.getByRole("button", { name: "Cerrar la prueba" }).click();
    await expect(chat).toBeHidden();
  }
});
