// Login de prueba para Playwright: crea un usuario .test, inicia sesión con la API
// y entra por /auth/callback como si viniera del link mágico.
import type { Page } from "@playwright/test";
import { adminClient, createTestUser, type Db, type TestUser } from "../helpers/supabase";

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

export { adminClient };
