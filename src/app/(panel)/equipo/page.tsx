// Equipo del alojamiento elegido: quién entra y qué puede hacer.
import type { Metadata } from "next";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Input } from "@/components/ui/input";
import { appUrl } from "@/integrations/mercadopago/checkout";
import { getPanelContext } from "@/lib/auth";
import { onlyOps } from "@/lib/ops";
import { ROLE_LABELS } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { canManageTeam, ROLE_HELP, TEAM_ROLES } from "@/lib/team";
import { CopyField } from "../motor-reservas/client";
import {
  addMemberAction,
  changeRoleAction,
  removeMemberAction,
} from "./actions";

export const metadata: Metadata = { title: "Equipo" };

const SELECT =
  "h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm";

export default async function EquipoPage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p || onlyOps(ctx))
    return <EmptyState title="Equipo" description="Elegí un alojamiento." />;
  const db = await createClient();
  const { data: members, error } = await db
    .from("memberships")
    .select("id, user_id, role, property_id, created_at")
    .eq("org_id", p.orgId)
    .or(`property_id.is.null,property_id.eq.${p.id}`)
    .order("created_at");
  if (error) throw new Error("No se pudo leer el equipo");
  const { data: profiles, error: profilesError } = members.length
    ? await db
        .from("profiles")
        .select("user_id, email, full_name")
        .in(
          "user_id",
          members.map((m) => m.user_id),
        )
    : { data: [], error: null };
  if (profilesError) throw new Error("No se pudo leer el equipo");
  const person = new Map(profiles.map((x) => [x.user_id, x]));
  const editable = canManageTeam(ctx, p.orgId);
  const several = ctx.properties.filter((x) => x.orgId === p.orgId).length > 1;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title="Equipo"
        description={`Quién entra al sistema de ${p.name} y qué puede hacer cada uno.`}
      />

      <Section title="Personas" testId="team-list">
        {members.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Todavía no hay nadie del hotel. Sumá primero al dueño.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {members.map((m) => {
              const who = person.get(m.user_id);
              const email = who?.email ?? "Sin email";
              const role = TEAM_ROLES.find((r) => r === m.role);
              return (
                <li key={m.id} className="py-4 first:pt-0 last:pb-0">
                  <p className="font-medium break-all">
                    {who?.full_name ? `${who.full_name} · ${email}` : email}
                    {m.user_id === ctx.user.id && " (vos)"}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    <span data-testid={`role-${email}`}>
                      {ROLE_LABELS[m.role]}
                    </span>
                    {several &&
                      (m.property_id
                        ? ` · solo ${p.name}`
                        : " · todos los alojamientos")}
                    {role && `. ${ROLE_HELP[role]}`}
                  </p>
                  {editable && role && m.user_id !== ctx.user.id && (
                    <div className="mt-3 flex flex-wrap items-end gap-3">
                      <ActionForm
                        keep
                        action={changeRoleAction}
                        submit="Cambiar rol"
                        size="sm"
                        variant="outline"
                        hidden={{ propertyId: p.id, memberId: m.id }}
                        testId={`role-form-${email}`}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <select
                          name="role"
                          defaultValue={m.role}
                          aria-label={`Rol de ${email}`}
                          className={`${SELECT} max-w-44`}
                        >
                          {TEAM_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      </ActionForm>
                      <ActionForm
                        action={removeMemberAction}
                        submit="Sacar del equipo"
                        size="sm"
                        variant="ghost"
                        confirm={`¿Sacar a ${email}? Deja de entrar en el momento.`}
                        hidden={{ propertyId: p.id, memberId: m.id }}
                        testId={`remove-${email}`}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {editable ? (
        <Section title="Sumar a una persona" testId="team-add">
          <ActionForm
            action={addMemberAction}
            submit="Sumar al equipo"
            hidden={{ propertyId: p.id }}
            testId="team-add-form"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Email" htmlFor="team-email">
                <Input
                  id="team-email"
                  name="email"
                  type="email"
                  autoCapitalize="none"
                  placeholder="recepcion@mihotel.com"
                  required
                />
              </Field>
              <Field label="Rol" htmlFor="team-role">
                <select
                  id="team-role"
                  name="role"
                  defaultValue="reception"
                  className={SELECT}
                >
                  {TEAM_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {several && (
              <Field label="Dónde trabaja" htmlFor="team-scope">
                <select
                  id="team-scope"
                  name="scope"
                  defaultValue="one"
                  className={SELECT}
                >
                  <option value="one">Solo en {p.name}</option>
                  <option value="all">En todos los alojamientos</option>
                </select>
              </Field>
            )}
          </ActionForm>
          <dl className="mt-5 space-y-1 text-sm">
            {TEAM_ROLES.map((r) => (
              <div key={r}>
                <dt className="inline font-medium">{ROLE_LABELS[r]}:</dt>{" "}
                <dd className="inline text-muted-foreground">{ROLE_HELP[r]}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-5">
            <CopyField
              label="Mensaje para mandarle"
              value={`Hola, ya tenés acceso al sistema de ${p.name}. Entrá a ${appUrl()} con este mismo email y te llega un link para pasar. No hace falta contraseña.`}
              testId="team-message"
            />
          </div>
        </Section>
      ) : (
        <p className="text-sm text-muted-foreground">
          Para sumar o sacar personas, pedíselo al dueño.
        </p>
      )}
    </div>
  );
}
