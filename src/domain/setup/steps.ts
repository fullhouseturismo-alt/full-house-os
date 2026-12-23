// Puesta en marcha de un alojamiento: qué falta cargar para empezar a trabajar. Cada paso se da por
// hecho mirando los datos, no una marca puesta a mano.
export type SetupFacts = {
  city: string | null;
  province: string | null;
  members: number;
  unitTypes: number;
  units: number;
  ratePlans: number;
  /** Días con precio cargado desde hoy, en el tipo de unidad que menos tiene. */
  daysWithRates: number;
  policies: string[];
  managerPhone: boolean;
  bankTransfer: boolean;
  knowledge: number;
  mercadoPago: boolean;
  whatsapp: boolean;
  webEnabled: boolean;
  domains: number;
  channels: number;
  emailDomain: boolean;
  offers: number;
  futureReservations: number;
  /** null: esta persona no ve los números del negocio. */
  costs: number | null;
  fiscal: boolean;
};

export type SetupStep = {
  key: string;
  title: string;
  help: string;
  /** Sin link: no lo carga el hotel, lo hace Full House. */
  href?: string;
  action?: string;
  done: boolean;
  /** Lo que se ve si ya hay algo cargado pero no alcanza. */
  progress?: string;
};
export type SetupGroup = { title: string; steps: SetupStep[] };

export const RATE_DAYS = 90;
const NEEDED_POLICIES = ["cancellation", "checkin", "checkout"];
const MIN_KNOWLEDGE = 5;

export function setupGroups(f: SetupFacts): SetupGroup[] {
  const policies = NEEDED_POLICIES.filter((p) => f.policies.includes(p)).length;
  return [
    {
      title: "Para empezar",
      steps: [
        {
          key: "ficha",
          title: "Ficha del alojamiento",
          help: "Nombre, ciudad y provincia. Está acá abajo.",
          href: "#ficha",
          action: "Completar",
          done: !!f.city && !!f.province,
        },
        {
          key: "unidades",
          title: "Unidades",
          help: "Qué cabañas o habitaciones hay, para cuántas personas, y con qué seña se reserva.",
          href: "/alojamientos/unidades",
          action: "Cargar unidades",
          done: f.units > 0 && f.unitTypes > 0 && f.ratePlans > 0,
        },
        {
          key: "tarifas",
          title: "Tarifas",
          help: `Precio por noche de los próximos meses. Con ${RATE_DAYS} días alcanza para arrancar.`,
          href: "/tarifas",
          action: "Cargar tarifas",
          done: f.daysWithRates >= RATE_DAYS,
          progress:
            f.daysWithRates > 0
              ? `${f.daysWithRates} de ${RATE_DAYS} días con precio`
              : undefined,
        },
        {
          key: "politicas",
          title: "Políticas",
          help: "Cancelación, horario de llegada y horario de salida.",
          href: "/asistente",
          action: "Escribir políticas",
          done: policies === NEEDED_POLICIES.length,
          progress:
            policies > 0
              ? `${policies} de ${NEEDED_POLICIES.length} escritas`
              : undefined,
        },
        {
          key: "encargado",
          title: "Encargado para los avisos",
          help: "A qué WhatsApp le escribe el sistema cuando hace falta una persona.",
          href: "/asistente",
          action: "Cargar encargado",
          done: f.managerPhone,
        },
        {
          key: "informacion",
          title: "Información para responder",
          help: `Cómo llegar, servicios, preguntas de siempre. Al menos ${MIN_KNOWLEDGE} respuestas.`,
          href: "/asistente",
          action: "Cargar información",
          done: f.knowledge >= MIN_KNOWLEDGE,
          progress:
            f.knowledge > 0
              ? `${f.knowledge} de ${MIN_KNOWLEDGE} cargadas`
              : undefined,
        },
        {
          key: "equipo",
          title: "Equipo",
          help: "Dueño, encargado, recepción y limpieza, cada uno con su email.",
          href: "/equipo",
          action: "Sumar personas",
          done: f.members > 0,
        },
      ],
    },
    {
      title: "Reservas y cobros",
      steps: [
        {
          key: "vendidas",
          title: "Reservas ya vendidas",
          help: "Para que el calendario muestre lo que está ocupado. Si no tenés ninguna, seguí.",
          href: "/reservas/importar",
          action: "Importar reservas",
          done: f.futureReservations > 0,
        },
        {
          key: "cobro",
          title: "Cómo se cobra la seña",
          help: "Alias y titular para transferencia. La cuenta de Mercado Pago la conecta Full House.",
          href: "/asistente",
          action: "Cargar alias",
          done: f.bankTransfer || f.mercadoPago,
        },
        {
          key: "web",
          title: "Reservas web",
          help: "Tu página para recibir reservas directas.",
          href: "/motor-reservas",
          action: "Publicar",
          done: f.webEnabled,
        },
        {
          key: "dominio",
          title: "Web del hotel",
          help: "La dirección de su web, para saber de qué anuncio vino cada consulta. Está acá abajo.",
          href: "#web",
          action: "Cargar web",
          done: f.domains > 0,
        },
        {
          key: "canales",
          title: "Portales",
          help: "Booking, Airbnb y otros, para que no se venda dos veces la misma fecha.",
          href: "/canales",
          action: "Conectar portales",
          done: f.channels > 0,
        },
        {
          key: "whatsapp",
          title: "WhatsApp",
          help: "El número por el que escriben los huéspedes. Lo conecta Full House cuando Meta lo aprueba.",
          done: f.whatsapp,
        },
      ],
    },
    {
      title: "Cuando ya esté andando",
      steps: [
        {
          key: "email",
          title: "Email del hotel",
          help: "Para que tus emails lleguen a la bandeja principal.",
          href: "/email/ajustes",
          action: "Configurar email",
          done: f.emailDomain,
        },
        {
          key: "ofertas",
          title: "Ofertas del conserje",
          help: "Desayuno, salida tardía, paseos. Hay plantillas para arrancar.",
          href: "/conserje/ofertas",
          action: "Cargar ofertas",
          done: f.offers > 0,
        },
        {
          key: "factura",
          title: "Datos para facturar",
          help: "CUIT, condición frente al IVA y punto de venta.",
          href: "/caja/facturas",
          action: "Cargar datos",
          done: f.fiscal,
        },
        ...(f.costs === null
          ? []
          : [
              {
                key: "costos",
                title: "Costos y comisiones",
                help: "Para saber cuánto te queda de cada reserva según por dónde entró.",
                href: "/revenue/costos",
                action: "Cargar costos",
                done: f.costs > 0,
              },
            ]),
      ],
    },
  ];
}

/** Paso siguiente: el primero sin hacer que se puede cargar desde el panel, en orden. */
export function nextStep(groups: SetupGroup[]): SetupStep | null {
  return groups.flatMap((g) => g.steps).find((s) => !s.done && s.href) ?? null;
}

/** Limpia lo que la persona pega ("https://www.mihotel.com/inicio") y deja el dominio, o null. */
export function cleanDomain(raw: string): string | null {
  const host = raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/?#:].*$/, "")
    .replace(/^www\./, "");
  return /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(host) &&
    host.length <= 120
    ? host
    : null;
}
