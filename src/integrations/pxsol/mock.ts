// Pxsol simulado (PXSOL_MODE=mock): reservas plausibles por tipo de habitación, siempre las
// mismas para el mismo hotel y la misma semana, así la sincronización no cambia en cada corrida.
// Incluye una cancelada para probar que no bloquea.
import { addDays, format, parseISO } from "date-fns";
import { createHash } from "node:crypto";
import type { PxsolRange, PxsolReader, PxsolReservation } from "./types";

function bytes(seed: string): number[] {
  return [...createHash("sha256").update(seed).digest()];
}

export function mockPxsolReservations(
  hotelKey: string,
  roomTypeIds: string[],
  range: PxsolRange,
): PxsolReservation[] {
  const out: PxsolReservation[] = [];
  const start = parseISO(range.from);
  const channels = ["Booking.com", "Motor propio", "Despegar", "Expedia"];
  roomTypeIds.forEach((roomTypeId, t) => {
    const b = bytes(`${hotelKey}:${roomTypeId}`);
    let offset = 2 + (b[0]! % 6);
    for (let i = 0; i < 3; i++) {
      const nights = 1 + (b[1 + i]! % 4);
      const checkIn = addDays(start, offset);
      const checkOut = addDays(checkIn, nights);
      const checkOutIso = format(checkOut, "yyyy-MM-dd");
      if (checkOutIso > range.to) break;
      out.push({
        id: `PX-${b[4]!.toString(16)}${t}${i}-${format(checkIn, "MMdd")}`,
        roomTypeId,
        checkIn: format(checkIn, "yyyy-MM-dd"),
        checkOut: checkOutIso,
        status: i === 2 ? "cancelled" : "confirmed",
        rooms: 1,
        channel: channels[b[5 + i]! % channels.length],
      });
      offset += nights + 3 + (b[8 + i]! % 5);
    }
  });
  return out;
}

export function mockPxsolReader(
  hotelKey: string,
  roomTypeIds: string[],
): PxsolReader {
  return {
    kind: "mock",
    async listReservations(range) {
      return mockPxsolReservations(hotelKey, roomTypeIds, range);
    },
  };
}
