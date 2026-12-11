import type { NextConfig } from "next";

// Sin cacheComponents: el panel entero depende de la sesión del usuario y se arma en cada pedido.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
