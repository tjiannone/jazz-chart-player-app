import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    // Lets you open the dev server from your phone on the same Wi-Fi.
    host: true,
    proxy: { "/api": "http://localhost:8787" },
  },
});
