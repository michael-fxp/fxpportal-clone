import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()], root: "preview", server: { host: "127.0.0.1", port: 4173, strictPort: false },
  build: { rollupOptions: { input: { main: new URL("./preview/index.html", import.meta.url).pathname, dashboard: new URL("./preview/dashboard.html", import.meta.url).pathname } } },
  // Only the bare package name maps to the source; a subpath (for example "@fxp/design-system/pdf") resolves through the package's exports.
  resolve: { alias: [{ find: /^@fxp\/design-system$/, replacement: new URL("./src/index.ts", import.meta.url).pathname }] },
});
