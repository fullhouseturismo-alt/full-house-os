// Lo que el script de la web manda sobre el origen de la visita: UTM e IDs de clic. Lo validan igual
// /api/track y la web de reservas.
import { z } from "zod";

const str = (max: number) => z.string().trim().max(max).optional();

export const UtmSchema = z.object({
  utm_source: str(200),
  utm_medium: str(200),
  utm_campaign: str(200),
  utm_content: str(200),
  utm_term: str(200),
});

export const ClickIdsSchema = z.object({
  fbclid: str(500),
  gclid: str(500),
  gbraid: str(500),
  wbraid: str(500),
  ttclid: str(500),
  fbp: str(200),
  fbc: str(600),
  ttp: str(200),
  /** Visitante y sesión de Google Analytics. */
  ga: str(100),
  ga_session: str(30),
});
