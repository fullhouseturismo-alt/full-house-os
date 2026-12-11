"use client";
// Formulario con aviso de "Guardado" o de error, para las acciones de la pantalla Asistente.
import { useActionState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { FormState } from "./actions";

const initial: FormState = { ok: false, message: null };

export function SaveForm({
  action,
  children,
  submitLabel = "Guardar",
  resetOnSuccess = false,
  className,
  testId,
  variant = "default",
}: {
  action: (prev: FormState, data: FormData) => Promise<FormState>;
  children?: ReactNode;
  submitLabel?: string;
  resetOnSuccess?: boolean;
  className?: string;
  testId?: string;
  variant?: "default" | "outline" | "ghost";
}) {
  const [state, run, pending] = useActionState(
    async (prev: FormState, data: FormData) => {
      const result = await action(prev, data);
      if (result.ok && resetOnSuccess)
        (
          document.getElementById(`${testId}-form`) as HTMLFormElement | null
        )?.reset();
      return result;
    },
    initial,
  );
  return (
    <form
      id={`${testId}-form`}
      action={run}
      className={className}
      data-testid={testId}
    >
      {children}
      <div className="mt-3 flex items-center gap-3">
        <Button type="submit" size="sm" variant={variant} disabled={pending}>
          {pending ? "Guardando..." : submitLabel}
        </Button>
        {state.message && (
          <p
            role="status"
            className={
              state.ok
                ? "text-sm text-muted-foreground"
                : "text-sm text-destructive"
            }
          >
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
