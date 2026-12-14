import { describe, it, expect, beforeEach, vi } from "vitest";
import { isInstalledPWA, pwaAuthStorageAdapter } from "@/lib/pwaAuthStorage";

describe("PWA Persistent Auth Storage Adapter", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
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

  it("stores session token in sessionStorage in standard browser mode", () => {
    expect(isInstalledPWA()).toBe(false);

    pwaAuthStorageAdapter.setItem("sb-auth-token", "session-abc");
    expect(window.sessionStorage.getItem("sb-auth-token")).toBe("session-abc");
    expect(window.localStorage.getItem("sb-auth-token")).toBeNull();
    expect(pwaAuthStorageAdapter.getItem("sb-auth-token")).toBe("session-abc");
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
