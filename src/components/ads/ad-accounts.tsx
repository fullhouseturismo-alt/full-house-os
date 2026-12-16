// Cuentas publicitarias del alojamiento: de acá salen los números de la pantalla Pauta.
import {
  connectGoogleAccountAction,
  connectMetaAccountAction,
  disconnectAccountAction,
} from "@/app/(panel)/integraciones/ad-accounts-actions";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section } from "@/components/desk/parts";
import { Badge } from "@/components/ui/badge";
import { NativeSelect } from "@/components/ui/native-select";
import { PLATFORM_LABEL } from "@/domain/conversions/health";
import { adsMode, metaAdsClient } from "@/integrations/ads-ingest";
import { AdsApiError, type AdAccountInfo } from "@/integrations/ads-types";
import { listMetaAccounts } from "@/integrations/meta/ads";
import { formatDateTime } from "@/lib/dates";
import { createClient, createServiceReader } from "@/lib/supabase/server";

/** Cuentas de Meta que ve Full House, o el motivo por el que no se pueden listar. */
async function metaOptions(): Promise<AdAccountInfo[] | string> {
  const PENDING =
    "La lista de cuentas de Meta aparece cuando esté aprobada la app y cargado el acceso de Full House.";
  if (adsMode("meta") !== "live") return PENDING;
  try {
    const client = await metaAdsClient(await createServiceReader(), null);
    return client ? await listMetaAccounts(client) : PENDING;
  } catch (err) {
    if (err instanceof AdsApiError) return `${err.message}.`;
    throw err;
  }
}

export async function AdAccounts({
  propertyId,
  isDemo,
  isAdmin,
  googleReady,
}: {
  propertyId: string;
  isDemo: boolean;
  isAdmin: boolean;
  googleReady: boolean;
}) {
  const db = await createClient();
  const { data } = await db
    .from("ad_accounts")
    .select(
      "id, name, platform, external_id, currency, status, last_synced_at, last_error",
    )
    .eq("property_id", propertyId)
    .neq("status", "disconnected")
    .order("platform")
    .order("name");
  const accounts = data ?? [];
  const options = isAdmin && !isDemo ? await metaOptions() : null;
  const hidden = { propertyId };

  return (
    <Section title="Cuentas publicitarias" testId="cuentas-publicitarias">
      <p className="text-sm text-muted-foreground">
        De acá salen los números de Pauta. Se leen una vez por día y en la
        cuenta no se cambia nada.
      </p>
      {accounts.length === 0 ? (
        <p className="mt-3 text-sm">Todavía no hay ninguna conectada.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {accounts.map((a) => {
            const bad = a.status === "error";
            return (
              <li
                key={a.id}
                className="flex flex-wrap items-start justify-between gap-3 py-3"
              >
                <div className="min-w-0 text-sm">
                  <p className="font-medium break-words">{a.name}</p>
                  <p className="text-xs break-all text-muted-foreground">
                    {PLATFORM_LABEL[a.platform]} · {a.external_id} ·{" "}
                    {a.currency}
                  </p>
                  <p
                    className={`text-xs ${bad ? "text-destructive" : "text-muted-foreground"}`}
                  >
                    {bad
                      ? a.last_error
                      : a.last_synced_at
                        ? `Última bajada: ${formatDateTime(a.last_synced_at)}`
                        : isDemo
                          ? "Números de demostración"
                          : "Todavía sin números"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={
                      isDemo ? "secondary" : bad ? "destructive" : "outline"
                    }
                  >
                    {isDemo ? "Demo" : bad ? "Con problemas" : "Conectada"}
                  </Badge>
                  {isAdmin && !isDemo && (
                    <ActionForm
                      action={disconnectAccountAction}
                      submit="Desconectar"
                      variant="ghost"
                      size="sm"
                      className="space-y-2"
                      confirm="Dejan de bajar números nuevos. Los que ya están quedan guardados."
                      hidden={{ ...hidden, id: a.id }}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {options !== null && (
        <div className="mt-4 space-y-4 border-t border-border pt-4">
          {typeof options === "string" ? (
            <p className="text-sm text-muted-foreground">{options}</p>
          ) : (
            <ActionForm
              action={connectMetaAccountAction}
              submit="Conectar cuenta de Meta"
              hidden={hidden}
              testId="form-cuenta-meta"
            >
              <Field label="Cuenta de Meta" htmlFor="cuenta-meta">
                <NativeSelect
                  id="cuenta-meta"
                  name="account"
                  defaultValue=""
                  className="w-full max-w-sm"
                >
                  <option value="">Elegí una cuenta</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} ({o.currency})
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </ActionForm>
          )}
          {googleReady && adsMode("google") === "live" && (
            <ActionForm
              action={connectGoogleAccountAction}
              submit="Conectar la cuenta de Google Ads"
              variant="outline"
              hidden={hidden}
              testId="form-cuenta-google"
            />
          )}
        </div>
      )}
      {options === null && !isDemo && (
        <p className="mt-3 text-sm text-muted-foreground">
          Las conecta Full House.
        </p>
      )}
    </Section>
  );
}
