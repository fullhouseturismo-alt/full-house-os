// QR pegado en la unidad. Con estadía en curso pide el apellido y abre el conserje; si ese celular ya
// entró, va directo. Sin nadie alojado muestra solo la información general, sin wifi ni nombres.
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Section } from "@/components/desk/parts";
import { GuestInfo } from "@/components/guest/info";
import { GuestShell } from "@/components/guest/shell";
import { bookingEngineSettings } from "@/domain/booking-engine/settings";
import { conciergeSettings } from "@/domain/concierge/settings";
import { receptionSettings } from "@/domain/pms/reception-settings";
import { unitByCode, unitCookie } from "@/lib/unit-link";
import { OpenForm } from "./open-form";

export const metadata: Metadata = { title: "Tu alojamiento" };

export default async function UnitPage({ params }: PageProps<"/u/[codigo]">) {
  const { codigo } = await params;
  const v = await unitByCode(codigo);
  if (!v) notFound();
  const saved = (await cookies()).get(unitCookie(codigo))?.value;
  // La llave guardada solo sirve para la estadía de ahora: con otro huésped, pide el apellido.
  if (saved && v.stay?.guest_token === saved) redirect(`/g/${saved}`);
  const { property } = v;
  return (
    <GuestShell
      name={property.name}
      city={property.city}
      settings={property.settings}
    >
      <h1 className="font-heading text-2xl font-semibold">{v.unit.name}</h1>
      {v.stay ? (
        <Section title="Entrá a tu estadía">
          <p className="mb-3 text-sm text-muted-foreground">
            Pedí lo que necesites, mirá el wifi y hablá con recepción. Es una
            sola vez: este celular queda habilitado hasta tu salida.
          </p>
          <OpenForm code={codigo} />
        </Section>
      ) : (
        <p
          className="rounded-lg border border-border bg-card px-4 py-3 text-sm"
          data-testid="qr-empty"
        >
          Cuando hagas el check-in en recepción, desde este código vas a poder
          pedir lo que necesites.
        </p>
      )}
      <GuestInfo
        concierge={conciergeSettings(property.settings)}
        reception={receptionSettings(property.settings)}
        whatsapp={bookingEngineSettings(property.settings).whatsapp}
        kids={false}
      />
    </GuestShell>
  );
}
