// Un QR por unidad, con el PDF para imprimir todos.
import type { Metadata } from "next";
import QRCode from "qrcode";
import { Section, Tabs } from "@/components/desk/parts";
import { CopyLink } from "@/components/desk/copy-link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Button } from "@/components/ui/button";
import { appUrl } from "@/integrations/mercadopago";
import { getPanelContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CONCIERGE_TABS } from "../tabs";

export const metadata: Metadata = { title: "Códigos QR" };

export default async function QrPage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p)
    return (
      <EmptyState title="Códigos QR" description="Elegí un alojamiento." />
    );
  const db = await createClient();
  const { data } = await db
    .from("units")
    .select("id, name, code")
    .eq("property_id", p.id)
    .eq("active", true);
  const units = (data ?? []).sort((a, b) =>
    a.name.localeCompare(b.name, "es", { numeric: true }),
  );
  const cards = await Promise.all(
    units.map(async (u) => {
      const url = `${appUrl()}/u/${u.code}`;
      return {
        ...u,
        url,
        svg: await QRCode.toDataURL(url, { margin: 1, width: 320 }),
      };
    }),
  );
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Códigos QR"
        description="Uno por unidad. No cambian de un huésped a otro: se imprimen una sola vez."
        actions={
          cards.length > 0 && (
            <Button
              nativeButton={false}
              render={
                <a
                  href={`/api/conserje/qr?alojamiento=${p.id}`}
                  target="_blank"
                  rel="noreferrer"
                />
              }
              data-testid="qr-pdf"
            >
              PDF para imprimir
            </Button>
          )
        }
      />
      <Tabs items={CONCIERGE_TABS} current="/conserje/qr" />
      <p className="mt-5 text-sm text-muted-foreground">
        La primera vez pide el apellido de la reserva y ese celular queda
        habilitado hasta la salida. Si no hay nadie alojado, muestra solo la
        información general.
      </p>
      {cards.length === 0 ? (
        <p className="mt-5 text-sm text-muted-foreground">
          Todavía no hay unidades cargadas.
        </p>
      ) : (
        <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((u) => (
            <li key={u.id} data-testid="qr-card" data-unit={u.name}>
              <Section title={u.name}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={u.svg}
                  alt={`QR de ${u.name}`}
                  className="mx-auto size-44"
                />
                <div className="mt-3 flex flex-wrap items-center justify-center gap-4">
                  <a
                    href={u.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-medium underline underline-offset-2"
                  >
                    Abrir como huésped
                  </a>
                  <CopyLink url={u.url} label="Copiar link" testId="qr-link" />
                </div>
              </Section>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
