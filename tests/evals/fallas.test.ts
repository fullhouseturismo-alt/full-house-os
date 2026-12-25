// Suite "fallas" con Claude real (cuesta plata): npm run evals:fallas. Para algunos casos:
// EVAL_CASES=V-01,V-02 npm run evals:fallas.
import { describe, expect, it } from "vitest";
import { adminClient } from "../helpers/supabase";
import { fallasCases } from "./data/fallas";
import { realesCases } from "./data/reales";
import { runFallas } from "./lib/fallas";
import { suiteEnabled } from "./lib/suite";

describe.skipIf(!suiteEnabled("fallas"))(
  "evals: fallas V-01 a V-84 y modelos",
  () => {
    it(
      "todas pasan",
      async () => {
        const db = adminClient();
        const { data } = await db
          .from("properties")
          .select("id, org_id, name, city, timezone, currency, is_demo")
          .eq("is_demo", true)
          .order("created_at")
          .limit(1)
          .single();
        const r = await runFallas(db, data!, [...fallasCases, ...realesCases]);
        expect(r.skipped).toEqual([]);
        expect(
          r.results.filter((x) => x.failures.length).map((x) => x.id),
        ).toEqual([]);
      },
      60 * 60_000,
    );
  },
);
