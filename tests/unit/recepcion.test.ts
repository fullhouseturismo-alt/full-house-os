// Cálculos puros del día 9: letra e IVA de la factura, QR, ficha de pasajeros, tablero de limpieza y
// hora del cierre.
import { describe, expect, it } from "vitest";
import {
  dateToClose,
  reportHtml,
  type CloseReport,
} from "@/domain/pms/daily-close";
import {
  buildBoard,
  type BoardStay,
  type BoardUnit,
} from "@/domain/pms/housekeeping";
import {
  arcaQrUrl,
  customerProblem,
  invoiceLetter,
  splitVat,
  validCuit,
  voucherNumber,
  voucherRequest,
} from "@/domain/pms/invoicing";
import {
  PersonInput,
  registrationProblem,
  retainUntil,
  toRows,
} from "@/domain/pms/registrations";
import { receptionSettings } from "@/domain/pms/reception-settings";
import { decryptBytes, encryptBytes, imageType } from "@/lib/guest-files";

describe("factura", () => {
  it("elige la letra según quién emite y quién recibe", () => {
    expect(invoiceLetter("responsable_inscripto", "consumidor_final")).toBe(
      "B",
    );
    expect(
      invoiceLetter("responsable_inscripto", "responsable_inscripto"),
    ).toBe("A");
    expect(invoiceLetter("responsable_inscripto", "monotributo")).toBe("A");
    expect(invoiceLetter("monotributo", "responsable_inscripto")).toBe("C");
  });

  it("separa el IVA sin perder centavos", () => {
    expect(splitVat(121_000_00, "B")).toEqual({
      netCents: 100_000_00,
      vatCents: 21_000_00,
    });
    for (const t of [1, 99, 333_33, 1_234_567_89]) {
      const v = splitVat(t, "A");
      expect(v.netCents + v.vatCents).toBe(t);
    }
    expect(splitVat(500_00, "C")).toEqual({ netCents: 500_00, vatCents: 0 });
  });

  it("valida el CUIT y pide los datos que hacen falta", () => {
    expect(validCuit("20-40937847-2")).toBe(true);
    expect(validCuit("20-40937847-3")).toBe(false);
    const cf = {
      name: "",
      condition: "consumidor_final" as const,
      docType: 99 as const,
      docNumber: "",
    };
    expect(customerProblem(cf, "responsable_inscripto", 100_00)).toBeNull();
    expect(
      customerProblem(cf, "responsable_inscripto", 20_000_000_00),
    ).toContain("identificar");
    expect(
      customerProblem(
        { ...cf, condition: "monotributo" },
        "responsable_inscripto",
        100_00,
      ),
    ).toContain("CUIT");
  });

  it("arma el pedido a ARCA como servicio, con la factura asociada en la nota de crédito", () => {
    const base = {
      pointOfSale: 1,
      number: 7,
      date: "2026-12-15",
      serviceFrom: "2026-12-13",
      serviceTo: "2026-12-15",
      docType: 99,
      docNumber: "",
      customer: "consumidor_final" as const,
      netCents: 100_000_00,
      vatCents: 21_000_00,
      totalCents: 121_000_00,
    };
    expect(voucherRequest({ ...base, type: "B" })).toMatchObject({
      CbteTipo: 6,
      Concepto: 2,
      ImpTotal: 121000,
      ImpNeto: 100000,
      ImpIVA: 21000,
      DocNro: 0,
      FchServDesde: 20261213,
      CondicionIVAReceptorId: 5,
      Iva: [{ Id: 5, BaseImp: 100000, Importe: 21000 }],
    });
    const nc = voucherRequest({
      ...base,
      type: "NC_C",
      vatCents: 0,
      netCents: 121_000_00,
      related: { type: "C", pointOfSale: 1, number: 3 },
    });
    expect(nc).toMatchObject({
      CbteTipo: 13,
      CbtesAsoc: [{ Tipo: 11, PtoVta: 1, Nro: 3 }],
    });
    expect(nc).not.toHaveProperty("Iva");
  });

  it("el QR lleva los datos del comprobante", () => {
    const url = arcaQrUrl({
      date: "2026-12-15",
      cuit: "20-40937847-2",
      pointOfSale: 1,
      type: "B",
      number: 7,
      totalCents: 121_000_50,
      docType: 99,
      docNumber: "",
      cae: "76123456789012",
    });
    const data = JSON.parse(
      Buffer.from(new URL(url).searchParams.get("p")!, "base64").toString(),
    );
    expect(data).toMatchObject({
      ver: 1,
      tipoCmp: 6,
      nroCmp: 7,
      importe: 121000.5,
      codAut: 76123456789012,
    });
    expect(voucherNumber(1, 7)).toBe("0001-00000007");
  });
});

describe("ficha de pasajeros", () => {
  const person = (over: object = {}) =>
    PersonInput.parse({
      first_name: "Ana",
      last_name: "Paz",
      document_number: "30.111.222",
      nationality: "Argentina",
      birth_date: "1990-05-01",
      address: "Mitre 10",
      ...over,
    });
  const s = receptionSettings({});

  it("dice qué falta y no pide el domicilio a los acompañantes", () => {
    expect(
      registrationProblem([person(), person({ address: "" })], s, "2026-12-15"),
    ).toBeNull();
    expect(
      registrationProblem([person({ address: "" })], s, "2026-12-15"),
    ).toContain("domicilio");
    expect(
      registrationProblem([person({ document_number: "12" })], s, "2026-12-15"),
    ).toContain("DNI");
    expect(
      registrationProblem(
        [person({ birth_date: "2030-01-01" })],
        s,
        "2026-12-15",
      ),
    ).toContain("nacimiento");
  });

  it("respeta la configuración y no guarda campos ocultos", () => {
    const custom = receptionSettings({
      reception: {
        fields: { document: "hidden", occupation: "required" },
        retention_months: 24,
      },
    });
    expect(custom.fields.nationality).toBe("required");
    expect(registrationProblem([person()], custom, "2026-12-15")).toContain(
      "ocupación",
    );
    const [row] = toRows([person({ occupation: "Docente" })], custom, {
      photos: [],
      signature: "firma",
    });
    expect(row).toMatchObject({
      document_number: null,
      extra: { occupation: "Docente" },
      signature_path: "firma",
    });
    expect(
      toRows([person()], s, { photos: [], signature: null })[0].document_number,
    ).toBe("30111222");
    expect(retainUntil("2026-12-31", 2)).toBe("2027-02-28");
  });

  it("cifra y descifra archivos, y rechaza uno tocado", () => {
    const key = new Uint8Array(32).fill(7);
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2]);
    const enc = encryptBytes(png, key);
    expect(new Uint8Array(decryptBytes(enc, key))).toEqual(png);
    enc[enc.length - 1] ^= 1;
    expect(() => decryptBytes(enc, key)).toThrow();
    expect(imageType(png)).toBe("image/png");
    expect(
      imageType(new TextEncoder().encode("<svg onload=alert(1)>")),
    ).toBeNull();
  });
});

describe("tablero de limpieza", () => {
  const unit = (
    id: string,
    status: BoardUnit["status"] = "dirty",
  ): BoardUnit => ({ id, name: id, typeName: "Cabaña", status });
  const s = (
    unitId: string,
    checkIn: string,
    checkOut: string,
    status: BoardStay["status"],
    arrivalTime: string | null = null,
  ): BoardStay => ({
    unitId,
    checkIn,
    checkOut,
    status,
    arrivalTime,
  });
  const today = "2026-12-15";

  it("ordena: primero lo que espera una llegada, por hora", () => {
    const rows = buildBoard({
      date: today,
      today,
      units: [
        unit("A"),
        unit("B"),
        unit("C"),
        unit("D", "clean"),
        unit("E", "out_of_service"),
      ],
      stays: [
        s("A", "2026-12-13", today, "checked_out"),
        s("A", today, "2026-12-18", "confirmed", "18:00:00"),
        s("B", "2026-12-13", today, "checked_in"),
        s("B", today, "2026-12-17", "confirmed", "14:00:00"),
        s("C", "2026-12-14", "2026-12-17", "checked_in"),
      ],
      cleanedToday: new Set(),
    });
    expect(rows.map((r) => r.unitId)).toEqual(["B", "A", "C", "D", "E"]);
    expect(rows[0]).toMatchObject({
      job: "departure",
      waitingCheckout: true,
      arrival: "14:00",
    });
    expect(rows[2].job).toBe("stayover");
  });

  it("el repaso queda hecho cuando alguien la marcó hoy", () => {
    const board = (cleaned: string[]) =>
      buildBoard({
        date: today,
        today,
        units: [unit("C", "clean")],
        stays: [s("C", "2026-12-14", "2026-12-17", "checked_in")],
        cleanedToday: new Set(cleaned),
      })[0].done;
    expect(board([])).toBe(false);
    expect(board(["C"])).toBe(true);
  });

  it("el de mañana se arma solo, también con quien llega hoy", () => {
    const rows = buildBoard({
      date: "2026-12-16",
      today,
      units: [unit("A"), unit("B")],
      stays: [
        s("A", today, "2026-12-16", "confirmed"),
        s("B", today, "2026-12-19", "confirmed"),
      ],
      cleanedToday: new Set(),
    });
    expect(Object.fromEntries(rows.map((r) => [r.unitId, r.job]))).toEqual({
      A: "departure",
      B: "stayover",
    });
  });
});

describe("cierre diario", () => {
  it("cierra ayer, recién desde las 3 de la hora del hotel", () => {
    const tz = "America/Argentina/Buenos_Aires";
    expect(dateToClose(new Date("2026-12-15T05:59:00Z"), tz)).toBeNull();
    expect(dateToClose(new Date("2026-12-15T06:05:00Z"), tz)).toBe(
      "2026-12-14",
    );
    expect(dateToClose(new Date("2026-12-15T03:10:00Z"), tz)).toBeNull();
  });

  it("el email escapa los nombres", () => {
    const r = {
      currency: "ARS",
      occupancy: 0.5,
      unitsSold: 5,
      unitsAvailable: 10,
      adrCents: 100_00,
      roomRevenueCents: 500_00,
      arrivals: { done: 1, expected: 2 },
      departures: { done: 0, expected: 0 },
      noShows: ["<b>Ana</b>"],
      alerts: [],
      payments: [],
    } as unknown as CloseReport;
    const html = reportHtml("Cierre", r);
    expect(html).toContain("50% (5 de 10)");
    expect(html).not.toContain("<b>Ana");
  });
});
