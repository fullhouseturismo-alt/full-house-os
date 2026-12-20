"use client";
// "¿Cómo va todo?": un toque del 1 al 5 y, si quiere, un comentario.
import { useState } from "react";
import { ActionForm, type ActionResult } from "@/components/desk/action-form";
import { cn } from "@/lib/utils";

const LABELS = ["Muy mal", "Mal", "Más o menos", "Bien", "Muy bien"];

export function PulseForm({
  token,
  action,
}: {
  token: string;
  action: (fd: FormData) => Promise<ActionResult>;
}) {
  const [score, setScore] = useState(0);
  return (
    <ActionForm
      action={action}
      submit="Enviar"
      hidden={{ token }}
      testId="guest-pulse"
    >
      <fieldset>
        <legend className="sr-only">Del 1 al 5</legend>
        <div className="grid grid-cols-5 gap-2">
          {LABELS.map((label, i) => (
            <label
              key={label}
              title={label}
              className={cn(
                "flex h-12 cursor-pointer items-center justify-center rounded-lg border text-base has-focus-visible:ring-2 has-focus-visible:ring-ring",
                score === i + 1
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border",
              )}
            >
              <input
                type="radio"
                name="score"
                value={i + 1}
                aria-label={`${i + 1}: ${label}`}
                checked={score === i + 1}
                onChange={() => setScore(i + 1)}
                required
                className="sr-only"
              />
              {i + 1}
            </label>
          ))}
        </div>
        <p className="mt-1 flex justify-between text-xs text-muted-foreground">
          <span>Muy mal</span>
          <span>Muy bien</span>
        </p>
      </fieldset>
      {score > 0 && (
        <div className="space-y-1.5">
          <label htmlFor="pulse-comment" className="text-sm font-medium">
            {score <= 3
              ? "¿Qué podemos resolver ahora?"
              : "¿Querés contarnos algo? (opcional)"}
          </label>
          <textarea
            id="pulse-comment"
            name="comment"
            rows={2}
            maxLength={600}
            className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-base"
          />
        </div>
      )}
    </ActionForm>
  );
}
