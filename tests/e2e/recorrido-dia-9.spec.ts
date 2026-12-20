// Los pasos de prueba del día 9, tal como se los pasamos a Matías en PROGRESS.md: solo con el menú y
// los botones por el nombre que se lee en pantalla. Si un botón cambia de nombre o de lugar, falla.
// Usa un alojamiento propio, con datos fiscales como la demo, y lo borra al final.
// En la app publicada: E2E_BASE_URL=https://full-house-os.vercel.app npm run e2e -- recorrido-dia-9
import { expect, test, type Page } from "@playwright/test";
import {
  createTestUser,
  deleteTestUsers,
  runId,
  type TestUser,
} from "../helpers/supabase";
import {
  adminClient,
  beforeDailyCloseHour,
  createAgencyAdmin,
  loginAs,
  pickProperty,
} from "./helpers";

test.use({ actionTimeout: 15_000 });

const admin = adminClient();
const run = runId();
const hotel = `Cabañas Recorrido ${run}`;
const guest = `Huésped ${run}`;
let matias: TestUser;
let cleaner: TestUser;
let orgId = "";
let propertyId = "";

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>) {
  const { data, error } = await p;
  if (error) throw error;
  return data as NonNullable<T>;
}

test.beforeAll(async () => {
  matias = await createAgencyAdmin(admin);
  cleaner = await createTestUser(admin, "e2e-limpieza");
  orgId = (
    await must(
      admin
        .from("organizations")
        .insert({
          kind: "client",
          name: hotel,
          slug: `e2e-recorrido-${run}`,
          is_demo: true,
        })
        .select("id")
        .single(),
    )
  ).id;
  const agency = await must(
    admin.from("organizations").select("id").eq("slug", "full-house").single(),
  );
  await must(
    admin
      .from("agency_clients")
      .insert({ agency_org_id: agency.id, client_org_id: orgId })
      .select(),
  );
  propertyId = (
    await must(
      admin
        .from("properties")
        .insert({
          org_id: orgId,
          name: hotel,
          slug: `e2e-recorrido-${run}`,
          is_demo: true,
          settings: {
            fiscal: {
              iva: "responsable_inscripto",
              cuit: "30-00000000-0",
              ambiente: "homologation",
              punto_venta: 1,
              razon_social: "Sierras Demo SRL",
            },
          },
        })
        .select("id")
        .single(),
    )
  ).id;
  const type = await must(
    admin
      .from("unit_types")
      .insert({ org_id: orgId, property_id: propertyId, name: "Cabaña" })
      .select("id")
      .single(),
  );
  await must(
    admin
      .from("units")
      .insert({
        org_id: orgId,
        property_id: propertyId,
        unit_type_id: type.id,
        name: "Cabaña 1",
        housekeeping_status: "clean",
      })
      .select("id"),
  );
  await must(
    admin
      .from("memberships")
      .insert({
        user_id: cleaner.id,
        org_id: orgId,
        property_id: propertyId,
        role: "housekeeping",
      })
      .select("id"),
  );
});

test.afterAll(async () => {
  const { data } = await admin
    .from("guest_registrations")
    .select("signature_path")
    .eq("property_id", propertyId);
  const paths = (data ?? []).flatMap((f) => f.signature_path ?? []);
  if (paths.length) await admin.storage.from("guest-docs").remove(paths);
  await deleteTestUsers(admin, [matias, cleaner]);
  if (orgId) await admin.from("organizations").delete().eq("id", orgId);
});

test("los pasos del día 9, clic por clic", async ({
  page,
  context,
  isMobile,
}, info) => {
  test.setTimeout(400_000);
  const menu = async (name: string) => {
    if (isMobile)
      await page.getByRole("button", { name: "Abrir menú" }).click();
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  };
  const button = (name: string, p: Page = page) =>
    p.getByRole("button", { name, exact: true });
  const section = (title: string) =>
    page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });

  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await loginAs(page, matias);
  await pickProperty(page, hotel);
  await expect(
    page.getByText("Estás viendo datos de demostración"),
  ).toBeVisible();

  await test.step("1. reserva para hoy", async () => {
    await menu("Reservas");
    await page
      .getByRole("link", { name: "Nueva reserva", exact: true })
      .click();
    await page.getByPlaceholder("Nombre, teléfono o email").fill(guest);
    await button("Cargar como nuevo").click();
    const today = new Date(Date.now() - 3 * 3_600_000);
    const day = (n: number) =>
      new Date(today.getTime() + n * 86_400_000).toISOString().slice(0, 10);
    await page.getByLabel("Llegada").fill(day(0));
    await page.getByLabel("Salida").fill(day(1));
    await page.getByLabel("Tipo de unidad").selectOption({ index: 0 });
    await page
      .getByLabel("Unidad", { exact: true })
      .selectOption({ label: "Cabaña 1" });
    await page.getByLabel(/^Total/).fill("81.000");
    await button("Crear reserva").click();
    await page
      .getByRole("link", { name: "Cuenta y check-in", exact: true })
      .click();
    await expect(page.getByText("Sin seña", { exact: true })).toBeVisible();
  });

  await test.step("2. check-in online", async () => {
    await button("Copiar link de check-in online").click();
    await expect(button("Link copiado")).toBeVisible();
    const url = await page.evaluate(() => navigator.clipboard.readText());
    const phone = await context.newPage();
    await phone.goto(url);
    for (const [label, value] of [
      ["Nombre", "Ana"],
      ["Apellido", "Prueba"],
      ["Número", "30111222"],
      ["Fecha de nacimiento", "1985-05-10"],
      ["Domicilio", "San Martín 100"],
    ])
      for (const input of await phone.getByLabel(new RegExp(`^${label}`)).all())
        await input.fill(value);
    const rules = phone.getByRole("checkbox");
    for (const c of await rules.all()) await c.check();
    const pad = phone.getByLabel("Lugar para firmar");
    await pad.scrollIntoViewIfNeeded();
    const box = (await pad.boundingBox())!;
    await phone.mouse.move(box.x + 30, box.y + 40);
    await phone.mouse.down();
    await phone.mouse.move(box.x + 160, box.y + 70, { steps: 6 });
    await phone.mouse.up();
    await button("Terminar el check-in", phone).click();
    await expect(phone.getByText("Listo, ya tenemos tus datos.")).toBeVisible({
      timeout: 30_000,
    });
    await phone.close();
    await page.reload();
    await expect(section("Pasajeros")).toContainText("Ana Prueba");
    // Full House no ve los documentos: los ve solo el personal del hotel.
    await expect(button("Ver números de documento")).toHaveCount(0);
  });

  await test.step("3. abrir la caja", async () => {
    await menu("Caja y facturación");
    await page
      .getByLabel("Efectivo con el que arranca el turno")
      .fill("20.000");
    await button("Abrir caja").click();
    await expect(
      page.getByRole("heading", { name: "Turno abierto" }),
    ).toBeVisible({ timeout: 20_000 });
  });

  await test.step("4. seña y check-in en el mostrador", async () => {
    await menu("Recepción");
    await page.getByRole("link", { name: new RegExp(guest) }).click();
    const pay = section("Cuenta");
    await pay.getByLabel("Monto").fill("50.000");
    await pay.getByLabel("Medio de pago").selectOption("Mercado Pago");
    await button("Registrar cobro").click();
    await expect(page.getByText("Confirmada", { exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByLabel("Llave o código").fill("Llave 1");
    await button("Hacer el check-in").click();
    await expect(
      page.getByRole("heading", { name: "Check-out", exact: true }),
    ).toBeVisible({ timeout: 20_000 });
  });

  await test.step("5. consumo del bar", async () => {
    await page.getByText("Cargar consumo o extra", { exact: true }).click();
    await page.getByLabel("Qué", { exact: true }).fill("Cerveza");
    await page.getByLabel("Cantidad").fill("2");
    await page.getByLabel("Precio por unidad").fill("5.000");
    await button("Cargar en la cuenta").click();
    await expect(page.getByTestId("folio-balance")).toContainText("41.000", {
      timeout: 20_000,
    });
  });

  await test.step("6. cobrar el resto en efectivo", async () => {
    await expect(page.getByLabel("Monto").first()).toHaveValue("41.000");
    await page.getByLabel("Medio de pago").selectOption("Efectivo");
    await button("Registrar cobro").click();
    await expect(button("Hacer el check-out")).toBeVisible({ timeout: 20_000 });
  });

  await test.step("7. factura desde la estadía", async () => {
    await page.getByText(/^Emitir factura \(faltan/).click();
    await button("Emitir factura").click();
    const pdf = page.getByRole("link", { name: "Ver PDF", exact: true });
    await expect(pdf).toBeVisible({ timeout: 30_000 });
    const res = await page.request.get((await pdf.getAttribute("href"))!);
    expect(res.headers()["content-type"]).toBe("application/pdf");
    await page.screenshot({
      path: `test-results/capturas/${info.project.name}-recorrido-factura.png`,
      fullPage: true,
    });
  });

  await test.step("8. check-out", async () => {
    await button("Hacer el check-out").click();
    await button("Sí, confirmar").click();
    await expect(page.getByText("Se fue", { exact: true })).toBeVisible({
      timeout: 20_000,
    });
  });

  await test.step("9. cerrar la caja", async () => {
    await menu("Caja y facturación");
    const close = section("Cerrar la caja");
    await close.getByLabel("Efectivo").fill("60.500");
    await close.getByLabel("Mercado Pago").fill("50.000");
    await button("Cerrar caja").click();
    await button("Sí, confirmar").click();
    await expect(close.getByRole("alert")).toBeVisible({ timeout: 20_000 });
    await close
      .getByLabel("Nota (obligatoria si no coincide)")
      .fill("Faltó vuelto");
    await button("Cerrar caja").click();
    await button("Sí, confirmar").click();
    await section("Turnos anteriores").getByRole("link").first().click();
    await expect(
      page.getByRole("heading", { name: "Reporte del turno" }),
    ).toBeVisible({ timeout: 20_000 });
  });

  await test.step("10. limpieza", async () => {
    const other = await context.browser()!.newContext({ ...info.project.use });
    const p = await other.newPage();
    const { data } = await cleaner.client.auth.getSession();
    const s = data.session!;
    await p.goto(
      `/auth/callback#${new URLSearchParams({ access_token: s.access_token, refresh_token: s.refresh_token, expires_in: String(s.expires_in), token_type: "bearer", type: "magiclink" })}`,
    );
    await expect(
      p.getByRole("heading", { name: "Limpieza y mantenimiento" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(p.locator("body")).not.toContainText(guest);
    await p.getByRole("button", { name: "Marcar lista" }).first().click();
    // El botón cambia de texto mientras guarda: se espera a que desaparezca el formulario entero.
    await expect(p.getByTestId("set-clean")).toHaveCount(0, {
      timeout: 20_000,
    });
    await other.close();
    await menu("Recepción");
    await expect(page.getByText(/Recién listas/)).toBeVisible();
  });

  await test.step("11. cierre diario", async () => {
    await menu("Caja y facturación");
    await page
      .getByRole("link", { name: "Cierres diarios", exact: true })
      .click();
    await button("Hacer el cierre de ayer").click();
    await button("Sí, confirmar").click();
    // De 0 a 3 de la mañana el cierre de ayer todavía no se puede hacer: lo avisa.
    await expect(
      beforeDailyCloseHour()
        ? page.getByText("El cierre de ayer se habilita a las 3:00.")
        : page.getByRole("heading", { name: /^Cierre del/ }).first(),
    ).toBeVisible({ timeout: 40_000 });
  });

  await test.step("12. ficha para el municipio", async () => {
    await menu("Recepción");
    await page
      .getByRole("link", { name: "Ficha de pasajeros", exact: true })
      .click();
    for (const name of ["Excel", "PDF"]) {
      const link = page.getByRole("link", { name, exact: true });
      const res = await page.request.get((await link.getAttribute("href"))!);
      expect(res.status(), name).toBe(200);
    }
  });
});
