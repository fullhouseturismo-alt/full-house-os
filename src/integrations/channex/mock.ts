// Channex simulado (CHANNEX_MODE=mock y tests): un servidor en memoria que atiende las mismas
// rutas que la API v1 a través de un fetch inyectable. Guarda propiedades, tipos, planes, ARI y
// revisiones de reservas, cuenta los pedidos y permite simular caídas (5xx) y límites (429).
import { randomUUID } from "node:crypto";
import type { FetchLike } from "./types";

type Rec = Record<string, unknown>;

export type MockRevision = {
  id: string;
  booking_id: string;
  property_id: string;
  status: "new" | "modified" | "cancelled";
  acked: boolean;
  attributes: Rec;
};

export type MockCall = { method: string; path: string; body: unknown };

export class ChannexMockServer {
  properties = new Map<string, Rec>();
  roomTypes = new Map<string, Rec & { property_id: string }>();
  ratePlans = new Map<
    string,
    Rec & { property_id: string; room_type_id: string }
  >();
  /** room_type_id -> fecha -> disponibilidad */
  availability = new Map<string, Map<string, number>>();
  /** rate_plan_id -> fecha -> valores */
  restrictions = new Map<string, Map<string, Rec>>();
  revisions: MockRevision[] = [];
  webhooks: Rec[] = [];
  calls: MockCall[] = [];
  /** Respuestas de error a devolver antes de atender (status y encabezados). */
  failures: { status: number; headers?: Record<string, string> }[] = [];

  readonly fetch: FetchLike = async (url, init) => this.handle(url, init);

  /** Agrega una revisión como si la hubiera mandado una OTA. */
  addRevision(
    attrs: Rec & {
      property_id: string;
      booking_id?: string;
      status?: MockRevision["status"];
    },
  ): MockRevision {
    const id = randomUUID();
    const booking_id = attrs.booking_id ?? randomUUID();
    const rev: MockRevision = {
      id,
      booking_id,
      property_id: attrs.property_id,
      status: attrs.status ?? "new",
      acked: false,
      attributes: {
        ...attrs,
        id,
        booking_id,
        status: attrs.status ?? "new",
        inserted_at: new Date().toISOString(),
      },
    };
    this.revisions.push(rev);
    return rev;
  }

  ariCalls(kind: "availability" | "restrictions"): MockCall[] {
    return this.calls.filter(
      (c) => c.method === "POST" && c.path === `/${kind}`,
    );
  }

  private json(
    body: unknown,
    status = 200,
    headers: Record<string, string> = {},
  ) {
    return new Response(JSON.stringify(body), {
      status,
      headers: {
        "Content-Type": "application/json",
        ratelimit: '"property-minute";r=9;t=60',
        ...headers,
      },
    });
  }

  private notFound() {
    return this.json(
      { errors: { code: "resource_not_found", title: "Resource Not Found" } },
      404,
    );
  }

  private async handle(url: string, init?: RequestInit): Promise<Response> {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/api\/v1/, "");
    const method = (init?.method ?? "GET").toUpperCase();
    const body: unknown =
      typeof init?.body === "string" && init.body
        ? JSON.parse(init.body)
        : null;
    this.calls.push({ method, path, body });
    const headers = new Headers(init?.headers);
    if (!headers.get("user-api-key"))
      return this.json(
        { errors: { code: "unauthorized", title: "Unauthorized" } },
        401,
      );
    const fail = this.failures.shift();
    if (fail)
      return this.json(
        { errors: { code: "error" }, retry_after: 0 },
        fail.status,
        fail.headers,
      );

    const q = u.searchParams;
    const b = (body ?? {}) as Rec;
    const seg = path.split("/").filter(Boolean);

    if (seg[0] === "properties") {
      if (method === "GET" && seg.length === 1)
        return this.json({
          data: [...this.properties.entries()].map(([id, a]) => ({
            type: "property",
            id,
            attributes: { id, ...a },
          })),
          meta: { total: this.properties.size, page: 1, limit: 100 },
        });
      if (method === "GET" && seg[1]) {
        const p = this.properties.get(seg[1]);
        return p
          ? this.json({
              data: {
                type: "property",
                id: seg[1],
                attributes: { id: seg[1], ...p },
              },
            })
          : this.notFound();
      }
      if (method === "POST") {
        const id = randomUUID();
        const attrs = (b.property ?? {}) as Rec;
        this.properties.set(id, attrs);
        return this.json(
          { data: { type: "property", id, attributes: { id, ...attrs } } },
          201,
        );
      }
    }

    if (seg[0] === "room_types") {
      if (method === "GET" && seg.length === 1) {
        const pid = q.get("filter[property_id]");
        const list = [...this.roomTypes.entries()].filter(
          ([, r]) => !pid || r.property_id === pid,
        );
        return this.json({
          data: list.map(([id, r]) => ({
            type: "room_type",
            id,
            attributes: { id, ...r },
            relationships: {
              property: { data: { type: "property", id: r.property_id } },
            },
          })),
          meta: { total: list.length, page: 1, limit: 100 },
        });
      }
      if (method === "POST") {
        const attrs = (b.room_type ?? {}) as Rec & { property_id: string };
        if (!this.properties.has(attrs.property_id))
          return this.json({ errors: { code: "validation_error" } }, 422);
        const id = randomUUID();
        this.roomTypes.set(id, attrs);
        return this.json(
          { data: { type: "room_type", id, attributes: { id, ...attrs } } },
          201,
        );
      }
      if (method === "PUT" && seg[1]) {
        const r = this.roomTypes.get(seg[1]);
        if (!r) return this.notFound();
        Object.assign(r, (b.room_type ?? {}) as Rec);
        return this.json({
          data: {
            type: "room_type",
            id: seg[1],
            attributes: { id: seg[1], ...r },
          },
        });
      }
    }

    if (seg[0] === "rate_plans") {
      if (method === "GET" && seg.length === 1) {
        const pid = q.get("filter[property_id]");
        const list = [...this.ratePlans.entries()].filter(
          ([, r]) => !pid || r.property_id === pid,
        );
        return this.json({
          data: list.map(([id, r]) => ({
            type: "rate_plan",
            id,
            attributes: { id, ...r },
            relationships: {
              room_type: { data: { type: "room_type", id: r.room_type_id } },
              property: { data: { type: "property", id: r.property_id } },
            },
          })),
          meta: { total: list.length, page: 1, limit: 100 },
        });
      }
      if (method === "POST") {
        const attrs = (b.rate_plan ?? {}) as Rec & {
          property_id: string;
          room_type_id: string;
        };
        if (!this.roomTypes.has(attrs.room_type_id))
          return this.json({ errors: { code: "validation_error" } }, 422);
        const id = randomUUID();
        this.ratePlans.set(id, attrs);
        return this.json(
          { data: { type: "rate_plan", id, attributes: { id, ...attrs } } },
          201,
        );
      }
    }

    if (seg[0] === "availability") {
      if (method === "POST") {
        for (const v of (b.values ?? []) as Rec[]) {
          const rt = String(v.room_type_id);
          const m = this.availability.get(rt) ?? new Map<string, number>();
          for (const d of datesOf(v)) m.set(d, Number(v.availability));
          this.availability.set(rt, m);
        }
        return this.json({
          data: [{ id: randomUUID(), type: "task" }],
          meta: { message: "Success", warnings: [] },
        });
      }
      const pid = q.get("filter[property_id]") ?? "";
      const from = q.get("filter[date][gte]") ?? "";
      const to = q.get("filter[date][lte]") ?? "";
      const data: Record<string, Record<string, number>> = {};
      for (const [id, r] of this.roomTypes) {
        if (r.property_id !== pid) continue;
        data[id] = {};
        for (const d of range(from, to))
          data[id][d] = this.availability.get(id)?.get(d) ?? 0;
      }
      return this.json({ data });
    }

    if (seg[0] === "restrictions") {
      if (method === "POST") {
        for (const v of (b.values ?? []) as Rec[]) {
          const rp = String(v.rate_plan_id);
          const m = this.restrictions.get(rp) ?? new Map<string, Rec>();
          const skip = new Set([
            "property_id",
            "rate_plan_id",
            "date",
            "date_from",
            "date_to",
          ]);
          const vals = Object.fromEntries(
            Object.entries(v).filter(([k]) => !skip.has(k)),
          );
          for (const d of datesOf(v))
            m.set(d, { ...(m.get(d) ?? {}), ...vals });
          this.restrictions.set(rp, m);
        }
        return this.json({
          data: [{ id: randomUUID(), type: "task" }],
          meta: { message: "Success", warnings: [] },
        });
      }
      const pid = q.get("filter[property_id]") ?? "";
      const from = q.get("filter[date][gte]") ?? "";
      const to = q.get("filter[date][lte]") ?? "";
      const data: Record<string, Record<string, Rec>> = {};
      for (const [id, r] of this.ratePlans) {
        if (r.property_id !== pid) continue;
        data[id] = {};
        for (const d of range(from, to))
          data[id][d] = this.restrictions.get(id)?.get(d) ?? {};
      }
      return this.json({ data });
    }

    if (seg[0] === "booking_revisions") {
      if (seg[1] === "feed") {
        const pid = q.get("filter[property_id]");
        const list = this.revisions.filter(
          (r) => !r.acked && (!pid || r.property_id === pid),
        );
        return this.json({
          data: list.map((r) => ({
            type: "booking_revision",
            id: r.id,
            attributes: r.attributes,
          })),
          meta: { total: list.length, page: 1, limit: 10 },
        });
      }
      const rev = this.revisions.find((r) => r.id === seg[1]);
      if (!rev) return this.notFound();
      if (seg[2] === "ack" && method === "POST") {
        rev.acked = true;
        return this.json({ meta: { message: "Success" } });
      }
      return this.json({
        data: {
          type: "booking_revision",
          id: rev.id,
          attributes: rev.attributes,
        },
      });
    }

    if (seg[0] === "webhooks") {
      if (method === "POST") {
        const id = randomUUID();
        this.webhooks.push({ id, ...((b.webhook ?? {}) as Rec) });
        return this.json(
          { data: { type: "webhook", id, attributes: { id } } },
          201,
        );
      }
      return this.json({
        data: this.webhooks.map((w) => ({ id: String(w.id), attributes: w })),
        meta: {},
      });
    }

    return this.notFound();
  }
}

function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** Fechas de from a to, incluidas. */
function range(from: string, to: string): string[] {
  const out: string[] = [];
  if (!from || !to) return out;
  for (let d = from; d <= to && out.length < 1000; d = addDays(d, 1))
    out.push(d);
  return out;
}

function datesOf(v: Rec): string[] {
  if (typeof v.date === "string") return [v.date];
  return range(String(v.date_from ?? ""), String(v.date_to ?? ""));
}

/** Un servidor simulado por proceso (modo mock en dev). Los tests crean el suyo. */
let shared: ChannexMockServer | null = null;
export function sharedMockServer(): ChannexMockServer {
  shared ??= new ChannexMockServer();
  return shared;
}
