// Sugerencias de tarifa contra la base: las calcula con las reglas de rate-rules.ts, las guarda para que
// alguien las apruebe o las descarte y, al aprobar, sube el precio (y avisa a los canales). Lo que ya se
// decidió para una fecha no se vuelve a sugerir.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/domain/booking/stay";
import {
  raiseRates,
  RATES_ERROR_TEXT,
  type WriteOptions,
} from "@/domain/pms/rates";
import { toLocalDateString } from "@/lib/dates";
import type { Database, Json } from "@/lib/supabase/database.types";
import { errorText, fetchAllPages } from "@/lib/supabase/pages";
import { longWeekends, type SpecialDate } from "./holidays";
import { suggestRates, type DayFacts } from "./rate-rules";

type Db = SupabaseClient<Database>;

export const HORIZON_DAYS = 120;
/** Una sugerencia descartada no vuelve por este tiempo; una aprobada, tampoco sube dos veces seguidas. */
const QUIET_DAYS = 21;

export async function loadRateFacts(
  db: Db,
  propertyId: string,
): Promise<DayFacts[]> {
  const { data, error } = await fetchAllPages((a, b) =>
    db
      .rpc("rate_facts", { p_property_id: propertyId, p_days: HORIZON_DAYS })
      .range(a, b),
  );
  if (error) throw new Error(`tarifas y ocupación: ${errorText(error)}`);
  return data.map((r) => ({
    unitTypeId: r.unit_type_id,
    day: r.day,
    units: r.units,
    free: r.free,
    sold: r.sold,
    lastYear: r.last_year,
    priceCents: r.price_cents === null ? null : Number(r.price_cents),
    currency: r.currency === "USD" ? "USD" : "ARS",
  }));
}

export async function loadSpecialDates(
  db: Db,
  propertyId: string,
  from: string,
  to: string,
): Promise<SpecialDate[]> {
  const { data, error } = await db
    .from("calendar_events")
    .select("name, starts_on, ends_on")
    .eq("property_id", propertyId)
    .lte("starts_on", to)
    .gte("ends_on", from)
    .order("starts_on")
    .limit(200);
  if (error) throw new Error(`eventos: ${error.message}`);
  // Los eventos del hotel van primero: si coinciden con un feriado, el motivo que se muestra es el suyo.
  return [
    ...data.map((e) => ({
      name: e.name,
      from: e.starts_on,
      to: e.ends_on,
      kind: "event" as const,
    })),
    ...longWeekends(from, to),
  ];
}

/** Vuelve a calcular: vence las que nadie decidió y deja las nuevas. `db` es la clave secreta. */
export async function refreshSuggestions(
  db: Db,
  propertyId: string,
  now = new Date(),
): Promise<{ proposed: number }> {
  const { data: p, error } = await db
    .from("properties")
    .select("id, org_id, timezone")
    .eq("id", propertyId)
    .single();
  if (error) throw new Error(`alojamiento: ${error.message}`);
  const today = toLocalDateString(now, p.timezone);
  const until = addDays(today, HORIZON_DAYS);
  const [facts, specials, decided] = await Promise.all([
    loadRateFacts(db, propertyId),
    loadSpecialDates(db, propertyId, today, until),
    db
      .from("rate_suggestions")
      .select("unit_type_id, date_from, date_to")
      .eq("property_id", propertyId)
      .in("status", ["approved", "dismissed"])
      .gte("date_to", today)
      .gte(
        "decided_at",
        new Date(now.getTime() - QUIET_DAYS * 86_400_000).toISOString(),
      )
      .limit(1000),
  ]);
  if (decided.error) throw new Error(`sugerencias: ${decided.error.message}`);
  // Las noches ya decididas se sacan antes de armar los tramos, así el resto no pierde su sugerencia.
  const open = facts.filter(
    (f) =>
      !decided.data.some(
        (d) =>
          d.unit_type_id === f.unitTypeId &&
          d.date_from <= f.day &&
          f.day <= d.date_to,
      ),
  );
  const list = suggestRates(open, today, specials);
  const expired = await db
    .from("rate_suggestions")
    .update({ status: "expired" })
    .eq("property_id", propertyId)
    .eq("status", "proposed");
  if (expired.error) throw new Error(`sugerencias: ${expired.error.message}`);
  if (list.length) {
    const { error: failed } = await db.from("rate_suggestions").insert(
      list.map((s) => ({
        org_id: p.org_id,
        property_id: p.id,
        unit_type_id: s.unitTypeId,
        date_from: s.from,
        date_to: s.to,
        pct: s.pct,
        reasons: s.reasons as unknown as NonNullable<Json>,
        price_from_cents: s.priceFromCents,
        price_to_cents: s.priceToCents,
        currency: s.currency,
      })),
    );
    if (failed) throw new Error(`sugerencias: ${failed.message}`);
  }
  return { proposed: list.length };
}

export type DecisionResult =
  { ok: true; rows: number } | { ok: false; message: string };

const GONE =
  "Esa sugerencia ya no está para decidir. Actualizá la pantalla para ver las de hoy.";

/**
 * Aprueba o descarta. `db` es la sesión de la persona (las tarifas las escribe ella, con su permiso) y
 * `service` marca la decisión. Se marca primero: dos clics a la vez no suben dos veces el precio.
 */
export async function decideSuggestion(
  db: Db,
  service: Db,
  o: {
    id: string;
    propertyId: string;
    userId: string;
    approve: boolean;
  },
  opts: WriteOptions = {},
): Promise<DecisionResult> {
  const { data: s, error } = await service
    .from("rate_suggestions")
    .update({
      status: o.approve ? "approved" : "dismissed",
      decided_by: o.userId,
      decided_at: new Date().toISOString(),
    })
    .eq("id", o.id)
    .eq("property_id", o.propertyId)
    .eq("status", "proposed")
    .select("unit_type_id, date_from, date_to, pct")
    .maybeSingle();
  if (error) return { ok: false, message: RATES_ERROR_TEXT.desconocido };
  if (!s) return { ok: false, message: GONE };
  if (!o.approve) return { ok: true, rows: 0 };
  const r = await raiseRates(
    db,
    {
      propertyId: o.propertyId,
      unitTypeId: s.unit_type_id,
      from: s.date_from,
      to: s.date_to,
      pct: Number(s.pct),
    },
    opts,
  );
  if (r.ok) return { ok: true, rows: r.value.rateRows };
  await service
    .from("rate_suggestions")
    .update({ status: "proposed", decided_by: null, decided_at: null })
    .eq("id", o.id);
  return { ok: false, message: RATES_ERROR_TEXT[r.error] };
}
