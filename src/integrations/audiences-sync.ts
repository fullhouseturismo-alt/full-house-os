// Sube a Meta los públicos de retargeting que pide el motor de contacto. Solo entra quien aceptó
// anuncios personalizados y no pidió ninguna baja (lo decide audience_guests en la base). Si nada
// cambió no se llama a Meta, y si no queda nadie el público se borra de la plataforma.
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { errorText, fetchAllPages } from "@/lib/supabase/pages";
import { strictReads } from "@/lib/supabase/strict-reads";
import { AdsApiError } from "./ads-types";
import { adsMode, metaAdsClient } from "./ads-ingest";
import type { FetchLike } from "./conversion-http";
import {
  audienceRows,
  createAudience,
  deleteAudience,
  replaceAudience,
} from "./meta/audiences";

type Db = SupabaseClient<Database>;
type Patch = Database["public"]["Tables"]["retargeting_audiences"]["Update"];

export type AudienceResult = {
  audienceId: string;
  propertyId: string;
  status: "done" | "unchanged" | "simulated" | "failed";
  size: number;
  error?: string;
};

export async function syncAudiences(
  raw: Db,
  opts: { propertyId?: string; fetch?: FetchLike; now?: Date } = {},
): Promise<AudienceResult[]> {
  const db = strictReads(raw);
  const now = (opts.now ?? new Date()).toISOString();
  let q = db
    .from("retargeting_audiences")
    .select(
      "id, property_id, name, external_id, fingerprint, properties!inner(is_demo)",
    )
    .order("id");
  if (opts.propertyId) q = q.eq("property_id", opts.propertyId);
  const { data } = await q;
  const out: AudienceResult[] = [];
  for (const a of data ?? []) {
    const base = { audienceId: a.id, propertyId: a.property_id };
    const save = async (patch: Patch) => {
      const { error } = await db
        .from("retargeting_audiences")
        .update(patch)
        .eq("id", a.id);
      if (error) throw new Error(`públicos: ${error.message}`);
    };
    try {
      const { data: people, error } = await fetchAllPages((from, to) =>
        db.rpc("audience_guests", { p_audience_id: a.id }).range(from, to),
      );
      if (error) throw new Error(`públicos: ${errorText(error)}`);
      const rows = audienceRows(
        people.map((p) => ({ email: p.email, phone: p.phone_e164 })),
      );
      const size = people.length;
      const fingerprint = createHash("sha256")
        .update(JSON.stringify(rows))
        .digest("hex");
      if (a.properties.is_demo || adsMode("meta") === "mock") {
        await save({
          size,
          simulated: true,
          last_synced_at: now,
          last_error: null,
        });
        out.push({ ...base, status: "simulated", size });
        continue;
      }
      if (a.fingerprint === fingerprint) {
        await save({ size, last_synced_at: now, last_error: null });
        out.push({ ...base, status: "unchanged", size });
        continue;
      }
      const { data: account } = await db
        .from("ad_accounts")
        .select("external_id, token_secret_id")
        .eq("property_id", a.property_id)
        .eq("platform", "meta")
        .in("status", ["active", "error"])
        .order("connected_at")
        .limit(1)
        .maybeSingle();
      const client = account
        ? await metaAdsClient(db, account.token_secret_id, opts.fetch)
        : null;
      if (!account || !client)
        throw new AdsApiError(
          "Falta conectar la cuenta publicitaria de Meta",
          "auth",
        );
      let externalId = a.external_id;
      if (rows.length) {
        if (!externalId) {
          externalId = await createAudience(
            client,
            account.external_id,
            a.name,
          );
          // Se guarda enseguida: si falla la subida, el próximo intento usa el mismo público.
          await save({ external_id: externalId });
        }
        await replaceAudience(client, externalId, rows);
      } else if (externalId) {
        await deleteAudience(client, externalId);
        externalId = null;
      }
      await save({
        external_id: externalId,
        fingerprint,
        size,
        simulated: false,
        last_synced_at: now,
        last_error: null,
      });
      out.push({ ...base, status: "done", size });
    } catch (err) {
      const known = err instanceof AdsApiError;
      await db
        .from("retargeting_audiences")
        .update({
          last_error: known ? err.message : "No se pudo actualizar el público",
        })
        .eq("id", a.id);
      out.push({
        ...base,
        status: "failed",
        size: 0,
        error: errorText(err),
      });
    }
  }
  return out;
}
