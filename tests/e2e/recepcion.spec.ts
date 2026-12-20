// Día 9 de punta a punta: check-in online desde el celular, check-in en el mostrador, consumo,
// cobro, factura de prueba, check-out, caja con arqueo, cierre diario y limpieza con su usuario.
// Arma un alojamiento propio para no tocar la demo y lo borra al final.
import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { addDays } from "@/domain/booking/stay";
import { cancelReservation, createReservation } from "@/domain/pms/inventory";
import { toLocalDateString } from "@/lib/dates";
import {
  createTestUser,
  deleteTestUsers,
  runId,
  type TestUser,
} from "../helpers/supabase";
import { adminClient, beforeDailyCloseHour, loginAs } from "./helpers";

test.describe.configure({ mode: "serial" });

const admin = adminClient();
const run = runId();
const today = toLocalDateString(new Date());
let owner: TestUser;
let reception: TestUser;
let cleaner: TestUser;
let orgId = "";
let propertyId = "";
let reservationId = "";
let token = "";

async function must<T>(
  p: PromiseLike<{ data: T; error: unknown }>,
): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw error;
  return data as NonNullable<T>;
}

async function shot(page: Page, project: string, name: string) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width, `${name}: la pantalla no se desborda`).toBeLessThanOrEqual(
    (page.viewportSize()?.width ?? 0) + 1,
  );
  await page.screenshot({
    path: `test-results/capturas/${project}-recepcion-${name}.png`,
    fullPage: true,
  });
}

const cents = (text: string | null) =>
  Number((text ?? "").replace(/[^\d]/g, ""));

test.beforeAll(async () => {
  test.setTimeout(120_000);
  orgId = (
    await must(
      admin
        .from("organizations")
        .insert({
          kind: "client",
          name: `E2E recepción ${run}`,
          slug: `e2e-recep-${run}`,
          is_demo: true,
        })
        .select("id")
        .single(),
    )
  ).id;
  propertyId = (
    await must(
      admin
        .from("properties")
        .insert({
          org_id: orgId,
          name: `Cabañas E2E ${run}`,
          slug: `e2e-recep-${run}`,
          is_demo: true,
          settings: {
            reception: { house_rules: "Silencio después de las 23." },
          },
        })
        .select("id")
        .single(),
    )
  ).id;
  const typeId = (
    await must(
      admin
        .from("unit_types")
        .insert({ org_id: orgId, property_id: propertyId, name: "Cabaña" })
        .select("id")
        .single(),
    )
  ).id;
  await must(
    admin
      .from("units")
      .insert(
        ["1", "2"].map((n) => ({
          org_id: orgId,
          property_id: propertyId,
          unit_type_id: typeId,
          name: `Cabaña ${n}`,
          housekeeping_status:
            n === "1" ? ("dirty" as const) : ("clean" as const),
        })),
      )
      .select("id"),
  );
  const units = await must(
    admin
      .from("units")
      .select("id, name")
      .eq("property_id", propertyId)
      .order("name"),
  );
  owner = await createTestUser(admin, "e2e-duenio");
  reception = await createTestUser(admin, "e2e-recepcion");
  cleaner = await createTestUser(admin, "e2e-limpieza");
  await must(
    admin
      .from("memberships")
      .insert([
        { user_id: owner.id, org_id: orgId, role: "owner" },
        { user_id: reception.id, org_id: orgId, role: "reception" },
        {
          user_id: cleaner.id,
          org_id: orgId,
          property_id: propertyId,
          role: "housekeeping",
        },
      ])
      .select("id"),
  );
  const guest = await must(
    admin
      .from("guests")
      .insert({
        org_id: orgId,
        first_name: "Paula",
        last_name: "Prueba",
        display_name: "Paula Prueba",
        is_demo: true,
      })
      .select("id")
      .single(),
  );
  // Llega hoy y se va hoy mismo en el sistema sería imposible: una noche, con salida anticipada.
  const r = await createReservation(
    admin,
    {
      propertyId,
      unitTypeId: typeId,
      unitId: units[0].id,
      checkIn: today,
      checkOut: addDays(today, 1),
      adults: 2,
      children: 0,
      status: "confirmed",
      channel: "direct_phone",
      totalCents: 100_000_00,
      currency: "ARS",
      guestId: guest.id,
    },
    { source: "system" },
  );
  if (!r.ok) throw new Error(JSON.stringify(r));
  const row = await must(
    admin
      .from("reservations")
      .select("id, guest_token, balance_cents")
      .eq("property_id", propertyId)
      .single(),
  );
  reservationId = row.id;
  token = row.guest_token!;
  expect(Number(row.balance_cents)).toBe(100_000_00);
});

test.afterAll(async () => {
  const { data: files } = await admin
    .from("guest_registrations")
    .select("document_photo_path, signature_path")
    .eq("property_id", propertyId);
  const paths = (files ?? [])
    .flatMap((f) => [f.document_photo_path, f.signature_path])
    .filter((p): p is string => !!p);
  if (paths.length) await admin.storage.from("guest-docs").remove(paths);
  await deleteTestUsers(admin, [owner, reception, cleaner]);
  if (orgId) await admin.from("organizations").delete().eq("id", orgId);
});

test("el huésped hace el check-in online sin usuario", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await page.goto(`/g/${token}/checkin`);
  await expect(page.getByTestId("registration-form")).toBeVisible();
  await expect(page.getByText("Silencio después de las 23.")).toBeVisible();
  for (const [i, name, last, dni] of [
    [0, "Paula", "Prueba", "30111222"],
    [1, "Nicolás", "Prueba", "31222333"],
  ] as const) {
    const p = page.getByTestId(`person-${i}`);
    await p.getByLabel("Nombre", { exact: true }).fill(name);
    await p.getByLabel("Apellido", { exact: true }).fill(last);
    await p.getByLabel(/^Número/).fill(dni);
    await p.getByLabel(/^Fecha de nacimiento/).fill("1985-05-10");
  }
  const address = page.getByTestId("person-0").getByLabel(/^Domicilio/);
  if (await address.count()) await address.fill("San Martín 100, Córdoba");
  await page.getByLabel(/Hora estimada/).fill("16:30");
  await page.getByTestId("accept-rules").check();
  await page.getByTestId("registration-submit").click();
  await expect(page.getByTestId("registration-error")).toContainText("firma");
  const pad = page.getByTestId("signature");
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 80, { steps: 5 });
  await page.mouse.move(box.x + 200, box.y + 30, { steps: 5 });
  await page.mouse.up();
  await shot(page, info.project.name, "checkin-online");
  await page.getByTestId("registration-submit").click();
  await expect
    .poll(
      async () =>
        (
          await admin
            .from("guest_registrations")
            .select("id")
            .eq("reservation_id", reservationId)
        ).data?.length,
      { timeout: 30_000 },
    )
    .toBe(2);
  // El documento no queda a la vista en la base ni vuelve a la página.
  const { data: regs } = await admin
    .from("guest_registrations")
    .select("*")
    .eq("reservation_id", reservationId);
  expect(JSON.stringify(regs)).not.toContain("30111222");
  await page.reload();
  expect(await page.content()).not.toContain("30111222");
});

test("con un link inventado no se ve nada", async ({ page, request }) => {
  await page.goto("/g/no-existe-este-link/checkin");
  await expect(page.getByTestId("registration-form")).toHaveCount(0);
  await expect(page.getByText("Paula")).toHaveCount(0);
  for (const path of [
    `/recepcion/${reservationId}`,
    `/recepcion/ficha/exportar?formato=xlsx&desde=${today}&hasta=${today}`,
  ]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBeGreaterThanOrEqual(300);
  }
});

test("reserva sin seña: huésped nuevo desde el buscador, link para mandar y el cobro la confirma", async ({
  page,
  context,
}, info) => {
  test.setTimeout(180_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await loginAs(page, reception);
  const type = await must(
    admin
      .from("unit_types")
      .select("id")
      .eq("property_id", propertyId)
      .single(),
  );
  const unit = await must(
    admin
      .from("units")
      .select("id")
      .eq("property_id", propertyId)
      .eq("name", "Cabaña 2")
      .single(),
  );
  await page.goto(
    `/reservas/nueva?llegada=${today}&tipo=${type.id}&unidad=${unit.id}`,
  );
  await page.getByTestId("guest-search").fill("Zulema Inexistente");
  await page.getByTestId("guest-load-new").click();
  await expect(page.getByTestId("guest-name")).toHaveValue(
    "Zulema Inexistente",
  );
  await shot(page, info.project.name, "cargar-como-nuevo");
  await page.getByTestId("res-check-out").fill(addDays(today, 1));
  await page.getByTestId("res-total").fill("81.000");
  // Con plata cargada el estado pasa solo a Confirmada; sin plata vuelve a Sin seña.
  await page.getByTestId("res-paid").fill("10.000");
  await expect(page.getByTestId("res-status")).toHaveValue("confirmed");
  await page.getByTestId("res-paid").fill("");
  await expect(page.getByTestId("res-status")).toHaveValue("tentative");
  await page.getByTestId("res-submit").click();
  await page.waitForURL(/\/reservas\/[0-9a-f-]{36}/);
  const id = page.url().match(/reservas\/([0-9a-f-]{36})/)![1];

  await page.goto("/recepcion");
  const row = page.getByTestId("desk-in").filter({ hasText: "Zulema" });
  await expect(row).toContainText("Sin seña");
  await row.click();
  await page.waitForURL(`**/recepcion/${id}`);
  await expect(page.getByTestId("stay-status")).toHaveText("Sin seña");
  await page.getByRole("button", { name: "Copiar link de check-in" }).click();
  await expect(
    page.getByRole("button", { name: "Link copiado" }),
  ).toBeVisible();
  const url = await page.getByTestId("checkin-link").getAttribute("data-url");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  await shot(page, info.project.name, "sin-sena");

  const pay = page.getByTestId("payment-form");
  await pay.getByLabel("Medio de pago").selectOption("transfer");
  await pay.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(page.getByTestId("stay-status")).toHaveText("Confirmada", {
    timeout: 20_000,
  });
  await expect(page.getByTestId("checkin-form")).toBeVisible();
  await expect(page.getByTestId("checkin-link")).toBeVisible();
  await shot(page, info.project.name, "confirmada-por-cobro");

  const guest = await context.newPage();
  await guest.goto(new URL(url!).pathname);
  await expect(guest.getByText("Silencio después de las 23.")).toBeVisible();
  await guest.close();
  await cancelReservation(admin, id, "Fin de la prueba", { source: "system" });
});

test("el dueño carga los datos fiscales y abre la caja", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await loginAs(page, owner);
  await page.goto("/caja/facturas");
  await page.getByTestId("fiscal-fold").locator("summary").click();
  const form = page.getByTestId("fiscal-form");
  await form.getByLabel("Razón social").fill("Cabañas de Prueba SRL");
  await form.getByLabel("CUIT").fill("20-11111111-1");
  await form.getByLabel("Punto de venta").fill("3");
  await form.getByRole("button", { name: "Guardar datos fiscales" }).click();
  await expect(page.getByTestId("fiscal-form-error")).toContainText("CUIT");
  await form.getByLabel("CUIT").fill("20-11111111-2");
  await form.getByRole("button", { name: "Guardar datos fiscales" }).click();
  await expect(page.getByTestId("fiscal")).toContainText(
    "Cabañas de Prueba SRL",
    { timeout: 20_000 },
  );
  await shot(page, info.project.name, "facturas");

  await page.goto("/caja");
  await page.getByTestId("open-cash-form").getByRole("textbox").fill("20.000");
  await page.getByRole("button", { name: "Abrir caja" }).click();
  await expect(page.getByTestId("cash-session")).toBeVisible({
    timeout: 20_000,
  });
});

test("recepción: check-in, consumo, cobros, factura y check-out", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  await loginAs(page, reception);
  await page.goto("/recepcion");
  await expect(page.getByTestId("arrivals")).toContainText("Paula Prueba");
  await expect(page.getByTestId("arrivals")).toContainText("Ficha lista");
  await shot(page, info.project.name, "hoy");
  await page.getByTestId("desk-in").click();
  await page.waitForURL(`**/recepcion/${reservationId}`);

  const checkin = page.getByTestId("checkin-form");
  await checkin.getByLabel("Llave o código").fill("Llave 1");
  await checkin.getByRole("button", { name: "Hacer el check-in" }).click();
  await expect(page.getByTestId("checkin-form-error")).toBeVisible({
    timeout: 20_000,
  });
  await checkin.getByLabel("Entregar aunque figure sucia").check();
  await checkin.getByRole("button", { name: "Hacer el check-in" }).click();
  await expect(page.getByTestId("checkout-card")).toBeVisible({
    timeout: 20_000,
  });

  const charge = page.getByTestId("charge");
  await charge.locator("summary").click();
  await charge.getByLabel("Qué").fill("Cerveza artesanal");
  await charge.getByLabel("Cantidad").fill("2");
  await charge.getByLabel("Precio por unidad").fill("5.000");
  await charge.getByRole("button", { name: "Cargar en la cuenta" }).click();
  await expect
    .poll(
      async () => cents(await page.getByTestId("folio-balance").textContent()),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(100_000);
  await expect(page.getByTestId("folio")).toContainText("Cerveza artesanal");
  // Recepción no puede dejar ir a alguien con deuda.
  await expect(page.getByTestId("checkout-card")).toContainText(
    "lo autoriza el dueño",
  );

  const pay = page.getByTestId("payment-form");
  await pay.getByLabel("Monto").fill("60.000");
  await pay.getByLabel("Medio de pago").selectOption("mercadopago");
  await pay.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(pay.getByLabel("Monto")).toHaveValue(/^50\.?000/, {
    timeout: 20_000,
  });
  await pay.getByLabel("Medio de pago").selectOption("cash");
  await pay.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(page.getByTestId("checkout-form")).toBeVisible({
    timeout: 20_000,
  });

  await page.getByTestId("new-invoice").locator("summary").click();
  await page
    .getByTestId("invoice-form")
    .getByRole("button", { name: "Emitir factura" })
    .click();
  await expect(page.getByTestId("invoice-pdf")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByTestId("invoice-row")).toContainText(
    "sin validez fiscal",
  );
  // La cuenta es 100.000 de alojamiento y 10.000 de consumo: se factura todo.
  await expect(page.getByTestId("invoice-row")).toContainText("110.000");
  const pdf = await page.request.get(
    (await page.getByTestId("invoice-pdf").getAttribute("href"))!,
  );
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  writeFileSync("test-results/capturas/factura.pdf", await pdf.body());
  expect((await PDFDocument.load(await pdf.body())).getPageCount()).toBe(1);
  // La nota de crédito es cosa del dueño o encargado.
  await expect(page.getByTestId("credit-note")).toHaveCount(0);
  await shot(page, info.project.name, "estadia");

  await page.getByRole("button", { name: "Hacer el check-out" }).click();
  await page.getByRole("button", { name: "Sí, confirmar" }).click();
  await expect(page.getByTestId("stay-status")).toContainText("Se fue", {
    timeout: 20_000,
  });
  const r = await must(
    admin
      .from("reservations")
      .select("status, balance_cents")
      .eq("id", reservationId)
      .single(),
  );
  expect(r).toMatchObject({ status: "checked_out" });
  expect(Number(r.balance_cents)).toBe(0);
});

test("la ficha se exporta a Excel y PDF, y la lectura queda registrada", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await loginAs(page, reception);
  await page.goto("/recepcion/ficha");
  await expect(page.getByTestId("registrations")).toContainText(
    "Prueba, Nicolás",
  );
  await shot(page, info.project.name, "ficha");
  const xlsx = await page.request.get(
    (await page.getByTestId("export-xlsx").getAttribute("href"))!,
  );
  expect(xlsx.status()).toBe(200);
  expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK");
  const pdf = await page.request.get(
    (await page.getByTestId("export-pdf").getAttribute("href"))!,
  );
  writeFileSync("test-results/capturas/ficha.pdf", await pdf.body());
  expect((await PDFDocument.load(await pdf.body())).getPageCount()).toBe(1);
  const { data: log } = await admin
    .from("audit_log")
    .select("action")
    .eq("org_id", orgId)
    .eq("user_id", reception.id);
  expect(log!.some((l) => /doc/i.test(l.action))).toBe(true);
});

test("limpieza ve solo lo suyo y marca la unidad lista; recepción se entera", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(150_000);
  const data = await cleaner.client.auth.getSession();
  expect(data.data.session).toBeTruthy();
  await loginAsCleaner(page);
  await expect(page.getByTestId("board")).toContainText("Cabaña 1");
  await expect(page.locator("body")).not.toContainText("Paula");
  await expect(
    page.getByRole("link", { name: "Caja y facturación" }),
  ).toHaveCount(0);
  await shot(page, info.project.name, "limpieza");
  await page
    .locator('[data-testid="board-row"][data-unit="Cabaña 1"]')
    .getByRole("button")
    .click();
  await expect(
    page.locator('[data-testid="board-row"][data-unit="Cabaña 1"]'),
  ).toHaveCount(0, { timeout: 20_000 });
  await page.goto("/recepcion");
  await expect(page.getByText("Paula")).toHaveCount(0);
  await page.goto("/operaciones?dia=manana");
  await expect(page.getByTestId("board")).toBeVisible();

  const ctx = await browser.newContext({
    ...info.project.use,
    baseURL: info.project.use.baseURL,
  });
  const desk = await ctx.newPage();
  await loginAs(desk, reception);
  await desk.goto("/recepcion");
  await expect(desk.getByTestId("recently-ready")).toContainText("Cabaña 1");
  await ctx.close();
});

async function loginAsCleaner(page: Page) {
  const { data } = await cleaner.client.auth.getSession();
  const s = data.session!;
  const hash = new URLSearchParams({
    access_token: s.access_token,
    refresh_token: s.refresh_token,
    expires_in: String(s.expires_in),
    expires_at: String(s.expires_at ?? ""),
    token_type: "bearer",
    type: "magiclink",
  });
  await page.goto(`/auth/callback#${hash}`);
  // Limpieza entra derecho a su pantalla.
  await page.waitForURL("**/operaciones");
}

test("mantenimiento bloquea la unidad y al arreglarla la libera", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await loginAs(page, reception);
  await page.goto("/operaciones");
  await page.getByTestId("new-task").locator("summary").click();
  const form = page.getByTestId("maintenance-form");
  await form.getByLabel("Qué pasa").fill("Pierde la canilla");
  await form.getByLabel("Dónde").selectOption({ label: "Cabaña 2" });
  await form.getByLabel(/Bloquear la unidad/).check();
  await form.getByRole("button", { name: "Cargar tarea" }).click();
  await expect(page.getByTestId("maintenance-row")).toContainText(
    "unidad bloqueada",
    { timeout: 20_000 },
  );
  const blocks = async () =>
    (
      await admin
        .from("inventory_blocks")
        .select("id")
        .eq("property_id", propertyId)
    ).data?.length;
  expect(await blocks()).toBe(1);
  await page.getByRole("button", { name: "Arreglado" }).click();
  await expect(page.getByTestId("maintenance-row")).toHaveCount(0, {
    timeout: 20_000,
  });
  expect(await blocks()).toBe(0);
});

test("la caja se cierra contando y pide motivo si no coincide", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await loginAs(page, owner);
  await page.goto("/caja");
  await expect(page.getByTestId("cash-movements")).toContainText(
    "Paula Prueba",
  );
  const mv = page.getByTestId("movement-form");
  await mv.getByLabel("Monto").fill("10.000");
  await mv.getByLabel("Motivo").fill("Retiro del dueño");
  await mv.getByRole("button", { name: "Anotar" }).click();
  await expect(page.getByTestId("cash-movements")).toContainText(
    "Retiro del dueño",
    { timeout: 20_000 },
  );
  await shot(page, info.project.name, "caja");
  const close = page.getByTestId("close-cash-form");
  // 20.000 de apertura + 50.000 en efectivo - 10.000 de retiro = 60.000. Faltan 500.
  await close.getByLabel("Efectivo").fill("59.500");
  await close.getByLabel("Mercado Pago").fill("60.000");
  await close.getByRole("button", { name: "Cerrar caja" }).click();
  await close.getByRole("button", { name: "Sí, confirmar" }).click();
  await expect(page.getByTestId("close-cash-form-error")).toContainText(
    "motivo",
    { timeout: 20_000 },
  );
  await close.getByLabel(/^Nota/).fill("Faltó vuelto");
  await close
    .getByRole("button", { name: /Cerrar caja|Sí, confirmar/ })
    .click();
  const confirm = close.getByRole("button", { name: "Sí, confirmar" });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect(page.getByTestId("cash-history")).toContainText("Dif.", {
    timeout: 20_000,
  });
  await page.getByTestId("cash-history").getByRole("link").first().click();
  await expect(page.getByText("Reporte del turno")).toBeVisible();
  await expect(page.getByText("Faltó vuelto")).toBeVisible();
  await shot(page, info.project.name, "turno");
});

test("el dueño hace el cierre de ayer y anula la factura", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await loginAs(page, owner);
  await page.goto("/caja/cierres");
  await page.getByRole("button", { name: "Hacer el cierre de ayer" }).click();
  await page.getByRole("button", { name: "Sí, confirmar" }).click();
  await expect(
    page
      .getByTestId("daily-close-ok")
      .or(page.getByTestId("daily-close-error")),
  ).toBeVisible({ timeout: 40_000 });
  if (beforeDailyCloseHour()) {
    // De 0 a 3 de la mañana el cierre de ayer todavía no se puede hacer: lo avisa.
    await expect(page.getByTestId("daily-close-error")).toContainText(
      "El cierre de ayer se habilita a las 3:00.",
    );
  } else {
    await expect(page.getByTestId("daily-close-error")).toHaveCount(0);
    await expect(page.getByTestId("close-report")).toBeVisible({
      timeout: 20_000,
    });
    await shot(page, info.project.name, "cierre");
  }

  await page.goto(`/recepcion/${reservationId}`);
  await page
    .getByRole("button", { name: "Anular con nota de crédito" })
    .click();
  await page.getByRole("button", { name: "Sí, confirmar" }).click();
  await expect(page.getByTestId("invoice-row")).toHaveCount(2, {
    timeout: 30_000,
  });

  await page.goto("/recepcion/configuracion");
  await page.getByLabel("Meses que se guarda la ficha").fill("6");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(
    page
      .getByTestId("reception-settings-ok")
      .or(page.getByTestId("reception-settings-error")),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel("Meses que se guarda la ficha")).toHaveValue(
    "6",
  );
  await shot(page, info.project.name, "configuracion");
});
