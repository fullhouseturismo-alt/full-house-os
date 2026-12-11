// Chat web del día 4: el visitante escribe desde el globito de /demo-web, el mensaje entra a la
// bandeja como "Chat web" con su oportunidad, y la respuesta del equipo vuelve al globito.
import { expect, test } from "@playwright/test";
import { sendToConversation } from "@/integrations/channels";
import { adminClient } from "./helpers";

const admin = adminClient();
const created: string[] = [];

test.afterAll(async () => {
  for (const id of created) {
    const { data: c } = await admin
      .from("conversations")
      .select("guest_id")
      .eq("id", id)
      .single();
    await admin.from("opportunities").delete().eq("conversation_id", id);
    await admin.from("conversations").delete().eq("id", id);
    if (c?.guest_id) {
      await admin.from("events").delete().eq("guest_id", c.guest_id);
      await admin.from("consents").delete().eq("guest_id", c.guest_id);
      await admin.from("guest_identities").delete().eq("guest_id", c.guest_id);
      await admin.from("guests").delete().eq("id", c.guest_id);
    }
  }
});

test("el visitante escribe por el chat web y recibe la respuesta", async ({
  page,
}, info) => {
  await page.goto("/demo-web");
  const open = page.getByRole("button", { name: "Escribinos" });
  await expect(open).toBeVisible({ timeout: 15_000 });
  const aid = await page.evaluate(
    () => (window as unknown as { FHOS: { aid: string } }).FHOS.aid,
  );
  await open.click();

  const text = `Hola, hay lugar para 3 el finde largo? (${info.project.name})`;
  await page.getByLabel("Tu mensaje").fill(text);
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Chat con el alojamiento" }),
  ).toContainText(text);

  // Entró a la bandeja como chat web, con oportunidad y consentimiento de datos.
  const state = async () =>
    (
      await admin
        .from("conversations")
        .select("id, org_id, awaiting_reply, guest_id, opportunities(stage)")
        .eq("channel", "webchat")
        .eq("external_thread_id", aid)
        .maybeSingle()
    ).data;
  await expect.poll(async () => { const c = await state(); return c ? { awaiting: c.awaiting_reply, stages: c.opportunities.map((o) => o.stage) } : null; }).toEqual({ awaiting: true, stages: ["new"] });
  const conv = await state();
  created.push(conv!.id);
  await expect
    .poll(async () => (await admin.from("consents").select("id", { count: "exact", head: true }).eq("guest_id", conv!.guest_id!).eq("source", "chat_web")).count)
    .toBe(1);

  // El equipo responde desde el panel (mismo camino que el compositor) y llega al globito.
  const sent = await sendToConversation(admin, {
    orgId: conv!.org_id,
    conversationId: conv!.id,
    senderType: "human",
    content: { type: "text", body: "Hola! Sí, nos queda la Cabaña Familiar." },
  });
  expect(sent.ok).toBe(true);
  await expect(
    page.getByRole("dialog", { name: "Chat con el alojamiento" }),
  ).toContainText("nos queda la Cabaña Familiar", { timeout: 10_000 });
  await page.screenshot({
    path: `test-results/capturas/${info.project.name}-chat-web.png`,
  });

  // Recargar la página trae la conversación entera, sin duplicar el mensaje propio.
  await page.reload();
  await page.getByRole("button", { name: "Escribinos" }).click();
  const dialog = page.getByRole("dialog", { name: "Chat con el alojamiento" });
  await expect(dialog).toContainText("nos queda la Cabaña Familiar");
  await expect(dialog.getByText(text)).toHaveCount(1);
});

test("la API del chat rechaza datos inválidos y alojamientos desconocidos", async ({
  request,
}) => {
  const bad = await request.post("/api/webchat", {
    data: { p: "complejo-sierras-demo", aid: "x", id: "y", text: "" },
  });
  expect(bad.status()).toBe(400);
  const unknown = await request.get(
    "/api/webchat?p=no-existe-este&aid=abcdefgh12345678",
  );
  expect(unknown.status()).toBe(404);
  const empty = await request.get(
    "/api/webchat?p=complejo-sierras-demo&aid=sin-conversacion-1234",
  );
  expect(await empty.json()).toEqual({ messages: [] });
});
