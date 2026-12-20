"use client";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { openStayAction } from "./actions";

export function OpenForm({ code }: { code: string }) {
  const [state, action, pending] = useActionState(openStayAction, null);
  return (
    <form action={action} className="space-y-3" data-testid="qr-open">
      <input type="hidden" name="code" value={code} />
      <div className="space-y-1.5">
        <label htmlFor="surname" className="text-sm font-medium">
          Apellido de la reserva
        </label>
        <Input
          id="surname"
          name="surname"
          required
          minLength={2}
          maxLength={80}
          autoComplete="family-name"
          className="h-11 text-base"
        />
      </div>
      {state?.error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
          data-testid="qr-error"
        >
          {state.error}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "Abriendo..." : "Entrar a mi estadía"}
      </Button>
    </form>
  );
}
