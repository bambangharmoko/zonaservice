/**
 * Deteksi apakah aplikasi berjalan dalam mode PWA terinstal (standalone / homescreen / TWA).
 */
export function isInstalledPWA(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const isStandaloneDisplay =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches;
    const isIosStandalone =
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    const isAndroidApp =
      typeof document !== "undefined" &&
      typeof document.referrer === "string" &&
      document.referrer.startsWith("android-app://");

    return Boolean(isStandaloneDisplay || isIosStandalone || isAndroidApp);
  } catch {
    return false;
  }
}

/**
 * Custom storage adapter untuk server Auth:
 * - Semua mode (PWA terinstal maupun browser biasa): gunakan localStorage agar sesi
 *   tetap tersimpan saat aplikasi/tab/browser ditutup lalu dibuka kembali.
 * - getItem: fallback ke sessionStorage lama untuk migrasi sesi yang masih aktif.
 * - removeItem: hapus dari kedua storage agar logout bersih.
 */
export const pwaAuthStorageAdapter = {
  getItem(key: string): string | null {
    if (typeof window === "undefined") return null;
    try {
      const current = window.localStorage.getItem(key);
      if (current !== null) return current;
    } catch {
      // Lanjut ke fallback sessionStorage
    }
    try {
      const legacy = window.sessionStorage.getItem(key);
      if (legacy !== null) {
        try {
          window.localStorage.setItem(key, legacy);
          window.sessionStorage.removeItem(key);
        } catch {
          // Biarkan sesi tetap terbaca dari sessionStorage jika kuota penuh
        }
        return legacy;
      }
    } catch {
      // ignore storage errors
    }
    return null;
  },
  setItem(key: string, value: string): void {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(key, value);
      window.sessionStorage.removeItem(key);
    } catch {
      // Abaikan error kuota / private browsing
    }
  },
  removeItem(key: string): void {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Abaikan error storage
    }
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Abaikan error storage
    }
  },
};
