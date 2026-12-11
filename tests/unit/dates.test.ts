import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatLongDate, localToUtc, toLocalDateString } from "@/lib/dates";

describe("fechas en hora de Argentina", () => {
  it("muestra en hora de Buenos Aires (UTC-3)", () => {
    expect(formatDateTime("2026-12-11T02:30:00Z")).toBe("10/12/2026 23:30");
    expect(formatDate("2026-12-11T02:30:00Z")).toBe("10/12/2026");
  });
  it("la fecha calendario cambia según la zona", () => {
    expect(toLocalDateString("2026-12-11T02:30:00Z")).toBe("2026-12-10");
    expect(toLocalDateString("2026-12-11T02:30:00Z", "UTC")).toBe("2026-12-11");
  });
  it("convierte hora local a UTC", () => {
    expect(localToUtc("2026-12-11", "14:00").toISOString()).toBe("2026-12-11T17:00:00.000Z");
  });
  it("escribe la fecha larga en castellano", () => {
    expect(formatLongDate("2026-12-11T15:00:00Z")).toBe("viernes 11 de diciembre");
  });
});
