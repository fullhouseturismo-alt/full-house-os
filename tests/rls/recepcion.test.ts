// Recepción de punta a punta contra la base: check-in, consumo, cobro, check-out, caja con arqueo,
// cierre diario, factura simulada y ficha con documento cifrado. También prueba que la plata no se
// puede tocar directo desde el navegador ni ver desde otro hotel. Todo lo que crea se borra.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/domain/booking/stay";
import { addCashMovement, closeCash, openCash } from "@/domain/pms/cash";
import { runDailyClose, type CloseDeps } from "@/domain/pms/daily-close";
import { addCharge, registerPayment, splitFolio } from "@/domain/pms/folio";
import { checkIn, checkOut } from "@/domain/pms/front-desk";
import { createReservation } from "@/domain/pms/inventory";
import { createCreditNote, createInvoice } from "@/domain/pms/invoice-issue";
import type { FiscalSettings } from "@/domain/pms/invoicing";
import {
  createMaintenance,
  resolveMaintenance,
} from "@/domain/pms/maintenance";
import { mockArca } from "@/integrations/afipsdk";
import {
  readGuestFile,
  removeGuestFiles,
  storeGuestFile,
} from "@/lib/guest-files";
import { toLocalDateString } from "@/lib/dates";
import {
  adminClient,
  createTestUser,
  deleteTestUsers,
  runId,
  type TestUser,
} from "../helpers/supabase";

const db = adminClient();
const id = runId();
const today = toLocalDateString(new Date());
const NIGHT = 100_000_00;
let orgA = "";
let orgB = "";
let prop = "";
let propTwo = "";
let propB = "";
let type = "";
let units: string[] = [];
const users = {} as Record<
  "owner" | "reception" | "cleaner" | "cleanerTwo" | "ownerB" | "agency",
  TestUser
>;
let agencyOrg = "";
let property: Parameters<typeof runDailyClose>[1];

const deps: CloseDeps & { sent: string[][] } = {
  sent: [],
  removeFiles: (paths) => removeGuestFiles(db, paths),
  async sendReport(to) {
    this.sent.push(to);
    return "simulated";
  },
};

async function must<T>(
  p: PromiseLike<{ data: T; error: unknown }>,
): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw error;
  return data as NonNullable<T>;
}

/** Reserva confirmada de `nights` noches a 100.000 cada una. */
async function book(
  unitId: string,
  from: string,
  nights: number,
  paid = 0,
): Promise<string> {
  const r = await createReservation(
    db,
    {
      propertyId: prop,
      unitTypeId: type,
      unitId,
      checkIn: from,
      checkOut: addDays(from, nights),
      adults: 2,
      children: 0,
      status: "confirmed",
      channel: "direct_phone",
      totalCents: NIGHT * nights,
      currency: "ARS",
    },
    { source: "system" },
  );
  if (!r.ok) throw new Error(JSON.stringify(r));
  const value = r.value as { reservationId?: string; id?: string };
  const rid = (value.reservationId ?? value.id)!;
  await must(
    db
      .from("reservations")
      .update({
        room_revenue_cents: NIGHT * nights,
        extras_revenue_cents: 0,
        total_cents: NIGHT * nights,
        paid_cents: paid,
      })
      .eq("id", rid)
      .select("id"),
  );
  return rid;
}
const stay = (rid: string) =>
  must(db.from("reservations").select("*").eq("id", rid).single());
const folios = (rid: string) =>
  must(db.from("folios").select("*, folio_items(*)").eq("reservation_id", rid));
const staff = () => users.reception.id;

beforeAll(async () => {
  const orgs = await must(
    db
      .from("organizations")
      .insert([
        {
          kind: "client",
          name: `Recep A ${id}`,
          slug: `recep-a-${id}`,
          is_demo: true,
        },
        {
          kind: "client",
          name: `Recep B ${id}`,
          slug: `recep-b-${id}`,
          is_demo: true,
        },
        {
          kind: "agency",
          name: `Recep Ag ${id}`,
          slug: `recep-ag-${id}`,
          is_demo: true,
        },
      ])
      .select("id, slug"),
  );
  const org = (k: string) => orgs.find((o) => o.slug.startsWith(k))!.id;
  orgA = org("recep-a");
  orgB = org("recep-b");
  agencyOrg = org("recep-ag");
  const props = await must(
    db
      .from("properties")
      .insert([
        {
          org_id: orgA,
          name: "Recepción Uno",
          slug: `recep-uno-${id}`,
          is_demo: true,
        },
        {
          org_id: orgA,
          name: "Recepción Dos",
          slug: `recep-dos-${id}`,
          is_demo: true,
        },
        {
          org_id: orgB,
          name: "Recepción Otro",
          slug: `recep-otro-${id}`,
          is_demo: true,
        },
      ])
      .select("id, org_id, name, currency, timezone, settings"),
  );
  property = props.find((p) => p.name === "Recepción Uno")!;
  prop = property.id;
  propTwo = props.find((p) => p.name === "Recepción Dos")!.id;
  propB = props.find((p) => p.name === "Recepción Otro")!.id;
  type = (
    await must(
      db
        .from("unit_types")
        .insert({
          org_id: orgA,
          property_id: prop,
          name: "Cabaña",
        })
        .select("id")
        .single(),
    )
  ).id;
  const typeTwo = (
    await must(
      db
        .from("unit_types")
        .insert({
          org_id: orgA,
          property_id: propTwo,
          name: "Cabaña",
        })
        .select("id")
        .single(),
    )
  ).id;
  const us = await must(
    db
      .from("units")
      .insert([
        ...["1", "2", "3", "4", "5", "6"].map((n) => ({
          org_id: orgA,
          property_id: prop,
          unit_type_id: type,
          name: `Cabaña ${n}`,
        })),
        {
          org_id: orgA,
          property_id: propTwo,
          unit_type_id: typeTwo,
          name: "Otra casa",
        },
      ])
      .select("id, name"),
  );
  units = us
    .filter((u) => u.name.startsWith("Cabaña"))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((u) => u.id);
  for (const k of [
    "owner",
    "reception",
    "cleaner",
    "cleanerTwo",
    "ownerB",
    "agency",
  ] as const)
    users[k] = await createTestUser(db, `recep-${k.toLowerCase()}`);
  await must(
    db
      .from("memberships")
      .insert([
        { user_id: users.owner.id, org_id: orgA, role: "owner" },
        { user_id: users.reception.id, org_id: orgA, role: "reception" },
        {
          user_id: users.cleaner.id,
          org_id: orgA,
          property_id: prop,
          role: "housekeeping",
        },
        {
          user_id: users.cleanerTwo.id,
          org_id: orgA,
          property_id: propTwo,
          role: "housekeeping",
        },
        { user_id: users.ownerB.id, org_id: orgB, role: "owner" },
        { user_id: users.agency.id, org_id: agencyOrg, role: "agency_admin" },
      ])
      .select("id"),
  );
  await must(
    db
      .from("agency_clients")
      .insert({ agency_org_id: agencyOrg, client_org_id: orgA })
      .select(),
  );
}, 120_000);

afterAll(async () => {
  await deleteTestUsers(db, Object.values(users));
  await db.from("organizations").delete().in("id", [orgA, orgB, agencyOrg]);
}, 60_000);

describe("caja, cuenta y salida", () => {
  let session = "";
  let rid = "";

  it("sin caja abierta no se cobra en efectivo; se abre una sola", async () => {
    rid = await book(units[0], today, 2, 60_000_00);
    const noCash = await registerPayment(db, {
      reservationId: rid,
      method: "cash",
      amountCents: 100,
      ref: randomUUID(),
    });
    expect(noCash).toEqual({ ok: false, error: "caja_cerrada" });
    const open = await openCash(db, prop, 20_000_00, staff());
    expect(open.ok).toBe(true);
    if (open.ok) session = open.value;
    expect(await openCash(db, prop, 0, staff())).toEqual({
      ok: false,
      error: "caja_abierta",
    });
  });

  it("el check-in pide unidad limpia y deja la llave anotada", async () => {
    await must(
      db
        .from("units")
        .update({ housekeeping_status: "dirty" })
        .eq("id", units[0])
        .select("id"),
    );
    const base = {
      reservationId: rid,
      unitId: null,
      keyInfo: "Llave 4, código 1234",
      today,
      userId: staff(),
    };
    const dirty = await checkIn(db, { ...base, allowDirty: false });
    expect(dirty).toMatchObject({ ok: false, error: "unidad_sucia" });
    expect(
      await checkIn(db, {
        ...base,
        allowDirty: true,
        today: addDays(today, -1),
      }),
    ).toMatchObject({ ok: false, error: "llegada_futura" });
    expect(await checkIn(db, { ...base, allowDirty: true })).toMatchObject({
      ok: true,
    });
    expect(await checkIn(db, { ...base, allowDirty: true })).toMatchObject({
      ok: false,
      error: "estado_invalido",
    });
    expect(await stay(rid)).toMatchObject({
      status: "checked_in",
      key_info: "Llave 4, código 1234",
    });
    const [main] = await folios(rid);
    // Lo pagado antes ya está en la cuenta.
    expect(Number(main.balance_cents)).toBe(-60_000_00);
  });

  it("un consumo suma al total; el doble clic no lo duplica; el ajuste pide motivo", async () => {
    const ref = randomUUID();
    const c = {
      reservationId: rid,
      kind: "consumption" as const,
      description: "Cerveza",
      quantity: 2,
      unitPriceCents: 5_000_00,
      ref,
      userId: staff(),
    };
    const first = await addCharge(db, c);
    expect(await addCharge(db, c)).toEqual(first);
    const adj = {
      ...c,
      kind: "adjustment" as const,
      description: "Atención",
      quantity: 1,
      unitPriceCents: -1_000_00,
    };
    expect(await addCharge(db, { ...adj, ref: randomUUID() })).toEqual({
      ok: false,
      error: "ajuste_sin_motivo",
    });
    expect(
      (
        await addCharge(db, {
          ...adj,
          ref: randomUUID(),
          reason: "Se cortó el agua",
        })
      ).ok,
    ).toBe(true);
    const r = await stay(rid);
    expect(Number(r.total_cents)).toBe(2 * NIGHT + 9_000_00);
    expect(Number(r.folio_extras_cents)).toBe(9_000_00);
  });

  it("carga las noches una sola vez y reparte el redondeo", async () => {
    const args = { p_reservation_id: rid, p_until: addDays(today, 1) };
    expect(await must(db.rpc("post_room_nights", args))).toBe(1);
    expect(await must(db.rpc("post_room_nights", args))).toBe(0);
  });

  it("no deja salir con deuda, cobra y cierra en cero", async () => {
    const out = {
      reservationId: rid,
      allowBalance: false,
      reason: null,
      userId: staff(),
    };
    expect(await checkOut(db, out)).toMatchObject({
      ok: false,
      error: "saldo_pendiente",
    });
    expect((await stay(rid)).status).toBe("checked_in");
    const balance = Number((await stay(rid)).balance_cents);
    expect(balance).toBe(149_000_00);
    expect(
      await registerPayment(db, {
        reservationId: rid,
        method: "cash",
        amountCents: balance + 1,
        ref: randomUUID(),
      }),
    ).toEqual({ ok: false, error: "pago_excede" });
    const ref = randomUUID();
    const cash = {
      reservationId: rid,
      method: "cash" as const,
      amountCents: 49_000_00,
      ref,
      userId: staff(),
    };
    const paid = await registerPayment(db, cash);
    expect(await registerPayment(db, cash)).toEqual(paid);
    expect(
      (
        await registerPayment(db, {
          ...cash,
          method: "mercadopago",
          amountCents: 100_000_00,
          ref: randomUUID(),
        })
      ).ok,
    ).toBe(true);
    expect(await checkOut(db, out)).toMatchObject({
      ok: true,
      value: { balanceCents: 0 },
    });
    const [main] = await folios(rid);
    expect(main.status).toBe("closed");
    expect(Number(main.balance_cents)).toBe(0);
    expect(
      main.folio_items.filter((i) => i.kind === "room_night"),
    ).toHaveLength(2);
    const unit = await must(
      db
        .from("units")
        .select("housekeeping_status")
        .eq("id", units[0])
        .single(),
    );
    expect(unit.housekeeping_status).toBe("dirty");
  });

  it("factura simulada: numera sola, no se pasa del total y admite una nota de crédito", async () => {
    const fiscal: FiscalSettings = {
      razon_social: "Prueba SRL",
      cuit: "30-71234567-1",
      iva: "responsable_inscripto",
      punto_venta: 3,
      ambiente: "homologation",
      domicilio: "",
      iibb: "",
      inicio_actividades: "",
    };
    const arca = mockArca(db, prop);
    const customer = {
      name: "",
      condition: "consumidor_final" as const,
      docType: 99 as const,
      docNumber: "",
    };
    const requestId = randomUUID();
    const input = {
      reservationId: rid,
      requestId,
      totalCents: 209_000_00,
      customer,
      userId: staff(),
    };
    const a = await createInvoice(db, arca, fiscal, input);
    expect(a.ok).toBe(true);
    expect(await createInvoice(db, arca, fiscal, input)).toEqual(a);
    expect(
      await createInvoice(db, arca, fiscal, {
        ...input,
        requestId: randomUUID(),
        totalCents: 1_00,
      }),
    ).toMatchObject({ ok: false });
    const inv = await must(
      db
        .from("invoices")
        .select("*")
        .eq("id", a.ok ? a.invoiceId : "")
        .single(),
    );
    expect(inv).toMatchObject({
      status: "issued",
      invoice_type: "B",
      number: 1,
      simulated: true,
      environment: "homologation",
    });
    expect(Number(inv.net_cents) + Number(inv.vat_cents)).toBe(209_000_00);
    const nc = await createCreditNote(db, arca, {
      invoiceId: inv.id,
      requestId: randomUUID(),
      userId: users.owner.id,
    });
    expect(nc.ok).toBe(true);
    expect(
      await createCreditNote(db, arca, {
        invoiceId: inv.id,
        requestId: randomUUID(),
        userId: users.owner.id,
      }),
    ).toMatchObject({ ok: false });
    // Anulada la primera, se puede volver a facturar.
    expect(
      (
        await createInvoice(db, arca, fiscal, {
          ...input,
          requestId: randomUUID(),
        })
      ).ok,
    ).toBe(true);
  });

  it("el arqueo compara por medio y pide motivo si hay diferencia", async () => {
    const mov = {
      sessionId: session,
      kind: "withdrawal" as const,
      amountCents: 10_000_00,
      description: "Al banco",
      ref: randomUUID(),
      userId: staff(),
    };
    const m = await addCashMovement(db, mov);
    expect(await addCashMovement(db, mov)).toEqual(m);
    expect(
      await addCashMovement(db, {
        ...mov,
        amountCents: 999_999_00,
        ref: randomUUID(),
      }),
    ).toEqual({ ok: false, error: "caja_sin_efectivo" });
    const expected = await must(
      db.rpc("cash_session_expected", { p_session_id: session }),
    );
    expect(expected).toEqual({
      "ARS:cash": 59_000_00,
      "ARS:mercadopago": 100_000_00,
    });
    const close = { sessionId: session, notes: "", userId: staff() };
    expect(
      await closeCash(db, { ...close, counted: { "ARS:cash": 59_000_00 } }),
    ).toEqual({ ok: false, error: "arqueo_incompleto" });
    const counted = { "ARS:cash": 58_500_00, "ARS:mercadopago": 100_000_00 };
    expect(await closeCash(db, { ...close, counted })).toEqual({
      ok: false,
      error: "falta_motivo",
    });
    expect(
      await closeCash(db, { ...close, counted, notes: "Vuelto mal dado" }),
    ).toEqual({ ok: true, value: -500_00 });
    expect(await closeCash(db, { ...close, counted, notes: "x" })).toEqual({
      ok: false,
      error: "caja_cerrada",
    });
  });
});

describe("cuenta dividida y deuda autorizada", () => {
  it("cada parte tiene que quedar en cero, salvo autorización con motivo", async () => {
    const rid = await book(units[1], today, 1);
    expect(
      (
        await checkIn(db, {
          reservationId: rid,
          unitId: null,
          keyInfo: null,
          allowDirty: true,
          today,
          userId: staff(),
        })
      ).ok,
    ).toBe(true);
    const bar = await addCharge(db, {
      reservationId: rid,
      kind: "consumption",
      description: "Vino",
      quantity: 1,
      unitPriceCents: 10_000_00,
      ref: randomUUID(),
    });
    if (!bar.ok) throw new Error(bar.error);
    const split = await splitFolio(db, {
      reservationId: rid,
      label: "Empresa",
      ref: randomUUID(),
      itemIds: [bar.value],
      amountCents: 50_000_00,
    });
    if (!split.ok) throw new Error(split.error);
    const parts = await folios(rid);
    const empresa = parts.find((f) => f.kind === "split")!;
    const main = parts.find((f) => f.kind === "main")!;
    expect(Number(empresa.balance_cents)).toBe(60_000_00);
    expect(Number(main.balance_cents)).toBe(-50_000_00);
    // Todo lo paga la cuenta principal: el total cierra, las partes no.
    const all = await registerPayment(db, {
      reservationId: rid,
      method: "transfer",
      amountCents: 110_000_00,
      ref: randomUUID(),
    });
    expect(all.ok).toBe(true);
    expect(
      await checkOut(db, {
        reservationId: rid,
        allowBalance: false,
        reason: null,
        userId: staff(),
      }),
    ).toMatchObject({ ok: false, error: "cuentas_descuadradas" });
    const back = await registerPayment(db, {
      reservationId: rid,
      method: "transfer",
      amountCents: 60_000_00,
      ref: randomUUID(),
      refund: true,
    });
    expect(back.ok).toBe(true);
    expect(
      await checkOut(db, {
        reservationId: rid,
        allowBalance: true,
        reason: " ",
        userId: staff(),
      }),
    ).toMatchObject({ ok: false, error: "saldo_pendiente" });
    expect(
      await checkOut(db, {
        reservationId: rid,
        allowBalance: true,
        reason: "La empresa paga a 30 días",
        userId: users.owner.id,
      }),
    ).toMatchObject({ ok: true, value: { balanceCents: 60_000_00 } });
    // La deuda se puede cobrar después, en la cuenta que debe.
    const late = await registerPayment(db, {
      reservationId: rid,
      method: "transfer",
      amountCents: 60_000_00,
      ref: randomUUID(),
      folioId: empresa.id,
    });
    expect(late.ok).toBe(true);
    for (const f of await folios(rid)) expect(Number(f.balance_cents)).toBe(0);
  });
});

describe("cierre diario", () => {
  it("carga la noche, marca el no-show con la seña retenida y no se repite", async () => {
    const yesterday = addDays(today, -1);
    const inHouse = await book(units[2], yesterday, 3);
    const missing = await book(units[3], yesterday, 2, 40_000_00);
    expect(
      (
        await checkIn(db, {
          reservationId: inHouse,
          unitId: null,
          keyInfo: null,
          allowDirty: true,
          today,
          userId: staff(),
        })
      ).ok,
    ).toBe(true);
    const noon = new Date(`${today}T15:00:00Z`);
    const first = await runDailyClose(db, property, yesterday, deps, noon);
    if (first.status !== "done") throw new Error(JSON.stringify(first));
    expect(first.report).toMatchObject({
      nightsPosted: 1,
      inHouse: 1,
      arrivals: { done: 1, expected: 2 },
    });
    expect(first.report.noShows).toHaveLength(1);
    expect(deps.sent[0]).toEqual([users.owner.email]);
    expect(
      (await runDailyClose(db, property, yesterday, deps, noon)).status,
    ).toBe("skipped");
    expect((await stay(missing)).status).toBe("no_show");
    const [f] = await folios(missing);
    expect(f.status).toBe("closed");
    expect(Number(f.balance_cents)).toBe(0);
    const unit = await must(
      db
        .from("units")
        .select("housekeeping_status")
        .eq("id", units[2])
        .single(),
    );
    expect(unit.housekeeping_status).toBe("dirty");
  });
});

describe("ficha de pasajeros", () => {
  let rid = "";
  let regs: { id: string; document_photo_path: string | null }[] = [];
  const person = {
    first_name: "Ana",
    last_name: "Prueba",
    document_type: "dni",
    document_number: "30111222",
  };

  it("guarda el documento cifrado y conserva el número si no se vuelve a escribir", async () => {
    rid = await book(units[4], today, 2);
    const photo = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
    const path = await storeGuestFile(db, prop, rid, photo);
    const raw = await db.storage.from("guest-docs").download(path);
    expect(Buffer.from(await raw.data!.arrayBuffer()).includes(photo)).toBe(
      false,
    );
    expect((await readGuestFile(db, path))?.type).toBe("image/jpeg");
    const save = (people: object[]) =>
      must(
        db.rpc("save_guest_registrations", {
          p_reservation_id: rid,
          p_people: people as never,
          p_via: "online",
          p_retain_until: addDays(today, -5),
        }),
      );
    await save([
      { ...person, document_photo_path: path },
      { ...person, first_name: "Leo", document_number: "40111222" },
    ]);
    const list = () =>
      must(
        db
          .from("guest_registrations")
          .select("id, first_name, document_photo_path")
          .eq("reservation_id", rid)
          .order("first_name"),
      );
    const before = await list();
    expect(before).toHaveLength(2);
    expect(
      await save([
        {
          ...person,
          id: before[0].id,
          document_number: "",
          last_name: "Corregida",
        },
      ]),
    ).toEqual([]);
    regs = await list();
    expect(regs).toHaveLength(1);
    expect(regs[0].document_photo_path).toBe(path);
  });

  it("recepción lee el número y queda registrado; la agencia, limpieza y otro hotel no", async () => {
    const read = (u: TestUser) =>
      u.client.rpc("read_guest_documents", {
        p_ids: [regs[0].id],
        p_purpose: "test",
      });
    expect((await read(users.reception)).data).toEqual([
      { registration_id: regs[0].id, document_number: "30111222" },
    ]);
    for (const u of [users.agency, users.cleaner, users.ownerB]) {
      expect((await read(u)).data).toEqual([]);
      expect(
        (
          await u.client.rpc("open_guest_file", {
            p_id: regs[0].id,
            p_kind: "photo",
          })
        ).data,
      ).toBeNull();
    }
    expect(
      (
        await users.reception.client.rpc("open_guest_file", {
          p_id: regs[0].id,
          p_kind: "photo",
        })
      ).data,
    ).toBe(regs[0].document_photo_path);
    const log = await must(
      db
        .from("audit_log")
        .select("user_id")
        .eq("action", "guest_document_viewed")
        .eq("entity_id", regs[0].id),
    );
    expect(log.map((l) => l.user_id)).toEqual([staff(), staff()]);
    expect(
      (await users.reception.client.rpc("guest_docs_key")).error,
    ).not.toBeNull();
    expect(
      (
        await users.owner.client.storage
          .from("guest-docs")
          .download(regs[0].document_photo_path!)
      ).data,
    ).toBeNull();
  });

  it("el cierre borra las fichas vencidas con su foto", async () => {
    const r = await runDailyClose(
      db,
      property,
      addDays(today, -2),
      deps,
      new Date(`${today}T15:00:00Z`),
    );
    expect(r).toMatchObject({
      status: "done",
      report: { registrationsPurged: 1 },
    });
    expect(await readGuestFile(db, regs[0].document_photo_path!)).toBeNull();
  });
});

describe("quién puede qué", () => {
  it("nadie escribe plata ni cuentas directo desde el navegador", async () => {
    const c = users.owner.client;
    const P = { org_id: orgA, property_id: prop };
    expect(
      (
        await c
          .from("payments")
          .insert({
            ...P,
            provider: "cash",
            amount_cents: 1,
            status: "approved",
          })
      ).error,
    ).not.toBeNull();
    expect(
      (await c.from("cash_sessions").insert({ ...P, opening_cents: 0 })).error,
    ).not.toBeNull();
    const { data: gone } = await c
      .from("payments")
      .delete()
      .eq("property_id", prop)
      .select("id");
    expect(gone ?? []).toEqual([]);
    const { data: changed } = await c
      .from("folio_items")
      .update({ amount_cents: 0 })
      .eq("org_id", orgA)
      .select("id");
    expect(changed ?? []).toEqual([]);
    for (const call of [
      c.rpc("folio_payment", {
        p_reservation_id: randomUUID(),
        p_method: "cash",
        p_amount_cents: 1,
        p_ref: "x",
      }),
      c.rpc("open_cash_session", { p_property_id: prop, p_opening_cents: 0 }),
      c.rpc("draft_invoice", {
        p_reservation_id: randomUUID(),
        p_request_id: randomUUID(),
        p_data: {},
      }),
    ])
      expect((await call).error?.code).toBe("42501");
  });

  it("recepción ve la caja y el cierre de su hotel; otro hotel y limpieza no", async () => {
    for (const t of [
      "daily_closes",
      "cash_sessions",
      "invoices",
      "folio_items",
      "cash_movements",
    ] as const) {
      const see = async (u: TestUser) =>
        (await u.client.from(t).select("id").eq("org_id", orgA).limit(5)).data
          ?.length ?? 0;
      expect(await see(users.reception), t).toBeGreaterThan(0);
      expect(await see(users.ownerB), t).toBe(0);
      expect(await see(users.cleaner), t).toBe(0);
    }
  });

  it("quien limpia un alojamiento no ve el otro", async () => {
    const names = async (u: TestUser) =>
      ((await u.client.from("units").select("name")).data ?? []).map(
        (x) => x.name,
      );
    expect(await names(users.cleanerTwo)).toEqual(["Otra casa"]);
    expect(await names(users.cleaner)).toHaveLength(6);
    expect(
      (await users.cleanerTwo.client.from("housekeeping_logs").select("id"))
        .data,
    ).toEqual([]);
    expect(propB).not.toBe("");
  });
});

describe("mantenimiento", () => {
  it("bloquea la unidad, y al resolver la libera sucia", async () => {
    const base = {
      orgId: orgA,
      propertyId: prop,
      unitId: units[5],
      title: "Calefón",
      details: "",
      priority: "high" as const,
      today,
      userId: staff(),
    };
    const block = { startsOn: today, endsOn: addDays(today, 2) };
    expect(await createMaintenance(db, { ...base, block })).toEqual({
      ok: true,
    });
    expect(await createMaintenance(db, { ...base, block })).toMatchObject({
      ok: false,
    });
    const status = async () =>
      (
        await must(
          db
            .from("units")
            .select("housekeeping_status")
            .eq("id", units[5])
            .single(),
        )
      ).housekeeping_status;
    const tasks = await must(
      db.from("tasks").select("id").eq("unit_id", units[5]),
    );
    expect(tasks).toHaveLength(1);
    expect(await status()).toBe("out_of_service");
    expect(await resolveMaintenance(db, tasks[0].id, staff())).toEqual({
      ok: true,
    });
    expect(await status()).toBe("dirty");
    expect(
      await must(
        db.from("inventory_blocks").select("id").eq("unit_id", units[5]),
      ),
    ).toEqual([]);
  });
});
