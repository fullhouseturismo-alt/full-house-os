// Importador de reservas (parseo, columnas, validación) y cuentas del calendario.
import { describe, expect, it } from "vitest";
import {
  barLayout,
  calendarWindow,
  datesAfterDrop,
  startOfWeek,
} from "@/domain/pms/calendar";
import { describeAudit } from "@/domain/pms/history";
import {
  guessMapping,
  missingFields,
  parseCsv,
  parseImportAmount,
  parseImportChannel,
  parseImportDate,
  validateImport,
  type ImportCatalog,
} from "@/domain/pms/import";

const catalog: ImportCatalog = {
  unitTypes: [
    { id: "t-fam", name: "Cabaña Familiar" },
    { id: "t-arr", name: "Cabaña Arroyo" },
  ],
  units: [
    { id: "u-3", name: "Cabaña 3", code: "C3", unitTypeId: "t-fam" },
    { id: "u-7", name: "Cabaña 7", code: "C7", unitTypeId: "t-arr" },
  ],
};

describe("parseCsv", () => {
  it("lee punto y coma, comillas, comillas dobles y BOM", () => {
    const rows = parseCsv(
      '﻿Huésped;Llegada;Notas\r\n"Pérez; Ana";15/01/2027;"dijo ""hola"""\r\n\r\nLuis;16/01/2027;\n',
    );
    expect(rows).toEqual([
      ["Huésped", "Llegada", "Notas"],
      ["Pérez; Ana", "15/01/2027", 'dijo "hola"'],
      ["Luis", "16/01/2027", ""],
    ]);
  });

  it("detecta coma y tabulación", () => {
    expect(parseCsv("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseCsv("a\tb\n1\t2")[1]).toEqual(["1", "2"]);
  });

  it("respeta saltos de línea dentro de comillas", () => {
    expect(parseCsv('n,obs\nAna,"línea 1\nlínea 2"')[1]).toEqual([
      "Ana",
      "línea 1\nlínea 2",
    ]);
  });
});

describe("valores", () => {
  it("fechas en formatos de planilla", () => {
    expect(parseImportDate("2027-01-15")).toBe("2027-01-15");
    expect(parseImportDate("15/01/2027")).toBe("2027-01-15");
    expect(parseImportDate("5-1-27")).toBe("2027-01-05");
    expect(parseImportDate("15.01.2027")).toBe("2027-01-15");
    expect(parseImportDate("46402")).toBe("2027-01-15"); // número de serie de Excel
    expect(parseImportDate("31/02/2027")).toBeNull();
    expect(parseImportDate("mañana")).toBeNull();
    expect(parseImportDate("")).toBeNull();
  });

  it("montos a la argentina y con punto decimal", () => {
    expect(parseImportAmount("$ 150.000")).toBe(15_000_000);
    expect(parseImportAmount("150000")).toBe(15_000_000);
    expect(parseImportAmount("150.000,50")).toBe(15_000_050);
    expect(parseImportAmount("150000.5")).toBe(15_000_050);
    expect(parseImportAmount("150,000.50")).toBe(15_000_050);
    expect(parseImportAmount("")).toBe(0);
    expect(parseImportAmount("mucho")).toBeNull();
  });

  it("canales", () => {
    expect(parseImportChannel("Booking.com")).toBe("booking");
    expect(parseImportChannel("AIRBNB")).toBe("airbnb");
    expect(parseImportChannel("WhatsApp")).toBe("direct_whatsapp");
    expect(parseImportChannel("Teléfono")).toBe("direct_phone");
    expect(parseImportChannel("")).toBe("direct_phone");
    expect(parseImportChannel("Trivago")).toBe("other");
  });
});

describe("guessMapping", () => {
  it("reconoce encabezados comunes sin acentos ni mayúsculas", () => {
    const m = guessMapping([
      "Nombre y apellido",
      "Teléfono",
      "E-mail",
      "Fecha de llegada",
      "Fecha de salida",
      "Cabaña",
      "Origen",
      "Total",
      "Seña",
      "Nro reserva",
    ]);
    expect(m).toMatchObject({
      guestName: 0,
      phone: 1,
      email: 2,
      checkIn: 3,
      checkOut: 4,
      unit: 5,
      channel: 6,
      total: 7,
      paid: 8,
      reference: 9,
    });
    expect(missingFields(m)).toEqual([]);
  });

  it("avisa qué obligatorios faltan", () => {
    const m = guessMapping(["Huésped", "Llegada"]);
    expect(missingFields(m)).toEqual(["checkOut", "unit"]);
  });

  it("no usa dos veces la misma columna", () => {
    const m = guessMapping(["Llegada", "Salida", "Unidad", "Huésped"]);
    const used = Object.values(m).filter((v) => v !== null);
    expect(new Set(used).size).toBe(used.length);
  });
});

describe("validateImport", () => {
  const header = [
    "Huésped",
    "Teléfono",
    "Email",
    "Llegada",
    "Salida",
    "Unidad",
    "Canal",
    "Total",
    "Pagado",
    "Referencia",
  ];
  const mapping = guessMapping(header);

  it("separa filas buenas de filas con problemas, con el número de fila", () => {
    const data = [
      header,
      [
        "Ana Pérez",
        "351 555 1234",
        "ana@test.com",
        "15/01/2027",
        "18/01/2027",
        "Cabaña 3",
        "Booking",
        "$ 300.000",
        "90.000",
        "B-1",
      ],
      [
        "Luis",
        "",
        "",
        "20/01/2027",
        "22/01/2027",
        "cabaña familiar",
        "",
        "200000",
        "",
        "",
      ],
      [
        "",
        "",
        "",
        "15/01/2027",
        "14/01/2027",
        "Cabaña 99",
        "",
        "mucho",
        "",
        "",
      ],
      [
        "Repetido",
        "",
        "",
        "15/02/2027",
        "16/02/2027",
        "C7",
        "Airbnb",
        "",
        "",
        "B-1",
      ],
    ];
    const v = validateImport(data, mapping, catalog, { today: "2026-12-12" });
    expect(v.rows).toHaveLength(2);
    expect(v.rows[0]).toMatchObject({
      line: 2,
      guestName: "Ana Pérez",
      unitId: "u-3",
      unitTypeId: "t-fam",
      channel: "booking",
      totalCents: 30_000_000,
      paidCents: 9_000_000,
      reference: "B-1",
      checkIn: "2027-01-15",
      checkOut: "2027-01-18",
    });
    expect(v.rows[1]).toMatchObject({
      line: 3,
      unitId: null,
      unitTypeId: "t-fam",
      channel: "direct_phone",
    });
    expect(v.problems.map((p) => p.line)).toEqual([4, 5]);
    const bad = v.problems[0].problems.join(" ");
    expect(bad).toContain("Falta el nombre");
    expect(bad).toContain("después de la llegada");
    expect(bad).toContain('"Cabaña 99"');
    expect(bad).toContain("no es un monto");
    expect(v.problems[1].problems.join(" ")).toContain("repetida");
  });

  it("rechaza estadías que ya terminaron", () => {
    const v = validateImport(
      [
        header,
        ["Ana", "", "", "01/12/2026", "05/12/2026", "Cabaña 3", "", "", "", ""],
      ],
      mapping,
      catalog,
      { today: "2026-12-12" },
    );
    expect(v.rows).toHaveLength(0);
    expect(v.problems[0].problems[0]).toContain("ya terminó");
  });

  it("sin encabezado numera desde la fila 1", () => {
    const v = validateImport(
      [["Ana", "", "", "2027-01-15", "2027-01-16", "Cabaña 7", "", "", "", ""]],
      mapping,
      catalog,
      { hasHeader: false },
    );
    expect(v.rows[0].line).toBe(1);
  });
});

describe("calendario", () => {
  it("ubica barras dentro y cortadas por el rango", () => {
    expect(barLayout("2027-01-03", "2027-01-06", "2027-01-01", 14)).toEqual({
      start: 2,
      span: 3,
      cutStart: false,
      cutEnd: false,
    });
    expect(barLayout("2026-12-30", "2027-01-03", "2027-01-01", 7)).toEqual({
      start: 0,
      span: 2,
      cutStart: true,
      cutEnd: false,
    });
    expect(
      barLayout("2027-01-06", "2027-01-10", "2027-01-01", 7),
    ).toMatchObject({
      start: 5,
      span: 2,
      cutEnd: true,
    });
    expect(barLayout("2026-12-20", "2027-01-01", "2027-01-01", 7)).toBeNull();
  });

  it("al soltar mantiene las noches y respeta dónde se agarró", () => {
    expect(datesAfterDrop("2027-01-10", "2027-01-13", 0, "2027-01-15")).toEqual(
      {
        checkIn: "2027-01-15",
        checkOut: "2027-01-18",
      },
    );
    expect(datesAfterDrop("2027-01-10", "2027-01-13", 2, "2027-01-15")).toEqual(
      {
        checkIn: "2027-01-13",
        checkOut: "2027-01-16",
      },
    );
    // Un agarre fuera de la estadía se recorta a la última noche.
    expect(
      datesAfterDrop("2027-01-10", "2027-01-12", 9, "2027-01-15").checkIn,
    ).toBe("2027-01-14");
  });

  it("semana y ventana", () => {
    expect(startOfWeek("2027-01-14")).toBe("2027-01-11"); // jueves -> lunes
    expect(startOfWeek("2027-01-17")).toBe("2027-01-11"); // domingo -> lunes anterior
    expect(calendarWindow(undefined, undefined, "2027-01-14")).toEqual({
      start: "2027-01-12",
      days: 21,
    });
    expect(calendarWindow("2027-02-01", "28", "2027-01-14")).toEqual({
      start: "2027-02-01",
      days: 28,
    });
    expect(calendarWindow("cualquiera", "999", "2027-01-14").days).toBe(21);
  });
});

describe("historial", () => {
  it("cuenta un movimiento de unidad y fechas en criollo", () => {
    const text = describeAudit(
      {
        action: "reservation_moved",
        diff: {
          source: "panel",
          from: {
            unit_id: "u-3",
            check_in: "2027-01-10",
            check_out: "2027-01-12",
          },
          to: {
            unit_id: "u-7",
            check_in: "2027-01-11",
            check_out: "2027-01-13",
          },
        },
      },
      { "u-3": "Cabaña 3", "u-7": "Cabaña 7" },
    );
    expect(text).toBe(
      "Se movió desde el panel: de Cabaña 3 a Cabaña 7; fechas del 10/01 al 12/01 pasaron al 11/01 al 13/01.",
    );
    expect(
      describeAudit(
        {
          action: "reservation_cancelled",
          diff: { source: "import", cancel_reason: "Cambió de planes." },
        },
        {},
      ),
    ).toBe("Se canceló por el importador. Motivo: Cambió de planes.");
  });
});
