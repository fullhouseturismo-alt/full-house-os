// Descarga en Excel de todo lo que se guarda de un huésped. Solo dueño, encargado o Full House, y
// queda anotado quién lo bajó.
import * as Sentry from "@sentry/nextjs";
import writeExcelFile from "write-excel-file/node";
import { guestExport } from "@/domain/guests/export";
import { getPanelContext } from "@/lib/auth";
import { attachment } from "@/lib/pdf";
import { canManageOrg } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export async function GET(
  _: Request,
  { params }: RouteContext<"/huespedes/[id]/exportar">,
) {
  const { id } = await params;
  const none = new Response("No disponible", { status: 404 });
  if (!/^[0-9a-f-]{36}$/.test(id)) return none;
  const ctx = await getPanelContext();
  const supabase = await createClient();
  try {
    const { data: guest } = await supabase
      .from("guests")
      .select("org_id")
      .eq("id", id)
      .maybeSingle();
    if (!guest || !canManageOrg(ctx, guest.org_id)) return none;
    const file = await guestExport(supabase, id);
    if (!file) return none;
    // Sin registro no hay descarga.
    const { error } = await supabase.from("audit_log").insert({
      org_id: file.orgId,
      user_id: ctx.user.id,
      action: "guest_exported",
      entity: "guest",
      entity_id: id,
      diff: {},
    });
    if (error) throw new Error(error.message);
    // Como texto: un nombre que empieza con "=" no puede convertirse en fórmula.
    const buffer = await writeExcelFile(
      file.sheets.map((s) => ({
        sheet: s.name,
        data: [
          s.columns.map((c) => ({ value: c, fontWeight: "bold" as const })),
          ...s.rows.map((r) => r.map((v) => ({ type: String, value: v }))),
        ],
        columns: s.columns.map(() => ({ width: 26 })),
      })),
    ).toBuffer();
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Disposition": attachment("datos-del-huesped.xlsx"),
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
    });
  } catch (err) {
    Sentry.captureException(err, { tags: { area: "huespedes" } });
    return new Response("No se pudo exportar. Probá de nuevo.", {
      status: 500,
    });
  }
}
