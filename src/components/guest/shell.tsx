// Marco de las páginas del huésped (conserje, check-in y QR): logo y color del alojamiento.
import type { CSSProperties, ReactNode } from "react";
import {
  bookingEngineSettings,
  readableOn,
} from "@/domain/booking-engine/settings";
import { photoUrl } from "@/lib/photos";

export function GuestShell({
  name,
  city,
  settings,
  children,
}: {
  name: string;
  city: string | null;
  settings: unknown;
  children: ReactNode;
}) {
  const engine = bookingEngineSettings(settings);
  const style = {
    "--primary": engine.color,
    "--primary-foreground": readableOn(engine.color),
    "--ring": engine.color,
  } as CSSProperties;
  return (
    <div style={style} className="space-y-5">
      <header className="flex items-center gap-3">
        {engine.logo_path && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photoUrl(engine.logo_path)}
            alt=""
            className="size-12 rounded-lg object-contain"
          />
        )}
        <div className="min-w-0">
          <p className="font-heading text-xl font-semibold">{name}</p>
          {city && <p className="text-sm text-muted-foreground">{city}</p>}
        </div>
      </header>
      {children}
    </div>
  );
}
