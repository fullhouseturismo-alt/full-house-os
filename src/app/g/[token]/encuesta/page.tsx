// Encuesta de salida: tres preguntas, una sola vez por estadía. Al terminar, si corresponde según lo
// que eligió el alojamiento, aparece el link para dejar la reseña en Google.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { GuestShell } from "@/components/guest/shell";
import { SurveyForm } from "@/components/guest/survey";
import {
  reviewLinkFor,
  satisfactionSettings,
} from "@/domain/satisfaction/settings";
import { surveyAnswer, surveyOpen } from "@/domain/satisfaction/survey";
import { guestStay } from "@/lib/guest-link";
import { cn } from "@/lib/utils";
import { guestSurveyAction } from "../actions";

export const metadata: Metadata = { title: "¿Cómo te fue?" };

export default async function SurveyPage({
  params,
}: PageProps<"/g/[token]/encuesta">) {
  const { token } = await params;
  const s = await guestStay(token);
  if (!s) notFound();
  const answer = await surveyAnswer(s.db, s.ref.reservationId);
  const review = answer
    ? reviewLinkFor(satisfactionSettings(s.property.settings), answer.nps)
    : null;
  return (
    <GuestShell
      name={s.property.name}
      city={s.property.city}
      settings={s.property.settings}
    >
      <h1 className="font-heading text-2xl font-semibold">¿Cómo te fue?</h1>
      {answer ? (
        <div className="space-y-4" data-testid="survey-done">
          <p className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
            Gracias por contarnos. Lo lee el equipo de {s.property.name}.
          </p>
          {review && (
            <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
              <p>
                ¿Nos dejás tu reseña en Google? Ayuda a que otros viajeros nos
                encuentren.
              </p>
              <a
                href={review}
                target="_blank"
                rel="noreferrer"
                className={cn(buttonVariants(), "h-11 w-full")}
                data-testid="review-link"
              >
                Dejar mi reseña
              </a>
            </div>
          )}
        </div>
      ) : surveyOpen(s.reservation, s.today) ? (
        <SurveyForm
          token={token}
          hotel={s.property.name}
          action={guestSurveyAction}
        />
      ) : (
        <p
          className="text-sm text-muted-foreground"
          data-testid="survey-closed"
        >
          Las preguntas se habilitan el día de tu salida.
        </p>
      )}
    </GuestShell>
  );
}
