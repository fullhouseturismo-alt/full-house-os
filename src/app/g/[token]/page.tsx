// Inicio del huésped: su reserva y el acceso al check-in online. El conserje se suma el día 15.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/button-link";
import { formatLongDate } from "@/lib/dates";
import { guestStay } from "@/lib/guest-link";

export const metadata: Metadata = { title: "Tu estadía" };

const day = (d: string) => formatLongDate(`${d}T12:00:00Z`);

export default async function GuestHome({ params }: PageProps<"/g/[token]">) {
  const { token } = await params;
  const s = await guestStay(token);
  if (!s) notFound();
  const { reservation: r, property, settings } = s;
  return (
    <>
      <header>
        <p className="text-sm text-muted-foreground">{property.city}</p>
        <h1 className="font-heading text-3xl font-semibold">{property.name}</h1>
        <p className="mt-2">Hola{r.guests?.first_name ? `, ${r.guests.first_name}` : ""}. Esta es tu reserva.</p>
      </header>
      <dl className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm" data-testid="guest-stay">
        <div>
          <dt className="text-muted-foreground">Llegada</dt>
          <dd className="font-medium first-letter:uppercase">{day(r.check_in)}, desde las {settings.check_in_time}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Salida</dt>
          <dd className="font-medium first-letter:uppercase">{day(r.check_out)}, hasta las {settings.check_out_time}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Unidad</dt>
          <dd className="font-medium">{r.unit_types?.name}</dd>
        </div>
      </dl>
      {!s.open ? (
        <p className="text-sm text-muted-foreground">Esta reserva ya no está activa. Si tenés dudas, escribile al alojamiento.</p>
      ) : s.completed ? (
        <p className="rounded-lg border border-success/50 bg-success/10 px-4 py-3 text-sm" data-testid="guest-checkin-done">
          Tu check-in online está listo. Si hay que corregir algo, avisá en recepción.
        </p>
      ) : (
        <div className="space-y-2">
          <ButtonLink href={`/g/${token}/checkin`} className="h-11 w-full">
            Hacer el check-in online
          </ButtonLink>
          <p className="text-center text-xs text-muted-foreground">Lleva dos minutos y cuando llegás solo retirás la llave.</p>
        </div>
      )}
    </>
  );
}
