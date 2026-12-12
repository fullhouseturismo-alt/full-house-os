// Día 7, pantallas del PMS: crear una reserva a mano, moverla de unidad en el calendario
// (arrastrando en escritorio, con el formulario en el celular), intentar ponerla sobre otra
// ocupada y ver el rechazo del candado, importar un CSV chico y aplicar tarifas a un rango.
// Necesita la demo cargada ("Complejo Sierras Demo"). Trabaja en fechas lejanas y libres, y borra
// todo lo que crea.
import { expect, test, type Page } from "@playwright/test";
import { createReservation } from "@/domain/pms/inventory";
import { deleteTestUsers, runId, type TestUser } from "../helpers/supabase";
import { adminClient, createAgencyAdmin, loginAs } from "./helpers";

test.describe.configure({ mode: "serial" });

const admin = adminClient();
const run = runId();
let user: TestUser;
let propertyId: string;
let typeId: string;
let unit1: { id: string; name: string };
let unit2: { id: string; name: string };
let checkIn: string;
let checkOut: string;
let reservationId: string;
let importIn: string;
const reservationIds: string[] = [];

const DAY = 86_400_000;
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const todayIso = () => new Date().toISOString().slice(0, 10);

async function selectDemo(page: Page) {
  const switcher = page.getByLabel("Alojamiento");
  const value = await switcher
    .locator("option", { hasText: "Complejo Sierras Demo" })
    .getAttribute("value");
  await switcher.selectOption(value!);
}

async function noHorizontalScroll(page: Page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1);
}

async function shot(page: Page, project: string, name: string) {
  await page.screenshot({
    path: `test-results/capturas/${project}-${name}.png`,
    fullPage: true,
  });
}

async function unitFree(unitId: string, from: string, to: string) {
  const { data } = await admin.rpc("unit_is_free", {
    p_unit_id: unitId,
    p_check_in: from,
    p_check_out: to,
  });
  return data === true;
}

test.beforeAll(async ({}, info) => {
  user = await createAgencyAdmin(admin);
  const { data: prop } = await admin
    .from("properties")
    .select("id")
    .eq("name", "Complejo Sierras Demo")
    .single();
  propertyId = prop!.id;
  const { data: types } = await admin
    .from("unit_types")
    .select("id, name, units(id, name, active)")
    .eq("property_id", propertyId)
    .order("sort_order");
  const type = types!.find((t) => t.units.filter((u) => u.active).length >= 2)!;
  typeId = type.id;
  const units = type.units
    .filter((u) => u.active)
    .sort((a, b) => a.name.localeCompare(b.name));
  // Fechas lejanas, distintas por proyecto, con las dos unidades libres.
  let start = addDays(todayIso(), info.project.name === "celular" ? 260 : 220);
  for (let i = 0; i < 60; i++, start = addDays(start, 1)) {
    const end = addDays(start, 2);
    const [f1, f2] = await Promise.all([
      unitFree(units[0].id, start, end),
      unitFree(units[1].id, start, end),
    ]);
    if (f1 && f2) break;
  }
  checkIn = start;
  checkOut = addDays(start, 2);
  unit1 = { id: units[0].id, name: units[0].name };
  importIn = addDays(checkOut, 20);
  for (let i = 0; i < 60; i++, importIn = addDays(importIn, 1))
    if (await unitFree(units[1].id, importIn, addDays(importIn, 3))) break;
  unit2 = { id: units[1].id, name: units[1].name };
});

test.afterAll(async () => {
  const { data: imported } = await admin
    .from("reservations")
    .select("id")
    .eq("property_id", propertyId)
    .like("external_ref", `QA-${run}%`);
  const ids = [...reservationIds, ...(imported ?? []).map((r) => r.id)];
  if (ids.length) {
    await admin.from("audit_log").delete().in("entity_id", ids);
    await admin.from("reservation_units").delete().in("reservation_id", ids);
    await admin.from("reservations").delete().in("id", ids);
  }
  await admin.from("guests").delete().like("display_name", `QA ${run}%`);
  await admin
    .from("rates")
    .delete()
    .eq("property_id", propertyId)
    .eq("unit_type_id", typeId)
    .gte("date", addDays(todayIso(), 500))
    .lte("date", addDays(todayIso(), 560));
  await deleteTestUsers(admin, [user]);
});

test("crear una reserva a mano", async ({ page }, info) => {
  await loginAs(page, user);
  await selectDemo(page);
  await page.goto(
    `/reservas/nueva?llegada=${checkIn}&tipo=${typeId}&unidad=${unit1.id}`,
  );
  await expect(page.getByTestId("reservation-form")).toBeVisible();
  await page.getByTestId("guest-mode-new").click();
  await page.getByTestId("guest-name").fill(`QA ${run} Reserva Manual`);
  await page
    .getByTestId("guest-phone")
    .fill(`351 5${String(Math.floor(Math.random() * 900_000) + 100_000)}`);
  await page.getByTestId("res-check-out").fill(checkOut);
  await expect(page.getByTestId("res-proposal")).not.toContainText(
    "Completá fechas",
  );
  await page.getByTestId("res-total").fill("100.000");
  await page.getByTestId("res-paid").fill("30.000");
  await noHorizontalScroll(page);
  await shot(page, info.project.name, "reserva-nueva");
  await page.getByTestId("res-submit").click();

  await page.waitForURL(/\/reservas\/[0-9a-f-]{36}/);
  reservationId = page.url().match(/reservas\/([0-9a-f-]{36})/)![1];
  reservationIds.push(reservationId);
  await expect(page.getByTestId("res-created")).toBeVisible();
  await expect(page.getByTestId("res-unit-name")).toHaveText(unit1.name);
  await expect(page.getByTestId("res-history")).toContainText(
    "Se creó la reserva",
  );
  await noHorizontalScroll(page);
  await shot(page, info.project.name, "reserva-detalle");
});

async function openCalendar(page: Page) {
  await page.goto(
    `/calendario?desde=${addDays(checkIn, -3)}&dias=14&tipo=${typeId}`,
  );
  await expect(page.getByTestId("rack")).toBeVisible();
}

async function moveTo(page: Page, target: { id: string }, mobile: boolean) {
  const bar = page.getByTestId(`res-bar-${reservationId}`);
  if (!mobile) {
    const cell = page.getByTestId(`cell-${target.id}-${checkIn}`);
    await cell.scrollIntoViewIfNeeded();
    const box = await cell.boundingBox();
    // Se agarra desde el borde izquierdo (primera noche) y se suelta en la mitad derecha del día
    // de llegada, que es donde arranca la barra.
    // Mouse a mano (como una persona): dragTo exige que la celda destino no esté tapada, y sobre
    // una unidad ocupada la tapa la otra barra hasta que arranca el arrastre.
    const from = await bar.boundingBox();
    if (!from || !box) throw new Error("sin posición");
    await page.mouse.move(from.x + 4, from.y + 8);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, {
      steps: 8,
    });
    await page.mouse.up();
  } else {
    await bar.click();
    await expect(page.getByTestId("bar-detail")).toBeVisible();
    await page.getByTestId("move-unit").selectOption(target.id);
    await page.getByTestId("move-submit").click();
  }
}

test("mover la reserva de unidad en el calendario", async ({ page }, info) => {
  const mobile = info.project.name === "celular";
  await loginAs(page, user);
  await selectDemo(page);
  await openCalendar(page);
  await expect(
    page
      .getByTestId(`rack-row-${unit1.id}`)
      .getByTestId(`res-bar-${reservationId}`),
  ).toBeVisible();
  await noHorizontalScroll(page);
  await shot(page, info.project.name, "calendario");

  await moveTo(page, unit2, mobile);
  if (mobile)
    await expect(page.getByTestId("move-ok")).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(async () => {
      const { data } = await admin
        .from("reservation_units")
        .select("unit_id")
        .eq("reservation_id", reservationId)
        .eq("active", true);
      return data?.[0]?.unit_id;
    })
    .toBe(unit2.id);
  const { data: r } = await admin
    .from("reservations")
    .select("check_in, check_out")
    .eq("id", reservationId)
    .single();
  expect(r).toEqual({ check_in: checkIn, check_out: checkOut });

  await openCalendar(page);
  await expect(
    page
      .getByTestId(`rack-row-${unit2.id}`)
      .getByTestId(`res-bar-${reservationId}`),
  ).toBeVisible();
  await shot(page, info.project.name, "calendario-movida");
});

test("poner la reserva sobre una unidad ocupada se rechaza con un mensaje claro", async ({
  page,
}, info) => {
  const mobile = info.project.name === "celular";
  // Otra reserva ocupa la unidad 1 en las mismas noches.
  const other = await createReservation(
    admin,
    {
      propertyId,
      unitTypeId: typeId,
      unitId: unit1.id,
      checkIn,
      checkOut,
      channel: "booking",
      status: "confirmed",
      isDemo: true,
    },
    { source: "system" },
  );
  expect(other.ok).toBe(true);
  if (other.ok) reservationIds.push(other.value.reservationId);

  await loginAs(page, user);
  await selectDemo(page);
  await openCalendar(page);
  await moveTo(page, unit1, mobile);

  const error = page.getByTestId(mobile ? "move-error" : "rack-error");
  await expect(error).toBeVisible();
  await expect(error).toContainText(
    "Esa unidad ya tiene una reserva o un bloqueo en esas fechas.",
  );
  if (!mobile) {
    // La barra vuelve a su lugar.
    await expect(
      page
        .getByTestId(`rack-row-${unit2.id}`)
        .getByTestId(`res-bar-${reservationId}`),
    ).toBeVisible();
  }
  const { data } = await admin
    .from("reservation_units")
    .select("unit_id")
    .eq("reservation_id", reservationId)
    .eq("active", true);
  expect(data?.[0]?.unit_id).toBe(unit2.id);
  await shot(page, info.project.name, "calendario-rechazo");
});

test("importar reservas desde un CSV chico", async ({ page }, info) => {
  const llegada = importIn;
  const salida = addDays(llegada, 3);
  const dmy = (d: string) =>
    `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const csv = [
    "Huésped;Teléfono;Llegada;Salida;Cabaña;Canal;Total;Seña;Nro reserva",
    `QA ${run} Importada;;${dmy(llegada)};${dmy(salida)};${unit2.name};Booking;$ 250.000;75.000;QA-${run}-${info.project.name}-1`,
    `QA ${run} Mala;;${dmy(llegada)};${dmy(salida)};Cabaña que no existe;;100000;;QA-${run}-${info.project.name}-2`,
  ].join("\n");

  await loginAs(page, user);
  await selectDemo(page);
  await page.goto("/reservas/importar");
  await page.getByTestId("import-file").setInputFiles({
    name: "reservas.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });
  await expect(page.getByTestId("import-mapping")).toBeVisible();
  await expect(page.getByTestId("import-summary")).toContainText(
    "1 fila lista para cargar",
  );
  await expect(page.getByTestId("import-problems")).toContainText(
    "Cabaña que no existe",
  );
  await noHorizontalScroll(page);
  await shot(page, info.project.name, "importador-revision");

  await page.getByTestId("import-confirm").click();
  await expect(page.getByTestId("import-results")).toBeVisible();
  await expect(page.getByTestId("import-created")).toContainText("1");
  await expect(page.getByTestId("import-failed-list")).toContainText("Fila 3");
  await shot(page, info.project.name, "importador-resultado");

  const { data } = await admin
    .from("reservations")
    .select("channel, status, total_cents, paid_cents")
    .eq("property_id", propertyId)
    .eq("external_ref", `QA-${run}-${info.project.name}-1`);
  expect(data).toEqual([
    {
      channel: "booking",
      status: "confirmed",
      total_cents: 25_000_000,
      paid_cents: 7_500_000,
    },
  ]);
});

test("aplicar tarifas a un rango desde el editor", async ({ page }, info) => {
  const from = addDays(todayIso(), info.project.name === "celular" ? 530 : 510);
  const to = addDays(from, 6);
  await loginAs(page, user);
  await selectDemo(page);
  await page.goto(`/tarifas?desde=${from}`);
  await expect(page.getByTestId("rates-grid")).toBeVisible();
  await noHorizontalScroll(page);
  await shot(page, info.project.name, "tarifas");

  const form = page.getByTestId("rate-range-form");
  for (const box of await form.locator('input[type="checkbox"]').all())
    await box.uncheck();
  await page.getByTestId(`rate-type-${typeId}`).check();
  await page.getByTestId("rate-from").fill(from);
  await page.getByTestId("rate-to").fill(to);
  await page.getByTestId("rate-wd-5").click();
  await page.getByTestId("rate-wd-6").click();
  await page.getByTestId("rate-price").fill("123.456");
  await page.getByTestId("rate-min").fill("2");
  await page.getByTestId("rate-apply").click();
  await expect(page.getByTestId("rates-ok")).toBeVisible({ timeout: 20_000 });
  await shot(page, info.project.name, "tarifas-aplicadas");

  const { data } = await admin
    .from("rates")
    .select("date, price_cents")
    .eq("property_id", propertyId)
    .eq("unit_type_id", typeId)
    .gte("date", from)
    .lte("date", to);
  // Solo viernes y sábados (2 en una semana).
  expect(data?.length).toBe(2);
  expect(data?.every((r) => Number(r.price_cents) === 12_345_600)).toBe(true);
  await admin
    .from("restrictions")
    .delete()
    .eq("property_id", propertyId)
    .eq("unit_type_id", typeId)
    .gte("date", from)
    .lte("date", to);
});
