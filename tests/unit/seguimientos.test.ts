// Seguimientos de cotizaciones: cuándo vence cada paso, cuándo el huésped pide la baja y qué
// dicen los textos (sin descuentos, escasez solo si está verificada).
import { describe, expect, it } from "vitest";
import {
  FOLLOWUP_TEMPLATES,
  followupDueTimes,
  followupText,
  isOptOutText,
  scarcityLine,
  templateParams,
  type FollowupTextInput,
} from "@/domain/sales/followups";

const H = 3_600_000;

describe("vencimiento de los pasos", () => {
  const sent = new Date("2026-12-16T15:00:00Z");

  it("sin ventana conocida: 24 h, 72 h y 7 días desde el envío", () => {
    const d = followupDueTimes(sent, null);
    expect(d["24h"].getTime() - sent.getTime()).toBe(24 * H);
    expect(d["72h"].getTime() - sent.getTime()).toBe(72 * H);
    expect(d["7d"].getTime() - sent.getTime()).toBe(7 * 24 * H);
  });

  it("el de 24 h sale media hora antes de que cierre la ventana de WhatsApp", () => {
    const windowEnd = new Date(sent.getTime() + 20 * H);
    expect(followupDueTimes(sent, windowEnd)["24h"].getTime()).toBe(
      windowEnd.getTime() - 30 * 60_000,
    );
  });

  it("pero nunca antes de 2 h de enviada la cotización", () => {
    const windowEnd = new Date(sent.getTime() + H);
    expect(followupDueTimes(sent, windowEnd)["24h"].getTime()).toBe(
      sent.getTime() + 2 * H,
    );
  });
});

describe("pedido de baja", () => {
  it.each([
    "No me escriban más",
    "por favor no me manden mas nada",
    "Quiero darme de baja",
    "dejen de escribirme",
    "BAJA",
    "no quiero recibir más mensajes",
  ])("detecta: %s", (t) => expect(isOptOutText(t)).toBe(true));

  it.each([
    "Hola, ¿tienen lugar para el finde?",
    "No me mandes la ubicación todavía, después te aviso",
    "La temperatura baja de noche?",
    "",
  ])("no confunde: %s", (t) => expect(isOptOutText(t)).toBe(false));
});

describe("textos de seguimiento", () => {
  const base: FollowupTextInput = {
    step: "24h",
    firstName: "Lucía",
    propertyName: "Complejo Sierras",
    unitType: "Cabaña 4 personas",
    checkIn: "2027-01-08",
    checkOut: "2027-01-11",
    link: "https://ejemplo.test/r/pago/abc",
    unitsFreeVerified: null,
    riskReducer: null,
  };

  it("el de 24 h recuerda el link de la seña y no promete escasez sin verificar", () => {
    const t = followupText(base);
    expect(t).toContain("Hola Lucía");
    expect(t).toContain("del 08/01 al 11/01");
    expect(t).toContain(base.link!);
    expect(t).not.toMatch(/queda/);
  });

  it("escasez real solo con disponibilidad verificada y 2 o menos unidades", () => {
    expect(scarcityLine(null)).toBeNull();
    expect(scarcityLine(5)).toBeNull();
    expect(scarcityLine(1)).toBe(
      "Para esas fechas me queda una sola de ese tipo.",
    );
    expect(followupText({ ...base, unitsFreeVerified: 2 })).toContain(
      "me quedan dos",
    );
  });

  it("el de 72 h usa el reductor de riesgo cargado por el hotel", () => {
    const t = followupText({
      ...base,
      step: "72h",
      riskReducer: "Si cambian las fechas, la seña queda para otra estadía.",
    });
    expect(t).toContain("la seña queda para otra estadía");
    expect(t).toContain("otra fecha");
  });

  it("ningún texto ni plantilla habla de descuentos o rebajas", () => {
    const all = [
      ...(["24h", "72h", "7d"] as const).map((step) =>
        followupText({ ...base, step }),
      ),
      ...Object.values(FOLLOWUP_TEMPLATES).map((t) => t.body),
    ];
    for (const t of all)
      expect(t).not.toMatch(/descuento|rebaj|oferta|promo|off\b|%/i);
  });

  it("los parámetros de la plantilla coinciden con sus variables", () => {
    for (const step of ["24h", "72h", "7d"] as const)
      expect(templateParams({ ...base, step })).toHaveLength(
        FOLLOWUP_TEMPLATES[step].variables.length,
      );
  });
});
