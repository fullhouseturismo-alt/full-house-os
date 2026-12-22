// Briefs con el modelo real: un reel y una foto para dos tipos de huésped de la demo. Mide si pasan el
// control de la marca y si respetan los datos. Cuesta centavos; borra lo que crea.
import { describe, expect, it } from "vitest";
import { briefProblems, generateBrief } from "@/ai/creative/brief";
import { adminClient } from "../helpers/supabase";

const db = adminClient();
const suite = process.env.EVAL_SUITE;
const NAMES_IDEAL =
  /\b(si|para|ustedes|son|sos|viajan|vienen|tienen|buscan|quer[eé]s|quieren)\b/i;

describe.skipIf(suite !== "creativos")("briefs", () => {
  it.each([
    ["Parejas", "reel"],
    ["Barras de amigos", "static"],
  ] as const)(
    "%s, %s",
    async (persona, format) => {
      const { data: p, error } = await db
        .from("personas")
        .select("id, property_id")
        .ilike("name", `${persona}%`)
        .eq("property_id", "8d770639-c449-4580-a2a1-b9a0ea9a0021")
        .limit(1)
        .single();
      if (error) throw error;
      const r = await generateBrief(db, p.property_id, {
        personaId: p.id,
        format,
      });
      const { data: saved } = await db
        .from("creatives")
        .select("name, copy_variants, brief")
        .eq("id", r.id)
        .single();
      await db.from("creatives").delete().eq("id", r.id);
      console.log(
        `USD ${(r.costMicros / 1e6).toFixed(3)}\n${JSON.stringify(r.output, null, 1)}`,
      );
      expect(saved).not.toBeNull();
      expect(briefProblems(r.output, format)).toEqual([]);
      for (const c of r.output.copies) {
        expect(c.first_line, c.first_line).toMatch(NAMES_IDEAL);
        expect(c.body).toMatch(/whatsapp|escrib|mand/i);
      }
    },
    240_000,
  );
});
