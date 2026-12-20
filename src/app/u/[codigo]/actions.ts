"use server";
// Abre la estadía en curso de la unidad si el apellido coincide.
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { openStay, unitByCode, unitCookie } from "@/lib/unit-link";

export type OpenState = { error: string } | null;

const TEXT = {
  no_stay:
    "Ahora no hay una estadía abierta en esta unidad. Si recién llegás, hacé el check-in en recepción.",
  wrong:
    "Ese apellido no coincide con la reserva. Probá con el de la persona que reservó.",
  blocked:
    "Demasiados intentos. Esperá 15 minutos o pedile el link a recepción.",
};

export async function openStayAction(
  _: OpenState,
  fd: FormData,
): Promise<OpenState> {
  const code = String(fd.get("code") ?? "");
  const surname = String(fd.get("surname") ?? "").slice(0, 80);
  const v = await unitByCode(code);
  if (!v)
    return { error: "Este código ya no está activo. Avisá en recepción." };
  const ip =
    (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const r = await openStay(v, surname, ip);
  if (!r.ok) return { error: TEXT[r.reason] };
  (await cookies()).set(unitCookie(code), r.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: `/u/${code}`,
    expires: r.until,
  });
  redirect(`/g/${r.token}`);
}
