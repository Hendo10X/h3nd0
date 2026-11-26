/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import solid from "vite-plugin-solid";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "TAURI_ENV_");
  return {
    plugins: [solid()],
    clearScreen: false,
    server: {
      port: 1420,
      strictPort: true,
    },
    envPrefix: ["VITE_", "TAURI_ENV_"],
    build: {
      target: ["chrome110", "safari16"],
      // Tauri embeds dist/ in the binary; maps only in debug builds.
      sourcemap: !env.TAURI_ENV_PLATFORM || env.TAURI_ENV_DEBUG === "true",
    },
    test: {
      // vite-plugin-solid defaults to jsdom; these tests don't need a DOM.
      environment: "node",
    },
  };
});
