import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Relative asset paths so the build also works when hosted under a sub-path (e.g. a claude.ai artifact).
  base: "./",
  server: {
    // Lets you open the dev server from your phone on the same Wi-Fi.
    host: true,
    proxy: { "/api": "http://localhost:8787" },
  },
});
