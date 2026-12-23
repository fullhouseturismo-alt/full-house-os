// Todas las pantallas de la app. Cada una se abre en celular y en escritorio (pantallas.spec.ts).
// Si aparece una pantalla nueva y no está acá, `npm run check` falla (tests/unit/dos-pantallas.test.ts).

/** Lo que hace falta para armar los links con datos de la demo. */
export type Ids = {
  reservation: string;
  /** Campaña de pauta de la demo. */
  campaign: string;
  /** Una pieza de la biblioteca de la demo. */
  creative: string;
  /** Campaña de email y un envío del hotel de prueba, y un alta sin confirmar. */
  emailCampaign: string;
  emailSend: string;
  signup: string;
  guest: string;
  token: string;
  /** Código del QR de una unidad. */
  unitCode: string;
  quote: string;
  webQuote: string;
  slug: string;
  /** Fechas, unidad y tarifa del hotel de prueba. */
  webSearch: string;
};

type Screen = { access: "panel" | "public"; url: (ids: Ids) => string };
const panel = (url: string | ((i: Ids) => string)): Screen => ({
  access: "panel",
  url: typeof url === "string" ? () => url : url,
});
const open = (url: string | ((i: Ids) => string)): Screen => ({
  ...panel(url),
  access: "public",
});

/** La clave es la ruta tal como está en src/app, sin los grupos entre paréntesis. */
export const SCREENS: Record<string, Screen> = {
  "/": panel("/"),
  "/alojamientos": panel("/alojamientos"),
  "/alojamientos/nuevo": panel("/alojamientos/nuevo"),
  "/alojamientos/puesta-en-marcha": panel("/alojamientos/puesta-en-marcha"),
  "/alojamientos/unidades": panel("/alojamientos/unidades"),
  "/asistente": panel("/asistente"),
  "/bandeja": panel("/bandeja"),
  "/caja": panel("/caja"),
  "/caja/cierres": panel("/caja/cierres"),
  "/caja/facturas": panel("/caja/facturas"),
  "/calendario": panel("/calendario"),
  "/canales": panel("/canales"),
  "/canales/migracion": panel("/canales/migracion"),
  "/conserje": panel("/conserje"),
  "/conserje/ofertas": panel("/conserje/ofertas"),
  "/conserje/pedidos": panel("/conserje/pedidos"),
  "/conserje/qr": panel("/conserje/qr"),
  "/consola": panel("/consola"),
  "/contacto": panel("/contacto"),
  "/contacto/reglas": panel("/contacto/reglas"),
  "/contacto/viajes": panel("/contacto/viajes"),
  "/contacto/fechas-flojas": panel("/contacto/fechas-flojas"),
  "/contacto/plantillas": panel("/contacto/plantillas"),
  "/creativos": panel("/creativos"),
  "/equipo": panel("/equipo"),
  "/creativos/nuevo": panel("/creativos/nuevo"),
  "/creativos/aprobar": panel("/creativos/aprobar"),
  "/creativos/[id]": panel((i) => `/creativos/${i.creative}`),
  "/conversiones": panel("/conversiones"),
  "/email": panel("/email"),
  "/email/[id]": panel((i) => `/email/${i.emailCampaign}`),
  "/email/ajustes": panel("/email/ajustes"),
  "/email/plantillas": panel("/email/plantillas"),
  "/email/segmentos": panel("/email/segmentos"),
  "/huespedes": panel("/huespedes"),
  "/huespedes/[id]": panel((i) => `/huespedes/${i.guest}`),
  "/integraciones": panel("/integraciones"),
  "/motor-reservas": panel("/motor-reservas"),
  "/operaciones": panel("/operaciones"),
  "/pauta": panel("/pauta"),
  "/pauta/[campaignId]": panel((i) => `/pauta/${i.campaign}`),
  "/pauta/reglas": panel("/pauta/reglas"),
  "/pipeline": panel("/pipeline"),
  "/plata-en-la-mesa": panel("/plata-en-la-mesa"),
  "/recepcion": panel("/recepcion"),
  "/recepcion/configuracion": panel("/recepcion/configuracion"),
  "/recepcion/ficha": panel("/recepcion/ficha"),
  "/recepcion/[reservationId]": panel((i) => `/recepcion/${i.reservation}`),
  "/reservas": panel("/reservas"),
  "/reservas/nueva": panel("/reservas/nueva"),
  "/reservas/grupo": panel("/reservas/grupo"),
  "/reservas/importar": panel("/reservas/importar"),
  "/reservas/[id]": panel((i) => `/reservas/${i.reservation}`),
  "/satisfaccion": panel("/satisfaccion"),
  "/satisfaccion/resenas": panel("/satisfaccion/resenas"),
  "/revenue": panel("/revenue"),
  "/revenue/costos": panel("/revenue/costos"),
  "/revenue/tarifas": panel("/revenue/tarifas"),
  "/copiloto": panel("/copiloto"),
  "/informes": panel("/informes"),
  "/informes/huespedes": panel("/informes/huespedes"),
  "/avisos": panel("/avisos"),
  "/tarifas": panel("/tarifas"),
  "/auth/callback": open("/auth/callback"),
  "/demo-web": open("/demo-web"),
  "/login": open("/login"),
  "/e/[sendId]": open((i) => `/e/${i.emailSend}`),
  "/u/[codigo]": open((i) => `/u/${i.unitCode}`),
  "/g/[token]": open((i) => `/g/${i.token}`),
  "/g/[token]/checkin": open((i) => `/g/${i.token}/checkin`),
  "/g/[token]/encuesta": open((i) => `/g/${i.token}/encuesta`),
  "/r/[slug]": open((i) => `/r/${i.slug}`),
  "/r/[slug]/datos": open((i) => `/r/${i.slug}/datos?${i.webSearch}`),
  "/r/[slug]/novedades": open((i) => `/r/${i.slug}/novedades`),
  "/r/[slug]/novedades/[id]": open((i) => `/r/${i.slug}/novedades/${i.signup}`),
  "/r/[slug]/reserva/[quoteId]": open(
    (i) => `/r/${i.slug}/reserva/${i.webQuote}`,
  ),
  "/r/pago/[quoteId]": open((i) => `/r/pago/${i.quote}`),
};
