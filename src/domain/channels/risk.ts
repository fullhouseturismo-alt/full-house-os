// Aviso de riesgo según de dónde sale la disponibilidad del alojamiento. Con iCal o Pxsol las
// otras plataformas se enteran de una venta con minutos u horas de atraso, así que la doble venta
// es más probable que con Channex. Devuelve null cuando no hace falta avisar.

export type SourceOfTruth = "internal" | "channex" | "pxsol" | "ical_only";

export type ChannelRiskNotice = {
  level: "warning";
  title: string;
  text: string;
};

export function channelRiskNotice(
  sourceOfTruth: SourceOfTruth,
): ChannelRiskNotice | null {
  if (sourceOfTruth === "ical_only")
    return {
      level: "warning",
      title: "Sincronización lenta",
      text: "iCal tarda minutos, no segundos: el riesgo de doble venta es mayor. Leemos los calendarios cada 15 minutos, pero Airbnb y Booking leen el nuestro cada varias horas. Confirmá a mano las reservas de último momento y pasá a Channex cuando puedas.",
    };
  if (sourceOfTruth === "pxsol")
    return {
      level: "warning",
      title: "Disponibilidad leída de Pxsol",
      text: "Pxsol se lee cada 15 minutos, no al instante: el riesgo de doble venta es mayor. Mientras dure la transición, confirmá a mano las reservas de último momento.",
    };
  return null;
}
