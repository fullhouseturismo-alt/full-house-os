// Los pasos de prueba del día 18, tal como se los pasamos a Matías en PROGRESS.md: solo con el menú y
// los botones por el nombre que se lee en pantalla. Usa un alojamiento descartable y lo borra al final.
// Pide un brief de verdad a Claude: cuesta unos 8 centavos de dólar por corrida.
// En la app publicada: E2E_BASE_URL=https://full-house-os.vercel.app npm run e2e -- recorrido-dia-18
import { expect, test, type Page } from "@playwright/test";
import { seedAds, type TestAds } from "../helpers/ads";
import {
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from "../helpers/supabase";
import {
  createWebHotel,
  deleteWebHotel,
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
let ads: TestAds;
let matias: TestUser;
let owner: TestUser;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  // Provincia propia: Consola la compara con parecidos, y otra prueba puede haber dejado hoteles.
  await admin
    .from("properties")
    .update({ province: `Prueba ${h.run}` })
    .eq("id", h.propertyId)
    .throwOnError();
  ads = await seedAds(admin, h, 20);
  matias = await createAgencyAdmin(admin);
  owner = await createTestUser(admin, "e2e-duenio");
  await admin
    .from("memberships")
    .insert({ user_id: owner.id, org_id: h.orgId, role: "owner" })
    .throwOnError();
  await admin
    .from("personas")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      name: "Parejas de escapada",
      description: "Parejas de Córdoba que vienen dos noches a descansar.",
      size: 12,
      traits: { origen: "Córdoba", meses: "mayo a agosto" },
      brief: { values: "El silencio", buys: "Desayuno", approach: "Directo" },
    })
    .throwOnError();
});
test.afterAll(async () => {
  const folder = `${h.orgId}/${h.propertyId}`;
  const bucket = admin.storage.from("creatives");
  const { data } = await bucket.list(folder);
  if (data?.length) await bucket.remove(data.map((f) => `${folder}/${f.name}`));
  await deleteTestUsers(admin, [matias, owner]);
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
const tab = async (page: Page, name: string, title = name) => {
  await page
    .getByRole("navigation", { name: "Secciones" })
    .getByRole("link", { name, exact: true })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
};

/** Encabezado de un MP4: alcanza para probar la subida sin cargar un video de verdad. */
const video = {
  name: "atardecer.mp4",
  mimeType: "video/mp4",
  buffer: Buffer.concat([
    Buffer.from([0, 0, 0, 24]),
    Buffer.from("ftypmp42"),
    Buffer.alloc(2048),
  ]),
};

test("los pasos del día 18", async ({ page }, info) => {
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

  await test.step("1. pedir un brief", async () => {
    await menu(page, "Creativos");
    await tab(page, "Pedir un brief");
    await page
      .getByLabel("Para quién")
      .selectOption({ label: "Parejas de escapada" });
    await page
      .getByLabel("Formato")
      .selectOption({ label: "Reel, segundo a segundo" });
    await shot("1-pedir");
    await page.getByRole("button", { name: "Armar el brief" }).click();
    await expect(page.getByTestId("brief")).toBeVisible({ timeout: 280_000 });
    await expect(page.getByTestId("brief")).toContainText("Remate");
    await expect(page.getByTestId("texto")).toHaveCount(5);
    await shot("1-brief");
  });

  await test.step("2. subir el video y armar el anuncio", async () => {
    await expect(page.getByTestId("armar")).toContainText(
      "Primero subí la foto o el video",
    );
    await page.getByLabel("Foto o video").setInputFiles(video);
    await page.getByRole("button", { name: "Subir archivo" }).click();
    const form = page.getByTestId("armar-anuncio");
    await expect(form).toBeVisible({ timeout: 30_000 });
    await form.getByLabel("Conjunto de anuncios").selectOption({ index: 1 });
    await form.getByLabel("Título").fill("20% de descuento");
    await form.getByRole("button", { name: "Subir en pausa" }).click();
    await expect(page.getByTestId("armar-anuncio-error")).toContainText(
      "El precio no se toca",
    );
    await form.getByLabel("Texto de base").selectOption({ index: 1 });
    await form.getByRole("button", { name: "Subir en pausa" }).click();
    await expect(page.getByTestId("armar-anuncio-ok")).toContainText(
      "en pausa",
    );
    await shot("2-anuncio");
  });

  await test.step("3. aprobar", async () => {
    await tab(page, "Para aprobar");
    const ad = page.getByTestId("anuncio");
    await expect(ad).toContainText("En pausa, espera aprobación");
    await expect(ad).toContainText("Simulado");
    await expect(ad).toContainText("| Parejas de escapada |");
    await shot("3-pendiente");
    await ad.getByRole("button", { name: "Aprobar y activar" }).click();
    await ad.getByRole("button", { name: "Sí, confirmar" }).click();
    await expect(page.getByTestId("aprobados")).toContainText(
      `Lo aprobó ${matias.email}`,
    );
    await shot("3-aprobado");
  });

  await test.step("4. objetivos y una regla en modo prueba", async () => {
    await menu(page, "Pauta");
    await tab(page, "Reglas", "Reglas de pauta");
    await page.getByLabel("Por una seña (ARS)").fill("3.000");
    await page.getByRole("button", { name: "Guardar objetivos" }).click();
    await expect(page.getByText("Objetivos guardados.")).toBeVisible();
    await page
      .getByTestId("plantillas")
      .getByRole("listitem")
      .filter({ hasText: "sin ninguna seña" })
      .getByRole("link", { name: "Usar esta" })
      .click();
    await expect(page.getByLabel("Nombre")).toHaveValue(
      "Gastó 2 veces el objetivo sin ninguna seña",
    );
    await page.getByRole("button", { name: "Guardar en modo prueba" }).click();
    const rule = page.getByTestId("fila-regla");
    await expect(rule).toContainText("Modo prueba");
    await page.getByRole("button", { name: "Revisar ahora" }).click();
    await expect(page.getByTestId("revisar-ok")).toContainText(
      "No se tocó la cuenta.",
    );
    await expect(page.getByTestId("corrida").first()).toContainText(
      "Habría pausado",
    );
    await shot("4-reglas");
    const { data } = await admin
      .from("ads")
      .select("status")
      .in("external_id", ads.ads)
      .throwOnError();
    expect(data.map((a) => a.status)).toEqual(["ACTIVE", "ACTIVE", "ACTIVE"]);
  });

  await test.step("5. consola", async () => {
    await menu(page, "Consola", "Cartera de clientes");
    const card = page.getByTestId("fila").filter({ hasText: h.name });
    for (const text of [
      "Señas del mes",
      "ROAS real",
      "Salud del asistente",
      "Presupuesto de IA",
      "Presupuesto de WhatsApp",
    ])
      await expect(card).toContainText(text);
    await card.getByText(/^Contra otros/).click();
    await expect(card.getByTestId("pares")).toContainText(
      "Hacen falta al menos 3 parecidos",
    );
    await shot("5-consola");
    await card.getByRole("button", { name: `Abrir ${h.name}` }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Avisos" }),
    ).toBeVisible();
  });
});

test("el dueño arma, pero no activa anuncios ni reglas", async ({ page }) => {
  test.setTimeout(120_000);
  await loginAs(page, owner);
  const { data: c } = await admin
    .from("creatives")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      name: "Foto del deck",
      kind: "image",
      format: "static",
      status: "approved",
    })
    .select("id")
    .single()
    .throwOnError();
  const { data: set } = await admin
    .from("ad_sets")
    .select("id")
    .eq("external_id", ads.sets[0])
    .single()
    .throwOnError();
  await admin
    .from("ad_publications")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      creative_id: c.id,
      ad_set_id: set.id,
      ad_name: "FH | Prueba del dueño",
      headline: "Deck sobre el arroyo",
      body: "Si son una pareja que duerme poco, escribinos.",
      wa_message: "Hola, iríamos del __ al __ y somos __ personas.",
      ad_code: h.run
        .replace(/[^a-z0-9]/gi, "")
        .toUpperCase()
        .padEnd(6, "X")
        .slice(-6),
      status: "paused",
      simulated: true,
      external_ad_id: `sim-${h.run}`,
    })
    .throwOnError();
  await menu(page, "Creativos");
  await tab(page, "Para aprobar");
  await expect(page.getByTestId("anuncio").first()).toContainText(
    "Lo activa Full House.",
  );
  await expect(
    page.getByRole("button", { name: "Aprobar y activar" }),
  ).toHaveCount(0);
  await admin
    .from("automation_rules")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      name: "Regla del dueño",
      action: "alert",
      active: true,
    })
    .throwOnError();
  await menu(page, "Pauta");
  await tab(page, "Reglas", "Reglas de pauta");
  await expect(
    page.getByTestId("fila-regla").filter({ hasText: "Regla del dueño" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Que actúe" })).toHaveCount(0);
});
