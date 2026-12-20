// La web de reservas como la usa un huésped, en celular y en compu: reservar y pagar la seña, fecha
// guardada 15 minutos, fecha que se ocupa cuando ya venció, pago rechazado, reserva sin terminar, inglés, marco en la web del
// hotel y velocidad con conexión 4G. Usa un alojamiento propio y lo borra al final.
import { expect, test, type Page } from "@playwright/test";
import { createReservation } from "@/domain/pms/inventory";
import { deleteTestUsers } from "../helpers/supabase";
import {
  adminClient,
  createAgencyAdmin,
  loginAs,
  pickProperty,
} from "./helpers";
import {
  createWebHotel,
  createWebQuote,
  deleteWebHotel,
  expireHold,
  type WebHotel,
} from "../helpers/web-hotel";

test.use({ actionTimeout: 20_000 });

const admin = adminClient();
let h: WebHotel;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
});
test.afterAll(() => deleteWebHotel(admin, h));

async function search(page: Page, from: number) {
  await page.getByLabel("Llegada").fill(h.day(from));
  await page.getByLabel("Salida").fill(h.day(from + 2));
  await page.getByRole("button", { name: "Ver disponibilidad" }).click();
}

async function fillGuest(page: Page, name: string) {
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Apellido").fill("Prueba");
  await page
    .getByLabel("Email", { exact: true })
    .fill(`${name.toLowerCase()}-${h.run}@example.com`);
  // Un teléfono por persona: con el mismo, el sistema las junta en una sola ficha.
  const digits = [...name].reduce(
    (n, c) => (n * 31 + c.charCodeAt(0)) % 9000,
    7,
  );
  await page.getByLabel("Teléfono").fill(`+54 9 351 555 ${1000 + digits}`);
}

const noOverflow = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);

test("reserva desde el anuncio hasta la confirmación en el calendario", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const from = info.project.name === "celular" ? 5 : 8;
  const name = info.project.name === "celular" ? "Celu" : "Compu";
  await page.goto(
    `/r/${h.slug}?utm_source=instagram&utm_campaign=verano&fbclid=abc123`,
  );
  await expect(page.getByTestId("benefit")).toContainText("desayuno para dos");
  await search(page, from);
  const card = page.getByTestId("unit-type");
  await expect(card.getByTestId("total")).toContainText("200.000");
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath("1-opciones.png"),
    fullPage: true,
  });
  await card.getByRole("link", { name: /Elegir/ }).click();

  // Los permisos de marketing nunca vienen marcados.
  for (const box of await page.getByRole("checkbox").all())
    await expect(box).not.toBeChecked();
  await page.getByLabel(/Desayuno serrano/).selectOption("2");
  await page.getByLabel(/Vino de bienvenida/).selectOption("1");
  const depositNow = page.getByTestId("deposit-now");
  const summary = page.getByTestId("summary");
  // 30% del alojamiento (60.000) más los desayunos enteros (28.000). El vino se paga en el hotel: suma al total y no a la seña.
  await expect(depositNow).toContainText("88.000");
  await expect(summary).toContainText("248.000");
  await expect(summary).toContainText("160.000");
  await fillGuest(page, name);
  // Un teléfono mal escrito se explica y no borra lo que ya cargó.
  await page.getByLabel("Teléfono").fill("12");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByTestId("guest-form").getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Apellido")).toHaveValue("Prueba");
  await expect(page.getByLabel(/Desayuno serrano/)).toHaveValue("2");
  await expect(depositNow).toContainText("88.000");
  await page.getByLabel("Teléfono").fill("+54 9 351 555 1234");
  // El permiso para anuncios nunca viene marcado (día 14).
  const ads = page.getByLabel(/me muestre sus anuncios/);
  await expect(ads).not.toBeChecked();
  await ads.check();
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath("2-datos.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Continuar" }).click();

  await expect(page.getByTestId("pay")).toBeVisible();
  const { data: guestRow } = await admin
    .from("guests")
    .select("id, consents(kind, granted)")
    .eq("org_id", h.orgId)
    .eq("email", `${name.toLowerCase()}-${h.run}@example.com`)
    .single();
  expect(guestRow?.consents).toContainEqual({ kind: "retargeting", granted: true });
  await expect(summary).toContainText("248.000");
  await expect(summary).toContainText("160.000");
  await expect(summary).toContainText("se paga en el alojamiento");
  await expect(page.getByTestId("simulate-deposit")).toContainText("88.000");
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath("3-pago.png"),
    fullPage: true,
  });
  await page.getByTestId("simulate-deposit").click();
  await expect(page.getByTestId("confirmed")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("4-confirmada.png"),
    fullPage: true,
  });

  const quoteId = page.url().match(/reserva\/([0-9a-f-]{36})/)![1]!;
  const { data: r } = await admin
    .from("reservations")
    .select(
      "status, channel, check_in, total_cents, paid_cents, reservation_units(id)",
    )
    .eq("quote_id", quoteId)
    .single();
  expect(r).toMatchObject({
    status: "confirmed",
    channel: "direct_web",
    check_in: h.day(from),
    total_cents: 248_000_00,
    paid_cents: 88_000_00,
  });
  expect(r!.reservation_units).toHaveLength(1);
  const { data: q } = await admin
    .from("quotes")
    .select("attribution")
    .eq("id", quoteId)
    .single();
  expect(q!.attribution).toMatchObject({
    utm: { utm_source: "instagram", utm_campaign: "verano" },
    click_ids: { fbclid: "abc123" },
  });
});

test("guarda la fecha 15 minutos: nadie más la ve libre, se libera sola y se puede volver a guardar", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(150_000);
  const from = info.project.name === "celular" ? 60 : 64;
  const name = info.project.name === "celular" ? "Guardacelu" : "Guardacompu";
  await page.goto(`/r/${h.slug}`);
  await search(page, from);
  await page.getByRole("link", { name: /Elegir/ }).click();
  await fillGuest(page, name);
  await page.getByRole("button", { name: "Continuar" }).click();
  const timer = page.getByRole("timer");
  await expect(timer).toHaveText(/^(15:00|14:\d\d)$/);
  const first = await timer.textContent();
  await expect(timer).not.toHaveText(first!);
  await expect(page.getByTestId("pay")).toContainText("la fecha se libera");
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath("fecha-guardada.png"),
    fullPage: true,
  });
  const payUrl = page.url();
  const quoteId = payUrl.match(/reserva\/([0-9a-f-]{36})/)![1]!;
  const dates = `/r/${h.slug}?in=${h.day(from)}&out=${h.day(from + 2)}&adults=2`;

  // Otra persona no la encuentra libre.
  const other = await browser.newContext({ viewport: page.viewportSize() });
  const visitor = await other.newPage();
  await visitor.goto(new URL(dates, payUrl).href);
  await expect(visitor.getByTestId("no-room")).toBeVisible();
  await other.close();
  // A quien la tiene guardada no le figura ocupada si vuelve atrás, y puede corregir y seguir.
  await page.goto(dates);
  await page.getByRole("link", { name: /Elegir/ }).click();
  await fillGuest(page, name);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByTestId("pay")).toBeVisible();
  const again = page.url().match(/reserva\/([0-9a-f-]{36})/)![1]!;
  expect(again).not.toBe(quoteId);

  // El hotel lo ve en el panel: en las reservas web y en el calendario.
  const admin1 = await createAgencyAdmin(admin);
  const panel = await browser.newContext({ viewport: page.viewportSize() });
  try {
    const staff = await panel.newPage();
    await loginAs(staff, admin1);
    await pickProperty(staff, h.name);
    const open = staff.getByRole("button", { name: "Abrir menú" });
    if (await open.isVisible()) await open.click();
    await staff
      .getByRole("link", { name: "Reservas web", exact: true })
      .click();
    await expect(
      staff
        .getByTestId("web-booking")
        .filter({ hasText: name })
        .getByTestId("hold-until"),
    ).toHaveCount(1, { timeout: 20_000 });
    await staff.goto(
      new URL(`/calendario?desde=${h.day(from - 1)}&dias=7`, payUrl).href,
    );
    await staff
      .getByRole("button", { name: /^Pagando en la web en Arroyo 1/ })
      .click();
    await expect(staff.getByTestId("block-detail")).toContainText(
      "se libera sola",
    );
    await staff.screenshot({ path: info.outputPath("calendario.png") });
  } finally {
    await panel.close();
    await deleteTestUsers(admin, [admin1]);
  }

  // Cuando llega a cero la página cambia sola.
  await admin
    .from("inventory_blocks")
    .update({ expires_at: new Date(Date.now() + 12_000).toISOString() })
    .eq("quote_id", again);
  await page.reload();
  await expect(page.getByTestId("hold")).toBeVisible();
  await expect(page.getByTestId("hold-again")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByTestId("simulate-deposit")).toHaveCount(0);
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath("fecha-liberada.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Guardar la fecha 15 minutos" })
    .click();
  await expect(page.getByRole("timer")).toHaveText(/^(15:00|14:\d\d)$/);
  await page.getByTestId("simulate-deposit").click();
  await expect(page.getByTestId("confirmed")).toBeVisible({ timeout: 20_000 });
});

test("si otro se queda con la fecha, lo dice claro y no deja pagar", async ({
  page,
}, info) => {
  const from = info.project.name === "celular" ? 20 : 24;
  const quoteId = await createWebQuote(admin, h, from);
  await page.goto(`/r/${h.slug}/reserva/${quoteId}`);
  await expect(page.getByTestId("pay")).toBeVisible();
  await expireHold(admin, quoteId);
  const taken = await createReservation(
    admin,
    {
      propertyId: h.propertyId,
      unitTypeId: h.typeId,
      checkIn: h.day(from),
      checkOut: h.day(from + 2),
      channel: "direct_phone",
      status: "confirmed",
    },
    { source: "system" },
  );
  expect(taken.ok).toBe(true);
  // Pagó fuera de tiempo, con la página todavía abierta: no hay doble venta y se le explica qué pasa con su plata.
  await page.getByTestId("simulate-deposit").click();
  await expect(page.getByTestId("paid-no-room")).toBeVisible();
  const { count } = await admin
    .from("reservations")
    .select("id", { count: "exact", head: true })
    .eq("quote_id", quoteId);
  expect(count).toBe(0);
  // Y quien todavía no pagó no llega al botón de pago; la búsqueda le ofrece otra fecha.
  await page.goto(
    `/r/${h.slug}?in=${h.day(from)}&out=${h.day(from + 2)}&adults=2`,
  );
  await expect(page.getByTestId("no-room")).toBeVisible();
  await page.getByTestId("alternative").first().click();
  await expect(page.getByTestId("total")).toBeVisible();
});

test("pago rechazado, vencida y enlaces rotos", async ({ page }, info) => {
  const quoteId = await createWebQuote(
    admin,
    h,
    info.project.name === "celular" ? 30 : 33,
  );
  const url = `/r/${h.slug}/reserva/${quoteId}`;
  await page.goto(`${url}?estado=rechazado`);
  await expect(page.getByTestId("pay")).toContainText("no se completó");
  await page.goto(`${url}?estado=aprobado`);
  await expect(page.getByTestId("processing")).toBeVisible();
  // La dirección vieja de la seña lleva a la página del hotel.
  await page.goto(`/r/pago/${quoteId}`);
  await expect(page).toHaveURL(new RegExp(`${url}$`));
  // El link de baja del email sirve aunque la reserva ya haya vencido.
  await admin.from("quotes").update({ status: "expired" }).eq("id", quoteId);
  await page.goto(`${url}?baja=1`);
  await page.getByRole("button", { name: "No quiero recordatorios" }).click();
  await expect(page).toHaveURL(/baja=ok/);
  const { data: f } = await admin
    .from("quote_followups")
    .select("status, cancel_reason")
    .eq("quote_id", quoteId);
  expect(f).toEqual([{ status: "cancelled", cancel_reason: "opted_out" }]);
  await admin
    .from("quotes")
    .update({ valid_until: new Date(Date.now() - 1000).toISOString() })
    .eq("id", quoteId);
  await page.goto(url);
  await expect(page.getByTestId("expired")).toBeVisible();
  for (const bad of [
    "/r/no-existe",
    `/r/${h.slug}/reserva/${crypto.randomUUID()}`,
    `/r/${h.slug}/reserva/hola`,
  ])
    expect((await page.goto(bad))!.status(), bad).toBe(404);
});

test("en inglés y portugués, con los textos del hotel traducidos", async ({
  page,
}) => {
  await page.goto(`/r/${h.slug}?in=${h.day(40)}&out=${h.day(42)}&adults=2`);
  await page.getByRole("link", { name: "English" }).click();
  await expect(page.getByTestId("unit-type")).toContainText("Arroyo Cabin");
  await expect(page.getByTestId("benefit")).toContainText("breakfast for two");
  await expect(page.getByTestId("total")).toContainText("ARS");
  await page.getByRole("link", { name: /Arroyo Cabin/ }).click();
  await expect(page.getByLabel("First name")).toBeVisible();
  await page.getByRole("link", { name: "Português" }).click();
  await expect(page.getByTestId("summary")).toContainText("Cabana Arroyo");
  await noOverflow(page);
});

test("adentro de la web del hotel: se acomoda el alto y sale de ahí para dejar los datos", async ({
  page,
  context,
  baseURL,
}) => {
  // Chrome pide permiso para que una web pública cargue algo de esta compu: en la publicada no aplica.
  if (!process.env.E2E_BASE_URL)
    await context.grantPermissions(["local-network-access"]);
  await page.route("https://hotel.example/**", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<!doctype html><meta name="viewport" content="width=device-width"><h1>Mi hotel</h1>
        <div data-fhos-reservas="${h.slug}"></div><script src="${baseURL}/reservas.js" async></script>`,
    }),
  );
  await page.goto(`https://hotel.example/?in=1&utm_campaign=invierno`);
  const frame = page.frameLocator("iframe");
  await frame.getByLabel("Llegada").fill(h.day(45));
  await frame.getByLabel("Salida").fill(h.day(47));
  await frame.getByRole("button", { name: "Ver disponibilidad" }).click();
  await expect(frame.getByTestId("total")).toBeVisible();
  await expect
    .poll(async () => (await page.locator("iframe").boundingBox())!.height)
    .toBeGreaterThan(500);
  await frame.getByRole("link", { name: /Elegir/ }).click();
  await expect(page).toHaveURL(
    new RegExp(`/r/${h.slug}/datos.*utm_campaign=invierno`),
  );
  await expect(page.getByTestId("guest-form")).toBeVisible();
});

test("se ve en menos de 2 segundos con 4G", async ({ page, context }, info) => {
  // Solo dice algo contra la app publicada: el servidor de desarrollo compila en cada pedido.
  const limit = process.env.E2E_BASE_URL ? 2000 : 20_000;
  const url = `/r/${h.slug}?in=${h.day(50)}&out=${h.day(52)}&adults=2`;
  await page.goto(url);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.clearBrowserCache");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 60,
    downloadThroughput: (9 * 1024 * 1024) / 8,
    uploadThroughput: (4 * 1024 * 1024) / 8,
  });
  await page.goto(url);
  await expect(page.getByTestId("total")).toBeVisible();
  const lcp = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        let last = 0;
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) last = e.startTime;
        }).observe({ type: "largest-contentful-paint", buffered: true });
        setTimeout(() => done(last), 1500);
      }),
  );
  info.annotations.push({
    type: "velocidad",
    description: `${Math.round(lcp)} ms`,
  });
  console.log(`velocidad ${info.project.name}: ${Math.round(lcp)} ms`);
  expect(lcp).toBeGreaterThan(0);
  expect(lcp).toBeLessThan(limit);
});

test("en un celular lento no se pierden las fechas escritas antes de que cargue todo", async ({
  page,
}) => {
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/_next/static/**/*.js*", async (r) => {
    await gate;
    await r.continue();
  });
  await page.goto(`/r/${h.slug}`, { waitUntil: "commit" });
  await page.getByLabel("Llegada").fill(h.day(55));
  await page.getByLabel("Salida").fill(h.day(57));
  await page.getByLabel("Chicos").selectOption("1");
  release();
  // Cuando la página termina de activarse aparece la edad del chico que ya había elegido.
  await expect(page.getByLabel(/Edad/)).toBeVisible();
  await expect(page.getByLabel("Llegada")).toHaveValue(h.day(55));
  await expect(page.getByLabel("Salida")).toHaveValue(h.day(57));
  await page.getByRole("button", { name: "Ver disponibilidad" }).click();
  await expect(page.getByTestId("total")).toBeVisible();
});
