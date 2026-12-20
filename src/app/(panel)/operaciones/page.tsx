// Limpieza y mantenimiento. Pensada para el celular: cada unidad es una tarjeta con un botón.
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/desk/action-form";
import { AutoRefresh } from "@/components/desk/auto-refresh";
import { Field, Fold, Section, UnitStatusBadge } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { addDays } from "@/domain/booking/stay";
import {
  buildBoard,
  isReady,
  JOB_LABEL,
  type BoardStay,
  type UnitStatus,
} from "@/domain/pms/housekeeping";
import { PRIORITY_KEYS, type Priority } from "@/domain/pms/maintenance";
import { getPanelContext } from "@/lib/auth";
import { formatDate, formatLongDate, localToUtc } from "@/lib/dates";
import { getOps } from "@/lib/ops";
import { fetchAllPages } from "@/lib/supabase/pages";
import { createServiceReader } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { TaskRow } from "./task-row";
import {
  completeTaskAction,
  newMaintenanceAction,
  resolveMaintenanceAction,
  unitStatusAction,
} from "./actions";

export const metadata: Metadata = { title: "Limpieza y mantenimiento" };

const PRIORITY: Record<Priority, string> = {
  urgent: "Urgente",
  high: "Alta",
  normal: "Normal",
  low: "Baja",
};
const order = (p: string) => PRIORITY_KEYS.indexOf(p as Priority);

export default async function OperacionesPage({
  searchParams,
}: PageProps<"/operaciones">) {
  const ctx = await getPanelContext();
  const ops = ctx.current && (await getOps(ctx.current.id));
  if (!ops)
    return (
      <EmptyState
        title="Limpieza y mantenimiento"
        description="No tenés acceso a esta parte del alojamiento."
      />
    );
  const tomorrow = textParam((await searchParams).dia) === "manana";
  const date = tomorrow ? addDays(ops.today, 1) : ops.today;
  const propertyId = ops.propertyId;
  const db = await createServiceReader();
  // Cada uno ve lo suyo: limpieza lo de limpieza; lo que resuelve recepción, solo el mostrador.
  const requestTypes = ops.desk
    ? (["housekeeping", "request", "incident", "recovery"] as const)
    : ops.clean
      ? (["housekeeping"] as const)
      : null;
  const [unitsRes, staysRes, logsRes, tasksRes, requestsRes] =
    await Promise.all([
      db
        .from("units")
        .select("id, name, housekeeping_status, unit_types(name)")
        .eq("property_id", propertyId)
        .eq("active", true),
      fetchAllPages((a, b) =>
        db
          .from("reservations")
          .select(
            "id, check_in, check_out, status, arrival_time, reservation_units(unit_id)",
          )
          .eq("property_id", propertyId)
          .in("status", ["confirmed", "checked_in", "checked_out"])
          .lte("check_in", date)
          .gte("check_out", date)
          .order("id")
          .range(a, b),
      ),
      db
        .from("housekeeping_logs")
        .select("unit_id")
        .eq("property_id", propertyId)
        .in("to_status", ["clean", "inspected"])
        .gte("at", localToUtc(ops.today, "00:00", ops.timezone).toISOString()),
      db
        .from("tasks")
        .select(
          "id, title, details, priority, created_at, due_at, origin, source_ref, units(name)",
        )
        .eq("property_id", propertyId)
        .eq("type", "maintenance")
        .in("status", ["open", "in_progress"])
        .order("created_at")
        .limit(200),
      requestTypes
        ? db
            .from("tasks")
            .select("id, title, details, priority, due_at, origin, units(name)")
            .eq("property_id", propertyId)
            .in("type", [...requestTypes])
            // La limpieza de salida que arma el sistema ya está en el tablero de arriba.
            .or("origin.neq.system,type.neq.housekeeping")
            .in("status", ["open", "in_progress"])
            .order("due_at", { nullsFirst: false })
            .limit(200)
        : { data: [] },
    ]);
  const rows = buildBoard({
    date,
    today: ops.today,
    units: (unitsRes.data ?? []).map((u) => ({
      id: u.id,
      name: u.name,
      typeName: u.unit_types?.name ?? "",
      status: u.housekeeping_status as UnitStatus,
    })),
    stays: staysRes.data.flatMap((s) =>
      s.reservation_units.map((u) => ({
        unitId: u.unit_id,
        checkIn: s.check_in,
        checkOut: s.check_out,
        status: s.status as BoardStay["status"],
        arrivalTime: s.arrival_time,
      })),
    ),
    cleanedToday: new Set((logsRes.data ?? []).map((l) => l.unit_id)),
  });
  const todo = rows.filter(
    (r) => r.job !== "none" && !r.done && r.status !== "out_of_service",
  );
  const rest = rows.filter((r) => !todo.includes(r));
  const byName = [...rows].sort((a, b) =>
    a.name.localeCompare(b.name, "es", { numeric: true }),
  );
  const tasks = (tasksRes.data ?? []).sort(
    (a, b) => order(a.priority) - order(b.priority),
  );

  const requests = requestsRes.data ?? [];
  const now = new Date();

  const button = (
    unitId: string,
    status: "clean" | "inspected" | "dirty",
    label: string,
    primary = false,
  ) => (
    <ActionForm
      action={unitStatusAction}
      submit={label}
      variant={primary ? "default" : "ghost"}
      size={primary ? "lg" : "sm"}
      hidden={{ propertyId, unitId, status }}
      testId={`set-${status}`}
      className="space-y-2"
    />
  );
  const tab = (href: string, label: string, on: boolean) => (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={cn(
        "rounded-lg border px-4 py-2 text-sm",
        on
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border",
      )}
    >
      {label}
    </Link>
  );

  return (
    <div className="mx-auto max-w-4xl">
      <AutoRefresh seconds={60} />
      <PageHeader
        title="Limpieza y mantenimiento"
        description={
          <span className="block first-letter:uppercase">
            {formatLongDate(`${date}T12:00:00Z`)}
          </span>
        }
        actions={
          <div className="flex gap-2">
            {tab("/operaciones", "Hoy", !tomorrow)}
            {tab("/operaciones?dia=manana", "Mañana", tomorrow)}
          </div>
        }
      />
      {requestTypes && !tomorrow && (
        <Section
          title={`Pedidos de huéspedes (${requests.length})`}
          className="mt-5"
          testId="requests"
        >
          {requests.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay pedidos pendientes.
            </p>
          ) : (
            <ul className="space-y-3">
              {requests.map((t) => (
                <TaskRow
                  key={t.id}
                  task={t}
                  now={now}
                  testId="request-row"
                  action={
                    <ActionForm
                      action={completeTaskAction}
                      submit="Hecho"
                      size="lg"
                      hidden={{ propertyId, taskId: t.id }}
                      testId="complete"
                    />
                  }
                />
              ))}
            </ul>
          )}
        </Section>
      )}
      <Section
        title={tomorrow ? "Lo que viene mañana" : `Para hacer (${todo.length})`}
        className="mt-5"
        testId="board"
      >
        {todo.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {tomorrow ? "Mañana no hay limpieza prevista." : "Está todo hecho."}
          </p>
        ) : (
          <ul className="space-y-3">
            {todo.map((r) => (
              <li
                key={r.unitId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                data-testid="board-row"
                data-unit={r.name}
              >
                <div>
                  <p className="text-base font-medium">{r.name}</p>
                  <p className="text-sm">
                    {JOB_LABEL[r.job]}
                    {r.waitingCheckout && (
                      <span className="text-muted-foreground">
                        {" "}
                        · todavía hay huésped
                      </span>
                    )}
                  </p>
                  {r.arrival !== null && (
                    <p className="text-sm font-medium text-destructive">
                      {r.arrival
                        ? `Llega alguien a las ${r.arrival}`
                        : "Llega alguien, sin horario"}
                    </p>
                  )}
                </div>
                {!tomorrow &&
                  (ops.clean && !r.waitingCheckout ? (
                    button(
                      r.unitId,
                      "clean",
                      r.job === "stayover" ? "Repaso hecho" : "Marcar lista",
                      true,
                    )
                  ) : (
                    <UnitStatusBadge status={r.status} />
                  ))}
              </li>
            ))}
          </ul>
        )}
      </Section>
      {!tomorrow && (
        <Section title="El resto" className="mt-5" testId="board-rest">
          <ul className="divide-y divide-border">
            {rest.map((r) => (
              <li
                key={r.unitId}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
                data-unit={r.name}
              >
                <span className="text-sm">
                  {r.name}
                  {r.done && (
                    <span className="text-muted-foreground">
                      {" "}
                      · {JOB_LABEL[r.job]}: listo
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  <UnitStatusBadge status={r.status} />
                  {ops.clean &&
                    r.status === "clean" &&
                    button(r.unitId, "inspected", "Revisada")}
                  {ops.clean &&
                    isReady(r.status) &&
                    button(r.unitId, "dirty", "Está sucia")}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section
        title={`Mantenimiento (${tasks.length})`}
        className="mt-5"
        testId="maintenance"
      >
        {tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nada para arreglar.</p>
        ) : (
          <ul className="space-y-3">
            {tasks.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                now={now}
                testId="maintenance-row"
                extra={
                  <>
                    {" "}
                    · Prioridad {PRIORITY[
                      t.priority as Priority
                    ].toLowerCase()}{" "}
                    · {formatDate(t.created_at, ops.timezone)}
                    {t.source_ref?.startsWith("block:") &&
                      " · unidad bloqueada"}
                  </>
                }
                action={
                  ops.fix && (
                    <ActionForm
                      action={resolveMaintenanceAction}
                      submit="Arreglado"
                      variant="outline"
                      hidden={{ propertyId, taskId: t.id }}
                      testId="resolve"
                    />
                  )
                }
              />
            ))}
          </ul>
        )}
        <div className="mt-4">
          <Fold title="Cargar algo para arreglar" testId="new-task">
            <ActionForm
              action={newMaintenanceAction}
              submit="Cargar tarea"
              hidden={{ propertyId }}
              testId="maintenance-form"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Qué pasa" htmlFor="mt-title">
                  <Input
                    id="mt-title"
                    name="title"
                    required
                    maxLength={120}
                    placeholder="Ej. pierde la canilla del baño"
                  />
                </Field>
                <Field label="Dónde" htmlFor="mt-unit">
                  <NativeSelect id="mt-unit" name="unitId" className="w-full">
                    <NativeSelectOption value="">
                      General (no es una unidad)
                    </NativeSelectOption>
                    {byName.map((r) => (
                      <NativeSelectOption key={r.unitId} value={r.unitId}>
                        {r.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="Prioridad" htmlFor="mt-prio">
                  <NativeSelect
                    id="mt-prio"
                    name="priority"
                    defaultValue="normal"
                    className="w-full"
                  >
                    {PRIORITY_KEYS.map((p) => (
                      <NativeSelectOption key={p} value={p}>
                        {PRIORITY[p]}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="Detalle (opcional)" htmlFor="mt-det">
                  <Input id="mt-det" name="details" maxLength={1000} />
                </Field>
              </div>
              {ops.fix && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="block" className="size-4" />
                  Bloquear la unidad en el calendario y en los canales
                </label>
              )}
              <div className={ops.fix ? "grid grid-cols-2 gap-3" : "hidden"}>
                <Field label="Bloqueada desde" htmlFor="mt-from">
                  <Input
                    id="mt-from"
                    name="from"
                    type="date"
                    required
                    defaultValue={ops.today}
                  />
                </Field>
                <Field label="Disponible otra vez el" htmlFor="mt-to">
                  <Input
                    id="mt-to"
                    name="to"
                    type="date"
                    required
                    defaultValue={addDays(ops.today, 1)}
                  />
                </Field>
              </div>
            </ActionForm>
          </Fold>
        </div>
      </Section>
    </div>
  );
}
