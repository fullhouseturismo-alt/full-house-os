// Los pasos para conocer y probar el vendedor IA, tal como se los pasamos a Matías: cómo trabaja,
// políticas, información, importar y aprobar, el simulador de WhatsApp y "Lo que el bot no supo".
// Solo con el menú y los nombres que se leen en pantalla, en un alojamiento descartable.
// Usa Claude de verdad: unos 8 centavos de dólar por corrida.
// En la app publicada: E2E_BASE_URL=https://full-house-os.vercel.app npm run e2e -- recorrido-vendedor
import { expect, test, type Page } from "@playwright/test";
import { runSellerTurn } from "@/ai/seller/reply";
import { deleteTestUsers, type TestUser } from "../helpers/supabase";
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
test.describe.configure({ mode: "serial" });

const admin = adminClient();
const REPLY = 120_000;
let h: WebHotel;
let matias: TestUser;
let phones = 0;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  matias = await createAgencyAdmin(admin);
  await admin
    .from("integrations")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      provider: "whatsapp",
      status: "active",
      external_ids: { mode: "mock", phone_number_id: `e2e-${h.run}` },
    })
    .throwOnError();
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [matias]);
  await deleteWebHotel(admin, h);
});

async function menu(page: Page, name: string) {
  const open = page.getByRole("button", { name: "Abrir menú" });
  if (await open.isVisible()) await open.click();
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}
async function shot(page: Page, project: string, name: string) {
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(wide, "la pantalla no se corre para el costado").toBeLessThanOrEqual(
    1,
  );
  await page.screenshot({
    path: `test-results/capturas/${project}-vendedor-${name}.png`,
    fullPage: true,
  });
}

/** Bandeja > Simular mensaje > Mandar a la bandeja, y abre la conversación. */
async function simulate(page: Page, name: string, text: string) {
  await menu(page, "Bandeja");
  await page.getByRole("button", { name: "Simular mensaje" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Nombre").fill(name);
  await sheet
    .getByLabel("Teléfono")
    .fill(`351 15 ${String(Date.now()).slice(-6)}${++phones % 10}`);
  await sheet.getByLabel("Mensaje").fill(text);
  await sheet.getByRole("button", { name: "Mandar a la bandeja" }).click();
  await expect(sheet.getByRole("status")).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await page.getByRole("link", { name: new RegExp(name) }).click();
  await expect(page.getByTestId("conversation-title")).toHaveText(name);
  // En la compu, el vendedor queda en la cola de Trigger.dev: acá se llama directo.
  if (process.env.E2E_BASE_URL) return;
  const { data } = await admin
    .from("messages")
    .select("id, conversation_id, conversations!inner(property_id)")
    .eq("conversations.property_id", h.propertyId)
    .eq("direction", "in")
    .order("created_at", { ascending: false })
    .limit(1)
    .single()
    .throwOnError();
  await runSellerTurn(admin, data!.conversation_id, {
    triggerMessageId: data!.id,
  });
}

test("configurar, probar y enseñarle al vendedor", async ({ page }, info) => {
  test.setTimeout(600_000);
  const project = info.project.name;
  await loginAs(page, matias);
  await pickProperty(page, h.name);

  // 1. Cómo trabaja: arranca en sombra. Nombre y tono.
  await menu(page, "Asistente");
  await expect(page.getByText("Modo: Sombra")).toBeVisible();
  const settings = page.getByTestId("bot-settings");
  await expect(settings.getByLabel("Modo").locator("option")).toHaveText([
    "Apagado",
    "Sombra (todo queda en borrador)",
    "Copiloto (manda lo simple)",
    "Piloto automático",
  ]);
  await settings.getByLabel("Nombre con el que se presenta").fill("Sol");
  await settings.getByLabel("Frases de la casa").fill("Te esperamos con mate");
  // Siempre trata de vos: la opción de usted ya no existe.
  await expect(settings.getByLabel("Tratar de usted")).toHaveCount(0);
  await settings.getByLabel("Puede usar emojis").check();
  await settings.getByRole("button", { name: "Guardar" }).click();
  await expect(settings.getByRole("status")).toHaveText("Guardado.");

  // La demora: de fábrica 4 a 20, con tope de 2 a 30.
  const short = settings.getByLabel("Demora en mensajes cortos (segundos)");
  const long = settings.getByLabel("Demora en mensajes largos (segundos)");
  await expect(short).toHaveValue("4");
  await expect(long).toHaveValue("20");
  const delay = async () =>
    (
      await admin
        .from("properties")
        .select("settings->bot->reply_delay")
        .eq("id", h.propertyId)
        .single()
        .throwOnError()
    ).data!.reply_delay;
  const save = settings.getByRole("button", { name: "Guardar" });
  for (const [field, bad, good] of [
    [short, "1", "4"],
    [long, "31", "20"],
  ] as const) {
    await field.fill(bad);
    await save.click();
    // El navegador no deja mandar el formulario.
    expect(
      await field.evaluate((el) => (el as HTMLInputElement).validity.valid),
    ).toBe(false);
    await field.fill(good);
  }
  await short.fill("25");
  await save.click();
  await expect(settings.getByRole("status")).toContainText(
    "La demora va de 2 a 30 segundos",
  );
  expect(await delay()).toEqual({ min: 4, max: 20 });
  await short.fill("30");
  await long.fill("30");
  await save.click();
  await expect(settings.getByRole("status")).toHaveText("Guardado.");
  expect(await delay()).toEqual({ min: 30, max: 30 });

  // 2. Políticas.
  const policies = page.getByTestId("policies");
  for (const [label, text] of [
    ["Ingreso", "Desde las 14."],
    ["Salida", "Hasta las 10."],
    ["Cancelación", "Sin cargo hasta 15 días antes de llegar."],
    ["Chicos", "Solo recibimos mayores de 15 años."],
    ["Mascotas", "Aceptamos una mascota chica por cabaña, avisando antes."],
  ] as const)
    await policies.getByLabel(label, { exact: true }).fill(text);
  await policies.getByRole("button", { name: "Guardar" }).click();
  await expect(policies.getByRole("status")).toBeVisible();
  await expect(policies.getByRole("status")).toHaveText(/guard/i);

  // 3. Información: a mano, e importada con aprobación.
  const add = page.getByTestId("knowledge-new");
  await add.getByLabel("Título").fill("Cómo llegar");
  await add.getByLabel("Texto").fill("A 2 km del centro, por la costanera.");
  await add.getByRole("button", { name: "Agregar" }).click();
  await expect(add.getByRole("status")).toHaveText("Agregado.");
  const importer = page.getByTestId("knowledge-import");
  await importer
    .getByLabel("Texto", { exact: true })
    .fill("La pileta es climatizada y abre de noviembre a marzo, de 10 a 20.");
  await importer.getByRole("button", { name: "Armar borrador" }).click();
  const review = page.getByTestId("suggestions");
  const approve = review.getByRole("button", { name: "Aprobar", exact: true });
  await expect(approve.first()).toBeVisible({ timeout: REPLY });
  await shot(page, project, "asistente");
  const pending = await approve.count();
  await approve.first().click();
  await expect(approve).toHaveCount(pending - 1, { timeout: 30_000 });
  await expect(
    page.getByTestId("knowledge").getByText(/climatizada/),
  ).toHaveCount(1);

  // 3 bis. "Probar como huésped": cotiza sin link, y el link de prueba sale recién con el sí.
  const chat = page.getByTestId("test-chat");
  if (project === "celular")
    await page.getByRole("button", { name: "Probar como huésped" }).click();
  const replies = chat.getByTestId("test-reply");
  const ask = async (text: string, n: number) => {
    await chat.getByLabel("Mensaje del huésped").fill(text);
    await chat.getByRole("button", { name: "Mandar" }).click();
    await expect(replies).toHaveCount(n, { timeout: REPLY });
  };
  await ask(
    `Hola! Tienen lugar para 2 adultos del ${h.day(5)} al ${h.day(8)}?`,
    1,
  );
  await expect(replies.nth(0).locator("strong")).toContainText("300.000");
  await expect(replies.nth(0).getByRole("link")).toHaveCount(0);
  await ask("Dale, la quiero. Soy Martina Ríos, pasame el link", 2);
  await expect(replies.nth(1).getByRole("link")).toHaveCount(1);
  // El punto final de la frase no es parte del link.
  await expect(replies.nth(1).getByRole("link")).toHaveAttribute(
    "href",
    /\/r\/pago\/prueba$/,
  );
  await page.screenshot({
    path: `test-results/capturas/${project}-vendedor-prueba.png`,
  });
  if (project === "celular")
    await chat.getByRole("button", { name: "Cerrar la prueba" }).click();

  // 4. En sombra: escribe un borrador y no manda nada hasta que se aprueba.
  await simulate(
    page,
    "Martina Ríos",
    `Hola! Tienen lugar para 2 adultos del ${h.day(5)} al ${h.day(8)}?`,
  );
  const list = page.getByTestId("message-list");
  const drafts = page.getByTestId("draft-actions");
  await expect(drafts.first()).toBeVisible({ timeout: REPLY });
  await expect(list).toContainText("(borrador)");
  await expect(list).toContainText("300.000");
  await shot(page, project, "borrador");
  for (let left = await drafts.count(); left > 0; left--) {
    await drafts.first().getByRole("button", { name: "Aprobar" }).click();
    await expect(drafts).toHaveCount(left - 1, { timeout: 30_000 });
  }
  await expect(list).not.toContainText("(borrador)");

  // 5. Algo que no sabe: lo pregunta en "Lo que el bot no supo" y se le carga la respuesta.
  await simulate(page, "Pablo Sosa", "Hola, tienen sauna en el complejo?");
  await expect(drafts.first()).toBeVisible({ timeout: REPLY });
  await expect(page.getByTestId("conversation-state")).toContainText(
    "Pidió una persona",
    { timeout: 30_000 },
  );
  await menu(page, "Asistente");
  const unknown = page.getByTestId("unknown-questions");
  await expect(unknown.getByText(/sauna/i).first()).toBeVisible();
  await expect(
    unknown.getByRole("link", { name: "Ver conversación" }),
  ).toBeVisible();
  await shot(page, project, "no-supo");
  await unknown
    .getByLabel("Respuesta")
    .fill("Sí, hay sauna seco sin cargo, de 17 a 21, con turno.");
  await unknown.getByRole("button", { name: "Guardar respuesta" }).click();
  await expect(
    unknown.getByText("Por ahora no hay preguntas pendientes."),
  ).toBeVisible({ timeout: 30_000 });

  // 6. Piloto automático: contesta solo, con lo que le acabamos de enseñar y con las políticas.
  await settings.getByLabel("Modo").selectOption("Piloto automático");
  await settings.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Modo: Piloto automático")).toBeVisible();
  await simulate(
    page,
    "Carla Vega",
    "Hola! Tienen sauna? Y podemos ir con un nene de 6?",
  );
  await expect(list).toContainText(/17/, { timeout: REPLY });
  // Puede contestar en dos mensajes, y espera antes de cada uno.
  await expect(list).toContainText(/15 años/, { timeout: REPLY });
  await expect(drafts).toHaveCount(0);
  await shot(page, project, "piloto");
  // Esperó de verdad los 30 segundos que le pusimos.
  const { data: runs } = await admin
    .from("ai_runs")
    .select("created_at, conversation_id")
    .eq("property_id", h.propertyId)
    .eq("purpose", "seller_reply")
    .order("created_at", { ascending: false })
    .limit(1)
    .throwOnError();
  const { data: sent } = await admin
    .from("messages")
    .select("created_at")
    .eq("conversation_id", runs![0]!.conversation_id!)
    .eq("sender_type", "ai")
    .order("created_at")
    .limit(1)
    .throwOnError();
  const waited =
    Date.parse(sent![0]!.created_at) - Date.parse(runs![0]!.created_at);
  expect(waited).toBeGreaterThan(28_000);

  // 7. Y se frena.
  await menu(page, "Asistente");
  await page.getByRole("button", { name: "Pasar a sombra ahora" }).click();
  await expect(page.getByText("Modo: Sombra")).toBeVisible();
});
