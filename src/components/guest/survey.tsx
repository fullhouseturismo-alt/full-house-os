"use client";
// Encuesta de salida: del 0 al 10 y dos preguntas abiertas.
import { useState } from "react";
import { ActionForm, type ActionResult } from "@/components/desk/action-form";
import { cn } from "@/lib/utils";

const AREA =
  "w-full rounded-lg border border-input bg-transparent px-3 py-2 text-base";

export function SurveyForm({
  token,
  hotel,
  action,
}: {
  token: string;
  hotel: string;
  action: (fd: FormData) => Promise<ActionResult>;
}) {
  const [nps, setNps] = useState<number | null>(null);
  return (
    <ActionForm
      action={action}
      submit="Enviar"
      hidden={{ token }}
      testId="guest-survey"
      className="space-y-5"
    >
      <fieldset>
        <legend className="text-sm font-medium">
          Del 0 al 10, ¿cuánto le recomendarías {hotel} a un amigo?
        </legend>
        <div className="mt-2 grid grid-cols-6 gap-2 sm:grid-cols-11">
          {Array.from({ length: 11 }, (_, i) => (
            <label
              key={i}
              className={cn(
                "flex h-11 cursor-pointer items-center justify-center rounded-lg border text-base has-focus-visible:ring-2 has-focus-visible:ring-ring",
                nps === i
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border",
              )}
            >
              <input
                type="radio"
                name="nps"
                value={i}
                aria-label={`${i} de 10`}
                checked={nps === i}
                onChange={() => setNps(i)}
                required
                className="sr-only"
              />
              {i}
            </label>
          ))}
        </div>
        <p className="mt-1 flex justify-between text-xs text-muted-foreground">
          <span>Para nada</span>
          <span>Seguro que sí</span>
        </p>
      </fieldset>
      <div className="space-y-1.5">
        <label htmlFor="survey-best" className="text-sm font-medium">
          ¿Qué fue lo mejor?
        </label>
        <textarea
          id="survey-best"
          name="best"
          rows={3}
          maxLength={1000}
          className={AREA}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="survey-improve" className="text-sm font-medium">
          ¿Qué mejorarías?
        </label>
        <textarea
          id="survey-improve"
          name="improve"
          rows={3}
          maxLength={1000}
          className={AREA}
        />
      </div>
    </ActionForm>
  );
}
