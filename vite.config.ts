import { cloudflare } from "@cloudflare/vite-plugin";
import contentCollections from "@content-collections/vite";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

// https://vite.dev/config/
export default defineConfig({
  server: {
    port: 3000,
  },
  plugins: [
    ...(process.env.NODE_ENV === "production"
      ? [cloudflare({ viteEnvironment: { name: "ssr" } })]
      : []),
    tailwindcss(),
    tsconfigPaths(),
    contentCollections(),
    tanstackStart(),
    viteReact(),
  ],
  assetsInclude: ["**/*.ttf"],
  optimizeDeps: {
    exclude: ['cloudflare:workers'],
  },
  ssr: {
    external: ['cloudflare:workers'],
  },
});
