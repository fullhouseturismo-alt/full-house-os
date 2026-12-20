/** Tipo real del archivo por sus primeros bytes, no por lo que dice el navegador. */
export function imageType(b: Uint8Array): { ext: string; mime: string } | null {
  const hex = (from: number, to: number) =>
    Buffer.from(b.slice(from, to)).toString("hex");
  if (hex(0, 3) === "ffd8ff") return { ext: "jpg", mime: "image/jpeg" };
  if (hex(0, 8) === "89504e470d0a1a0a")
    return { ext: "png", mime: "image/png" };
  if (hex(0, 4) === "52494646" && hex(8, 12) === "57454250")
    return { ext: "webp", mime: "image/webp" };
  return null;
}
