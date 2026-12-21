// Cuándo una respuesta es una queja: el pulso va de 1 a 5 (3 o menos) y la encuesta de salida de 0 a 10
// (6 o menos). La usan el motor de contacto y el de ofertas para dejar de vender.
export function isComplaint(e: { name: string; properties: unknown }): boolean {
  const p = e.properties as { score?: unknown; nps?: unknown } | null;
  const nps = e.name === "nps_answered";
  const value = nps ? p?.nps : p?.score;
  return typeof value === "number" && value <= (nps ? 6 : 3);
}
