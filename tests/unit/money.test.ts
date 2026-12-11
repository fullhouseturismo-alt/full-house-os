import { describe, expect, it } from "vitest";
import { formatMoney, parseMoneyToCents } from "@/lib/money";

describe("formatMoney", () => {
  it("formatea pesos sin centavos cuando no hay", () => {
    expect(formatMoney(1234500, "ARS")).toBe("$ 12.345");
  });
  it("muestra centavos cuando hay", () => {
    expect(formatMoney(1234567, "ARS")).toBe("$ 12.345,67");
  });
  it("formatea dólares", () => {
    expect(formatMoney(150000n, "USD", { cents: "always" })).toBe("US$ 1.500,00");
  });
  it("acepta bigint grandes", () => {
    expect(formatMoney(12345678900n, "ARS")).toBe("$ 123.456.789");
  });
  it("formatea negativos", () => {
    expect(formatMoney(-50050, "ARS")).toBe("-$ 500,50");
  });
  it("rechaza montos con decimales (tienen que ser centavos)", () => {
    expect(() => formatMoney(10.5, "ARS")).toThrow();
  });
});

describe("parseMoneyToCents", () => {
  it("lee el formato argentino", () => {
    expect(parseMoneyToCents("12.345,67")).toBe(1234567n);
    expect(parseMoneyToCents("$ 1.500")).toBe(150000n);
    expect(parseMoneyToCents("1500")).toBe(150000n);
    expect(parseMoneyToCents("1500,5")).toBe(150050n);
  });
  it("devuelve null si no es un número", () => {
    expect(parseMoneyToCents("doce")).toBeNull();
    expect(parseMoneyToCents("1,2,3")).toBeNull();
  });
});
