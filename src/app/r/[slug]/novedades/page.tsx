// Formulario de alta para la web del hotel. La casilla nunca viene marcada y se guarda el texto que vio.
import type { Metadata } from "next";
import { signupText } from "@/domain/email/signup";
import { getWebProperty, Notice, Shell } from "../shared";
import { SignupForm } from "./form";

export async function generateMetadata({
  params,
}: PageProps<"/r/[slug]/novedades">): Promise<Metadata> {
  const p = await getWebProperty((await params).slug);
  return { title: `Novedades de ${p.name}`, robots: { index: false } };
}

export default async function SignupPage({
  params,
  searchParams,
}: PageProps<"/r/[slug]/novedades">) {
  const { slug } = await params;
  const { marco, listo } = await searchParams;
  const p = await getWebProperty(slug);
  const frame = marco === "1";
  return (
    <Shell
      property={p}
      lang="es"
      langHref={(l) => `/r/${p.slug}${l === "es" ? "" : `?lang=${l}`}`}
      frame={frame}
    >
      <div className="mx-auto max-w-md space-y-4">
        <h1 className="font-heading text-2xl font-semibold">
          Enterate primero
        </h1>
        {listo === "1" ? (
          <Notice testId="alta-lista">
            <p>Listo, ya estás en la lista de {p.name}.</p>
          </Notice>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Propuestas y fechas especiales de {p.name}, como mucho una vez por
              semana.
            </p>
            <SignupForm slug={p.slug} consent={signupText(p.name)} />
          </>
        )}
      </div>
    </Shell>
  );
}
