// Piezas puras del aprendizaje del vendedor: agrupar preguntas que no supo, limpiar sugerencias
// del importador y la descarga segura de páginas (sin red: búsqueda de nombres y fetch simulados).
import { describe, expect, it } from "vitest";
import { validItems } from "@/ai/learning/import-knowledge";
import { cleanSuggestion } from "@/ai/learning/suggestions";
import { weekKey } from "@/ai/learning/weekly-review";
import { parseJsonText } from "@/ai/structured";
import {
  findSimilarQuestion,
  normalizeQuestion,
  questionSimilarity,
} from "@/domain/sales/question-match";
import {
  fetchPage,
  htmlToText,
  isPrivateAddress,
  parsePublicUrl,
  type LookupFn,
} from "@/integrations/web/fetch-page";

describe("lo que el bot no supo: agrupar preguntas", () => {
  it("normaliza acentos, signos, plurales y palabras vacías", () => {
    expect(normalizeQuestion("¿Tienen cocheras TECHADAS??")).toBe(
      "cochera techada",
    );
  });

  it("junta preguntas iguales escritas distinto", () => {
    expect(
      questionSimilarity(
        "¿Tienen cochera techada?",
        "hola, tienen cocheras techadas",
      ),
    ).toBe(1);
    const found = findSimilarQuestion("La cochera es techada?", [
      { id: "1", question: "¿Aceptan mascotas?" },
      { id: "2", question: "¿Tienen cochera techada?" },
    ]);
    expect(found?.id).toBe("2");
  });

  it("no mezcla preguntas distintas", () => {
    expect(
      findSimilarQuestion("¿Aceptan perros grandes?", [
        { id: "2", question: "¿Tienen cochera techada?" },
      ]),
    ).toBeNull();
  });
});

describe("sugerencias del importador", () => {
  it("una política con tema raro va a 'otras' y se recorta", () => {
    expect(
      cleanSuggestion({
        kind: "policy",
        topic: "ruidos",
        title: null,
        content: "x".repeat(1800),
        rationale: null,
      }),
    ).toMatchObject({ topic: "other", content: "x".repeat(1500) });
  });

  it("descarta puntos mal armados sin tirar abajo el resto", () => {
    const items = validItems([
      {
        kind: "knowledge",
        topic: "servicios",
        title: "Desayuno",
        content: "De 8 a 10.",
        rationale: "web",
      },
      {
        kind: "knowledge",
        topic: null,
        title: null,
        content: "",
        rationale: null,
      },
      { kind: "otra", content: "x" },
      {
        kind: "instruction",
        topic: null,
        title: "Tono",
        content: "Más corto",
        rationale: null,
      },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]!.title).toBe("Desayuno");
  });

  it("lee JSON aunque venga envuelto", () => {
    expect(parseJsonText('```json\n{"items":[]}\n```')).toEqual({ items: [] });
  });

  it("la revisión semanal se identifica por el lunes", () => {
    // Lunes 14/12/2026 a las 9 de Argentina = 12:00 UTC.
    expect(weekKey(new Date("2026-12-14T12:00:00Z"))).toBe("2026-12-14");
    expect(weekKey(new Date("2026-12-20T20:00:00Z"))).toBe("2026-12-14");
  });
});

describe("descarga de páginas", () => {
  it("bloquea direcciones privadas, locales y de la nube", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.10",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "::",
      "fd00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:a9fe:a9fe",
      "no-es-ip",
    ])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of [
      "8.8.8.8",
      "172.32.0.1",
      "200.45.10.1",
      "2800:3f0:4002:80a::200e",
    ])
      expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it("solo acepta http y https en los puertos de siempre", () => {
    expect(parsePublicUrl("https://hotel.com.ar/servicios")?.hostname).toBe(
      "hotel.com.ar",
    );
    for (const bad of [
      "ftp://hotel.com.ar",
      "file:///etc/passwd",
      "http://localhost:3000",
      "http://user:pass@hotel.com.ar",
      "http://hotel.com.ar:8080",
      "http://intranet",
      "javascript:alert(1)",
    ])
      expect(parsePublicUrl(bad), bad).toBeNull();
  });

  const publicLookup: LookupFn = async () => [
    { address: "93.184.216.34", family: 4 },
  ];
  const html = (body: string, init: ResponseInit = {}) =>
    new Response(body, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
      ...init,
    });

  it("no entra si el nombre apunta a una dirección privada", async () => {
    let called = false;
    const r = await fetchPage("https://hotel.com.ar", {
      lookup: async () => [{ address: "10.0.0.5", family: 4 }],
      fetchImpl: async () => {
        called = true;
        return html("<p>hola</p>");
      },
    });
    expect(r).toEqual({ ok: false, reason: "blocked_host" });
    expect(called).toBe(false);
  });

  it("no sigue redirecciones a la red interna ni a otros sitios", async () => {
    const redirectTo = (location: string) => async () =>
      new Response(null, { status: 302, headers: { location } });
    expect(
      await fetchPage("https://hotel.com.ar", {
        lookup: publicLookup,
        fetchImpl: redirectTo("http://169.254.169.254/latest/meta-data"),
      }),
    ).toEqual({ ok: false, reason: "bad_redirect" });
    expect(
      await fetchPage("https://hotel.com.ar", {
        lookup: publicLookup,
        fetchImpl: redirectTo("https://otro-sitio.com/"),
      }),
    ).toEqual({ ok: false, reason: "bad_redirect" });
  });

  it("sigue la redirección a www y devuelve texto plano", async () => {
    const calls: string[] = [];
    const r = await fetchPage("https://hotel.com.ar", {
      lookup: publicLookup,
      fetchImpl: async (input) => {
        const url = String(input);
        calls.push(url);
        if (!url.includes("www."))
          return new Response(null, {
            status: 301,
            headers: { location: "https://www.hotel.com.ar/" },
          });
        return html(
          "<html><head><title>Hotel &amp; Spa</title><style>p{}</style></head><body><script>alert(1)</script><h1>Servicios</h1><p>Desayuno de 8 a 10 &ntilde;andú</p></body></html>",
        );
      },
    });
    expect(calls).toEqual([
      "https://hotel.com.ar/",
      "https://www.hotel.com.ar/",
    ]);
    expect(r).toEqual({
      ok: true,
      url: "https://www.hotel.com.ar/",
      title: "Hotel & Spa",
      text: "Servicios\n\nDesayuno de 8 a 10 ñandú",
    });
  });

  it("corta páginas demasiado grandes y lo que no es HTML", async () => {
    expect(
      await fetchPage("https://hotel.com.ar", {
        lookup: publicLookup,
        fetchImpl: async () => html("x".repeat(2_100_000)),
      }),
    ).toEqual({ ok: false, reason: "too_large" });
    const pdf = await fetchPage("https://hotel.com.ar/tarifas.pdf", {
      lookup: publicLookup,
      fetchImpl: async () =>
        new Response("%PDF", {
          headers: { "content-type": "application/pdf" },
        }),
    });
    expect(pdf).toMatchObject({ ok: false, reason: "not_html" });
  });

  it("saca scripts y estilos del HTML", () => {
    expect(
      htmlToText("<div>Hola<br>mundo</div><noscript>no</noscript>").text,
    ).toBe("Hola\nmundo");
  });
});
