
import { defineConfig } from "vite";

export default defineConfig({
  base: "/PDF_MASTER_PRO/",

  publicDir: "public",

  build: {
    outDir: "dist",
    assetsDir: "assets",
    emptyOutDir: true,

    rollupOptions: {
      output: {
        manualChunks: {
          pdf: ["pdfjs-dist"],
          cad: ["@cadview/core", "@cadview/dwg"]
        }
      }
    }
  },

  optimizeDeps: {
    include: ["pdfjs-dist"]
  }
});
