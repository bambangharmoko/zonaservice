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
 * Custom storage adapter untuk Supabase Auth:
 * - Mode PWA Terinstal: gunakan localStorage (persisten lintas force-close / restart, hanya menyimpan kunci token sesi).
 * - Mode Browser Biasa: gunakan sessionStorage (sesi berakhir saat tab/browser ditutup).
 * - removeItem: hapus dari kedua storage agar logout bersih.
 */
export const pwaAuthStorageAdapter = {
  getItem(key: string): string | null {
    if (typeof window === "undefined") return null;
    try {
      const storage = isInstalledPWA() ? window.localStorage : window.sessionStorage;
      return storage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    if (typeof window === "undefined") return;
    try {
      const storage = isInstalledPWA() ? window.localStorage : window.sessionStorage;
      storage.setItem(key, value);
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
