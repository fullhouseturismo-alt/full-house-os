// Bandeja del día 4 sobre el número simulado de la demo: un mensaje entrante aparece solo (sin
// recargar) en menos de 3 segundos, se responde desde el panel, se toma y devuelve el control,
// y los filtros funcionan. Necesita la demo cargada (npm run db:seed).
import { expect, test } from "@playwright/test";
import { processWhatsAppPayload } from "@/integrations/whatsapp/process";
import { deleteTestUsers, runId, type TestUser } from "../helpers/supabase";
import { textPayload } from "../helpers/whatsapp-payloads";
import { adminClient, createAgencyAdmin, loginAs } from "./helpers";

const admin = adminClient();
const PID = "simulado-complejo-sierras";
let user: TestUser;
const threads: string[] = [];

test.beforeAll(async () => {
  user = await createAgencyAdmin(admin);
});

test.afterAll(async () => {
  await deleteTestUsers(admin, [user]);
  for (const waId of threads) {
    const { data: convs } = await admin
      .from("conversations")
      .select("id, guest_id")
      .eq("external_thread_id", waId);
    for (const c of convs ?? []) {
      await admin.from("opportunities").delete().eq("conversation_id", c.id);
      await admin.from("conversations").delete().eq("id", c.id);
      if (c.guest_id) {
        await admin.from("events").delete().eq("guest_id", c.guest_id);
        await admin.from("guests").delete().eq("id", c.guest_id);
      }
    }
  }
});

test("un mensaje simulado entra a la bandeja, llega otro en vivo y se responde", async ({
  page,
  isMobile,
}, info) => {
  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/capturas/${info.project.name}-${name}.png`,
      fullPage: true,
    });
  const local = String(5_600_000 + (parseInt(runId(), 16) % 399_999));
  const waId = `549351${local}`;
  threads.push(waId);
  const name = `QA Bandeja ${info.project.name}`;

  await loginAs(page, user);
  const switcher = page.getByLabel("Alojamiento");
  const demoValue = await switcher
    .locator("option", { hasText: "Complejo Sierras Demo" })
    .getAttribute("value");
  await switcher.selectOption(demoValue!);

  await page.goto("/bandeja");
  await expect(page.getByTestId("realtime-status")).toHaveAttribute(
    "data-live",
    "true",
    { timeout: 15_000 },
  );
  await shot("bandeja");

  // 1. Simulador: entra como un WhatsApp real.
  await page.getByRole("button", { name: "Simular mensaje" }).click();
  const form = page.getByTestId("simulator-form");
  await form.getByLabel("Nombre").fill(name);
  await form.getByLabel("Teléfono").fill(`351 15 ${local}`);
  await form
    .getByLabel("Mensaje")
    .fill("Hola! Tienen lugar para 2 del 9 al 12 de enero?");
  await form.getByLabel(/anuncio de Meta/).check();
  await form.getByRole("button", { name: "Mandar a la bandeja" }).click();
  await expect(form.getByRole("status")).toContainText("Mensaje simulado");
  await page.keyboard.press("Escape");

  const item = page
    .getByTestId("conversation-list")
    .getByRole("link", { name: new RegExp(name) });
  await expect(item).toBeVisible({ timeout: 10_000 });
  await expect(item).toContainText("Sin responder");
  await expect(item).toContainText("Anuncio");
  await item.click();
  await expect(page.getByTestId("conversation-title")).toHaveText(name);
  await expect(page.getByTestId("conversation-state")).toContainText(
    "Entrada gratis por anuncio",
  );
  await expect(page.getByTestId("realtime-status")).toHaveAttribute(
    "data-live",
    "true",
    { timeout: 15_000 },
  );

  // 2. Llega otro mensaje "por el webhook" con la pantalla abierta: aparece solo, en menos de 3 s.
  const started = Date.now();
  await processWhatsAppPayload(
    admin,
    textPayload({
      pid: PID,
      wamid: `wamid.e2e.${runId()}`,
      from: waId,
      text: "Somos 2 adultos y un perro",
    }),
  );
  await expect(page.getByTestId("message-list")).toContainText(
    "Somos 2 adultos y un perro",
    { timeout: 3_000 },
  );
  test
    .info()
    .annotations.push({
      type: "demora",
      description: `${Date.now() - started} ms`,
    });

  // 3. Respuesta desde el panel.
  await page
    .getByLabel("Respuesta")
    .fill(
      "Hola! Sí, tenemos la Cabaña Arroyo libre. Aceptamos mascotas chicas.",
    );
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect(page.getByTestId("message-list")).toContainText(
    "tenemos la Cabaña Arroyo libre",
  );
  await expect(page.getByTestId("conversation-state")).toContainText(
    "Atiende una persona",
  );
  const { data: out } = await admin
    .from("messages")
    .select(
      "sender_type, status, pricing_category, conversations!inner(external_thread_id)",
    )
    .eq("conversations.external_thread_id", waId)
    .eq("direction", "out")
    .single();
  expect(out).toMatchObject({
    sender_type: "human",
    status: "sent",
    pricing_category: "free_entry",
  });
  await shot("conversacion");

  // 4. Devolver al bot y volver a tomar el control.
  await page.getByRole("button", { name: "Devolver al bot" }).click();
  await expect(page.getByTestId("conversation-state")).toContainText(
    "Bot activo",
  );
  await page.getByRole("button", { name: "Tomar control" }).click();
  await expect(page.getByTestId("conversation-state")).toContainText(
    "Atiende una persona",
  );

  // 5. Filtros: ya respondida, no está en "Sin responder"; sí en "Mías".
  if (isMobile) await page.getByRole("link", { name: "Volver" }).click();
  await page.getByTestId("inbox-filters").getByRole("link", { name: "Sin responder" }).click();
  await expect(page).toHaveURL(/f=sin-responder/);
  await expect(
    page.getByTestId("conversation-list").getByText(name),
  ).toHaveCount(0);
  await page.getByTestId("inbox-filters").getByRole("link", { name: "Mías" }).click();
  await expect(
    page.getByTestId("conversation-list").getByText(name),
  ).toBeVisible();
});

test("con la ventana cerrada solo deja mandar plantillas", async ({ page }) => {
  await loginAs(page, user);
  const switcher = page.getByLabel("Alojamiento");
  await switcher.selectOption(
    (await switcher
      .locator("option", { hasText: "Complejo Sierras Demo" })
      .getAttribute("value"))!,
  );
  const { data: prop } = await admin
    .from("properties")
    .select("id")
    .eq("slug", "complejo-sierras-demo")
    .single();
  const { data: conv } = await admin
    .from("conversations")
    .select("id")
    .eq("property_id", prop!.id)
    .eq("channel", "whatsapp")
    .is("free_entry_window_expires_at", null)
    .lt("last_inbound_at", new Date(Date.now() - 3 * 86_400_000).toISOString())
    .limit(1)
    .single();
  await page.goto(`/bandeja?c=${conv!.id}`);
  await expect(page.getByTestId("conversation-state")).toContainText(
    "Ventana de 24 h cerrada",
  );
  await expect(page.getByTestId("composer")).toContainText("solo plantillas");
  await expect(page.getByLabel("Respuesta")).toHaveCount(0);
  await expect(page.getByTestId("template-preview")).toBeVisible();
});
