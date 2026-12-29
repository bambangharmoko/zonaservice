import { describe, it, expect, beforeEach, vi } from "vitest";
import { isInstalledPWA, pwaAuthStorageAdapter } from "@/lib/pwaAuthStorage";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("PWA Persistent Auth Storage Adapter", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: createMemoryStorage(),
    });
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      value: createMemoryStorage(),
    });
    Object.defineProperty(window.navigator, "standalone", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, "referrer", {
      configurable: true,
      value: "",
    });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));
  });

  it("persists session token in localStorage in standard browser mode across close/reopen", () => {
    expect(isInstalledPWA()).toBe(false);

    pwaAuthStorageAdapter.setItem("sb-auth-token", "persistent-abc");
    expect(window.localStorage.getItem("sb-auth-token")).toBe("persistent-abc");
    expect(window.sessionStorage.getItem("sb-auth-token")).toBeNull();
    expect(pwaAuthStorageAdapter.getItem("sb-auth-token")).toBe("persistent-abc");
  });

  it("migrates legacy sessionStorage token into localStorage on read", () => {
    window.sessionStorage.setItem("sb-auth-token", "legacy-session");
    expect(pwaAuthStorageAdapter.getItem("sb-auth-token")).toBe("legacy-session");
    expect(window.localStorage.getItem("sb-auth-token")).toBe("legacy-session");
    expect(window.sessionStorage.getItem("sb-auth-token")).toBeNull();
  });

  it("stores session token in localStorage when running as installed standalone PWA", () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(display-mode: standalone)",
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));

    expect(isInstalledPWA()).toBe(true);

    pwaAuthStorageAdapter.setItem("sb-auth-token", "pwa-persistent-xyz");
    expect(window.localStorage.getItem("sb-auth-token")).toBe("pwa-persistent-xyz");
    expect(window.sessionStorage.getItem("sb-auth-token")).toBeNull();
    expect(pwaAuthStorageAdapter.getItem("sb-auth-token")).toBe("pwa-persistent-xyz");
  });

  it("detects iOS standalone and Android TWA referrers", () => {
    Object.defineProperty(window.navigator, "standalone", {
      configurable: true,
      value: true,
    });
    expect(isInstalledPWA()).toBe(true);

    Object.defineProperty(window.navigator, "standalone", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, "referrer", {
      configurable: true,
      value: "android-app://app.zonaservice.twa",
    });
    expect(isInstalledPWA()).toBe(true);
  });

  it("clears token from BOTH localStorage and sessionStorage on logout", () => {
    window.localStorage.setItem("sb-auth-token", "a");
    window.sessionStorage.setItem("sb-auth-token", "b");

    pwaAuthStorageAdapter.removeItem("sb-auth-token");

    expect(window.localStorage.getItem("sb-auth-token")).toBeNull();
    expect(window.sessionStorage.getItem("sb-auth-token")).toBeNull();
  });
});
