import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { Building2 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { getPanelContext } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { canManage } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { openSetupAction } from "./actions";
import { TYPE_LABELS } from "./types";

export const metadata: Metadata = { title: "Alojamientos" };

export default async function AlojamientosPage() {
  const ctx = await getPanelContext();
  const supabase = await createClient();
  const { data: properties } = await supabase
    .from("properties")
    .select(
      "id, org_id, name, type, city, province, created_at, is_demo, organizations(name)",
    )
    .order("created_at", { ascending: false });

  const canCreate =
    ctx.isAgencyAdmin || ctx.roles.some((r) => r.role === "owner");

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Alojamientos</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {ctx.isAgency
              ? "Todos los alojamientos de la cartera."
              : "Los alojamientos de tu cuenta."}
          </p>
        </div>
        {canCreate && (
          <ButtonLink href="/alojamientos/nuevo">Nuevo alojamiento</ButtonLink>
        )}
      </div>

      {!properties || properties.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={<Building2 />}
          title="Todavía no hay alojamientos"
          description="Creá el primero para empezar."
          action={
            canCreate && (
              <ButtonLink href="/alojamientos/nuevo">
                Nuevo alojamiento
              </ButtonLink>
            )
          }
        />
      ) : (
        <ul
          className="mt-8 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
          data-testid="property-list"
        >
          {properties.map((p) => (
            <li
              key={p.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {p.name}
                  {p.id === ctx.current?.id && (
                    <Badge variant="outline" className="ml-2 align-middle">
                      Elegido
                    </Badge>
                  )}
                  {p.is_demo && (
                    <Badge variant="secondary" className="ml-2 align-middle">
                      Demo
                    </Badge>
                  )}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  {TYPE_LABELS[p.type] ?? p.type}
                  {[p.city, p.province].filter(Boolean).length > 0 &&
                    ` · ${[p.city, p.province].filter(Boolean).join(", ")}`}
                  {ctx.isAgency &&
                    p.organizations &&
                    ` · Cliente: ${p.organizations.name}`}
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                Alta {formatDate(p.created_at)}
              </p>
              {canManage(ctx, p.org_id, p.id) && (
                <form action={openSetupAction}>
                  <input type="hidden" name="propertyId" value={p.id} />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    aria-label={`Puesta en marcha de ${p.name}`}
                  >
                    Puesta en marcha
                  </Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
