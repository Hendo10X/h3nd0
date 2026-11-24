/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

export default defineConfig({
  plugins: [solid()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: ["chrome110", "safari16"],
    sourcemap: true,
  },
  test: {
    // vite-plugin-solid defaults to jsdom; these tests don't need a DOM.
    environment: "node",
  },
});
