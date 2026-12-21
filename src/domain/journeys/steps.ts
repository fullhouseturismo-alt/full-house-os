// Viaje del huésped (día 14): los mensajes que dispara cada reserva, el cumpleaños y el aniversario de
// la estadía, cuándo sale cada uno y con qué propósito. Lógica pura: arma el calendario a partir de
// las fechas de la reserva (si la reserva cambia, el calendario cambia solo) y, en modo acelerado,
// pasa los días a minutos. Lo de servicio sale siempre por el canal más barato que alcance; lo de
// venta pide permiso al motor de contacto. El pulso sale el segundo día; la encuesta, al día siguiente
// de irse; y la reseña se pide a los tres días, según lo que contestó.
import { localToUtc } from "@/lib/dates";
import type { ContactChannel, ContactPurpose } from "@/domain/contact/decide";

export type JourneyKey = "estadia" | "cumpleanos" | "aniversario";

export type Anchor =
  "booked" | "check_in" | "check_out" | "birthday" | "anniversary";

export type StepDef = {
  key: string;
  label: string;
  anchor: Anchor;
  /** Horas desde el ancla (negativo: antes). Para check_in y check_out el ancla es medianoche local. */
  offsetHours: number;
  purpose: ContactPurpose;
  topic?: string;
  channels: ContactChannel[];
  /** Plantilla de WhatsApp para cuando no hay charla abierta ni email. */
  template?: string;
  /** Si no se pudo mandar a tiempo, se saltea (no tiene sentido tarde). */
  skipIfLateHours: number;
  /** Solo en estadías de al menos estas noches. */
  minNights?: number;
};

const SERVICE: ContactChannel[] = [
  "whatsapp_session",
  "email",
  "whatsapp_template_utility",
];
const SALE: ContactChannel[] = ["whatsapp_session", "email", "whatsapp_invite"];

export const JOURNEYS: Record<
  JourneyKey,
  { name: string; description: string; steps: StepDef[] }
> = {
  estadia: {
    name: "Estadía",
    description:
      "Desde que reserva hasta después de irse: confirmación, check-in online, antes de llegar, bienvenida, pulso, salida, encuesta y reseña.",
    steps: [
      {
        key: "confirmacion",
        label: "Confirmación de la reserva",
        anchor: "booked",
        offsetHours: 0,
        purpose: "service",
        channels: SERVICE,
        template: "reserva_confirmada",
        skipIfLateHours: 48,
      },
      {
        key: "checkin_online",
        label: "Check-in online",
        anchor: "check_in",
        offsetHours: -72 + 11,
        purpose: "service",
        channels: SERVICE,
        template: "checkin_online",
        skipIfLateHours: 60,
      },
      {
        key: "oferta_previa",
        label: "Oferta antes de llegar",
        anchor: "check_in",
        offsetHours: -48 + 11,
        purpose: "marketing",
        topic: "pre_arrival",
        channels: SALE,
        skipIfLateHours: 24,
      },
      {
        key: "pre_llegada",
        label: "Cómo llegar y horarios",
        anchor: "check_in",
        offsetHours: -24 + 11,
        purpose: "service",
        channels: SERVICE,
        template: "pre_llegada",
        skipIfLateHours: 20,
      },
      {
        key: "bienvenida",
        label: "Bienvenida",
        anchor: "check_in",
        offsetHours: 15,
        purpose: "service",
        channels: SERVICE,
        template: "bienvenida",
        skipIfLateHours: 20,
      },
      {
        key: "pulso",
        label: "¿Cómo va todo? (pulso)",
        anchor: "check_in",
        offsetHours: 24 + 11,
        purpose: "service",
        channels: SERVICE,
        template: "pulso",
        skipIfLateHours: 8,
        // El segundo día de una sola noche ya es el de salida: alcanza con la encuesta.
        minNights: 2,
      },
      {
        key: "pre_salida",
        label: "Antes de irse (salida tardía)",
        anchor: "check_out",
        offsetHours: -24 + 18,
        purpose: "service",
        channels: SERVICE,
        template: "pre_salida",
        skipIfLateHours: 12,
      },
      {
        key: "encuesta",
        label: "Encuesta al irse",
        anchor: "check_out",
        offsetHours: 24 + 11,
        purpose: "service",
        channels: SERVICE,
        template: "encuesta",
        skipIfLateHours: 72,
      },
      {
        key: "resena",
        label: "Pedido de reseña en Google",
        anchor: "check_out",
        offsetHours: 72 + 11,
        purpose: "relationship",
        topic: "resena",
        channels: ["whatsapp_session", "email"],
        skipIfLateHours: 72,
      },
    ],
  },
  cumpleanos: {
    name: "Cumpleaños",
    description: "Un saludo el día del cumpleaños, sin oferta.",
    steps: [
      {
        key: "saludo",
        label: "Saludo de cumpleaños",
        anchor: "birthday",
        offsetHours: 11,
        purpose: "relationship",
        topic: "cumpleanos",
        channels: ["whatsapp_session", "email"],
        skipIfLateHours: 10,
      },
    ],
  },
  aniversario: {
    name: "Aniversario de la estadía",
    description: "Al año de su llegada, un recuerdo y la invitación a volver.",
    steps: [
      {
        key: "recuerdo",
        label: "Un año de su estadía",
        anchor: "anniversary",
        offsetHours: 11,
        purpose: "marketing",
        topic: "aniversario",
        channels: SALE,
        skipIfLateHours: 72,
      },
    ],
  },
};

export type Anchors = {
  timezone: string;
  /** Momento de la reserva (o de la inscripción). */
  booked: Date;
  checkIn?: string;
  checkOut?: string;
  /** Fecha del cumpleaños o del aniversario de este año (YYYY-MM-DD). */
  birthday?: string;
  anniversary?: string;
};

/** Momento real en que le toca a un paso, sin acelerar. Null si falta su ancla. */
export function stepDueAt(step: StepDef, a: Anchors): Date | null {
  const day = (d: string | undefined) =>
    d ? localToUtc(d, "00:00", a.timezone) : null;
  const base =
    step.anchor === "booked"
      ? a.booked
      : step.anchor === "check_in"
        ? day(a.checkIn)
        : step.anchor === "check_out"
          ? day(a.checkOut)
          : step.anchor === "birthday"
            ? day(a.birthday)
            : day(a.anniversary);
  if (!base) return null;
  const due = new Date(base.getTime() + step.offsetHours * 3_600_000);
  // Nada sale antes de reservar: lo que tocaba antes sale al reservar.
  return due < a.booked ? a.booked : due;
}

/**
 * Modo acelerado: cada día dura `minutesPerDay` minutos desde que arrancó el viaje. Devuelve el
 * momento real equivalente a un momento del calendario normal.
 */
export function accelerate(
  due: Date,
  startedAt: Date,
  minutesPerDay: number | null,
): Date {
  if (!minutesPerDay) return due;
  const factor = minutesPerDay / 1440;
  const elapsed = Math.max(0, due.getTime() - startedAt.getTime());
  return new Date(startedAt.getTime() + elapsed * factor);
}

export type StepPlan = { step: StepDef; dueAt: Date; index: number };

/** Calendario del viaje, en orden. Los pasos sin ancla quedan afuera. */
export function journeyPlan(
  key: JourneyKey,
  a: Anchors,
  opts: { startedAt: Date; minutesPerDay: number | null },
): StepPlan[] {
  const out: StepPlan[] = [];
  const nights =
    a.checkIn && a.checkOut
      ? Math.round(
          (Date.parse(a.checkOut) - Date.parse(a.checkIn)) / 86_400_000,
        )
      : 0;
  JOURNEYS[key].steps.forEach((step, index) => {
    if (step.minNights && nights < step.minNights) return;
    const due = stepDueAt(step, a);
    if (!due) return;
    out.push({
      step,
      index,
      dueAt: accelerate(due, opts.startedAt, opts.minutesPerDay),
    });
  });
  // El orden del calendario manda; a igual momento, el orden de la definición.
  return out.sort(
    (x, y) => x.dueAt.getTime() - y.dueAt.getTime() || x.index - y.index,
  );
}

/** ¿Llega tarde? En modo acelerado nada llega tarde: los días son minutos. */
export function isLate(
  plan: StepPlan,
  now: Date,
  minutesPerDay: number | null,
): boolean {
  if (minutesPerDay) return false;
  return (
    now.getTime() - plan.dueAt.getTime() > plan.step.skipIfLateHours * 3_600_000
  );
}

const ANCHOR_TEXT: Record<Anchor, [string, string, string]> = {
  // [mismo día, días antes, días después]
  booked: ["al reservar", "", ""],
  check_in: ["el día que llega", "antes de llegar", "después de llegar"],
  check_out: ["el día que se va", "antes de irse", "después de irse"],
  birthday: [
    "el día de su cumpleaños",
    "antes de su cumpleaños",
    "después de su cumpleaños",
  ],
  anniversary: [
    "al año de su llegada",
    "antes del aniversario",
    "después del aniversario",
  ],
};

/** Cuándo sale un paso, en palabras: "2 días antes de llegar, 11 h". */
export function stepWhen(step: StepDef): string {
  const [same, before, after] = ANCHOR_TEXT[step.anchor];
  if (step.anchor === "booked") return same;
  const days = Math.floor(step.offsetHours / 24);
  const hour = step.offsetHours - days * 24;
  const day =
    days === 0
      ? same
      : days === -1
        ? `el día ${before}`
        : days < 0
          ? `${-days} días ${before}`
          : `${days === 1 ? "1 día" : `${days} días`} ${after}`;
  return `${day}, ${hour} h`;
}
