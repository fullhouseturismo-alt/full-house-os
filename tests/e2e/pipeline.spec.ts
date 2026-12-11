// Pipeline del día 4: la consulta nueva aparece en "Nueva", se arrastra de columna (escritorio)
// o se mueve con "Mover a" (celular), y perderla exige motivo.
import { expect, test } from "@playwright/test";
import { processWhatsAppPayload } from "@/integrations/whatsapp/process";
import { deleteTestUsers, runId, type TestUser } from "../helpers/supabase";
import { textPayload } from "../helpers/whatsapp-payloads";
import { adminClient, createAgencyAdmin, loginAs } from "./helpers";

const admin = adminClient();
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

test("la consulta entra como nueva, se mueve y se pierde con motivo", async ({
  page,
  isMobile,
}, info) => {
  const waId = `549351${String(5_700_000 + (parseInt(runId(), 16) % 299_999))}`;
  threads.push(waId);
  const name = `QA Pipeline ${info.project.name}`;
  await processWhatsAppPayload(
    admin,
    textPayload({
      pid: "simulado-complejo-sierras",
      wamid: `wamid.pipe.${runId()}`,
      from: waId,
      text: "Hola, precio para 4?",
      name,
    }),
  );

  await loginAs(page, user);
  const switcher = page.getByLabel("Alojamiento");
  await switcher.selectOption(
    (await switcher
      .locator("option", { hasText: "Complejo Sierras Demo" })
      .getAttribute("value"))!,
  );
  await page.goto("/pipeline");
  const card = page.getByTestId("pipeline-card").filter({ hasText: name });
  await expect(
    page.getByRole("region", { name: "Nueva" }).getByRole("link", { name }),
  ).toBeVisible();

  if (isMobile) {
    await card.getByLabel(`Mover ${name} a`).selectOption("quoted");
  } else {
    await card.dragTo(page.getByRole("region", { name: "Cotizada" }));
  }
  await expect(
    page.getByRole("region", { name: "Cotizada" }).getByRole("link", { name }),
  ).toBeVisible();
  await expect
    .poll(
      async () =>
        (
          await admin
            .from("opportunities")
            .select(
              "stage, quoted_at, qualified_at, conversations!inner(external_thread_id)",
            )
            .eq("conversations.external_thread_id", waId)
            .single()
        ).data,
    )
    .toMatchObject({ stage: "quoted" });

  await card.getByLabel(`Mover ${name} a`).selectOption("lost");
  await expect(
    page.getByRole("heading", { name: "¿Por qué se perdió?" }),
  ).toBeVisible();
  await page.getByLabel("Le pareció caro para su presupuesto").check();
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-pipeline-perdida.png`,
  });
  await page.getByRole("button", { name: "Marcar como perdida" }).click();
  await expect(
    page.getByRole("region", { name: "Perdida" }).getByRole("link", { name }),
  ).toBeVisible();
  await expect
    .poll(
      async () =>
        (
          await admin
            .from("opportunities")
            .select(
              "stage, lost_reason, conversations!inner(external_thread_id)",
            )
            .eq("conversations.external_thread_id", waId)
            .single()
        ).data,
    )
    .toMatchObject({
      stage: "lost",
      lost_reason: "Le pareció caro para su presupuesto",
    });

  await expect(page.getByTestId("response-times")).toContainText(
    "Mañana (8 a 13)",
  );
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-pipeline.png`,
    fullPage: true,
  });
});
