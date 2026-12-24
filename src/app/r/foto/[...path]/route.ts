// Foto pública de una unidad en JPEG, para mandarla por WhatsApp e Instagram: no aceptan WebP, que
// es como se guardan. Solo lee de la carpeta de fotos del alojamiento, que ya es pública.
import sharp from "sharp";
import { photoUrl } from "@/lib/photos";

const PATH = /^[0-9a-f-]{36}\/[\w.-]{1,120}\.(webp|jpe?g|png)$/i;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const path = (await params).path.map(decodeURIComponent).join("/");
  if (!PATH.test(path)) return new Response("No encontrada", { status: 404 });
  const res = await fetch(photoUrl(path), { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return new Response("No encontrada", { status: 404 });
  const jpeg = await sharp(Buffer.from(await res.arrayBuffer()))
    .resize({ width: 1280, withoutEnlargement: true })
    .jpeg({ quality: 82 })
    .toBuffer();
  return new Response(new Uint8Array(jpeg), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
