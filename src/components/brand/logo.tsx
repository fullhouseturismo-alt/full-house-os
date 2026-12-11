import { cn } from "@/lib/utils";

/** Marca de Full House OS: "Full House" con serifa y "OS" en naranja. */
export function Logo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "font-heading text-xl font-semibold tracking-tight",
        className,
      )}
    >
      Full House <span className="text-brand">OS</span>
    </span>
  );
}
