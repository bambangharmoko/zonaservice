import { useCallback, useEffect, useRef, useState } from "react";
import { Download, X, Share, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppLogo } from "./AppLogo";

// ── Helpers ──────────────────────────────────────────────────────────────────

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt(): Promise<void>;
}

const DISMISS_KEY = "pwa-install-dismissed-at";
const DISMISS_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari

function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isInStandaloneMode() {
  return (
    ("standalone" in navigator && (navigator as { standalone?: boolean }).standalone === true) ||
    window.matchMedia("(display-mode: standalone)").matches
  );
}

function wasDismissedRecently(): boolean {
  const raw = localStorage.getItem(DISMISS_KEY);
  if (!raw) return false;
  return Date.now() - Number(raw) < DISMISS_DURATION_MS;
}

function markDismissed() {
  localStorage.setItem(DISMISS_KEY, String(Date.now()));
}

// ── Komponen Utama ──────────────────────────────────────────────────────────

export function PWAInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showBanner, setShowBanner] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [installing, setInstalling] = useState(false);
  const listenerRef = useRef(false);

  // ── Android / Desktop: tangkap beforeinstallprompt ─────────────────────
  useEffect(() => {
    if (isInStandaloneMode() || wasDismissedRecently()) return;
    if (listenerRef.current) return;
    listenerRef.current = true;

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setShowBanner(true);
    };

    window.addEventListener("beforeinstallprompt", handler);

    // Sembunyikan jika user sudah install
    window.addEventListener("appinstalled", () => {
      setShowBanner(false);
      setDeferredPrompt(null);
    });

    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
    };
  }, []);

  // ── iOS: tampilkan guide setelah delay ─────────────────────────────────
  useEffect(() => {
    if (isInStandaloneMode() || wasDismissedRecently()) return;
    if (!isIOS()) return;

    const t = setTimeout(() => setShowIOSGuide(true), 2000);
    return () => clearTimeout(t);
  }, []);

  // ── Install handler ────────────────────────────────────────────────────
  const handleInstall = useCallback(async () => {
    if (!deferredPrompt) return;
    setInstalling(true);

    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        setShowBanner(false);
      }
    } catch {
      // Prompt already used or cancelled
    } finally {
      setInstalling(false);
      setDeferredPrompt(null);
    }
  }, [deferredPrompt]);

  // ── Dismiss handler ────────────────────────────────────────────────────
  const handleDismiss = useCallback(() => {
    setShowBanner(false);
    setShowIOSGuide(false);
    markDismissed();
  }, []);

  // ═══════════════════════════════════════════════════════════════════════
  //  RENDER: Android / Desktop Install Bar
  // ═══════════════════════════════════════════════════════════════════════
  if (showBanner && deferredPrompt) {
    return (
      <div
        role="alert"
        className="fixed bottom-0 left-0 right-0 z-[9998] animate-in slide-in-from-bottom duration-400 font-display"
      >
        {/* Subtle bottom scrim */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/25 to-transparent pointer-events-none" />

        <div className="relative mx-auto max-w-md px-3.5 sm:px-4 pb-4 pt-2">
          <div className="relative bg-white border border-neutral-200/90 rounded-[20px] shadow-[0_16px_48px_rgba(17,19,24,0.14)] overflow-hidden p-4 sm:p-5">
            {/* Close button */}
            <button
              type="button"
              onClick={handleDismiss}
              className="absolute top-3.5 right-3.5 p-1.5 rounded-full text-neutral-400 hover:text-[#111111] hover:bg-[#F6F6F6] transition-colors cursor-pointer"
              aria-label="Tutup"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Content */}
            <div className="flex items-center gap-3.5 pr-7">
              <div className="w-12 h-12 rounded-2xl bg-[#F6F6F6] border border-neutral-200/70 p-1.5 shrink-0 flex items-center justify-center">
                <AppLogo className="w-full h-full" />
              </div>

              <div className="flex-1 min-w-0">
                <span className="inline-flex items-center rounded-full bg-[#EE543D]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#EE543D] mb-1">
                  Aplikasi Web
                </span>
                <p className="font-bold text-sm text-[#111111] leading-tight">
                  Zona<span className="text-[#EE543D]">Service</span>
                </p>
                <p className="text-[11px] text-[#737373] mt-0.5 leading-snug">
                  Install untuk lacak tiket servis lebih cepat &amp; hemat kuota.
                </p>
              </div>
            </div>

            {/* Install Button */}
            <div className="mt-4 flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleDismiss}
                className="h-10 px-4 rounded-xl border-neutral-200 text-xs font-medium text-[#555555] hover:bg-[#F6F6F6]"
              >
                Nanti
              </Button>
              <Button
                type="button"
                onClick={handleInstall}
                disabled={installing}
                className="flex-1 h-10 rounded-xl font-semibold text-xs sm:text-sm bg-[#EE543D] hover:bg-[#D9442E] text-white shadow-sm transition-all active:scale-[0.98]"
              >
                {installing ? (
                  <span className="flex items-center gap-2">
                    <span className="h-3.5 w-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Menginstall...
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <Download className="h-4 w-4" />
                    Install Aplikasi
                  </span>
                )}
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════
  //  RENDER: iOS Safari Guide
  // ═══════════════════════════════════════════════════════════════════════
  if (showIOSGuide) {
    return (
      <div
        role="alert"
        className="fixed bottom-0 left-0 right-0 z-[9998] animate-in slide-in-from-bottom duration-400 font-display"
      >
        <div className="absolute inset-0 bg-gradient-to-t from-black/25 to-transparent pointer-events-none" />

        <div className="relative mx-auto max-w-md px-3.5 sm:px-4 pb-4 pt-2">
          <div className="relative bg-white border border-neutral-200/90 rounded-[20px] shadow-[0_16px_48px_rgba(17,19,24,0.14)] overflow-hidden p-4 sm:p-5">
            <button
              type="button"
              onClick={handleDismiss}
              className="absolute top-3.5 right-3.5 p-1.5 rounded-full text-neutral-400 hover:text-[#111111] hover:bg-[#F6F6F6] transition-colors cursor-pointer"
              aria-label="Tutup"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-3.5 mb-3.5 pr-7">
              <div className="w-12 h-12 rounded-2xl bg-[#F6F6F6] border border-neutral-200/70 p-1.5 shrink-0 flex items-center justify-center">
                <AppLogo className="w-full h-full" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="inline-flex items-center rounded-full bg-[#EE543D]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#EE543D] mb-1">
                  Panduan iPhone / iPad
                </span>
                <p className="font-bold text-sm text-[#111111] leading-tight">
                  Install Zona<span className="text-[#EE543D]">Service</span>
                </p>
              </div>
            </div>

            <ol className="space-y-2.5 rounded-2xl bg-[#F6F6F6] p-3.5 text-xs sm:text-[13px] text-[#555555]">
              <li className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#EE543D]/12 text-[#EE543D] text-xs font-bold flex items-center justify-center shrink-0">
                  1
                </span>
                <span>
                  Tap ikon{" "}
                  <Share className="inline h-3.5 w-3.5 text-[#EE543D] -mt-0.5" />{" "}
                  <strong className="text-[#111111]">Bagikan</strong> di toolbar Safari
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#EE543D]/12 text-[#EE543D] text-xs font-bold flex items-center justify-center shrink-0">
                  2
                </span>
                <span>
                  Pilih <strong className="text-[#111111]">&quot;Tambahkan ke Layar Utama&quot;</strong>
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#EE543D]/12 text-[#EE543D] text-xs font-bold flex items-center justify-center shrink-0">
                  3
                </span>
                <span>
                  Tap <strong className="text-[#111111]">&quot;Tambahkan&quot;</strong> di pojok kanan atas
                </span>
              </li>
            </ol>

            {/* Arrow pointing down to Safari toolbar */}
            <div className="flex justify-center mt-3 animate-bounce">
              <ChevronUp className="h-5 w-5 text-[#EE543D] rotate-180" />
            </div>

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleDismiss}
              className="mt-1.5 w-full rounded-xl border-neutral-200 text-[#555555] hover:bg-[#F6F6F6]"
            >
              Nanti Saja
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
