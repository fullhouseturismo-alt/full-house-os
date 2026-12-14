// Asistente de migración de un hotel al channel manager de Full House (docs/PMS.md, "Migración de
// un hotel"). Calcula el estado de cada paso con los datos que ya hay en la base y con las marcas
// manuales que deja el dueño (guardadas en properties.settings.migration). Puro.
import { z } from "zod";

export type StepStatus = "done" | "in_progress" | "pending" | "blocked";

export const STEP_STATUS_LABEL: Record<StepStatus, string> = {
  done: "Listo",
  in_progress: "A medias",
  pending: "Falta",
  blocked: "Esperando pasos anteriores",
};

/** Marcas manuales del asistente. Se guardan con fecha y quién las puso. */
export const MANUAL_MARKS = [
  "future_imported",
  "old_cm_disconnected",
  "availability_verified",
] as const;
export type ManualMark = (typeof MANUAL_MARKS)[number];

const markSchema = z.object({ at: z.string(), by: z.string().optional() });
export type MarkValue = z.infer<typeof markSchema>;

const migrationSchema = z
  .object({
    future_imported: markSchema.nullable().optional(),
    old_cm_disconnected: markSchema.nullable().optional(),
    availability_verified: markSchema.nullable().optional(),
  })
  .partial();
export type MigrationMarks = Partial<Record<ManualMark, MarkValue | null>>;

/** Lee properties.settings.migration sin confiar en su forma. */
export function readMigrationMarks(settings: unknown): MigrationMarks {
  if (typeof settings !== "object" || settings === null) return {};
  const raw = (settings as Record<string, unknown>).migration;
  const parsed = migrationSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : {};
}

/** Devuelve settings con la marca puesta o sacada, sin tocar las demás claves. */
export function withMigrationMark(
  settings: unknown,
  mark: ManualMark,
  value: MarkValue | null,
): Record<string, unknown> {
  const base =
    typeof settings === "object" &&
    settings !== null &&
    !Array.isArray(settings)
      ? { ...(settings as Record<string, unknown>) }
      : {};
  const marks = { ...readMigrationMarks(base), [mark]: value };
  return { ...base, migration: marks };
}

export const MIGRATION_HORIZON_DAYS = 90;

export type MigrationFacts = {
  unitTypes: number;
  activeUnits: number;
  activeRatePlans: number;
  /** Celdas (tipo de unidad x noche) con precio en los próximos 90 días, en el plan principal. */
  ratedCells: number;
  futureReservations: number;
  channex: {
    status: "pending" | "active" | "error" | "disconnected";
    mappingComplete: boolean;
    mappedCount: number;
    mappingTotal: number;
  } | null;
  sourceOfTruth: "internal" | "channex" | "pxsol" | "ical_only";
  marks: MigrationMarks;
};

export type MigrationStep = {
  n: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  title: string;
  explain: string;
  status: StepStatus;
  detail: string;
  /** Marca manual que cierra el paso, si la tiene. */
  manual?: ManualMark;
};

export function migrationSteps(f: MigrationFacts): MigrationStep[] {
  const s1: StepStatus =
    f.unitTypes > 0 && f.activeUnits > 0
      ? "done"
      : f.unitTypes > 0
        ? "in_progress"
        : "pending";

  const totalCells = f.unitTypes * MIGRATION_HORIZON_DAYS;
  const s2: StepStatus =
    f.activeRatePlans === 0 || totalCells === 0 || f.ratedCells === 0
      ? "pending"
      : f.ratedCells >= totalCells
        ? "done"
        : "in_progress";
  const pct =
    totalCells > 0
      ? Math.floor((Math.min(f.ratedCells, totalCells) * 100) / totalCells)
      : 0;

  const s3: StepStatus = f.marks.future_imported
    ? "done"
    : f.futureReservations > 0
      ? "in_progress"
      : "pending";

  const s4: StepStatus = f.marks.old_cm_disconnected ? "done" : "pending";

  const ch = f.channex;
  const s5: StepStatus =
    ch && ch.status === "active" && ch.mappingComplete
      ? "done"
      : ch && ch.status !== "disconnected"
        ? "in_progress"
        : "pending";

  const s6: StepStatus = f.marks.availability_verified
    ? "done"
    : s5 === "done"
      ? "pending"
      : "blocked";

  const previousDone = [s1, s2, s3, s4, s5, s6].every((s) => s === "done");
  const s7: StepStatus =
    f.sourceOfTruth === "channex"
      ? "done"
      : previousDone
        ? "pending"
        : "blocked";

  const reservations =
    f.futureReservations === 1
      ? "Hay 1 reserva futura cargada."
      : `Hay ${f.futureReservations} reservas futuras cargadas.`;

  return [
    {
      n: 1,
      title: "Unidades y tipos cargados",
      explain:
        "Cada cabaña o habitación tiene que estar cargada con su tipo (por ejemplo, Cabaña 4 personas).",
      status: s1,
      detail:
        f.unitTypes === 0
          ? "Todavía no hay tipos de unidad."
          : `${f.unitTypes} ${f.unitTypes === 1 ? "tipo" : "tipos"} y ${f.activeUnits} ${f.activeUnits === 1 ? "unidad activa" : "unidades activas"}.`,
    },
    {
      n: 2,
      title: `Tarifas de los próximos ${MIGRATION_HORIZON_DAYS} días`,
      explain: "Sin precio cargado, las OTAs no pueden vender esas noches.",
      status: s2,
      detail:
        f.activeRatePlans === 0
          ? "No hay planes de tarifa activos."
          : `${pct}% de las noches tienen precio.`,
    },
    {
      n: 3,
      title: "Reservas futuras importadas",
      explain:
        "Pasá todas las reservas que ya tenés tomadas, de cualquier canal, para que no se vuelvan a vender esas noches.",
      status: s3,
      detail: f.marks.future_imported
        ? `${reservations} Confirmaste que están todas.`
        : reservations,
      manual: "future_imported",
    },
    {
      n: 4,
      title: "Desconectar el channel manager anterior",
      explain:
        "Entrá al sistema que usabas antes y desconectá cada OTA. Si quedan los dos conectados, se pisan la disponibilidad.",
      status: s4,
      detail: f.marks.old_cm_disconnected
        ? "Marcado como hecho."
        : "Lo hacés vos en el otro sistema y lo marcás acá.",
      manual: "old_cm_disconnected",
    },
    {
      n: 5,
      title: "Conectar Channex y mapear",
      explain:
        "Cada tipo de unidad y cada plan tiene que tener su par del otro lado.",
      status: s5,
      detail: !ch
        ? "Todavía no está conectado."
        : ch.mappingTotal === 0
          ? "Conectado, sin nada para mapear todavía."
          : `${ch.mappedCount} de ${ch.mappingTotal} mapeados.`,
    },
    {
      n: 6,
      title: "Verificar disponibilidad canal por canal",
      explain:
        "Abrí cada OTA (Booking, Airbnb, la que uses) y fijate que muestre las mismas noches libres y los mismos precios que acá.",
      status: s6,
      detail: f.marks.availability_verified
        ? "Marcado como verificado."
        : s6 === "blocked"
          ? "Primero terminá el paso 5."
          : "Revisalo y marcalo acá.",
      manual: "availability_verified",
    },
    {
      n: 7,
      title: "Activar",
      explain:
        "Desde ese momento Full House OS manda la disponibilidad y las tarifas a todos los canales y recibe sus reservas.",
      status: s7,
      detail:
        s7 === "done"
          ? "Activo: Channex es la fuente de verdad."
          : s7 === "blocked"
            ? "Se habilita cuando los pasos 1 a 6 estén listos."
            : "Todo listo para activar.",
    },
  ];
}

/** Cuántos pasos están listos y cuál es el próximo a mirar. */
export function migrationProgress(steps: MigrationStep[]): {
  done: number;
  total: number;
  next: MigrationStep | null;
} {
  const done = steps.filter((s) => s.status === "done").length;
  const next = steps.find((s) => s.status !== "done") ?? null;
  return { done, total: steps.length, next };
}
