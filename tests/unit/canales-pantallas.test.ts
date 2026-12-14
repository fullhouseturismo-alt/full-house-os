// Día 8, pantallas de Canales: textos de error entendibles, semáforo de cada conexión, mapeo y
// estado calculado de los pasos del asistente de migración.
import { describe, expect, it } from "vitest";
import {
  connectionHealth,
  countByChannel,
  extractRawError,
  syncErrorText,
  syncLogText,
  timeAgo,
} from "@/domain/channels/health-view";
import { buildMappingRows } from "@/domain/channels/mapping-view";
import {
  migrationProgress,
  migrationSteps,
  readMigrationMarks,
  withMigrationMark,
  type MigrationFacts,
} from "@/domain/channels/migration-checklist";
import { connectionSummary } from "@/domain/channels/status-view";

const NOW = new Date("2026-12-14T15:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;

describe("timeAgo", () => {
  it("dice hace cuánto en castellano", () => {
    expect(timeAgo(null, NOW)).toBe("nunca");
    expect(timeAgo(ago(20_000), NOW)).toBe("recién");
    expect(timeAgo(ago(5 * MIN), NOW)).toBe("hace 5 min");
    expect(timeAgo(ago(3 * HOUR), NOW)).toBe("hace 3 h");
    expect(timeAgo(ago(25 * HOUR), NOW)).toBe("hace 1 día");
    expect(timeAgo(ago(80 * HOUR), NOW)).toBe("hace 3 días");
  });
});

describe("textos de error", () => {
  it("saca el mensaje técnico de distintas formas de respuesta", () => {
    expect(extractRawError({ error: "timeout" })).toBe("timeout");
    expect(
      extractRawError({ errors: [{ title: "Room type not found" }] }),
    ).toBe("Room type not found");
    expect(extractRawError({ errors: { code: "validation_error" } })).toBe(
      'code: "validation_error"',
    );
    expect(extractRawError("fetch failed")).toBe("fetch failed");
    expect(extractRawError({ status: 503 })).toBe("HTTP 503");
    expect(extractRawError(null)).toBeNull();
  });

  it("traduce errores conocidos sin códigos técnicos", () => {
    expect(syncErrorText("timeout")).toMatch(/no respondió a tiempo/);
    expect(syncErrorText("HTTP 429 Too Many Requests")).toMatch(
      /pidió esperar/,
    );
    expect(syncErrorText("401 Unauthorized")).toMatch(/clave de acceso/);
    expect(syncErrorText("Room type not found")).toMatch(/pestaña Mapeo/);
    expect(syncErrorText("422 validation failed")).toMatch(
      /no aceptó algunos datos/,
    );
    expect(syncErrorText("HTTP 503")).toMatch(/falla de su lado/);
    expect(syncErrorText(null)).toMatch(/Sincronizar ahora/);
    expect(syncErrorText("algo rarísimo")).toMatch(/no reconocemos/);
  });

  it("ningún texto lleva el código crudo ni vocabulario prohibido", () => {
    const samples = [
      "timeout",
      "429",
      "401",
      "404",
      "422",
      "500",
      "zzz",
      null,
    ].map((s) => syncErrorText(s));
    for (const t of samples) {
      expect(t).not.toMatch(/\b\d{3}\b/);
      expect(t).not.toMatch(/optimiz|potenci|engagement|sinergia/i);
      expect(t).not.toContain("—");
    }
  });

  it("arma la frase de cada fila del registro", () => {
    expect(
      syncLogText({
        kind: "push_delta",
        status: "ok",
        items: 1,
        response: { ok: true },
      }),
    ).toBe("Envío de cambios: 1 dato enviado.");
    expect(
      syncLogText({
        kind: "push_full",
        status: "ok",
        items: 30,
        response: null,
      }),
    ).toBe("Envío completo: 30 datos enviados.");
    expect(
      syncLogText({
        kind: "push_delta",
        status: "failed",
        items: 0,
        response: { error: "timeout" },
      }),
    ).toMatch(/^Envío de cambios falló\. El channel manager no respondió/);
    expect(
      syncLogText({
        kind: "booking_pull",
        status: "partial",
        items: 2,
        response: {},
      }),
    ).toMatch(/^Lectura de reservas a medias\./);
  });
});

describe("semáforo de la conexión", () => {
  const base = { provider: "channex" as const, status: "active" as const };
  it("verde si mandó hace poco y salió bien", () => {
    expect(
      connectionHealth(
        { ...base, lastPushAt: ago(5 * MIN), lastSyncStatus: "ok" },
        NOW,
      ).level,
    ).toBe("ok");
  });
  it("rojo si la conexión o el último envío fallaron", () => {
    expect(
      connectionHealth(
        { ...base, status: "error", lastPushAt: ago(MIN), lastError: "401" },
        NOW,
      ),
    ).toEqual({
      level: "error",
      text: syncErrorText("401"),
    });
    expect(
      connectionHealth(
        { ...base, lastPushAt: ago(MIN), lastSyncStatus: "failed" },
        NOW,
      ).level,
    ).toBe("error");
  });
  it("amarillo si no manda hace más de un día, si nunca mandó, si quedó a medias o pendiente", () => {
    expect(
      connectionHealth({ ...base, lastPushAt: ago(27 * HOUR) }, NOW).level,
    ).toBe("warning");
    expect(connectionHealth({ ...base, lastPushAt: null }, NOW).level).toBe(
      "warning",
    );
    expect(
      connectionHealth(
        { ...base, lastPushAt: ago(MIN), lastSyncStatus: "partial" },
        NOW,
      ).level,
    ).toBe("warning");
    expect(
      connectionHealth({ ...base, status: "pending", lastPushAt: null }, NOW)
        .level,
    ).toBe("warning");
  });
  it("gris si está desconectado", () => {
    expect(
      connectionHealth(
        { ...base, status: "disconnected", lastPushAt: null },
        NOW,
      ).level,
    ).toBe("off");
  });
  it("iCal se mide por la última lectura", () => {
    expect(
      connectionHealth(
        {
          provider: "ical",
          status: "active",
          lastPushAt: null,
          lastPullAt: ago(10 * MIN),
        },
        NOW,
      ).level,
    ).toBe("ok");
  });
});

describe("reservas de hoy por canal", () => {
  it("cuenta y ordena de mayor a menor", () => {
    expect(
      countByChannel([
        { channel: "airbnb" },
        { channel: "booking" },
        { channel: "booking" },
        { channel: "agoda" },
      ]),
    ).toEqual([
      { channel: "booking", count: 2 },
      { channel: "agoda", count: 1 },
      { channel: "airbnb", count: 1 },
    ]);
  });
});

describe("mapeo", () => {
  it("cruza tipos y planes (un plan por tipo) con sus ids y cuenta lo que falta", () => {
    const s = buildMappingRows({
      unitTypes: [
        { id: "t1", name: "Cabaña 4" },
        { id: "t2", name: "Cabaña 6" },
      ],
      ratePlans: [{ id: "p1", name: "Estándar" }],
      mappings: [
        { local_kind: "unit_type", local_id: "t1", external_id: "ext-1" },
        {
          local_kind: "rate_plan",
          local_id: "p1",
          unit_type_id: "t1",
          external_id: "rp-1",
        },
        {
          local_kind: "rate_plan",
          local_id: "p1",
          unit_type_id: "t2",
          external_id: "  ",
        },
        {
          local_kind: "rate_plan",
          local_id: "p1",
          unit_type_id: null,
          external_id: "viejo-sin-tipo",
        },
      ],
    });
    expect(
      s.rows.map((r) => [r.key, r.kind, r.typeName, r.externalId]),
    ).toEqual([
      ["t1", "unit_type", null, "ext-1"],
      ["p1-t1", "rate_plan", "Cabaña 4", "rp-1"],
      ["t2", "unit_type", null, null],
      ["p1-t2", "rate_plan", "Cabaña 6", null],
    ]);
    expect(s).toMatchObject({
      total: 4,
      mapped: 2,
      missing: 2,
      complete: false,
    });
  });
  it("sin nada para mapear no está completo", () => {
    expect(
      buildMappingRows({ unitTypes: [], ratePlans: [], mappings: [] }).complete,
    ).toBe(false);
  });
});

describe("fuente de verdad", () => {
  it("resume la conexión en una frase", () => {
    expect(connectionSummary("internal", [])).toMatch(/Sin channel manager/);
    expect(
      connectionSummary("channex", [{ provider: "channex", status: "active" }]),
    ).toMatch(/en segundos/);
    expect(connectionSummary("channex", [])).toMatch(
      /no hay una conexión activa/,
    );
    expect(connectionSummary("ical_only", [])).toMatch(/15 minutos/);
  });
});

describe("asistente de migración", () => {
  const ready: MigrationFacts = {
    unitTypes: 2,
    activeUnits: 5,
    activeRatePlans: 1,
    ratedCells: 180,
    futureReservations: 7,
    channex: {
      status: "active",
      mappingComplete: true,
      mappedCount: 3,
      mappingTotal: 3,
    },
    sourceOfTruth: "internal",
    marks: {
      future_imported: { at: "2026-12-14T10:00:00Z" },
      old_cm_disconnected: { at: "2026-12-14T10:00:00Z" },
      availability_verified: { at: "2026-12-14T10:00:00Z" },
    },
  };
  const status = (f: MigrationFacts) => migrationSteps(f).map((s) => s.status);

  it("un hotel nuevo arranca con todo en falta y los últimos bloqueados", () => {
    const f: MigrationFacts = {
      unitTypes: 0,
      activeUnits: 0,
      activeRatePlans: 0,
      ratedCells: 0,
      futureReservations: 0,
      channex: null,
      sourceOfTruth: "internal",
      marks: {},
    };
    expect(status(f)).toEqual([
      "pending",
      "pending",
      "pending",
      "pending",
      "pending",
      "blocked",
      "blocked",
    ]);
    expect(migrationProgress(migrationSteps(f))).toMatchObject({
      done: 0,
      total: 7,
    });
  });

  it("calcula lo que se puede: tarifas a medias, reservas cargadas sin confirmar, mapeo incompleto", () => {
    const f: MigrationFacts = {
      ...ready,
      ratedCells: 90,
      marks: {},
      channex: {
        status: "active",
        mappingComplete: false,
        mappedCount: 1,
        mappingTotal: 3,
      },
    };
    const steps = migrationSteps(f);
    expect(steps.map((s) => s.status)).toEqual([
      "done",
      "in_progress",
      "in_progress",
      "pending",
      "in_progress",
      "blocked",
      "blocked",
    ]);
    expect(steps[1]!.detail).toBe("50% de las noches tienen precio.");
    expect(steps[4]!.detail).toBe("1 de 3 mapeados.");
    expect(migrationProgress(steps).next?.n).toBe(2);
  });

  it("con todo listo se habilita activar y al activar queda completo", () => {
    expect(status(ready)).toEqual([
      "done",
      "done",
      "done",
      "done",
      "done",
      "done",
      "pending",
    ]);
    const active = migrationSteps({ ...ready, sourceOfTruth: "channex" });
    expect(active.every((s) => s.status === "done")).toBe(true);
    expect(migrationProgress(active).next).toBeNull();
  });

  it("verificar la disponibilidad espera a que Channex esté conectado y mapeado", () => {
    const f = {
      ...ready,
      channex: {
        status: "pending" as const,
        mappingComplete: true,
        mappedCount: 3,
        mappingTotal: 3,
      },
      marks: {},
    };
    expect(migrationSteps(f)[5]!.status).toBe("blocked");
  });

  it("las marcas se leen sin confiar en la forma y se guardan sin pisar otras claves", () => {
    expect(readMigrationMarks(null)).toEqual({});
    expect(readMigrationMarks({ migration: "basura" })).toEqual({});
    const settings = { fiscal: { cuit: "30-1" } };
    const next = withMigrationMark(settings, "old_cm_disconnected", {
      at: "2026-12-14T10:00:00Z",
      by: "a@b.test",
    });
    expect(next.fiscal).toEqual({ cuit: "30-1" });
    expect(readMigrationMarks(next).old_cm_disconnected).toEqual({
      at: "2026-12-14T10:00:00Z",
      by: "a@b.test",
    });
    const cleared = withMigrationMark(next, "old_cm_disconnected", null);
    expect(readMigrationMarks(cleared).old_cm_disconnected).toBeNull();
    expect(settings).toEqual({ fiscal: { cuit: "30-1" } });
  });
});
