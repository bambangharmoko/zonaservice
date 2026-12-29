import { isChunkLoadError, recoverFromChunkError } from "@/lib/chunkRecovery";

/**
 * Shared browser runtime bootstrap: chunk preload recovery + Workbox PWA service worker.
 */
export function setupAppRuntime(): void {
  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    void recoverFromChunkError(false);
  });

  window.addEventListener("unhandledrejection", (event) => {
    if (isChunkLoadError(event.reason)) {
      event.preventDefault();
      void recoverFromChunkError(false);
    }
  });

  if (!("serviceWorker" in navigator)) return;

  window.addEventListener("load", async () => {
    try {
      if (!import.meta.env.PROD) return;

      const { registerSW } = await import("virtual:pwa-register");
      let refreshing = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });

      const updateSW = registerSW({
        immediate: true,
        onRegisteredSW(swUrl, registration) {
          if (!registration) return;
          document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") {
              registration.update().catch(() => {});
            }
          });
          setInterval(() => {
            registration.update().catch((err) =>
              console.warn("[PWA] SW update check failed:", err)
            );
          }, 15 * 60 * 1000);
          console.info("[PWA] Service Worker terdaftar:", swUrl);
        },
        onOfflineReady() {
          console.info("[PWA] Aplikasi siap digunakan secara offline.");
        },
        onNeedRefresh() {
          console.info("[PWA] Versi baru tersedia. Memperbarui...");
          updateSW(true);
        },
        onRegisterError(error) {
          console.error("[PWA] Service worker gagal terdaftar:", error);
        },
      });
    } catch (err) {
      console.warn("[SW] Registrasi service worker gagal:", err);
    }
  });
}
