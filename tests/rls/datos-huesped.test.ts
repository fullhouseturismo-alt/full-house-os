// Ley 25.326: copia y borrado de los datos de un huésped. Se arma un hotel con una fila en cada tabla,
// se borra a la persona y se busca su rastro en toda la base.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guestExport } from "@/domain/guests/export";
import {
  adminClient,
  createTestUser,
  deleteTestUsers,
  runId,
  type TestUser,
} from "../helpers/supabase";
import { buildFixture, ORG_TABLES, type Fixture } from "./helpers/fixture";

const db = adminClient();
const id = runId();
const users = {} as Record<
  "owner" | "reception" | "otherManager" | "outsider",
  TestUser
>;
let org = "";
let otherOrg = "";
let fx: Fixture;
let guest = "";
const email = `ana-${id}@example.test`;
const phone = `549351${String(Date.now()).slice(-7)}`;

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>) {
  const { data, error } = await p;
  if (error) throw error;
  return data as NonNullable<T>;
}
const erase = (u: TestUser) => u.client.rpc("erase_guest", { p_guest: guest });

beforeAll(async () => {
  const orgs = await must(
    db
      .from("organizations")
      .insert(
        ["a", "b"].map((x) => ({
          kind: "client" as const,
          name: `Datos ${x}`,
          slug: `datos-${x}-${id}`,
          is_demo: true,
        })),
      )
      .select("id, slug"),
  );
  org = orgs.find((o) => o.slug === `datos-a-${id}`)!.id;
  otherOrg = orgs.find((o) => o.slug === `datos-b-${id}`)!.id;
  const props = await must(
    db
      .from("properties")
      .insert(
        ["uno", "dos"].map((x) => ({
          org_id: org,
          name: `Hotel ${x}`,
          slug: `datos-${x}-${id}`,
          is_demo: true,
        })),
      )
      .select("id, slug"),
  );
  const prop = props.find((p) => p.slug === `datos-uno-${id}`)!.id;
  const second = props.find((p) => p.slug === `datos-dos-${id}`)!.id;
  fx = await buildFixture(db, org, prop, id);
  guest = fx.ids.guests!;
  await must(
    db
      .from("guests")
      .update({ display_name: "Ana Prueba", phone_e164: `+${phone}` })
      .eq("id", guest)
      .select("id"),
  );
  await must(
    db
      .from("conversations")
      .update({ external_thread_id: phone, summary: "Ana quiere venir" })
      .eq("id", fx.ids.conversations!)
      .select("id"),
  );
  await must(
    db
      .from("messages")
      .update({
        body: "Soy Ana Prueba",
        media_path: `${org}/prueba/${id}.ogg`,
      })
      .eq("id", fx.ids.messages!)
      .select("id"),
  );
  await must(
    db
      .from("webhook_events")
      .insert({
        provider: "whatsapp",
        external_id: `datos-${id}`,
        payload: { from: phone, text: "Soy Ana Prueba" },
      })
      .select("id"),
  );
  for (const k of ["owner", "reception", "otherManager", "outsider"] as const)
    users[k] = await createTestUser(db, `datos-${k.toLowerCase()}`);
  await must(
    db
      .from("memberships")
      .insert([
        { user_id: users.owner.id, org_id: org, role: "owner" },
        { user_id: users.reception.id, org_id: org, role: "reception" },
        {
          user_id: users.otherManager.id,
          org_id: org,
          property_id: second,
          role: "manager",
        },
        { user_id: users.outsider.id, org_id: otherOrg, role: "owner" },
      ])
      .select("user_id"),
  );
}, 120_000);

afterAll(async () => {
  await db.from("webhook_events").delete().eq("external_id", `datos-${id}`);
  await db
    .from("guest_file_trash")
    .delete()
    .eq("path", `${org}/prueba/${id}.ogg`);
  await db.from("organizations").delete().in("id", [org, otherOrg]);
  await deleteTestUsers(db, Object.values(users));
}, 60_000);

describe("copia de los datos", () => {
  it("el dueño baja todo; otro hotel, nada", async () => {
    const file = await guestExport(users.owner.client, guest);
    const text = JSON.stringify(file!.sheets);
    for (const x of ["Ana Prueba", email, phone, "Soy Ana Prueba"])
      expect(text).toContain(x);
    expect(await guestExport(users.outsider.client, guest)).toBeNull();
  });
});

describe("borrado", () => {
  it("no lo puede hacer recepción, ni el encargado de otro alojamiento, ni otro hotel", async () => {
    for (const u of [users.reception, users.otherManager, users.outsider])
      expect((await erase(u)).error?.message).toBe("sin_permiso");
  });

  it("con una estadía vigente avisa y no borra nada", async () => {
    await must(
      db
        .from("reservations")
        .update({
          status: "confirmed",
          check_in: "2031-01-01",
          check_out: "2031-01-03",
        })
        .eq("id", fx.ids.reservations!)
        .select("id"),
    );
    expect((await erase(users.owner)).error?.message).toBe("estadia_abierta");
    const g = await must(
      db.from("guests").select("email").eq("id", guest).single(),
    );
    expect(g.email).toBe(email);
    await must(
      db
        .from("reservations")
        .update({ status: "cancelled" })
        .eq("id", fx.ids.reservations!)
        .select("id"),
    );
  });

  it("borra el rastro en todas las tablas y conserva las cuentas", async () => {
    const before = await must(
      db
        .from("reservations")
        .select("total_cents, guest_token")
        .eq("id", fx.ids.reservations!)
        .single(),
    );
    const { error } = await erase(users.owner);
    expect(error).toBeNull();

    // Se guardan por ley hasta que vence su plazo.
    const legal = new Set(["guest_registrations", "invoices"]);
    const loose = db as unknown as {
      from: (t: string) => {
        select: (c: string) => {
          eq: (
            c: string,
            v: string,
          ) => Promise<{ data: unknown; error: unknown }>;
        };
      };
    };
    const found: string[] = [];
    for (const t of ORG_TABLES) {
      if (legal.has(t)) continue;
      const { data, error: e } = await loose
        .from(t)
        .select("*")
        .eq("org_id", org);
      expect(e, t).toBeNull();
      const text = JSON.stringify(data);
      if ([email, phone, "Ana"].some((x) => text.includes(x))) found.push(t);
    }
    expect(found).toEqual([]);

    const after = await must(
      db
        .from("reservations")
        .select("total_cents, guest_token")
        .eq("id", fx.ids.reservations!)
        .single(),
    );
    expect(after.total_cents).toBe(before.total_cents);
    // El link viejo del conserje deja de abrir.
    expect(after.guest_token).not.toBe(before.guest_token);
    const hook = await must(
      db
        .from("webhook_events")
        .select("payload")
        .eq("external_id", `datos-${id}`)
        .single(),
    );
    expect(hook.payload).toEqual({});
    const trash = await must(
      db
        .from("guest_file_trash")
        .select("bucket")
        .eq("path", `${org}/prueba/${id}.ogg`)
        .single(),
    );
    expect(trash.bucket).toBe("media");
    const log = await must(
      db
        .from("audit_log")
        .select("user_id, diff")
        .eq("action", "guest_erased")
        .eq("entity_id", guest)
        .single(),
    );
    expect(log.user_id).toBe(users.owner.id);
    expect(JSON.stringify(log.diff)).not.toContain("Ana");
    expect((await erase(users.owner)).error?.message).toBe("ya_borrado");
    expect(await guestExport(users.owner.client, guest)).toBeNull();
  });
});
