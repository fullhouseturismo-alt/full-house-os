// Historial de una reserva: traduce cada fila de audit_log a una frase que se entiende en el
// mostrador ("Se movió de Cabaña 2 a Cabaña 5, del 12/01 al 15/01").

export type AuditEntry = {
  action: string;
  diff: unknown;
};

const SOURCE: Record<string, string> = {
  panel: "desde el panel",
  ai: "por el asistente",
  payment: "por un pago",
  import: "por el importador",
  channel: "desde un canal",
  system: "automáticamente",
};

const dm = (d: unknown) =>
  typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d)
    ? `${d.slice(8, 10)}/${d.slice(5, 7)}`
    : "?";

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

export function describeAudit(
  e: AuditEntry,
  unitNames: Record<string, string>,
): string {
  const d = obj(e.diff);
  const by =
    typeof d.source === "string" && SOURCE[d.source]
      ? ` ${SOURCE[d.source]}`
      : "";
  const unit = (id: unknown) =>
    typeof id === "string"
      ? (unitNames[id] ?? "otra unidad")
      : "sin unidad asignada";
  switch (e.action) {
    case "reservation_created":
      return `Se creó la reserva${by}, del ${dm(d.check_in)} al ${dm(d.check_out)}.`;
    case "reservation_moved": {
      const from = obj(d.from);
      const to = obj(d.to);
      const parts: string[] = [];
      if (from.unit_id !== to.unit_id)
        parts.push(`de ${unit(from.unit_id)} a ${unit(to.unit_id)}`);
      if (from.check_in !== to.check_in || from.check_out !== to.check_out)
        parts.push(
          `fechas del ${dm(from.check_in)} al ${dm(from.check_out)} pasaron al ${dm(to.check_in)} al ${dm(to.check_out)}`,
        );
      return `Se movió${by}${parts.length ? `: ${parts.join("; ")}` : ""}.`;
    }
    case "reservation_cancelled":
      return `Se canceló${by}${typeof d.cancel_reason === "string" ? `. Motivo: ${d.cancel_reason.replace(/\.+$/, "")}` : ""}.`;
    case "reservation_no_show":
      return `Se marcó que no vino${by}.`;
    case "reservation_confirmed":
      return `Se confirmó${by}.`;
    case "reservation_checked_in":
      return `Llegó el huésped${by}.`;
    case "reservation_checked_out":
      return `Se fue el huésped${by}.`;
    default:
      return `Cambio registrado${by}.`;
  }
}
