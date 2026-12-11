// Configura el login de fhos-dev por la API de Supabase: URL del sitio, direcciones
// permitidas para volver del link mágico y los emails del link (en castellano, con la marca).
// Las plantillas propias solo se pueden cargar con un SMTP propio (Resend con dominio verificado):
// mientras tanto se usa el email por defecto de Supabase. Pasá --plantillas cuando haya SMTP.
// Uso: node --env-file=.env.local scripts/supabase-auth-config.mjs [--plantillas] [url extra ...]
const ref = process.env.SUPABASE_DEV_PROJECT_REF;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const siteUrl = process.env.AUTH_SITE_URL || "https://full-house-os.vercel.app";

if (!ref || !token) {
  console.error(
    "Faltan SUPABASE_DEV_PROJECT_REF o SUPABASE_ACCESS_TOKEN en .env.local",
  );
  process.exit(1);
}

const conPlantillas = process.argv.includes("--plantillas");
const extras = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const permitidas = [
  "http://localhost:3000/**",
  "http://localhost:3001/**",
  "https://full-house-os.vercel.app/**",
  "https://*-full-house2.vercel.app/**",
  ...extras.map((u) => `${u.replace(/\/$/, "")}/**`),
];

const link = `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email`;
const email = (titulo, texto, boton) => `<!doctype html>
<html lang="es"><body style="margin:0;background:#f5f5f4;font-family:Inter,Arial,sans-serif;color:#0a0a0a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#0a0a0a;padding:20px 28px;color:#ffffff;font-family:Georgia,serif;font-size:20px">Full House <span style="color:#E8622A">OS</span></td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 12px;font-family:Georgia,serif;font-size:24px;font-weight:600">${titulo}</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:1.5">${texto}</p>
<p style="margin:0 0 24px"><a href="${link}" style="display:inline-block;background:#E8622A;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">${boton}</a></p>
<p style="margin:0;font-size:13px;color:#57534e;line-height:1.5">El link sirve una sola vez y vence en una hora. Si no pediste entrar, ignorá este email.</p>
</td></tr></table></td></tr></table></body></html>`;

const body = {
  site_url: siteUrl,
  uri_allow_list: permitidas.join(","),
};

const plantillas = {
  mailer_subjects_magic_link: "Tu link para entrar a Full House OS",
  mailer_templates_magic_link_content: email(
    "Entrá a Full House OS",
    "Tocá el botón para entrar. No hace falta contraseña.",
    "Entrar",
  ),
  mailer_subjects_confirmation: "Tu link para entrar a Full House OS",
  mailer_templates_confirmation_content: email(
    "Bienvenido a Full House OS",
    "Tocá el botón para confirmar tu email y entrar por primera vez.",
    "Confirmar y entrar",
  ),
};

if (conPlantillas) Object.assign(body, plantillas);

const res = await fetch(
  `https://api.supabase.com/v1/projects/${ref}/config/auth`,
  {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  },
);

if (!res.ok) {
  console.error(
    `Supabase respondió ${res.status}: ${(await res.text()).slice(0, 300)}`,
  );
  process.exit(1);
}
const config = await res.json();
console.log("Login configurado.");
console.log("URL del sitio:", config.site_url);
console.log("Direcciones permitidas:", config.uri_allow_list);
