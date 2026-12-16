// Públicos personalizados de Meta: crear, reemplazar el contenido completo y borrar. Emails y teléfonos
// salen siempre cifrados con SHA-256. Controlado el 16/12/2026 contra la documentación oficial.
import { randomInt } from "node:crypto";
import { z } from "zod";
import { hashForPlatform } from "@/domain/identity/normalize";
import { metaRequest, type MetaAdsClient } from "./ads";

/** Tope de Meta por pedido. */
const BATCH = 10_000;
const Created = z.object({ id: z.string() });

export type Person = { email: string | null; phone: string | null };

/** Una fila por combinación [email, teléfono]; vacío donde no hay dato. */
export function audienceRows(people: readonly Person[]): string[][] {
  const rows = people.flatMap((p) => {
    const email = p.email
      ? (hashForPlatform("meta", "email", p.email)[0] ?? "")
      : "";
    const phones = p.phone ? hashForPlatform("meta", "phone", p.phone) : [];
    if (!phones.length) return email ? [[email, ""]] : [];
    return phones.map((phone) => [email, phone]);
  });
  return rows.sort((a, b) => a.join().localeCompare(b.join()));
}

export async function createAudience(
  c: MetaAdsClient,
  accountId: string,
  name: string,
): Promise<string> {
  const { body } = await metaRequest(c, `${accountId}/customaudiences`, {
    method: "POST",
    body: {
      name,
      description:
        "Full House OS: huéspedes que aceptaron anuncios personalizados",
      subtype: "CUSTOM",
      customer_file_source: "USER_PROVIDED_ONLY",
    },
  });
  return Created.parse(body).id;
}

/** Reemplaza todo el público: quien retiró su permiso deja de estar. */
export async function replaceAudience(
  c: MetaAdsClient,
  audienceId: string,
  rows: string[][],
): Promise<void> {
  const session = randomInt(1, 2 ** 47);
  for (let i = 0; i < rows.length; i += BATCH)
    await metaRequest(c, `${audienceId}/usersreplace`, {
      method: "POST",
      body: {
        session: {
          session_id: session,
          batch_seq: i / BATCH + 1,
          last_batch_flag: i + BATCH >= rows.length,
          estimated_num_total: rows.length,
        },
        payload: { schema: ["EMAIL", "PHONE"], data: rows.slice(i, i + BATCH) },
      },
    });
}

export async function deleteAudience(
  c: MetaAdsClient,
  audienceId: string,
): Promise<void> {
  await metaRequest(c, audienceId, { method: "DELETE" });
}
