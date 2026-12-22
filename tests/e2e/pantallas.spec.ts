// Recorre todas las pantallas en celular y en escritorio: cargan, no se rompen y no se van de ancho.
// Solo mira la demo, no cambia nada.
import { expect, test, type Page } from "@playwright/test";
import { deleteTestUsers, type TestUser } from "../helpers/supabase";
import {
  adminClient,
  createAgencyAdmin,
  loginAs,
  openPage,
  pickProperty,
  demoCampaign,
  demoCreative,
} from "./helpers";
import {
  createWebHotel,
  createWebQuote,
  deleteWebHotel,
  type WebHotel,
} from "../helpers/web-hotel";
import { seedCampaign, seedStay } from "../helpers/email";
import { SCREENS, type Ids } from "./pantallas";

const admin = adminClient();
let user: TestUser;
let ids: Ids;
let web: WebHotel;

test.beforeAll(async () => {
  user = await createAgencyAdmin(admin);
  const { data: prop } = await admin
    .from("properties")
    .select("id")
    .eq("name", "Complejo Sierras Demo")
    .single();
  const { data: r } = await admin
    .from("reservations")
    .select("id, guest_id, guest_token")
    .eq("property_id", prop!.id)
    .eq("status", "confirmed")
    .gte("check_in", new Date().toISOString().slice(0, 10))
    .not("guest_id", "is", null)
    .order("check_in")
    .limit(1)
    .single();
  const { data: unit } = await admin
    .from("units")
    .select("code")
    .eq("property_id", prop!.id)
    .eq("active", true)
    .limit(1)
    .single();
  const { data: q } = await admin
    .from("quotes")
    .select("id")
    .eq("property_id", prop!.id)
    .neq("created_by_type", "web")
    .limit(1)
    .single();
  web = await createWebHotel(admin);
  const { sendId } = await seedCampaign(
    admin,
    web,
    await seedStay(admin, web, { n: 1 }),
  );
  const { data: signup } = await admin
    .from("email_signups")
    .insert({
      org_id: web.orgId,
      property_id: web.propertyId,
      email: `alta-${web.run}@example.com`,
      text_shown: "Quiero recibir novedades",
    })
    .select("id")
    .single();
  const { data: emailCampaign } = await admin
    .from("email_campaigns")
    .select("id")
    .eq("property_id", prop!.id)
    .eq("status", "sent")
    .limit(1)
    .single();
  ids = {
    reservation: r!.id,
    campaign: await demoCampaign(admin, prop!.id),
    creative: await demoCreative(admin, prop!.id),
    emailCampaign: emailCampaign!.id,
    emailSend: sendId,
    signup: signup!.id,
    guest: r!.guest_id!,
    token: r!.guest_token!,
    unitCode: unit!.code,
    quote: q!.id,
    slug: web.slug,
    webSearch: `in=${web.day(10)}&out=${web.day(12)}&adults=2&type=${web.typeId}&plan=${web.planId}`,
    webQuote: await createWebQuote(admin, web),
  };
});

test.afterAll(async () => {
  await deleteTestUsers(admin, [user]);
  await deleteWebHotel(admin, web);
});

/** Cada pantalla en su pestaña: muchas seguidas en la misma dejan al navegador sin recursos. */
async function visit(from: Page, route: string) {
  const page = await from.context().newPage();
  const errors: string[] = [];
  const onError = (e: Error) => errors.push(e.message);
  page.on("pageerror", onError);
  const res = await openPage(page, SCREENS[route].url(ids));
  expect.soft(res?.status(), `${route}: responde`).toBeLessThan(400);
  await page.waitForLoadState("load");
  await expect
    .soft(
      page
        .locator(SCREENS[route].access === "panel" ? "h1, h2" : "h1, h2, p")
        .first(),
      `${route}: muestra algo`,
    )
    .toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect
    .soft(width, `${route}: no se va de ancho`)
    .toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1);
  expect.soft(errors, `${route}: sin errores`).toEqual([]);
  await page.close();
}

const of = (access: string) =>
  Object.keys(SCREENS).filter((r) => SCREENS[r].access === access);

test("las pantallas del panel", async ({ page }) => {
  test.setTimeout(300_000);
  await loginAs(page, user);
  await pickProperty(page, "Complejo Sierras Demo");
  await expect(
    page.getByText("Estás viendo datos de demostración"),
  ).toBeVisible();
  for (const route of of("panel")) await visit(page, route);
});

test("las pantallas públicas", async ({ page }) => {
  test.setTimeout(120_000);
  for (const route of of("public")) await visit(page, route);
});
