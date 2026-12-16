"use client";
import { useActionState } from "react";
import { signupAction, type SignupState } from "./actions";

const input =
  "h-12 w-full rounded-lg border border-input bg-transparent px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export function SignupForm({
  slug,
  consent,
}: {
  slug: string;
  consent: string;
}) {
  const [state, action, pending] = useActionState<SignupState, FormData>(
    signupAction,
    null,
  );
  if (state?.ok)
    return (
      <div
        role="status"
        data-testid="alta-ok"
        className="space-y-2 rounded-xl border border-border bg-card p-4"
      >
        <p>{state.message}</p>
        {state.demoLink && (
          <p className="text-sm">
            <a href={state.demoLink} className="underline underline-offset-4">
              Demostración: abrir el link que iría en el email
            </a>
          </p>
        )}
      </div>
    );
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="slug" value={slug} />
      <label className="block space-y-1.5 text-sm font-medium">
        Nombre
        <input
          name="first_name"
          autoComplete="given-name"
          maxLength={80}
          required
          defaultValue={state?.values.first_name}
          className={input}
        />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          maxLength={200}
          required
          defaultValue={state?.values.email}
          className={input}
        />
      </label>
      {/* Trampa para robots: una persona no la ve. */}
      <input
        name="web"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden
        className="sr-only"
      />
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name="consent"
          required
          className="mt-0.5 size-5 shrink-0 accent-primary"
        />
        {consent}
      </label>
      {state && !state.ok && (
        <p
          role="alert"
          data-testid="alta-error"
          className="text-sm text-destructive"
        >
          {state.message}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-12 items-center justify-center rounded-lg bg-primary px-5 text-base font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
      >
        {pending ? "Anotando..." : "Quiero recibirlas"}
      </button>
    </form>
  );
}
