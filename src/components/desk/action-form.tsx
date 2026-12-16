"use client";
// Formulario que llama a una acción del servidor: muestra el resultado, conserva lo escrito si algo
// falla y manda una clave única por intento para que un doble clic no cobre dos veces.
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { attempt } from "@/lib/load-error";

export type ActionResult =
  { ok: true; message?: string } | { ok: false; message: string };

export function ActionForm({
  action,
  submit,
  children,
  testId,
  hidden,
  variant = "default",
  confirm,
  className = "space-y-3",
  size,
  keep = false,
}: {
  action: (fd: FormData) => Promise<ActionResult>;
  submit: ReactNode;
  children?: ReactNode;
  testId?: string;
  hidden?: Record<string, string>;
  variant?: "default" | "outline" | "destructive" | "ghost";
  size?: "default" | "sm" | "lg";
  /** Si está, el primer clic pregunta y el segundo ejecuta. */
  confirm?: string;
  className?: string;
  /** Para configuraciones: al guardar deja lo escrito en vez de volver a los valores iniciales. */
  keep?: boolean;
}) {
  const router = useRouter();
  const ref = useRef<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    if (confirm && !asking) {
      setAsking(true);
      return;
    }
    const form = e.currentTarget;
    const fd = new FormData(form);
    ref.current ??= crypto.randomUUID();
    fd.set("ref", ref.current);
    setResult(null);
    start(async () => {
      try {
        const r = await attempt(() => action(fd));
        setResult(r);
        setAsking(false);
        if (r.ok) {
          ref.current = null;
          if (keep)
            form
              .querySelectorAll<HTMLInputElement>("input[type=file]")
              .forEach((i) => (i.value = ""));
          else form.reset();
          router.refresh();
        }
      } catch {
        // Sin respuesta no sabemos si se guardó: se conserva la clave para reintentar sin duplicar.
        setResult({
          ok: false,
          message: "Se cortó la conexión. Probá de nuevo: no se duplica.",
        });
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className={className} data-testid={testId}>
      {Object.entries(hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {children}
      {asking && confirm && (
        <p className="text-sm text-muted-foreground">{confirm}</p>
      )}
      {result && (result.ok ? result.message : true) && (
        <p
          role={result.ok ? "status" : "alert"}
          data-testid={
            testId ? `${testId}-${result.ok ? "ok" : "error"}` : undefined
          }
          className={
            result.ok
              ? "rounded-lg border border-success/50 bg-success/10 px-3 py-2 text-sm"
              : "rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
          }
        >
          {result.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant={variant} size={size} disabled={pending}>
          {pending ? "Guardando..." : asking ? "Sí, confirmar" : submit}
        </Button>
        {asking && (
          <Button
            type="button"
            variant="ghost"
            size={size}
            onClick={() => setAsking(false)}
          >
            No
          </Button>
        )}
      </div>
    </form>
  );
}
