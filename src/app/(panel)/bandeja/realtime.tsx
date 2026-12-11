"use client";
// Tiempo real: escucha cambios en las conversaciones del alojamiento y en los mensajes de la
// conversación abierta (Supabase Realtime, con la sesión del usuario: RLS decide qué llega)
// y vuelve a pedir la pantalla al servidor.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function InboxRealtime({
  propertyId,
  conversationId,
}: {
  propertyId: string;
  conversationId: string | null;
}) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    const refresh = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => router.refresh(), 250);
    };
    let channel = supabase
      .channel(`bandeja-${propertyId}-${conversationId ?? "lista"}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "conversations",
          filter: `property_id=eq.${propertyId}`,
        },
        refresh,
      );
    if (conversationId) {
      channel = channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        refresh,
      );
    }
    channel.subscribe((status) => setLive(status === "SUBSCRIBED"));
    return () => {
      if (timer.current) clearTimeout(timer.current);
      void supabase.removeChannel(channel);
    };
  }, [propertyId, conversationId, router]);

  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
      data-testid="realtime-status"
      data-live={live}
    >
      <span
        className={
          live
            ? "size-2 rounded-full bg-success"
            : "size-2 rounded-full bg-muted-foreground/40"
        }
      />
      {live ? "En vivo" : "Conectando..."}
    </span>
  );
}
