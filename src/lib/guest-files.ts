// Fotos de documento y firmas: se cifran en el servidor (AES-256-GCM) antes de guardarse en un
// depósito privado. Sin la clave, que vive en Vault, el archivo no sirve para nada.
import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
  randomUUID,
} from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;
const BUCKET = "guest-docs";

export function encryptBytes(plain: Uint8Array, key: Uint8Array): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

export function decryptBytes(stored: Uint8Array, key: Uint8Array): Buffer {
  const b = Buffer.from(stored);
  const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12), {
    authTagLength: 16,
  });
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}

/** Mira los primeros bytes: no alcanza con lo que diga el navegador. */
export function imageType(
  b: Uint8Array,
): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return "image/png";
  const t = Buffer.from(b.subarray(0, 12)).toString("latin1");
  return t.startsWith("RIFF") && t.endsWith("WEBP") ? "image/webp" : null;
}

async function fileKey(db: Db): Promise<Uint8Array> {
  const { data, error } = await db.rpc("guest_docs_key");
  if (error || !data) throw new Error("No se pudo leer la clave de documentos");
  return new Uint8Array(hkdfSync("sha256", data, "", "fhos-guest-files", 32));
}

export async function storeGuestFile(
  db: Db,
  propertyId: string,
  reservationId: string,
  bytes: Uint8Array,
): Promise<string> {
  const path = `${propertyId}/${reservationId}/${randomUUID()}.bin`;
  const { error } = await db.storage
    .from(BUCKET)
    .upload(path, encryptBytes(bytes, await fileKey(db)), {
      contentType: "application/octet-stream",
    });
  if (error) throw new Error(`No se pudo guardar el archivo: ${error.message}`);
  return path;
}

export async function readGuestFile(
  db: Db,
  path: string,
): Promise<{ bytes: Buffer; type: string } | null> {
  const { data } = await db.storage.from(BUCKET).download(path);
  if (!data) return null;
  const bytes = decryptBytes(
    new Uint8Array(await data.arrayBuffer()),
    await fileKey(db),
  );
  return { bytes, type: imageType(bytes) ?? "application/octet-stream" };
}

export async function removeGuestFiles(db: Db, paths: string[]): Promise<void> {
  if (!paths.length) return;
  const { error } = await db.storage.from(BUCKET).remove(paths);
  if (error)
    throw new Error(`No se pudieron borrar archivos: ${error.message}`);
}
