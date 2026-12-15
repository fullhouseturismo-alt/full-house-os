// Errores de recepción, cuenta y caja: la base devuelve un código corto y acá se traduce a una
// frase que le sirve a quien está en el mostrador.
export const DESK_ERROR_TEXT = {
  ficha_completa: "El check-in ya estaba hecho. Si hay que corregir algo, avisá en recepción.",
  pago_invalido: "Ese pago no corresponde a esta reserva.",
  reserva_inexistente: "No encontré esa reserva.",
  estado_invalido: "La reserva no está en un estado que permita eso. Recargá la página.",
  llegada_futura: "Todavía no es el día de llegada. Si vino antes, primero cambiá las fechas de la reserva.",
  estadia_vencida: "La fecha de salida ya pasó. Cambiá las fechas de la reserva antes de hacer el check-in.",
  sin_unidad: "Elegí una unidad antes de hacer el check-in.",
  unidad_con_huesped: "En esa unidad todavía figura otro huésped. Hacé primero su check-out o elegí otra.",
  unidad_fuera_de_servicio: "Esa unidad está fuera de servicio. Elegí otra.",
  unidad_sucia: "Esa unidad figura sucia. Confirmá que igual querés entregarla.",
  unidad_invalida: "No encontré esa unidad.",
  saldo_pendiente: "Queda saldo sin cobrar. Cobralo, o pedile al dueño o encargado que autorice la salida.",
  cuentas_descuadradas: "La cuenta está dividida y alguna parte no quedó en cero. Revisá cada una.",
  cuenta_inexistente: "No encontré esa cuenta.",
  cargo_invalido: "Revisá la descripción, la cantidad y el precio.",
  ajuste_sin_motivo: "Un ajuste necesita monto y motivo.",
  ajuste_excede: "El ajuste deja el total de la estadía en negativo.",
  monto_invalido: "Revisá el monto.",
  medio_invalido: "Elegí un medio de pago.",
  pago_excede: "El monto es mayor que el saldo de la estadía.",
  devolucion_excede: "No se puede devolver más de lo que pagó.",
  division_invalida: "Poné un nombre y elegí renglones o un monto que no pase del saldo.",
  caja_cerrada: "No hay una caja abierta. Abrila en Caja para cobrar en efectivo.",
  caja_abierta: "Ya hay una caja abierta en este alojamiento.",
  caja_sin_efectivo: "No hay tanto efectivo en la caja.",
  arqueo_incompleto: "Entró un movimiento nuevo mientras contabas. Recargá y revisá los montos.",
  falta_motivo: "Escribí el motivo.",
  factura_excede: "Ese monto supera lo que falta facturar de la estadía.",
  nota_invalida: "Esa factura no admite una nota de crédito.",
  nota_repetida: "Esa factura ya tiene su nota de crédito.",
  ficha_invalida: "Revisá los datos de los pasajeros.",
  desconocido: "No se pudo guardar. Probá de nuevo en un rato.",
} as const;

export type DeskError = keyof typeof DESK_ERROR_TEXT;
export type DeskResult<T> = { ok: true; value: T } | { ok: false; error: DeskError };

export function deskError(err: { message?: string } | null): DeskError {
  const msg = err?.message ?? "";
  const code = (Object.keys(DESK_ERROR_TEXT) as DeskError[]).find((k) => msg.includes(k));
  if (!code) console.error(`[recepcion] error sin traducir: ${msg}`);
  return code ?? "desconocido";
}

export function deskResult<T>(data: T | null, error: { message?: string } | null): DeskResult<T> {
  return error ? { ok: false, error: deskError(error) } : { ok: true, value: data as T };
}
