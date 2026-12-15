// Deja la web de reservas de la demo publicada, con ilustraciones propias en lugar de fotos.
// Uso: node --env-file=.env.local scripts/demo-web-reservas.mjs
// Solo toca la demo: si el alojamiento no está marcado como demostración, corta.
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import sharp from "sharp";

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
  { auth: { persistSession: false } },
);
const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

/** Cabaña con sierras de fondo: cambia la luz, el color de la madera y el largo. */
function scene({ sky, sun, hills, wood, roof, width, water }) {
  const x = 450 - width / 2;
  const windows = Math.max(1, Math.round(width / 190));
  const win = Array.from({ length: windows }, (_, i) => {
    const wx = x + 34 + i * ((width - 130) / windows);
    return `<rect x="${wx}" y="372" width="62" height="62" rx="4" fill="#ffd98a"/><path d="M${wx + 31} 372v62M${wx} 403h62" stroke="${roof}" stroke-width="5"/>`;
  }).join("");
  const pine = (px, py, k) =>
    `<g transform="translate(${px} ${py}) scale(${k})" fill="#24463a"><path d="M0-150 46-70H-46Z"/><path d="M0-105 60-10H-60Z"/><path d="M0-55 74 55H-74Z"/><rect x="-9" y="55" width="18" height="34" fill="#4b3425"/></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">
  <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
  <rect width="900" height="600" fill="url(#s)"/><circle cx="${sun[0]}" cy="${sun[1]}" r="44" fill="${sun[2]}"/>
  <path d="M0 330Q150 190 310 290T620 250T900 310V600H0Z" fill="${hills[0]}"/>
  <path d="M0 400Q220 290 450 372T900 350V600H0Z" fill="${hills[1]}"/><path d="M0 470Q300 420 900 460V600H0Z" fill="${hills[2]}"/>
  ${pine(90, 410, 1)}${pine(805, 400, 1.15)}${pine(170, 440, 0.7)}${pine(725, 432, 0.65)}
  <rect x="${x + width - 92}" y="225" width="34" height="80" fill="#6d6259"/>
  <rect x="${x}" y="338" width="${width}" height="142" fill="${wood}"/>
  ${[366, 394, 422, 450].map((y) => `<path d="M${x} ${y}h${width}" stroke="#00000022" stroke-width="3"/>`).join("")}
  <path d="M${x - 34} 344 450 ${width > 420 ? 212 : 232} ${x + width + 34} 344Z" fill="${roof}"/>${win}
  <rect x="${x + width - 82}" y="384" width="50" height="96" rx="3" fill="${roof}"/>
  <rect x="${x - 46}" y="478" width="${width + 92}" height="15" fill="#8a6543"/>
  ${water ? '<path d="M0 548Q220 520 450 545T900 535V600H0Z" fill="#6aa3b5"/><path d="M60 572q60-12 120 0M420 578q70-12 140 0M690 566q60-10 110 0" stroke="#ffffff99" stroke-width="4" fill="none"/>' : ""}
</svg>`;
}

const SCENES = {
  "Cabaña Arroyo": {
    sky: ["#f2c79b", "#fbe9d2"],
    sun: [680, 190, "#fff2cf"],
    hills: ["#b58a6e", "#7f8f64", "#5f7a4d"],
    wood: "#a9713f",
    roof: "#57301f",
    width: 320,
    water: true,
  },
  "Cabaña Familiar": {
    sky: ["#9fcbe0", "#e6f2f3"],
    sun: [200, 130, "#fff6d8"],
    hills: ["#8ba6a6", "#6f9468", "#557c48"],
    wood: "#bd8650",
    roof: "#3c4b45",
    width: 430,
    water: false,
  },
  "Cabaña Grande": {
    sky: ["#2d3f5f", "#c98f7a"],
    sun: [640, 130, "#f7ead1"],
    hills: ["#57546b", "#4a5f52", "#3a4f3c"],
    wood: "#8f5f38",
    roof: "#2e2320",
    width: 560,
    water: false,
  },
};

const p = must(
  await db
    .from("properties")
    .select("id, is_demo, settings")
    .eq("slug", "complejo-sierras-demo")
    .single(),
);
if (!p.is_demo) throw new Error("Ese alojamiento no es la demo.");
const types = must(
  await db
    .from("unit_types")
    .select("id, name, photos")
    .eq("property_id", p.id),
);
const storage = db.storage.from("property-photos");
for (const t of types) {
  const s = SCENES[t.name];
  if (!s || t.photos.length) continue;
  const path = `${p.id}/demo-${t.id}.webp`;
  const image = await sharp(Buffer.from(scene(s)))
    .webp({ quality: 82 })
    .toBuffer();
  must(
    await storage.upload(path, image, {
      contentType: "image/webp",
      cacheControl: "31536000",
      upsert: true,
    }),
  );
  must(
    await db
      .from("unit_types")
      .update({ photos: [path] })
      .eq("id", t.id)
      .select("id"),
  );
  console.log(
    `${t.name}: ilustración cargada (${Math.round(image.length / 1024)} KB)`,
  );
}
const current = p.settings.booking_engine ?? {};
must(
  await db
    .from("properties")
    .update({
      settings: {
        ...p.settings,
        booking_engine: {
          color: "#1f4d3a",
          tagline:
            "Cabañas con parrilla propia y vista a las sierras, a 2 km del centro.",
          benefit: "salida tardía hasta las 14, sin cargo",
          whatsapp: "+5493515550000",
          ...current,
          translations: {
            ...JSON.parse(
              readFileSync(
                new URL("../supabase/seed/traducciones-web.json", import.meta.url),
                "utf8",
              ),
            ),
            ...current.translations,
          },
          enabled: true,
        },
      },
    })
    .eq("id", p.id)
    .select("id"),
);
console.log("Web de reservas de la demo publicada en /r/complejo-sierras-demo");
