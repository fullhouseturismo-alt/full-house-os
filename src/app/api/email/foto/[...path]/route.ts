// Fotos para los emails en JPG (o PNG si tiene transparencia, como el logo): Outlook no muestra WebP.
// Solo sirve archivos de la carpeta pública de fotos.
import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { photoUrl } from "@/lib/photos";

const FILE = /^[0-9a-f-]{36}\/[\w-]{1,80}\.(webp|jpg|png)$/i;

export async function GET(
  _request: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
) {
  const path = (await ctx.params).path.join("/");
  if (!FILE.test(path)) return new NextResponse(null, { status: 404 });
  const res = await fetch(photoUrl(path), {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return new NextResponse(null, { status: 404 });
  const image = sharp(await res.arrayBuffer()).resize({
    width: 1200,
    withoutEnlargement: true,
  });
  const alpha = (await image.metadata()).hasAlpha;
  const out = alpha
    ? await image.png().toBuffer()
    : await image.jpeg({ quality: 82 }).toBuffer();
  return new NextResponse(new Uint8Array(out), {
    headers: {
      "Content-Type": alpha ? "image/png" : "image/jpeg",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
