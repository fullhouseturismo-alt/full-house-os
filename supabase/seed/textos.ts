// Nombres y conversaciones de la demo, en castellano rioplatense. Armadas con plantillas,
// sin gastar IA. Evitan el vocabulario prohibido de docs/MARCA-UI.md.
import type { Azar } from "./azar";

export const NOMBRES = [
  "Lucía",
  "Martina",
  "Sofía",
  "Valentina",
  "Camila",
  "Florencia",
  "Agustina",
  "Julieta",
  "Carolina",
  "Paula",
  "Romina",
  "Natalia",
  "Belén",
  "Micaela",
  "Daniela",
  "Gabriela",
  "Laura",
  "Silvina",
  "Mariana",
  "Victoria",
  "Juan",
  "Martín",
  "Santiago",
  "Matías",
  "Nicolás",
  "Federico",
  "Pablo",
  "Diego",
  "Facundo",
  "Gonzalo",
  "Lucas",
  "Tomás",
  "Sebastián",
  "Ezequiel",
  "Leandro",
  "Hernán",
  "Mariano",
  "Andrés",
  "Ignacio",
  "Rodrigo",
] as const;

export const APELLIDOS = [
  "González",
  "Rodríguez",
  "Gómez",
  "Fernández",
  "López",
  "Díaz",
  "Martínez",
  "Pérez",
  "García",
  "Sánchez",
  "Romero",
  "Sosa",
  "Álvarez",
  "Torres",
  "Ruiz",
  "Ramírez",
  "Flores",
  "Acosta",
  "Benítez",
  "Medina",
  "Herrera",
  "Suárez",
  "Aguirre",
  "Giménez",
  "Gutiérrez",
  "Pereyra",
  "Molina",
  "Castro",
  "Ortiz",
  "Silva",
  "Ferreyra",
  "Luna",
  "Ríos",
  "Bustos",
  "Vera",
  "Ledesma",
  "Ponce",
  "Moreno",
  "Funes",
  "Quiroga",
] as const;

/** Ciudades de origen con peso: la mayoría viene de Córdoba capital, Buenos Aires y Rosario. */
export const ORIGENES = [
  ["Córdoba", 30],
  ["Buenos Aires", 22],
  ["Rosario", 12],
  ["Santa Fe", 5],
  ["Mendoza", 4],
  ["Tucumán", 4],
  ["Río Cuarto", 5],
  ["La Plata", 4],
  ["Mar del Plata", 3],
  ["Villa María", 4],
  ["San Luis", 2],
  ["Neuquén", 2],
  ["Montevideo", 2],
  ["Santiago de Chile", 1],
] as const;

export type Linea = {
  dir: "in" | "out";
  quien: "guest" | "ai" | "human" | "system";
  texto: string;
};

export type Contexto = {
  nombre: string;
  personas: number;
  chicos: number;
  desde: string;
  hasta: string;
  noches: number;
  tipo: string;
  total: string;
  sena: string;
  alternativa?: string;
};

const SALUDOS = [
  "Hola!",
  "Hola, buenas tardes.",
  "Buenas!",
  "Hola, cómo va?",
  "Buen día.",
  "Hola, buenas noches.",
];
const FECHAS = (c: Contexto) => `del ${c.desde} al ${c.hasta}`;
const GRUPO = (c: Contexto) =>
  c.chicos > 0
    ? `${c.personas - c.chicos} adultos y ${c.chicos} ${c.chicos === 1 ? "nene" : "chicos"}`
    : `${c.personas} personas`;

function consulta(a: Azar, c: Contexto): Linea[] {
  const pedido = a.elegir([
    `${a.elegir(SALUDOS)} Quería saber si tienen disponibilidad ${FECHAS(c)} para ${GRUPO(c)}`,
    `${a.elegir(SALUDOS)} Vi el anuncio. Tienen lugar ${FECHAS(c)}? Seríamos ${GRUPO(c)}`,
    `${a.elegir(SALUDOS)} Precio para ${GRUPO(c)}, ${FECHAS(c)}?`,
    `${a.elegir(SALUDOS)} Estamos buscando cabaña ${FECHAS(c)}, somos ${GRUPO(c)}. Qué tienen?`,
  ]);
  return [
    { dir: "in", quien: "guest", texto: pedido },
    {
      dir: "out",
      quien: "ai",
      texto: `Hola ${c.nombre}! Gracias por escribirnos. ${FECHAS(c).replace("del", "Del")} tengo libre la ${c.tipo}, que es ideal para ${GRUPO(c)}: cocina equipada, parrilla propia y vista a las sierras.`,
    },
    {
      dir: "out",
      quien: "ai",
      texto: `Son ${c.noches} noches y el total queda en ${c.total}. Para reservar se deja una seña de ${c.sena} y el resto se paga al llegar. Querés que te la reserve?`,
    },
  ];
}

const PREGUNTAS: readonly (readonly [string, string])[] = [
  [
    "Se puede ir con perro?",
    "Sí, aceptamos mascotas chicas y medianas. Solo te pedimos que no suban a las camas.",
  ],
  [
    "La pileta está abierta?",
    "La pileta funciona de noviembre a marzo, de 10 a 20. En invierno está cerrada.",
  ],
  [
    "Tienen wifi?",
    "Sí, hay wifi en todas las cabañas. Anda bien para videollamadas.",
  ],
  [
    "A qué distancia queda del centro?",
    "Estamos a 2 km del centro, unos 5 minutos en auto. Caminando son 25 minutos por la costanera.",
  ],
  [
    "Incluye ropa blanca?",
    "Sí, tenés sábanas y toallas. Si traés mascota te pedimos que traigas su mantita.",
  ],
  [
    "El camino es de tierra?",
    "Los últimos 300 metros son de tierra pero en buen estado, entra cualquier auto.",
  ],
  [
    "A qué hora es el check-in?",
    "El ingreso es desde las 14 y la salida hasta las 10. Si necesitás otro horario avisame y lo vemos.",
  ],
  [
    "Tienen cuna?",
    "Sí, tenemos cuna y silla alta sin cargo. Te las dejo armadas en la cabaña.",
  ],
];

function pregunta(a: Azar): Linea[] {
  const [q, r] = a.elegir(PREGUNTAS);
  return [
    { dir: "in", quien: "guest", texto: q },
    { dir: "out", quien: "ai", texto: r },
  ];
}

/** Conversación que termina en reserva con seña pagada. */
export function guionGanada(
  a: Azar,
  c: Contexto,
  medio: "mercadopago" | "transfer",
): Linea[] {
  const lineas = [...consulta(a, c)];
  if (a.chance(0.5)) lineas.push(...pregunta(a));
  lineas.push({
    dir: "in",
    quien: "guest",
    texto: a.elegir([
      "Dale, la reservamos!",
      "Perfecto, cómo hago para señar?",
      "Sí, reservala porfa",
    ]),
  });
  if (medio === "mercadopago") {
    lineas.push(
      {
        dir: "out",
        quien: "ai",
        texto: `Genial! Te paso el link de Mercado Pago para la seña de ${c.sena}. Queda reservada apenas se acredite.`,
      },
      { dir: "out", quien: "system", texto: "Link de pago enviado" },
      {
        dir: "in",
        quien: "guest",
        texto: a.elegir(["Listo, ya pagué", "Ahí está, pagado", "Hecho!"]),
      },
    );
  } else {
    lineas.push(
      {
        dir: "out",
        quien: "ai",
        texto: `Genial! Te paso los datos para transferir la seña de ${c.sena}. Cuando la hagas mandame el comprobante por acá.`,
      },
      { dir: "in", quien: "guest", texto: "Ahí va el comprobante" },
      {
        dir: "out",
        quien: "human",
        texto: "Recibido, gracias! Ya lo confirmamos con el banco.",
      },
    );
  }
  lineas.push({
    dir: "out",
    quien: "ai",
    texto: `Listo ${c.nombre}, la reserva quedó confirmada ${FECHAS(c)} en la ${c.tipo}. Unos días antes te escribo con cómo llegar. Cualquier cosa me escribís por acá.`,
  });
  if (a.chance(0.6))
    lineas.push({
      dir: "in",
      quien: "guest",
      texto: a.elegir(["Gracias!!", "Buenísimo, nos vemos", "Mil gracias 🙌"]),
    });
  return lineas;
}

export const MOTIVOS_PERDIDA = [
  ["No respondió después de la cotización", 34],
  ["Le pareció caro para su presupuesto", 22],
  ["Sin lugar en sus fechas", 16],
  ["Eligió otro alojamiento", 14],
  ["Cambió de planes", 10],
  ["Buscaba otra zona", 4],
] as const;

/** Conversación que no termina en reserva, según el motivo. */
export function guionPerdida(a: Azar, c: Contexto, motivo: string): Linea[] {
  if (motivo === "Sin lugar en sus fechas") {
    return [
      {
        dir: "in",
        quien: "guest",
        texto: `${a.elegir(SALUDOS)} Tienen algo ${FECHAS(c)} para ${GRUPO(c)}?`,
      },
      {
        dir: "out",
        quien: "ai",
        texto: `Hola ${c.nombre}! Para esas fechas ya no me queda lugar. La fecha más cercana que tengo libre es ${c.alternativa ?? "el fin de semana siguiente"}. Te sirve?`,
      },
      {
        dir: "in",
        quien: "guest",
        texto: a.elegir([
          "Uh, no podemos otra fecha. Gracias igual",
          "No, justo esas fechas teníamos libres. Gracias!",
        ]),
      },
      {
        dir: "out",
        quien: "ai",
        texto:
          "Entiendo. Si se libera algo te aviso por acá. Que tengas buena semana!",
      },
    ];
  }
  const lineas = [...consulta(a, c)];
  if (a.chance(0.4)) lineas.push(...pregunta(a));
  if (motivo === "No respondió después de la cotización") {
    lineas.push({
      dir: "out",
      quien: "ai",
      texto: `Hola ${c.nombre}, te escribo por la cabaña ${FECHAS(c)}. Te la sigo guardando hasta mañana, después se libera. Avisame cualquier cosa.`,
    });
    return lineas;
  }
  const cierre: Record<string, string> = {
    "Le pareció caro para su presupuesto":
      "Uh, se nos va un poco del presupuesto. Gracias igual",
    "Eligió otro alojamiento":
      "Gracias! Al final reservamos en otro lado que estaba más cerca del río",
    "Cambió de planes":
      "Te aviso que al final no vamos a poder viajar. Gracias por la info!",
    "Buscaba otra zona":
      "Ah, buscábamos algo más cerca de Carlos Paz. Gracias!",
  };
  lineas.push({
    dir: "in",
    quien: "guest",
    texto: cierre[motivo] ?? "Gracias, lo vemos y te aviso",
  });
  if (motivo === "Le pareció caro para su presupuesto") {
    lineas.push({
      dir: "out",
      quien: "ai",
      texto:
        "Te entiendo. Si te sirve, de domingo a jueves la cabaña queda con desayuno serrano incluido sin costo extra. Si se acomodan las fechas, avisame.",
    });
  } else {
    lineas.push({
      dir: "out",
      quien: "ai",
      texto:
        "Gracias por avisar! Cuando quieras volver a las sierras, acá estamos.",
    });
  }
  return lineas;
}

/** Conversación de un huésped con reserva de OTA o ya alojado. */
export function guionHuesped(a: Azar, c: Contexto): Linea[] {
  return a.elegir([
    [
      {
        dir: "in",
        quien: "guest",
        texto: `Hola, tengo reserva por Booking ${FECHAS(c)}. A qué hora podemos llegar?`,
      },
      {
        dir: "out",
        quien: "ai",
        texto: `Hola ${c.nombre}! El ingreso es desde las 14. Si llegan más tarde no hay problema, avisame la hora así te espera alguien.`,
      },
      { dir: "in", quien: "guest", texto: "Llegamos tipo 19. Gracias!" },
      { dir: "out", quien: "ai", texto: "Perfecto, lo anoto. Buen viaje!" },
    ],
    [
      {
        dir: "in",
        quien: "guest",
        texto: "Hola, se cortó el agua caliente en la cabaña 6",
      },
      {
        dir: "out",
        quien: "human",
        texto:
          "Hola! Ya va Raúl a revisar el termotanque, en 10 minutos está ahí.",
      },
      { dir: "in", quien: "guest", texto: "Ya anda, gracias!" },
    ],
    [
      {
        dir: "in",
        quien: "guest",
        texto: "Buenas! Se puede pedir la tabla de fiambres para esta noche?",
      },
      {
        dir: "out",
        quien: "ai",
        texto:
          "Sí! Te la llevamos a las 20 con una botella de malbec. Se carga a tu cuenta. Te la confirmo?",
      },
      { dir: "in", quien: "guest", texto: "Dale" },
      {
        dir: "out",
        quien: "ai",
        texto: "Listo, a las 20 la tenés en la cabaña.",
      },
    ],
    [
      {
        dir: "in",
        quien: "guest",
        texto: "Hola, nos olvidamos un cargador en la cabaña 3",
      },
      {
        dir: "out",
        quien: "human",
        texto:
          "Hola! Sí, lo encontró la chica de limpieza. Te lo guardamos o te lo mandamos por encomienda?",
      },
      { dir: "in", quien: "guest", texto: "Guardalo, volvemos en marzo jaja" },
    ],
  ] as Linea[][]);
}
