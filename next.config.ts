import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

// Sin cacheComponents: el panel entero depende de la sesión del usuario y se arma en cada pedido.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Solo al compilar para las pruebas de pantalla en la compu (E2E_BUILT=1): los tipos ya los revisa
  // `npm run check` y repetirlos acá la deja sin memoria. Vercel los revisa siempre.
  typescript: { ignoreBuildErrors: process.env.E2E_BUILT === "1" },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        // La dirección del conserje es una llave: nunca viaja a otros sitios.
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains",
        },
        {
          key: "Permissions-Policy",
          value: "camera=(self), microphone=(self), geolocation=(), payment=()",
        },
      ],
    },
    {
      // Solo la web de reservas (/r/) se puede mostrar adentro de la web del hotel.
      source: "/:path((?!r/).*)",
      headers: [
        {
          key: "Content-Security-Policy",
          value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
        },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
      ],
    },
    {
      source: "/g/:path*",
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    },
  ],
  // Audios simulados desde la bandeja. Vercel corta los pedidos en 4,5 MB.
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
    // Un solo proceso al compilar para las pruebas locales: con varios, la compu se queda sin memoria.
    ...(process.env.E2E_BUILT === "1" ? { cpus: 1 } : {}),
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withSentryConfig(nextConfig, {
  org: "full-house-wu",
  project: "javascript-nextjs",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  // Mapas de código fuente solo si hay token (en Vercel); en local no hacen falta.
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
});
