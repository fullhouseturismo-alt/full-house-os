"use client";
// Con el modo acelerado prendido, avanza los viajes cada 20 segundos mientras la pantalla está
// abierta y la refresca en cada vuelta. Así se ve la secuencia sin depender de la tarea de fondo.
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { tickJourneysAction } from "../actions";

export function AutoTick({ propertyId }: { propertyId: string }) {
  const router = useRouter();
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const r = await tickJourneysAction(propertyId);
        if (!alive) return;
        setLast(new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
        // Siempre, no solo si cambió algo acá: el paso lo puede haber dado la tarea de fondo u otra pestaña.
        if (r.ok) router.refresh();
      } catch {
        // Si una vuelta falla, la próxima lo vuelve a intentar.
      }
    };
    void tick();
    const id = setInterval(tick, 20_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [propertyId, router]);
  return (
    <p className="text-xs text-muted-foreground" data-testid="auto-tick">
      Con esta pantalla abierta, los viajes avanzan solos cada 20 segundos
      {last ? ` (última vuelta ${last})` : ""}.
    </p>
  );
}
