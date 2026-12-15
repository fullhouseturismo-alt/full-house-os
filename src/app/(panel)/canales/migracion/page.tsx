import type { Metadata } from "next";
import { ArrowLeft, Route } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import {
  MigrationChecklist,
  type StepLink,
} from "@/components/channels/migration-checklist";
import { buildMappingRows } from "@/domain/channels/mapping-view";
import {
  MIGRATION_HORIZON_DAYS,
  migrationProgress,
  migrationSteps,
  readMigrationMarks,
  type MigrationFacts,
  type MigrationStep,
} from "@/domain/channels/migration-checklist";
import { addDays } from "@/domain/pms/calendar";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Migración a Channex" };

const LINKS: Partial<Record<MigrationStep["n"], StepLink>> = {
  1: { href: "/alojamientos", label: "Cargar unidades" },
  2: { href: "/tarifas", label: "Cargar tarifas" },
  3: { href: "/reservas/importar", label: "Importar reservas" },
  5: { href: "/canales?seccion=mapeo", label: "Conectar y mapear" },
  6: { href: "/canales?seccion=salud", label: "Ver disponibilidad" },
};

export default async function MigracionPage() {
  const ctx = await getPanelContext();
  if (!ctx.current) {
    return (
      <EmptyState
        className="mt-8"
        icon={<Route />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  }
  const current = ctx.current;
  const editable = canManage(ctx, current.orgId, current.id);
  const today = toLocalDateString(new Date());
  const lastDay = addDays(today, MIGRATION_HORIZON_DAYS - 1);
  const supabase = await createClient();

  const [propRes, typesRes, unitsRes, plansRes, futureRes, connRes] =
    await Promise.all([
      supabase
        .from("properties")
        .select("source_of_truth, settings")
        .eq("id", current.id)
        .single(),
      supabase
        .from("unit_types")
        .select("id, name")
        .eq("property_id", current.id)
        .order("sort_order"),
      supabase
        .from("units")
        .select("id", { count: "exact", head: true })
        .eq("property_id", current.id)
        .eq("active", true),
      supabase
        .from("rate_plans")
        .select("id, name")
        .eq("property_id", current.id)
        .eq("active", true)
        .order("created_at"),
      supabase
        .from("reservations")
        .select("id", { count: "exact", head: true })
        .eq("property_id", current.id)
        .gte("check_out", today)
        .in("status", ["tentative", "confirmed", "checked_in"]),
      supabase
        .from("channel_connections")
        .select("id, status")
        .eq("property_id", current.id)
        .eq("provider", "channex")
        .maybeSingle(),
    ]);

  const types = typesRes.data ?? [];
  const plans = plansRes.data ?? [];
  const mainPlan = plans[0] ?? null;
  const ratedRes = mainPlan
    ? await supabase
        .from("rates")
        .select("id", { count: "exact", head: true })
        .eq("property_id", current.id)
        .eq("rate_plan_id", mainPlan.id)
        .gte("date", today)
        .lte("date", lastDay)
    : { count: 0 };

  const conn = connRes.data;
  const mappingRes = conn
    ? await supabase
        .from("channel_mappings")
        .select("local_kind, local_id, unit_type_id, external_id")
        .eq("connection_id", conn.id)
    : { data: [] };
  const mapping = buildMappingRows({
    unitTypes: types,
    ratePlans: plans,
    mappings: mappingRes.data ?? [],
  });

  const facts: MigrationFacts = {
    unitTypes: types.length,
    activeUnits: unitsRes.count ?? 0,
    activeRatePlans: plans.length,
    ratedCells: ratedRes.count ?? 0,
    futureReservations: futureRes.count ?? 0,
    channex: conn
      ? {
          status: conn.status as
            "pending" | "active" | "error" | "disconnected",
          mappingComplete: mapping.complete,
          mappedCount: mapping.mapped,
          mappingTotal: mapping.total,
        }
      : null,
    sourceOfTruth: propRes.data?.source_of_truth ?? "internal",
    marks: readMigrationMarks(propRes.data?.settings),
  };
  const steps = migrationSteps(facts);
  const progress = migrationProgress(steps);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <ButtonLink href="/canales" variant="ghost" size="sm" className="-ml-2">
        <ArrowLeft aria-hidden />
        Volver a Canales
      </ButtonLink>
      <PageHeader
        title="Pasar a Channex"
        description="Lista para mudar el alojamiento desde otro channel manager sin vender dos veces la misma noche. Hacelo en orden: el último paso se habilita cuando todo lo anterior está listo."
      />

      <div
        className="rounded-xl border border-border p-4"
        data-testid="migration-progress"
      >
        <p className="text-sm">
          <span className="font-heading text-2xl font-semibold tabular-nums">
            {progress.done} de {progress.total}
          </span>{" "}
          pasos listos
        </p>
        <div
          className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Avance de la migración"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
        >
          <div
            className="h-full bg-brand"
            style={{ width: `${(progress.done * 100) / progress.total}%` }}
          />
        </div>
        {progress.next && (
          <p className="mt-2 text-sm text-muted-foreground">
            Lo próximo:{" "}
            <span className="text-foreground">{progress.next.title}</span>.
          </p>
        )}
        {!editable && (
          <p className="mt-2 text-sm text-muted-foreground">
            Podés ver el avance. Para marcar pasos o activar hace falta ser
            dueño, encargado o de Full House.
          </p>
        )}
      </div>

      <MigrationChecklist
        propertyId={current.id}
        steps={steps}
        links={LINKS}
        editable={editable}
      />
    </div>
  );
}
