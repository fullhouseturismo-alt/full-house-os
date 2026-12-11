import { describe, expect, it } from "vitest";
import { stageChange } from "@/domain/sales/stage";

const now = new Date("2026-12-11T15:00:00Z");
const fresh = { stage: "new" as const, qualified_at: null, quoted_at: null };

describe("stageChange", () => {
  it("perder sin motivo no se permite", () => {
    expect(stageChange(fresh, "lost", "  ", now)).toEqual({
      ok: false,
      reason: "lost_reason_required",
    });
  });

  it("perder con motivo guarda motivo y fecha", () => {
    const r = stageChange(fresh, "lost", "Le pareció caro", now);
    expect(r).toMatchObject({
      ok: true,
      event: "opportunity_lost",
      patch: {
        stage: "lost",
        lost_reason: "Le pareció caro",
        lost_at: now.toISOString(),
        won_at: null,
      },
    });
  });

  it("saltar a cotizada completa calificada y cotizada", () => {
    const r = stageChange(fresh, "quoted", null, now);
    expect(r).toMatchObject({
      ok: true,
      event: null,
      patch: {
        qualified_at: now.toISOString(),
        quoted_at: now.toISOString(),
        lost_reason: null,
      },
    });
  });

  it("no pisa fechas que ya estaban y confirma con won_at", () => {
    const r = stageChange(
      {
        stage: "quoted",
        qualified_at: "2026-12-01T00:00:00Z",
        quoted_at: "2026-12-02T00:00:00Z",
      },
      "confirmed",
      null,
      now,
    );
    expect(r.ok && r.patch).toEqual({
      stage: "confirmed",
      lost_reason: null,
      lost_at: null,
      won_at: now.toISOString(),
    });
  });

  it("calificar por primera vez emite lead_qualified; recuperar una perdida limpia el motivo", () => {
    expect(stageChange(fresh, "qualified", null, now)).toMatchObject({
      ok: true,
      event: "lead_qualified",
    });
    const back = stageChange(
      { stage: "lost", qualified_at: null, quoted_at: null },
      "new",
      null,
      now,
    );
    expect(back).toMatchObject({
      ok: true,
      patch: { stage: "new", lost_reason: null, lost_at: null },
    });
  });

  it("misma etapa no hace nada", () => {
    expect(stageChange(fresh, "new", null, now)).toEqual({
      ok: false,
      reason: "same_stage",
    });
  });
});
