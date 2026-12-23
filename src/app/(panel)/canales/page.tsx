import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Route } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { es } from "date-fns/locale";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader, textParam } from "@/components/panel/page-header";
import {
  ChannelTabs,
  type ChannelTab,
} from "@/components/channels/channel-tabs";
import {
  HealthSection,
  type LastPushView,
} from "@/components/channels/health-section";
import { IcalPanel, type IcalUnitView } from "@/components/channels/ical-panel";
import { MappingTable } from "@/components/channels/mapping-table";
import {
  StatusCard,
  type ConnectionView,
} from "@/components/channels/status-card";
import type { AvailabilityRow } from "@/components/channels/availability-grid";
import {
  channelRiskText,
  icalExportUrl,
  icalFeedErrorText,
  loadReportedAvailability,
} from "@/components/channels/channel-data";
import {
  connectionHealth,
  countByChannel,
  OTA_CHANNELS,
  OVERBOOKING_RESOLUTION_LABEL,
  syncErrorText,
  syncLogText,
  timeAgo,
  type ChannelProvider,
  type ConnectionStatus,
  type SyncKind,
  type SyncStatus,
} from "@/domain/channels/health-view";
import { buildMappingRows } from "@/domain/channels/mapping-view";
import { readMigrationMarks } from "@/domain/channels/migration-checklist";
import { connectionSummary } from "@/domain/channels/status-view";
import { addDays } from "@/domain/pms/calendar";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime, localToUtc, toLocalDateString } from "@/lib/dates";
import { BOOKING_CHANNEL } from "@/lib/labels";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Canales" };

const HORIZON = 14;
const DAY = 86_400_000;
const TABS: ChannelTab[] = ["salud", "mapeo", "ical"];

export default async function CanalesPage({
  searchParams,
}: PageProps<"/canales">) {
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
  const sp = await searchParams;
  const tabParam = textParam(sp.seccion) as ChannelTab;
  const tab: ChannelTab = TABS.includes(tabParam) ? tabParam : "salud";
  const editable = canManage(ctx, current.orgId, current.id);
  const now = new Date();
  const today = toLocalDateString(now);
  const supabase = await createClient();

  const [propRes, connRes, typesRes, plansRes] = await Promise.all([
    supabase
      .from("properties")
      .select("source_of_truth, settings")
      .eq("id", current.id)
      .single(),
    supabase
      .from("channel_connections")
      .select(
        "id, provider, status, external_property_id, certified, last_push_at, last_pull_at, last_error",
      )
      .eq("property_id", current.id)
      .order("created_at"),
    supabase
      .from("unit_types")
      .select("id, name")
      .eq("property_id", current.id)
      .order("sort_order")
      .order("name"),
    supabase
      .from("rate_plans")
      .select("id, name")
      .eq("property_id", current.id)
      .eq("active", true)
      .order("name"),
  ]);
  const source = propRes.data?.source_of_truth ?? "internal";
  const connections = connRes.data ?? [];
  const types = typesRes.data ?? [];
  const plans = plansRes.data ?? [];
  const channex =
    connections.find(
      (c) => c.provider === "channex" && c.status !== "disconnected",
    ) ?? null;

  // Último resultado del registro por conexión, para el semáforo.
  const { data: recentLogs } = await supabase
    .from("ari_sync_log")
    .select("id, connection_id, kind, status, items, response, at")
    .eq("property_id", current.id)
    .order("at", { ascending: false })
    .limit(50);
  const logs = recentLogs ?? [];
  const lastLogBy = new Map<string, (typeof logs)[number]>();
  for (const l of logs)
    if (l.connection_id && !lastLogBy.has(l.connection_id))
      lastLogBy.set(l.connection_id, l);

  const connectionViews: ConnectionView[] = connections.map((c) => {
    const last = lastLogBy.get(c.id);
    return {
      id: c.id,
      provider: c.provider as ChannelProvider,
      status: c.status as ConnectionStatus,
      externalPropertyId: c.external_property_id,
      certified: c.certified,
      health: connectionHealth(
        {
          provider: c.provider as ChannelProvider,
          status: c.status as ConnectionStatus,
          lastPushAt: c.last_push_at,
          lastPullAt: c.last_pull_at,
          lastSyncStatus: (last?.status as SyncStatus | undefined) ?? null,
          lastError: c.last_error,
        },
        now,
      ),
    };
  });

  // Mapeo: se necesita en Mapeo y para saber si la migración está lista.
  const { data: mappingData } = channex
    ? await supabase
        .from("channel_mappings")
        .select("local_kind, local_id, unit_type_id, external_id")
        .eq("connection_id", channex.id)
    : { data: [] };
  const mapping = buildMappingRows({
    unitTypes: types,
    ratePlans: plans,
    mappings: mappingData ?? [],
  });
  const marks = readMigrationMarks(propRes.data?.settings);
  const migrationReady = Boolean(
    channex?.status === "active" &&
    mapping.complete &&
    marks.old_cm_disconnected &&
    marks.availability_verified,
  );

  const header = (
    <PageHeader
      title="Canales"
      description="Con qué OTAs está conectado el alojamiento, si los cambios están llegando y qué hacer cuando algo falla."
      actions={
        <ButtonLink
          href="/canales/migracion"
          variant="outline"
          data-testid="open-migration"
        >
          Abrir asistente de migración
        </ButtonLink>
      }
    />
  );

  const status = (
    <StatusCard
      propertyId={current.id}
      source={source}
      summary={connectionSummary(
        source,
        connectionViews.map((c) => ({
          provider: c.provider,
          status: c.status,
        })),
      )}
      riskNotice={channelRiskText(source)}
      connections={connectionViews}
      editable={editable}
      migrationReady={migrationReady}
    />
  );

  let body: ReactNode = null;

  if (tab === "mapeo") {
    body =
      mapping.total === 0 ? (
        <EmptyState
          title="No hay nada para mapear"
          description="Cargá tus unidades y al menos un plan de tarifa. Después volvé acá."
          action={
            <ButtonLink href="/alojamientos/unidades">
              Cargar unidades
            </ButtonLink>
          }
        />
      ) : (
        <>
          {!channex && (
            <p className="mb-4 rounded-lg border border-warning/60 bg-warning/15 px-4 py-2 text-sm">
              Todavía no hay conexión con Channex. Conectala arriba y después
              mapeá cada tipo y cada plan.
            </p>
          )}
          <MappingTable
            propertyId={current.id}
            summary={mapping}
            editable={editable && Boolean(channex)}
            connected={Boolean(channex)}
          />
        </>
      );
  }

  if (tab === "salud") {
    const sinceToday = localToUtc(today).toISOString();
    const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString();
    const [todayRes, alertsRes, availRes, reported, icalCountRes] =
      await Promise.all([
        supabase
          .from("reservations")
          .select("channel")
          .eq("property_id", current.id)
          .gte("created_at", sinceToday)
          .in("channel", [...OTA_CHANNELS]),
        supabase
          .from("overbooking_alerts")
          .select(
            "id, detected_at, reservation_id, conflicting_reservation_id, resolution, notes",
          )
          .eq("property_id", current.id)
          .eq("resolution", "pending")
          .order("detected_at", { ascending: false })
          .limit(20),
        supabase.rpc("availability", {
          p_property_id: current.id,
          p_check_in: today,
          p_check_out: addDays(today, HORIZON),
        }),
        channex
          ? loadReportedAvailability(
              supabase,
              current.id,
              today,
              addDays(today, HORIZON),
            )
          : Promise.resolve(null),
        supabase
          .from("ical_feeds")
          .select("id", { count: "exact", head: true })
          .eq("property_id", current.id)
          .eq("direction", "import"),
      ]);

    const lastPushes: LastPushView[] = connectionViews
      .filter((c) => c.status !== "disconnected")
      .map((c) => {
        const conn = connections.find((x) => x.id === c.id)!;
        const at =
          c.provider === "ical"
            ? (conn.last_pull_at ?? conn.last_push_at)
            : conn.last_push_at;
        const last = lastLogBy.get(c.id);
        return {
          connectionId: c.id,
          provider: c.provider,
          agoText: at
            ? `Último envío ${timeAgo(at, now)}`
            : "Todavía no se mandó nada",
          atText: at ? formatDateTime(at) : null,
          level: c.health.level,
          resultText: last
            ? syncLogText({
                kind: last.kind as SyncKind,
                status: last.status as SyncStatus,
                items: last.items,
                response: last.response,
              })
            : c.health.text,
        };
      });

    const errors = logs
      .filter((l) => l.status !== "ok" && l.at >= weekAgo)
      .slice(0, 10)
      .map((l) => ({
        id: l.id,
        atText: formatDateTime(l.at),
        text: syncLogText({
          kind: l.kind as SyncKind,
          status: l.status as SyncStatus,
          items: l.items,
          response: l.response,
        }),
      }));
    // Errores de la conexión que no quedaron en el registro (por ejemplo, al conectar).
    for (const c of connections)
      if (c.last_error && c.status === "error")
        errors.unshift({
          id: `conn-${c.id}`,
          atText: "Ahora",
          text: syncErrorText(c.last_error),
        });

    const todayRows = todayRes.data ?? [];
    const todayByChannel = countByChannel(todayRows).map((r) => ({
      channel: r.channel,
      label: BOOKING_CHANNEL[r.channel],
      count: r.count,
    }));

    const overbookings = (alertsRes.data ?? []).map((a) => ({
      id: a.id,
      detectedText: timeAgo(a.detected_at, now),
      reservationId: a.reservation_id,
      conflictingId: a.conflicting_reservation_id,
      label: OVERBOOKING_RESOLUTION_LABEL[a.resolution] ?? "Sin resolver",
      notes: a.notes,
    }));

    const avail = availRes.data ?? [];
    const availability: AvailabilityRow[] = types.map((t) => ({
      typeId: t.id,
      typeName: t.name,
      cells: Array.from({ length: HORIZON }, (_, i) => {
        const date = addDays(today, i);
        const row = avail.find(
          (a) => a.unit_type_id === t.id && a.night === date,
        );
        const noon = new Date(`${date}T12:00:00Z`);
        return {
          date,
          weekday: formatInTimeZone(noon, "UTC", "EEEEEE", { locale: es }),
          day: formatInTimeZone(noon, "UTC", "d"),
          own: row?.available ?? 0,
          reported: reported?.get(`${t.id}:${date}`) ?? null,
        };
      }),
    }));
    const allVerified = avail.length > 0 && avail.every((a) => a.verified);

    body = (
      <HealthSection
        propertyId={current.id}
        canSync={editable}
        syncTargets={{
          channex: Boolean(channex),
          ical: (icalCountRes.count ?? 0) > 0,
        }}
        lastPushes={lastPushes}
        errors={errors}
        todayByChannel={todayByChannel}
        todayTotal={todayRows.length}
        overbookings={overbookings}
        availability={availability}
        availabilityConfidence={allVerified ? "verified" : "proxy"}
        reportedAvailable={reported !== null}
        horizonDays={HORIZON}
      />
    );
  }

  if (tab === "ical") {
    const [unitsRes, feedsRes] = await Promise.all([
      supabase
        .from("units")
        .select("id, name, unit_type_id")
        .eq("property_id", current.id)
        .eq("active", true)
        .order("name"),
      supabase
        .from("ical_feeds")
        .select(
          "id, unit_id, unit_type_id, direction, url, export_token, last_synced_at, last_error",
        )
        .eq("property_id", current.id)
        .order("created_at"),
    ]);
    const feeds = feedsRes.data ?? [];
    const typeName = new Map(types.map((t) => [t.id, t.name]));
    const units: IcalUnitView[] = (unitsRes.data ?? [])
      .map((u) => {
        const exp = feeds.find(
          (f) =>
            f.direction === "export" && f.unit_id === u.id && f.export_token,
        );
        return {
          unitId: u.id,
          unitName: u.name,
          typeName: typeName.get(u.unit_type_id) ?? "",
          imports: feeds
            .filter(
              (f) => f.direction === "import" && f.unit_id === u.id && f.url,
            )
            .map((f) => ({
              id: f.id,
              url: f.url ?? "",
              lastSyncText: f.last_synced_at
                ? `${timeAgo(f.last_synced_at, now)} (${formatDateTime(f.last_synced_at)})`
                : "todavía no se leyó",
              error: f.last_error ? icalFeedErrorText(f.last_error) : null,
            })),
          exportUrl: exp?.export_token ? icalExportUrl(exp.export_token) : null,
        };
      })
      .sort(
        (a, b) =>
          a.typeName.localeCompare(b.typeName) ||
          a.unitName.localeCompare(b.unitName, "es", { numeric: true }),
      );

    body =
      units.length === 0 ? (
        <EmptyState
          title="No hay unidades activas"
          description="Cargá tus unidades para conectar sus calendarios iCal."
          action={
            <ButtonLink href="/alojamientos/unidades">
              Cargar unidades
            </ButtonLink>
          }
        />
      ) : (
        <>
          <p className="mb-4 max-w-prose text-sm text-muted-foreground">
            Para alojamientos que todavía no pasaron a Channex. Los calendarios
            se leen cada 15 minutos, así que una OTA puede vender una noche que
            ya se vendió acá en ese rato.
          </p>
          <IcalPanel
            propertyId={current.id}
            units={units}
            editable={editable}
          />
        </>
      );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {header}
      {status}
      <ChannelTabs
        current={tab}
        badges={{ mapeo: channex ? mapping.missing : 0 }}
      />
      <div>{body}</div>
    </div>
  );
}
