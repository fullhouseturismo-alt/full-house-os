import { describe, expect, it } from "vitest";
import { surnameMatches } from "@/domain/concierge/access";
import { conciergeSettings, requestOptions } from "@/domain/concierge/settings";
import { dueText, isOverdue } from "@/domain/concierge/tasks";

const who = (lastName: string | null, displayName: string | null = null) => [
  { lastName, displayName },
];

describe("apellido del QR", () => {
  it.each([
    ["Giménez", "Giménez"],
    ["gimenez ", "Giménez"],
    ["GARCIA", "García Márquez"],
    ["garcía márquez", "García Márquez"],
    ["fuente", "de la Fuente"],
  ])("acepta %s para %s", (typed, last) => {
    expect(surnameMatches(typed, who(last))).toBe(true);
  });
  it.each([
    ["", "Giménez"],
    ["g", "Giménez"],
    ["gim", "Giménez"],
    ["de la", "de la Fuente"],
    ["la", "de la Fuente"],
    ["%", "Giménez"],
    ["paula", "Giménez"],
  ])("rechaza %s para %s", (typed, last) => {
    expect(surnameMatches(typed, who(last, `Paula ${last}`))).toBe(false);
  });
  it("sin apellido cargado usa el nombre visible, sin el nombre de pila", () => {
    expect(surnameMatches("perez", who(null, "Juan Pérez"))).toBe(true);
    expect(surnameMatches("juan", who(null, "Juan Pérez"))).toBe(false);
    expect(surnameMatches("juan", who(null, "Juan"))).toBe(false);
  });
});

describe("información del conserje", () => {
  it("sin configurar, todo prendido con sus tiempos", () => {
    const c = conciergeSettings({});
    expect(requestOptions(c).every((o) => o.on && o.minutes >= 5)).toBe(true);
    expect(c.places).toEqual([]);
  });
  it("un link que no es web se descarta", () => {
    expect(
      conciergeSettings({ concierge: { map_url: "javascript:alert(1)" } })
        .map_url,
    ).toBe("");
  });
});

describe("tarea vencida", () => {
  const now = new Date("2026-12-20T15:00:00Z");
  it("vence solo si pasó la hora y sigue abierta", () => {
    expect(
      isOverdue({ due_at: "2026-12-20T14:59:00Z", status: "open" }, now),
    ).toBe(true);
    expect(
      isOverdue({ due_at: "2026-12-20T14:59:00Z", status: "done" }, now),
    ).toBe(false);
    expect(
      isOverdue({ due_at: "2026-12-20T15:30:00Z", status: "open" }, now),
    ).toBe(false);
    expect(isOverdue({ due_at: null, status: "open" }, now)).toBe(false);
  });
  it("lo dice en criollo", () => {
    expect(dueText("2026-12-20T15:20:00Z", now)).toBe("para dentro de 20 min");
    expect(dueText("2026-12-20T13:00:00Z", now)).toBe("vencida hace 2 h");
  });
});
