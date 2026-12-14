// Pestañas de Canales como links (se pueden compartir y andan sin JavaScript).
import Link from "next/link";
import { cn } from "@/lib/utils";

export type ChannelTab = "salud" | "mapeo" | "ical";

export const CHANNEL_TABS: { id: ChannelTab; label: string }[] = [
  { id: "salud", label: "Salud" },
  { id: "mapeo", label: "Mapeo" },
  { id: "ical", label: "iCal" },
];

export function ChannelTabs({
  current,
  badges,
}: {
  current: ChannelTab;
  badges?: Partial<Record<ChannelTab, number>>;
}) {
  return (
    <nav
      aria-label="Secciones de Canales"
      className="flex flex-wrap gap-1 border-b border-border"
    >
      {CHANNEL_TABS.map((t) => {
        const active = t.id === current;
        const badge = badges?.[t.id];
        return (
          <Link
            key={t.id}
            href={`/canales?seccion=${t.id}`}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex items-center gap-1.5 rounded-t-md border-b-2 px-3 py-2 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              active
                ? "border-brand text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
            data-testid={`tab-${t.id}`}
          >
            {t.label}
            {badge ? (
              <span
                className="rounded-full bg-warning/30 px-1.5 text-xs tabular-nums"
                aria-label={`${badge} pendientes`}
              >
                {badge}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
