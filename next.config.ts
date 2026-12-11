import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

// Sin cacheComponents: el panel entero depende de la sesión del usuario y se arma en cada pedido.
const nextConfig: NextConfig = {
  // Audios simulados desde la bandeja. Vercel corta los pedidos en 4,5 MB.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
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
