// Builds the phone app (client 0007): the same React screens and core as the desktop window, served
// by the hub at /m/. Node modules the shared core imports are replaced by small browser versions
// (src/mobile/shims); npm run build:mobile writes out/mobile for huddle-hub publish-app.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const shim = (name: string) => resolve(import.meta.dirname, "src/mobile/shims", name);
const version = (JSON.parse(readFileSync(resolve(import.meta.dirname, "package.json"), "utf8")) as { version: string }).version;

export default defineConfig({
  root: "src/mobile",
  base: "/m/",
  publicDir: "public",
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: {
    alias: [
      { find: /^node:events$/, replacement: shim("events.ts") },
      { find: /^node:fs$/, replacement: shim("fs.ts") },
      { find: /^node:path$/, replacement: shim("path.ts") },
      { find: /^node:os$/, replacement: shim("os.ts") },
      { find: /^node:crypto$/, replacement: shim("crypto.ts") },
      { find: /^node:child_process$/, replacement: shim("child_process.ts") },
      { find: /^ws$/, replacement: shim("ws.ts") },
    ],
  },
  build: {
    outDir: resolve(import.meta.dirname, "out/mobile"),
    emptyOutDir: true,
    minify: true,
    target: "es2022",
  },
});
