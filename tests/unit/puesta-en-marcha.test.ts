import { describe, expect, it } from "vitest";
import {
  cleanDomain,
  nextStep,
  setupGroups,
  type SetupFacts,
} from "@/domain/setup/steps";

const EMPTY: SetupFacts = {
  city: null,
  province: null,
  members: 0,
  unitTypes: 0,
  units: 0,
  ratePlans: 0,
  daysWithRates: 0,
  policies: [],
  managerPhone: false,
  bankTransfer: false,
  knowledge: 0,
  mercadoPago: false,
  whatsapp: false,
  webEnabled: false,
  domains: 0,
  channels: 0,
  emailDomain: false,
  offers: 0,
  futureReservations: 0,
  costs: 0,
  fiscal: false,
};
const step = (f: Partial<SetupFacts>, key: string) =>
  setupGroups({ ...EMPTY, ...f })
    .flatMap((g) => g.steps)
    .find((s) => s.key === key);

describe("puesta en marcha", () => {
  it("un alojamiento recién creado arranca por la ficha", () => {
    expect(nextStep(setupGroups(EMPTY))?.key).toBe("ficha");
  });
  it("con la ficha completa sigue con las unidades", () => {
    const f = { ...EMPTY, city: "Mina Clavero", province: "Córdoba" };
    expect(nextStep(setupGroups(f))?.key).toBe("unidades");
  });
  it("las tarifas a medias muestran cuánto falta y no se dan por hechas", () => {
    expect(step({ daysWithRates: 30 }, "tarifas")).toMatchObject({
      done: false,
      progress: "30 de 90 días con precio",
    });
    expect(step({ daysWithRates: 90 }, "tarifas")?.done).toBe(true);
  });
  it("lo que conecta Full House no se propone como paso siguiente", () => {
    expect(step({}, "whatsapp")?.href).toBeUndefined();
  });
  it("la seña se puede cobrar por transferencia o por Mercado Pago", () => {
    expect(step({ bankTransfer: true }, "cobro")?.done).toBe(true);
    expect(step({ mercadoPago: true }, "cobro")?.done).toBe(true);
    expect(step({}, "cobro")?.done).toBe(false);
  });
  it("quien no ve los números no ve el paso de costos", () => {
    expect(step({ costs: null }, "costos")).toBeUndefined();
  });
});

describe("web del hotel", () => {
  it("entiende lo que se copia del navegador", () => {
    expect(cleanDomain("https://www.MiHotel.com.ar/inicio?x=1")).toBe(
      "mihotel.com.ar",
    );
    expect(cleanDomain("reservas.mihotel.com")).toBe("reservas.mihotel.com");
  });
  it("rechaza lo que no es un dominio", () => {
    for (const x of ["", "mihotel", "hola que tal", "com", "*.com", ".com"])
      expect(cleanDomain(x), x).toBeNull();
  });
});
