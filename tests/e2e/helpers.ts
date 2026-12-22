// Login de prueba para Playwright: crea un usuario .test, inicia sesión con la API
// y entra por /auth/callback como si viniera del link mágico.
import { expect, type Page, type Request } from "@playwright/test";
import {
  adminClient,
  createTestUser,
  type Db,
  type TestUser,
} from "../helpers/supabase";

export async function createAgencyAdmin(admin: Db): Promise<TestUser> {
  const user = await createTestUser(admin, "e2e");
  const { data: agency, error } = await admin
    .from("organizations")
    .select("id")
    .eq("slug", "full-house")
    .single();
  if (error) throw error;
  const { error: mError } = await admin
    .from("memberships")
    .insert({ user_id: user.id, org_id: agency.id, role: "agency_admin" });
  if (mError) throw mError;
  return user;
}

export async function loginAs(page: Page, user: TestUser) {
  const { data } = await user.client.auth.getSession();
  const session = data.session;
  if (!session) throw new Error("El usuario de prueba no tiene sesión");
  const hash = new URLSearchParams({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_in: String(session.expires_in),
    expires_at: String(session.expires_at ?? ""),
    token_type: "bearer",
    type: "magiclink",
  });
  await page.goto(`/auth/callback#${hash.toString()}`);
  await page.waitForURL((url) => url.pathname === "/");
}

/** Elige el alojamiento y espera a que quede guardado: si se cambia de página antes, abre otro. */
export async function pickProperty(page: Page, name: string) {
  const switcher = page.getByLabel("Alojamiento");
  const value = (await switcher
    .locator("option", { hasText: name })
    .getAttribute("value"))!;
  await expect(async () => {
    if ((await switcher.inputValue()) !== value) {
      const saved = page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          Boolean(r.request().headers()["next-action"]),
        { timeout: 10_000 },
      );
      await Promise.all([saved, switcher.selectOption(value)]);
    }
    await expect(switcher).toBeEnabled();
    await expect(switcher).toHaveValue(value);
  }).toPass({ timeout: 40_000 });
  // Si ya venía elegido por ser el primero de la lista, no se guardó: otra prueba que cree un hotel
  // en paralelo podría quedar primera y cambiar la pantalla.
  await page
    .context()
    .addCookies([
      { name: "fhos_property", value, url: new URL("/", page.url()).href },
    ]);
}

/**
 * Abre una pantalla. Si el navegador de pruebas se queda sin memoria (pasa al recorrer muchas
 * seguidas), la abre de nuevo una vez. Cualquier otra falla sigue siendo una falla.
 */
export async function openPage(page: Page, url: string) {
  let starved = false;
  const onFail = (r: Request) => {
    if (r.failure()?.errorText.includes("ERR_INSUFFICIENT_RESOURCES"))
      starved = true;
  };
  page.on("requestfailed", onFail);
  try {
    const go = () => page.goto(url, { waitUntil: "load" });
    const first = await go().catch((e: unknown) => {
      if (!String(e).includes("ERR_INSUFFICIENT_RESOURCES")) throw e;
      starved = true;
      return null;
    });
    return starved ? await go() : first;
  } finally {
    page.off("requestfailed", onFail);
  }
}

export { adminClient };

/** Una campaña de pauta del alojamiento, para abrir su pantalla. */
export async function demoCampaign(admin: Db, propertyId: string) {
  const { data, error } = await admin
    .from("ad_campaigns")
    .select("id, ad_accounts!inner(property_id)")
    .eq("ad_accounts.property_id", propertyId)
    .order("name")
    .limit(1)
    .single();
  if (error) throw error;
  return data.id;
}

/** Una pieza de la biblioteca del alojamiento, para abrir su pantalla. */
export async function demoCreative(admin: Db, propertyId: string) {
  const { data, error } = await admin
    .from("creatives")
    .select("id")
    .eq("property_id", propertyId)
    .order("created_at")
    .order("id")
    .limit(1)
    .single();
  if (error) throw error;
  return data.id;
}

/** El cierre de ayer se habilita a las 3:00 de Argentina: de madrugada la pantalla lo avisa. */
export function beforeDailyCloseHour(now = new Date()): boolean {
  const h = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hourCycle: "h23",
      timeZone: "America/Argentina/Buenos_Aires",
    }).format(now),
  );
  return h < 3;
}
