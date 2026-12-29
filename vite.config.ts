import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { VitePWA } from "vite-plugin-pwa";

// https://vitejs.dev/config/
const adminDevFallbackPlugin = {
  name: "zontra-admin-dev-fallback",
  configureServer(server: any) {
    server.middlewares.use((req: any, _res: any, next: any) => {
      if (req.method !== "GET") return next();
      const pathname = String(req.url || "/").split("?")[0];
      const isInternalOrProxy =
        pathname.startsWith("/@") ||
        pathname.startsWith("/api/") ||
        pathname.startsWith("/uploads/") ||
        pathname.startsWith("/ws") ||
        pathname.startsWith("/src/") ||
        pathname.startsWith("/node_modules/");
      if (!isInternalOrProxy && !path.extname(pathname)) {
        req.url = "/admin.html";
      }
      next();
    });
  },
};

export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
    proxy: {
      "/sitemap.xml": {
        target: process.env.VITE_API_URL || "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
  plugins: [
    react(),
    ...(mode === "admin" ? [adminDevFallbackPlugin] : []),
    VitePWA({
      // "injectManifest" = kita tulis SW sendiri (src/sw.ts),
      // Workbox hanya meng-inject daftar precache ke dalam SW tersebut.
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",

      // Jangan daftarkan SW di dev mode (mencegah cache stale saat development)
      devOptions: {
        enabled: false,
        type: "module",
      },

      // Manifest sudah ada di /public/manifest.json — cukup referensikan
      manifest: false,

      injectManifest: {
        // Glob patterns aset yang akan di-precache
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        // Jangan precache async chunks (tetap diambil network-first saat dibutuhkan)
        globIgnores: [
          "assets/async/*.js"
        ],
        // Rollup input untuk SW (TypeScript)
        rollupFormat: "es",
      },

      // SW akan di-output ke dist/sw.js
      outDir: "dist",

      // Menggunakan "prompt" agar Service Worker tidak melakukan window.location.reload() otomatis yang mengganggu user
      registerType: "prompt",
    }),
  ],
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        admin: path.resolve(__dirname, "admin.html"),
      },
      output: {
        chunkFileNames: (chunkInfo) => {
          // Masukkan halaman (dynamic entry) atau chunk async ke folder async (di-ignore oleh PWA precache)
          if (chunkInfo.isDynamicEntry || chunkInfo.name.includes("async")) {
            return "assets/async/[name]-[hash].js";
          }
          // Masukkan file vendor/core ke folder core agar ter-precache
          return "assets/core/[name]-[hash].js";
        },
        entryFileNames: "assets/core/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("lucide-react") || id.includes("recharts") || id.includes("html5-qrcode")) {
              return "async-vendor-heavy";
            }
            if (id.includes("date-fns") || id.includes("react-day-picker")) {
              return "async-vendor-date";
            }
            // Biarkan Vite menangani sisa node_modules secara otomatis
            // untuk menghindari Circular Dependency runtime yang menyebabkan Blank White Screen
          }
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
      "@radix-ui/react-tooltip",
    ],
  },
}));
