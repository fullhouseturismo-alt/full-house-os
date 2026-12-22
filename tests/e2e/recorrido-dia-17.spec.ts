// Los pasos de prueba del día 17, tal como se los pasamos a Matías en PROGRESS.md: solo con el menú y
// los botones por el nombre que se lee en pantalla. Usa un alojamiento descartable y lo borra al final.
// Le hace una pregunta de verdad al copiloto y genera un informe: cuesta unos centavos de dólar.
// En la app publicada: E2E_BASE_URL=https://full-house-os.vercel.app npm run e2e -- recorrido-dia-17
import { expect, test, type Page } from "@playwright/test";
import { deleteTestUsers, type TestUser } from "../helpers/supabase";
import {
  createWebHotel,
  deleteWebHotel,
  NIGHT_CENTS,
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
let lastMonth: string;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  matias = await createAgencyAdmin(admin);
  const base = { org_id: h.orgId, property_id: h.propertyId };
  const [y, m] = h.today.split("-").map(Number) as [number, number];
  lastMonth =
    m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  await admin
    .from("units")
    .insert(
      [2, 3, 4, 5].map((n) => ({
        ...base,
        unit_type_id: h.typeId,
        name: `Arroyo ${n}`,
      })),
    )
    .throwOnError();
  const { data: units } = await admin
    .from("units")
    .select("id")
    .eq("property_id", h.propertyId)
    .order("name")
    .throwOnError();
  // El mes pasado: 4 noches por WhatsApp y 5 por Booking. Dentro de 20 días: 3 de 5 unidades vendidas.
  const stays = [
    {
      unit: 0,
      from: `${lastMonth}-05`,
      to: `${lastMonth}-09`,
      total: 440_000_00,
      channel: "direct_whatsapp",
      status: "checked_out",
    },
    {
      unit: 0,
      from: `${lastMonth}-10`,
      to: `${lastMonth}-15`,
      total: 500_000_00,
      channel: "booking",
      status: "checked_out",
    },
    ...([1, 2, 3] as const).map((unit) => ({
      unit,
      from: h.day(20),
      to: h.day(22),
      total: 200_000_00,
      channel: "direct_web" as const,
      status: "confirmed" as const,
    })),
  ] as const;
  for (const s of stays) {
    const { data: g } = await admin
      .from("guests")
      .insert({
        org_id: h.orgId,
        first_name: "Ana",
        last_name: "Prueba",
        display_name: "Ana Prueba",
        is_demo: true,
      })
      .select("id")
      .single()
      .throwOnError();
    const { data: r } = await admin
      .from("reservations")
      .insert({
        ...base,
        guest_id: g.id,
        unit_type_id: h.typeId,
        check_in: s.from,
        check_out: s.to,
        adults: 2,
        status: s.status,
        channel: s.channel,
        ota_commission_pct: s.channel === "booking" ? 15 : 0,
        room_revenue_cents: s.total,
        total_cents: s.total,
        currency: "ARS",
        is_demo: true,
      })
      .select("id")
      .single()
      .throwOnError();
    await admin
      .from("reservation_units")
      .insert({
        ...base,
        reservation_id: r.id,
        unit_id: units[s.unit]!.id,
        stay: `[${s.from},${s.to})`,
      })
      .throwOnError();
  }
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [matias]);
  await deleteWebHotel(admin, h);
});

async function menu(page: Page, name: string, title = name) {
  const open = page.getByRole("button", { name: "Abrir menú" });
  if (await open.isVisible()) await open.click();
  await page.getByRole("link", { name, exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
}
const tab = async (page: Page, name: string) => {
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
};

test("los pasos del día 17", async ({ page }, info) => {
  test.setTimeout(600_000);
  const shot = async (name: string) => {
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      name,
    ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    await page.screenshot({
      path: info.outputPath(`${name}.png`),
      fullPage: true,
    });
  };
  await loginAs(page, matias);
  await pickProperty(page, h.name);

  await test.step("1. panel del dueño en Inicio", async () => {
    await menu(page, "Inicio", h.name);
    // Tres reservas de 200.000 dentro de 20 días.
    await expect(page.getByTestId("d-caja")).toContainText("$ 600.000");
    for (const id of [
      "d-ocupacion",
      "d-facturacion",
      "d-ahorro",
      "d-asistente",
    ])
      await expect(page.getByTestId(id)).toBeVisible();
    await expect(page.getByTestId("panel-dueno")).not.toContainText(
      /ADR|RevPAR|pace/i,
    );
    await shot("1-inicio");
  });

  await test.step("2. números del mes pasado", async () => {
    await menu(page, "Revenue y finanzas");
    await page.getByRole("link", { name: "Mes anterior" }).click();
    await expect(page.getByText("$ 425.000")).toBeVisible(); // Booking, con 15% estimado
    await shot("2-numeros");
  });

  await test.step("3. comisión de contrato y un costo", async () => {
    await tab(page, "Costos y comisiones");
    await page.getByLabel("Booking (%)").fill("18");
    await page.getByRole("button", { name: "Guardar comisiones" }).click();
    await expect(
      page.getByText("Comisiones guardadas. Los números ya las usan."),
    ).toBeVisible();
    await page.getByLabel("Nombre").fill("Luz");
    await page.getByLabel("Importe del mes").fill("300.000");
    await page.getByRole("button", { name: "Guardar costo" }).click();
    await expect(page.getByTestId("costos-total")).toContainText("$ 300.000");
    await shot("3-costos");
    await tab(page, "Números").catch(() => undefined);
    await expect(
      page.getByRole("heading", { level: 1, name: "Revenue y finanzas" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Mes anterior" }).click();
    await expect(page.getByText("$ 410.000")).toBeVisible(); // 18% de 500.000
  });

  await test.step("4. evento, sugerencia y suba aprobada", async () => {
    await tab(page, "Sugerencias de tarifa");
    await page.getByLabel("Evento").fill("Fiesta de la Cerveza");
    await page.getByLabel("Primera noche").fill(h.day(20));
    await page.getByLabel("Última noche").fill(h.day(21));
    await page.getByRole("button", { name: "Agregar evento" }).click();
    const card = page
      .getByTestId("sugerencia")
      .filter({ hasText: "Fiesta de la Cerveza" });
    await expect(card).toContainText("ya está vendido el 60%");
    await shot("4-sugerencias");
    await card.getByRole("button", { name: "Subir tarifa" }).click();
    await card.getByRole("button", { name: "Sí, confirmar" }).click();
    await expect(card).toHaveCount(0);
    const price = async (n: number) =>
      (
        await admin
          .from("rates")
          .select("price_cents")
          .eq("unit_type_id", h.typeId)
          .eq("date", h.day(n))
          .single()
          .throwOnError()
      ).data.price_cents;
    await expect.poll(() => price(20)).toBe(NIGHT_CENTS * 1.1);
    expect(await price(19)).toBe(NIGHT_CENTS);
  });

  await test.step("5. preguntarle al copiloto", async () => {
    await menu(page, "Copiloto");
    await page
      .getByRole("button", { name: /¿Cuánto dejó cada canal en/ })
      .click();
    const answer = page.getByTestId("respuesta").first();
    await expect(answer.getByTestId("texto")).toContainText("410.000", {
      timeout: 120_000,
    });
    await expect(answer).toContainText("Período:");
    await shot("5-copiloto");
  });

  await test.step("6. informe semanal", async () => {
    await menu(page, "Informes");
    await page.getByRole("button", { name: "Generar ahora" }).click();
    await expect(page.getByTestId("informe")).toBeVisible({ timeout: 200_000 });
    await shot("6-informe-dueno");
    await page.getByRole("link", { name: "Técnica" }).click();
    await expect(page.getByTestId("informe-datos")).toContainText("RevPAR");
    await shot("6-informe-tecnico");
    await tab(page, "Tipos de huésped");
    await expect(page.getByTestId("sin-personas")).toBeVisible();
  });

  await test.step("7. avisos", async () => {
    // Un link de pago mandado hace dos días y sin pagar no se fabrica acá: se usa un pulso bajo.
    const base = { org_id: h.orgId, property_id: h.propertyId };
    const { data: s } = await admin
      .from("surveys")
      .insert({ ...base, kind: "pulse", questions: [] })
      .select("id")
      .single()
      .throwOnError();
    await admin
      .from("survey_responses")
      .insert({ ...base, survey_id: s.id, score: 2 })
      .throwOnError();
    await menu(page, "Avisos");
    const alert = page
      .getByTestId("aviso")
      .filter({ hasText: "la está pasando mal" });
    await expect(alert).toContainText("Urgente");
    await shot("7-avisos");
    await alert.getByRole("button", { name: "Silenciar una semana" }).click();
    await expect(page.getByTestId("silenciados")).toContainText(
      "la está pasando mal",
    );
    await page.getByRole("button", { name: "Volver a mostrar" }).click();
    await expect(alert).toBeVisible();
  });

  await test.step("8. comparación en la consola", async () => {
    await menu(page, "Consola", "Cartera de clientes");
    await expect(
      page.getByTestId("fila").filter({ hasText: h.name }),
    ).toContainText("Ocupación");
    await shot("8-consola");
  });
});

test("recepción no ve plata: Inicio con accesos y pantallas cerradas", async ({
  page,
}) => {
  const { createTestUser } = await import("../helpers/supabase");
  const u = await createTestUser(admin, "e2e-recepcion");
  try {
    await admin
      .from("memberships")
      .insert({ user_id: u.id, org_id: h.orgId, role: "reception" })
      .throwOnError();
    await loginAs(page, u);
    await expect(page.getByTestId("accesos")).toBeVisible();
    await expect(page.getByTestId("panel-dueno")).toHaveCount(0);
    for (const path of [
      "/revenue",
      "/revenue/costos",
      "/revenue/tarifas",
      "/copiloto",
      "/informes",
      "/informes/huespedes",
      "/avisos",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("main"), path).not.toContainText("$");
      await expect(page.getByTestId("load-error"), path).toHaveCount(0);
    }
  } finally {
    await deleteTestUsers(admin, [u]);
  }
});
