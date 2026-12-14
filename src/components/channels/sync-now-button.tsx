"use client";
// Manda ya mismo toda la disponibilidad, tarifas y restricciones a los canales (y relee los iCal).
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { syncNow } from "./channel-actions";
import { ActionNotice } from "./action-notice";
import { useAction } from "./use-action";

export function SyncNowButton({
  propertyId,
  channex,
  ical,
}: {
  propertyId: string;
  channex: boolean;
  ical: boolean;
}) {
  const sync = useAction();
  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <Button
        onClick={() =>
          sync.run(
            () => syncNow(propertyId, { channex, ical }),
            (v) => `Listo. ${v.text}`,
          )
        }
        disabled={(!channex && !ical) || sync.pending}
        data-testid="sync-now"
      >
        <RefreshCw
          className={sync.pending ? "animate-spin" : undefined}
          aria-hidden
        />
        {sync.pending ? "Sincronizando..." : "Sincronizar ahora"}
      </Button>
      <ActionNotice notice={sync.notice} />
    </div>
  );
}
