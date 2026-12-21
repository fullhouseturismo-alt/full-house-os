// Lectura por tema con el modelo real: 30 textos simulados y revisados a mano. En cada uno están los
// temas que tiene que encontrar con su signo (null: se acepta si aparece o no).
import { describe, expect, it } from "vitest";
import { isLiteral, readTexts } from "@/ai/feedback/read";
import { adminClient } from "../helpers/supabase";
import cases from "./data/satisfaccion.json";

const db = adminClient();
type Expect = Record<string, 1 | -1 | null>;

const suite = process.env.EVAL_SUITE;
describe.skipIf(!!suite && suite !== "satisfaccion")("lectura por tema", () => {
  it("encuentra los temas con su signo y no inventa", async () => {
    const { data: p, error } = await db
      .from("properties")
      .select("id, org_id")
      .eq("is_demo", true)
      .limit(1)
      .single();
    if (error) throw error;
    const ctx = { db, orgId: p.org_id, propertyId: p.id };
    const batches = [0, 8, 16, 24].map((i) => cases.slice(i, i + 8));
    const got = (
      await Promise.all(
        batches.map((b) =>
          readTexts(
            ctx,
            b.map((c) => ({ body: c.text, context: c.context })),
          ),
        ),
      )
    ).flat();
    let wanted = 0;
    let found = 0;
    const problems: string[] = [];
    cases.forEach((c, i) => {
      const expected = c.expect as Expect;
      const items = got[i]!;
      for (const it of items) expect(isLiteral(it.quote, c.text)).toBe(true);
      for (const [aspect, sign] of Object.entries(expected)) {
        if (sign === null) continue;
        wanted++;
        if (
          items.some(
            (x) => x.aspect === aspect && Math.sign(x.sentiment) === sign,
          )
        )
          found++;
        else problems.push(`falta ${aspect} (${sign}) en "${c.text}"`);
      }
      for (const x of items)
        if (!(x.aspect in expected))
          problems.push(`de más ${x.aspect} (${x.sentiment}) en "${c.text}"`);
    });
    console.log(`${found} de ${wanted} temas\n${problems.join("\n")}`);
    expect(found / wanted).toBeGreaterThanOrEqual(0.9);
    expect(
      problems.filter((x) => x.startsWith("de más")).length,
    ).toBeLessThanOrEqual(4);
  }, 120_000);
});
