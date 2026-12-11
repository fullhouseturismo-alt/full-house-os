import { describe, expect, it } from "vitest";
import { slugify } from "@/lib/slug";
import { isPublicPath } from "@/lib/supabase/proxy";

describe("slugify", () => {
  it("saca tildes y espacios", () => {
    expect(slugify("Cabañas La Guarida")).toBe("cabanas-la-guarida");
    expect(slugify("  Hotel  Ñandú!! ")).toBe("hotel-nandu");
  });
});

describe("rutas públicas", () => {
  it("el panel es privado y login, conserje y motor de reservas son públicos", () => {
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/alojamientos")).toBe(false);
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/auth/callback")).toBe(true);
    expect(isPublicPath("/g/abc")).toBe(true);
    expect(isPublicPath("/r/hotel")).toBe(true);
  });
});
