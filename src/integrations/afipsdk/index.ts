// Factura electrónica de ARCA con Afip SDK. Sin AFIPSDK_ACCESS_TOKEN, o sin certificado cuando el
// hotel factura de verdad, todo es simulado y queda marcado así. Producción pide las dos llaves:
// ARCA_MODE=production en el servidor y el ambiente "production" en el alojamiento.
import Afip from "@afipsdk/afip.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  onlyDigits,
  VOUCHER_CODE,
  voucherRequest,
  type FiscalSettings,
} from "@/domain/pms/invoicing";
import type { Database } from "@/lib/supabase/database.types";
import { ArcaRejected, type ArcaPort } from "./types";

type Db = SupabaseClient<Database>;
/** CUIT de prueba que Afip SDK habilita para homologación sin certificado. */
const TEST_CUIT = 20409378472;

const Certificate = z.object({
  cert: z.string().includes("BEGIN CERTIFICATE"),
  key: z.string().includes("PRIVATE KEY"),
});

export async function arcaFor(
  db: Db,
  propertyId: string,
  fiscal: FiscalSettings,
): Promise<ArcaPort> {
  const token = process.env.AFIPSDK_ACCESS_TOKEN;
  const production =
    process.env.ARCA_MODE === "production" && fiscal.ambiente === "production";
  if (!token) return mockArca(db, propertyId);

  const { data: rows, error } = await db
    .from("integrations")
    .select("org_id, secret_id, status, properties!inner(org_id)")
    .eq("property_id", propertyId)
    .eq("provider", "afipsdk");
  if (error) throw error;
  // Solo vale la fila cargada por la organización dueña del alojamiento.
  const integration = rows.find((r) => r.org_id === r.properties?.org_id);
  let certificate: z.infer<typeof Certificate> | null = null;
  if (integration?.secret_id && integration.status !== "disconnected") {
    const { data: secret } = await db.rpc("read_secret", {
      p_id: integration.secret_id,
    });
    const parsed = Certificate.safeParse(secret ? JSON.parse(secret) : null);
    if (parsed.success) certificate = parsed.data;
  }
  if (production && !certificate)
    throw new ArcaRejected("Falta el certificado de ARCA del alojamiento.");
  const afip = new Afip(
    certificate
      ? {
          CUIT: Number(onlyDigits(fiscal.cuit)),
          cert: certificate.cert,
          key: certificate.key,
          access_token: token,
          production,
        }
      : { CUIT: TEST_CUIT, access_token: token, production: false },
  );
  const billing = afip.ElectronicBilling;
  return {
    simulated: false,
    environment: production ? "production" : "homologation",
    lastNumber: async (pos, type) =>
      Number(await billing.getLastVoucher(pos, VOUCHER_CODE[type])),
    async authorize(v) {
      try {
        const r = (await billing.createVoucher(voucherRequest(v))) as {
          CAE: string;
          CAEFchVto: string;
        };
        if (!r.CAE) throw new ArcaRejected("ARCA no autorizó el comprobante.");
        return { cae: String(r.CAE), caeDueDate: r.CAEFchVto };
      } catch (err) {
        // Con código numérico contestó ARCA (rechazo); sin código, no sabemos qué pasó.
        if (
          err instanceof Error &&
          typeof (err as { code?: unknown }).code === "number"
        )
          throw new ArcaRejected(err.message);
        throw err;
      }
    },
    async find(v) {
      const r = (await billing.getVoucherInfo(
        v.number,
        v.pointOfSale,
        VOUCHER_CODE[v.type],
      )) as Record<string, unknown> | null;
      if (!r) return null;
      const due = String(r.FchVto);
      return {
        cae: String(r.CodAutorizacion),
        caeDueDate: `${due.slice(0, 4)}-${due.slice(4, 6)}-${due.slice(6, 8)}`,
        // Consumidor final sin identificar figura con documento 0.
        docNumber: Number(r.DocNro) ? String(r.DocNro) : "",
        totalCents: Math.round(Number(r.ImpTotal) * 100),
      };
    },
  };
}

/** Numera con lo ya simulado en la base. El CAE empieza con 99 para que se note que es de mentira. */
export function mockArca(db: Db, propertyId: string): ArcaPort {
  return {
    simulated: true,
    environment: "homologation",
    async lastNumber(pos, type) {
      const { data } = await db
        .from("invoices")
        .select("number")
        .eq("property_id", propertyId)
        .eq("simulated", true)
        .eq("environment", "homologation")
        .eq("point_of_sale", pos)
        .eq("invoice_type", type)
        .not("number", "is", null)
        .order("number", { ascending: false })
        .limit(1)
        .maybeSingle();
      return Number(data?.number ?? 0);
    },
    async authorize(v) {
      const due = new Date(Date.now() + 10 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      return {
        cae: `99${String(VOUCHER_CODE[v.type]).padStart(2, "0")}${String(v.number).padStart(10, "0")}`,
        caeDueDate: due,
      };
    },
    find: async () => null,
  };
}

export { ArcaRejected } from "./types";
export type { ArcaPort } from "./types";
