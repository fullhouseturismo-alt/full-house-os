"use client";
// Elige el alojamiento en el selector y abre su pantalla de avisos.
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { selectProperty } from "../actions";

export function OpenProperty({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      aria-label={`Abrir ${name}`}
      onClick={() =>
        start(async () => {
          await selectProperty(id);
          router.push("/avisos");
        })
      }
    >
      Abrir
    </Button>
  );
}
