// PDF con los QR de todas las unidades, cuatro por hoja A4, listos para recortar.
import { NextResponse, type NextRequest } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { appUrl } from "@/integrations/mercadopago";
import { attachment, newPdf } from "@/lib/pdf";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const id = z
    .uuid()
    .safeParse(request.nextUrl.searchParams.get("alojamiento"));
  const db = await createClient();
  const { data: user } = await db.auth.getUser();
  if (!user.user || !id.success)
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  // Con la sesión de la persona: de otro hotel, la base no devuelve nada.
  const { data: p } = await db
    .from("properties")
    .select("id, name")
    .eq("id", id.data)
    .maybeSingle();
  if (!p) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const { data } = await db
    .from("units")
    .select("name, code")
    .eq("property_id", p.id)
    .eq("active", true);
  const units = (data ?? []).sort((a, b) =>
    a.name.localeCompare(b.name, "es", { numeric: true }),
  );
  const { doc, font, bold, write } = await newPdf(`QR de ${p.name}`);
  const [W, H] = [595, 842];
  const [cw, ch] = [W / 2, H / 2];
  const center = (
    page: ReturnType<typeof doc.addPage>,
    text: string,
    cx: number,
    y: number,
    size: number,
    b: boolean,
  ) => {
    const max = cw - 40;
    const f = b ? bold : font;
    const safe = text.length > 60 ? text.slice(0, 60) : text;
    let w = max;
    try {
      w = Math.min(f.widthOfTextAtSize(safe, size), max);
    } catch {
      // Un signo que la fuente no tiene: write lo reemplaza y se centra con el ancho máximo.
    }
    write(page, safe, cx - w / 2, y, { size, bold: b, width: max });
  };
  if (!units.length)
    write(doc.addPage([W, H]), "Todavía no hay unidades cargadas.", 40, H - 60);
  for (let i = 0; i < units.length; i += 4) {
    const page = doc.addPage([W, H]);
    for (const [j, u] of units.slice(i, i + 4).entries()) {
      const cx = (j % 2) * cw + cw / 2;
      const top = H - Math.floor(j / 2) * ch;
      const png = await QRCode.toBuffer(`${appUrl()}/u/${u.code}`, {
        margin: 1,
        width: 720,
        errorCorrectionLevel: "Q",
      });
      const img = await doc.embedPng(png);
      center(page, p.name, cx, top - 56, 13, false);
      center(page, u.name, cx, top - 84, 20, true);
      page.drawImage(img, {
        x: cx - 100,
        y: top - 300,
        width: 200,
        height: 200,
      });
      center(
        page,
        "Escaneá para pedir lo que necesites",
        cx,
        top - 326,
        11,
        true,
      );
      center(
        page,
        "Wifi, horarios, pedidos y chat con recepción",
        cx,
        top - 344,
        10,
        false,
      );
    }
  }
  return new NextResponse(Buffer.from(await doc.save()), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": attachment(`qr-${p.name}.pdf`, true),
      "Cache-Control": "private, no-store",
    },
  });
}
