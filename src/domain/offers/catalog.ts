// Catálogo de ofertas: nombres en pantalla, plantillas para arrancar según el tipo de alojamiento (con
// el precio en blanco: lo pone el hotel) y lectura del formulario.
import { z } from "zod";
import {
  SEGMENTS,
  WINDOWS,
  type OfferCategory,
  type OfferWindow,
  type Segment,
} from "./moments";

export const CATEGORY_LABEL: Record<OfferCategory, string> = {
  food: "Comida",
  drinks: "Bebidas",
  kids: "Chicos",
  spa: "Spa y masajes",
  experience: "Experiencias y paseos",
  upgrade: "Mejora de unidad",
  late_checkout: "Salida tardía",
  early_checkin: "Entrada temprana",
  transfer: "Traslados",
  gift: "Regalos y decoración",
  other: "Otros",
};
export const CATEGORIES = Object.keys(CATEGORY_LABEL) as [
  OfferCategory,
  ...OfferCategory[],
];

export const OfferInput = z.object({
  name: z.string().trim().min(3, "Ponele un nombre.").max(80),
  description: z.string().trim().max(300).default(""),
  category: z.enum(CATEGORIES, "Elegí una categoría."),
  segments: z.array(z.enum(SEGMENTS as [Segment, ...Segment[]])),
  windows: z
    .array(z.enum(WINDOWS as [OfferWindow, ...OfferWindow[]]))
    .min(1, "Elegí al menos un momento para ofrecerla."),
  daily_capacity: z
    .number("El cupo va de 1 a 500.")
    .int("El cupo va de 1 a 500.")
    .min(1, "El cupo va de 1 a 500.")
    .max(500, "El cupo va de 1 a 500.")
    .nullable(),
  active: z.boolean(),
});

type Template = {
  name: string;
  description: string;
  category: OfferCategory;
  segments: Segment[];
  windows: OfferWindow[];
};

const LATE: Template = {
  name: "Salida tardía",
  description:
    "Quedate unas horas más el último día, sin apuro para armar el bolso.",
  category: "late_checkout",
  segments: [],
  windows: ["mid_stay", "pre_checkout"],
};

export const CATALOG_TEMPLATES: Record<
  "cabanas" | "hotel" | "spa",
  { label: string; offers: Template[] }
> = {
  cabanas: {
    label: "Cabañas",
    offers: [
      {
        name: "Desayuno en la cabaña",
        description:
          "Pan casero, dulces y fruta en tu puerta a la hora que elijas.",
        category: "food",
        segments: [],
        windows: [
          "pre_arrival_72h",
          "pre_arrival_24h",
          "first_evening",
          "mid_stay",
        ],
      },
      {
        name: "Kit de asado listo",
        description:
          "Carne, carbón, pan y ensalada esperándote al lado de la parrilla.",
        category: "food",
        segments: ["familias", "amigos"],
        windows: [
          "pre_arrival_7d",
          "pre_arrival_72h",
          "arrival_day",
          "mid_stay",
        ],
      },
      {
        name: "Canasta de llegada",
        description:
          "Lo básico para no salir a comprar el primer día: leche, pan, huevos, yerba y fruta.",
        category: "food",
        segments: [],
        windows: ["pre_arrival_7d", "pre_arrival_72h", "pre_arrival_24h"],
      },
      {
        name: "Tabla y vino para la primera noche",
        description: "Fiambres y quesos de la zona con un malbec.",
        category: "drinks",
        segments: ["parejas", "amigos"],
        windows: ["pre_arrival_24h", "arrival_day", "first_evening"],
      },
      {
        name: "Tarde de chicos",
        description:
          "Merienda y juegos para ellos, un rato libre para ustedes.",
        category: "kids",
        segments: ["familias"],
        windows: ["arrival_day", "first_evening", "mid_stay"],
      },
      LATE,
    ],
  },
  hotel: {
    label: "Hotel",
    offers: [
      {
        name: "Traslado desde la terminal",
        description: "Te buscamos y te llevamos directo a tu habitación.",
        category: "transfer",
        segments: [],
        windows: ["booking", "pre_arrival_7d", "pre_arrival_72h"],
      },
      {
        name: "Entrada temprana",
        description: "Tu habitación lista a la mañana.",
        category: "early_checkin",
        segments: [],
        windows: ["pre_arrival_72h", "pre_arrival_24h"],
      },
      {
        name: "Cena de bienvenida",
        description: "Dos pasos y postre, reservado para la noche que llegás.",
        category: "food",
        segments: ["parejas", "amigos", "solos"],
        windows: ["pre_arrival_72h", "pre_arrival_24h", "arrival_day"],
      },
      {
        name: "Excursión de medio día",
        description: "Salida con guía a los lugares que no salen en el mapa.",
        category: "experience",
        segments: [],
        windows: ["pre_arrival_7d", "first_evening", "mid_stay"],
      },
      {
        name: "Decoración de aniversario",
        description:
          "La habitación lista para festejar, con flores y algo dulce.",
        category: "gift",
        segments: ["parejas"],
        windows: ["booking", "pre_arrival_7d", "pre_arrival_72h"],
      },
      LATE,
    ],
  },
  spa: {
    label: "Spa solo adultos",
    offers: [
      {
        name: "Masaje para dos",
        description: "Una hora en la misma sala, con aceites de la zona.",
        category: "spa",
        segments: ["parejas"],
        windows: [
          "booking",
          "pre_arrival_7d",
          "pre_arrival_72h",
          "first_evening",
          "mid_stay",
        ],
      },
      {
        name: "Circuito de agua privado",
        description: "Hidromasaje, sauna y ducha escocesa solo para ustedes.",
        category: "spa",
        segments: [],
        windows: ["pre_arrival_72h", "arrival_day", "mid_stay"],
      },
      {
        name: "Espumante y bombones en la habitación",
        description: "Esperándote cuando vuelvas del spa.",
        category: "drinks",
        segments: ["parejas"],
        windows: ["pre_arrival_24h", "arrival_day", "first_evening"],
      },
      {
        name: "Facial express",
        description: "Treinta minutos de limpieza e hidratación.",
        category: "spa",
        segments: [],
        windows: ["mid_stay", "pre_checkout"],
      },
      {
        name: "Cena a la luz de las velas",
        description: "Menú de tres pasos en un rincón reservado.",
        category: "food",
        segments: ["parejas"],
        windows: [
          "pre_arrival_7d",
          "pre_arrival_72h",
          "first_evening",
          "mid_stay",
        ],
      },
      LATE,
    ],
  },
};
export type TemplateKey = keyof typeof CATALOG_TEMPLATES;
