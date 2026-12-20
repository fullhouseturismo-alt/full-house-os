// Check-in online: datos de los pasajeros, hora de llegada, normas y firma. Una vez enviado no
// vuelve a mostrar los datos: si el link se reenvía, nadie ve documentos.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RegistrationForm } from "@/components/desk/registration-form";
import { GuestOffers } from "@/components/guest/offers";
import { guestOffers } from "@/lib/guest-offers";
import { orderOfferAction, seenOfferAction } from "../actions";
import { guestStay } from "@/lib/guest-link";

export const metadata: Metadata = { title: "Check-in online" };

export default async function CheckinPage({
  params,
}: PageProps<"/g/[token]/checkin">) {
  const { token } = await params;
  const s = await guestStay(token);
  if (!s) notFound();
  const { reservation: r, settings } = s;
  const extra = Math.min(Math.max(r.adults + r.children - 1, 0), 9);
  // Con el check-in hecho es buen momento para sumar algo a la estadía.
  const offers = s.completed ? await guestOffers(s) : null;
  return (
    <>
      <header>
        <Link
          href={`/g/${token}`}
          className="text-sm text-muted-foreground underline-offset-2 hover:underline"
        >
          {s.property.name}
        </Link>
        <h1 className="mt-1 font-heading text-3xl font-semibold">
          Check-in online
        </h1>
      </header>
      {s.completed ? (
        <>
          <div
            className="rounded-lg border border-success/50 bg-success/10 px-4 py-3 text-sm"
            data-testid="checkin-done"
          >
            <p className="font-medium">Listo, ya tenemos tus datos.</p>
            <p className="mt-1">
              Cuando llegues, pasá por recepción a buscar la llave. Si hay que
              corregir algo, avisá ahí.
            </p>
          </div>
          {offers && (
            <GuestOffers
              token={token}
              {...offers}
              order={orderOfferAction}
              seen={seenOfferAction}
            />
          )}
        </>
      ) : !s.open ? (
        <p className="text-sm text-muted-foreground">
          Esta reserva ya no está activa. Si tenés dudas, escribile al
          alojamiento.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            El registro de pasajeros es obligatorio en los alojamientos
            turísticos. Completalo ahora y te ahorrás el trámite al llegar.
          </p>
          <RegistrationForm
            endpoint={`/api/g/${token}/checkin`}
            settings={{
              fields: settings.fields,
              ask_photo: settings.ask_photo,
              house_rules: settings.house_rules,
            }}
            initial={Array.from({ length: extra + 1 }, () => ({}))}
            arrivalTime={r.arrival_time?.slice(0, 5) ?? ""}
            online
          />
        </>
      )}
    </>
  );
}
