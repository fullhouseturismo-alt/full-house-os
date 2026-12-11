// Criterio de terminado del día 3: una visita desde un anuncio de Meta que completa el
// formulario de /demo-web termina en una ficha con fbclid, UTM, page_view y form_submit, y
// el mismo teléfono escrito distinto no crea otra ficha. Después se revisa la ficha 360.
import { expect, test } from "@playwright/test";
import { deleteTestUsers, runId, type TestUser } from "../helpers/supabase";
import { adminClient, createAgencyAdmin, loginAs } from "./helpers";

const admin = adminClient();
let user: TestUser;
const created: string[] = [];

test.beforeAll(async () => {
  user = await createAgencyAdmin(admin);
});

test.afterAll(async () => {
  await deleteTestUsers(admin, [user]);
  for (const id of created) {
    const { data: ids } = await admin
      .from("guest_identities")
      .select("value")
      .eq("guest_id", id)
      .eq("kind", "anonymous_id");
    await admin
      .from("events")
      .delete()
      .in(
        "anonymous_id",
        (ids ?? []).map((i) => i.value),
      );
    await admin.from("guests").delete().eq("id", id);
  }
});

test("la web de prueba crea la ficha con su origen y no duplica el teléfono", async ({
  page,
  browser,
  isMobile,
}, info) => {
  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/capturas/${info.project.name}-${name}.png`,
      fullPage: true,
    });
  // Número único por corrida, con la característica de Córdoba.
  const local = String(5_500_000 + (parseInt(runId(), 16) % 499_999));
  const name = `QA Rastreo ${info.project.name}`;
  const fbclid = `TEST${runId()}`;

  await page.goto(
    `/demo-web?utm_source=meta&utm_campaign=test&fbclid=${fbclid}`,
  );
  await expect(page.getByTestId("whatsapp-button")).toHaveAttribute(
    "href",
    /ref%3A[A-Z0-9]{6}/,
  );
  await page.getByLabel("Nombre").fill(name);
  await page
    .getByLabel("WhatsApp")
    .fill(`0351 15 ${local.slice(0, 3)}-${local.slice(3)}`);
  await page
    .getByLabel("Email (opcional)")
    .fill(`qa.rastreo.${runId()}@demo.test`);
  await shot("demo-web");
  await page.getByRole("button", { name: "Pedir cotización" }).click();
  await expect(page.getByRole("status")).toContainText("Gracias");

  const { data: identity } = await admin
    .from("guest_identities")
    .select("guest_id")
    .eq("kind", "fbclid")
    .eq("value", fbclid)
    .single();
  const guestId = identity!.guest_id;
  created.push(guestId);
  const { data: events } = await admin
    .from("events")
    .select("name, utm, click_ids, confidence")
    .eq("guest_id", guestId);
  const names = (events ?? []).map((e) => e.name);
  expect(names).toContain("page_view");
  expect(names).toContain("form_submit");
  const submit = events!.find((e) => e.name === "form_submit")!;
  expect(submit.utm).toMatchObject({
    utm_source: "meta",
    utm_campaign: "test",
  });
  expect(submit.click_ids).toMatchObject({ fbclid });
  expect(submit.confidence).toBe("verified");

  // Segunda visita, otro navegador, mismo número escrito con +54 9.
  const other = await browser.newContext();
  const page2 = await other.newPage();
  await page2.goto(
    `${info.project.use.baseURL ?? "http://localhost:3000"}/demo-web`,
  );
  await page2.getByLabel("Nombre").fill(name);
  await page2.getByLabel("WhatsApp").fill(`+54 9 351 ${local}`);
  await page2.getByRole("button", { name: "Pedir cotización" }).click();
  await expect(page2.getByRole("status")).toContainText("Gracias");
  await other.close();

  const { data: same } = await admin
    .from("guests")
    .select("id")
    .eq("phone_e164", `+549351${local}`);
  expect(same).toHaveLength(1);
  const { count } = await admin
    .from("events")
    .select("id", { count: "exact", head: true })
    .eq("guest_id", guestId)
    .eq("name", "form_submit");
  expect(count).toBe(2);

  // Ficha 360 desde el panel.
  await loginAs(page, user);
  await page.goto(`/huespedes/${guestId}`);
  await expect(page.getByTestId("guest-name")).toHaveText(name);
  await expect(page.getByTestId("guest-origin")).toContainText("Meta");
  await expect(page.getByTestId("guest-origin")).toContainText("VERIFICADO");
  await expect(page.getByTestId("guest-identities")).toContainText(fbclid);
  await expect(page.getByTestId("guest-timeline")).toContainText(
    "Completó un formulario",
  );
  await expect(page.getByTestId("guest-consents")).toContainText("Sí, desde");
  await shot("ficha-360");
  if (!isMobile) {
    await page
      .getByRole("link", { name: "Reservas", exact: true })
      .last()
      .click();
    await expect(page).toHaveURL(/ver=reservas/);
  }
});

test("la ficha de un huésped de la demo muestra reservas y la lista filtra", async ({
  page,
}, info) => {
  await loginAs(page, user);
  const switcher = page.getByLabel("Alojamiento");
  const demoValue = await switcher
    .locator("option", { hasText: "Complejo Sierras Demo" })
    .getAttribute("value");
  await switcher.selectOption(demoValue!);
  await page.goto("/huespedes?filtro=con-estadias");
  await expect(
    page.getByTestId("guest-list").locator("tbody tr").first(),
  ).toBeVisible();
  await page.getByTestId("guest-list").locator("tbody tr a").first().click();
  await expect(page).toHaveURL(/\/huespedes\/[0-9a-f-]{36}/);
  await page.goto(`${page.url()}?ver=reservas`);
  await expect(page.getByText(/noches?/).first()).toBeVisible();
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-ficha-demo.png`,
    fullPage: true,
  });
});
