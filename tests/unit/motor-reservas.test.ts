// Web de reservas sin base: parámetros de la dirección, configuración, textos y dominio propio.
import { describe, expect, it } from "vitest";
import { originLabel } from "@/domain/booking-engine/admin";
import {
  dateProblem,
  readSearch,
  searchQuery,
  stayRequest,
} from "@/domain/booking-engine/params";
import { searchTypes } from "@/domain/booking-engine/search";
import {
  bookingEngineSettings,
  hotelText,
  LANGS,
  readableOn,
} from "@/domain/booking-engine/settings";
import { moneyText, TEXTS } from "@/domain/booking-engine/texts";
import { hotelDomain } from "@/lib/hotel-domain";

const today = "2026-12-15";

describe("lo que llega en la dirección", () => {
  it("lee una búsqueda y la vuelve a armar igual", () => {
    const s = readSearch(
      {
        in: "2026-12-20",
        out: "2026-12-23",
        adults: "2",
        ages: "4,9",
        lang: "en",
      },
      today,
    );
    expect(stayRequest(s)).toEqual({
      checkIn: "2026-12-20",
      checkOut: "2026-12-23",
      adults: 2,
      children: 2,
      childrenAges: [4, 9],
    });
    expect(
      readSearch(
        Object.fromEntries(new URLSearchParams(searchQuery(s))),
        today,
      ),
    ).toEqual(s);
  });

  it("ignora la basura en vez de romperse", () => {
    const s = readSearch(
      {
        in: "2026-02-31",
        out: "x",
        adults: "-3",
        ages: "99,a,5",
        lang: "ruso",
      },
      today,
    );
    expect(s).toMatchObject({
      checkIn: null,
      adults: 2,
      childrenAges: [5],
      lang: "es",
    });
    expect(stayRequest(s)).toBeNull();
  });

  it("si llega la cantidad de chicos sin edades, no los pierde", () => {
    expect(readSearch({ kids: "2" }, today).childrenAges).toEqual([5, 5]);
    expect(readSearch({ kids: "2", ages: "9,3" }, today).childrenAges).toEqual([9, 3]);
    expect(readSearch({ kids: "9999" }, today).childrenAges).toHaveLength(8);
    expect(readSearch({ kids: "-1" }, today).childrenAges).toEqual([]);
  });

  it("explica cada problema de fechas", () => {
    expect(dateProblem("2026-12-14", "2026-12-16", today)).toBe("past");
    expect(dateProblem("2026-12-20", "2026-12-20", today)).toBe("order");
    expect(dateProblem("2026-12-20", "2027-03-20", today)).toBe("too_long");
    expect(dateProblem("2030-01-01", "2030-01-03", today)).toBe("too_far");
    expect(dateProblem(today, "2026-12-16", today)).toBeNull();
  });
});

describe("configuración", () => {
  it("sin configurar no está publicada, y un dato roto no tira la página", () => {
    expect(bookingEngineSettings({}).enabled).toBe(false);
    expect(
      bookingEngineSettings({
        booking_engine: {
          enabled: true,
          color: "red;}",
          domain: "a b",
          whatsapp: "351",
        },
      }),
    ).toMatchObject({
      enabled: true,
      color: "#1f4d3a",
      domain: "",
      whatsapp: "",
    });
  });

  it("elige blanco o negro según el color del hotel", () => {
    expect(readableOn("#1f4d3a")).toBe("#ffffff");
    expect(readableOn("#ffe08a")).toBe("#111111");
  });

  it("usa la traducción y, si falta, el castellano", () => {
    const s = {
      translations: { Desayuno: { en: "Breakfast", pt: "Café da manhã" } },
    };
    expect(hotelText(s, "en", "Desayuno")).toBe("Breakfast");
    expect(hotelText(s, "pt", "Asado")).toBe("Asado");
    expect(hotelText(s, "es", "Desayuno")).toBe("Desayuno");
  });

  it("reconoce el dominio de un hotel y no toca el de la app", () => {
    expect(hotelDomain("reservas.hotel.com")).toBe("reservas.hotel.com");
    for (const h of [
      "localhost:3000",
      "full-house-os.vercel.app",
      "127.0.0.1:3000",
      "",
    ])
      expect(hotelDomain(h)).toBeNull();
  });
});

describe("textos", () => {
  const flat = (o: object): string[] =>
    Object.values(o).flatMap((v) =>
      typeof v === "string"
        ? [v]
        : typeof v === "function"
          ? [String((v as (...a: unknown[]) => unknown)(2, 1))]
          : flat(v as object),
    );
  it("no usan vocabulario prohibido ni guiones largos en ningún idioma", () => {
    for (const l of LANGS)
      expect(flat(TEXTS[l]).join("\n")).not.toMatch(
        /engagement|optimi[zs]|potenci|sinergia|synerg|leverage|—|–|descuento|discount|desconto/i,
      );
  });

  it("aclara que son pesos argentinos fuera del castellano", () => {
    expect(moneyText("es", 14_400_000, "ARS")).toBe("$ 144.000");
    expect(moneyText("en", 14_400_000, "ARS")).toBe("ARS 144.000");
  });
});

describe("búsqueda", () => {
  const data = (verified: boolean) => ({
    unitTypes: [
      {
        id: "t",
        name: "Cabaña",
        maxAdults: 2,
        maxChildren: 0,
        maxOccupancy: 2,
      },
    ],
    nights: [{ unitTypeId: "t", night: "2026-12-20", available: 1, verified }],
    restrictions: [],
    rates: ["p", "q"].map((ratePlanId) => ({
      unitTypeId: "t",
      ratePlanId,
      date: "2026-12-20",
      priceCents: 100_00,
      extraAdultCents: 0,
      extraChildCents: 0,
    })),
    ratePlans: [
      {
        id: "p",
        name: "Estándar",
        depositPct: 30,
        includes: null,
        refundable: true,
      },
      {
        id: "q",
        name: "Sin seña",
        depositPct: 0,
        includes: null,
        refundable: true,
      },
    ],
  });
  const req = {
    checkIn: "2026-12-20",
    checkOut: "2026-12-21",
    adults: 2,
    children: 0,
  };
  it("ofrece solo planes con seña y nunca una disponibilidad sin confirmar", () => {
    const [ok] = searchTypes(data(true), req, today, new Date());
    expect(ok!.plans.map((p) => p.ratePlan.id)).toEqual(["p"]);
    const [no] = searchTypes(data(false), req, today, new Date());
    expect(no).toMatchObject({ plans: [], unverified: true });
  });
});

describe("origen", () => {
  it("dice de qué anuncio vino o que fue directo", () => {
    expect(
      originLabel({
        utm: { utm_campaign: "verano" },
        click_ids: { fbclid: "x" },
      }),
    ).toBe("Meta, campaña verano");
    expect(originLabel({ utm: {}, click_ids: {} })).toBe(
      "Directo, sin anuncio",
    );
    expect(originLabel(null)).toBe("Directo, sin anuncio");
  });
});
