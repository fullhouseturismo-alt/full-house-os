// Completa el email de la demo: contenido de la plantilla y de las campañas enviadas, un renglón por
// destinatario y el segmento "Parejas que vinieron en verano". Se puede correr de nuevo sin duplicar.
// Uso: node --env-file=.env.local scripts/demo-email.mjs
// Solo toca la demo: si el alojamiento no está marcado como demostración, corta.
import { createClient } from "@supabase/supabase-js";

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
  { auth: { persistSession: false } },
);
const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const p = must(
  await db
    .from("properties")
    .select("id, org_id, is_demo")
    .eq("slug", "complejo-sierras-demo")
    .single(),
);
if (!p.is_demo) throw new Error("El alojamiento no es de demostración");
const photos = new Map(
  must(
    await db.from("unit_types").select("name, photos").eq("property_id", p.id),
  ).map((u) => [u.name, u.photos[0] ?? ""]),
);

const email = ({ unit, title, text, offer, message }) => [
  { type: "image", path: photos.get(unit) ?? "", alt: unit },
  { type: "heading", text: title },
  { type: "text", text: `Hola {{nombre}},\n\n${text}` },
  ...(offer ? [{ type: "offer", ...offer }] : []),
  { type: "button", label: "Ver fechas y precios", url: "" },
  { type: "whatsapp", label: "Escribinos por WhatsApp", message },
];

const CONTENT = {
  "Vacaciones de invierno en las sierras": email({
    unit: "Cabaña Arroyo",
    title: "El hogar a leña ya está prendido",
    text: "En julio las sierras se ponen frías y la cabaña se disfruta más que nunca. Te dejamos leña cortada, frazadas de más y el deck sobre el arroyo para el mate de la mañana.",
    message:
      "Hola, vi el email de las vacaciones de invierno y quería consultar.",
  }),
  "Fin de semana largo de octubre": email({
    unit: "Cabaña Familiar",
    title: "Tres días con la Fiesta de la Cerveza a 2 km",
    text: "El fin de semana largo de octubre Villa General Belgrano está de fiesta. Dejás el auto en la cabaña y vas y volvés caminando al centro.",
    message: "Hola, quería consultar por el fin de semana largo de octubre.",
  }),
  "Reservá tu verano": email({
    unit: "Cabaña Grande",
    title: "Enero en las sierras, con parrilla y quincho",
    text: "Este verano armamos todo para que llegues y no tengas que pensar en nada: parrilla propia, sombra y el arroyo cerca.",
    offer: {
      title: "Verano sin apuro",
      text: "Reservando directo, la salida es más tarde y sin cargo.",
      includes: ["Salida tardía hasta las 14", "Parrilla propia"],
    },
    message: "Hola, vi el email del verano y quería consultar por enero.",
  }),
};
for (const [name, blocks] of Object.entries(CONTENT))
  must(
    await db
      .from("email_campaigns")
      .update({ content: { blocks }, is_demo: true })
      .eq("property_id", p.id)
      .eq("name", name)
      .eq("status", "sent"),
  );
must(
  await db
    .from("email_templates")
    .update({ blocks: CONTENT["Reservá tu verano"] })
    .eq("property_id", p.id)
    .eq("name", "Base con foto grande"),
);

const couples = "Parejas que vinieron en verano";
const existing = must(
  await db
    .from("segments")
    .select("id")
    .eq("property_id", p.id)
    .eq("name", couples),
);
if (!existing.length)
  must(
    await db.from("segments").insert({
      org_id: p.org_id,
      property_id: p.id,
      name: couples,
      definition: {
        reglas: [
          { campo: "party", valor: "couple" },
          { campo: "season", valor: "summer" },
        ],
      },
    }),
  );

// Un renglón por destinatario a partir de los eventos que carga el seed.
const campaigns = must(
  await db
    .from("email_campaigns")
    .select("id, org_id, property_id")
    .eq("property_id", p.id)
    .in("name", Object.keys(CONTENT)),
);
let rows = 0;
for (const c of campaigns) {
  const { count, error } = await db
    .from("email_sends")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", c.id);
  if (error) throw error;
  if (count) continue;
  const byGuest = new Map();
  for (let from = 0; ; from += 1000) {
    const page = must(
      await db
        .from("email_events")
        .select("id, guest_id, kind, at")
        .eq("campaign_id", c.id)
        .not("guest_id", "is", null)
        .order("id")
        .range(from, from + 999),
    );
    for (const e of page) {
      const s = byGuest.get(e.guest_id) ?? { created_at: e.at };
      if (!s[`${e.kind}_at`] || e.at < s[`${e.kind}_at`])
        s[`${e.kind}_at`] = e.at;
      byGuest.set(e.guest_id, s);
    }
    if (page.length < 1000) break;
  }
  const sends = [...byGuest].map(([guest, s]) => ({
    org_id: c.org_id,
    property_id: c.property_id,
    campaign_id: c.id,
    guest_id: guest,
    recipient_key: guest,
    status: "sent",
    sent_at: s.sent_at ?? null,
    delivered_at: s.delivered_at ?? null,
    opened_at: s.opened_at ?? null,
    clicked_at: s.clicked_at ?? null,
    bounced_at: s.bounced_at ?? null,
    complained_at: s.complained_at ?? null,
    unsubscribed_at: s.unsubscribed_at ?? null,
    created_at: s.created_at,
  }));
  const saved = must(
    await db.from("email_sends").insert(sends).select("id, guest_id"),
  );
  for (const s of saved)
    must(
      await db
        .from("email_events")
        .update({ send_id: s.id })
        .eq("campaign_id", c.id)
        .eq("guest_id", s.guest_id),
    );
  must(
    await db
      .from("email_campaigns")
      .update({ audience_size: saved.length })
      .eq("id", c.id),
  );
  rows += saved.length;
}
console.log(`Email de la demo listo. Destinatarios creados: ${rows}.`);
