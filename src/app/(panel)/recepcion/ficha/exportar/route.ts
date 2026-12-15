// Exporta la ficha de pasajeros a Excel o PDF. Los números de documento salen solo si la persona
// puede verlos, y cada lectura queda registrada.
import { type NextRequest } from "next/server";
import writeExcelFile from "write-excel-file/node";
import { listRegistrations } from "@/domain/pms/registration-list";
import { getPanelContext } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { getDesk, NO_DESK } from "@/lib/desk";
import { attachment, tablePdf } from "@/lib/pdf";
import { createClient } from "@/lib/supabase/server";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const day = (d: string) => (d ? formatDate(`${d}T12:00:00Z`) : "");

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const [from, to, format] = [
    q.get("desde") ?? "",
    q.get("hasta") ?? "",
    q.get("formato"),
  ];
  if (
    !ISO.test(from) ||
    !ISO.test(to) ||
    (format !== "pdf" && format !== "xlsx")
  )
    return new Response("Faltan las fechas", { status: 400 });
  const ctx = await getPanelContext();
  const desk = ctx.current && (await getDesk(ctx.current.id));
  if (!desk) return new Response(NO_DESK, { status: 403 });
  const supabase = await createClient();
  const rows = await listRegistrations(supabase, desk.propertyId, from, to);
  const docs = new Map<string, string>();
  for (let i = 0; i < rows.length; i += 500) {
    const { data, error } = await supabase.rpc("read_guest_documents", {
      p_ids: rows.slice(i, i + 500).map((r) => r.id),
      p_purpose: `exportar_${format}`,
    });
    if (error)
      return new Response("No se pudo exportar. Probá de nuevo.", {
        status: 500,
      });
    for (const d of data) docs.set(d.registration_id, d.document_number);
  }
  const columns = [
    { label: "Apellido", width: 14 },
    { label: "Nombre", width: 14 },
    { label: "Documento", width: 10 },
    { label: "Número", width: 11 },
    { label: "Nacionalidad", width: 11 },
    { label: "Nacimiento", width: 10 },
    { label: "Domicilio", width: 20 },
    { label: "Patente", width: 8 },
    { label: "Unidad", width: 11 },
    { label: "Llegada", width: 10 },
    { label: "Salida", width: 10 },
    ...(desk.settings.fields.occupation !== "hidden"
      ? [{ label: "Ocupación", width: 10 }]
      : []),
    ...(desk.settings.fields.origin !== "hidden"
      ? [{ label: "Viene de", width: 10 }]
      : []),
    ...(desk.settings.fields.destination !== "hidden"
      ? [{ label: "Va a", width: 10 }]
      : []),
  ];
  const table = rows.map((r) => [
    r.lastName,
    r.firstName,
    r.documentType,
    docs.get(r.id) ?? "",
    r.nationality,
    day(r.birthDate),
    r.address,
    r.plate,
    r.unit,
    day(r.checkIn),
    day(r.checkOut),
    ...(desk.settings.fields.occupation !== "hidden" ? [r.occupation] : []),
    ...(desk.settings.fields.origin !== "hidden" ? [r.origin] : []),
    ...(desk.settings.fields.destination !== "hidden" ? [r.destination] : []),
  ]);
  const name = `pasajeros-${from}-a-${to}.${format}`;
  const headers = {
    "Cache-Control": "private, no-store",
    "Content-Disposition": attachment(name),
  };
  if (format === "pdf") {
    const pdf = await tablePdf(
      `Registro de pasajeros: ${desk.propertyName}`,
      `Llegadas del ${day(from)} al ${day(to)}${desk.isDemo ? " (datos de demostración)" : ""}`,
      columns,
      table,
    );
    return new Response(new Uint8Array(pdf), {
      headers: { ...headers, "Content-Type": "application/pdf" },
    });
  }
  // Como texto: si no, Excel se come ceros y puede tomar un nombre que empieza con "=" como fórmula.
  const sheet = [
    columns.map((c) => ({ value: c.label, fontWeight: "bold" as const })),
    ...table.map((r) => r.map((v) => ({ type: String, value: v }))),
  ];
  const buffer = await writeExcelFile(sheet, {
    columns: columns.map((c) => ({ width: c.width + 4 })),
  }).toBuffer();
  return new Response(new Uint8Array(buffer), {
    headers: {
      ...headers,
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
  });
}
