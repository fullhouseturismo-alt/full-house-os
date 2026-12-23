// Los pasos de prueba del día 19, tal como se los pasamos a Matías en PROGRESS.md: dar de alta un
// alojamiento de práctica con la puesta en marcha, sumar a alguien al equipo, frenar al asistente y
// bajar o borrar los datos de un huésped. Solo con el menú y los nombres que se leen en pantalla.
// En la app publicada: E2E_BASE_URL=https://full-house-os.vercel.app npm run e2e -- recorrido-dia-19
import { expect, test, type Page } from "@playwright/test";
import { addDays } from "@/domain/pms/calendar";
import { toLocalDateString } from "@/lib/dates";
import { deleteTestUsers, runId, type TestUser } from "../helpers/supabase";
import { adminClient, createAgencyAdmin, loginAs } from "./helpers";

test.use({ actionTimeout: 15_000 });
test.describe.configure({ mode: "serial" });

const admin = adminClient();
const id = runId();
const hotel = `Práctica ${id}`;
const person = `qa-recepcion-${id}@fullhouse.test`;
let matias: TestUser;
let property: { id: string; org_id: string };

test.beforeAll(async () => {
  matias = await createAgencyAdmin(admin);
});
test.afterAll(async () => {
  if (property)
    await admin.from("organizations").delete().eq("id", property.org_id);
  const { data } = await admin
    .from("profiles")
    .select("user_id")
    .eq("email", person)
    .maybeSingle();
  if (data) await admin.auth.admin.deleteUser(data.user_id);
  await deleteTestUsers(admin, [matias]);
});

async function menu(page: Page, name: string, title = name) {
  const open = page.getByRole("button", { name: "Abrir menú" });
  if (await open.isVisible()) await open.click();
  await page.getByRole("link", { name, exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
}
const setup = (page: Page) => menu(page, "Puesta en marcha");
const done = (page: Page, key: string, yes = "true") =>
  expect(page.getByTestId(`setup-${key}`)).toHaveAttribute("data-done", yes);
async function shot(page: Page, project: string, name: string) {
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(wide, "la pantalla no se corre para el costado").toBeLessThanOrEqual(
    1,
  );
  await page.screenshot({
    path: `test-results/capturas/${project}-dia19-${name}.png`,
    fullPage: true,
  });
}

test("alta de un alojamiento con la puesta en marcha", async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  const project = info.project.name;
  await loginAs(page, matias);

  await menu(page, "Alojamientos");
  await page.getByRole("link", { name: "Nuevo alojamiento" }).first().click();
  await page.getByLabel("Nombre del alojamiento").fill(hotel);
  await page.getByLabel("Tipo").selectOption({ label: "Cabañas" });
  await page.getByLabel("Ciudad").fill("Mina Clavero");
  await page.getByLabel("Provincia").fill("Córdoba");
  await page.getByLabel("Es para practicar").check();
  await page.getByRole("button", { name: "Crear alojamiento" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Puesta en marcha" }),
  ).toBeVisible();
  await expect(page.getByText("Alojamiento creado")).toBeVisible();
  const { data } = await admin
    .from("properties")
    .select("id, org_id, is_demo")
    .eq("name", hotel)
    .single()
    .throwOnError();
  expect(data.is_demo).toBe(true);
  property = data;
  await done(page, "ficha");
  await done(page, "unidades", "false");
  await shot(page, project, "puesta-en-marcha");

  // Unidades: un tipo con dos cabañas y la seña.
  await page
    .getByRole("link", { name: "Cargar unidades", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Unidades" }),
  ).toBeVisible();
  const add = page.getByTestId("type-new-form");
  await add.getByLabel("Nombre del tipo").fill("Cabaña para 4");
  await add.getByLabel("Adultos, hasta").fill("4");
  await add.getByLabel("Chicos, hasta").fill("2");
  await add.getByLabel("En total, hasta").fill("8");
  await add.getByLabel("Cuántas hay de este tipo").fill("2");
  await add.getByRole("button", { name: "Agregar" }).click();
  await expect(page.getByText("Revisá nombre y capacidad")).toBeVisible();
  await add.getByLabel("En total, hasta").fill("5");
  await add.getByRole("button", { name: "Agregar" }).click();
  await expect(
    page.getByText("Cabaña para 4 · 2 a la venta · hasta 5 personas"),
  ).toBeVisible();
  await page.getByText("Tarifa estándar · seña del 30%").click();
  await page.getByLabel("Seña para confirmar (%)").first().fill("40");
  await page.getByRole("button", { name: "Guardar plan" }).click();
  await expect(page.getByText("Tarifa estándar · seña del 40%")).toBeVisible();
  await shot(page, project, "unidades");

  // Sacar una unidad de la venta y volverla a poner.
  await page.getByText("Cabaña para 4 · 2 a la venta").click();
  const unit = page.getByTestId("unit-Cabaña para 4 2");
  await unit.getByLabel("A la venta").uncheck();
  await unit.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Cabaña para 4 · 1 a la venta")).toBeVisible();
  await unit.getByLabel("A la venta").check();
  await unit.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Cabaña para 4 · 2 a la venta")).toBeVisible();

  // Tarifas para los próximos 90 días.
  await setup(page);
  await done(page, "unidades");
  await page.getByRole("link", { name: "Cargar tarifas", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Tarifas" }),
  ).toBeVisible();
  const range = page.getByTestId("rate-range-form");
  await range
    .getByLabel("Hasta (incluido)")
    .fill(addDays(toLocalDateString(new Date()), 100));
  await range.getByLabel("Precio por noche").fill("90000");
  await range.getByRole("button", { name: "Aplicar al rango" }).click();
  await expect(page.getByTestId("rates-ok")).toBeVisible({ timeout: 30_000 });

  // Políticas y encargado.
  await setup(page);
  await done(page, "tarifas");
  await page
    .getByRole("link", { name: "Escribir políticas", exact: false })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Asistente" }),
  ).toBeVisible();
  await page.getByLabel("WhatsApp del encargado").fill("351 15 555 1234");
  await page.getByLabel("Alias para transferencia").fill("practica.cabanas");
  await page.getByLabel("Titular de la cuenta").fill("Práctica SRL");
  await page.getByLabel("Modo", { exact: true }).selectOption("copilot");
  const bot = page.getByTestId("bot-settings");
  await bot.getByRole("button", { name: "Guardar" }).click();
  await expect(bot.getByRole("status")).toHaveText("Guardado.");
  await page.getByLabel("Ingreso", { exact: true }).fill("Desde las 14.");
  await page.getByLabel("Salida", { exact: true }).fill("Hasta las 10.");
  await page
    .getByLabel("Cancelación", { exact: true })
    .fill("Sin cargo hasta 15 días antes.");
  const policies = page
    .locator("form")
    .filter({ has: page.getByLabel("Cancelación", { exact: true }) });
  await policies.getByRole("button", { name: "Guardar" }).click();
  await expect(policies.getByRole("status")).toHaveText("Guardado.");

  // El freno de mano.
  await page.reload();
  await page.getByRole("button", { name: "Pasar a sombra ahora" }).click();
  await expect(page.getByText("Modo: Sombra")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Pasar a sombra ahora" }),
  ).toBeHidden();
  const { data: braked } = await admin
    .from("audit_log")
    .select("diff")
    .eq("org_id", property.org_id)
    .eq("action", "bot_braked");
  expect(braked).toHaveLength(1);

  // La web del hotel.
  await setup(page);
  for (const k of ["politicas", "encargado", "cobro"]) await done(page, k);
  await page.getByLabel("Dirección de su web").fill("no es una web");
  await page.getByRole("button", { name: "Guardar web" }).click();
  await expect(page.getByText("no parece una web")).toBeVisible();
  await page
    .getByLabel("Dirección de su web")
    .fill(`https://www.practica-${id}.com/inicio`);
  await page.getByRole("button", { name: "Guardar web" }).click();
  await done(page, "dominio");
  await expect(page.getByLabel("Dirección de su web")).toHaveValue(
    `practica-${id}.com`,
  );
  await shot(page, project, "puesta-en-marcha-avanzada");
});

test("sumar, cambiar y sacar a una persona del equipo", async ({
  page,
}, info) => {
  await loginAs(page, matias);
  await page.context().addCookies([
    {
      name: "fhos_property",
      value: property.id,
      url: new URL("/", page.url()).href,
    },
  ]);
  await menu(page, "Equipo");
  await expect(page.getByText("Todavía no hay nadie del hotel")).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(person.toUpperCase());
  await page.getByLabel("Rol", { exact: true }).selectOption("reception");
  await page.getByRole("button", { name: "Sumar al equipo" }).click();
  await expect(page.getByTestId(`role-${person}`)).toHaveText("Recepción");
  await expect(page.getByTestId("team-message")).toHaveValue(
    /con este mismo email/,
  );
  await shot(page, info.project.name, "equipo");

  // Dos veces la misma persona no.
  await page.getByLabel("Email", { exact: true }).fill(person);
  await page.getByRole("button", { name: "Sumar al equipo" }).click();
  await expect(page.getByText("ya está en el equipo")).toBeVisible();

  await page.getByLabel(`Rol de ${person}`).selectOption("manager");
  await page.getByRole("button", { name: "Cambiar rol" }).click();
  await expect(page.getByTestId(`role-${person}`)).toHaveText("Encargado");

  await page.getByRole("button", { name: "Sacar del equipo" }).click();
  await page.getByRole("button", { name: "Sí, confirmar" }).click();
  await expect(page.getByTestId(`role-${person}`)).toBeHidden();
  const { data } = await admin
    .from("audit_log")
    .select("action")
    .eq("org_id", property.org_id)
    .like("action", "member_%");
  expect(data?.map((x) => x.action).sort()).toEqual([
    "member_added",
    "member_removed",
    "member_role_changed",
  ]);
});

test("bajar y borrar los datos de un huésped", async ({ page }, info) => {
  await admin
    .from("guests")
    .insert({
      org_id: property.org_id,
      display_name: `Ana Prueba ${id}`,
      first_name: "Ana",
      last_name: `Prueba ${id}`,
      email: `ana-${id}@example.com`,
    })
    .throwOnError();
  await loginAs(page, matias);
  await page.context().addCookies([
    {
      name: "fhos_property",
      value: property.id,
      url: new URL("/", page.url()).href,
    },
  ]);
  await menu(page, "Huéspedes");
  await page
    .getByRole("link", { name: new RegExp(`Ana Prueba ${id}`) })
    .click();
  const file = page.waitForEvent("download");
  await page.getByRole("link", { name: "Bajar sus datos en Excel" }).click();
  expect((await file).suggestedFilename()).toMatch(/\.xlsx$/);
  await page.getByText("Borrar sus datos", { exact: true }).first().click();
  await shot(page, info.project.name, "datos-huesped");
  await page.getByLabel("Escribí BORRAR para confirmar").fill("BORRAR");
  await page.getByRole("button", { name: "Borrar sus datos" }).click();
  await page.getByRole("button", { name: "Sí, confirmar" }).click();
  await expect(page.getByTestId("guest-erased")).toBeVisible();
  await expect(page.getByText(`Prueba ${id}`)).toHaveCount(0);
});
