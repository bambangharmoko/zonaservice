import { useEffect, useState } from "react";
import { shouldShowOpenInAppBanner, openInPWA, dismissRedirectBanner } from "@/utils/pwa-redirect";
import { AppLogo } from "./AppLogo";
import { X, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * PWA Banner (Non-intrusive)
 * ─────────────────────────
 * Menampilkan banner kecil yang tidak mengganggu jika user membuka web di browser 
 * padahal PWA sudah terinstall di perangkatnya.
 * TIDAK melakukan auto-redirect atau reload paksa.
 */
export function OpenInAppBanner() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    let cancelled = false;
    shouldShowOpenInAppBanner().then((shouldShow) => {
      if (cancelled || !shouldShow) return;
      setShow(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!show) return null;

  return (
    <aside
      aria-label="Buka di Aplikasi"
      className="fixed bottom-4 left-3.5 right-3.5 sm:left-auto sm:right-6 sm:max-w-md z-50 animate-in slide-in-from-bottom duration-300 pointer-events-auto font-display"
    >
      <div className="bg-white/95 backdrop-blur-md border border-neutral-200/90 shadow-[0_12px_40px_rgba(17,19,24,0.12)] rounded-[20px] p-3.5 flex items-center justify-between gap-3 text-[#111111]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#F6F6F6] border border-neutral-200/70 p-1 shrink-0 flex items-center justify-center">
            <AppLogo className="w-full h-full" />
          </div>
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-[#111111] truncate">
              Buka di Aplikasi Zona<span className="text-[#EE543D]">Service</span>
            </h4>
            <p className="text-[11px] text-[#737373] truncate">
              Akses lebih cepat, stabil &amp; notifikasi real-time
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            size="sm"
            onClick={() => {
              openInPWA();
            }}
            className="h-8 px-3.5 rounded-xl text-xs gap-1.5 bg-[#EE543D] hover:bg-[#D9442E] text-white font-semibold shadow-sm"
          >
            <ExternalLink className="h-3 w-3" />
            <span>Buka</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              dismissRedirectBanner();
              setShow(false);
            }}
            className="h-8 w-8 text-neutral-400 hover:text-[#111111] hover:bg-[#F6F6F6] rounded-full"
            title="Tutup banner"
            aria-label="Tutup banner"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </aside>
  );
}

