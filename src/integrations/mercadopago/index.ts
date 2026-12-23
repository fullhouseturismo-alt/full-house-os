// Punto de entrada de Mercado Pago: elige entre simulado y real según MP_MODE y la integración
// del alojamiento, y resuelve el token. Orden de prioridad del token:
// 1) el del alojamiento guardado en Vault (integrations.secret_id),
// 2) en MP_MODE=test, el de la cuenta de prueba de Full House (MP_ACCESS_TOKEN_TEST).
// En live sin token del alojamiento no hay cobro: falla con un error claro.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import {
  createOrder,
  getOrder,
  type ClientOptions,
  type CreateOrderInput,
} from "./client";
import { mockCreateOrder } from "./mock";
import { MercadoPagoError, type MpOrder } from "./types";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;

export type MpMode = "mock" | "test" | "live";

export function mpMode(): MpMode {
  const m = process.env.MP_MODE;
  return m === "test" || m === "live" ? m : "mock";
}

export type MpGateway =
  | { kind: "mock"; createOrder: (input: CreateOrderInput) => Promise<MpOrder> }
  | {
      kind: "real";
      tokenSource: "vault" | "test";
      createOrder: (input: CreateOrderInput) => Promise<MpOrder>;
      getOrder: (orderId: string) => Promise<MpOrder>;
    };

export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL)
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

/** Adaptador de Mercado Pago para un alojamiento. */
export async function mercadoPagoFor(
  raw: Db,
  propertyId: string,
  opts: ClientOptions = {},
): Promise<MpGateway> {
  const db = strictReads(raw);
  const mode = mpMode();
  const mock: MpGateway = {
    kind: "mock",
    createOrder: async (input) => mockCreateOrder(appUrl(), input),
  };
  // El cobro de prueba confirma reservas sin plata: solo en alojamientos de demostración.
  const mockOnlyIfDemo = async (): Promise<MpGateway> => {
    const { data: p } = await db
      .from("properties")
      .select("is_demo")
      .eq("id", propertyId)
      .maybeSingle();
    if (p?.is_demo) return mock;
    throw new MercadoPagoError(
      "El alojamiento no tiene Mercado Pago conectado",
    );
  };
  if (mode === "mock") return mockOnlyIfDemo();

  const { data: integration } = await db
    .from("integrations")
    .select("secret_id, external_ids, status")
    .eq("property_id", propertyId)
    .eq("provider", "mercadopago")
    .maybeSingle();
  const ids = (integration?.external_ids ?? {}) as Record<string, unknown>;
  if (ids.mode === "mock") return mockOnlyIfDemo();

  let token: string | null = null;
  let tokenSource: "vault" | "test" = "test";
  if (integration?.secret_id && integration.status !== "disconnected") {
    const { data, error } = await db.rpc("read_secret", {
      p_id: integration.secret_id,
    });
    if (error || !data)
      throw new MercadoPagoError(
        "No se pudo leer el token de Mercado Pago del alojamiento",
      );
    token = data;
    tokenSource = "vault";
  } else if (mode === "test") {
    token = process.env.MP_ACCESS_TOKEN_TEST || null;
  }
  if (!token)
    throw new MercadoPagoError(
      mode === "live"
        ? "El alojamiento no tiene Mercado Pago conectado"
        : "Falta MP_ACCESS_TOKEN_TEST",
    );
  const t = token;
  return {
    kind: "real",
    tokenSource,
    createOrder: (input) => createOrder(t, input, opts),
    getOrder: (orderId) => getOrder(t, orderId, opts),
  };
}

export { MercadoPagoError } from "./types";
export type { MpOrder } from "./types";
