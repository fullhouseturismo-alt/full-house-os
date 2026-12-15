// Regla permanente: todo se prueba en celular y en escritorio. Este control corre en `npm run check`
// y falla si alguien saca un tamaño, saltea una prueba o suma una pantalla sin probarla.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import config from "../../playwright.config";
import { SCREENS } from "../e2e/pantallas";

const routes = readdirSync("src/app", { recursive: true, encoding: "utf8" })
  .map((f) => f.replaceAll("\\", "/"))
  .filter((f) => f === "page.tsx" || f.endsWith("/page.tsx"))
  .map(
    (f) =>
      "/" +
      f
        .split("/")
        .slice(0, -1)
        .filter((p) => !p.startsWith("("))
        .join("/"),
  );

describe("todo se prueba en celular y en escritorio", () => {
  it("Playwright corre los dos tamaños con todas las pruebas", () => {
    const projects = config.projects ?? [];
    const widths = projects.map((p) => p.use?.viewport?.width ?? 0);
    expect(widths.some((w) => w > 0 && w <= 390)).toBe(true);
    expect(widths.some((w) => w >= 1280)).toBe(true);
    for (const p of projects)
      expect([p.testMatch, p.testIgnore, p.grep, p.grepInvert]).toEqual(
        Array(4).fill(undefined),
      );
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
    expect(scripts.e2e).not.toContain("--project");
  });

  it("cada pantalla está en la lista que se recorre", () => {
    expect(Object.keys(SCREENS).sort()).toEqual([...routes].sort());
  });

  it("ninguna prueba se saltea", () => {
    for (const f of readdirSync("tests/e2e").filter((n) =>
      n.endsWith(".spec.ts"),
    ))
      expect(readFileSync(join("tests/e2e", f), "utf8"), f).not.toMatch(
        /\btest\.(skip|only|fixme)\b/,
      );
  });
});
