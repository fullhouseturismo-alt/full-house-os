// Estados de los mensajes salientes (enviado, entregado, leído, fallido) que informa el canal.
// Nunca retrocede: un "entregado" que llega tarde no pisa un "leído".
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

const RANK: Record<string, number> = {
  queued: 0,
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 4,
};

export function nextStatus(current: string, incoming: string): string | null {
  if (!(incoming in RANK)) return null;
  if (incoming === "failed") return current === "read" ? null : "failed";
  if (current === "failed") return null;
  return RANK[incoming]! > (RANK[current] ?? 0) ? incoming : null;
}

export async function applyStatus(
  db: Db,
  update: {
    externalId: string;
    status: string;
    errorCode?: number | null;
    errorTitle?: string | null;
  },
): Promise<boolean> {
  const { data: msg } = await db
    .from("messages")
    .select("id, status, meta")
    .eq("external_id", update.externalId)
    .maybeSingle();
  if (!msg) return false;
  const status = nextStatus(msg.status, update.status);
  if (!status) return false;
  const meta = (
    msg.meta && typeof msg.meta === "object" && !Array.isArray(msg.meta)
      ? msg.meta
      : {}
  ) as Record<string, Json>;
  const { error } = await db
    .from("messages")
    .update({
      status,
      ...(status === "failed"
        ? {
            meta: {
              ...meta,
              error_code: update.errorCode ?? null,
              error: update.errorTitle ?? null,
            },
          }
        : {}),
    })
    .eq("id", msg.id);
  if (error) throw error;
  return true;
}
