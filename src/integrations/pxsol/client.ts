// Cliente real de Pxsol (API pública v2). PENDIENTE: la autenticación está confirmada en la doc
// pública (encabezado "Authorization: Bearer <API key>", la clave se crea en Pxsol en "Mis API
// Keys" tras instalar el módulo de integraciones, USD 50 por mes por empresa), pero la referencia
// de endpoints y campos de reservas no se puede leer sin cuenta. Hasta tener un hotel piloto con
// la clave, este cliente no inventa rutas: falla con un error claro y el sistema usa el simulado.
// Cuando se confirme la ruta, se completa mapReservation y listReservations, con reintentos ante
// 429 y 5xx (respetando Retry-After) como en Mercado Pago.
import {
  PxsolError,
  type PxsolRange,
  type PxsolReader,
  type PxsolReservation,
} from "./types";

export const PXSOL_API_BASE = process.env.PXSOL_API_BASE ?? "";

export function livePxsolReader(apiKey: string): PxsolReader {
  return {
    kind: "live",
    async listReservations(_range: PxsolRange): Promise<PxsolReservation[]> {
      void apiKey;
      throw new PxsolError(
        "La lectura real de Pxsol todavía no está habilitada: falta la referencia de la API y la clave de un hotel piloto.",
      );
    },
  };
}
