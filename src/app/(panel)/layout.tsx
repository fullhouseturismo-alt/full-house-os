import { DemoBanner } from "@/components/demo-banner";
import { MobileNav } from "@/components/panel/mobile-nav";
import { PropertySwitcher } from "@/components/panel/property-switcher";
import { SidebarBrand, SidebarNav } from "@/components/panel/sidebar";
import { UserFooter } from "@/components/panel/user-footer";
import { getPanelContext } from "@/lib/auth";
import { onlyOps } from "@/lib/ops";
import { ROLE_LABELS } from "@/lib/roles";

export default async function PanelLayout({ children }: LayoutProps<"/">) {
  const ctx = await getPanelContext();
  const ops = onlyOps(ctx);
  const mainRole =
    ctx.roles.find((r) => r.orgKind === "agency") ?? ctx.roles[0];
  const roleLabel = mainRole ? ROLE_LABELS[mainRole.role] : "Sin rol asignado";
  const footer = <UserFooter email={ctx.user.email} roleLabel={roleLabel} />;
  const switcher = (
    <PropertySwitcher
      properties={ctx.properties.map((p) => ({ id: p.id, name: p.name }))}
      currentId={ctx.current?.id ?? null}
    />
  );

  return (
    <div className="flex min-h-dvh flex-1">
      <aside className="dark sticky top-0 hidden h-dvh w-64 shrink-0 flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar py-5 lg:flex">
        <SidebarBrand />
        <div className="mt-6 flex-1 px-2">
          <SidebarNav isAgency={ctx.isAgency} onlyOps={ops} />
        </div>
        <div className="mt-6 border-t border-sidebar-border px-2 pt-4">
          {footer}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background/95 px-3 backdrop-blur lg:px-6">
          <div className="lg:hidden">
            <MobileNav isAgency={ctx.isAgency} onlyOps={ops} footer={footer} />
          </div>
          <span className="hidden text-sm text-muted-foreground sm:inline">
            Alojamiento
          </span>
          {switcher}
        </header>
        {ctx.current?.isDemo && <DemoBanner />}
        <main className="flex-1 px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
