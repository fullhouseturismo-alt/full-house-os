// Carga la demo "Complejo Sierras Demo" en fhos-dev: 14 cabañas en 3 tipos, 6 meses de
// actividad hacia atrás y 3 hacia adelante. Todo con is_demo = true y semilla fija.
// Es idempotente: borra la demo anterior (en cascada) y la vuelve a crear con los mismos ids.
// Uso: npm run db:seed
import { createServiceClient } from "../../src/lib/supabase/service";
import { cargarSeguimientosDemo } from "./seguimientos";
import {
  crearAzar,
  diaSemana,
  diasEntre,
  hoyLocal,
  momento,
  sumarDias,
  sumarMinutos,
} from "./azar";
import {
  APELLIDOS,
  guionGanada,
  guionHuesped,
  guionPerdida,
  MOTIVOS_PERDIDA,
  NOMBRES,
  ORIGENES,
  type Contexto,
  type Linea,
} from "./textos";

type Row = Record<string, unknown>;

const SEMILLA = 20261211;
const SLUG = "complejo-sierras-demo";
const a = crearAzar(SEMILLA);
const db = createServiceClient();
const sueltos = db as unknown as {
  from: (t: string) => {
    insert: (
      r: Row[],
      o: { defaultToNull: boolean },
    ) => Promise<{ error: { message: string } | null }>;
  };
};

async function insertar(tabla: string, filas: Row[]) {
  for (let i = 0; i < filas.length; i += 500) {
    const { error } = await sueltos
      .from(tabla)
      .insert(filas.slice(i, i + 500), { defaultToNull: false });
    if (error) throw new Error(`${tabla}: ${error.message}`);
  }
  conteo[tabla] = (conteo[tabla] ?? 0) + filas.length;
}
const conteo: Record<string, number> = {};

const HOY = hoyLocal();
const INICIO = sumarDias(HOY, -183);
const FIN = sumarDias(HOY, 92);
const AHORA = new Date().toISOString();
/** Nunca después de ahora: la demo no tiene hechos en el futuro. */
const pasado = (iso: string) =>
  iso > AHORA ? new Date(Date.now() - 60_000).toISOString() : iso;

// ---------- Calendario de demanda ----------
const FINDES_LARGOS = [
  ["06-13", "06-15"],
  ["07-09", "07-12"],
  ["08-15", "08-17"],
  ["10-10", "10-12"],
  ["11-20", "11-22"],
  ["12-05", "12-08"],
  ["12-25", "12-27"],
  ["02-06", "02-09"],
  ["03-20", "03-24"],
] as const;
const md = (f: string) => f.slice(5);
const enRango = (f: string, d: string, h: string) => md(f) >= d && md(f) <= h;
const esFindeLargo = (f: string) =>
  FINDES_LARGOS.some(([d, h]) => enRango(f, d, h));
const esInvierno = (f: string) => enRango(f, "07-06", "07-19");
const esVerano = (f: string) => md(f) >= "12-26" || md(f) <= "02-28";

function temporada(
  f: string,
): "verano" | "invierno" | "finde_largo" | "finde" | "semana" {
  if (esVerano(f)) return "verano";
  if (esInvierno(f)) return "invierno";
  if (esFindeLargo(f)) return "finde_largo";
  const d = diaSemana(f);
  return d === 5 || d === 6 ? "finde" : "semana";
}

// ---------- Cabañas y tarifas ----------
const TIPOS = [
  {
    clave: "arroyo",
    nombre: "Cabaña Arroyo",
    unidades: 4,
    adultos: 2,
    chicos: 1,
    max: 3,
    base: 72_000,
    descripcion: "Para dos, con hogar a leña y deck sobre el arroyo.",
    camas: [{ tipo: "matrimonial", cantidad: 1 }],
  },
  {
    clave: "familiar",
    nombre: "Cabaña Familiar",
    unidades: 7,
    adultos: 4,
    chicos: 2,
    max: 5,
    base: 98_000,
    descripcion: "Dos dormitorios, parrilla propia y vista a las sierras.",
    camas: [
      { tipo: "matrimonial", cantidad: 1 },
      { tipo: "simple", cantidad: 3 },
    ],
  },
  {
    clave: "grande",
    nombre: "Cabaña Grande",
    unidades: 3,
    adultos: 6,
    chicos: 2,
    max: 7,
    base: 135_000,
    descripcion:
      "Tres dormitorios para familias grandes o grupos, con galería y quincho.",
    camas: [
      { tipo: "matrimonial", cantidad: 2 },
      { tipo: "simple", cantidad: 3 },
    ],
  },
] as const;

/** Precio por noche en pesos: base con 2% de aumento mensual desde junio y recargo por temporada. */
function precioNoche(base: number, f: string): number {
  const meses = diasEntre(INICIO, f) / 30;
  const t = temporada(f);
  const mes = Number(f.slice(5, 7));
  const factor =
    t === "verano"
      ? mes === 1
        ? 1.6
        : mes === 2
          ? 1.45
          : 1.4
      : t === "invierno"
        ? 1.35
        : t === "finde_largo"
          ? 1.3
          : t === "finde"
            ? 1.15
            : 1;
  return Math.round((base * factor * Math.pow(1.02, meses)) / 1000) * 1000;
}

const pesos = (n: number) => `$ ${Math.round(n).toLocaleString("es-AR")}`;
const cent = (n: number) => Math.round(n * 100);

// ---------- Ids fijos ----------
const ORG = a.uuid();
const PROP = a.uuid();
const PLAN = a.uuid();

async function borrarDemoAnterior() {
  const { data } = await db.from("organizations").select("id").eq("slug", SLUG);
  for (const o of data ?? []) {
    const { error } = await db.from("organizations").delete().eq("id", o.id);
    if (error)
      throw new Error(`No se pudo borrar la demo anterior: ${error.message}`);
  }
}

async function main() {
  console.log(`Cargando "Complejo Sierras Demo" (del ${INICIO} al ${FIN})...`);
  await borrarDemoAnterior();

  // ---------- Organización, alojamiento y agencia ----------
  await insertar("organizations", [
    {
      id: ORG,
      kind: "client",
      name: "Complejo Sierras Demo",
      slug: SLUG,
      is_demo: true,
    },
  ]);
  await insertar("properties", [
    {
      id: PROP,
      org_id: ORG,
      name: "Complejo Sierras Demo",
      slug: SLUG,
      type: "cabins",
      city: "Villa General Belgrano",
      province: "Córdoba",
      currency: "ARS",
      is_demo: true,
      source_of_truth: "internal",
      settings: {
        fiscal: {
          cuit: "30-00000000-0",
          razon_social: "Sierras Demo SRL",
          iva: "responsable_inscripto",
          punto_venta: 1,
          ambiente: "homologation",
        },
        // Las ilustraciones se suben aparte: scripts/demo-web-reservas.mjs
        booking_engine: {
          enabled: true,
          color: "#1f4d3a",
          tagline:
            "Cabañas con parrilla propia y vista a las sierras, a 2 km del centro.",
          benefit: "salida tardía hasta las 14, sin cargo",
          whatsapp: "+5493515550000",
        },
        // Objetivos de ejemplo para las reglas de pauta.
        ad_targets: {
          deposit_cents: cent(15_000),
          qualified_cents: cent(8_000),
        },
      },
    },
  ]);
  const { data: agencia } = await db
    .from("organizations")
    .select("id")
    .eq("slug", "full-house")
    .single();
  if (agencia)
    await insertar("agency_clients", [
      { agency_org_id: agencia.id, client_org_id: ORG, access_level: "full" },
    ]);

  const base = { org_id: ORG, property_id: PROP };

  // ---------- Inventario ----------
  const tipos = TIPOS.map((t, i) => ({ ...t, id: a.uuid(), orden: i }));
  await insertar(
    "unit_types",
    tipos.map((t) => ({
      ...base,
      id: t.id,
      name: t.nombre,
      description: t.descripcion,
      max_adults: t.adultos,
      max_children: t.chicos,
      max_occupancy: t.max,
      beds: t.camas,
      amenities: ["wifi", "parrilla", "cocina equipada", "estacionamiento"],
      sort_order: t.orden,
    })),
  );
  const unidades: {
    id: string;
    tipo: (typeof tipos)[number];
    nombre: string;
  }[] = [];
  let n = 1;
  for (const t of tipos)
    for (let i = 0; i < t.unidades; i++)
      unidades.push({ id: a.uuid(), tipo: t, nombre: `Cabaña ${n++}` });
  await insertar(
    "units",
    unidades.map((u) => ({
      ...base,
      id: u.id,
      unit_type_id: u.tipo.id,
      name: u.nombre,
      code: `demo-${u.id.slice(0, 8)}`,
    })),
  );
  await insertar("rate_plans", [
    {
      ...base,
      id: PLAN,
      name: "Tarifa estándar",
      deposit_pct: 30,
      refundable: true,
      cancellation_policy: {
        texto:
          "Cancelación sin cargo hasta 15 días antes. Después, la seña queda como crédito por 6 meses.",
      },
    },
  ]);

  const tarifas: Row[] = [];
  const restricciones: Row[] = [];
  for (let f = INICIO; f < FIN; f = sumarDias(f, 1)) {
    for (const t of tipos) {
      tarifas.push({
        ...base,
        unit_type_id: t.id,
        rate_plan_id: PLAN,
        date: f,
        price_cents: cent(precioNoche(t.base, f)),
      });
      const tem = temporada(f);
      const minimo =
        tem === "verano" && md(f) <= "02-15"
          ? 4
          : tem === "finde_largo" || tem === "invierno"
            ? 3
            : tem === "finde"
              ? 2
              : null;
      if (minimo)
        restricciones.push({
          ...base,
          unit_type_id: t.id,
          rate_plan_id: PLAN,
          date: f,
          min_nights: minimo,
        });
    }
  }
  await insertar("rates", tarifas);
  await insertar("restrictions", restricciones);
  await insertar("channel_adjustments", [
    { ...base, channel: "booking", adjustment_pct: 15 },
    { ...base, channel: "airbnb", adjustment_pct: 15 },
    { ...base, channel: "despegar", adjustment_pct: 18 },
  ]);
  await insertar("policies", [
    {
      ...base,
      topic: "children",
      text: "Los chicos son bienvenidos. Menores de 3 años no pagan. Tenemos cuna y silla alta sin cargo.",
    },
    {
      ...base,
      topic: "pets",
      text: "Aceptamos mascotas chicas y medianas, con aviso previo. No pueden subir a las camas.",
    },
    {
      ...base,
      topic: "cancellation",
      text: "Cancelación sin cargo hasta 15 días antes. Después, la seña queda como crédito por 6 meses.",
    },
    {
      ...base,
      topic: "checkin",
      text: "Ingreso desde las 14. Si llegás después de las 21 avisanos.",
    },
    {
      ...base,
      topic: "checkout",
      text: "Salida hasta las 10. Salida tardía hasta las 14 según disponibilidad.",
    },
    {
      ...base,
      topic: "deposit",
      text: "Seña del 30% por Mercado Pago o transferencia. El saldo se paga al llegar.",
    },
  ]);
  await insertar("knowledge_items", [
    {
      ...base,
      topic: "llegada",
      title: "Cómo llegar",
      content:
        "Desde Córdoba capital, ruta 5 hasta Villa General Belgrano (1 h 30). El complejo está a 2 km del centro, por la costanera.",
    },
    {
      ...base,
      topic: "servicios",
      title: "Pileta",
      content: "Pileta climatizada abierta de noviembre a marzo, de 10 a 20.",
    },
    {
      ...base,
      topic: "servicios",
      title: "Desayuno",
      content:
        "Desayuno serrano opcional, se lleva a la cabaña entre 8.30 y 10.30.",
    },
    {
      ...base,
      topic: "zona",
      title: "Qué hacer",
      content:
        "Cerveceras artesanales, cabalgatas en La Cumbrecita, caminatas al Cerro Champaquí y la Fiesta de la Cerveza en octubre.",
    },
    {
      ...base,
      topic: "servicios",
      title: "Wifi",
      content:
        "Wifi en todas las cabañas. La señal es más débil en las cabañas 12 a 14.",
    },
  ]);

  // ---------- Huéspedes ----------
  type Huesped = {
    id: string;
    nombre: string;
    apellido: string;
    email: string | null;
    telefono: string;
    ciudad: string;
    primeraVez: string;
  };
  const huespedes: Huesped[] = [];
  const usados = new Set<string>();
  for (let i = 0; i < 800; i++) {
    let nombre: string, apellido: string;
    do {
      nombre = a.elegir(NOMBRES);
      apellido = a.elegir(APELLIDOS);
    } while (usados.has(`${nombre} ${apellido}`) && usados.size < 1500);
    usados.add(`${nombre} ${apellido}`);
    const usuario = `${nombre}.${apellido}`
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "");
    const ciudad = a.pesado(ORIGENES.map(([c, w]) => [c, w] as const));
    const area =
      ciudad === "Buenos Aires" ? "11" : ciudad === "Rosario" ? "341" : "351";
    huespedes.push({
      id: a.uuid(),
      nombre,
      apellido,
      ciudad,
      email: a.chance(0.75) ? `${usuario}${a.entre(1, 9)}${i}@demo.test` : null,
      telefono: `+549${area}555${String(1000 + i * 7 + a.entre(0, 6))}`.slice(
        0,
        15,
      ),
      primeraVez: HOY,
    });
  }
  let siguienteHuesped = 0;
  const reservantes: Huesped[] = [];
  function huespedParaReserva(): Huesped {
    if (reservantes.length > 20 && a.chance(0.08)) return a.elegir(reservantes);
    const h = huespedes[siguienteHuesped++ % huespedes.length]!;
    reservantes.push(h);
    return h;
  }

  // ---------- Reservas (simulación por cabaña, sin superposiciones) ----------
  type Canal =
    | "direct_whatsapp"
    | "direct_web"
    | "direct_instagram"
    | "direct_phone"
    | "booking"
    | "airbnb"
    | "despegar";
  const CANALES: readonly (readonly [Canal, number])[] = [
    ["direct_whatsapp", 40],
    ["booking", 25],
    ["airbnb", 11],
    ["direct_web", 8],
    ["direct_instagram", 6],
    ["despegar", 5],
    ["direct_phone", 5],
  ];
  const COMISION: Partial<Record<Canal, number>> = {
    booking: 15,
    airbnb: 15,
    despegar: 18,
  };
  type Reserva = {
    id: string;
    unidad: (typeof unidades)[number];
    huesped: Huesped;
    desde: string;
    hasta: string;
    noches: number;
    canal: Canal;
    adultos: number;
    chicos: number;
    creada: string;
    estado: string;
    habitacion: number;
    noche: number[];
    extras: {
      descripcion: string;
      monto: number;
      ofertaIdx?: number;
      dia: string;
    }[];
    pagado: number;
    total: number;
    sena: number;
  };
  const reservas: Reserva[] = [];

  function probInicio(f: string): number {
    const t = temporada(f);
    const d = diaSemana(f);
    let p =
      t === "verano"
        ? 0.38
        : t === "invierno"
          ? 0.32
          : t === "finde_largo"
            ? enRango(f, md(f), md(f))
              ? 0.4
              : 0.4
            : d === 5
              ? 0.42
              : d === 6
                ? 0.12
                : 0.045;
    if (md(f) >= "09-15" && md(f) <= "12-20" && t !== "finde_largo") p *= 1.25; // primavera
    const anticipacion = diasEntre(HOY, f);
    if (anticipacion > 0) p *= 1 - Math.min(anticipacion, 100) / 150;
    return p;
  }
  function largo(f: string): number {
    const t = temporada(f);
    if (t === "verano") return a.entre(4, 7);
    if (t === "invierno") return a.entre(3, 6);
    if (t === "finde_largo") return a.entre(3, 4);
    if (t === "finde") return a.chance(0.7) ? 2 : 3;
    return a.entre(2, 4);
  }

  for (const u of unidades) {
    for (let f = INICIO; f < sumarDias(FIN, -1);) {
      if (!a.chance(probInicio(f))) {
        f = sumarDias(f, 1);
        continue;
      }
      const noches = Math.min(largo(f), diasEntre(f, FIN));
      const hasta = sumarDias(f, noches);
      const canal = a.pesado(CANALES);
      const t = u.tipo;
      const chicos =
        t.clave === "arroyo"
          ? a.chance(0.1)
            ? 1
            : 0
          : a.chance(0.55)
            ? a.entre(1, 2)
            : 0;
      const adultos =
        t.clave === "arroyo"
          ? 2
          : Math.max(
              2,
              Math.min(t.adultos, a.entre(2, t.adultos) - (chicos ? 0 : 0)),
            );
      const anticipacion = esVerano(f)
        ? a.entre(20, 75)
        : esInvierno(f) || esFindeLargo(f)
          ? a.entre(10, 40)
          : a.entre(1, 21);
      let creadaDia = sumarDias(f, -anticipacion);
      if (creadaDia >= HOY) creadaDia = sumarDias(HOY, -1);
      const creada = momento(creadaDia, a.entre(9, 22), a.entre(0, 59));
      const noche: number[] = [];
      for (let i = 0; i < noches; i++)
        noche.push(
          precioNoche(t.base, sumarDias(f, i)) *
            (1 + (COMISION[canal] ? 0.15 : 0)),
        );
      const habitacion = noche.reduce((x, y) => x + y, 0);
      let estado: string;
      if (hasta <= HOY)
        estado = a.chance(0.07)
          ? "cancelled"
          : a.chance(0.01)
            ? "no_show"
            : "checked_out";
      else if (f <= HOY) estado = "checked_in";
      else
        estado = a.chance(0.05)
          ? "cancelled"
          : diasEntre(creadaDia, HOY) < 2 && a.chance(0.3)
            ? "tentative"
            : "confirmed";
      reservas.push({
        id: a.uuid(),
        unidad: u,
        huesped: huespedParaReserva(),
        desde: f,
        hasta,
        noches,
        canal,
        adultos,
        chicos,
        creada,
        estado,
        habitacion,
        noche,
        extras: [],
        pagado: 0,
        total: habitacion,
        sena: 0,
      });
      f = sumarDias(hasta, a.chance(0.3) ? 0 : 1);
    }
  }
  reservas.sort((x, y) => x.creada.localeCompare(y.creada));

  // ---------- Ofertas y extras ----------
  const OFERTAS = [
    {
      nombre: "Desayuno serrano",
      cat: "food",
      precio: 14_000,
      costo: 6_000,
      ventanas: ["pre_arrival_72h", "first_evening"],
      acepta: 0.32,
      segmentos: ["familias", "parejas"],
    },
    {
      nombre: "Tabla de fiambres y malbec",
      cat: "drinks",
      precio: 28_000,
      costo: 13_000,
      ventanas: ["arrival_day", "first_evening"],
      acepta: 0.22,
      segmentos: ["parejas", "amigos"],
    },
    {
      nombre: "Salida tardía hasta las 14",
      cat: "late_checkout",
      precio: 25_000,
      costo: 0,
      ventanas: ["pre_checkout"],
      acepta: 0.18,
      segmentos: ["parejas", "familias"],
    },
    {
      nombre: "Cabalgata en La Cumbrecita",
      cat: "experience",
      precio: 35_000,
      costo: 22_000,
      ventanas: ["pre_arrival_7d", "mid_stay"],
      acepta: 0.12,
      segmentos: ["familias", "amigos"],
    },
    {
      nombre: "Kit de asado listo",
      cat: "food",
      precio: 45_000,
      costo: 30_000,
      ventanas: ["pre_arrival_72h", "arrival_day"],
      acepta: 0.2,
      segmentos: ["amigos", "familias"],
    },
    {
      nombre: "Decoración de aniversario",
      cat: "gift",
      precio: 30_000,
      costo: 9_000,
      ventanas: ["pre_arrival_7d"],
      acepta: 0.4,
      segmentos: ["parejas"],
    },
  ] as const;
  const ofertas = OFERTAS.map((o) => ({ ...o, id: a.uuid() }));
  await insertar(
    "offers",
    ofertas.map((o) => ({
      ...base,
      id: o.id,
      name: o.nombre,
      category: o.cat,
      price_cents: cent(o.precio),
      cost_cents: cent(o.costo),
      windows: o.ventanas,
      segments: o.segmentos,
      active: true,
      description: `${o.nombre} para disfrutar la estadía.`,
    })),
  );

  const segmentoDe = (r: Reserva) =>
    r.chicos > 0 ? "familias" : r.adultos <= 2 ? "parejas" : "amigos";
  type Impresion = {
    id: string;
    reserva: Reserva;
    ofertaIdx: number;
    ventana: string;
    aceptada: boolean;
    momento: string;
  };
  const impresiones: Impresion[] = [];
  for (const r of reservas) {
    if (r.estado === "cancelled" || r.estado === "no_show") continue;
    if (
      !["checked_out", "checked_in"].includes(r.estado) &&
      diasEntre(HOY, r.desde) > 7
    )
      continue;
    const seg = segmentoDe(r);
    const candidatas = ofertas
      .map((o, i) => ({ o, i }))
      .filter(({ o }) => (o.segmentos as readonly string[]).includes(seg));
    for (const { o, i } of candidatas) {
      if (!a.chance(0.55)) continue;
      const ventana = a.elegir(o.ventanas);
      const dia = ventana.startsWith("pre_arrival")
        ? sumarDias(r.desde, -a.entre(1, 5))
        : ventana === "pre_checkout"
          ? sumarDias(r.hasta, -1)
          : r.desde;
      if (dia > HOY) continue;
      const aceptada = a.chance(o.acepta);
      impresiones.push({
        id: a.uuid(),
        reserva: r,
        ofertaIdx: i,
        ventana,
        aceptada,
        momento: momento(dia, a.entre(10, 19), a.entre(0, 59)),
      });
      if (aceptada)
        r.extras.push({
          descripcion: o.nombre,
          monto: o.precio,
          ofertaIdx: i,
          dia: dia < r.desde ? r.desde : dia,
        });
    }
    if (["checked_out", "checked_in"].includes(r.estado) && a.chance(0.35)) {
      r.extras.push({
        descripcion: a.elegir([
          "Leña extra",
          "Bebidas del frigobar",
          "Lavandería",
        ]),
        monto: a.elegir([6_000, 9_000, 12_000]),
        dia: r.desde,
      });
    }
  }

  // ---------- Montos y pagos por reserva ----------
  for (const r of reservas) {
    const extras = r.extras.reduce((x, e) => x + e.monto, 0);
    r.total = r.habitacion + extras;
    r.sena = r.canal.startsWith("direct")
      ? Math.round((r.habitacion * 0.3) / 1000) * 1000
      : 0;
  }

  // ---------- Conversaciones, oportunidades y cotizaciones ----------
  const conversaciones: Row[] = [];
  const mensajes: Row[] = [];
  const oportunidades: Row[] = [];
  const cotizaciones: Row[] = [];
  const corridasIa: Row[] = [];
  const eventos: Row[] = [];
  const atribuciones: Row[] = [];
  const ctwaPorAnuncioDia = new Map<string, number>();

  // Anuncios de Meta (se cargan más abajo; acá se necesitan los ids externos y las fechas).
  const INICIO_C1 = sumarDias(HOY, -120);
  const INICIO_C2 = sumarDias(HOY, -75);
  const META = [
    {
      campana: "Mensajes | Familias de verano",
      inicio: INICIO_C1,
      conjuntos: [
        {
          nombre: "Córdoba capital 30-50",
          anuncios: [
            "Video: atardecer en la cabaña familiar",
            "Carrusel: pileta y parrilla",
          ],
        },
        {
          nombre: "Buenos Aires y Rosario 30-50",
          anuncios: [
            "Video: los chicos en la pileta",
            "Foto: desayuno serrano en la galería",
          ],
        },
      ],
    },
    {
      campana: "Mensajes | Escapadas en pareja",
      inicio: INICIO_C2,
      conjuntos: [
        {
          nombre: "Córdoba 25-45",
          anuncios: [
            "Video: hogar a leña y vino",
            "Foto: deck sobre el arroyo",
          ],
        },
        {
          nombre: "Intereses: escapadas y vino",
          anuncios: [
            "Video: fin de semana sin apuro",
            "Carrusel: cabaña Arroyo de día y de noche",
          ],
        },
      ],
    },
  ];
  let k = 1;
  const anuncios = META.flatMap((c, ci) =>
    c.conjuntos.flatMap((s, si) =>
      s.anuncios.map((nombre) => ({
        ci,
        si,
        nombre,
        ext: `2385000000${String(k++).padStart(4, "0")}`,
        inicio: c.inicio,
        video: nombre.startsWith("Video"),
      })),
    ),
  );
  const anuncioPara = (dia: string) => {
    const activos = anuncios.filter((x) => x.inicio <= dia);
    return activos.length ? a.elegir(activos) : null;
  };

  function agregarConversacion(opts: {
    huesped: Huesped;
    canal: "whatsapp" | "instagram" | "webchat";
    inicio: string;
    lineas: Linea[];
    abierta: boolean;
    intent: string;
    puntaje: number;
    resumen: string;
  }) {
    const id = a.uuid();
    const dia = opts.inicio.slice(0, 10);
    const anuncio =
      opts.canal === "whatsapp" && a.chance(0.45) ? anuncioPara(dia) : null;
    let t = opts.inicio;
    let ultimaEntrante = t;
    let corrida: string | null = null;
    if (opts.lineas.some((l) => l.quien === "ai")) {
      corrida = a.uuid();
      corridasIa.push({
        ...base,
        id: corrida,
        purpose: "seller",
        model: "claude-sonnet-5-5",
        input_tokens: a.entre(2500, 9000),
        output_tokens: a.entre(150, 700),
        cache_read_tokens: a.entre(1500, 6000),
        cost_micros: a.entre(12_000, 45_000),
        latency_ms: a.entre(1800, 6500),
        conversation_id: id,
        success: true,
        created_at: t,
      });
    }
    const desfases: number[] = [];
    let acumulado = 0;
    opts.lineas.forEach((l, i) => {
      if (i > 0)
        acumulado +=
          l.quien === "ai" || l.quien === "system"
            ? a.entre(1, 2)
            : l.quien === "human"
              ? a.entre(8, 90)
              : a.entre(3, 240);
      desfases.push(acumulado);
    });
    // Nada en el futuro: si la charla terminaría después de ahora, empieza antes.
    const limite = Date.now() - 15 * 60_000;
    const fin = Date.parse(opts.inicio) + acumulado * 60_000;
    const comienzo =
      fin > limite
        ? new Date(limite - acumulado * 60_000).toISOString()
        : opts.inicio;
    if (corrida) corridasIa[corridasIa.length - 1]!.created_at = comienzo;
    opts.lineas.forEach((l, i) => {
      t = sumarMinutos(comienzo, desfases[i]!);
      if (l.dir === "in") ultimaEntrante = t;
      mensajes.push({
        org_id: ORG,
        conversation_id: id,
        direction: l.dir,
        sender_type: l.quien,
        body: l.texto,
        sent_at: t,
        created_at: t,
        status: l.dir === "in" ? "delivered" : "read",
        ai_run_id: l.quien === "ai" ? corrida : null,
        pricing_category:
          l.dir === "out" && opts.canal === "whatsapp"
            ? anuncio
              ? "free_entry"
              : "service"
            : null,
      });
    });
    if (anuncio)
      ctwaPorAnuncioDia.set(
        `${anuncio.ext}|${dia}`,
        (ctwaPorAnuncioDia.get(`${anuncio.ext}|${dia}`) ?? 0) + 1,
      );
    conversaciones.push({
      ...base,
      id,
      guest_id: opts.huesped.id,
      channel: opts.canal,
      external_thread_id: `demo-${id.slice(0, 12)}`,
      status: opts.abierta ? "open" : "closed",
      bot_state: "active",
      last_message_at: t,
      last_inbound_at: ultimaEntrante,
      service_window_expires_at: sumarMinutos(ultimaEntrante, 24 * 60),
      intent: opts.intent,
      lead_score: opts.puntaje,
      summary: opts.resumen,
      sentiment: opts.puntaje > 60 ? 1 : 0,
      is_demo: true,
      created_at: comienzo,
      referral: anuncio
        ? {
            source_type: "ad",
            source_id: anuncio.ext,
            headline: META[anuncio.ci]!.campana,
            ctwa_clid: `demo-ctwa-${id.slice(0, 10)}`,
          }
        : null,
    });
    eventos.push({
      ...base,
      guest_id: opts.huesped.id,
      name: "conversation_started",
      occurred_at: comienzo,
      source: opts.canal,
      channel: opts.canal,
      dedup_key: `conv-${id}`,
      confidence: anuncio ? "verified" : "proxy",
      ...(anuncio
        ? {
            ad_platform: "meta",
            campaign_id: `c-${anuncio.ci}`,
            adset_id: `s-${anuncio.ci}-${anuncio.si}`,
            ad_id: anuncio.ext,
          }
        : {}),
    });
    if (opts.huesped.primeraVez > dia) opts.huesped.primeraVez = dia;
    return { id, anuncio };
  }

  const contexto = (r: {
    huesped: Huesped;
    adultos: number;
    chicos: number;
    desde: string;
    hasta: string;
    tipo: string;
    noches: number;
    total: number;
    sena: number;
  }): Contexto => ({
    nombre: r.huesped.nombre,
    personas: r.adultos + r.chicos,
    chicos: r.chicos,
    desde: r.desde.slice(8, 10) + "/" + r.desde.slice(5, 7),
    hasta: r.hasta.slice(8, 10) + "/" + r.hasta.slice(5, 7),
    noches: r.noches,
    tipo: r.tipo,
    total: pesos(r.total),
    sena: pesos(r.sena),
  });

  // Reservas directas con conversación.
  const reservaOportunidad = new Map<string, string>();
  const reservaCotizacion = new Map<string, string>();
  for (const r of reservas) {
    const canalConv =
      r.canal === "direct_whatsapp"
        ? "whatsapp"
        : r.canal === "direct_instagram"
          ? "instagram"
          : null;
    if (canalConv) {
      const inicio = sumarMinutos(r.creada, -a.entre(30, 600));
      const medio = a.chance(0.6) ? "mercadopago" : "transfer";
      const { id: convId, anuncio } = agregarConversacion({
        huesped: r.huesped,
        canal: canalConv,
        inicio,
        abierta: r.desde >= HOY && diasEntre(HOY, r.desde) < 3,
        lineas: guionGanada(
          a,
          contexto({ ...r, tipo: r.unidad.tipo.nombre, total: r.habitacion }),
          medio,
        ),
        intent: "reservar",
        puntaje: a.entre(70, 95),
        resumen: `Reservó ${r.unidad.tipo.nombre} del ${r.desde} al ${r.hasta}.`,
      });
      const oppId = a.uuid();
      const quoteId = a.uuid();
      reservaOportunidad.set(r.id, oppId);
      reservaCotizacion.set(r.id, quoteId);
      const ganada = r.estado !== "tentative";
      oportunidades.push({
        ...base,
        id: oppId,
        guest_id: r.huesped.id,
        conversation_id: convId,
        stage: ganada ? "confirmed" : "deposit_pending",
        check_in: r.desde,
        check_out: r.hasta,
        adults: r.adultos,
        children: r.chicos,
        unit_type_id: r.unidad.tipo.id,
        estimated_value_cents: cent(r.habitacion),
        lead_score: a.entre(70, 95),
        owner_type: "ai",
        qualified_at: sumarMinutos(inicio, 3),
        quoted_at: sumarMinutos(inicio, 5),
        won_at: ganada ? r.creada : null,
        is_demo: true,
        created_at: inicio,
      });
      cotizaciones.push({
        ...base,
        id: quoteId,
        opportunity_id: oppId,
        guest_id: r.huesped.id,
        subtotal_cents: cent(r.habitacion),
        total_cents: cent(r.habitacion),
        deposit_cents: cent(r.sena),
        currency: "ARS",
        valid_until: sumarMinutos(inicio, 48 * 60),
        availability_verified: true,
        status: ganada ? "paid" : "sent",
        created_by_type: "ai",
        created_at: sumarMinutos(inicio, 5),
        items: [
          {
            unit_type: r.unidad.tipo.nombre,
            nights: r.noches,
            total_cents: cent(r.habitacion),
          },
        ],
        payment_link:
          medio === "mercadopago"
            ? `https://demo.test/pago/${quoteId.slice(0, 8)}`
            : null,
      });
      eventos.push({
        ...base,
        guest_id: r.huesped.id,
        name: "quote_sent",
        occurred_at: sumarMinutos(inicio, 5),
        dedup_key: `quote-${quoteId}`,
        value_cents: cent(r.habitacion),
        currency: "ARS",
        confidence: "verified",
      });
      if (anuncio && ganada) {
        atribuciones.push({
          ...base,
          reservation_id: r.id,
          opportunity_id: oppId,
          model: "ctwa",
          ad_platform: "meta",
          campaign_id: `c-${anuncio.ci}`,
          adset_id: `s-${anuncio.ci}-${anuncio.si}`,
          ad_id: anuncio.ext,
          confidence: "verified",
        });
      }
    } else if (r.canal.startsWith("direct")) {
      if (a.chance(0.4))
        atribuciones.push({
          ...base,
          reservation_id: r.id,
          model: "self_reported",
          utm: {
            respuesta: a.elegir([
              "Instagram",
              "Me lo recomendaron",
              "Google",
              "Ya vinimos antes",
            ]),
          },
          confidence: "proxy",
        });
    } else if (a.chance(0.2) && r.desde <= sumarDias(HOY, 5)) {
      agregarConversacion({
        huesped: r.huesped,
        canal: "whatsapp",
        inicio: momento(sumarDias(r.desde, -a.entre(0, 3)), a.entre(10, 21)),
        abierta: false,
        lineas: guionHuesped(a, contexto({ ...r, tipo: r.unidad.tipo.nombre })),
        intent: "consulta_estadia",
        puntaje: 50,
        resumen: "Consulta de un huésped con reserva.",
      });
    }
  }

  // Consultas que no terminaron en reserva, hasta llegar a 600 conversaciones.
  const pool = huespedes.slice(siguienteHuesped);
  const totalPerdidas = 600 - conversaciones.length;
  for (let i = 0; i < totalPerdidas; i++) {
    const h = i < pool.length ? pool[i]! : a.elegir(huespedes);
    // Más consultas en primavera (para el verano) y en junio (para invierno).
    let dia: string;
    do dia = sumarDias(INICIO, a.entre(0, diasEntre(INICIO, HOY) - 1));
    while (!(md(dia) >= "09-01" || md(dia) <= "07-10") && a.chance(0.45));
    const anticip = md(dia) >= "10-01" ? a.entre(20, 70) : a.entre(5, 35);
    const desde = sumarDias(dia, anticip);
    const noches = esVerano(desde) ? a.entre(4, 7) : a.entre(2, 4);
    const tipo = a.pesado([
      [tipos[0]!, 3],
      [tipos[1]!, 5],
      [tipos[2]!, 2],
    ] as const);
    const chicos =
      tipo.clave === "arroyo" ? 0 : a.chance(0.55) ? a.entre(1, 2) : 0;
    const adultos = tipo.clave === "arroyo" ? 2 : a.entre(2, tipo.adultos);
    let habitacion = 0;
    for (let j = 0; j < noches; j++)
      habitacion += precioNoche(tipo.base, sumarDias(desde, j));
    const sena = Math.round((habitacion * 0.3) / 1000) * 1000;
    const reciente = diasEntre(dia, HOY) <= 4;
    const motivo = a.pesado(MOTIVOS_PERDIDA);
    const inicio = momento(dia, a.entre(8, 23), a.entre(0, 59));
    const c = {
      ...contexto({
        huesped: h,
        adultos,
        chicos,
        desde,
        hasta: sumarDias(desde, noches),
        tipo: tipo.nombre,
        noches,
        total: habitacion,
        sena,
      }),
    };
    c.alternativa = `del ${sumarDias(desde, 7).slice(8, 10)}/${sumarDias(desde, 7).slice(5, 7)} al ${sumarDias(desde, 7 + noches).slice(8, 10)}/${sumarDias(desde, 7 + noches).slice(5, 7)}`;
    const etapa = reciente
      ? a.pesado([
          ["new", 2],
          ["qualified", 3],
          ["quoted", 4],
          ["deposit_pending", 2],
        ] as const)
      : "lost";
    const lineas =
      etapa === "lost"
        ? guionPerdida(a, c, motivo)
        : guionPerdida(a, c, "No respondió después de la cotización").slice(
            0,
            etapa === "new" ? 1 : 3,
          );
    const { id: convId } = agregarConversacion({
      huesped: h,
      canal: a.chance(0.85)
        ? "whatsapp"
        : a.chance(0.6)
          ? "instagram"
          : "webchat",
      inicio,
      lineas,
      abierta: reciente,
      intent: "reservar",
      puntaje: etapa === "lost" ? a.entre(15, 55) : a.entre(40, 85),
      resumen:
        etapa === "lost"
          ? `Consultó ${tipo.nombre} ${c.desde} al ${c.hasta}. ${motivo}.`
          : `Consulta abierta por ${tipo.nombre} ${c.desde} al ${c.hasta}.`,
    });
    const oppId = a.uuid();
    const cotizada =
      etapa === "quoted" ||
      etapa === "deposit_pending" ||
      (etapa === "lost" && motivo !== "Sin lugar en sus fechas");
    oportunidades.push({
      ...base,
      id: oppId,
      guest_id: h.id,
      conversation_id: convId,
      stage: etapa,
      check_in: desde,
      check_out: sumarDias(desde, noches),
      adults: adultos,
      children: chicos,
      unit_type_id: tipo.id,
      estimated_value_cents: cent(habitacion),
      lead_score: a.entre(15, 80),
      lost_reason: etapa === "lost" ? motivo : null,
      owner_type: "ai",
      qualified_at: etapa === "new" ? null : sumarMinutos(inicio, 2),
      quoted_at: cotizada ? sumarMinutos(inicio, 4) : null,
      lost_at:
        etapa === "lost"
          ? pasado(sumarMinutos(inicio, a.entre(60, 4000)))
          : null,
      is_demo: true,
      created_at: inicio,
    });
    if (cotizada) {
      const qid = a.uuid();
      cotizaciones.push({
        ...base,
        id: qid,
        opportunity_id: oppId,
        guest_id: h.id,
        subtotal_cents: cent(habitacion),
        total_cents: cent(habitacion),
        deposit_cents: cent(sena),
        currency: "ARS",
        valid_until: sumarMinutos(inicio, 48 * 60),
        availability_verified: true,
        status: etapa === "lost" ? "expired" : "sent",
        created_by_type: "ai",
        created_at: sumarMinutos(inicio, 4),
        items: [
          {
            unit_type: tipo.nombre,
            nights: noches,
            total_cents: cent(habitacion),
          },
        ],
      });
      eventos.push({
        ...base,
        guest_id: h.id,
        name: "quote_sent",
        occurred_at: sumarMinutos(inicio, 4),
        dedup_key: `quote-${qid}`,
        value_cents: cent(habitacion),
        currency: "ARS",
        confidence: "verified",
      });
    }
    if (etapa === "lost") {
      eventos.push({
        ...base,
        guest_id: h.id,
        name: "opportunity_lost",
        occurred_at: pasado(sumarMinutos(inicio, 4000)),
        dedup_key: `lost-${oppId}`,
        confidence: "verified",
        properties: { motivo },
      });
    }
  }

  // ---------- Guardar huéspedes, conversaciones y ventas ----------
  for (const r of reservas)
    if (r.huesped.primeraVez > r.creada.slice(0, 10))
      r.huesped.primeraVez = r.creada.slice(0, 10);
  await insertar(
    "guests",
    huespedes.map((h) => ({
      id: h.id,
      org_id: ORG,
      first_name: h.nombre,
      last_name: h.apellido,
      display_name: `${h.nombre} ${h.apellido}`,
      email: h.email,
      phone_e164: h.telefono,
      country:
        h.ciudad === "Montevideo"
          ? "UY"
          : h.ciudad === "Santiago de Chile"
            ? "CL"
            : "AR",
      city: h.ciudad,
      language: "es",
      timezone: "America/Argentina/Buenos_Aires",
      is_demo: true,
      first_seen_at: momento(h.primeraVez, 12),
      last_seen_at: momento(h.primeraVez, 12),
      created_at: momento(h.primeraVez, 12),
    })),
  );
  await insertar(
    "guest_identities",
    huespedes.flatMap((h) => [
      {
        org_id: ORG,
        guest_id: h.id,
        kind: "phone",
        value: h.telefono,
        value_hash: `demo-${h.id.slice(0, 8)}-p`,
      },
      ...(h.email
        ? [
            {
              org_id: ORG,
              guest_id: h.id,
              kind: "email",
              value: h.email,
              value_hash: `demo-${h.id.slice(0, 8)}-e`,
            },
          ]
        : []),
    ]),
  );
  await insertar("conversations", conversaciones);
  await insertar("ai_runs", corridasIa);
  await insertar("messages", mensajes);
  await insertar("opportunities", oportunidades);
  await insertar("quotes", cotizaciones);

  // ---------- Reservas, unidades, pagos, cuentas, caja y facturas ----------
  const ESTADO_ACTIVO = ["tentative", "confirmed", "checked_in"];
  const pagos: Row[] = [];
  const cuentas: Row[] = [];
  const movimientosCuenta: Row[] = [];
  const registros: Row[] = [];
  const pagosEnCaja = new Map<
    string,
    { id: string; medio: string; monto: number }[]
  >();
  const reservasFilas: Row[] = [];

  for (const r of reservas) {
    const directa = r.canal.startsWith("direct");
    const cancelada = r.estado === "cancelled" || r.estado === "no_show";
    const alojado = r.estado === "checked_in" || r.estado === "checked_out";
    const extras = r.extras.reduce((x, e) => x + e.monto, 0);
    let pagado = 0;
    const agregarPago = (
      monto: number,
      proveedor: string,
      dia: string,
      hora: number,
      enCaja: boolean,
      estado = "approved",
    ) => {
      const id = a.uuid();
      const fee =
        proveedor === "mercadopago"
          ? Math.round(monto * 0.0629)
          : proveedor === "credit"
            ? Math.round(monto * 0.035)
            : proveedor === "debit"
              ? Math.round(monto * 0.008)
              : 0;
      pagos.push({
        ...base,
        id,
        reservation_id: r.id,
        quote_id: reservaCotizacion.get(r.id) ?? null,
        provider: proveedor,
        provider_payment_id:
          proveedor === "mercadopago" ? `demo-mp-${id.slice(0, 10)}` : null,
        amount_cents: cent(monto),
        currency: "ARS",
        status: estado,
        fee_cents: cent(fee),
        paid_at: momento(dia, hora, a.entre(0, 59)),
        created_at: momento(dia, hora),
      });
      if (enCaja) {
        const lista = pagosEnCaja.get(dia) ?? [];
        lista.push({ id, medio: proveedor, monto });
        pagosEnCaja.set(dia, lista);
      }
      if (estado === "approved") pagado += monto;
      return id;
    };
    const diaCreada = r.creada.slice(0, 10);
    if (directa && r.estado !== "tentative") {
      const medio = a.chance(0.6) ? "mercadopago" : "transfer";
      agregarPago(
        r.sena,
        medio,
        diaCreada,
        Number(r.creada.slice(11, 13)),
        false,
        cancelada && r.estado === "cancelled" && a.chance(0.5)
          ? "refunded"
          : "approved",
      );
      if (alojado) {
        const saldo =
          r.habitacion - r.sena + (r.estado === "checked_out" ? extras : 0);
        if (saldo > 0)
          agregarPago(
            saldo,
            a.pesado([
              ["cash", 35],
              ["transfer", 35],
              ["debit", 15],
              ["credit", 15],
            ] as const),
            r.estado === "checked_out" ? r.hasta : r.desde,
            r.estado === "checked_out" ? 9 : 16,
            true,
          );
      }
    } else if (!directa && alojado) {
      if (r.canal === "booking") {
        agregarPago(
          r.habitacion + (r.estado === "checked_out" ? extras : 0),
          a.pesado([
            ["credit", 50],
            ["debit", 25],
            ["cash", 25],
          ] as const),
          r.desde,
          16,
          true,
        );
      } else {
        agregarPago(r.habitacion, "ota_collect", r.desde, 12, false);
        if (r.estado === "checked_out" && extras > 0)
          agregarPago(extras, a.elegir(["cash", "debit"]), r.hasta, 9, true);
      }
    }
    r.pagado = pagado;
    const total = cancelada ? 0 : r.habitacion + extras;
    reservasFilas.push({
      ...base,
      id: r.id,
      guest_id: r.huesped.id,
      opportunity_id: reservaOportunidad.get(r.id) ?? null,
      quote_id: reservaCotizacion.get(r.id) ?? null,
      unit_type_id: r.unidad.tipo.id,
      rate_plan_id: PLAN,
      check_in: r.desde,
      check_out: r.hasta,
      adults: r.adultos,
      children: r.chicos,
      status: r.estado,
      channel: r.canal,
      external_ref: directa
        ? null
        : `${r.canal.toUpperCase().slice(0, 3)}-${r.id.slice(0, 8)}`,
      channex_booking_id: directa ? null : `demo-chx-${r.id.slice(0, 12)}`,
      ota_commission_pct: COMISION[r.canal] ?? 0,
      room_revenue_cents: cancelada ? 0 : cent(r.habitacion),
      extras_revenue_cents: cancelada ? 0 : cent(extras),
      total_cents: cent(total),
      paid_cents: cent(pagado),
      currency: "ARS",
      is_demo: true,
      created_at: r.creada,
      cancelled_at:
        r.estado === "cancelled"
          ? pasado(sumarMinutos(r.creada, a.entre(60 * 24, 60 * 24 * 10)))
          : null,
      cancel_reason:
        r.estado === "cancelled"
          ? a.elegir([
              "Se enfermó un chico",
              "Cambio de fechas laborales",
              "Cancelada desde la OTA",
              "Problemas con el auto",
            ])
          : null,
      arrival_time:
        alojado || r.estado === "confirmed" ? `${a.entre(14, 21)}:00` : null,
      special_requests: a.chance(0.12)
        ? a.elegir([
            "Llegamos con un perro chico",
            "Es nuestro aniversario",
            "Necesitamos cuna",
            "Llegamos tarde, tipo 22",
          ])
        : null,
    });
    if (alojado) {
      const folio = a.uuid();
      cuentas.push({
        ...base,
        id: folio,
        reservation_id: r.id,
        guest_id: r.huesped.id,
        status: r.estado === "checked_out" ? "closed" : "open",
        created_at: momento(r.desde, 15),
      });
      r.noche.forEach((p, i) =>
        movimientosCuenta.push({
          org_id: ORG,
          folio_id: folio,
          kind: "room_night",
          description: `Noche ${sumarDias(r.desde, i)}`,
          unit_price_cents: cent(p),
          amount_cents: cent(p),
          posted_for: sumarDias(r.desde, i),
        }),
      );
      for (const e of r.extras)
        movimientosCuenta.push({
          org_id: ORG,
          folio_id: folio,
          kind: e.ofertaIdx === undefined ? "consumption" : "order",
          description: e.descripcion,
          unit_price_cents: cent(e.monto),
          amount_cents: cent(e.monto),
          posted_for: e.dia,
        });
      for (const p of pagos.filter(
        (x) => x.reservation_id === r.id && x.status === "approved",
      )) {
        p.folio_id = folio;
        movimientosCuenta.push({
          org_id: ORG,
          folio_id: folio,
          kind: "payment",
          description: `Pago (${String(p.provider)})`,
          amount_cents: -(p.amount_cents as number),
          source_ref: p.id,
        });
      }
      registros.push({
        ...base,
        reservation_id: r.id,
        guest_id: r.huesped.id,
        is_primary: true,
        first_name: r.huesped.nombre,
        last_name: r.huesped.apellido,
        document_type: "DNI",
        nationality: "AR",
        completed_via: a.chance(0.4) ? "online" : "front_desk",
        completed_at: momento(r.desde, 16),
        retain_until: sumarDias(r.hasta, 365 * 2),
      });
    }
  }
  await insertar("reservations", reservasFilas);
  await insertar(
    "reservation_units",
    reservas.map((r) => ({
      ...base,
      reservation_id: r.id,
      unit_id: r.unidad.id,
      stay: `[${r.desde},${r.hasta})`,
      active: ESTADO_ACTIVO.includes(r.estado),
    })),
  );
  await insertar("attributions", atribuciones);

  // Cajas diarias con sus movimientos.
  const cajas: Row[] = [];
  const movCaja: Row[] = [];
  const pagoACaja = new Map<string, string>();
  for (let f = INICIO; f <= HOY; f = sumarDias(f, 1)) {
    const id = a.uuid();
    const apertura = 50_000;
    const esperado: Record<string, number> = {
      cash: apertura,
      transfer: 0,
      debit: 0,
      credit: 0,
    };
    for (const p of pagosEnCaja.get(f) ?? []) {
      esperado[p.medio] = (esperado[p.medio] ?? 0) + p.monto;
      pagoACaja.set(p.id, id);
      movCaja.push({
        org_id: ORG,
        cash_session_id: id,
        kind: "payment_in",
        method: p.medio,
        amount_cents: cent(p.monto),
        payment_id: p.id,
        description: "Cobro de estadía",
      });
    }
    if (a.chance(0.15)) {
      const gasto = a.elegir([8_000, 15_000, 22_000]);
      esperado.cash! -= gasto;
      movCaja.push({
        org_id: ORG,
        cash_session_id: id,
        kind: "expense",
        method: "cash",
        amount_cents: -cent(gasto),
        description: a.elegir([
          "Compra de leña",
          "Artículos de limpieza",
          "Garrafa",
        ]),
      });
    }
    const cerrada = f < HOY;
    const diferencia =
      cerrada && a.chance(0.08) ? a.elegir([-3_500, -1_200, 800, 2_000]) : 0;
    const contado = { ...esperado, cash: esperado.cash! + diferencia };
    const enCentavos = (o: Record<string, number>) =>
      Object.fromEntries(Object.entries(o).map(([kk, v]) => [kk, cent(v)]));
    cajas.push({
      ...base,
      id,
      opened_at: momento(f, 8),
      opening_cents: cent(apertura),
      closed_at: cerrada ? momento(f, 21) : null,
      expected: enCentavos(esperado),
      counted: cerrada ? enCentavos(contado) : {},
      difference_cents: cerrada ? cent(diferencia) : null,
      notes: diferencia ? "Diferencia en efectivo, revisar vueltos." : null,
      created_at: momento(f, 8),
    });
    if (cerrada)
      eventos.push({
        ...base,
        name: "cash_session_closed",
        occurred_at: momento(f, 21),
        dedup_key: `caja-${id}`,
        confidence: "verified",
      });
  }
  for (const p of pagos)
    p.cash_session_id = pagoACaja.get(p.id as string) ?? null;
  await insertar("cash_sessions", cajas);
  await insertar("folios", cuentas);
  await insertar("payments", pagos);
  await insertar("cash_movements", movCaja);
  await insertar("folio_items", movimientosCuenta);
  await insertar("guest_registrations", registros);

  // Facturas B en homologación (simuladas) para estadías cerradas cobradas por el hotel.
  const facturas: Row[] = [];
  let numero = 1;
  const cerradas = reservas
    .filter(
      (r) =>
        r.estado === "checked_out" &&
        r.canal !== "airbnb" &&
        r.canal !== "despegar",
    )
    .sort((x, y) => x.hasta.localeCompare(y.hasta));
  for (const r of cerradas) {
    const total = cent(
      r.habitacion + r.extras.reduce((x, e) => x + e.monto, 0),
    );
    const neto = Math.round(total / 1.21);
    facturas.push({
      ...base,
      folio_id: cuentas.find((c) => c.reservation_id === r.id)?.id ?? null,
      reservation_id: r.id,
      invoice_type: "B",
      point_of_sale: 1,
      number: numero++,
      customer_name: `${r.huesped.nombre} ${r.huesped.apellido}`,
      customer_tax_condition: "consumidor_final",
      net_cents: neto,
      vat_cents: total - neto,
      total_cents: total,
      cae:
        String(a.entre(10_000_000, 99_999_999)) +
        String(a.entre(100_000, 999_999)),
      cae_due_date: sumarDias(r.hasta, 10),
      environment: "homologation",
      status: "issued",
      created_at: momento(r.hasta, 10),
    });
  }
  await insertar("invoices", facturas);

  // Ofertas mostradas y pedidos.
  await insertar(
    "offer_impressions",
    impresiones.map((i) => ({
      ...base,
      id: i.id,
      offer_id: ofertas[i.ofertaIdx]!.id,
      guest_id: i.reserva.huesped.id,
      reservation_id: i.reserva.id,
      window: i.ventana,
      segment: segmentoDe(i.reserva),
      channel: a.chance(0.6) ? "whatsapp" : "guest_app",
      shown_at: i.momento,
      accepted: i.aceptada,
      accepted_at: i.aceptada ? sumarMinutos(i.momento, a.entre(5, 240)) : null,
      revenue_cents: i.aceptada ? cent(ofertas[i.ofertaIdx]!.precio) : 0,
    })),
  );
  await insertar(
    "orders",
    impresiones
      .filter((i) => i.aceptada && i.reserva.estado !== "cancelled")
      .map((i) => ({
        ...base,
        reservation_id: i.reserva.id,
        guest_id: i.reserva.huesped.id,
        offer_impression_id: i.id,
        items: [
          {
            name: ofertas[i.ofertaIdx]!.nombre,
            quantity: 1,
            price_cents: cent(ofertas[i.ofertaIdx]!.precio),
          },
        ],
        total_cents: cent(ofertas[i.ofertaIdx]!.precio),
        status: i.reserva.estado === "checked_out" ? "delivered" : "confirmed",
        payment: "folio",
        created_at: sumarMinutos(i.momento, 30),
      })),
  );

  // Eventos de reserva y estadía.
  for (const r of reservas) {
    const v = {
      value_cents: cent(r.habitacion),
      currency: "ARS",
      confidence: "verified",
    };
    const directa = r.canal.startsWith("direct");
    eventos.push({
      ...base,
      guest_id: r.huesped.id,
      name: directa ? "reservation_confirmed" : "ota_reservation_received",
      occurred_at: r.creada,
      dedup_key: `res-${r.id}`,
      channel: r.canal,
      ...v,
    });
    if (directa && r.estado !== "tentative")
      eventos.push({
        ...base,
        guest_id: r.huesped.id,
        name: "deposit_paid",
        occurred_at: r.creada,
        dedup_key: `sena-${r.id}`,
        ...v,
        value_cents: cent(r.sena),
      });
    if (r.estado === "cancelled")
      eventos.push({
        ...base,
        guest_id: r.huesped.id,
        name: "reservation_cancelled",
        occurred_at: r.creada,
        dedup_key: `canc-${r.id}`,
        confidence: "verified",
      });
    if (r.estado === "checked_in" || r.estado === "checked_out")
      eventos.push({
        ...base,
        guest_id: r.huesped.id,
        name: "checked_in",
        occurred_at: momento(r.desde, 16),
        dedup_key: `in-${r.id}`,
        confidence: "verified",
      });
    if (r.estado === "checked_out")
      eventos.push({
        ...base,
        guest_id: r.huesped.id,
        name: "checked_out",
        occurred_at: momento(r.hasta, 10),
        dedup_key: `out-${r.id}`,
        confidence: "verified",
      });
  }

  // ---------- Consentimientos, email y motor de contacto ----------
  const conEmail = new Set<string>();
  const consentimientos: Row[] = [];
  for (const h of huespedes) {
    const cuando = momento(h.primeraVez, 13);
    consentimientos.push({
      org_id: ORG,
      guest_id: h.id,
      kind: "data_processing",
      granted: true,
      source: "primera_conversacion",
      text_shown:
        "Acepto el tratamiento de mis datos para gestionar mi consulta y reserva.",
      at: cuando,
    });
    if (h.email && a.chance(0.62)) {
      conEmail.add(h.id);
      consentimientos.push({
        org_id: ORG,
        guest_id: h.id,
        kind: "marketing_email",
        granted: true,
        source: "formulario_reserva",
        text_shown: "Quiero recibir novedades y propuestas por email.",
        at: cuando,
      });
    }
    if (a.chance(0.35))
      consentimientos.push({
        org_id: ORG,
        guest_id: h.id,
        kind: "marketing_whatsapp",
        granted: true,
        source: "whatsapp",
        text_shown:
          "Quiero recibir propuestas por WhatsApp (máximo una por mes).",
        at: cuando,
      });
  }

  const dominio = a.uuid();
  await insertar("email_domains", [
    {
      ...base,
      id: dominio,
      domain: "complejosierras.demo.test",
      spf_ok: true,
      dkim_ok: true,
      dmarc_ok: true,
      verified_at: momento(INICIO, 12),
      from_name: "Complejo Sierras",
      from_email: "hola@complejosierras.demo.test",
    },
  ]);
  const plantilla = a.uuid();
  await insertar("email_templates", [
    {
      ...base,
      id: plantilla,
      name: "Base con foto grande",
      blocks: [{ type: "hero" }, { type: "text" }, { type: "button" }],
    },
  ]);
  const segmentosDef = [
    {
      id: a.uuid(),
      name: "Familias que ya vinieron",
      definition: {
        reglas: [{ campo: "party", valor: "family" }],
      },
    },
    {
      id: a.uuid(),
      name: "Consultaron y no reservaron",
      definition: {
        reglas: [{ campo: "asked_not_booked", valor: "true" }],
      },
    },
    {
      id: a.uuid(),
      name: "Todos con consentimiento de email",
      definition: {
        reglas: [],
      },
    },
  ];
  await insertar(
    "segments",
    segmentosDef.map((s) => ({ ...base, ...s, refreshed_at: AHORA })),
  );

  const CAMPANAS = [
    {
      nombre: "Vacaciones de invierno en las sierras",
      asunto: "Las vacaciones de invierno, con hogar a leña",
      envio: sumarDias(HOY, -170),
      seg: 2,
      aperturas: 0.42,
      clics: 0.07,
    },
    {
      nombre: "Fin de semana largo de octubre",
      asunto:
        "Tres días en Villa General Belgrano, con la Fiesta de la Cerveza",
      envio: sumarDias(HOY, -72),
      seg: 1,
      aperturas: 0.36,
      clics: 0.05,
    },
    {
      nombre: "Reservá tu verano",
      asunto: "Quedan pocas cabañas para enero",
      envio: sumarDias(HOY, -31),
      seg: 2,
      aperturas: 0.45,
      clics: 0.08,
    },
  ];
  const eventosEmail: Row[] = [];
  const registroContacto: Row[] = [];
  const supresiones: Row[] = [];
  const dadosDeBaja = new Set<string>();
  const campanasFilas: Row[] = [];
  CAMPANAS.forEach((c, ci) => {
    const id = a.uuid();
    const enviado = momento(c.envio, 11);
    let enviados = 0,
      abiertos = 0,
      clics = 0,
      rebotes = 0,
      bajas = 0,
      rechazados = 0;
    for (const h of huespedes) {
      if (!h.email || h.primeraVez > c.envio) continue;
      const clave = `email-${ci}-${h.id}`;
      if (!conEmail.has(h.id)) {
        if (a.chance(0.15)) {
          registroContacto.push({
            ...base,
            guest_id: h.id,
            purpose: "marketing",
            source: `campaña: ${c.nombre}`,
            requested_channels: ["email"],
            decision: "rejected",
            reason: "Sin consentimiento para email",
            dedup_key: clave,
            created_at: enviado,
          });
          rechazados++;
        }
        continue;
      }
      if (dadosDeBaja.has(h.id)) continue;
      const alojado = reservas.some(
        (r) =>
          r.huesped.id === h.id &&
          r.desde <= c.envio &&
          r.hasta > c.envio &&
          r.estado !== "cancelled",
      );
      if (alojado || a.chance(0.06)) {
        registroContacto.push({
          ...base,
          guest_id: h.id,
          purpose: "marketing",
          source: `campaña: ${c.nombre}`,
          requested_channels: ["email"],
          decision: "rejected",
          reason: alojado
            ? "Silencio: tiene una estadía en curso"
            : "Tope semanal: ya recibió un mensaje de marketing esta semana",
          dedup_key: clave,
          created_at: enviado,
        });
        rechazados++;
        continue;
      }
      enviados++;
      const msg = `demo-${id.slice(0, 6)}-${h.id.slice(0, 6)}`;
      eventosEmail.push({
        org_id: ORG,
        campaign_id: id,
        guest_id: h.id,
        message_id: msg,
        kind: "sent",
        at: enviado,
      });
      let resultado = "ignored";
      if (a.chance(0.03)) {
        rebotes++;
        eventosEmail.push({
          org_id: ORG,
          campaign_id: id,
          guest_id: h.id,
          message_id: msg,
          kind: "bounced",
          at: sumarMinutos(enviado, 2),
        });
        supresiones.push({
          org_id: ORG,
          guest_id: h.id,
          channel: "email",
          reason: "bounce",
          at: sumarMinutos(enviado, 2),
        });
        dadosDeBaja.add(h.id);
        resultado = "failed";
      } else {
        eventosEmail.push({
          org_id: ORG,
          campaign_id: id,
          guest_id: h.id,
          message_id: msg,
          kind: "delivered",
          at: sumarMinutos(enviado, 1),
        });
        if (a.chance(c.aperturas)) {
          abiertos++;
          resultado = "opened";
          const abre = sumarMinutos(enviado, a.entre(5, 2880));
          eventosEmail.push({
            org_id: ORG,
            campaign_id: id,
            guest_id: h.id,
            message_id: msg,
            kind: "opened",
            at: abre,
          });
          if (a.chance(c.clics / c.aperturas)) {
            clics++;
            eventosEmail.push({
              org_id: ORG,
              campaign_id: id,
              guest_id: h.id,
              message_id: msg,
              kind: "clicked",
              url: "https://complejosierras.demo.test/reservar",
              at: sumarMinutos(abre, 1),
            });
          }
          if (a.chance(0.012)) {
            bajas++;
            eventosEmail.push({
              org_id: ORG,
              campaign_id: id,
              guest_id: h.id,
              message_id: msg,
              kind: "unsubscribed",
              at: sumarMinutos(abre, 2),
            });
            supresiones.push({
              org_id: ORG,
              guest_id: h.id,
              channel: "email",
              reason: "unsubscribe",
              at: sumarMinutos(abre, 2),
            });
            consentimientos.push({
              org_id: ORG,
              guest_id: h.id,
              kind: "marketing_email",
              granted: false,
              source: "baja_un_clic",
              at: sumarMinutos(abre, 2),
            });
            dadosDeBaja.add(h.id);
          }
        }
      }
      registroContacto.push({
        ...base,
        guest_id: h.id,
        purpose: "marketing",
        source: `campaña: ${c.nombre}`,
        requested_channels: ["email"],
        decision: "sent",
        channel: "email",
        send_at: enviado,
        expected_value_cents: cent(a.entre(2_000, 9_000)),
        cost_micros: 900,
        dedup_key: clave,
        outcome: resultado,
        outcome_at: enviado,
        created_at: enviado,
      });
    }
    campanasFilas.push({
      ...base,
      id,
      name: c.nombre,
      goal: "Llenar fechas",
      segment_id: segmentosDef[c.seg]!.id,
      template_id: plantilla,
      subject: c.asunto,
      preview_text: "Complejo Sierras, Villa General Belgrano",
      status: "sent",
      scheduled_at: enviado,
      sent_at: enviado,
      source: ci === 2 ? "gap_fill" : "manual",
      stats: {
        enviados,
        abiertos,
        clics,
        rebotes,
        bajas,
        rechazados_por_motor: rechazados,
      },
      created_at: sumarMinutos(enviado, -60 * 48),
    });
  });
  // Contactos de relación: aviso antes de llegar por la conversación abierta de WhatsApp.
  for (const r of reservas) {
    if (r.estado === "cancelled" || diasEntre(HOY, r.desde) > 2) continue;
    const dia = sumarDias(r.desde, -2);
    registroContacto.push({
      ...base,
      guest_id: r.huesped.id,
      purpose: "relationship",
      source: "viaje: pre llegada",
      requested_channels: ["whatsapp_session", "whatsapp_template_utility"],
      decision: "sent",
      channel:
        r.canal === "direct_whatsapp"
          ? "whatsapp_session"
          : "whatsapp_template_utility",
      send_at: momento(dia, 11),
      cost_micros: r.canal === "direct_whatsapp" ? 0 : 4500,
      dedup_key: `pre-${r.id}`,
      outcome: a.chance(0.7) ? "replied" : "delivered",
      outcome_at: momento(dia, 12),
      created_at: momento(dia, 11),
    });
  }
  await insertar("consents", consentimientos);
  await insertar("suppressions", supresiones);
  await insertar("email_campaigns", campanasFilas);
  await insertar("email_events", eventosEmail);
  await insertar("contact_log", registroContacto);
  await insertar("contact_policies", [
    {
      ...base,
      silences: { estadia_en_curso: true, dias_despues_de_queja: 30 },
      channel_costs: {
        email_micros: 900,
        whatsapp_marketing_micros: 61000,
        whatsapp_utility_micros: 4500,
      },
      approval_mode: { marketing: "manual" },
    },
  ]);
  await insertar("contact_learning", [
    {
      ...base,
      segment: "familias",
      channel: "email",
      purpose: "marketing",
      alpha: 9,
      beta: 140,
    },
    {
      ...base,
      segment: "parejas",
      channel: "email",
      purpose: "marketing",
      alpha: 6,
      beta: 120,
    },
    {
      ...base,
      segment: "familias",
      channel: "whatsapp_session",
      purpose: "relationship",
      alpha: 60,
      beta: 25,
    },
  ]);
  await insertar("message_templates", [
    {
      ...base,
      name: "pre_llegada",
      category: "utility",
      status: "approved",
      body: "Hola {{1}}! Te esperamos el {{2}} en Complejo Sierras. El ingreso es desde las 14. Cualquier cosa respondé este mensaje.",
    },
    {
      ...base,
      name: "saldo_pendiente",
      category: "utility",
      status: "approved",
      body: "Hola {{1}}, te recordamos que el saldo de tu reserva es {{2}} y se paga al llegar.",
    },
    {
      ...base,
      name: "invitacion_verano",
      category: "marketing",
      status: "approved",
      body: "Hola {{1}}! Abrimos el calendario de verano en Complejo Sierras. Querés que te pase fechas?",
    },
  ]);
  await insertar("journeys", [
    {
      ...base,
      key: "pre_llegada",
      name: "Antes de llegar",
      active: true,
      trigger: { evento: "reservation_confirmed" },
      steps: [
        { dias_antes: 2, canal: "whatsapp_session", plantilla: "pre_llegada" },
      ],
    },
    {
      ...base,
      key: "post_estadia",
      name: "Después de la estadía",
      active: true,
      trigger: { evento: "checked_out" },
      steps: [
        { dias_despues: 1, accion: "encuesta" },
        { dias_despues: 3, accion: "pedir_resena" },
      ],
    },
    {
      ...base,
      key: "seguimiento_cotizacion",
      name: "Seguimiento de cotización",
      active: true,
      trigger: { evento: "quote_sent" },
      steps: [{ horas_despues: 20, canal: "whatsapp_session" }],
    },
  ]);

  // ---------- Pauta en Meta ----------
  const cuenta = a.uuid();
  await insertar("ad_accounts", [
    {
      ...base,
      id: cuenta,
      platform: "meta",
      external_id: "act_demo_1029384756",
      name: "Complejo Sierras (demo)",
      currency: "ARS",
      status: "active",
      connected_at: momento(INICIO, 12),
    },
  ]);
  const campanaIds = META.map(() => a.uuid());
  await insertar(
    "ad_campaigns",
    META.map((c, ci) => ({
      org_id: ORG,
      id: campanaIds[ci],
      ad_account_id: cuenta,
      platform: "meta",
      external_id: `c-${ci}`,
      name: c.campana,
      objective: "OUTCOME_ENGAGEMENT",
      status: "ACTIVE",
    })),
  );
  const conjuntoIds = META.map((c) => c.conjuntos.map(() => a.uuid()));
  await insertar(
    "ad_sets",
    META.flatMap((c, ci) =>
      c.conjuntos.map((s, si) => ({
        org_id: ORG,
        id: conjuntoIds[ci]![si],
        campaign_id: campanaIds[ci],
        external_id: `s-${ci}-${si}`,
        name: s.nombre,
        status: "ACTIVE",
        daily_budget_cents: cent(6_000),
      })),
    ),
  );
  const creativos = anuncios.map(() => a.uuid());
  await insertar(
    "creatives",
    anuncios.map((x, i) => ({
      ...base,
      id: creativos[i],
      name: x.nombre,
      kind: x.video
        ? "video"
        : x.nombre.startsWith("Carrusel")
          ? "carousel"
          : "image",
      hook: x.nombre.split(": ")[1],
      status: "published",
      source: "platform",
      format: x.video
        ? "reel"
        : x.nombre.startsWith("Carrusel")
          ? "carousel"
          : "static",
    })),
  );
  await insertar(
    "ads",
    anuncios.map((x, i) => ({
      org_id: ORG,
      ad_set_id: conjuntoIds[x.ci]![x.si],
      external_id: x.ext,
      name: x.nombre,
      status: "ACTIVE",
      creative_id: creativos[i],
    })),
  );

  const insights: Row[] = [];
  const sumas = new Map<string, Row>();
  const acumular = (nivel: string, ext: string, dia: string, fila: Row) => {
    const clave = `${nivel}|${ext}|${dia}`;
    const s = sumas.get(clave) ?? {
      org_id: ORG,
      ad_account_id: cuenta,
      platform: "meta",
      level: nivel,
      external_id: ext,
      date: dia,
      spend_cents: 0,
      impressions: 0,
      reach: 0,
      clicks: 0,
      outbound_clicks: 0,
      video_3s_views: 0,
      video_thruplays: 0,
      conversations_started: 0,
      platform_conversions: 0,
    };
    for (const c of [
      "spend_cents",
      "impressions",
      "reach",
      "clicks",
      "outbound_clicks",
      "video_3s_views",
      "video_thruplays",
      "conversations_started",
      "platform_conversions",
    ])
      s[c] = (s[c] as number) + (fila[c] as number);
    sumas.set(clave, s);
  };
  anuncios.forEach((x, i) => {
    const cansado = i === 1; // un anuncio con fatiga: frecuencia sube y el CTR baja
    for (let f = x.inicio; f < HOY; f = sumarDias(f, 1)) {
      const edad = diasEntre(x.inicio, f);
      const gasto = a.entre(1_200, 3_200);
      const cpm = a.entre(1_800, 2_900) * (cansado ? 1 + edad / 200 : 1);
      const impresiones = Math.round((gasto / cpm) * 1000);
      const frecuencia = Math.min(
        cansado ? 1.1 + edad / 35 : 1.1 + edad / 120,
        4.5,
      );
      const ctr = cansado
        ? Math.max(0.004, 0.012 - edad / 12000)
        : 0.006 + a.next() * 0.006;
      const salientes = Math.round(impresiones * ctr);
      const conv =
        (ctwaPorAnuncioDia.get(`${x.ext}|${f}`) ?? 0) +
        (a.chance(0.35) ? 1 : 0);
      const fila = {
        org_id: ORG,
        ad_account_id: cuenta,
        platform: "meta",
        level: "ad",
        external_id: x.ext,
        date: f,
        spend_cents: cent(gasto),
        impressions: impresiones,
        reach: Math.round(impresiones / frecuencia),
        frequency: Number(frecuencia.toFixed(3)),
        clicks: Math.round(salientes * 1.6),
        outbound_clicks: salientes,
        video_3s_views: x.video
          ? Math.round(impresiones * (0.22 + a.next() * 0.12))
          : 0,
        video_thruplays: 0,
        conversations_started: conv,
        // Compras que Meta se atribuye: parecidas a las señas, nunca iguales.
        platform_conversions: conv >= 2 ? 1 : 0,
        platform_conversion_value_cents: 0,
      };
      fila.video_thruplays = Math.round(
        fila.video_3s_views * (0.18 + a.next() * 0.12),
      );
      insights.push(fila);
      acumular("adset", `s-${x.ci}-${x.si}`, f, fila);
      acumular("campaign", `c-${x.ci}`, f, fila);
    }
  });
  for (const s of sumas.values()) {
    s.frequency =
      (s.reach as number) > 0
        ? Number(((s.impressions as number) / (s.reach as number)).toFixed(3))
        : 0;
    insights.push(s);
  }
  await insertar("ad_insights_daily", insights);
  await insertar("automation_rules", [
    {
      ...base,
      name: "Avisar si la frecuencia pasa 3",
      scope: { level: "ad" },
      condition: {
        metric: "frequency",
        op: ">",
        value: 3,
        unit: "abs",
        days: 7,
        every_day: false,
      },
      action: "alert",
      mode: "dry_run",
      active: true,
    },
    {
      ...base,
      name: "Pausar anuncio con CPL alto",
      scope: { level: "ad" },
      condition: {
        metric: "cpl_cents",
        op: ">",
        value: cent(9_000),
        unit: "abs",
        days: 7,
        every_day: false,
      },
      action: "pause",
      mode: "dry_run",
      active: true,
    },
  ]);

  // ---------- Satisfacción ----------
  const encuesta = a.uuid();
  const pulso = a.uuid();
  await insertar("surveys", [
    {
      ...base,
      id: encuesta,
      kind: "post_stay",
      questions: [
        {
          id: "nps",
          tipo: "nps",
          texto: "Del 0 al 10, ¿qué tan probable es que nos recomiendes?",
        },
        {
          id: "comentario",
          tipo: "texto",
          texto: "¿Qué fue lo mejor y qué mejorarías?",
        },
      ],
    },
    {
      ...base,
      id: pulso,
      kind: "pulse",
      questions: [
        { id: "llegada", tipo: "escala", texto: "¿Cómo viene la llegada?" },
      ],
    },
  ]);
  const ASPECTOS: Record<
    string,
    { pos: string[]; neg: string[]; pesoNeg: number }
  > = {
    limpieza: {
      pos: ["La cabaña impecable", "Todo muy limpio"],
      neg: ["Había polvo en los placares"],
      pesoNeg: 0.08,
    },
    atencion: {
      pos: [
        "La atención de Marta, un lujo",
        "Respondían al toque por WhatsApp",
      ],
      neg: ["Tardaron en responder un reclamo"],
      pesoNeg: 0.06,
    },
    wifi: {
      pos: ["El wifi anduvo bien"],
      neg: [
        "El wifi se cortaba todo el tiempo",
        "Casi no había señal en la cabaña",
      ],
      pesoNeg: 0.55,
    },
    descanso: {
      pos: ["Las camas muy cómodas", "Dormimos como nunca"],
      neg: ["El colchón de la cama chica está vencido"],
      pesoNeg: 0.15,
    },
    pileta_spa: {
      pos: ["La pileta divina para los chicos"],
      neg: ["La pileta estaba fría"],
      pesoNeg: 0.25,
    },
    ubicacion: {
      pos: ["Cerca del centro pero tranquilo", "La vista a las sierras"],
      neg: ["El camino de tierra con lluvia complicado"],
      pesoNeg: 0.2,
    },
    ruido: {
      pos: ["Silencio total"],
      neg: ["Ruido de la cabaña de al lado de noche"],
      pesoNeg: 0.5,
    },
    precio_calidad: {
      pos: ["Vale lo que cuesta"],
      neg: ["Un poco caro para lo que es"],
      pesoNeg: 0.3,
    },
    desayuno: {
      pos: ["El desayuno serrano, buenísimo"],
      neg: ["Al desayuno le faltaba variedad"],
      pesoNeg: 0.2,
    },
  };
  const respuestas: Row[] = [];
  const comentarios: Row[] = [];
  for (const r of reservas.filter((x) => x.estado === "checked_out")) {
    if (!a.chance(0.55)) continue;
    const nps = a.pesado([
      [10, 34],
      [9, 30],
      [8, 14],
      [7, 9],
      [6, 5],
      [5, 3],
      [4, 2],
      [3, 1],
      [2, 1],
      [0, 1],
    ] as const);
    const rid = a.uuid();
    const cuando = pasado(momento(sumarDias(r.hasta, 1), a.entre(10, 21)));
    respuestas.push({
      ...base,
      id: rid,
      survey_id: encuesta,
      guest_id: r.huesped.id,
      reservation_id: r.id,
      nps,
      score: Math.max(1, Math.round(nps / 2)),
      answers: { nps },
      created_at: cuando,
    });
    const elegidos = new Set<string>();
    for (let j = 0; j < a.entre(1, 3); j++)
      elegidos.add(a.elegir(Object.keys(ASPECTOS)));
    for (const asp of elegidos) {
      const def = ASPECTOS[asp]!;
      const negativo = a.chance(
        nps <= 6 ? 0.85 : def.pesoNeg * (nps >= 9 ? 0.4 : 1),
      );
      comentarios.push({
        ...base,
        guest_id: r.huesped.id,
        reservation_id: r.id,
        unit_id: r.unidad.id,
        source: "survey",
        source_id: rid,
        aspect: asp,
        sentiment: negativo ? a.elegir([-2, -1]) : a.elegir([1, 2]),
        severity: negativo
          ? a.pesado([
              ["low", 5],
              ["medium", 3],
              ["high", 1],
            ] as const)
          : "low",
        quote: negativo ? a.elegir(def.neg) : a.elegir(def.pos),
        journey_stage: "estadia",
        segment: segmentoDe(r),
        created_at: cuando,
      });
    }
  }
  await insertar("survey_responses", respuestas);
  await insertar("feedback_items", comentarios);
  const RESENAS = [
    [
      5,
      "Hermoso lugar, la cabaña impecable y la atención de primera. Volvemos seguro.",
    ],
    [5, "Ideal para ir con chicos, la pileta y el parque son un sueño."],
    [
      4,
      "Muy lindo todo. El wifi anda flojo, pero para desconectar está perfecto.",
    ],
    [5, "La vista a las sierras desde la galería no tiene precio."],
    [3, "Lindo lugar pero escuchábamos todo de la cabaña de al lado."],
    [4, "Muy cómodo y limpio. El camino de tierra con lluvia cuesta un poco."],
    [5, "Fuimos por el aniversario y nos decoraron la cabaña. Un detallazo."],
    [5, "Atención súper rápida por WhatsApp, todo resuelto al toque."],
  ] as const;
  await insertar(
    "reviews",
    Array.from({ length: 40 }, (_, i) => {
      const [rating, texto] = a.elegir(RESENAS);
      const r = a.elegir(reservas.filter((x) => x.estado === "checked_out"));
      const plataforma =
        r.canal === "booking"
          ? "booking"
          : r.canal === "airbnb"
            ? "airbnb"
            : "google";
      const cuando = pasado(
        momento(sumarDias(r.hasta, a.entre(1, 6)), a.entre(10, 22)),
      );
      return {
        ...base,
        platform: plataforma,
        external_id: `demo-review-${i}`,
        rating: plataforma === "booking" ? rating * 2 : rating,
        text: texto,
        author: `${r.huesped.nombre} ${r.huesped.apellido.charAt(0)}.`,
        published_at: cuando,
        response: a.chance(0.6)
          ? `Gracias ${r.huesped.nombre}! Nos alegra que lo hayan disfrutado. Los esperamos de nuevo.`
          : null,
        responded_at: null,
      };
    }),
  );

  // ---------- Operaciones ----------
  const tareas: Row[] = [];
  const limpieza: Row[] = [];
  for (const r of reservas.filter(
    (x) => x.estado !== "cancelled" && Math.abs(diasEntre(HOY, x.hasta)) <= 3,
  )) {
    const hecha = r.hasta < HOY;
    tareas.push({
      ...base,
      type: "housekeeping",
      unit_id: r.unidad.id,
      reservation_id: r.id,
      title: `Limpieza de salida ${r.unidad.nombre}`,
      priority: "normal",
      due_at: momento(r.hasta, 13),
      status: hecha ? "done" : "open",
      origin: "system",
      completed_at: hecha ? momento(r.hasta, 12) : null,
    });
    if (hecha)
      limpieza.push({
        ...base,
        unit_id: r.unidad.id,
        from_status: "dirty",
        to_status: "clean",
        at: momento(r.hasta, 12),
        notes: null,
      });
  }
  tareas.push(
    {
      ...base,
      type: "maintenance",
      unit_id: unidades[5]!.id,
      title: "Revisar termotanque",
      details: "Un huésped avisó que se cortó el agua caliente.",
      priority: "high",
      due_at: momento(HOY, 18),
      status: "in_progress",
      origin: "message",
    },
    {
      ...base,
      type: "maintenance",
      unit_id: unidades[12]!.id,
      title: "Poner repetidor de wifi",
      details: "Varias encuestas marcan mala señal en las cabañas 12 a 14.",
      priority: "normal",
      due_at: momento(sumarDias(HOY, 5), 12),
      status: "open",
      origin: "survey",
    },
    {
      ...base,
      type: "maintenance",
      unit_id: unidades[2]!.id,
      title: "Cambiar colchón cama chica",
      priority: "low",
      due_at: momento(sumarDias(HOY, 10), 12),
      status: "open",
      origin: "staff",
    },
  );
  await insertar("tasks", tareas);
  await insertar("housekeeping_logs", limpieza);

  const conexion = a.uuid();
  await insertar("channel_connections", [
    {
      ...base,
      id: conexion,
      provider: "channex",
      external_property_id: "demo-channex-prop",
      status: "active",
      connected_at: momento(INICIO, 12),
      certified: false,
      last_push_at: AHORA,
      last_pull_at: AHORA,
    },
  ]);
  await insertar("channel_mappings", [
    ...tipos.map((t) => ({
      ...base,
      connection_id: conexion,
      local_kind: "unit_type",
      local_id: t.id,
      external_id: `demo-room-${t.clave}`,
    })),
    // En Channex cada plan cuelga de un tipo: un mapeo del plan por tipo de unidad.
    ...tipos.map((t) => ({
      ...base,
      connection_id: conexion,
      local_kind: "rate_plan",
      local_id: PLAN,
      unit_type_id: t.id,
      external_id: `demo-rate-standard-${t.clave}`,
    })),
  ]);
  await insertar(
    "ari_sync_log",
    Array.from({ length: 48 }, (_, i) => {
      const falla = i === 17 || i === 30;
      return {
        ...base,
        connection_id: conexion,
        kind: i % 12 === 0 ? "push_full" : "push_delta",
        date_from: HOY,
        date_to: sumarDias(HOY, 365),
        items: a.entre(3, 40),
        status: falla ? "failed" : "ok",
        duration_ms: a.entre(300, 2400),
        at: new Date(Date.now() - (48 - i) * 3_600_000).toISOString(),
        response: falla ? { error: "timeout" } : { ok: true },
      };
    }),
  );
  await insertar("integrations", [
    {
      ...base,
      provider: "whatsapp",
      status: "active",
      external_ids: {
        mode: "mock",
        phone_number_id: "simulado-complejo-sierras",
        display_phone: "+54 9 3546 55-0000",
      },
    },
    {
      ...base,
      provider: "instagram",
      status: "active",
      external_ids: {
        mode: "mock",
        ig_account_id: "simulado-ig-complejo-sierras",
      },
    },
    {
      ...base,
      provider: "mercadopago",
      status: "active",
      external_ids: { modo: "prueba" },
    },
    {
      ...base,
      provider: "channex",
      status: "active",
      external_ids: { property_id: "demo-channex-prop" },
    },
  ]);
  await insertar("budgets", [
    { ...base, kind: "ai", monthly_limit_cents: cent(60_000) },
    { ...base, kind: "whatsapp", monthly_limit_cents: cent(40_000) },
  ]);

  // ---------- Costos y personas ----------
  const costos: Row[] = [];
  for (let m = 0; m <= 6; m++) {
    const mes = `${sumarDias(INICIO, m * 30.5).slice(0, 7)}-01`;
    const infl = Math.pow(1.02, m);
    const gastoMeta = insights
      .filter(
        (x) =>
          x.level === "campaign" && String(x.date).startsWith(mes.slice(0, 7)),
      )
      .reduce((s, x) => s + (x.spend_cents as number), 0);
    costos.push(
      {
        ...base,
        category: "payroll",
        name: "Sueldos (3 personas)",
        amount_cents: cent(2_400_000 * infl),
        period_month: mes,
        recurring: true,
      },
      {
        ...base,
        category: "fixed",
        name: "Luz",
        amount_cents: cent(380_000 * infl),
        period_month: mes,
        recurring: true,
      },
      {
        ...base,
        category: "fixed",
        name: "Gas",
        amount_cents: cent(
          (md(mes) >= "06-01" && md(mes) <= "08-31" ? 220_000 : 90_000) * infl,
        ),
        period_month: mes,
        recurring: true,
      },
      {
        ...base,
        category: "services",
        name: "Lavandería",
        amount_cents: cent(300_000 * infl),
        period_month: mes,
        recurring: true,
      },
      {
        ...base,
        category: "variable",
        name: "Amenities y limpieza",
        amount_cents: cent(150_000 * infl),
        period_month: mes,
        recurring: true,
      },
      {
        ...base,
        category: "marketing",
        name: "Full House (servicio)",
        amount_cents: cent(450_000),
        period_month: mes,
        recurring: true,
      },
    );
    if (gastoMeta > 0)
      costos.push({
        ...base,
        category: "marketing",
        name: "Pauta en Meta",
        amount_cents: gastoMeta,
        period_month: mes,
        recurring: false,
      });
  }
  await insertar("costs", costos);
  await insertar("personas", [
    {
      ...base,
      name: "Familias cordobesas de verano",
      description:
        "Familias de Córdoba capital con chicos de 4 a 12, buscan pileta y parrilla, reservan con 3 a 6 semanas.",
      size: 140,
      avg_value_cents: cent(620_000),
      traits: { origen: "Córdoba", estadia: "4 a 7 noches" },
      best_offers: ["Desayuno serrano", "Kit de asado listo"],
    },
    {
      ...base,
      name: "Parejas en escapada",
      description:
        "Parejas de 28 a 45 que buscan fin de semana largo con hogar y vino.",
      size: 95,
      avg_value_cents: cent(260_000),
      traits: { origen: "Córdoba y Rosario", estadia: "2 a 3 noches" },
      best_offers: ["Decoración de aniversario", "Tabla de fiambres y malbec"],
    },
    {
      ...base,
      name: "Grupos de amigos de Buenos Aires",
      description:
        "Grupos de 4 a 6 que vienen por la Fiesta de la Cerveza o fines de semana largos.",
      size: 45,
      avg_value_cents: cent(480_000),
      traits: { origen: "Buenos Aires", estadia: "3 a 4 noches" },
      best_offers: ["Kit de asado listo", "Cabalgata en La Cumbrecita"],
    },
  ]);

  await insertar("events", eventos);

  // ---------- KPI diarios ----------
  const { data: filasKpi, error: errKpi } = await db.rpc("refresh_kpi_daily", {
    p_property_id: PROP,
    p_from: INICIO,
    p_to: FIN,
  });
  if (errKpi) throw new Error(`refresh_kpi_daily: ${errKpi.message}`);
  conteo.kpi_daily = filasKpi ?? 0;

  // Día 6: seguimientos de cotizaciones y datos para "Plata en la mesa".
  console.log("Seguimientos demo:", await cargarSeguimientosDemo(db, PROP));
  await resumen();
}

async function resumen() {
  const { data } = await db
    .from("kpi_daily")
    .select("date, units_available, units_sold, room_revenue_cents")
    .eq("property_id", PROP)
    .order("date");
  const meses = new Map<
    string,
    { disp: number; vend: number; ingreso: number }
  >();
  for (const d of data ?? []) {
    const m = d.date.slice(0, 7);
    const x = meses.get(m) ?? { disp: 0, vend: 0, ingreso: 0 };
    x.disp += d.units_available;
    x.vend += d.units_sold;
    x.ingreso += d.room_revenue_cents;
    meses.set(m, x);
  }
  console.log("\nMes      Ocupación   ADR          RevPAR");
  for (const [m, x] of meses) {
    const adr = x.vend ? x.ingreso / x.vend / 100 : 0;
    const revpar = x.disp ? x.ingreso / x.disp / 100 : 0;
    console.log(
      `${m}  ${((x.vend / Math.max(x.disp, 1)) * 100).toFixed(0).padStart(5)}%   ${pesos(adr).padEnd(12)} ${pesos(revpar)}`,
    );
  }
  console.log("\nFilas cargadas:");
  for (const [t, c] of Object.entries(conteo).sort())
    console.log(`  ${t.padEnd(22)} ${c}`);
  console.log("\nListo: demo cargada con is_demo = true.");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
