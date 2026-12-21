// Temas y momentos con los que se ordena todo lo que dicen los huéspedes. La lectura con IA solo puede
// usar estas claves; los nombres que ve el hotel están acá.
export const ASPECT_LABEL = {
  limpieza: "Limpieza",
  descanso: "Descanso y camas",
  desayuno: "Desayuno",
  gastronomia: "Comida y restaurante",
  atencion: "Atención",
  checkin: "Llegada y check-in",
  pileta_spa: "Pileta y spa",
  wifi: "Wifi",
  ruido: "Silencio y ruido",
  ubicacion: "Ubicación",
  precio_calidad: "Precio y calidad",
  actividades_chicos: "Actividades y chicos",
  estado_unidad: "Estado de la unidad",
  comunicacion_previa: "Comunicación antes de llegar",
} as const;
export type Aspect = keyof typeof ASPECT_LABEL;
export const ASPECTS = Object.keys(ASPECT_LABEL) as [Aspect, ...Aspect[]];

export const STAGE_LABEL = {
  anuncio: "Anuncio",
  primera_respuesta: "Primera respuesta",
  cotizacion: "Cotización",
  pago: "Pago",
  pre_llegada: "Antes de llegar",
  llegada: "Llegada",
  estadia: "Estadía",
  salida: "Salida",
  post_estadia: "Después de irse",
} as const;
export type Stage = keyof typeof STAGE_LABEL;
export const STAGES = Object.keys(STAGE_LABEL) as [Stage, ...Stage[]];

export const SOURCE_LABEL: Record<string, string> = {
  survey: "Encuesta",
  conversation: "Mensaje",
  review: "Reseña",
  staff: "Nota del equipo",
};

export const aspectLabel = (a: string): string =>
  ASPECT_LABEL[a as Aspect] ?? a;
