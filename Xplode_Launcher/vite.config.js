import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import path from "node:path";

const directory = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: path.resolve(directory, "../Xplode_Frontend/public"),
  envDir: directory,
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    fs: { allow: [path.resolve(directory, "..")] },
    // Cargo constantly creates and locks files here while compiling. Vite only
    // needs to watch the web UI; Tauri watches its own Rust sources.
    watch: { ignored: ["**/src-tauri/**"] },
  },
  clearScreen: false,
  build: { target: "es2021" },
});
