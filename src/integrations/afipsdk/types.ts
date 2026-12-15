// Lo que el sistema necesita de ARCA, sin atarse al proveedor.
import type { VoucherInput } from "@/domain/pms/invoicing";

export type Authorization = { cae: string; caeDueDate: string };

export interface ArcaPort {
  /** true: no se habla con ARCA; el comprobante no tiene validez fiscal. */
  simulated: boolean;
  environment: "homologation" | "production";
  lastNumber(pointOfSale: number, type: VoucherInput["type"]): Promise<number>;
  authorize(v: VoucherInput): Promise<Authorization>;
  /** Busca un comprobante ya emitido. null: ARCA no lo tiene. */
  find(
    v: Pick<VoucherInput, "number" | "pointOfSale" | "type">,
  ): Promise<
    (Authorization & { totalCents: number; docNumber: string }) | null
  >;
}

/** ARCA contestó que no: el comprobante no existe. Distinto de no saber (corte de red). */
export class ArcaRejected extends Error {}
