import { LogOutIcon } from "lucide-react";
import { signOut } from "@/app/auth/actions";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";

export function UserFooter({
  email,
  roleLabel,
}: {
  email: string;
  roleLabel: string;
}) {
  return (
    <div className="space-y-2 px-1 text-sidebar-foreground">
      <div className="px-2">
        <p className="truncate text-sm">{email}</p>
        <p className="text-xs text-sidebar-foreground/50">{roleLabel}</p>
      </div>
      <ThemeToggle className="w-full justify-start text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
      <form action={signOut}>
        <Button
          type="submit"
          variant="ghost"
          size="sm"
          className="w-full justify-start text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <LogOutIcon />
          Salir
        </Button>
      </form>
    </div>
  );
}
