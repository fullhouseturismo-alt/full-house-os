// Sesión y contexto del panel: quién es el usuario, a qué organizaciones y alojamientos
// accede y cuál tiene elegido. Todo pasa por RLS con la sesión del usuario.
import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import type { Currency } from "@/lib/money";

export const PROPERTY_COOKIE = "fhos_property";

type Role = Database["public"]["Enums"]["member_role"];
type OrgKind = Database["public"]["Enums"]["org_kind"];

export type PanelProperty = {
  id: string;
  name: string;
  slug: string;
  city: string | null;
  orgId: string;
  isDemo: boolean;
  currency: Currency;
};

export type PanelContext = {
  user: { id: string; email: string };
  roles: {
    /** null: vale en todos los alojamientos de la organización. */
    propertyId: string | null;
    orgId: string;
    orgName: string;
    orgKind: OrgKind;
    role: Role;
  }[];
  isAgency: boolean;
  isAgencyAdmin: boolean;
  properties: PanelProperty[];
  current: PanelProperty | null;
};

export const getCurrentUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : "",
  };
});

export const getPanelContext = cache(async (): Promise<PanelContext> => {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const supabase = await createClient();
  const [membershipsRes, propertiesRes] = await Promise.all([
    supabase
      .from("memberships")
      .select("org_id, property_id, role, organizations(name, kind)")
      .eq("user_id", user.id),
    supabase
      .from("properties")
      .select("id, name, slug, city, org_id, is_demo, currency")
      .order("name"),
  ]);

  const roles = (membershipsRes.data ?? []).flatMap((m) =>
    m.organizations
      ? [
          {
            orgId: m.org_id,
            propertyId: m.property_id,
            orgName: m.organizations.name,
            orgKind: m.organizations.kind,
            role: m.role,
          },
        ]
      : [],
  );

  const properties: PanelProperty[] = (propertiesRes.data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    slug: p.slug,
    city: p.city,
    orgId: p.org_id,
    isDemo: p.is_demo,
    currency: p.currency === "USD" ? "USD" : "ARS",
  }));

  const selectedId = (await cookies()).get(PROPERTY_COOKIE)?.value;
  const current =
    properties.find((p) => p.id === selectedId) ?? properties[0] ?? null;

  const agencyRoles = roles.filter((r) => r.orgKind === "agency");
  return {
    user,
    roles,
    isAgency: agencyRoles.length > 0,
    isAgencyAdmin: agencyRoles.some((r) => r.role === "agency_admin"),
    properties,
    current,
  };
});
