// Achicar fotos en el navegador antes de subirlas.
/** Achica la imagen y la pasa a WebP (o JPG si el navegador no puede): carga rápido en el celular. */
export async function shrink(file: File, maxWidth: number): Promise<Blob> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / img.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const to = (type: string) =>
    new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.78));
  const webp = await to("image/webp");
  if (webp?.type === "image/webp") return webp;
  // El logo puede tener fondo transparente: JPG lo pondría negro.
  const other = await to(maxWidth < 500 ? "image/png" : "image/jpeg");
  if (!other) throw new Error("sin imagen");
  return other;
}
