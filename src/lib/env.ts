// Variables de entorno validadas con zod. Las públicas se leen en el navegador;
// las del servidor solo en código de servidor (serverEnv()).
import { z } from "zod";

const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

// Next.js reemplaza process.env.NEXT_PUBLIC_* en tiempo de compilación solo si se leen por nombre.
export const publicEnv = publicSchema.parse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});

const serverSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(1),
  AGENCY_ADMIN_EMAILS: z.string().default(""),
});

export function serverEnv() {
  return serverSchema.parse(process.env);
}

/** Lista de emails que entran como administradores de Full House. */
export function agencyAdminEmails(raw: string): string[] {
  return raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 0);
}
