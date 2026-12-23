// Una lectura que falla corta y se registra en Sentry; nunca vuelve como lista vacía.
import { readdirSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/lib/supabase/database.types";
import {
  isProvoked,
  READ_FUNCTIONS,
  strictReads,
} from "@/lib/supabase/strict-reads";

const capture = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ captureException: capture }));

const reply = (status: number, body: unknown, headers = {}) =>
  vi.fn(
    async (..._: unknown[]) =>
      new Response(body === null ? null : JSON.stringify(body), {
        status,
        headers,
      }),
  );
const db = (fetch: ReturnType<typeof reply>, fails?: (s: string) => boolean) =>
  strictReads(
    createClient<Database>("http://base.test", "clave", {
      auth: { persistSession: false },
      global: { fetch: fetch as unknown as typeof globalThis.fetch },
    }),
    fails,
  );
const down = { code: "57014", message: "canceling statement", details: null };

beforeEach(() => {
  capture.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("lecturas estrictas", () => {
  it("con datos o sin datos, funciona igual que siempre", async () => {
    const some = await db(reply(200, [{ id: "1" }]))
      .from("guests")
      .select("id");
    expect(some.data).toEqual([{ id: "1" }]);
    const none = await db(reply(200, [])).from("guests").select("id");
    expect(none.data).toEqual([]);
    const one = await db(reply(200, []))
      .from("guests")
      .select("id")
      .eq("id", "x")
      .maybeSingle();
    expect(one.data).toBeNull();
    expect(capture).not.toHaveBeenCalled();
  });

  it("si falla, corta y queda en Sentry con la tabla y el código", async () => {
    const read = db(reply(500, down))
      .from("conversations")
      .select("id")
      .eq("status", "open")
      .order("id")
      .limit(5);
    await expect(read).rejects.toThrow("No se pudo leer conversations (57014)");
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0]![1]).toMatchObject({
      tags: { tipo: "lectura", tabla: "conversations", codigo: "57014" },
    });
  });

  it("también corta en una sola fila, en un conteo y dentro de Promise.all", async () => {
    await expect(
      db(reply(500, down)).from("guests").select("id").maybeSingle(),
    ).rejects.toThrow("guests");
    for (const status of [404, 500])
      await expect(
        db(reply(status, null))
          .from("tasks")
          .select("id", { count: "exact", head: true }),
      ).rejects.toThrow("tasks");
    const d = db(reply(500, down));
    await expect(
      Promise.all([d.from("units").select("id"), Promise.resolve(1)]),
    ).rejects.toThrow("units");
  });

  it("una página que ya no existe no es una falla", async () => {
    const r = await db(reply(416, { code: "PGRST103", message: "rango" }))
      .from("guests")
      .select("id", { count: "exact" })
      .range(900, 930);
    expect(r.data).toBeNull();
    expect(capture).not.toHaveBeenCalled();
  });

  it("las funciones que leen cortan; las escrituras devuelven el error", async () => {
    const d = db(reply(500, down));
    await expect(
      d.rpc("can_view_guest_docs", { target_property: "x" } as never),
    ).rejects.toThrow("can_view_guest_docs");
    capture.mockClear();
    const ins = await d
      .from("tasks")
      .insert({} as never)
      .select("id");
    expect(ins.error?.code).toBe("57014");
    const upd = await d.from("tasks").update({}).eq("id", "x").select("id");
    expect(upd.error?.code).toBe("57014");
    const write = await d.rpc("merge_guests", {} as never);
    expect(write.error?.code).toBe("57014");
    expect(capture).not.toHaveBeenCalled();
  });

  it("solo la falla provocada por una prueba queda fuera de Sentry", async () => {
    const d = db(reply(404, down), (s) => s === "guests");
    const error = (t: "guests" | "units") =>
      d
        .from(t)
        .select("id")
        .then(
          () => null,
          (e: unknown) => e,
        );
    expect(isProvoked(await error("guests"))).toBe(true);
    expect(isProvoked(await error("units"))).toBe(false);
  });

  it("la falla de prueba toca solo la lectura elegida", async () => {
    const fetch = reply(200, []);
    const d = db(fetch, (s) => s === "guests");
    await d.from("guests").select("id");
    await d.from("units").select("id");
    const urls = fetch.mock.calls.map((c) => String(c[0]));
    expect(urls[0]).toContain("/prueba_de_falla?");
    expect(urls[1]).toContain("/units?");
  });
});

describe("el panel usa lecturas estrictas", () => {
  const files = readdirSync("src/app/(panel)", {
    recursive: true,
    encoding: "utf8",
  })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => ({
      f,
      text: readFileSync(`src/app/(panel)/${f}`, "utf8"),
    }));

  it("ninguna pantalla lee con el cliente que no corta", () => {
    for (const { f, text } of files.filter(({ f }) => f.endsWith("page.tsx")))
      expect(text, f).not.toContain("createServiceClient");
  });

  it("cada función de la base está como lectura, o revisa su error", () => {
    // Estas guardan, o miran { error } donde se llaman.
    const checked = new Set([
      "create_client_property",
      "merge_guests",
      "read_guest_documents",
      "set_unit_housekeeping",
      "store_secret",
      "open_guest_file",
      "cancel_guest_order",
      "erase_guest",
    ]);
    for (const { f, text } of files)
      for (const [, name] of text.matchAll(/\.rpc\(\s*"(\w+)"/g))
        expect(
          READ_FUNCTIONS.has(name!) || checked.has(name!),
          `${f}: ${name}`,
        ).toBe(true);
  });
});
