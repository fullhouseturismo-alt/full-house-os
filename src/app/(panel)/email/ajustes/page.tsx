// Ajustes de email: el dominio desde donde sale, el pie y el formulario de alta para la web del hotel.
import type { Metadata } from "next";
import { Mail } from "lucide-react";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { accountDailyLimit, FIRST_DAY } from "@/domain/email/pace";
import { emailSettings } from "@/domain/email/settings";
import { appUrl } from "@/integrations/mercadopago";
import { isResendLive } from "@/integrations/resend";
import { DnsRecord } from "@/integrations/resend/domains";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { CopyField } from "../../motor-reservas/client";
import {
  addDomainAction,
  checkDomainAction,
  saveEmailSettingsAction,
} from "../actions";
import { EMAIL_TABS, loadEmailProperty } from "../data";
import { OnlyManagers } from "../parts";

export const metadata: Metadata = { title: "Ajustes de email" };

const STATUS: Record<string, string> = {
  verified: "Verificado",
  pending: "Falta verificar",
  failed: "No se pudo verificar",
};

export default async function EmailSettingsPage() {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return (
      <EmptyState
        icon={<Mail />}
        title="Ajustes de email"
        description="Elegí un alojamiento."
      />
    );
  const db = await createClient();
  const [property, { data: d }] = await Promise.all([
    loadEmailProperty(db, current.id),
    db
      .from("email_domains")
      .select(
        "domain, status, records, last_checked_at, last_error, from_name, from_email, resend_domain_id",
      )
      .eq("property_id", current.id)
      .limit(1)
      .maybeSingle(),
  ]);
  const editable = canManage(ctx, current.orgId, current.id);
  const s = emailSettings(property.settings);
  const records = DnsRecord.array()
    .catch([])
    .parse(d?.records ?? []);
  const example =
    !d?.resend_domain_id || d.resend_domain_id.startsWith("simulado-");
  const app = appUrl();
  const page = `${app}/r/${current.slug}/novedades`;
  const embed = `<div data-fhos-novedades="${current.slug}"></div>\n<script src="${app}/reservas.js" async></script>`;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Ajustes de email"
        description="Desde qué dirección salen los emails y cómo se suma gente a la lista."
      />
      <Tabs items={EMAIL_TABS} current="/email/ajustes" />

      <Section
        title="Dominio"
        testId="dominio"
        aside={
          d && (
            <Badge variant={d.status === "verified" ? "default" : "outline"}>
              {STATUS[d.status] ?? d.status}
            </Badge>
          )
        }
      >
        {!d ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              El dominio es lo que va después de la arroba. Conviene usar uno
              aparte para esto, como mail.tuhotel.com: así, si algo sale mal, tu
              correo de todos los días no se afecta.
            </p>
            {editable ? (
              <ActionForm
                action={addDomainAction}
                submit="Agregar dominio"
                hidden={{ propertyId: current.id }}
                testId="agregar-dominio"
                keep
              >
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Dominio" htmlFor="domain">
                    <Input
                      id="domain"
                      name="domain"
                      required
                      placeholder="mail.tuhotel.com"
                      autoCapitalize="none"
                    />
                  </Field>
                  <Field label="Dirección, antes de la arroba" htmlFor="user">
                    <Input
                      id="user"
                      name="user"
                      required
                      defaultValue="hola"
                      autoCapitalize="none"
                    />
                  </Field>
                  <Field label="Nombre que ve el huésped" htmlFor="fromName">
                    <Input
                      id="fromName"
                      name="fromName"
                      defaultValue={current.name}
                      maxLength={80}
                    />
                  </Field>
                </div>
              </ActionForm>
            ) : (
              <OnlyManagers />
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm">
              Los emails salen como <strong>{d.from_name}</strong>, desde{" "}
              <strong className="break-all">{d.from_email}</strong>.
            </p>
            {current.isDemo ? (
              <p className="text-sm text-muted-foreground">
                Dominio de ejemplo de la demostración: no manda emails.
              </p>
            ) : (
              <>
                {d.status !== "verified" && (
                  <ol className="list-decimal space-y-1 pl-5 text-sm">
                    <li>
                      Entrá a donde compraste el dominio (NIC, DonWeb, GoDaddy,
                      Cloudflare) y buscá la sección DNS.
                    </li>
                    <li>
                      Agregá cada registro de abajo, copiando el nombre y el
                      valor tal cual. Si el panel agrega solo tu dominio al
                      final del nombre, no lo repitas.
                    </li>
                    <li>
                      Volvé acá y tocá Verificar. Puede tardar desde unos
                      minutos hasta unas horas.
                    </li>
                  </ol>
                )}
                {example && (
                  <p
                    className="rounded-lg border border-warning/60 bg-warning/10 px-3 py-2 text-sm"
                    data-testid="registros-ejemplo"
                  >
                    Los registros de abajo son de ejemplo, no los cargues: falta
                    activar el envío real en Full House OS. Cuando esté, tocá
                    Verificar y aparecen los verdaderos.
                  </p>
                )}
                <ul className="space-y-3">
                  {records.map((r) => (
                    <li
                      key={`${r.record}-${r.type}-${r.name}`}
                      className="space-y-3 rounded-lg border border-border p-3"
                      data-testid="registro-dns"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="font-medium">
                          {r.record}, tipo {r.type}
                          {r.priority != null && `, prioridad ${r.priority}`}
                        </span>
                        <Badge variant={r.ok ? "default" : "outline"}>
                          {r.ok ? "Bien" : "Falta"}
                        </Badge>
                      </div>
                      <CopyField
                        label="Nombre"
                        value={r.name}
                        testId="dns-nombre"
                      />
                      <CopyField
                        label="Valor"
                        value={r.value}
                        testId="dns-valor"
                      />
                    </li>
                  ))}
                </ul>
                {d.last_error && (
                  <p role="alert" className="text-sm text-destructive">
                    {d.last_error}
                  </p>
                )}
                {editable && (
                  <ActionForm
                    action={checkDomainAction}
                    submit="Verificar"
                    hidden={{ propertyId: current.id }}
                    testId="verificar-dominio"
                  />
                )}
                {d.last_checked_at && (
                  <p className="text-xs text-muted-foreground">
                    Último control: {formatDateTime(d.last_checked_at)}
                  </p>
                )}
              </>
            )}
          </div>
        )}
        <p className="mt-4 text-xs text-muted-foreground">
          Un dominio nuevo arranca con {FIRST_DAY} emails por día y duplica cada
          día de envío, para que Gmail no lo mande a spam. Tope actual de la
          cuenta: {accountDailyLimit()} por día entre todos los hoteles.
          {!isResendLive() && " El envío real todavía no está activado."}
        </p>
      </Section>

      <Section title="Pie del email y altas">
        {editable ? (
          <ActionForm
            action={saveEmailSettingsAction}
            submit="Guardar"
            hidden={{ propertyId: current.id }}
            testId="ajustes-email"
            keep
          >
            <Field
              label="Dirección postal"
              htmlFor="address"
              hint="Va al pie de cada email. Sin ella sale la ciudad."
            >
              <Input
                id="address"
                name="address"
                defaultValue={s.address}
                maxLength={200}
                placeholder="Los Plátanos 123, Villa General Belgrano"
              />
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="double_opt_in"
                defaultChecked={s.double_opt_in}
                className="mt-0.5 size-4 accent-primary"
              />
              <span>
                Pedir confirmación por email a quien se anota en la web
                <span className="block text-xs text-muted-foreground">
                  Conviene dejarla puesta: evita casillas mal escritas y que
                  alguien anote a otro.
                </span>
              </span>
            </label>
          </ActionForm>
        ) : (
          <OnlyManagers />
        )}
      </Section>

      <Section title="Formulario para tu web" testId="formulario-web">
        <div className="space-y-4">
          {!property.brand.bookingPath && (
            <p className="text-sm text-muted-foreground">
              Para que funcione, primero publicá tu web en Reservas web.
            </p>
          )}
          <p className="text-sm">
            <a
              href={page}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-4"
            >
              Ver el formulario
            </a>
          </p>
          <CopyField
            label="Link del formulario"
            value={page}
            testId="link-novedades"
          />
          <CopyField
            label="Código para pegar en tu web"
            value={embed}
            testId="codigo-novedades"
          />
        </div>
      </Section>
    </div>
  );
}
