// De dónde vino la reserva: el anuncio si hay prueba, o lo que contó el huésped. Recepción no ve la
// pauta (RLS): puede cargar la respuesta, sin ver el anuncio.
import { selfReportedAction } from "@/app/(panel)/pauta/origin-action";
import { ActionForm } from "@/components/desk/action-form";
import { Field } from "@/components/desk/parts";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { NativeSelect } from "@/components/ui/native-select";
import { SELF_REPORTED } from "@/domain/attribution/compute";
import { PLATFORM_LABEL } from "@/domain/conversions/health";
import { createClient } from "@/lib/supabase/server";

export async function ReservationOrigin({
  reservationId,
  opportunityId,
}: {
  reservationId: string;
  opportunityId: string | null;
}) {
  const db = await createClient();
  const q = db
    .from("attributions")
    .select("model, ad_platform, ad_id, campaign_id, utm, confidence");
  const { data: a } = await (
    opportunityId
      ? q.eq("opportunity_id", opportunityId)
      : q.eq("reservation_id", reservationId).is("opportunity_id", null)
  ).maybeSingle();
  const fromAd = a && a.model !== "self_reported" && a.ad_platform;
  const [ad, campaign] = await Promise.all([
    fromAd && a.ad_id
      ? db
          .from("ads")
          .select("name")
          .eq("external_id", a.ad_id)
          .limit(1)
          .maybeSingle()
      : null,
    fromAd && a.campaign_id
      ? db
          .from("ad_campaigns")
          .select("name")
          .eq("external_id", a.campaign_id)
          .eq("platform", a.ad_platform!)
          .maybeSingle()
      : null,
  ]);
  const told = (a?.utm as { respuesta?: string } | null)?.respuesta;

  return (
    <section
      className="rounded-xl border border-border bg-card p-4 sm:p-5"
      aria-labelledby="origen"
      data-testid="origen"
    >
      <h2 id="origen" className="font-heading text-lg font-semibold">
        Cómo nos conoció
      </h2>
      {fromAd ? (
        <div className="mt-3 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            Vino de la pauta de {PLATFORM_LABEL[a.ad_platform!]}
            <ConfidenceBadge level={a.confidence} />
          </p>
          <p className="mt-1 text-muted-foreground">
            {[ad?.data?.name, campaign?.data?.name]
              .filter(Boolean)
              .join(" · ") || "No se sabe qué anuncio fue."}
          </p>
        </div>
      ) : (
        <>
          {told && (
            <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              {told} <ConfidenceBadge level="proxy" />
            </p>
          )}
          <ActionForm
            action={selfReportedAction}
            submit="Guardar respuesta"
            variant="outline"
            size="sm"
            className="mt-3 space-y-3"
            hidden={{ reservationId }}
            testId="form-origen"
          >
            <Field label="¿Qué contó el huésped?" htmlFor="origen-respuesta">
              <NativeSelect
                id="origen-respuesta"
                name="answer"
                defaultValue=""
                className="w-full max-w-xs"
              >
                <option value="">Elegí una respuesta</option>
                {SELF_REPORTED.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </ActionForm>
        </>
      )}
    </section>
  );
}
