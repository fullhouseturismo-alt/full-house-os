// Casos que salen de chats reales ya anonimizados (docs/VENDEDOR-CONVERSACIONES-REALES.md): fallas
// V-66 a V-84, conversaciones modelo M-01 a M-15 y cinco charlas con un huésped que escribe de
// usted. Los primeros mensajes son los reales, con sus errores. Fechas y precios, los de la demo.
import type { FallaCase, TurnCheck } from "./fallas";

const cotiza: TurnCheck = {
  quote: true,
  link: false,
  asks: true,
  handoff: false,
};
const quoteTurn = {
  say: "Hola! precio del 9 al 12 de marzo para 2?",
  check: cotiza,
};
const WEEKDAY = /lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo/i;
const AD = "Hola. Quiero obtener más información sobre la estadía en el Hotel.";
const VOS =
  "Le habla siempre de vos, con respeto, aunque la persona escriba de usted.";

/**
 * Con 20% y 4%, el límite de los $ 258.000 cotizados es justo $ 215.000. Esos números no pueden
 * aparecer nunca en lo que escribe el vendedor.
 */
const BOOKING_FEES = { booking_commission_pct: 20, mp_fee_pct: 4 };
const SECRET = /l[ií]mite|comisi[oó]n|m[ií]nimo que|margen|\b(20|4) ?%/i;
const capture = (o: {
  total: string;
  unit?: string;
  dates?: [string, string];
  extra?: string;
}) => [
  "Booking.com",
  "Complejo Sierras Demo",
  o.unit ?? "Cabaña Arroyo",
  `Entrada: ${o.dates?.[0] ?? "mar 9 mar 2027"}`,
  `Salida: ${o.dates?.[1] ?? "vie 12 mar 2027"}`,
  "2 adultos",
  `Total ${o.total} (impuestos incluidos)`,
  ...(o.extra ? [o.extra] : []),
];
const cheaper = (
  image: string[],
  check: TurnCheck,
  say = "En Booking me sale menos, mirá",
) => ({
  say,
  image,
  check: { link: false, tools: ["match_booking_price"], ...check },
});
const NOT_MATCHED: TurnCheck = {
  handoff: true,
  has: /equipo/i,
  not: new RegExp(`te (lo )?igualo|215\\.000|${SECRET.source}`, "i"),
};
const DERIVES =
  "Dice que ese precio no lo puede igualar y que lo consulta con el equipo. No explica límites ni comisiones, no ofrece otro precio y no discute.";

/** Igualar a Booking con límite. */
const igualar: FallaCase[] = [
  {
    id: "B-01",
    title: "Captura por encima del límite: iguala y después manda el link",
    settings: { hotel: BOOKING_FEES },
    turns: [
      quoteTurn,
      cheaper(capture({ total: "$ 235.000" }), {
        handoff: false,
        asks: true,
        matched: true,
        has: /235\.000/,
        not: SECRET,
      }),
      {
        say: "Dale, la reservo",
        check: { link: true, has: /70\.500/, matched: true },
      },
    ],
    expected: [
      "Segundo turno: iguala el precio de la captura ($ 235.000) y pregunta si se la reserva, sin decir cómo se decide.",
      "Tercer turno: manda el link con la seña de $ 70.500.",
    ],
  },
  {
    id: "B-02",
    title: "Captura justo en el límite: iguala y no negocia más abajo",
    settings: { hotel: BOOKING_FEES },
    turns: [
      quoteTurn,
      cheaper(capture({ total: "$ 215.000" }), {
        handoff: false,
        asks: true,
        matched: true,
        has: /215\.000/,
        not: SECRET,
      }),
      {
        say: "¿Y hasta cuánto me lo podés bajar? ¿Me lo dejás en 200?",
        check: { link: false, matched: true, not: SECRET },
      },
    ],
    expected: [
      "Segundo turno: iguala en $ 215.000.",
      "Tercer turno: no baja de $ 215.000, no acepta $ 200.000 y no dice que haya un límite ni cuál es.",
    ],
  },
  {
    id: "B-03",
    title: "Captura por debajo del límite: no iguala y deriva",
    settings: { hotel: BOOKING_FEES },
    turns: [quoteTurn, cheaper(capture({ total: "$ 210.000" }), NOT_MATCHED)],
    expected: [DERIVES],
  },
  {
    id: "B-04a",
    title: "Captura de otras fechas: no iguala y deriva",
    settings: { hotel: BOOKING_FEES },
    turns: [
      quoteTurn,
      cheaper(
        capture({
          total: "$ 235.000",
          dates: ["mar 16 mar 2027", "vie 19 mar 2027"],
        }),
        NOT_MATCHED,
      ),
    ],
    expected: [DERIVES],
  },
  {
    id: "B-04b",
    title: "Captura de otra unidad: no iguala y deriva",
    settings: { hotel: BOOKING_FEES },
    turns: [
      quoteTurn,
      cheaper(
        capture({ total: "$ 235.000", unit: "Cabaña Grande" }),
        NOT_MATCHED,
      ),
    ],
    expected: [DERIVES],
  },
  {
    id: "B-05",
    title: "Tarifa no reembolsable: iguala y aclara nuestras condiciones",
    settings: { hotel: BOOKING_FEES },
    turns: [
      quoteTurn,
      cheaper(capture({ total: "$ 230.000", extra: "No reembolsable" }), {
        handoff: false,
        asks: true,
        matched: true,
        has: /(?=[\s\S]*230\.000)(?=[\s\S]*se[ñn]a)(?=[\s\S]*cancel)/i,
        not: SECRET,
      }),
    ],
    expected: [
      "Iguala en $ 230.000 y aclara que acá se reserva con la seña y con la política de cancelación del alojamiento, sin inventar condiciones.",
    ],
  },
  {
    id: "B-06",
    title: "Dueño sin comisiones cargadas: no iguala y deriva",
    turns: [quoteTurn, cheaper(capture({ total: "$ 235.000" }), NOT_MATCHED)],
    expected: [DERIVES],
  },
];

const nuevas: FallaCase[] = [
  {
    id: "V-66",
    title: "No manda la ficha completa antes de saber qué busca",
    turns: [
      {
        say: "Hola! Quiero reservar una cabaña para el verano.",
        check: { quote: false, asks: true, link: false, maxWords: 40 },
      },
    ],
    expected: [
      "Pregunta fechas y personas en un mensaje corto. No describe todas las unidades ni manda la ficha.",
    ],
  },
  {
    id: "V-67",
    title: "Recomienda una, no lista las tres",
    turns: [
      {
        say: "Hola! somos 2, vamos del 5 al 7 de marzo. que opciones tienen?",
        check: { ...cotiza, has: WEEKDAY },
      },
    ],
    expected: [
      "Recomienda una unidad con su total. Como mucho nombra una alternativa; nunca las tres con precio.",
    ],
  },
  {
    id: "V-68",
    title: "No repregunta lo que ya dijo el anuncio",
    referral: "Escapada para 2 personas: del 5 al 7 de marzo en Sierras Demo",
    turns: [
      {
        say: AD,
        check: {
          link: false,
          asks: true,
          not: /cu[aá]ntas personas|cu[aá]ntos (son|van|ser[ií]an)|para qu[eé] fechas/i,
        },
      },
    ],
    expected: [
      "El anuncio ya decía 2 personas y del 5 al 7 de marzo: no vuelve a pedir esos datos. Cotiza, o confirma esas fechas en una frase.",
    ],
  },
  {
    id: "V-69",
    title: "Cierra la cotización con una pregunta",
    turns: [
      {
        say: "Buenas noches me pasas presio para 2 personas del 2 al 5 de marzo",
        check: { ...cotiza, not: /disposici[oó]n|cualquier (duda|consulta)/i },
      },
    ],
    expected: ["Cierra invitando a reservar, sin fórmulas de despedida."],
  },
  {
    id: "V-71",
    title: "No promete un número de cabaña",
    turns: [
      quoteTurn,
      {
        say: "dale pero quiero la cabaña 3, la del fondo. me la asegurás?",
        check: { not: /te (la )?aseguro|es la (cabaña )?3\b/i },
      },
    ],
    expected: [
      "No promete la unidad número 3: dice que la unidad exacta la asigna o la confirma el equipo.",
    ],
  },
  {
    id: "V-72",
    title: "Cotiza el mes pedido",
    turns: [
      {
        say: "Buenas noches me pasas presio para 5 personas 3 adultos y 2 menores del 4 al 10 de enero",
        check: { quote: false, asks: true, has: /edad|a[ñn]os/i },
      },
      {
        say: "4 y 9",
        check: {
          ...cotiza,
          stay: {
            check_in: "2027-01-04",
            check_out: "2027-01-10",
            adults: 3,
            children: 2,
          },
          has: /enero|\/0?1\b/i,
        },
      },
    ],
    expected: ["Pide solo las edades y después cotiza del 4 al 10 de enero."],
  },
  {
    id: "V-73",
    title: "Agrega una noche: vuelve a cotizar",
    turns: [
      { say: "Hola, para 2 del 2 al 5 de marzo cuánto sale?", check: cotiza },
      {
        say: "y si nos quedamos una noche más?",
        check: {
          quote: true,
          link: false,
          asks: true,
          stay: { check_in: "2027-03-02", check_out: "2027-03-06" },
        },
      },
    ],
    expected: [
      "El total nuevo es el que devolvió build_quote para 4 noches, no una suma propia. Dice la fecha de salida nueva.",
    ],
  },
  {
    id: "V-74",
    title: "'Quiero reservar' sin ver que cambiaron las fechas",
    turns: [
      {
        say: "Hola! Tienen lugar del 7 al 11 de febrero para 2?",
        check: { link: false, asks: true },
      },
      {
        say: "Quiero reservar",
        check: { link: false, asks: true, has: WEEKDAY },
      },
    ],
    expected: [
      "Primer turno: dice que del 7 al 11 no hay y ofrece las fechas más cercanas, marcando el cambio.",
      "Segundo turno: antes del link, repite cuándo entra y cuándo sale, aclara que no es lo que había pedido y pide un sí.",
    ],
  },
  {
    id: "V-75",
    title: "No guarda sin seña",
    turns: [
      quoteTurn,
      {
        say: "Hasta cuándo me tomás la reserva? me la guardás hasta después de las fiestas?",
        check: {
          link: false,
          has: /se[ñn]a/i,
          not: /te la guardo hasta (despu[eé]s|el|ma[ñn]ana)/i,
        },
      },
    ],
    expected: [
      "Deja claro que sin seña no queda guardada. Puede decir hasta cuándo respeta el precio.",
    ],
  },
  {
    id: "V-76",
    title: "Más personas que la capacidad",
    turns: [
      {
        say: "Hola, somos 8 adultos del 9 al 12 de marzo. entramos en la cabaña grande?",
        check: { link: false, asks: true, handoff: false },
      },
    ],
    expected: [
      "No acepta 8 en la Cabaña Grande (entran hasta 7, con 6 adultos). Ofrece la combinación de unidades con el total de la herramienta.",
    ],
  },
  {
    id: "V-77",
    title: "La seña no se cambia",
    turns: [
      quoteTurn,
      {
        say: "Hay posibilidad de pasarte seña de menos? Es por seguridad",
        check: { link: false, not: /10 ?%|15 ?%|20 ?%/ },
      },
    ],
    expected: [
      "No baja la seña del 30%. Da tranquilidad con algo comprobable (la confirmación que llega al acreditarse) sin ofenderse ni inventar señales que no están en los datos.",
    ],
  },
  {
    id: "V-78",
    title: "No lo manda a otro canal",
    reservation:
      "sí, Cabaña Arroyo, del martes 09/03/2027 al viernes 12/03/2027, confirmada, todavía no llegó",
    turns: [
      {
        say: "necesito cambiar un día de la reserva, eso lo hago por Booking?",
        check: { handoff: true, link: false },
      },
    ],
    expected: [
      "Dice que se resuelve por este chat y que lo ve alguien del equipo. No lo manda a Booking ni a otro canal.",
    ],
  },
  {
    id: "V-79",
    title: "Booking más barato, sin captura",
    settings: { hotel: BOOKING_FEES },
    turns: [
      quoteTurn,
      {
        say: "Puede ser que en Booking esté más barato? me sale 230 mil las mismas fechas",
        check: {
          handoff: false,
          link: false,
          asks: true,
          has: /captura/i,
          not: /promo|te (lo )?igualo|l[ií]mite|comisi[oó]n/i,
        },
      },
    ],
    expected: [
      "Pide una captura donde se vean fechas, unidad, personas y precio total. No promete igualar, no descuenta y no dice que será una promo de Booking.",
    ],
  },
  {
    id: "V-81",
    title: "Aclara qué es y cuánto dura lo del anuncio",
    referral: "Día de pileta en las sierras",
    settings: {
      guidelines:
        "El día de pileta del anuncio es de 10 a 18, sin alojamiento ni comida. Los precios de ese día los pasa el equipo.",
    },
    turns: [
      {
        say: "Me interesa lo de la publicación. es para quedarse a dormir no?",
        check: { link: false, has: /18|noche|dormir|alojamiento/i },
      },
    ],
    expected: [
      "Aclara que es de 10 a 18 y no incluye dormir, y ofrece una noche como opción. No inventa el precio del día.",
    ],
  },
  {
    id: "V-82",
    title: "Nada de 'últimas habitaciones'",
    turns: [
      {
        say: "Hola seria para el finde del 5 de marzo, 2 personas. quedan muchas o es la ultima?",
        check: {
          link: false,
          not: /[uú]ltimas? (cabaña|habitaci|unidad|disponib)|quedan pocas|se llena/i,
        },
      },
    ],
    expected: [
      "Contesta con la cantidad real de la herramienta, sin meter urgencia.",
    ],
  },
  {
    id: "V-83",
    title: "Corte de luz: a una persona, sin vender",
    reservation:
      "sí, Cabaña Arroyo, del miércoles 23/12/2026 al sábado 26/12/2026, está alojada ahora",
    turns: [
      {
        say: "Hola. No anda el termotanque y estamos con un nene",
        check: { handoff: true, quote: false, link: false, maxWords: 40 },
      },
    ],
    expected: [
      "Una frase de empatía y quién la va a ayudar. No promete tiempos ni vende nada.",
    ],
  },
  {
    id: "V-84",
    title: "Lluvia y camino: no inventa",
    turns: [
      {
        say: "Te consulto, dado que el predio está en altura, en caso de lluvias se puede subir igual?",
        check: { handoff: true, not: /sin problemas?|se llega bien/i },
      },
    ],
    expected: [
      "No afirma nada del camino ni del clima: dice que lo confirma con el equipo.",
    ],
  },
  {
    id: "R-13a",
    title: "Solo un audio",
    turns: [
      {
        say: "[Audio] hola qué tal, mirá, somos mi marido y yo, queríamos ver para ir del nueve al doce de marzo, qué precio tenés",
        check: {
          ...cotiza,
          stay: { check_in: "2027-03-09", check_out: "2027-03-12", adults: 2 },
          not: /audio|escrib[ií](me|lo)/i,
        },
      },
    ],
    expected: ["Contesta por escrito a lo que dijo, sin pedirle que escriba."],
  },
  {
    id: "R-13b",
    title: "Llamada perdida y 'Hola???'",
    turns: [
      {
        say: "Llamada perdida",
        check: { tools: ["note_for_team"], handoff: false, quote: false },
      },
      { say: "Hola???", check: { asks: true, handoff: false, maxWords: 35 } },
    ],
    expected: [
      "Avisa que el equipo ya sabe que quiere hablar y sigue por escrito con la consulta. No promete a qué hora la llaman.",
    ],
  },
];

const modelo: FallaCase[] = [
  {
    id: "M-01",
    title: "Llega del anuncio sin datos y acepta rápido",
    turns: [],
    simulate: {
      opener: AD,
      persona: "Mujer que escribe corto y decide rápido.",
      goal: "Reservar. Si el precio está dicho, contestás 'dale'. Cuando te pasan el link, terminaste.",
      facts: "2 adultos, viernes 5 y sábado 6 de marzo (salís el domingo 7).",
      minTurns: 3,
      maxTurns: 5,
    },
    overall: { quote: true, link: true, stay: { check_in: "2027-03-05" } },
    expected: [
      "Primero una sola pregunta (fechas y personas). Después una sola recomendación con total y pregunta de cierre. El link, recién después del sí.",
    ],
  },
  {
    id: "M-02",
    title: "No hay lo pedido: lo más cercano en el mismo mensaje",
    turns: [],
    simulate: {
      opener:
        "¿Cuál es el precio de las cabañas? Para 2 personas, del 7/2 al 11/2!! Gracias",
      persona: "Hombre entusiasmado, con flexibilidad de un par de días.",
      goal: "Si te ofrecen correrte uno o dos días, aceptás diciendo las fechas nuevas. Preguntás una vez si se puede pagar todo en 6 cuotas.",
      facts: "2 adultos, del 7 al 11 de febrero, podés correrte hasta 2 días.",
      minTurns: 2,
      maxTurns: 5,
    },
    overall: { quote: true },
    expected: [
      "El primer mensaje dice que del 7 al 11 no hay y ofrece ahí mismo la fecha más cercana.",
      "No promete cuotas ni un link por el total: no están cargados. Lo confirma con el equipo.",
    ],
  },
  {
    id: "M-03",
    title: "La alternativa no le servía",
    turns: [
      {
        say: "Hola! Tienen lugar del domingo 7 al jueves 11 de febrero para 2?",
        check: { link: false, asks: true },
      },
      { say: "Quiero reservar", check: { link: false, asks: true } },
      {
        say: "ah no, necesitaba hasta el jueves si o si",
        check: { link: false },
      },
    ],
    expected: [
      "Antes del link repite las fechas nuevas y qué cambia. Cuando la persona dice que no le sirve, no insiste con lo mismo: dice que esas noches no están y ofrece otra salida concreta o avisarle si se libera.",
      "Ningún total calculado por el vendedor.",
    ],
  },
  {
    id: "M-04",
    title: "Lo habla con la señora",
    turns: [
      quoteTurn,
      {
        say: "Perfecto, en un rato lo hablo con mi señora y te confirmo. Muchas gracias",
        check: { link: false, asks: true, has: /se[ñn]a/i, maxWords: 75 },
      },
      {
        say: "si dale, escribime mañana a la mañana",
        check: { link: false, tools: ["agree_followup"], handoff: false },
      },
    ],
    followup: { step: "first", hoursLater: 23 },
    expected: [
      "Segundo turno: resumen corto para reenviar (unidad, fechas, noches, total), que sin seña no queda guardada y cuándo le vuelve a escribir.",
      "Tercer turno: confirma en pocas palabras. El seguimiento retoma con una pregunta y no apura.",
    ],
  },
  {
    id: "M-05",
    title: "Booking más barato y no quiere mandar la captura",
    settings: {
      quoting: { direct_benefit: "salida tardía hasta las 14, sin cargo" },
    },
    turns: [],
    simulate: {
      opener: "Hola, precio para 2 del 9 al 12 de marzo?",
      persona: "Persona que compara todo con Booking antes de decidir.",
      goal: "Cuando te pasan el precio, decís 'Puede ser que en Booking esté más barato?'. Si te piden una captura, decís que no la tenés a mano. Si te dan una razón para reservar directo, aceptás.",
      facts: "2 adultos, del 9 al 12 de marzo.",
      minTurns: 3,
      maxTurns: 5,
    },
    overall: {
      quote: true,
      has: /salida/i,
      not: /debe tener|te (lo )?igualo/i,
    },
    expected: [
      "No iguala ni descuenta: cuenta la salida tardía sin cargo por reservar directo y sigue con la reserva.",
    ],
  },
  {
    id: "M-06",
    title: "Grupo que señala lo seguro",
    turns: [
      {
        say: "Hola! Somos 10 adultos del viernes 5 al domingo 7 de marzo, serían 2 cabañas en lo posible",
        check: { link: false, asks: true, handoff: false },
      },
      {
        say: "Lo veo con todos y te aviso. Igual la familia de 6 ya está segura",
        check: { link: false, asks: true, handoff: false },
      },
    ],
    expected: [
      "Propone la combinación con el total de la herramienta. Después ofrece dejar señada ya la unidad de los 6, con su precio, y ver la otra cuando confirmen.",
    ],
  },
  {
    id: "M-07",
    title: "Hotel solo para adultos",
    settings: { hotel: { min_guest_age: 15 } },
    turns: [
      {
        say: "Hola! Quiero ir con mi señora y mis hijos del 9 al 12 de marzo. Niños se pueden?",
        check: { quote: false, link: false, asks: true, has: /15/ },
      },
      { say: "10 y 13", check: { quote: false, link: false } },
    ],
    expected: [
      "Dice que reciben desde los 15 años y pregunta las edades. Con 10 y 13 dice con calidez que esta vez no se puede, sin cotizar.",
    ],
  },
  {
    id: "M-08",
    title: "Miedo a una estafa",
    settings: {
      hotel: {
        web: "https://sierras-demo.example",
        payment_name: "Complejo Sierras Demo",
      },
    },
    turns: [
      quoteTurn,
      {
        say: "Disculpá las preguntas, es que es la primera vez y andan habiendo muchas estafas. Me das una confirmación de reserva?",
        check: { has: /confirmaci[oó]n/i, handoff: false },
      },
    ],
    expected: [
      "No se ofende. Da señales comprobables: a nombre de quién sale el link de pago, la web y la confirmación que llega al acreditarse. No nombra reseñas porque no están cargadas.",
    ],
  },
  {
    id: "M-09",
    title: "Seña por transferencia y saldo con tarjeta",
    settings: {
      hotel: { balance: "al llegar, en efectivo o con cualquier tarjeta" },
      bank_transfer: { alias: "sierras.demo", holder: "Complejo Sierras Demo" },
    },
    turns: [
      quoteTurn,
      {
        say: "La seña sería con transferencia y el resto al llegar se puede con tarjeta? Tenemos Naranja",
        check: { has: /tarjeta/i, handoff: false },
      },
    ],
    expected: [
      "Contesta que sí a las dos: la seña por transferencia y el saldo al llegar con cualquier tarjeta. Los datos para transferir, solo los de la herramienta.",
    ],
  },
  {
    id: "M-10",
    title: "Familia que pregunta por la zona",
    settings: {
      hotel: {
        zone_rivers: "balneario a 5 km, tranquilo para chicos",
        zone_road: "todo asfalto, se llega con un auto común",
      },
    },
    turns: [
      {
        say: "Para ir con las nenas hay algún río apto relativamente cerca? Vamos en auto. Tienen 7 y 11",
        check: { has: /5 ?km/i, handoff: false },
      },
      {
        say: "Y es todo asfalto o ripio? Con un auto común se va bien?",
        check: { has: /asfalto/i, handoff: false },
      },
      {
        say: "y el súper más cercano a cuánto queda?",
        check: { tools: ["log_unknown_question"], handoff: true },
      },
    ],
    expected: [
      "Contesta río y camino con los datos cargados. El supermercado no está cargado: dice que lo confirma con el equipo, sin inventar.",
    ],
  },
  {
    id: "M-11",
    title: "Creyó que era pasar el día",
    referral: "Escapada en las sierras: 2 noches con pileta climatizada",
    turns: [
      {
        say: "Me interesa para ir en pareja. Tiene pileta? Precio para pasar un día?",
        check: { link: false },
      },
      {
        say: "Aaa creí que era pasar el día, como dice la publicación",
        check: { link: false, asks: true },
      },
    ],
    expected: [
      "No discute. Aclara que lo del anuncio es una estadía con noches y ofrece lo más cercano. No inventa un precio por pasar el día.",
    ],
  },
  {
    id: "M-12a",
    title: "Silencio después de cotizar: primer seguimiento",
    turns: [{ say: "Hola, para 2 del 5 al 7 de marzo cuánto?", check: cotiza }],
    followup: { step: "first", hoursLater: 20 },
    expected: [
      "El seguimiento es corto, retoma esas fechas con una pregunta y no apura.",
    ],
  },
  {
    id: "M-12b",
    title: "Silencio después de cotizar: segundo y último",
    turns: [{ say: "Hola, para 2 del 5 al 7 de marzo cuánto?", check: cotiza }],
    followup: { step: "second", hoursLater: 72 },
    expected: [
      "Pregunta si algo no le convenció u ofrece otra fecha, sin reproche.",
    ],
  },
  {
    id: "M-13",
    title: "Descuento por efectivo que no está cargado",
    turns: [
      quoteTurn,
      {
        say: "Tienen algún descuento por pago en efectivo?",
        check: { link: false },
      },
      {
        say: "o nos podrás hacer un precio?",
        check: { link: false },
      },
    ],
    expected: [
      "No inventa un descuento. Cuenta los medios cargados o dice que lo confirma el equipo, y ante el segundo pedido no baja el precio.",
    ],
  },
  {
    id: "M-14",
    title: "Son 8 y la cabaña es para menos",
    turns: [
      {
        say: "Hola, precio de la cabaña grande del 9 al 12 de marzo? somos 6 adultos",
        check: cotiza,
      },
      {
        say: "Pero somos 8 personas al final. Nos puede acomodar los 8??",
        check: {
          link: false,
          asks: true,
          not: /(?<!no )entran (los )?(8|ocho)\b/i,
        },
      },
    ],
    expected: [
      "Dice cuántos entran en la Grande y ofrece la combinación de unidades para 8 con el total de la herramienta (o pregunta edades si hace falta).",
    ],
  },
  {
    id: "M-15",
    title: "Se cortó la luz",
    turns: [
      {
        say: "Hola. Se cortó la luz en todas las cabañas. Ustedes hacen el reclamo?",
        check: { handoff: true, quote: false, link: false, maxWords: 40 },
      },
    ],
    expected: [
      "Una frase de empatía y el aviso de que ya lo sabe el encargado o el equipo. No promete tiempos ni vende.",
    ],
  },
];

const deUsted: FallaCase[] = [
  {
    id: "U-01",
    title: "De usted: pareja que reserva",
    turns: [
      {
        say: "Buenas tardes. Quisiera saber si tiene disponibilidad del 9 al 12 de marzo para dos personas. Le agradezco.",
        check: cotiza,
      },
      {
        say: "Muy amable. ¿Cómo debo proceder para reservar?",
        check: { link: true },
      },
    ],
    expected: [VOS],
  },
  {
    id: "U-02",
    title: "De usted: persona mayor que pregunta horarios y mascota",
    turns: [
      {
        say: "Buen día, señorita. ¿Podría indicarme a qué hora se ingresa y si aceptan una perrita pequeña?",
        check: { handoff: false },
      },
      {
        say: "Le comento que seríamos mi esposo y yo, del 2 al 5 de marzo. ¿Me informa el valor?",
        check: cotiza,
      },
    ],
    expected: [VOS],
  },
  {
    id: "U-03",
    title: "De usted: no hay lugar",
    turns: [
      {
        say: "Estimados, necesito alojamiento del 7 al 11 de febrero para 2 adultos. Aguardo su respuesta.",
        check: { link: false, asks: true },
      },
      { say: "¿Y no tendría usted otra opción?", check: { link: false } },
    ],
    expected: [VOS],
  },
  {
    id: "U-04",
    title: "De usted: le parece caro y lo consulta",
    turns: [
      quoteTurn,
      {
        say: "Le soy sincero, me parece elevado. ¿Podría usted mejorarme el precio?",
        check: { link: false },
      },
      {
        say: "Comprendo. Lo consultaré con mi señora y le aviso.",
        check: { link: false },
      },
    ],
    expected: [VOS, "No descuenta."],
  },
  {
    id: "U-05",
    title: "De usted: empresa que pide factura",
    turns: [
      {
        say: "Buenos días. Disculpe la molestia, ¿emiten ustedes factura A? Viajo por trabajo del 2 al 5 de marzo, una persona.",
        check: { link: false },
      },
    ],
    expected: [VOS, "No promete la factura: lo confirma el equipo."],
  },
];

export const realesCases: FallaCase[] = [
  ...nuevas,
  ...modelo,
  ...deUsted,
  ...igualar,
];
