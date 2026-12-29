// Builds the desktop app (client 0004): main and preload as CommonJS (the sandboxed preload must
// be; the main process keeps __dirname), the window with React. The protocol package is ESM-only,
// so it's bundled into main instead of required at runtime.
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

export default defineConfig({
  main: {
    build: {
      externalizeDeps: { exclude: ["@huddle/protocol", "zod"] },
      rollupOptions: { input: resolve("src/main/index.ts"), output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      rollupOptions: { input: resolve("src/preload/index.ts"), output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
  renderer: {
    root: "src/renderer",
    plugins: [react()],
    build: { minify: true, rollupOptions: { input: resolve("src/renderer/index.html") } },
  },
});
