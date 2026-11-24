/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

// Tauri's dev server conventions: a fixed port the Rust shell can point at,
// and no screen clearing so Rust compiler output stays visible in the same terminal.
export default defineConfig({
  plugins: [solid()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    // WebView2 is evergreen Chromium; WKWebView tracks Safari. Safari 16 is the floor we accept.
    target: ["chrome110", "safari16"],
    sourcemap: true,
  },
  test: {
    // vite-plugin-solid defaults tests to jsdom. Our tests cover pure logic, so plain Node is
    // faster and needs no fake DOM. A future component test can opt in per file.
    environment: "node",
  },
});
