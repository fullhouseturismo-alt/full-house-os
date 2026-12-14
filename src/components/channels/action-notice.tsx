// Mensaje corto debajo de un botón: verde si salió bien, rojo si no. Se anuncia a lectores de pantalla.
import { cn } from "@/lib/utils";
import type { ActionNotice as Notice } from "./use-action";

export function ActionNotice({
  notice,
  className,
}: {
  notice: Notice;
  className?: string;
}) {
  return (
    <p
      role="status"
      aria-live="polite"
      className={cn(
        "text-sm",
        !notice && "sr-only",
        notice?.kind === "ok" && "text-foreground",
        notice?.kind === "error" && "text-destructive",
        className,
      )}
    >
      {notice?.text ?? ""}
    </p>
  );
}
