// Precio propuesto para una reserva cargada a mano: usa el mismo cotizador que el vendedor y el
// motor web (evaluateStay + priceStay) y lo traduce a algo que una persona del hotel entiende.
// La persona puede cambiar el precio después; esto es solo la propuesta.
import {
  evaluateStay,
  priceStay,
  type StayData,
  type StayRequest,
  type UnavailableReason,
} from "@/domain/booking/stay";

export const UNAVAILABLE_TEXT: Record<UnavailableReason, string> = {
  sold_out: "No queda lugar de ese tipo en alguna de esas noches.",
  capacity: "Esa cantidad de personas no entra en ese tipo de unidad.",
  min_nights: "No cumple la estadía mínima para esa llegada.",
  max_nights: "Supera la estadía máxima para esa llegada.",
  min_advance: "Esa llegada pide más anticipación.",
  max_advance: "Esa llegada está más lejos de lo que se vende hoy.",
  closed: "Hay noches cerradas a la venta.",
  closed_to_arrival: "Ese día está cerrado para llegadas.",
  closed_to_departure: "Ese día está cerrado para salidas.",
  no_rate: "Falta cargar la tarifa de alguna noche. Cargala en Tarifas.",
};

export type Proposal = {
  nights: number;
  unitsFree: number;
  /** La disponibilidad sale del inventario propio (no de un calendario externo). */
  verified: boolean;
  /** Se puede vender según tarifas y restricciones. */
  sellable: boolean;
  warning: string | null;
  totalCents: number | null;
  nightly: { date: string; cents: number }[];
};

export function proposeStay(
  data: StayData,
  req: StayRequest,
  unitTypeId: string,
  ratePlanId: string | null,
): Proposal | null {
  const option = evaluateStay(data, req).find(
    (o) => o.unitTypeId === unitTypeId,
  );
  if (!option) return null;
  const price = ratePlanId
    ? priceStay(data, unitTypeId, ratePlanId, req)
    : null;
  let warning: string | null = null;
  if (!option.ok && option.reason) {
    warning = UNAVAILABLE_TEXT[option.reason];
    if (option.reason === "min_nights" && option.minNights)
      warning = `La estadía mínima para esa llegada es de ${option.minNights} noches.`;
  } else if (ratePlanId && !price) warning = UNAVAILABLE_TEXT.no_rate;
  return {
    nights: option.nights,
    unitsFree: option.unitsFree,
    verified: option.verified,
    sellable: option.ok,
    warning,
    totalCents: price?.totalCents ?? null,
    nightly: price?.nightly ?? [],
  };
}
