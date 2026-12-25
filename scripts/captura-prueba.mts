// Regenera las capturas de Booking de ejemplo de docs/capturas-prueba (la demo, 9 al 12/3/2027).
import { writeFileSync } from "node:fs";
import { bookingCapture } from "../tests/helpers/booking-capture";

for (const total of ["235.000", "210.000"])
  writeFileSync(
    `docs/capturas-prueba/booking-${total.replace(".", "")}.png`,
    await bookingCapture([
      "Booking.com",
      "Complejo Sierras Demo",
      "Cabaña Arroyo",
      "Entrada: mar 9 mar 2027",
      "Salida: vie 12 mar 2027",
      "2 adultos",
      `Total $ ${total} (impuestos incluidos)`,
    ]),
  );
