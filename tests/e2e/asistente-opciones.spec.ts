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

test("las igualaciones se ven con su captura y avisan si se repiten", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const path = `${h.orgId}/${h.propertyId}/captura-${info.project.name}.png`;
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const up = await admin.storage
    .from("media")
    .upload(path, png, { contentType: "image/png", upsert: true });
  if (up.error) throw up.error;
  const rows = [
    { outcome: "matched", booking_cents: 180_000_00 },
    { outcome: "below_limit", booking_cents: 150_000_00 },
  ];
  const convs: string[] = [];
  try {
    for (const r of rows) {
      const { data: conv } = await admin
        .from("conversations")
        .insert({
          org_id: h.orgId,
          property_id: h.propertyId,
          channel: "webchat",
          external_thread_id: `igualar-${info.project.name}-${r.outcome}`,
        })
        .select("id")
        .single()
        .throwOnError();
      convs.push(conv!.id);
      const { data: msg } = await admin
        .from("messages")
        .insert({
          org_id: h.orgId,
          conversation_id: conv!.id,
          direction: "in",
          sender_type: "guest",
          media_type: "image",
          media_path: path,
        })
        .select("id")
        .single()
        .throwOnError();
      await admin
        .from("price_matches")
        .insert({
          ...r,
          org_id: h.orgId,
          property_id: h.propertyId,
          conversation_id: conv!.id,
          message_id: msg!.id,
          unit_type_id: h.typeId,
          check_in: h.day(20),
          check_out: h.day(22),
          currency: "ARS",
          normal_cents: 200_000_00,
          limit_cents: 166_666_67,
        })
        .throwOnError();
    }
    await loginAs(page, user);
    await pickProperty(page, h.name);
    await page.goto("/avisos");
    await expect(
      page.getByText("Booking está más barato que tu precio directo"),
    ).toBeVisible();
    await page.screenshot({
      path: `test-results/capturas/${info.project.name}-aviso-booking.png`,
    });
    await page.getByRole("link", { name: "Ver las capturas" }).click();
    const card = page.getByTestId("price-matches");
    await expect(card.getByTestId("price-match")).toHaveCount(2);
    await expect(card).toContainText(/descuento \$\s?20\.000/);
    await expect(card).toContainText(/límite \$\s?166\.666/);
    const href = await card
      .getByRole("link", { name: "Ver captura" })
      .first()
      .getAttribute("href");
    expect((await page.request.get(href!)).ok()).toBe(true);
    const width = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(width).toBeLessThanOrEqual(1);
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `test-results/capturas/${info.project.name}-igualaciones.png`,
    });
  } finally {
    await admin.from("conversations").delete().in("id", convs);
    await admin.storage.from("media").remove([path]);
  }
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
  await expect(form.getByLabel("Frente a Booking")).toHaveValue("match");
  await form.getByLabel("Comisión que te cobra Booking (%)").fill("175");
  await form.getByLabel("Lo que te cobra Mercado Pago (%)").fill("6,55");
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
  await save.click();
  await expect(status).toContainText("La comisión de Booking va de 0 a 40");
  await form.getByLabel("Comisión que te cobra Booking (%)").fill("17,5");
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
      booking_rule: "match",
      booking_commission_pct: 17.5,
      mp_fee_pct: 6.55,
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
  // Se puede adjuntar una captura, como en WhatsApp.
  await chat.getByTestId("test-image").setInputFiles({
    name: "captura.png",
    mimeType: "image/png",
    buffer: await page.screenshot(),
  });
  await expect(chat.getByAltText("Imagen por mandar")).toBeVisible();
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
  await expect(chat.getByAltText("Imagen por mandar")).toBeVisible();
  await chat.getByRole("button", { name: "Empezar de nuevo" }).click();
  await expect(chat.getByAltText("Imagen por mandar")).toHaveCount(0);
  await expect(chat.getByRole("alert")).toHaveCount(0);
  if (phone) {
    await chat.getByRole("button", { name: "Cerrar la prueba" }).click();
    await expect(chat).toBeHidden();
  }
});
