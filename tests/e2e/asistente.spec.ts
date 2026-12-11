// Día 5: la pantalla Asistente guarda configuración, políticas e información; en la bandeja un
// borrador del vendedor se edita y se manda, y otro se descarta. Necesita la demo cargada.
import { expect, test } from "@playwright/test";
import { ingestMessage } from "@/domain/messaging/inbound";
import type { Json } from "@/lib/supabase/database.types";
import { deleteTestUsers, runId, type TestUser } from "../helpers/supabase";
import { adminClient, createAgencyAdmin, loginAs } from "./helpers";

const admin = adminClient();
let user: TestUser;
let propertyId: string;
let orgId: string;
let originalSettings: Json;
const conversations: string[] = [];
const guests: string[] = [];

test.beforeAll(async () => {
  user = await createAgencyAdmin(admin);
  const { data } = await admin
    .from("properties")
    .select("id, org_id, settings")
    .eq("name", "Complejo Sierras Demo")
    .single();
  propertyId = data!.id;
  orgId = data!.org_id;
  originalSettings = data!.settings;
});

test.afterAll(async () => {
  await admin
    .from("properties")
    .update({ settings: originalSettings ?? {} })
    .eq("id", propertyId);
  await admin
    .from("knowledge_items")
    .delete()
    .eq("property_id", propertyId)
    .like("title", "QA %");
  for (const c of conversations) {
    await admin.from("messages").delete().eq("conversation_id", c);
    await admin.from("opportunities").delete().eq("conversation_id", c);
    await admin.from("conversations").delete().eq("id", c);
  }
  for (const g of guests) {
    await admin.from("events").delete().eq("guest_id", g);
    await admin.from("guest_identities").delete().eq("guest_id", g);
    await admin.from("guests").delete().eq("id", g);
  }
  await deleteTestUsers(admin, [user]);
});

async function selectDemo(page: import("@playwright/test").Page) {
  const switcher = page.getByLabel("Alojamiento");
  const value = await switcher
    .locator("option", { hasText: "Complejo Sierras Demo" })
    .getAttribute("value");
  await switcher.selectOption(value!);
}

test("la pantalla Asistente guarda configuración e información", async ({
  page,
}, info) => {
  await loginAs(page, user);
  await selectDemo(page);
  await page.goto("/asistente");
  await expect(page.getByRole("heading", { name: "Asistente" })).toBeVisible();

  const settings = page.getByTestId("bot-settings");
  await settings.getByLabel("Nombre con el que se presenta").fill("Sofi");
  await settings
    .getByLabel("WhatsApp del encargado, para avisos")
    .fill("351 15 555 1234");
  await settings.getByLabel("Bonus").fill("Tabla de fiambres de bienvenida");
  await settings.getByRole("button", { name: "Guardar" }).click();
  await expect(settings.getByRole("status")).toHaveText("Guardado.");

  const { data } = await admin
    .from("properties")
    .select("settings")
    .eq("id", propertyId)
    .single();
  const bot = (
    data!.settings as {
      bot: {
        assistant_name: string;
        manager_phone: string;
        sales_levers: unknown[];
      };
    }
  ).bot;
  expect(bot.assistant_name).toBe("Sofi");
  expect(bot.manager_phone).toBe("+5493515551234");
  expect(bot.sales_levers).toEqual([
    { kind: "bonus", text: "Tabla de fiambres de bienvenida", when: [] },
  ]);

  const title = `QA Estacionamiento ${info.project.name} ${runId()}`;
  const add = page.getByTestId("knowledge-new");
  await add.getByLabel("Título").fill(title);
  await add
    .getByLabel("Texto")
    .fill("Hay cochera techada sin cargo para un auto por cabaña.");
  await add.getByRole("button", { name: "Agregar" }).click();
  await expect(add.getByRole("status")).toHaveText("Agregado.");
  await expect(
    page.getByTestId("knowledge").locator(`input[value="${title}"]`),
  ).toBeVisible();

  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1);
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-asistente.png`,
    fullPage: true,
  });
});

test("un borrador del vendedor se edita y se manda, otro se descarta", async ({
  page,
}, info) => {
  const r = await ingestMessage(admin, {
    orgId,
    propertyId,
    isDemo: true,
    channel: "webchat",
    threadId: `qa-borrador-${runId()}`,
    identifiers: { anonymous_id: `qa-borrador-${runId()}` },
    profileName: `QA Borrador ${info.project.name}`,
    externalId: `qa:borrador:${runId()}`,
    sentAt: new Date().toISOString(),
    text: "Hola, tienen lugar el finde?",
  });
  if (r.duplicate) throw new Error("duplicado");
  conversations.push(r.conversationId);
  guests.push(r.guestId);
  const now = Date.now();
  await admin.from("messages").insert([
    {
      org_id: orgId,
      conversation_id: r.conversationId,
      direction: "out",
      sender_type: "ai",
      body: "Hola! Para qué fechas y cuántas personas serían?",
      draft_status: "proposed",
      status: "queued",
      sent_at: new Date(now + 1000).toISOString(),
    },
    {
      org_id: orgId,
      conversation_id: r.conversationId,
      direction: "out",
      sender_type: "ai",
      body: "Borrador que sobra",
      draft_status: "proposed",
      status: "queued",
      sent_at: new Date(now + 2000).toISOString(),
    },
  ]);

  await loginAs(page, user);
  await selectDemo(page);
  await page.goto(`/bandeja?c=${r.conversationId}`);
  const drafts = page.getByTestId("draft-actions");
  await expect(drafts).toHaveCount(2);
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-borrador.png`,
    fullPage: true,
  });

  await drafts.first().getByRole("button", { name: "Editar" }).click();
  await drafts
    .first()
    .getByLabel("Texto del borrador")
    .fill("Hola! Para qué fechas y cuántos son? Así te paso el precio.");
  await drafts.first().getByRole("button", { name: "Mandar editado" }).click();
  await expect(drafts).toHaveCount(1);
  await drafts.first().getByRole("button", { name: "Descartar" }).click();
  await expect(drafts).toHaveCount(0);

  const list = page.getByTestId("message-list");
  await expect(list).toContainText("Así te paso el precio");
  await expect(list).not.toContainText("Borrador que sobra");
  const { data: rows } = await admin
    .from("messages")
    .select("body, draft_status, meta")
    .eq("conversation_id", r.conversationId)
    .eq("direction", "out")
    .order("sent_at");
  expect(rows!.map((m) => m.draft_status).sort()).toEqual(["edited", "rejected"]);
  const edited = rows!.find((m) => m.draft_status === "edited")!;
  expect((edited.meta as { original_body: string }).original_body).toBe(
    "Hola! Para qué fechas y cuántas personas serían?",
  );
});
