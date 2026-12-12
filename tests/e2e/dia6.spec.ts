// Día 6: "Plata en la mesa" muestra tarjetas, motivos y detalle; en Asistente, "Lo que el bot no
// supo" carga una respuesta a la base de conocimiento y una sugerencia del importador se aprueba.
// Necesita la demo cargada (con supabase/seed/seguimientos.ts).
import { expect, test, type Page } from "@playwright/test";
import { deleteTestUsers, runId, type TestUser } from "../helpers/supabase";
import { adminClient, createAgencyAdmin, loginAs } from "./helpers";

const admin = adminClient();
let user: TestUser;
let propertyId: string;
let orgId: string;
const questionIds: string[] = [];
const suggestionIds: string[] = [];

test.beforeAll(async () => {
  user = await createAgencyAdmin(admin);
  const { data } = await admin
    .from("properties")
    .select("id, org_id")
    .eq("name", "Complejo Sierras Demo")
    .single();
  propertyId = data!.id;
  orgId = data!.org_id;
});

test.afterAll(async () => {
  if (questionIds.length)
    await admin.from("bot_unknown_questions").delete().in("id", questionIds);
  if (suggestionIds.length)
    await admin.from("bot_suggestions").delete().in("id", suggestionIds);
  await admin
    .from("knowledge_items")
    .delete()
    .eq("property_id", propertyId)
    .like("title", "QA %");
  await deleteTestUsers(admin, [user]);
});

async function selectDemo(page: Page) {
  const switcher = page.getByLabel("Alojamiento");
  const value = await switcher
    .locator("option", { hasText: "Complejo Sierras Demo" })
    .getAttribute("value");
  await switcher.selectOption(value!);
}

async function noHorizontalScroll(page: Page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1);
}

test("Plata en la mesa muestra lo que quedó sin seña", async ({
  page,
}, info) => {
  await loginAs(page, user);
  await selectDemo(page);
  await page.goto("/plata-en-la-mesa");
  for (const id of [
    "card-on-table",
    "card-recovered",
    "card-with-followup",
    "card-in-play",
    "reasons",
    "quotes-list",
  ]) {
    await expect(page.getByTestId(id)).toBeVisible();
  }
  await expect(page.getByTestId("demo-note")).toBeVisible();
  await expect(page.getByTestId("card-on-table")).toContainText("VERIFICADO");
  await noHorizontalScroll(page);
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-plata-en-la-mesa.png`,
    fullPage: true,
  });
  await page.goto("/plata-en-la-mesa?dias=90");
  await expect(page.getByTestId("quotes-list")).toBeVisible();
});

test("lo que el bot no supo se responde y una sugerencia se aprueba", async ({
  page,
}, info) => {
  const tag = `${info.project.name} ${runId()}`;
  const { data: q } = await admin
    .from("bot_unknown_questions")
    .insert({
      org_id: orgId,
      property_id: propertyId,
      question: `¿Tienen cochera techada? (${tag})`,
    })
    .select("id")
    .single();
  questionIds.push(q!.id);
  const { data: s } = await admin
    .from("bot_suggestions")
    .insert({
      org_id: orgId,
      property_id: propertyId,
      source: "import_text",
      kind: "knowledge",
      topic: "servicios",
      title: `QA Desayuno ${tag}`,
      content: "El desayuno se sirve de 8 a 10 en el salón.",
    })
    .select("id")
    .single();
  suggestionIds.push(s!.id);

  await loginAs(page, user);
  await selectDemo(page);
  await page.goto("/asistente");

  const card = page.getByTestId(`unknown-question-${q!.id}`);
  await expect(card).toBeVisible();
  await page.locator(`#uq-title-${q!.id}`).fill(`QA Cochera ${tag}`);
  await page
    .locator(`#uq-content-${q!.id}`)
    .fill("Hay cochera techada sin cargo, un auto por cabaña.");
  await card.getByRole("button", { name: "Guardar respuesta" }).click();
  await expect(card).toBeHidden();
  await expect
    .poll(async () => {
      const { data } = await admin
        .from("bot_unknown_questions")
        .select("status, knowledge_item_id")
        .eq("id", q!.id)
        .single();
      return data?.status === "answered" && data.knowledge_item_id !== null;
    })
    .toBe(true);

  const sug = page.getByTestId(`suggestion-${s!.id}`);
  await expect(sug).toBeVisible();
  await page.getByTestId(`suggestion-approve-${s!.id}`).click();
  await expect(sug).toBeHidden();
  await expect
    .poll(async () => {
      const { data } = await admin
        .from("bot_suggestions")
        .select("status")
        .eq("id", s!.id)
        .single();
      return data?.status;
    })
    .toBe("approved");

  await noHorizontalScroll(page);
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-asistente-aprendizaje.png`,
    fullPage: true,
  });
});
