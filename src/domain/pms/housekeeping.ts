// Tablero de limpieza del día: se arma solo con las reservas. Salida = limpieza completa, ocupada =
// repaso, y primero lo que espera una llegada, por horario.
export type UnitStatus = "dirty" | "clean" | "inspected" | "out_of_service";
export const UNIT_STATUS: Record<UnitStatus, string> = {
  dirty: "Sucia",
  clean: "Limpia",
  inspected: "Revisada",
  out_of_service: "Fuera de servicio",
};

export type BoardStay = {
  unitId: string;
  checkIn: string;
  checkOut: string;
  status: "confirmed" | "checked_in" | "checked_out";
  arrivalTime: string | null;
};
export type BoardUnit = {
  id: string;
  name: string;
  typeName: string;
  status: UnitStatus;
};
export type BoardJob = "departure" | "stayover" | "pending" | "none";
export const JOB_LABEL: Record<BoardJob, string> = {
  departure: "Limpieza completa",
  stayover: "Repaso",
  pending: "Quedó sucia",
  none: "Sin tarea",
};

export type BoardRow = {
  unitId: string;
  name: string;
  typeName: string;
  status: UnitStatus;
  job: BoardJob;
  /** El huésped que se va todavía está adentro. */
  waitingCheckout: boolean;
  /** Hora de la llegada de ese día ("15:00"), "" si no avisó, null si no llega nadie. */
  arrival: string | null;
  done: boolean;
};

export const isReady = (s: UnitStatus) => s === "clean" || s === "inspected";

export function buildBoard(input: {
  date: string;
  today: string;
  units: BoardUnit[];
  stays: BoardStay[];
  /** Unidades que alguien marcó limpias hoy. */
  cleanedToday: Set<string>;
}): BoardRow[] {
  const isToday = input.date === input.today;
  const rows = input.units.map((u): BoardRow => {
    const mine = input.stays.filter((s) => s.unitId === u.id);
    // Para mañana cuenta también quien hoy todavía no llegó; para hoy, solo quien estuvo de verdad.
    const real = (s: BoardStay) => !isToday || s.status !== "confirmed";
    const leaving = mine.find((s) => s.checkOut === input.date && real(s));
    const arriving = mine.find(
      (s) => s.checkIn === input.date && s.status === "confirmed",
    );
    const staying = mine.find(
      (s) =>
        s.checkIn < input.date &&
        s.checkOut > input.date &&
        real(s) &&
        s.status !== "checked_out",
    );
    const job: BoardJob = leaving
      ? "departure"
      : staying
        ? "stayover"
        : isToday && u.status === "dirty"
          ? "pending"
          : "none";
    const waitingCheckout = isToday && leaving?.status === "checked_in";
    const done =
      isToday &&
      job !== "none" &&
      (job === "stayover"
        ? input.cleanedToday.has(u.id)
        : isReady(u.status) && !waitingCheckout);
    return {
      unitId: u.id,
      name: u.name,
      typeName: u.typeName,
      status: u.status,
      job,
      waitingCheckout,
      arrival: arriving ? (arriving.arrivalTime?.slice(0, 5) ?? "") : null,
      done,
    };
  });
  const rank = (r: BoardRow) => {
    if (r.status === "out_of_service") return 5;
    if (r.done) return 4;
    if (r.job === "none") return 3;
    if (r.arrival !== null) return 0;
    return r.job === "stayover" ? 2 : 1;
  };
  return rows.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.arrival || "99").localeCompare(b.arrival || "99") ||
      a.name.localeCompare(b.name, "es", { numeric: true }),
  );
}
