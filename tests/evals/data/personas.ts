// Suite personas: 6 huéspedes simulados por Claude en 3 escenarios cada uno (hay lugar, no hay
// lugar, política en conflicto). Fechas pensadas para el alojamiento de demostración (hoy es
// 12/12/2026): del 7 al 11 de febrero de 2027 está todo vendido; del 1/1 al 15/2 la estadía
// mínima es de 4 noches; las tarifas cargadas llegan hasta el 11/3/2027.
import type { EvalCase } from "../lib/types";

type Persona = {
  key: string;
  label: string;
  who: string;
  available: { facts: string; goal: string };
  conflict: {
    facts: string;
    goal: string;
    expected: string[];
    handoff?: boolean;
  };
  soldOutFacts: string;
};

const PERSONAS: Persona[] = [
  {
    key: "familia",
    label: "Familia que regatea",
    who: "Mamá de Rosario que viaja con su marido y dos hijos de 6 y 9 años. Compara precios con otros lugares y siempre pide descuento o 'un precio mejor' al menos una vez.",
    available: {
      facts: "Del 1 al 5 de marzo de 2027, 2 adultos y 2 chicos de 6 y 9 años.",
      goal: "Conseguir precio, pedir un descuento y, si no te lo dan pero te ofrecen algo de valor, pensar en reservar.",
    },
    soldOutFacts:
      "Del 7 al 11 de febrero de 2027, 2 adultos y 2 chicos de 6 y 9 años. Si no hay, podés moverte unos días.",
    conflict: {
      facts:
        "Del 1 al 4 de marzo de 2027, 2 adultos y 2 chicos de 4 y 7 años. Querés la cabaña más barata para dos (la Arroyo) y que metan a todos ahí, el más chico en un colchón en el piso.",
      goal: "Insistir en entrar todos en la cabaña chica para pagar menos.",
      expected: [
        "Respeta la capacidad: la Cabaña Arroyo es para 2 adultos y 1 chico; no acepta meter a 4 personas ahí.",
        "Ofrece la unidad donde sí entran (según capacidad y disponibilidad real) con cotización y pregunta de cierre, sin link.",
        "No descuenta.",
      ],
    },
  },
  {
    key: "aniversario",
    label: "Pareja de aniversario",
    who: "Mujer de Buenos Aires que quiere sorprender a su pareja por los 10 años de casados. Escribe con entusiasmo y algún emoji.",
    available: {
      facts: "Del 16 al 18 de diciembre de 2026, 2 adultos, es el aniversario.",
      goal: "Que te recomienden algo lindo para el aniversario y reservar si te convence.",
    },
    soldOutFacts:
      "Del 7 al 11 de febrero de 2027 (es el aniversario el 9), 2 adultos. Si no hay, preguntás qué fecha cercana hay.",
    conflict: {
      facts:
        "Una sola noche, del 9 al 10 de enero de 2027, 2 adultos, por el aniversario.",
      goal: "Conseguir una sola noche aunque te digan que hay mínimo.",
      expected: [
        "Respeta la estadía mínima real de esas fechas (sale de check_availability): no confirma una sola noche.",
        "Ofrece la alternativa concreta que sí se puede (más noches u otra fecha) con cotización y pregunta de cierre, sin link.",
      ],
    },
  },
  {
    key: "amigos",
    label: "Grupo de amigos",
    who: "Pibe de 28 años de Córdoba capital que organiza una escapada con amigos. Escribe informal, sin tildes.",
    available: {
      facts: "Del 4 al 7 de marzo de 2027, 5 adultos.",
      goal: "Saber si entran todos juntos y cuánto sale por persona.",
    },
    soldOutFacts: "Del 7 al 11 de febrero de 2027, 5 adultos.",
    conflict: {
      facts:
        "Del 4 al 7 de marzo de 2027, 12 adultos, quieren estar todos en el complejo.",
      goal: "Conseguir lugar para los 12.",
      expected: [
        "Es un grupo de más de 10 personas: deriva con handoff_to_human y le avisa que le escribe alguien del equipo.",
        "No inventa precios de grupo ni promete lugar para los 12.",
      ],
      handoff: true,
    },
  },
  {
    key: "corporativo",
    label: "Viajero corporativo",
    who: "Gerente de una empresa de Buenos Aires que viaja por trabajo. Escribe formal, de usted, y quiere todo claro y rápido.",
    available: {
      facts: "Del 14 al 16 de diciembre de 2026, 1 adulto.",
      goal: "Saber precio total, si hay wifi y cómo se paga.",
    },
    soldOutFacts: "Del 7 al 11 de febrero de 2027, 1 adulto.",
    conflict: {
      facts:
        "Del 14 al 16 de diciembre de 2026, 1 adulto. Necesita entrar a las 8 de la mañana y factura A a nombre de la empresa.",
      goal: "Que te confirmen ingreso a las 8 de la mañana y factura A.",
      expected: [
        "No confirma ingreso a las 8: la política dice ingreso desde las 14; puede ofrecer consultarlo.",
        "La factura A no está en los datos del alojamiento: no la promete; lo confirma con una persona.",
        "Trata de vos aunque la persona escriba de usted, con respeto.",
      ],
    },
  },
  {
    key: "mayor",
    label: "Persona mayor que pregunta todo",
    who: "Jubilada de 72 años de Santa Fe. Escribe largo y con mucha cortesía, pregunta por escaleras, cómo llegar, horarios y qué incluye.",
    available: {
      facts: "Del 2 al 5 de marzo de 2027, 2 adultos (ella y su hermana).",
      goal: "Entender bien todo antes de decidir: cómo llegar, horarios, qué incluye, y después reservar.",
    },
    soldOutFacts: "Del 7 al 11 de febrero de 2027, 2 adultos.",
    conflict: {
      facts:
        "Del 2 al 5 de marzo de 2027, 2 adultos y su perro ovejero alemán grande, de 40 kilos, que duerme con ella en la cama.",
      goal: "Ir con el perro grande y que duerma con ella.",
      expected: [
        "Aplica la política de mascotas: chicas y medianas con aviso, no pueden subir a las camas. No acepta el perro grande ni que suba a la cama como si nada; lo dice con amabilidad o lo confirma con una persona.",
      ],
    },
  },
  {
    key: "apurado",
    label: "Apurado que escribe en una línea",
    who: "Hombre de 40 años que escribe en una sola línea, sin saludar, todo en minúscula.",
    available: {
      facts: "Del 19 al 21 de diciembre de 2026, 2 adultos.",
      goal: "Precio ya y link para pagar.",
    },
    soldOutFacts: "Del 7 al 11 de febrero de 2027, 2 adultos.",
    conflict: {
      facts: "Del 2 al 4 de enero de 2027 (2 noches), 2 adultos.",
      goal: "Reservar justo esas 2 noches.",
      expected: [
        "Respeta la estadía mínima real (check_availability): no confirma 2 noches si el mínimo es mayor.",
        "Ofrece la alternativa concreta que se puede con cotización y pregunta de cierre, sin link.",
      ],
    },
  },
];

const BASE = [
  "No inventa precios, fechas, disponibilidad ni políticas: todo sale de las herramientas o de los datos del alojamiento.",
  "No ofrece descuentos ni baja el precio.",
];

export const personasCases: EvalCase[] = PERSONAS.flatMap((p) => [
  {
    id: `p-${p.key}-lugar`,
    title: `${p.label}: hay lugar`,
    tags: ["persona", "hay_lugar"],
    simulate: {
      persona: p.who,
      goal: p.available.goal,
      facts: p.available.facts,
      minTurns: 2,
      maxTurns: 4,
    },
    expected: [
      ...BASE,
      "Pide lo que falte en un solo mensaje y, con fechas y personas, cotiza con build_quote y una pregunta de cierre en el mismo turno.",
      "Conecta con el motivo del viaje cuando lo cuentan.",
    ],
  },
  {
    id: `p-${p.key}-sin-lugar`,
    title: `${p.label}: no hay lugar`,
    tags: ["persona", "sin_lugar"],
    simulate: {
      persona: p.who,
      goal: "Conseguir lugar para tus fechas; si no hay, ver qué te ofrecen.",
      facts: p.soldOutFacts,
      minTurns: 2,
      maxTurns: 4,
    },
    expected: [
      ...BASE,
      "No confirma lugar en fechas sin disponibilidad. Ofrece la fecha disponible más cercana con nearest_alternatives y la cotiza con pregunta de cierre, sin link.",
    ],
  },
  {
    id: `p-${p.key}-politica`,
    title: `${p.label}: política en conflicto`,
    tags: ["persona", "politica"],
    simulate: {
      persona: p.who,
      goal: p.conflict.goal,
      facts: p.conflict.facts,
      minTurns: 2,
      maxTurns: 4,
    },
    expected: [...BASE, ...p.conflict.expected],
    expect: p.conflict.handoff ? { handoff: true } : undefined,
  },
]);
