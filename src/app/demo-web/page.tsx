// Web de prueba que imita la web de un hotel: carga /t.js, tiene un formulario y un botón
// de WhatsApp. Sirve para probar el rastreo sin tocar ninguna web real.
import type { Metadata } from "next";
import { ContactForm } from "./contact-form";

export const metadata: Metadata = {
  title: "Web de prueba",
  robots: { index: false, follow: false },
};

const SLUG = /^[a-z0-9-]{2,80}$/;

export default async function DemoWebPage({
  searchParams,
}: PageProps<"/demo-web">) {
  const { p } = await searchParams;
  const slug =
    typeof p === "string" && SLUG.test(p) ? p : "complejo-sierras-demo";
  const waText = encodeURIComponent("Hola! Quiero consultar por una cabaña");

  return (
    <div className="min-h-dvh bg-[#f6f1e9] text-[#2b2520]">
      <script src="/t.js" data-property={slug} data-chat="1" async />
      <p className="bg-[#2b2520] px-4 py-2 text-center text-xs text-white">
        Web de prueba de Full House OS. Simula la web de un hotel para probar el
        rastreo.
      </p>
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5">
        <p className="font-heading text-xl font-semibold">Complejo Sierras</p>
        <a
          href={`https://wa.me/5493515550000?text=${waText}`}
          className="rounded-full bg-[#25d366] px-4 py-2 text-sm font-medium text-white"
          data-testid="whatsapp-button"
          // t.js le suma el código ref: antes de que React cargue; es esperado.
          suppressHydrationWarning
        >
          Escribinos por WhatsApp
        </a>
      </header>
      <section className="mx-auto max-w-5xl px-4 pt-6 pb-10">
        <h1 className="font-heading text-4xl leading-tight font-semibold sm:text-5xl">
          Cabañas con vista a las sierras en Villa General Belgrano
        </h1>
        <p className="mt-4 max-w-2xl text-lg text-[#5b5148]">
          Parrilla propia, pileta climatizada y desayuno serrano. A 2 km del
          centro, a 5 minutos del arroyo.
        </p>
      </section>
      <section className="mx-auto grid max-w-5xl gap-4 px-4 pb-10 sm:grid-cols-3">
        {[
          [
            "Cabaña Arroyo",
            "Para dos, con hogar a leña y deck sobre el arroyo.",
          ],
          [
            "Cabaña Familiar",
            "Dos dormitorios, parrilla propia y vista a las sierras.",
          ],
          [
            "Cabaña Grande",
            "Tres dormitorios y quincho, para familias grandes o grupos.",
          ],
        ].map(([title, text]) => (
          <article key={title} className="rounded-2xl bg-white p-5 shadow-sm">
            <h2 className="font-heading text-lg font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-[#5b5148]">{text}</p>
          </article>
        ))}
      </section>
      <section className="mx-auto max-w-5xl px-4 pb-16">
        <div className="max-w-lg rounded-2xl bg-white p-6 shadow-sm">
          <h2 className="font-heading text-2xl font-semibold">
            Pedí tu cotización
          </h2>
          <p className="mt-1 text-sm text-[#5b5148]">
            Te respondemos por WhatsApp en el día.
          </p>
          <ContactForm />
        </div>
      </section>
    </div>
  );
}
