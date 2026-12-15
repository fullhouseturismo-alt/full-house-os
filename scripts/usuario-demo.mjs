// Suma una persona al equipo del alojamiento de demostración, para probar cómo ve el panel cada rol.
// Uso: node --env-file=.env.local scripts/usuario-demo.mjs <email> <rol>
// Solo toca la demo: si el alojamiento no está marcado como demostración, corta.
import { createClient } from "@supabase/supabase-js";

const ROLES = { limpieza: "housekeeping", mantenimiento: "maintenance", recepcion: "reception", encargado: "manager" };
const [email, label] = process.argv.slice(2);
const role = ROLES[label];
if (!email?.includes("@") || !role) {
  console.error(`Uso: node --env-file=.env.local scripts/usuario-demo.mjs <email> <${Object.keys(ROLES).join("|")}>`);
  process.exit(1);
}
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const stop = (m) => {
  console.error(m);
  process.exit(1);
};

const { data: p, error } = await db.from("properties").select("id, org_id, is_demo").eq("name", "Complejo Sierras Demo").single();
if (error || !p.is_demo) stop("No encontré el alojamiento de demostración.");

const { data: profile } = await db.from("profiles").select("user_id").ilike("email", email).maybeSingle();
let userId = profile?.user_id;
if (!userId) {
  const { data, error: e } = await db.auth.admin.createUser({ email, email_confirm: true });
  if (e) stop(`No se pudo crear el usuario: ${e.message}`);
  userId = data.user.id;
}
const { data: agency } = await db.from("memberships").select("id").eq("user_id", userId).in("role", ["agency_admin", "agency_analyst"]).limit(1);
if (agency?.length) stop("Ese email ya es de Full House y vería todo igual. Usá otro, por ejemplo tuemail+limpieza@gmail.com.");
await db.from("memberships").delete().eq("user_id", userId).eq("org_id", p.org_id);
const { error: e } = await db.from("memberships").insert({ user_id: userId, org_id: p.org_id, property_id: p.id, role });
if (e) stop(`No se pudo dar el rol: ${e.message}`);
console.log(`Listo. ${email} entra a la demo como ${label}. Pedí el link de entrada con ese email.`);
