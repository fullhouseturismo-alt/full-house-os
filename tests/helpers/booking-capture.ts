// Dibuja una captura de Booking de mentira, para probar la igualación de precio.
import sharp from "sharp";

export async function bookingCapture(lines: string[]): Promise<Buffer> {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const text = lines
    .map(
      (l, i) =>
        `<text x="30" y="${60 + i * 48}" font-family="Arial" font-size="${i === 0 ? 32 : 26}" font-weight="${i === 0 ? 700 : 400}" fill="${i === 0 ? "#003580" : "#1a1a1a"}">${esc(l)}</text>`,
    )
    .join("");
  const height = 60 + lines.length * 48;
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="${height}"><rect width="700" height="${height}" fill="#fff"/>${text}</svg>`,
    ),
  )
    .png()
    .toBuffer();
}
