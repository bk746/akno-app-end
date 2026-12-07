import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";

export default defineConfig({
  plugins: [react(), svgr()],
  build: {
    rollupOptions: {
      external: ["@capgo/capacitor-native-biometric"],
    },
  },
  define: {
    "import.meta.env.VITE_VAPID_PUBLIC_KEY": JSON.stringify(
      process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || "",
    ),
  },
});