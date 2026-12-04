import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  server: {
    port: 3000,
    strictPort: true,
    watch: {
      // Rust and C++ build outputs change rapidly and can contain locked executables on Windows.
      ignored: ["**/src-tauri/target/**", "**/native/build/**"]
    }
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    target: "es2022",
    minify: "esbuild",
    sourcemap: false
  }
});
