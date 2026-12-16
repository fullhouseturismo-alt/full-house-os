"use server";
// Alta en la lista de emails desde la web del hotel y su confirmación.
import * as Sentry from "@sentry/nextjs";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { loadWebProperty } from "@/domain/booking-engine/property";
import { emailSettings } from "@/domain/email/settings";
import { confirmSignup, createSignup, signupText } from "@/domain/email/signup";
import { sendSignupEmail } from "@/integrations/email-signup";
import { rateLimit } from "@/lib/rate-limit";
import { createServiceReader } from "@/lib/supabase/server";

export type SignupState =
  | { ok: true; message: string; demoLink?: string }
  | {
      ok: false;
      message: string;
      values: { first_name: string; email: string };
    }
  | null;

export async function signupAction(
  _prev: SignupState,
  fd: FormData,
): Promise<SignupState> {
  const get = (k: string) =>
    String(fd.get(k) ?? "")
      .trim()
      .slice(0, 200);
  const values = { first_name: get("first_name"), email: get("email") };
  const fail = (message: string): SignupState => ({
    ok: false,
    message,
    values,
  });
  const db = await createServiceReader();
  const p = await loadWebProperty(db, get("slug"));
  if (!p) return fail("Este alojamiento no está recibiendo altas.");
  if (fd.get("consent") !== "on")
    return fail("Marcá la casilla para poder escribirte.");
  // Un robot completó el campo escondido: se le dice que sí y no se guarda nada.
  if (get("web")) return { ok: true, message: "Listo." };
  const ip =
    (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  if (!rateLimit(`signup:${ip ?? "local"}:${p.id}`, 10, 10 * 60_000))
    return fail("Hubo muchos intentos seguidos. Probá en unos minutos.");
  try {
    const s = await createSignup(db, {
      orgId: p.orgId,
      propertyId: p.id,
      email: values.email,
      firstName: values.first_name,
      textShown: signupText(p.name),
      ip: z.ipv4().or(z.ipv6()).nullable().catch(null).parse(ip),
    });
    if (!s) return fail("Revisá el email: parece mal escrito.");
    const { data } = await db
      .from("properties")
      .select("settings")
      .eq("id", p.id)
      .single();
    if (!emailSettings(data?.settings).double_opt_in) {
      await confirmSignup(db, { id: s.id, propertyId: p.id }, false, p.isDemo);
      return { ok: true, message: `Listo, ya estás en la lista de ${p.name}.` };
    }
    const link = `/r/${p.slug}/novedades/${s.id}`;
    if (s.isNew) {
      const r = await sendSignupEmail(db, p, {
        id: s.id,
        email: s.email,
        firstName: values.first_name,
      });
      if (r.status === "failed" || (r.status === "simulated" && !p.isDemo)) {
        Sentry.captureMessage("No salió el email de confirmación de alta", {
          level: "error",
          tags: { area: "email" },
          extra: {
            propertyId: p.id,
            why: r.status === "failed" ? r.error : "envío sin activar",
          },
        });
        return fail(
          "No pudimos mandarte el email para confirmar. Probá más tarde.",
        );
      }
    }
    return {
      ok: true,
      message:
        "Te mandamos un email para confirmar. Abrilo y tocá el botón para quedar en la lista.",
      ...(p.isDemo ? { demoLink: link } : {}),
    };
  } catch (err) {
    Sentry.captureException(err, { tags: { area: "email" } });
    return fail("No pudimos anotarte. Probá de nuevo en un rato.");
  }
}

export async function confirmSignupAction(fd: FormData): Promise<void> {
  const db = await createServiceReader();
  const p = await loadWebProperty(db, String(fd.get("slug") ?? ""));
  const id = z.uuid().safeParse(fd.get("id"));
  if (!p || !id.success) throw new Error("Ese link ya no sirve.");
  const r = await confirmSignup(
    db,
    { id: id.data, propertyId: p.id },
    true,
    p.isDemo,
  );
  if (r === "not_found") throw new Error("Ese link ya no sirve.");
  redirect(`/r/${p.slug}/novedades?listo=1`);
}
