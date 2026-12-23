// El recorrido entero de un huésped, de punta a punta, con el sistema de verdad y los proveedores
// simulados: escribe por WhatsApp desde un anuncio, el vendedor cotiza, paga la seña, se confirma la
// reserva, salen las conversiones, arranca la secuencia, usa el conserje, pide algo, contesta el pulso,
// se va, contesta la encuesta y todo aparece en el informe. Lo que en producción hace Trigger.dev en
// segundo plano acá se llama directo. Usa Claude de verdad: unos 10 centavos de dólar por corrida.
import { expect, test } from "@playwright/test";
import { checkIn, checkOut } from "@/domain/pms/front-desk";
import { dispatchConversions } from "@/domain/conversions/dispatch";
import { conversionPorts } from "@/integrations/conversions";
import { runJourneys } from "@/integrations/journeys";
import { processWhatsAppPayload } from "@/integrations/whatsapp/process";
import { runSellerTurn } from "@/ai/seller/reply";
import { deleteTestUsers, type TestUser } from "../helpers/supabase";
import {
  createWebHotel,
  deleteWebHotel,
  type WebHotel,
} from "../helpers/web-hotel";
import { textPayload } from "../helpers/whatsapp-payloads";
import {
  adminClient,
  createAgencyAdmin,
  loginAs,
  pickProperty,
} from "./helpers";

test.use({ actionTimeout: 15_000 });

const admin = adminClient();
const wa = `549351${String(Date.now()).slice(-7)}`;
let h: WebHotel;
let user: TestUser;
let pid: string;

test.beforeAll(async () => {
  h = await createWebHotel(admin);
  user = await createAgencyAdmin(admin);
  pid = `e2e-${h.run}`;
  const { data: p } = await admin
    .from("properties")
    .select("settings")
    .eq("id", h.propertyId)
    .single()
    .throwOnError();
  await admin
    .from("properties")
    .update({
      settings: {
        ...(p!.settings as Record<string, never>),
        bot: { mode: "autopilot", assistant_name: "Sol" },
        satisfaction: { review_url: "https://g.page/r/prueba/review" },
      },
    })
    .eq("id", h.propertyId)
    .throwOnError();
  const base = { org_id: h.orgId, property_id: h.propertyId };
  await admin
    .from("integrations")
    .insert({
      ...base,
      provider: "whatsapp",
      status: "active",
      external_ids: { mode: "mock", phone_number_id: pid },
    })
    .throwOnError();
  await admin
    .from("contact_policies")
    .upsert(
      { ...base, accelerated_minutes_per_day: 1 },
      { onConflict: "property_id" },
    )
    .throwOnError();
});
test.afterAll(async () => {
  await deleteTestUsers(admin, [user]);
  await deleteWebHotel(admin, h);
});

/** El huésped escribe y el vendedor contesta. */
async function write(text: string, n: number) {
  const r = await processWhatsAppPayload(
    admin,
    textPayload({
      pid,
      wamid: `wamid.${h.run}.${n}`,
      from: wa,
      name: "Lucía Romero",
      text,
      referral:
        n === 1
          ? {
              source_id: "120000000000001",
              headline: "Escapada a las sierras",
              ctwa_clid: `clid-${h.run}`,
            }
          : undefined,
    }),
  );
  const [msg] = r.toReply;
  expect(msg, "el mensaje entra y pide respuesta").toBeTruthy();
  const turn = await runSellerTurn(admin, msg!.conversationId, {
    triggerMessageId: msg!.messageId,
  });
  expect(turn.status, JSON.stringify(turn)).toBe("sent");
  return msg!.conversationId;
}

test("de la consulta por WhatsApp al informe", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(420_000);
  const { propertyId } = h;
  const shot = (p: typeof page, name: string) =>
    p.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });

  // 1. Consulta desde un anuncio, y cotización con link de seña.
  await write(
    `Hola! Somos 2 adultos. Quiero reservar la Cabaña Arroyo del ${h.day(1)} al ${h.day(3)}. Me llamo Lucía Romero. ¿Me pasás precio y el link para señar?`,
    1,
  );
  const quote = async () =>
    (
      await admin
        .from("quotes")
        .select("id, status, total_cents, deposit_cents")
        .eq("property_id", propertyId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
        .throwOnError()
    ).data;
  let q = await quote();
  if (!q) {
    await write("Sí, confirmo esas fechas. Pasame el link de la seña.", 2);
    q = await quote();
  }
  expect(q, "el vendedor cotizó").toBeTruthy();
  expect(Number(q!.total_cents)).toBe(200_000_00);
  expect(Number(q!.deposit_cents)).toBe(60_000_00);

  // La charla se ve en la bandeja.
  await loginAs(page, user);
  await pickProperty(page, h.name);
  await page.goto("/bandeja");
  await page.getByRole("link", { name: /Lucía Romero/ }).click();
  await expect(page.getByTestId("message-list")).toContainText("200.000");
  await shot(page, "1-bandeja");

  // 2. Paga la seña y queda la reserva.
  const phone = await (await browser.newContext(info.project.use)).newPage();
  await phone.goto(`/r/pago/${q!.id}`);
  await phone.getByTestId("simulate-deposit").click();
  await expect(phone.getByTestId("deposit-paid")).toBeVisible({
    timeout: 30_000,
  });
  const { data: r } = await admin
    .from("reservations")
    .select("id, status, guest_id, guest_token, paid_cents")
    .eq("property_id", propertyId)
    .eq("quote_id", q!.id)
    .single()
    .throwOnError();
  expect(r!.status).toBe("confirmed");
  expect(Number(r!.paid_cents)).toBe(60_000_00);

  // 3. Conversiones: se despachan y ninguna queda trabada.
  await dispatchConversions(admin, conversionPorts(admin), { propertyId });
  const { data: conversions } = await admin
    .from("outbox")
    .select("kind, status, simulated, last_error")
    .eq("property_id", propertyId)
    .neq("kind", "channex_ari")
    .throwOnError();
  expect(conversions!.length, "la seña dispara conversiones").toBeGreaterThan(
    0,
  );
  for (const c of conversions!)
    expect(["sent", "skipped"], JSON.stringify(c)).toContain(c.status);

  // 4. La secuencia acelerada manda la confirmación.
  await runJourneys(admin, { propertyId });
  const { data: run } = await admin
    .from("journey_runs")
    .select("id, log")
    .eq("reservation_id", r!.id)
    .single()
    .throwOnError();
  expect(JSON.stringify(run!.log)).toContain("confirmacion");

  // 5. Llega. El tiempo pasa: se corre la estadía para que hoy sea el segundo día.
  await admin
    .from("reservations")
    .update({ check_in: h.day(-1), check_out: h.day(1) })
    .eq("id", r!.id)
    .throwOnError();
  await admin
    .from("reservation_units")
    .update({ stay: `[${h.day(-1)},${h.day(1)})` })
    .eq("reservation_id", r!.id)
    .throwOnError();
  const arrived = await checkIn(admin, {
    reservationId: r!.id,
    unitId: null,
    keyInfo: null,
    allowDirty: true,
    today: h.today,
    userId: user.id,
  });
  expect(arrived, JSON.stringify(arrived)).toMatchObject({ ok: true });

  // 6. Conserje: pide toallas y contesta el pulso.
  await phone.goto(`/g/${r!.guest_token}`);
  await expect(phone.getByRole("heading", { level: 1 })).toContainText("Lucía");
  await phone.getByText("Toallas limpias", { exact: true }).click();
  await phone.getByRole("button", { name: "Pedir", exact: true }).click();
  await expect(phone.getByTestId("guest-tasks")).toContainText("Recibido");
  const pulse = phone.getByTestId("guest-pulse");
  await pulse.getByText("5", { exact: true }).click();
  await pulse.getByRole("button", { name: "Enviar" }).click();
  await expect(phone.getByTestId("pulse-done")).toBeVisible();
  await shot(phone, "2-conserje");

  await page.goto("/operaciones");
  const request = page
    .getByTestId("request-row")
    .filter({ hasText: "Toallas limpias" });
  await request.getByRole("button", { name: "Hecho" }).click();
  await expect(request).toHaveCount(0);

  // 7. Se va y contesta la encuesta: puso 10, así que le pide la reseña.
  const left = await checkOut(admin, {
    reservationId: r!.id,
    allowBalance: true,
    reason: "Prueba del recorrido",
    userId: user.id,
  });
  expect(left, JSON.stringify(left)).toMatchObject({ ok: true });
  await phone.goto(`/g/${r!.guest_token}/encuesta`);
  await phone
    .getByTestId("guest-survey")
    .getByText("10", { exact: true })
    .click();
  await phone.getByRole("button", { name: "Enviar" }).click();
  await expect(phone.getByTestId("survey-done")).toBeVisible();
  await expect(phone.getByTestId("review-link")).toBeVisible();

  // 8. Todo quedó contado: la ficha, la satisfacción y el informe.
  const { data: events } = await admin
    .from("events")
    .select("name")
    .eq("guest_id", r!.guest_id!)
    .throwOnError();
  const names = new Set(events!.map((e) => e.name));
  for (const n of ["deposit_paid", "checked_in", "checked_out"])
    expect([...names], `falta ${n}`).toContain(n);

  await page.goto("/satisfaccion");
  await expect(page.getByTestId("nps-value")).toHaveText("100");
  await page.goto("/informes");
  await page
    .getByTestId("generar")
    .getByRole("button", { name: "Generar ahora" })
    .click();
  await expect(page.getByTestId("informe-titulo")).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.getByTestId("informe-datos")).not.toBeEmpty();
  await shot(page, "3-informe");
});
