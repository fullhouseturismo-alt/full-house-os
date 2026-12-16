// Confirmación del alta desde el email. Abrir el link no alcanza: los antivirus abren todos los links,
// así que hay que tocar el botón.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { createServiceReader } from "@/lib/supabase/server";
import { getWebProperty, primaryButton, Shell } from "../../shared";
import { confirmSignupAction } from "../actions";

export const metadata: Metadata = {
  title: "Confirmar",
  robots: { index: false },
  referrer: "no-referrer",
};

export default async function ConfirmSignupPage({
  params,
}: PageProps<"/r/[slug]/novedades/[id]">) {
  const { slug, id } = await params;
  const p = await getWebProperty(slug);
  if (!z.uuid().safeParse(id).success) notFound();
  const db = await createServiceReader();
  const { data } = await db
    .from("email_signups")
    .select("id, status, text_shown")
    .eq("id", id)
    .eq("property_id", p.id)
    .maybeSingle();
  if (!data) notFound();
  return (
    <Shell
      property={p}
      lang="es"
      langHref={(l) => `/r/${p.slug}${l === "es" ? "" : `?lang=${l}`}`}
    >
      <div className="mx-auto max-w-md space-y-4">
        <h1 className="font-heading text-2xl font-semibold">
          {data.status === "confirmed"
            ? "Ya estás en la lista"
            : "Falta un paso"}
        </h1>
        {data.status === "confirmed" ? (
          <p>Confirmaste tu email. No hace falta nada más.</p>
        ) : (
          <form action={confirmSignupAction} className="space-y-4">
            <input type="hidden" name="slug" value={p.slug} />
            <input type="hidden" name="id" value={data.id} />
            <p>{data.text_shown}</p>
            <button type="submit" className={primaryButton}>
              Confirmar mi email
            </button>
          </form>
        )}
      </div>
    </Shell>
  );
}
