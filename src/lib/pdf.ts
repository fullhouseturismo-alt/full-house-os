// PDFs simples con pdf-lib: hoja, texto que no se pasa del ancho y tablas. Las fuentes estándar no
// tienen todos los signos, así que lo que no se puede escribir se reemplaza.
import "server-only";
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";

const INK = rgb(0.13, 0.12, 0.1);
const SOFT = rgb(0.42, 0.39, 0.35);

export function safeText(s: string): string {
  return s
    .normalize("NFC")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[  \s]/g, " ")
    .replace(/[^\x20-\x7e¡-ÿ]/g, (c) => {
      const plain = c.normalize("NFD").replace(/[̀-ͯ]/g, "");
      return /^[\x20-\x7e]+$/.test(plain) ? plain : "?";
    });
}

export function fit(
  font: PDFFont,
  text: string,
  size: number,
  width: number,
): string {
  let t = safeText(text);
  if (font.widthOfTextAtSize(t, size) <= width) return t;
  while (t && font.widthOfTextAtSize(`${t}...`, size) > width)
    t = t.slice(0, -1);
  return `${t}...`;
}

export async function newPdf(title: string) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const write = (
    page: PDFPage,
    text: string,
    x: number,
    y: number,
    o: {
      size?: number;
      bold?: boolean;
      soft?: boolean;
      width?: number;
      right?: boolean;
    } = {},
  ) => {
    const f = o.bold ? bold : font;
    const size = o.size ?? 10;
    const t = o.width ? fit(f, text, size, o.width) : safeText(text);
    page.drawText(t, {
      x: o.right ? x - f.widthOfTextAtSize(t, size) : x,
      y,
      size,
      font: f,
      color: o.soft ? SOFT : INK,
    });
  };
  return { doc, font, bold, write };
}

/** Tabla apaisada con encabezado repetido en cada hoja. */
export async function tablePdf(
  title: string,
  subtitle: string,
  columns: { label: string; width: number }[],
  rows: string[][],
) {
  const { doc, write } = await newPdf(title);
  const [W, H, M] = [842, 595, 36];
  const perPage = 27;
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const total = columns.reduce((n, c) => n + c.width, 0);
  for (let p = 0; p < pages; p++) {
    const page = doc.addPage([W, H]);
    write(page, title, M, H - M - 6, { size: 14, bold: true });
    write(page, subtitle, M, H - M - 22, { soft: true });
    write(page, `Hoja ${p + 1} de ${pages}`, W - M, H - M - 6, {
      size: 8,
      soft: true,
      right: true,
    });
    const line = (cells: string[], y: number, bold: boolean) => {
      let x = M;
      cells.forEach((cell, i) => {
        const w = (columns[i].width / total) * (W - 2 * M);
        write(page, cell, x, y, { size: 8, bold, width: w - 6 });
        x += w;
      });
    };
    line(
      columns.map((c) => c.label),
      H - M - 46,
      true,
    );
    page.drawLine({
      start: { x: M, y: H - M - 51 },
      end: { x: W - M, y: H - M - 51 },
      thickness: 0.7,
      color: SOFT,
    });
    rows
      .slice(p * perPage, (p + 1) * perPage)
      .forEach((r, i) => line(r, H - M - 66 - i * 17, false));
  }
  return doc.save();
}

/** Nombre de archivo en la cabecera, sin caracteres raros. */
export const attachment = (name: string, inline = false) =>
  `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\w.-]/g, "_")}"`;
