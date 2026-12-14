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

// ── Bypass WebSocket / Supabase Realtime completely in PWA Service Worker ──
self.addEventListener("fetch", (event: FetchEvent) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.headers.get("upgrade")?.toLowerCase() === "websocket" ||
    url.protocol === "ws:" ||
    url.protocol === "wss:" ||
    url.pathname.includes("/realtime/")
  ) {
    // Let the browser handle WebSocket handshakes and Realtime traffic directly without SW interception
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
  networkTimeoutSeconds: 4,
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
      return precached || Response.error();
    },
    {
      // Jangan intercept service worker, endpoint realtime, atau file aset statis
      denylist: [
        /\/firebase-messaging-sw\.js/,
        /\/staff-notifications-sw\.js/,
        /\/realtime\//,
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

// 3. Supabase Storage (gambar/foto unit) — CacheFirst, expire 7 hari
registerRoute(
  ({ url }) =>
    url.hostname.includes("supabase.co") &&
    (url.pathname.includes("/storage/") || url.pathname.includes("/object/")),
  new CacheFirst({
    cacheName: "supabase-storage",
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxAgeSeconds: 60 * 60 * 24 * 7, maxEntries: 200 }),
    ],
  })
);

// 4. Supabase REST API — NetworkFirst (data real-time), fallback ke cache (selalu bypass auth & realtime/ws)
registerRoute(
  ({ url, request }) =>
    request.method === "GET" &&
    url.hostname.includes("supabase.co") &&
    url.pathname.includes("/rest/") &&
    !url.pathname.includes("/auth/") &&
    !url.pathname.includes("/realtime/"),
  new NetworkFirst({
    cacheName: "supabase-api",
    networkTimeoutSeconds: 10,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxAgeSeconds: 60 * 5, maxEntries: 100 }),
    ],
  })
);

// 5. Firebase / GStatic assets (compat scripts)
registerRoute(
  ({ url }) =>
    url.hostname === "www.gstatic.com" ||
    url.hostname === "firebaseinstallations.googleapis.com",
  new StaleWhileRevalidate({
    cacheName: "firebase-assets",
    plugins: [new CacheableResponsePlugin({ statuses: [0, 200] })],
  })
);

// 6. Dynamic Assets (JS/CSS dari Code Splitting) — NetworkFirst agar chunk baru selalu diambil & tidak mismatched
registerRoute(
  ({ request, url }) =>
    request.destination === "script" ||
    request.destination === "style" ||
    url.pathname.endsWith(".js") ||
    url.pathname.endsWith(".css"),
  new NetworkFirst({
    cacheName: "dynamic-assets",
    networkTimeoutSeconds: 5,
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

// Global set untuk melacak pesan push (deduplikasi khusus untuk iOS)
const processedPushMessages = new Set<string>();

// ── Push Notification Handler ──────────────────────────────────────────────
// SW utama (Workbox) juga meng-handle push event sebagai fallback
// untuk kasus di mana firebase-messaging-sw.js tidak terdaftar sebagai SW aktif.
// Firebase SDK akan otomatis memilih SW yang terdaftar dengan scope "/" saat
// getToken() dipanggil tanpa serviceWorkerRegistration eksplisit.
self.addEventListener("push", (event: PushEvent) => {
  // Firebase SDK biasanya menangani push event melalui onBackgroundMessage.
  // Handler ini adalah fallback untuk payload yang tidak ditangani Firebase.
  if (!event.data) return;

  const payloadStr = event.data.text();
  
  // Deduplikasi sederhana berdasarkan payload exact string (menyelesaikan bug FCM ganda iOS)
  if (processedPushMessages.has(payloadStr)) {
    console.log("[SW] Push event duplicate diabaikan.");
    return;
  }
  processedPushMessages.add(payloadStr);
  if (processedPushMessages.size > 50) {
    const firstKey = processedPushMessages.keys().next().value;
    if (firstKey) processedPushMessages.delete(firstKey);
  }

  let payload: Record<string, any> = {};
  try {
    payload = JSON.parse(payloadStr);
  } catch {
    // Payload bukan JSON — abaikan
    return;
  }

  // Kita harus selalu memanggil showNotification karena jika tidak, 
  // browser akan menampilkan peringatan "The site has been updated in the background".
  const notification = payload.notification || {};
  const data = payload.data || {};

  const title = notification.title || data.title || "Zona Service";
  const body = notification.body || data.body || "";
  const icon = notification.icon || "/icon-192.png";
  const badge = notification.badge || "/icon-192.png";
  
  // Tag unik per event agar update berurutan tidak saling menimpa secara diam-diam
  const tag =
    data.tag ||
    (data.order_id
      ? `zs-order-${data.order_id}-${data.event_type || data.status || "upd"}`
      : data.ticket_number
      ? `zs-ticket-${data.ticket_number}-${data.status || "upd"}`
      : `zs-push-${Date.now()}`);

  // Tentukan URL target berdasarkan konteks notifikasi
  const targetUrl =
    data.url ||
    (data.order_id
      ? `/dashboard/orders/${data.ticket_number || data.order_id}`
      : data.ticket_number
        ? `/track/${encodeURIComponent(data.ticket_number)}`
        : "/");

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      badge,
      vibrate: [200, 100, 200],
      tag,
      renotify: true,
      data: { ...data, url: targetUrl },
      requireInteraction: true,
    } as any)
  );
});

// ── Notification Click Handler ─────────────────────────────────────────────
self.addEventListener("notificationclick", (event: NotificationEvent) => {
  event.notification.close();

  // Ambil URL dari data notifikasi (sudah di-set oleh edge function atau push handler)
  const explicitUrl = event.notification.data?.url;
  const orderId = event.notification.data?.order_id;
  const ticketNumber = event.notification.data?.ticket_number;

  // Prioritas URL:
  // 1. URL eksplisit dari payload data.url
  // 2. Dashboard order jika ada order_id (notifikasi staff)
  // 3. Tracking page jika ada ticket_number (notifikasi pelanggan)
  // 4. Halaman utama sebagai fallback
  const targetPath =
    explicitUrl ||
    (orderId && ticketNumber
      ? `/dashboard/orders/${ticketNumber}`
      : ticketNumber
        ? `/track/${encodeURIComponent(ticketNumber)}`
        : "/");

  const absoluteUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (clientList) => {
        // 1. Cari tab yang sudah membuka URL target persis
        for (const client of clientList) {
          if (client.url === absoluteUrl && "focus" in client) {
            return (client as WindowClient).focus();
          }
        }
        // 2. Cari tab dengan origin sama -> fokuskan & kirim pesan navigasi SPA + fallback navigate()
        for (const client of clientList) {
          try {
            if (new URL(client.url).origin === self.location.origin) {
              const winClient = client as WindowClient;
              try {
                winClient.postMessage({ type: "NOTIFICATION_CLICK", url: targetPath });
                if ("focus" in winClient) return await winClient.focus();
              } catch {
                if ("navigate" in winClient) {
                  const navigated = await winClient.navigate(absoluteUrl);
                  return navigated?.focus();
                }
              }
            }
          } catch {
            // fallback ke client berikutnya
          }
        }
        // 3. Buka jendela baru
        return self.clients.openWindow(absoluteUrl);
      })
  );
});
