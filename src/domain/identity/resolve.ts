// Resolución de identidad: con cualquier dato que llegue (teléfono, email, IDs de clic,
// identificador anónimo de la web) encuentra la ficha del huésped o crea una nueva, y
// guarda cada identidad nueva. Nunca une dos fichas existentes sola: si los datos apuntan a
// fichas distintas, devuelve los posibles duplicados para unirlos a mano.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { hashIdentity, normalizeEmail, normalizePhone } from "./normalize";

type Db = SupabaseClient<Database>;

/** De la más fuerte a la más débil: la primera que coincida decide la ficha. */
export const IDENTITY_KINDS = [
  "phone",
  "wa_id",
  "email",
  "ig_user_id",
  "ctwa_clid",
  "fbclid",
  "gclid",
  "ttclid",
  "fbc",
  "ga_client_id",
  "fbp",
  "anonymous_id",
] as const;
export type IdentityKind = (typeof IDENTITY_KINDS)[number];
export type Identifiers = Partial<
  Record<IdentityKind, string | null | undefined>
>;

export type GuestProfile = {
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  city?: string | null;
  isDemo?: boolean;
};

export type ResolveResult = {
  guestId: string;
  created: boolean;
  /** Otras fichas que comparten algún dato: posibles duplicados para revisar. */
  possibleDuplicates: string[];
};

/** Normaliza cada identificador y descarta los vacíos o inválidos. */
export function normalizeIdentifiers(
  ids: Identifiers,
): { kind: IdentityKind; value: string }[] {
  const out: { kind: IdentityKind; value: string }[] = [];
  for (const kind of IDENTITY_KINDS) {
    const raw = ids[kind]?.trim();
    if (!raw) continue;
    let value: string | null = raw.slice(0, 500);
    if (kind === "phone") value = normalizePhone(raw);
    if (kind === "wa_id") value = normalizePhone(raw)?.slice(1) ?? null;
    if (kind === "email") value = normalizeEmail(raw);
    if (value) out.push({ kind, value });
  }
  return out;
}

async function followMerges(
  db: Db,
  guestIds: string[],
): Promise<Map<string, string>> {
  const final = new Map(guestIds.map((id) => [id, id]));
  let pending = [...new Set(guestIds)];
  for (let i = 0; i < 5 && pending.length; i++) {
    const { data } = await db
      .from("guests")
      .select("id, merged_into")
      .in("id", pending);
    const next: string[] = [];
    for (const g of data ?? []) {
      if (!g.merged_into) continue;
      for (const [k, v] of final) if (v === g.id) final.set(k, g.merged_into);
      next.push(g.merged_into);
    }
    pending = next;
  }
  return final;
}

/**
 * Busca o crea la ficha. `db` debe ser el cliente con la clave secreta (webhooks, /api/track)
 * y siempre se filtra por `orgId`.
 */
export async function resolveGuest(
  db: Db,
  orgId: string,
  ids: Identifiers,
  profile: GuestProfile = {},
): Promise<ResolveResult> {
  const identities = normalizeIdentifiers(ids);
  if (identities.length === 0)
    throw new Error(
      "resolveGuest necesita al menos un dato de contacto válido",
    );

  const { data: found, error } = await db
    .from("guest_identities")
    .select("guest_id, kind, value")
    .eq("org_id", orgId)
    .in(
      "value",
      identities.map((i) => i.value),
    );
  if (error) throw error;
  const matches = (found ?? []).filter((f) =>
    identities.some((i) => i.kind === f.kind && i.value === f.value),
  );
  const merged = await followMerges(
    db,
    matches.map((m) => m.guest_id),
  );
  const ranked = matches
    .map((m) => ({ ...m, guest_id: merged.get(m.guest_id) ?? m.guest_id }))
    .sort(
      (a, b) =>
        IDENTITY_KINDS.indexOf(a.kind as IdentityKind) -
        IDENTITY_KINDS.indexOf(b.kind as IdentityKind),
    );

  const phone = identities.find((i) => i.kind === "phone")?.value ?? null;
  const email = identities.find((i) => i.kind === "email")?.value ?? null;
  let guestId = ranked[0]?.guest_id;
  let created = false;

  if (!guestId) {
    const displayName =
      profile.displayName ??
      ([profile.firstName, profile.lastName].filter(Boolean).join(" ") || null);
    const { data: guest, error: insertError } = await db
      .from("guests")
      .insert({
        org_id: orgId,
        first_name: profile.firstName ?? null,
        last_name: profile.lastName ?? null,
        display_name: displayName,
        city: profile.city ?? null,
        email,
        phone_e164: phone,
        is_demo: profile.isDemo ?? false,
      })
      .select("id")
      .single();
    if (insertError) throw insertError;
    guestId = guest.id;
    created = true;
  }

  // Identidades nuevas: si otra solicitud en paralelo ya se quedó con una fuerte, gana esa ficha.
  const now = new Date().toISOString();
  const { error: idError } = await db.from("guest_identities").upsert(
    identities.map((i) => ({
      org_id: orgId,
      guest_id: guestId,
      kind: i.kind,
      value: i.value,
      value_hash: hashIdentity(i.kind, i.value),
      last_seen_at: now,
    })),
    { onConflict: "org_id,kind,value", ignoreDuplicates: true },
  );
  if (idError) throw idError;

  if (created) {
    const { data: owners } = await db
      .from("guest_identities")
      .select("guest_id, kind")
      .eq("org_id", orgId)
      .in(
        "value",
        identities.map((i) => i.value),
      );
    const strong = (owners ?? []).filter(
      (o) =>
        o.guest_id !== guestId && (o.kind === "phone" || o.kind === "email"),
    );
    const ownsAny = (owners ?? []).some((o) => o.guest_id === guestId);
    if (strong.length > 0 && !ownsAny) {
      await db.from("guests").delete().eq("id", guestId).eq("org_id", orgId);
      return resolveGuest(db, orgId, ids, profile);
    }
  }

  if (!created) {
    const { data: current } = await db
      .from("guests")
      .select("first_name, last_name, display_name, email, phone_e164, city")
      .eq("id", guestId)
      .single();
    const patch: Database["public"]["Tables"]["guests"]["Update"] = {
      last_seen_at: now,
    };
    if (current) {
      if (!current.email && email) patch.email = email;
      if (!current.phone_e164 && phone) patch.phone_e164 = phone;
      if (!current.first_name && profile.firstName)
        patch.first_name = profile.firstName;
      if (!current.last_name && profile.lastName)
        patch.last_name = profile.lastName;
      if (!current.city && profile.city) patch.city = profile.city;
      if (!current.display_name) {
        const name =
          profile.displayName ??
          ([profile.firstName, profile.lastName].filter(Boolean).join(" ") ||
            null);
        if (name) patch.display_name = name;
      }
    }
    await db.from("guests").update(patch).eq("id", guestId).eq("org_id", orgId);
  }

  const possibleDuplicates = [...new Set(ranked.map((r) => r.guest_id))].filter(
    (id) => id !== guestId,
  );
  return { guestId, created, possibleDuplicates };
}

/** Suma identidades a una ficha ya conocida. Las que pertenecen a otra ficha no se tocan. */
export async function addIdentities(db: Db, orgId: string, guestId: string, ids: Identifiers) {
  const identities = normalizeIdentifiers(ids);
  if (identities.length === 0) return;
  const { error } = await db.from("guest_identities").upsert(
    identities.map((i) => ({
      org_id: orgId,
      guest_id: guestId,
      kind: i.kind,
      value: i.value,
      value_hash: hashIdentity(i.kind, i.value),
    })),
    { onConflict: "org_id,kind,value", ignoreDuplicates: true },
  );
  if (error) throw error;
}
