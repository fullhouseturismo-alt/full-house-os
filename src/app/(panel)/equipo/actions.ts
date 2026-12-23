"use server";
// Sumar, cambiar y sacar personas del equipo. El permiso se decide dos veces: acá y en la base (RLS).
import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getPanelContext } from "@/lib/auth";
import type { FormResult } from "@/lib/desk";
import { rateLimit } from "@/lib/rate-limit";
import { ROLE_LABELS } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { canManageTeam, TEAM_ROLES } from "@/lib/team";

const no = (message: string): FormResult => ({ ok: false, message });
const FORBIDDEN = "El equipo lo manejan el dueño y Full House.";
const FAILED = "No se pudo guardar. Probá de nuevo.";

async function open(propertyId: unknown) {
  const ctx = await getPanelContext();
  const p = ctx.properties.find((x) => x.id === propertyId);
  if (!p || !canManageTeam(ctx, p.orgId)) return null;
  return { ctx, p, db: await createClient() };
}
type Open = NonNullable<Awaited<ReturnType<typeof open>>>;

async function log(o: Open, action: string, member: string, role: string) {
  const { error } = await o.db.from("audit_log").insert({
    org_id: o.p.orgId,
    user_id: o.ctx.user.id,
    action,
    entity: "membership",
    entity_id: member,
    diff: { role },
  });
  if (error)
    Sentry.captureException(
      new Error(`equipo sin registrar: ${error.message}`),
    );
}

/** Cuenta de esa persona: la que ya existe o una nueva, sin contraseña (entra con un link por email). */
async function accountFor(email: string): Promise<string> {
  const admin = createServiceClient();
  const find = async () => {
    const { data, error } = await admin
      .from("profiles")
      .select("user_id")
      .eq("email", email)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data?.user_id ?? null;
  };
  const known = await find();
  if (known) return known;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
  });
  if (!error) return data.user.id;
  // Otra persona la sumó en el mismo momento.
  const now = await find();
  if (now) return now;
  throw new Error(error.message);
}

const Add = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(200)),
  role: z.enum(TEAM_ROLES),
  scope: z.enum(["one", "all"]).default("one"),
});

export async function addMemberAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(FORBIDDEN);
  const v = Add.safeParse({
    ...Object.fromEntries(fd),
    scope: fd.get("scope") ?? undefined,
  });
  if (!v.success) return no("Revisá el email y el rol.");
  if (!rateLimit(`equipo:${o.ctx.user.id}`, 20, 10 * 60_000))
    return no("Sumaste muchas personas seguidas. Esperá unos minutos.");
  const { email, role } = v.data;
  let userId: string;
  try {
    userId = await accountFor(email);
  } catch (err) {
    Sentry.captureException(err, { tags: { area: "equipo" } });
    return no(FAILED);
  }
  const { data: present, error: readError } = await o.db
    .from("memberships")
    .select("id")
    .eq("org_id", o.p.orgId)
    .eq("user_id", userId)
    .limit(1);
  if (readError) return no(FAILED);
  if (present.length)
    return no("Esa persona ya está en el equipo. Cambiale el rol abajo.");
  const { data, error } = await o.db
    .from("memberships")
    .insert({
      org_id: o.p.orgId,
      user_id: userId,
      role,
      // El dueño lo es de toda la empresa.
      property_id: role === "owner" || v.data.scope === "all" ? null : o.p.id,
    })
    .select("id")
    .single();
  if (error)
    return no(
      error.code === "23505"
        ? "Esa persona ya está en el equipo. Cambiale el rol abajo."
        : FAILED,
    );
  await log(o, "member_added", data.id, role);
  revalidatePath("/equipo");
  return {
    ok: true,
    message: `Listo: ${email} entra como ${ROLE_LABELS[role]}. Todavía no le avisamos: mandale el mensaje de abajo.`,
  };
}

/** La fila del equipo, si es de esta empresa y no es la propia. */
async function memberOf(o: Open, id: unknown) {
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return null;
  const { data } = await o.db
    .from("memberships")
    .select("id, user_id, role")
    .eq("id", parsed.data)
    .eq("org_id", o.p.orgId)
    .maybeSingle();
  return data;
}
const SELF = "No podés cambiar tu propio acceso. Pedíselo a otra persona.";

export async function changeRoleAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(FORBIDDEN);
  const m = await memberOf(o, fd.get("memberId"));
  const role = z.enum(TEAM_ROLES).safeParse(fd.get("role"));
  if (!m || !role.success) return no(FAILED);
  if (m.user_id === o.ctx.user.id) return no(SELF);
  const { data, error } = await o.db
    .from("memberships")
    .update({
      role: role.data,
      ...(role.data === "owner" ? { property_id: null } : {}),
    })
    .eq("id", m.id)
    .select("id");
  if (error || !data.length) return no(FAILED);
  await log(o, "member_role_changed", m.id, role.data);
  revalidatePath("/equipo");
  return { ok: true, message: "Guardado." };
}

export async function removeMemberAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(FORBIDDEN);
  const m = await memberOf(o, fd.get("memberId"));
  if (!m) return no(FAILED);
  if (m.user_id === o.ctx.user.id) return no(SELF);
  const { data, error } = await o.db
    .from("memberships")
    .delete()
    .eq("id", m.id)
    .select("id");
  if (error || !data.length) return no(FAILED);
  await log(o, "member_removed", m.id, m.role);
  revalidatePath("/equipo");
  return { ok: true, message: "Ya no puede entrar a este alojamiento." };
}
