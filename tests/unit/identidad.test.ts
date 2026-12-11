// Normalización de teléfonos y emails, etiqueta de confianza y código ref de WhatsApp.
import { describe, expect, it } from "vitest";
import { adPlatformFor, confidenceFor, eventRow } from "@/domain/events/track";
import { extractRefCode, stripRefCode } from "@/domain/identity/ref-code";
import {
  hashIdentity,
  normalizeEmail,
  normalizePhone,
} from "@/domain/identity/normalize";
import { normalizeIdentifiers } from "@/domain/identity/resolve";

describe("normalizePhone", () => {
  it.each([
    ["0351 15 1234567", "+5493511234567"],
    ["+54 9 351 1234567", "+5493511234567"],
    ["351 1234567", "+5493511234567"],
    ["(0351) 15-123-4567", "+5493511234567"],
    ["5493511234567", "+5493511234567"],
    ["11 1234-5678", "+5491112345678"],
    ["011 15 1234-5678", "+5491112345678"],
    ["+54 11 1234 5678", "+5491112345678"],
    ["2944 15 123456", "+5492944123456"],
  ])("argentino %s → %s", (raw, expected) => {
    expect(normalizePhone(raw)).toBe(expected);
  });

  it("el mismo celular escrito de cinco formas da un solo valor", () => {
    const forms = [
      "0351 15 555-9911",
      "+54 9 351 555 9911",
      "351 5559911",
      "+543515559911",
      "5493515559911",
    ];
    expect(new Set(forms.map((f) => normalizePhone(f))).size).toBe(1);
  });

  it("extranjeros", () => {
    expect(normalizePhone("+598 99 123 456")).toBe("+59899123456");
    expect(normalizePhone("+1 415 555 2671")).toBe("+14155552671");
    expect(normalizePhone("+55 11 91234 5678")).toBe("+5511912345678");
  });

  it("rechaza lo que no se puede ubicar", () => {
    expect(normalizePhone("15 1234 5678")).toBeNull();
    expect(normalizePhone("1234")).toBeNull();
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone(null)).toBeNull();
    expect(normalizePhone("hola")).toBeNull();
  });
});

describe("normalizeEmail y hash", () => {
  it("minúsculas y sin espacios", () => {
    expect(normalizeEmail("  Ana.Perez@Gmail.COM ")).toBe(
      "ana.perez@gmail.com",
    );
    expect(normalizeEmail("no-es-email")).toBeNull();
  });

  it("hash SHA-256 como piden las plataformas", () => {
    // Teléfono sin "+", email en minúsculas.
    expect(hashIdentity("phone", "+5493511234567")).toBe(
      hashIdentity("phone", "5493511234567"),
    );
    expect(hashIdentity("email", "Ana@x.com")).toBe(
      hashIdentity("email", "ana@x.com"),
    );
    expect(hashIdentity("email", "ana@x.com")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("normalizeIdentifiers descarta vacíos y normaliza el wa_id sin +", () => {
    expect(
      normalizeIdentifiers({
        phone: "0351 15 1234567",
        wa_id: "5493511234567",
        email: "",
        fbclid: " X ",
      }),
    ).toEqual([
      { kind: "phone", value: "+5493511234567" },
      { kind: "wa_id", value: "5493511234567" },
      { kind: "fbclid", value: "X" },
    ]);
  });
});

describe("confianza y plataforma", () => {
  it("web con ID de clic es VERIFICADO; solo UTM es PROXY", () => {
    expect(confidenceFor("web", { fbclid: "a" })).toBe("verified");
    expect(confidenceFor("web", { gclid: "a" })).toBe("verified");
    expect(confidenceFor("web", {})).toBe("proxy");
    expect(confidenceFor("web", { fbp: "fb.1.x" })).toBe("proxy");
    expect(confidenceFor("panel")).toBe("verified");
  });

  it("plataforma por ID de clic o por UTM", () => {
    expect(adPlatformFor({ fbclid: "a" })).toBe("meta");
    expect(adPlatformFor({}, { utm_source: "Instagram" })).toBe("meta");
    expect(adPlatformFor({ gclid: "a" })).toBe("google");
    expect(adPlatformFor({}, { utm_source: "newsletter" })).toBeNull();
  });

  it("no acepta nombres de evento inventados", () => {
    expect(() =>
      eventRow({
        orgId: "o",
        name: "visita" as never,
        dedupKey: "k",
        source: "web",
      }),
    ).toThrow(/no permitido/);
  });
});

describe("código ref de WhatsApp", () => {
  it("lo encuentra en el texto y lo limpia", () => {
    expect(
      extractRefCode("Hola! Quiero consultar por una cabaña ref:cm7bwe"),
    ).toBe("CM7BWE");
    expect(extractRefCode("Hola, sin código")).toBeNull();
    expect(stripRefCode("Hola! Quiero consultar ref:CM7BWE")).toBe(
      "Hola! Quiero consultar",
    );
  });
});
