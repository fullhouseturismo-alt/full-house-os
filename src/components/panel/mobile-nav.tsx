"use client";
import { MenuIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { SidebarBrand, SidebarNav } from "./sidebar";

export function MobileNav({
  isAgency,
  onlyOps,
  footer,
}: {
  isAgency: boolean;
  onlyOps: boolean;
  footer: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button variant="ghost" size="icon" aria-label="Abrir menú">
            <MenuIcon />
          </Button>
        }
      />
      <SheetContent
        side="left"
        className="dark w-72 overflow-y-auto border-sidebar-border bg-sidebar p-4 text-sidebar-foreground"
      >
        <SheetTitle className="sr-only">Menú</SheetTitle>
        <SidebarBrand />
        <div className="mt-6">
          <SidebarNav
            isAgency={isAgency}
            onlyOps={onlyOps}
            onNavigate={() => setOpen(false)}
          />
        </div>
        <div className="mt-6 border-t border-sidebar-border pt-4">{footer}</div>
      </SheetContent>
    </Sheet>
  );
}
