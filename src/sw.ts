/// <reference lib="webworker" />
import {
  cleanupOutdatedCaches,
  matchPrecache,
  precacheAndRoute,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import {
  CacheFirst,
  NetworkFirst,
  StaleWhileRevalidate,
} from "workbox-strategies";
import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { ExpirationPlugin } from "workbox-expiration";
import type { WorkboxPlugin } from "workbox-core";

declare const self: ServiceWorkerGlobalScope;

// ── Precache semua aset yang di-build Vite ──────────────────────────────────
// Workbox akan mengisi array ini saat build
precacheAndRoute(self.__WB_MANIFEST);

// Hapus cache aset versi lama saja (tidak menyentuh token sesi login di localStorage klien)
cleanupOutdatedCaches();

// ── Bypass WebSocket / server API & Realtime completely in PWA Service Worker ──
self.addEventListener("fetch", (event: FetchEvent) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.headers.get("upgrade")?.toLowerCase() === "websocket" ||
    url.protocol === "ws:" ||
    url.protocol === "wss:" ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/ws")
  ) {
    // Let the browser handle API calls, Auth, Edge Functions, and WebSocket handshakes directly without SW interception
    return;
  }
});

// Prevent HTML SPA fallback pages (e.g. missing old chunk 200/404 text/html) from being cached as JS/CSS
const rejectHtmlResponsePlugin: WorkboxPlugin = {
  cacheWillUpdate: async ({ response }) => {
    if (!response || response.status !== 200) return null;
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("text/html")) {
      return null;
    }
    return response;
  },
};

// ── Navigation fallback (SPA routing) ──────────────────────────────────────
// Gunakan NetworkFirst untuk dokumen HTML agar PWA selalu mendapat index.html terbaru (chunk hash valid),
// dan fallback ke precache /index.html HANYA saat offline/jaringan gagal.
const navigationNetworkFirst = new NetworkFirst({
  cacheName: "html-navigation-cache",
  networkTimeoutSeconds: 3,
  plugins: [
    new CacheableResponsePlugin({ statuses: [200] }),
    new ExpirationPlugin({ maxAgeSeconds: 60 * 60 * 24, maxEntries: 10 }),
  ],
});

registerRoute(
  new NavigationRoute(
    async (options) => {
      try {
        const response = await navigationNetworkFirst.handle(options);
        if (response) return response;
      } catch {
        // Fallback offline di bawah
      }
      const precached = await matchPrecache("/index.html");
      if (precached) return precached;
      const offlinePage = await matchPrecache("/offline.html");
      return offlinePage || Response.error();
    },
    {
      // Jangan intercept endpoint API, WebSocket, atau file aset statis
      denylist: [
        /\/api\//,
        /\/ws/,
        /\/assets\//,
      ],
    }
  )
);

// ── Runtime Caching ────────────────────────────────────────────────────────

// 1. Google Fonts stylesheet
registerRoute(
  ({ url }) => url.origin === "https://fonts.googleapis.com",
  new StaleWhileRevalidate({
    cacheName: "google-fonts-stylesheets",
    plugins: [new CacheableResponsePlugin({ statuses: [0, 200] })],
  })
);

// 2. Google Fonts file (woff2, dll.)
registerRoute(
  ({ url }) => url.origin === "https://fonts.gstatic.com",
  new CacheFirst({
    cacheName: "google-fonts-webfonts",
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxAgeSeconds: 60 * 60 * 24 * 365, maxEntries: 30 }),
    ],
  })
);

// 3. Local uploads (unit photos & ad banners) — CacheFirst, expire 7 hari
registerRoute(
  ({ url }) => url.pathname.startsWith("/uploads/"),
  new CacheFirst({
    cacheName: "zontra-uploads",
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxAgeSeconds: 60 * 60 * 24 * 7, maxEntries: 200 }),
    ],
  })
);

// 5. Dynamic Assets (JS/CSS dari Code Splitting) — NetworkFirst agar chunk baru selalu diambil & tidak mismatched
registerRoute(
  ({ request, url }) =>
    request.destination === "script" ||
    request.destination === "style" ||
    url.pathname.endsWith(".js") ||
    url.pathname.endsWith(".css"),
  new NetworkFirst({
    cacheName: "dynamic-assets",
    networkTimeoutSeconds: 3,
    plugins: [
      rejectHtmlResponsePlugin,
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxAgeSeconds: 60 * 60 * 24 * 7, maxEntries: 100 }),
    ],
  })
);

// ── Install & Activate ─────────────────────────────────────────────────────
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
