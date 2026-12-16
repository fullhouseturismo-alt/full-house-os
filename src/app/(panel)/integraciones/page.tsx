// Integraciones: las cuentas de Meta, Google, TikTok y Google Analytics de cada alojamiento, que usan
// los píxeles de la web de reservas y el envío de conversiones. Las claves guardadas no se muestran.
import type { Metadata } from "next";
import { Plug } from "lucide-react";
import Link from "next/link";
import { AdAccounts } from "@/components/ads/ad-accounts";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { bookingEngineSettings } from "@/domain/booking-engine/settings";
import { PLATFORM_LABEL } from "@/domain/conversions/health";
import type { Platform } from "@/domain/conversions/mapping";
import { GoogleIds, MetaIds } from "@/domain/conversions/settings";
import {
  conversionMode,
  googleManager,
  metaTestConfig,
} from "@/integrations/conversions";
import { googleClient } from "@/integrations/google-ads/oauth";
import { getPanelContext } from "@/lib/auth";
import { canManage } from "@/lib/permissions";
import { createClient, createServiceReader } from "@/lib/supabase/server";
import {
  saveGa4Action,
  saveGoogleAction,
  saveGoogleManagerAction,
  saveMetaAction,
  saveTikTokAction,
} from "./actions";

export const metadata: Metadata = { title: "Integraciones" };

const GOOGLE_RESULT: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "Listo: la cuenta de Google quedó conectada." },
  "sin-permiso": { ok: false, text: "Eso lo puede hacer solo Full House." },
  "falta-cliente": {
    ok: false,
    text: "Faltan las credenciales de Google Cloud de Full House.",
  },
  vencido: { ok: false, text: "El pedido venció. Conectá de nuevo." },
  cancelado: { ok: false, text: "No se dio el permiso en Google." },
  permisos: {
    ok: false,
    text: "Google no dio todos los permisos. Conectá de nuevo y aceptá los dos.",
  },
  error: { ok: false, text: "No se pudo conectar. Probá de nuevo." },
};

export default async function IntegracionesPage({
  searchParams,
}: PageProps<"/integraciones">) {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return (
      <EmptyState
        className="mt-8"
        icon={<Plug />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  if (!canManage(ctx, current.orgId, current.id))
    return (
      <EmptyState
        className="mt-8"
        icon={<Plug />}
        title="Integraciones"
        description="Las cuentas las cargan el dueño o el encargado."
      />
    );
  const result = GOOGLE_RESULT[textParam((await searchParams).google)];
  const db = await createClient();
  const [property, integrations, manager] = await Promise.all([
    db.from("properties").select("settings").eq("id", current.id).single(),
    db
      .from("integrations")
      .select("provider, external_ids, secret_id")
      .eq("property_id", current.id)
      .in("provider", ["meta_ads", "google_ads", "tiktok_ads", "ga4"]),
    googleManager(await createServiceReader()),
  ]);
  const engine = bookingEngineSettings(property.data?.settings);
  const find = (p: string) => integrations.data?.find((i) => i.provider === p);
  const meta = MetaIds.parse(find("meta_ads")?.external_ids ?? {});
  const google = GoogleIds.parse(find("google_ads")?.external_ids ?? {});
  const saved = {
    meta: Boolean(find("meta_ads")?.secret_id),
    tiktok: Boolean(find("tiktok_ads")?.secret_id),
    ga4: Boolean(find("ga4")?.secret_id),
  };
  const googleOk =
    manager.integration?.status === "active" &&
    Boolean(manager.integration.secret_id && manager.managerId);
  const ready: Record<Platform, boolean> = {
    meta: Boolean(engine.meta_pixel_id) && saved.meta,
    google:
      Boolean(
        google.customer_id && google.lead_action_id && google.deposit_action_id,
      ) && googleOk,
    tiktok: Boolean(engine.tiktok_pixel_code) && saved.tiktok,
    ga4: Boolean(engine.ga4_measurement_id) && saved.ga4,
  };
  const status = (p: Platform) => {
    const [text, variant] =
      current.isDemo && p === "meta" && metaTestConfig()
        ? (["De prueba", "secondary"] as const)
        : current.isDemo
          ? (["Simulada", "secondary"] as const)
          : !ready[p]
            ? (["Falta conectar", "outline"] as const)
            : conversionMode(p) === "live"
              ? (["Conectada", "default"] as const)
              : (["Lista, en modo simulado", "secondary"] as const);
    return (
      <Badge variant={variant} data-testid={`estado-${p}`}>
        {text}
      </Badge>
    );
  };
  const hidden = { propertyId: current.id };
  const keyField = (id: string, label: string, has: boolean, hint: string) => (
    <Field
      label={label}
      htmlFor={id}
      hint={has ? "Ya hay una guardada. Dejalo vacío para no cambiarla." : hint}
    >
      <Input
        id={id}
        name="key"
        type="password"
        autoComplete="off"
        placeholder={has ? "Guardada" : ""}
      />
    </Field>
  );
  const grid = "grid gap-4 sm:grid-cols-2";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Integraciones"
        description="Las cuentas de publicidad y medición de este alojamiento. Con ellas, cada consulta, reserva y seña vuelve a la plataforma que la trajo."
      />
      {current.isDemo && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
          Es un alojamiento de demostración: aunque cargues cuentas, sus
          conversiones no llegan a ninguna de ellas.
        </p>
      )}

      <Section title={PLATFORM_LABEL.meta} aside={status("meta")}>
        <ActionForm
          action={saveMetaAction}
          submit="Guardar Meta"
          hidden={hidden}
          testId="form-meta"
          keep
        >
          <div className={grid}>
            <Field
              label="ID del píxel"
              htmlFor="meta-pixel"
              hint="En Meta se llama conjunto de datos. Son solo números."
            >
              <Input
                id="meta-pixel"
                name="pixel"
                inputMode="numeric"
                defaultValue={engine.meta_pixel_id}
              />
            </Field>
            {keyField(
              "meta-key",
              "Token de la API de conversiones",
              saved.meta,
              "Se genera en el Administrador de eventos, en Configuración.",
            )}
            <Field
              label="Código de prueba (opcional)"
              htmlFor="meta-test"
              hint="Mientras esté cargado, todo sale como prueba. Borralo al terminar."
            >
              <Input
                id="meta-test"
                name="test_event_code"
                defaultValue={meta.test_event_code}
              />
            </Field>
            <Field
              label="Conjunto de datos de WhatsApp (opcional)"
              htmlFor="meta-wa"
              hint="Para los anuncios que abren una charla de WhatsApp."
            >
              <Input
                id="meta-wa"
                name="messaging_dataset_id"
                inputMode="numeric"
                defaultValue={meta.messaging_dataset_id}
              />
            </Field>
          </div>
        </ActionForm>
      </Section>

      <Section title={PLATFORM_LABEL.google} aside={status("google")}>
        {result && (
          <p
            role={result.ok ? "status" : "alert"}
            className={`mb-4 rounded-lg border px-3 py-2 text-sm ${result.ok ? "border-success/50 bg-success/10" : "border-destructive/40 bg-destructive/10"}`}
          >
            {result.text}
          </p>
        )}
        <ActionForm
          action={saveGoogleAction}
          submit="Guardar Google Ads"
          hidden={hidden}
          testId="form-google"
          keep
        >
          <div className={grid}>
            <Field
              label="Número de cuenta del hotel"
              htmlFor="google-customer"
              hint="Ejemplo: 123-456-7890"
            >
              <Input
                id="google-customer"
                name="customer_id"
                inputMode="numeric"
                defaultValue={google.customer_id}
              />
            </Field>
            <Field
              label='ID de la acción "FH Lead calificado"'
              htmlFor="google-lead"
            >
              <Input
                id="google-lead"
                name="lead_action_id"
                inputMode="numeric"
                defaultValue={google.lead_action_id}
              />
            </Field>
            <Field
              label='ID de la acción "FH Seña pagada"'
              htmlFor="google-deposit"
            >
              <Input
                id="google-deposit"
                name="deposit_action_id"
                inputMode="numeric"
                defaultValue={google.deposit_action_id}
              />
            </Field>
          </div>
        </ActionForm>
        {ctx.isAgencyAdmin ? (
          <div
            className="mt-5 space-y-3 border-t border-border pt-4"
            data-testid="google-administradora"
          >
            <div>
              <p className="text-sm font-medium">
                Cuenta administradora de Full House
              </p>
              <p className="text-sm text-muted-foreground">
                {manager.integration?.status === "error"
                  ? manager.integration.last_error
                  : googleOk
                    ? "Conectada. Sirve para todos los alojamientos."
                    : "Sin conectar. Se conecta una sola vez y sirve para todos los alojamientos."}
              </p>
            </div>
            <ActionForm
              action={saveGoogleManagerAction}
              submit="Guardar número"
              variant="outline"
              testId="form-google-administradora"
              keep
            >
              <Field
                label="Número de la cuenta administradora"
                htmlFor="google-manager"
              >
                <Input
                  id="google-manager"
                  name="login_customer_id"
                  inputMode="numeric"
                  className="max-w-xs"
                  defaultValue={manager.managerId}
                />
              </Field>
            </ActionForm>
            {googleClient() ? (
              // Link común: sale del panel hacia la pantalla de permisos de Google.
              <a
                href="/api/integrations/google/start"
                className={buttonVariants({ variant: "outline" })}
              >
                {googleOk
                  ? "Volver a conectar con Google"
                  : "Conectar con Google"}
              </a>
            ) : (
              <p className="text-sm text-muted-foreground">
                El botón para conectar aparece cuando estén cargadas las
                credenciales de Google Cloud.
              </p>
            )}
          </div>
        ) : (
          !googleOk && (
            <p className="mt-4 text-sm text-muted-foreground">
              Falta que Full House conecte su cuenta administradora.
            </p>
          )
        )}
      </Section>

      <Section title={PLATFORM_LABEL.tiktok} aside={status("tiktok")}>
        <ActionForm
          action={saveTikTokAction}
          submit="Guardar TikTok"
          hidden={hidden}
          testId="form-tiktok"
          keep
        >
          <div className={grid}>
            <Field label="Código del píxel" htmlFor="tiktok-pixel">
              <Input
                id="tiktok-pixel"
                name="pixel"
                defaultValue={engine.tiktok_pixel_code}
              />
            </Field>
            {keyField(
              "tiktok-key",
              "Token de la API de eventos",
              saved.tiktok,
              "Se genera en el Administrador de eventos de TikTok.",
            )}
          </div>
        </ActionForm>
      </Section>

      <Section title={PLATFORM_LABEL.ga4} aside={status("ga4")}>
        <ActionForm
          action={saveGa4Action}
          submit="Guardar Google Analytics"
          hidden={hidden}
          testId="form-ga4"
          keep
        >
          <div className={grid}>
            <Field
              label="ID de medición"
              htmlFor="ga4-id"
              hint="Empieza con G-. Está en el flujo de datos web."
            >
              <Input
                id="ga4-id"
                name="measurement_id"
                defaultValue={engine.ga4_measurement_id}
              />
            </Field>
            {keyField(
              "ga4-key",
              "Clave secreta de la API",
              saved.ga4,
              "Se crea en el mismo flujo, en Measurement Protocol.",
            )}
          </div>
        </ActionForm>
      </Section>

      <AdAccounts
        propertyId={current.id}
        isDemo={current.isDemo}
        isAdmin={ctx.isAgencyAdmin}
        googleReady={googleOk && Boolean(google.customer_id)}
      />

      <p className="text-sm text-muted-foreground">
        Lo que se envió y lo que aceptó cada plataforma se ve en{" "}
        <Link href="/conversiones" className="underline underline-offset-4">
          Conversiones
        </Link>
        .
      </p>
    </div>
  );
}
