// Mensaje que recibe el huésped cuando se acredita la seña: todo lo que necesita para quedarse
// tranquilo, en tono normal. Lo que el hotel no cargó no aparece, así nunca sale un dato vacío.
import { receptionSettings } from "@/domain/pms/reception-settings";
import { botSettingsFrom } from "@/domain/sales/bot-settings";

const DAYS = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
];

function longDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const [y, m, day] = iso.split("-");
  return `${DAYS[d.getUTCDay()]} ${day}/${m}/${y}`;
}

export function depositConfirmedText(i: {
  guestName: string | null;
  hotel: string;
  unitType: string | null;
  checkIn: string;
  checkOut: string;
  /** Ya con formato: "$ 60.000". */
  paid: string;
  /** null si no queda nada por pagar. */
  balance: string | null;
  guestLink: string;
  settings: unknown;
}): string {
  const r = receptionSettings(i.settings);
  const h = botSettingsFrom(i.settings).hotel;
  const nights = Math.round(
    (Date.parse(i.checkOut) - Date.parse(i.checkIn)) / 86_400_000,
  );
  return [
    `¡Listo${i.guestName ? `, ${i.guestName}` : ""}! Recibimos tu seña de ${i.paid} y tu reserva en ${i.hotel} quedó confirmada.`,
    `${i.unitType ?? "Tu unidad"}, ${nights} ${nights === 1 ? "noche" : "noches"}: entrás el ${longDate(i.checkIn)} desde las ${r.check_in_time} y salís el ${longDate(i.checkOut)} hasta las ${r.check_out_time}.`,
    i.balance
      ? `Saldo: ${i.balance}${h.balance ? ` (${h.balance})` : ""}.`
      : "No te queda saldo por pagar.",
    h.contact ? `Te recibe: ${h.contact}.` : "",
    h.location ? `Cómo llegar: ${h.location}` : "",
    `Acá tenés todo lo de tu estadía: ${i.guestLink}`,
    h.ask_invoice ? "¿Necesitás factura A o B?" : "",
  ]
    .filter(Boolean)
    .join("\n");
}
