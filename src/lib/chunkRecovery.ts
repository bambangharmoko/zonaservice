import { lazy, ComponentType } from "react";

const CHUNK_RELOAD_TS_KEY = "zs_chunk_reload_at";
const CHUNK_RELOAD_COOLDOWN_MS = 15000;

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const errObj = error as { name?: string; message?: string; toString?: () => string };
  const name = (errObj.name || "").toLowerCase();
  const msg = ((errObj.message || errObj.toString?.() || "") + "").toLowerCase();

  return (
    name === "chunkloaderror" ||
    msg.includes("failed to fetch dynamically imported module") ||
    msg.includes("importing a module script failed") ||
    msg.includes("error loading dynamically imported module") ||
    msg.includes("unable to preload css") ||
    msg.includes("loading chunk") ||
    msg.includes("loading css chunk")
  );
}

/**
 * Deletes Cache Storage entries and unregisters Service Workers
 * so stale PWA HTML/chunk manifests cannot trap the app in a reload loop.
 * IMPORTANT: Never call localStorage.clear() here so installed PWA auth session tokens remain intact.
 */
export async function clearAppCachesAndServiceWorkers(): Promise<void> {
  try {
    sessionStorage.removeItem("chunk_failed_reload");
  } catch {
    // ignore storage errors
  }

  if (typeof window !== "undefined" && "caches" in window) {
    try {
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.map((name) => caches.delete(name)));
    } catch (err) {
      console.warn("[CacheRecovery] Failed to clear Cache Storage:", err);
    }
  }

  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister()));
    } catch (err) {
      console.warn("[CacheRecovery] Failed to unregister Service Workers:", err);
    }
  }
}

/**
 * Triggers a clean cache-cleared reload once per cooldown window
 * to recover from stale PWA/Vite chunks without infinite reload loops.
 */
export async function recoverFromChunkError(forceManual = false): Promise<boolean> {
  if (typeof window === "undefined") return false;

  try {
    const lastReloadAt = Number(sessionStorage.getItem(CHUNK_RELOAD_TS_KEY) || "0");
    const now = Date.now();

    if (!forceManual && lastReloadAt > 0 && now - lastReloadAt < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }

    sessionStorage.setItem(CHUNK_RELOAD_TS_KEY, String(now));
  } catch {
    // proceed even if sessionStorage is unavailable
  }

  await clearAppCachesAndServiceWorkers();

  // Force a fresh network fetch of index.html
  try {
    (window.location as unknown as { reload: (forceGet?: boolean) => void }).reload(true);
  } catch {
    window.location.reload();
  }
  return true;
}

/**
 * Wraps React.lazy imports to retry once cleanly and auto-recover from stale chunks.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await factory();
    } catch (firstErr) {
      if (isChunkLoadError(firstErr)) {
        try {
          // One clean retry before triggering cache-cleared reload
          return await factory();
        } catch (retryErr) {
          if (isChunkLoadError(retryErr)) {
            const triggered = await recoverFromChunkError(false);
            if (triggered) {
              // Suspend render while browser reloads cleanly
              return await new Promise<{ default: T }>(() => {});
            }
          }
          throw retryErr;
        }
      }
      throw firstErr;
    }
  });
}
