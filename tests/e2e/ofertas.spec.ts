// Ofertas, en celular y en escritorio: el hotel arma el catálogo, el huésped suma una y la paga, y se ve
// en la cuenta, en Pedidos y en su ficha. Usa un hotel descartable.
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

test.use({ actionTimeout: 15_000 });
const admin = adminClient();
let h: WebHotel;
let s: TestStay;
let boss: TestUser;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  s = await seedInHouse(admin, h, { from: -1, nights: 4 });
  boss = await createAgencyAdmin(admin);
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [boss]);
  await deleteWebHotel(admin, h);
});
const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);

test("del catálogo a la cuenta del huésped", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(240_000);
  await loginAs(page, boss);
  await pickProperty(page, h.name);
  await page.goto("/conserje/ofertas");

  // 1. Plantilla: entran apagadas y sin precio.
  await page.getByText("Arrancar con una plantilla").click();
  await page.getByRole("button", { name: "Cabañas", exact: true }).click();
  const picada = page.locator(
    '[data-testid="offer-row"][data-offer="Tarde de chicos"]',
  );
  await expect(picada).toContainText("Falta el precio");
  await expect(picada).toContainText("Apagada");
  await expect(page.getByTestId("offer-row")).toHaveCount(9);

  // 2. Una oferta propia. Sin precio no se puede activar.
  await page.getByText("Crear una oferta").click();
  const form = page.getByTestId("offer-new");
  await form.getByLabel("Nombre").fill("Picada serrana");
  await form
    .getByLabel("Descripción")
    .fill("Fiambres y quesos de la zona para dos.");
  await form.getByLabel("Durante la estadía").check();
  await form.getByRole("button", { name: "Crear" }).click();
  await expect(form.getByRole("alert")).toContainText("falta el precio");
  await form.getByLabel("Precio").fill("28.000");
  await form.getByLabel("Costo").fill("13.000");
  await form.getByLabel("Cupo por día").fill("3");
  await form.getByRole("button", { name: "Crear" }).click();
  await expect(form.getByRole("status")).toContainText("Oferta creada");
  const row = page.locator(
    '[data-testid="offer-row"][data-offer="Picada serrana"]',
  );
  await expect(row).toContainText("$ 28.000");
  await expect(row).toContainText("te quedan $ 15.000 por venta");
  await row.getByText("Editar").click();
  await row.getByLabel("Foto de Picada serrana").setInputFiles({
    name: "picada.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await expect(row.getByRole("img", { name: "Picada serrana" })).toBeVisible();
  await fits(page);
  await page.screenshot({
    path: info.outputPath("catalogo.png"),
    fullPage: true,
  });

  // 3. El huésped la ve destacada, con el precio, y la suma.
  const phone = await (await browser.newContext(info.project.use)).newPage();
  await phone.goto(`/g/${s.token}`);
  const card = phone.getByTestId("offer-featured");
  await expect(card).toContainText("Picada serrana");
  await expect(card).toContainText("$ 28.000");
  await card.scrollIntoViewIfNeeded();
  await phone.screenshot({
    path: info.outputPath("oferta.png"),
    fullPage: true,
  });
  await card.getByRole("button", { name: "Lo quiero" }).click();
  await card.getByLabel("Cantidad").selectOption("2");
  await card.getByLabel("Horario o aclaración (opcional)").fill("A las 20");
  await card.getByLabel("Pago ahora con Mercado Pago").check();
  await phone.screenshot({
    path: info.outputPath("confirmar.png"),
    fullPage: true,
  });
  await card.getByRole("button", { name: "Confirmar por $ 56.000" }).click();
  const orders = phone.getByTestId("guest-orders");
  await expect(orders).toContainText("Picada serrana x2");
  await expect(phone.getByTestId("offer-featured")).toHaveCount(0);
  await fits(phone);
  // Con Mercado Pago real, acá está el botón que lleva a pagar.
  const simulate = orders.getByRole("button", { name: "Simular el pago" });
  if (await simulate.isVisible()) {
    await simulate.click();
    await expect(orders).toContainText("pagado");
  } else
    await expect(
      orders.getByRole("link", { name: "Pagar con Mercado Pago" }),
    ).toBeVisible();
  await phone.screenshot({
    path: info.outputPath("pedido.png"),
    fullPage: true,
  });

  // 4. Se ve en Pedidos, en la cuenta, en la ficha y como tarea.
  await page.getByRole("link", { name: "Pedidos", exact: true }).click();
  const order = page.getByTestId("order-row");
  await expect(order).toHaveCount(1);
  await expect(order).toContainText("$ 56.000");
  await fits(page);
  await page.screenshot({
    path: info.outputPath("pedidos.png"),
    fullPage: true,
  });
  await page.goto(`/recepcion/${s.reservationId}`);
  await expect(page.getByText("Picada serrana").first()).toBeVisible();
  await page.goto(`/huespedes/${s.guestId}?ver=consumos`);
  await expect(
    page
      .getByText("Picada serrana x2")
      .or(page.getByText("Picada serrana"))
      .first(),
  ).toBeVisible();
  await page.goto("/operaciones");
  await expect(page.getByTestId("request-row")).toContainText(
    "Preparar: Picada serrana x2",
  );
  await expect(page.getByTestId("request-row")).toContainText("A las 20");

  // 5. La oferta quedó contada como mostrada y aceptada.
  await page.goto("/conserje/ofertas");
  await expect(row.getByTestId("offer-stats")).toContainText(
    "Mostrada 1 vez, aceptada 1 (100%)",
  );

  // 6. Anular la saca de la cuenta.
  await page.goto("/conserje/pedidos");
  await order.getByText("Anular", { exact: true }).click();
  await order.getByLabel("Motivo").fill("Se arrepintió");
  await order.getByRole("button", { name: "Anular el pedido" }).click();
  await expect(order).toContainText("Anulado");
  const { data: r } = await admin
    .from("reservations")
    .select("extras_revenue_cents")
    .eq("id", s.reservationId)
    .single();
  expect(r!.extras_revenue_cents).toBe(0);
});

test("antes de llegar, la oferta aparece con el check-in online hecho", async ({
  page,
}) => {
  const { data: u } = await admin
    .from("units")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      unit_type_id: h.typeId,
      name: `Previa ${Date.now()}`,
    })
    .select("id")
    .single()
    .throwOnError();
  const next = await seedInHouse(admin, h, {
    from: 2,
    nights: 2,
    status: "confirmed",
    unitId: u!.id,
  });
  await admin
    .from("guest_registrations")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      reservation_id: next.reservationId,
      first_name: "Paula",
      last_name: "Giménez",
    })
    .throwOnError();
  await page.goto(`/g/${next.token}/checkin`);
  await expect(page.getByTestId("checkin-done")).toBeVisible();
  await expect(page.getByTestId("offer-featured")).toContainText(
    "Desayuno serrano",
  );
  await expect(page.getByTestId("offer-featured")).toContainText("Para el");
  await fits(page);
});
