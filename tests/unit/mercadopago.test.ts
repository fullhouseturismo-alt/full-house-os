// Adaptador de Mercado Pago con respuestas grabadas (fixtures): firma del webhook, creación y
// consulta de órdenes, errores y reintentos, montos sin float. Nada sale a la red.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createOrder,
  getOrder,
  idempotencyKey,
  isoDurationUntil,
} from "@/integrations/mercadopago/client";
import {
  parseSignatureHeader,
  signMercadoPago,
  signatureManifest,
  verifyMercadoPagoSignature,
} from "@/integrations/mercadopago/signature";
import {
  centsToDecimal,
  decimalToCents,
  MercadoPagoError,
  MpOrderSchema,
} from "@/integrations/mercadopago/types";
import {
  approvedPayment,
  notificationExternalId,
  notificationFrom,
} from "@/integrations/mercadopago/webhook";

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      new URL(`../fixtures/mercadopago/${name}.json`, import.meta.url),
      "utf8",
    ),
  );

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

type Call = { url: string; init?: RequestInit };
function fakeFetch(responses: Response[]) {
  const calls: Call[] = [];
  const fn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const r = responses.shift();
    if (!r) throw new Error("Sin respuesta grabada");
    return r;
  };
  return { fn, calls };
}

const orderInput = {
  externalReference: "00000000-0000-4000-8000-000000000000",
  title: "Seña Hotel",
  description: "Seña de la reserva",
  amount: "45000.00",
  expiresAt: new Date(Date.now() + 48 * 3_600_000),
  successUrl: "https://app.test/r/pago/x?estado=aprobado",
  failureUrl: "https://app.test/r/pago/x?estado=rechazado",
  pendingUrl: "https://app.test/r/pago/x?estado=pendiente",
  idempotencySeed: "deposit:x:4500000",
};

describe("firma x-signature", () => {
  const secret = "secreto-de-prueba";
  const dataId = "ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9";
  const requestId = "2066ca19-c6f1-498a-be75-1923005edd06";

  it("arma el manifiesto con data.id en minúsculas", () => {
    expect(signatureManifest(dataId, requestId, "1742505638683")).toBe(
      `id:${dataId.toLowerCase()};request-id:${requestId};ts:1742505638683;`,
    );
    expect(signatureManifest(null, requestId, "1")).toBe(
      `request-id:${requestId};ts:1;`,
    );
  });

  it("lee ts y v1 del encabezado", () => {
    expect(parseSignatureHeader("ts=123, v1=abc")).toEqual({
      ts: "123",
      v1: "abc",
    });
    expect(parseSignatureHeader("v1=abc")).toBeNull();
    expect(parseSignatureHeader(null)).toBeNull();
  });

  it("acepta una firma válida", () => {
    const xSignature = signMercadoPago({
      dataId,
      requestId,
      ts: "1742505638683",
      secret,
    });
    expect(
      verifyMercadoPagoSignature({
        xSignature,
        xRequestId: requestId,
        dataId,
        secret,
      }),
    ).toBe(true);
  });

  it("rechaza firma alterada, otro secreto, otro recurso o sin firma", () => {
    const xSignature = signMercadoPago({
      dataId,
      requestId,
      ts: "1742505638683",
      secret,
    });
    const tampered = xSignature.replace(/v1=./, (m) =>
      m.endsWith("0") ? "v1=1" : "v1=0",
    );
    expect(
      verifyMercadoPagoSignature({
        xSignature: tampered,
        xRequestId: requestId,
        dataId,
        secret,
      }),
    ).toBe(false);
    expect(
      verifyMercadoPagoSignature({
        xSignature,
        xRequestId: requestId,
        dataId,
        secret: "otro",
      }),
    ).toBe(false);
    expect(
      verifyMercadoPagoSignature({
        xSignature,
        xRequestId: requestId,
        dataId: "ORDOTRA",
        secret,
      }),
    ).toBe(false);
    expect(
      verifyMercadoPagoSignature({
        xSignature: null,
        xRequestId: requestId,
        dataId,
        secret,
      }),
    ).toBe(false);
    expect(
      verifyMercadoPagoSignature({
        xSignature,
        xRequestId: requestId,
        dataId,
        secret: "",
      }),
    ).toBe(false);
  });
});

describe("montos", () => {
  it("convierte sin float", () => {
    expect(decimalToCents("45000.00")).toBe(4_500_000);
    expect(decimalToCents("120")).toBe(12_000);
    expect(decimalToCents("0.1")).toBe(10);
    expect(centsToDecimal(4_500_050)).toBe("45000.50");
    expect(centsToDecimal(5)).toBe("0.05");
    expect(() => decimalToCents("12,50")).toThrow(MercadoPagoError);
  });

  it("vencimiento en ISO 8601 y clave de idempotencia estable", () => {
    const now = new Date("2026-12-12T10:00:00Z");
    expect(isoDurationUntil(new Date("2026-12-14T10:00:00Z"), now)).toBe(
      "PT48H",
    );
    expect(isoDurationUntil(new Date("2026-12-12T11:30:00Z"), now)).toBe(
      "PT1H30M",
    );
    expect(isoDurationUntil(new Date("2026-12-12T10:05:00Z"), now)).toBe(
      "PT5M",
    );
    // Una fecha guardada en la web: al segundo, para que el link no viva más que ella.
    expect(isoDurationUntil(new Date("2026-12-12T10:14:58.900Z"), now)).toBe(
      "PT14M58S",
    );
    expect(isoDurationUntil(new Date("2026-12-12T10:15:00Z"), now)).toBe(
      "PT15M",
    );
    expect(idempotencyKey("a")).toBe(idempotencyKey("a"));
    expect(idempotencyKey("a")).not.toBe(idempotencyKey("b"));
    expect(idempotencyKey("a")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

describe("cliente de Orders", () => {
  it("crea la orden de Checkout Pro con lo que pide la API", async () => {
    const f = fakeFetch([jsonResponse(fixture("order-created"))]);
    const order = await createOrder("APP_USR-test", orderInput, {
      fetch: f.fn,
      backoffMs: 0,
    });
    expect(order.checkout_url).toContain("mercadopago.com.ar");
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.url).toBe("https://api.mercadopago.com/v1/orders");
    const headers = f.calls[0]!.init!.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer APP_USR-test");
    expect(headers["X-Idempotency-Key"]).toBe(
      idempotencyKey(orderInput.idempotencySeed),
    );
    const body = JSON.parse(String(f.calls[0]!.init!.body)) as Record<
      string,
      unknown
    >;
    expect(body).toMatchObject({
      type: "online",
      processing_mode: "manual",
      total_amount: "45000.00",
      external_reference: orderInput.externalReference,
      expiration_time: "PT48H",
      items: [{ unit_price: "45000.00", quantity: 1 }],
      config: { online: { auto_return: "approved" } },
    });
  });

  it("error 400: no reintenta, tira MercadoPagoError con el cuerpo y sin token", async () => {
    const f = fakeFetch([jsonResponse(fixture("error-400"), 400)]);
    const err = await createOrder("APP_USR-secreto", orderInput, {
      fetch: f.fn,
      backoffMs: 0,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MercadoPagoError);
    expect((err as MercadoPagoError).status).toBe(400);
    expect((err as MercadoPagoError).message).not.toContain("secreto");
    expect(f.calls).toHaveLength(1);
  });

  it("429 y 500: reintenta con espera y sigue", async () => {
    const f = fakeFetch([
      jsonResponse({ message: "too many" }, 429, { "retry-after": "0" }),
      jsonResponse({ message: "boom" }, 500),
      jsonResponse(fixture("order-processed")),
    ]);
    const order = await getOrder(
      "APP_USR-test",
      "ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9",
      {
        fetch: f.fn,
        backoffMs: 0,
      },
    );
    expect(order.status).toBe("processed");
    expect(f.calls).toHaveLength(3);
  });

  it("500 persistente: falla después de los reintentos", async () => {
    const f = fakeFetch(Array.from({ length: 4 }, () => jsonResponse({}, 503)));
    await expect(
      getOrder("t", "ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9", {
        fetch: f.fn,
        backoffMs: 0,
        retries: 3,
      }),
    ).rejects.toBeInstanceOf(MercadoPagoError);
    expect(f.calls).toHaveLength(4);
  });

  it("rechaza ids de orden raros (no arma rutas con lo que manda el webhook)", async () => {
    const f = fakeFetch([]);
    await expect(
      getOrder("t", "../v1/payments", { fetch: f.fn }),
    ).rejects.toBeInstanceOf(MercadoPagoError);
    expect(f.calls).toHaveLength(0);
  });
});

describe("orden y notificación", () => {
  it("solo cuenta como pagada la orden procesada y acreditada", () => {
    const processed = MpOrderSchema.parse(fixture("order-processed"));
    expect(approvedPayment(processed)).toMatchObject({
      amountCents: 4_500_000,
      payment: { id: "PAYTST01KS5AJ6HTK2HRQ3XJ3C2JCKQ1" },
    });
    expect(
      approvedPayment(MpOrderSchema.parse(fixture("order-action-required"))),
    ).toBeNull();
    expect(
      approvedPayment(MpOrderSchema.parse(fixture("order-created"))),
    ).toBeNull();
  });

  it("toma data.id de la URL y usa el id de la notificación para no duplicar", () => {
    const body = fixture("notification-order-processed");
    const n = notificationFrom(
      new URL(
        "https://app.test/api/webhooks/mercadopago?data.id=ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9&type=order",
      ),
      new Headers({ "x-request-id": "req-1" }),
      body,
    );
    expect(n.dataId).toBe("ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9");
    expect(n.type).toBe("order");
    expect(notificationExternalId(n)).toBe("notif:123456789");
    const noId = { ...n, body: { type: "order", action: "order.processed" } };
    expect(notificationExternalId(noId)).toBe(
      "order:ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9:order.processed:req-1",
    );
  });
});
