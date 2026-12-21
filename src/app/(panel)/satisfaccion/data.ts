// Lecturas de Satisfacción, con la sesión de la persona (RLS).
import type { SupabaseClient } from "@supabase/supabase-js";
import { SatisfactionData } from "@/domain/satisfaction/map";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export async function loadMap(
  db: Db,
  propertyId: string,
  from: string,
): Promise<SatisfactionData> {
  const { data } = await db.rpc("satisfaction_map", {
    p_property_id: propertyId,
    p_from: from,
  });
  return SatisfactionData.parse(data);
}

const QUOTE =
  "id, aspect, sentiment, severity, quote, segment, source, created_at, units(name)";

/** Citas del período: las quejas más graves y los elogios más fuertes, lo último primero. */
export async function loadQuotes(db: Db, propertyId: string, from: string) {
  const base = () =>
    db
      .from("feedback_items")
      .select(QUOTE)
      .eq("property_id", propertyId)
      .gte("created_at", from)
      .not("quote", "is", null);
  const [bad, good] = await Promise.all([
    base()
      .lt("sentiment", 0)
      .order("sentiment")
      .order("created_at", { ascending: false })
      .limit(40),
    base()
      .gt("sentiment", 0)
      .order("sentiment", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(40),
  ]);
  return { bad: varied(bad.data ?? []), good: varied(good.data ?? []) };
}

/** Una cita por tema primero, sin repetir la misma frase: 6 en total. */
function varied<T extends { aspect: string; quote: string | null }>(rows: T[]) {
  const quotes = new Set<string>();
  const unique = rows.filter((r) => {
    const k = r.quote!.toLowerCase();
    if (quotes.has(k)) return false;
    quotes.add(k);
    return true;
  });
  const aspects = new Set<string>();
  const first = unique.filter((r) => {
    if (aspects.has(r.aspect)) return false;
    aspects.add(r.aspect);
    return true;
  });
  return [...first, ...unique.filter((r) => !first.includes(r))].slice(0, 6);
}
