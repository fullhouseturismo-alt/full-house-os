// Qué reserva web tiene a medias este navegador. Sirve para que su propia fecha guardada no le aparezca
// como ocupada si vuelve atrás, y para soltarla si elige otra.
import { cookies } from "next/headers";
import { z } from "zod";

export const HOLD_COOKIE = "fhos_reserva";

export async function ownQuoteId(): Promise<string | null> {
  return (
    z.uuid().safeParse((await cookies()).get(HOLD_COOKIE)?.value).data ?? null
  );
}
