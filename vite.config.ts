import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";

export default defineConfig({
  plugins: [react(), svgr()],
  build: {
    rollupOptions: {
      external: ["@capgo/capacitor-native-biometric"],
      output: {
        // AD-74 · gros vendors dans des fichiers stables : ils restent en cache d'un déploiement à l'autre.
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (/[\/]node_modules[\/](react|react-dom|scheduler)[\/]/.test(id)) return "vendor-react";
          if (/[\/]node_modules[\/](motion|framer-motion|motion-dom|motion-utils)[\/]/.test(id)) return "vendor-motion";
          if (/[\/]node_modules[\/]@supabase[\/]/.test(id)) return "vendor-supabase";
          return undefined;
        },
      },
    },
  },
  define: {
    "import.meta.env.VITE_VAPID_PUBLIC_KEY": JSON.stringify(
      process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || "",
    ),
  },
});