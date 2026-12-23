"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { NAV } from "./nav";

export function SidebarNav({
  isAgency,
  onlyOps = false,
  onNavigate,
}: {
  isAgency: boolean;
  /** Limpieza y mantenimiento: ven solo su pantalla. */
  onlyOps?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav aria-label="Módulos" className="flex flex-col gap-5">
      {NAV.map((group) => {
        const items = group.items.filter((i) =>
          onlyOps ? i.href === "/operaciones" : !i.agencyOnly || isAgency,
        );
        if (items.length === 0) return null;
        return (
          <div key={group.label}>
            <p className="px-3 pb-1.5 text-[11px] font-medium tracking-wider text-sidebar-foreground/50 uppercase">
              {group.label}
            </p>
            <ul className="flex flex-col gap-0.5">
              {items.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : item.href === "/alojamientos"
                      ? pathname.startsWith(item.href) &&
                        !pathname.startsWith("/alojamientos/") // su propia entrada
                      : pathname.startsWith(item.href);
                if (item.day) {
                  return (
                    <li key={item.href}>
                      <span
                        aria-disabled="true"
                        title={`Próximamente (día ${item.day})`}
                        className="flex cursor-not-allowed items-center gap-2.5 rounded-md px-3 py-1.5 text-sm text-sidebar-foreground/35"
                      >
                        <Icon className="size-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                        <span className="ml-auto shrink-0 rounded bg-sidebar-accent px-1.5 py-0.5 text-[10px] text-sidebar-foreground/50">
                          Próximamente
                        </span>
                      </span>
                    </li>
                  );
                }
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-md px-3 py-1.5 text-sm transition-colors",
                        active
                          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                          : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                      )}
                    >
                      <Icon
                        className={cn(
                          "size-4 shrink-0",
                          active && "text-brand",
                        )}
                      />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

export function SidebarBrand() {
  return (
    <Link href="/" className="block px-3 text-sidebar-foreground">
      <Logo />
    </Link>
  );
}
