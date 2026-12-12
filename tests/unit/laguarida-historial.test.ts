// El historial de La Guarida se usa solo anonimizado: estas pruebas cuidan que el parser y el
// anonimizador no dejen pasar nombres, teléfonos, emails, DNI ni alias, y que las fechas pasen a futuro.
import { describe, expect, it } from "vitest";
import {
  buildGolden,
  guestTurns,
  makeAnonymizer,
  nameTokens,
  parseExport,
  shiftDates,
  staffNames,
} from "../../scripts/laguarida/historial";

const SAMPLE = `﻿===== INICIO Lead 0001 [Lead calificado] - VIRGINIA PEREZ - META =====

Telefono: +5493510000000

[2026-10-20 12:15:18 -03:00]   CLIENTE
*Headline:* Regalate un finde
*Source URL:* https://www.instagram.com/p/XYZ123/

Hola, soy Virginia. Mi cel es 351 555 1234 y mi mail virginia.perez@gmail.com

[2026-10-20 12:46:36 -03:00]   LA GUARIDA
Hola buen día! Mi nombre es Milagros

[2026-10-21 11:45:59 -03:00]   CLIENTE
Seríamos 2 adultos del 30 de octubre al 1/11, mi DNI es 30.123.456 y el alias pepe.casa.mp

[2026-10-21 11:46:10 -03:00]   CLIENTE

[Audio]

===== FIN Lead 0001 =====
`;

describe("historial de La Guarida", () => {
  const leads = parseExport(SAMPLE);

  it("parsea consultas y mensajes", () => {
    expect(leads).toHaveLength(1);
    const l = leads[0]!;
    expect(l.source).toBe("META");
    expect(l.messages).toHaveLength(4);
    expect(l.messages[0]!.headline).toBe("Regalate un finde");
    expect(l.messages[0]!.text).not.toContain("instagram");
    expect(l.messages[3]!.audio).toBe(true);
  });

  it("detecta los nombres del personal", () => {
    expect(staffNames(leads)).toContain("Milagros");
  });

  it("anonimiza nombres, teléfonos, emails, DNI y alias", () => {
    const l = leads[0]!;
    const anon = makeAnonymizer(
      [...nameTokens(l.name), ...staffNames(leads)],
      1,
    );
    const all = l.messages.map((m) => anon(m.text)).join("\n");
    expect(all).not.toMatch(/virginia|perez|milagros/i);
    expect(all).not.toMatch(/351 555 1234|gmail|30\.123\.456|pepe\.casa/);
    expect(all).toContain("[nombre]");
    expect(all).toContain("[teléfono]");
    expect(all).toContain("[email]");
  });

  it("con nombres inventados, el mismo nombre queda igual en toda la consulta", () => {
    const anon = makeAnonymizer(["Virginia"], 0);
    const a = anon("Soy Virginia", { fake: true });
    const b = anon("Virginia acá de nuevo", { fake: true });
    expect(a).not.toContain("Virginia");
    expect(a.split(" ")[1]).toBe(b.split(" ")[0]);
  });

  it("lleva las fechas pasadas a fechas futuras de la demo", () => {
    expect(shiftDates("del 30 de octubre al 1/11")).toBe(
      "del 30 de enero al 1/2",
    );
    expect(shiftDates("el finde largo de noviembre")).toBe(
      "el finde largo de febrero",
    );
    expect(shiftDates("el 20 de diciembre")).toBe("el 20 de diciembre");
    expect(shiftDates("del 6 al 8 /11")).toBe("del 6 al 8/2");
  });

  it("los turnos golden solo traen mensajes del huésped, sin datos personales", () => {
    const l = leads[0]!;
    const anon = makeAnonymizer([...nameTokens(l.name), "Milagros"], 0);
    const turns = guestTurns(l, anon, ["Milagros"]);
    const text = turns.flat().join("\n");
    expect(turns).toHaveLength(2);
    expect(text).not.toMatch(/virginia|milagros|gmail|351 555/i);
    expect(text).toContain("enero");
    const golden = buildGolden(leads, ["Milagros"], 40);
    expect(golden[0]!.expected.some((e) => e.includes("build_quote"))).toBe(
      true,
    );
  });
});
