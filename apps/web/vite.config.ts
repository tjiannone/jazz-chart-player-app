import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Writes sw.js beside the built page: service-worker.js with the list of built files and a
 * version made from their names (they are named for their contents, so a new build is a new version).
 */
function serviceWorker(): Plugin {
  return {
    name: "jcp-service-worker",
    apply: "build",
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((file) => !file.endsWith(".map") && file !== "index.html");
      const shell = ["./", "./index.html", ...built.map((file) => `./${file}`), "./manifest.webmanifest", "./icon.svg", "./icon-192.png", "./apple-touch-icon.png"];
      const version = createHash("sha256").update(shell.join("|")).digest("hex").slice(0, 12);
      const template = readFileSync(fileURLToPath(new URL("./service-worker.js", import.meta.url)), "utf8");
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: template.replace("__VERSION__", version).replace("__SHELL__", JSON.stringify(shell)),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  // Relative asset paths so the build also works when hosted under a sub-path (a claude.ai artifact, GitHub Pages).
  base: "./",
  server: {
    // Lets you open the dev server from your phone on the same Wi-Fi.
    host: true,
    proxy: { "/api": "http://localhost:8787" },
  },
});
