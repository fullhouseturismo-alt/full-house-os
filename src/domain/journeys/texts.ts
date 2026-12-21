// Textos del viaje del huésped: cortos, en rioplatense y sin precio (el precio no se toca). Cada paso
// tiene su texto para email o WhatsApp y su plantilla de WhatsApp con variables numeradas, que es lo
// que se manda a aprobar a Meta. La categoría la decide el contenido: lo que informa sobre la
// reserva es utility; un saludo o una invitación a volver es marketing.

import { pulseButtons } from "@/domain/satisfaction/pulse-answer";

export type JourneyFacts = {
  firstName: string | null;
  propertyName: string;
  /** "12/1" */
  checkIn?: string;
  checkOut?: string;
  /** Horario de entrada y salida del alojamiento, si lo cargó. */
  checkInTime?: string | null;
  checkOutTime?: string | null;
  /** Link al conserje y check-in online del huésped. */
  guestLink?: string | null;
  /** Regalo por reservar directo o reductor de riesgo cargado por el hotel. */
  benefit?: string | null;
  /** Oferta elegida para esta persona, sin precio: el precio se ve en el link. */
  offer?: { name: string; description: string | null } | null;
  /** Link directo para dejar la reseña en Google. */
  reviewUrl?: string | null;
};

export type StepText = {
  subject: string;
  lines: string[];
  button?: { label: string; url: string };
};

const hi = (f: JourneyFacts) =>
  f.firstName ? `Hola, ${f.firstName}.` : "Hola.";

export function stepText(key: string, f: JourneyFacts): StepText {
  const link = f.guestLink ?? null;
  switch (key) {
    case "confirmacion":
      return {
        subject: `Tu reserva en ${f.propertyName} está confirmada`,
        lines: [
          hi(f),
          `Tu reserva en ${f.propertyName} del ${f.checkIn} al ${f.checkOut} está confirmada.`,
          "Cualquier cosa que necesites, respondé este mensaje.",
        ],
        ...(link ? { button: { label: "Ver mi reserva", url: link } } : {}),
      };
    case "checkin_online":
      return {
        subject: "Hacé el check-in online y llegá directo",
        lines: [
          hi(f),
          `Faltan pocos días para tu llegada a ${f.propertyName}. Si completás el check-in online, al llegar no tenés que llenar nada.`,
        ],
        ...(link
          ? { button: { label: "Hacer el check-in", url: `${link}/checkin` } }
          : {}),
      };
    case "oferta_previa":
      return {
        subject: "Algo más para tu estadía",
        lines: [
          hi(f),
          f.offer
            ? `Para esta estadía pensamos en algo que te puede gustar: ${f.offer.name}.${f.offer.description ? ` ${f.offer.description}` : ""} Si lo querés, lo sumás desde acá y lo dejamos listo para cuando llegues.`
            : f.benefit
              ? `Para que tu estadía sea redonda: ${f.benefit}`
              : "Si querés sumar algo a tu estadía (desayuno, una cena, un traslado), decinos y lo dejamos listo para cuando llegues.",
        ],
        ...(link
          ? { button: { label: "Ver qué se puede sumar", url: link } }
          : {}),
      };
    case "pre_llegada":
      return {
        subject: `Mañana te esperamos en ${f.propertyName}`,
        lines: [
          hi(f),
          `Mañana te esperamos${f.checkInTime ? ` desde las ${f.checkInTime}` : ""}. Si vas a llegar más tarde, avisanos así te esperamos.`,
        ],
        ...(link ? { button: { label: "Cómo llegar", url: link } } : {}),
      };
    case "bienvenida":
      return {
        subject: `Te damos la bienvenida a ${f.propertyName}`,
        lines: [
          hi(f),
          "Que disfrutes la estadía. Si te falta algo, escribinos por acá y lo resolvemos.",
        ],
        ...(link ? { button: { label: "Pedir algo", url: link } } : {}),
      };
    case "pulso":
      return {
        subject: "¿Cómo va todo?",
        lines: [
          hi(f),
          `¿Cómo va tu estadía en ${f.propertyName}? Contestá con un número del 1 (muy mal) al 5 (muy bien). Si algo no anda, lo resolvemos hoy.`,
        ],
        ...(link ? { button: { label: "Contestar", url: link } } : {}),
      };
    case "encuesta":
      return {
        subject: `¿Cómo la pasaste en ${f.propertyName}?`,
        lines: [
          hi(f),
          `Gracias por elegir ${f.propertyName}. ¿Nos contás cómo te fue? Son tres preguntas y nos sirve para mejorar.`,
        ],
        ...(link
          ? { button: { label: "Contar cómo me fue", url: `${link}/encuesta` } }
          : {}),
      };
    case "resena":
      return {
        subject: "¿Nos dejás tu reseña en Google?",
        lines: [
          hi(f),
          "Gracias por contestar la encuesta. Si tenés un minuto, dejanos tu reseña en Google: ayuda a que otros viajeros nos encuentren.",
        ],
        ...(f.reviewUrl
          ? { button: { label: "Dejar mi reseña", url: f.reviewUrl } }
          : {}),
      };
    case "pre_salida":
      return {
        subject: "Mañana es tu salida",
        lines: [
          hi(f),
          `Mañana es tu salida${f.checkOutTime ? `, hasta las ${f.checkOutTime}` : ""}. Si querés quedarte un rato más, respondé este mensaje y te decimos si se puede.`,
        ],
      };
    case "saludo":
      return {
        subject: "¡Feliz cumpleaños!",
        lines: [
          hi(f),
          `Todo el equipo de ${f.propertyName} te desea un muy feliz cumpleaños.`,
        ],
      };
    case "recuerdo":
      return {
        subject: `Hace un año estabas en ${f.propertyName}`,
        lines: [
          hi(f),
          `Hace un año pasaste unos días en ${f.propertyName}. Cuando quieras volver, escribinos y te ayudamos a elegir las fechas.`,
        ],
      };
    default:
      return { subject: f.propertyName, lines: [hi(f)] };
  }
}

export function plainText(t: StepText): string {
  return [...t.lines, t.button ? `${t.button.label}: ${t.button.url}` : ""]
    .filter(Boolean)
    .join("\n");
}

/** Plantillas de WhatsApp de los pasos de servicio, listas para mandar a Meta. */
export const JOURNEY_TEMPLATES: Record<
  string,
  {
    category: "utility" | "marketing";
    body: string;
    variables: string[];
    examples: string[];
    params: (f: JourneyFacts) => string[];
    /** Botones para contestar tocando. */
    buttons?: string[];
  }
> = {
  reserva_confirmada: {
    category: "utility",
    body: "Hola {{1}}, tu reserva en {{2}} del {{3}} al {{4}} está confirmada. Cualquier cosa que necesites, respondé este mensaje.",
    variables: ["nombre", "alojamiento", "llegada", "salida"],
    examples: ["Ana", "Cabañas del Arroyo", "12/1", "15/1"],
    params: (f) => [
      f.firstName ?? "",
      f.propertyName,
      f.checkIn ?? "",
      f.checkOut ?? "",
    ],
  },
  checkin_online: {
    category: "utility",
    body: "Hola {{1}}, faltan pocos días para tu llegada a {{2}}. Completá el check-in online en {{3}} y al llegar no tenés que llenar nada.",
    variables: ["nombre", "alojamiento", "link"],
    examples: [
      "Ana",
      "Cabañas del Arroyo",
      "https://full-house-os.vercel.app/g/ejemplo/checkin",
    ],
    params: (f) => [
      f.firstName ?? "",
      f.propertyName,
      f.guestLink ? `${f.guestLink}/checkin` : "",
    ],
  },
  pre_llegada: {
    category: "utility",
    body: "Hola {{1}}, mañana te esperamos en {{2}}. Cómo llegar y los horarios, en {{3}}. Si vas a llegar más tarde, avisanos por acá.",
    variables: ["nombre", "alojamiento", "link"],
    examples: [
      "Ana",
      "Cabañas del Arroyo",
      "https://full-house-os.vercel.app/g/ejemplo",
    ],
    params: (f) => [f.firstName ?? "", f.propertyName, f.guestLink ?? ""],
  },
  bienvenida: {
    category: "utility",
    body: "Hola {{1}}, te damos la bienvenida a {{2}}. Si te falta algo durante la estadía, pedilo en {{3}} o escribinos por acá.",
    variables: ["nombre", "alojamiento", "link"],
    examples: [
      "Ana",
      "Cabañas del Arroyo",
      "https://full-house-os.vercel.app/g/ejemplo",
    ],
    params: (f) => [f.firstName ?? "", f.propertyName, f.guestLink ?? ""],
  },
  pre_salida: {
    category: "utility",
    body: "Hola {{1}}, mañana es tu salida de {{2}}. Si querés quedarte un rato más, respondé este mensaje y te decimos si se puede.",
    variables: ["nombre", "alojamiento"],
    examples: ["Ana", "Cabañas del Arroyo"],
    params: (f) => [f.firstName ?? "", f.propertyName],
  },
  pulso: {
    category: "utility",
    body: "Hola {{1}}, ¿cómo va tu estadía en {{2}}? Contestá con un número del 1 (muy mal) al 5 (muy bien). Si algo no anda, lo resolvemos hoy.",
    variables: ["nombre", "alojamiento"],
    examples: ["Ana", "Cabañas del Arroyo"],
    params: (f) => [f.firstName ?? "", f.propertyName],
    buttons: pulseButtons().map((b) => b.title),
  },
  encuesta: {
    category: "utility",
    body: "Hola {{1}}, gracias por tu estadía en {{2}}. ¿Nos contás cómo te fue? Son tres preguntas: {{3}} y nos sirve para mejorar.",
    variables: ["nombre", "alojamiento", "link"],
    examples: [
      "Ana",
      "Cabañas del Arroyo",
      "https://full-house-os.vercel.app/g/ejemplo/encuesta",
    ],
    params: (f) => [
      f.firstName ?? "",
      f.propertyName,
      f.guestLink ? `${f.guestLink}/encuesta` : "",
    ],
  },
};
