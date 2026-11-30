
import { defineConfig } from "vite";

export default defineConfig({
  base: "/PDF_MASTER_PRO/",
  build: {
    outDir: "dist",
    assetsDir: "assets",
    emptyOutDir: true
  }
});
