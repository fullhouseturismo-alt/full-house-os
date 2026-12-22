"use client";
// Un alojamiento que no se pudo leer: avisa en su lugar y deja ver los demás.
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";

export function FailedCard({ name }: { name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <li
      role="alert"
      data-testid="fila-falla"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"
    >
      <div className="min-w-0">
        <h3 className="font-heading font-semibold">{name}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          No se pudieron cargar sus números.
        </p>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => start(() => router.refresh())}
      >
        {pending ? "Cargando..." : "Reintentar"}
      </Button>
    </li>
  );
}
