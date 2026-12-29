import { useEffect, useState } from "react";
import { RefreshCw, Wifi, WifiOff } from "lucide-react";

interface OfflineInlineNoticeProps {
  message: string;
}

/**
 * Editorial inline offline notice matching the Landing Page palette (#FFF5F3 / #EE543D / #111111).
 */
export function OfflineInlineNotice({ message }: OfflineInlineNoticeProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[#EE543D]/25 bg-[#FFF5F3] px-4 py-3 text-xs sm:text-sm text-[#111111]"
    >
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EE543D]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#EE543D] shrink-0">
        <WifiOff className="h-3.5 w-3.5" />
        Mode Offline
      </span>
      <span className="text-[#555555]">{message}</span>
    </div>
  );
}

/**
 * Subtle global floating pill for offline / reconnected status matching the dark charcoal + coral landing theme.
 */
export function GlobalOfflineToast() {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [showReconnected, setShowReconnected] = useState(false);

  useEffect(() => {
    let timer: number | undefined;
    const handleOffline = () => {
      setShowReconnected(false);
      setIsOnline(false);
    };
    const handleOnline = () => {
      setIsOnline(true);
      setShowReconnected(true);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setShowReconnected(false), 3000);
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  if (isOnline && !showReconnected) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-[9997] px-3 w-full max-w-fit pointer-events-auto font-display animate-in slide-in-from-top duration-200"
    >
      {isOnline ? (
        <div className="inline-flex items-center gap-2 rounded-full bg-[#111318] border border-emerald-500/40 px-4 py-2 text-xs font-medium text-white shadow-[0_8px_28px_rgba(17,19,24,0.22)]">
          <Wifi className="h-3.5 w-3.5 text-emerald-400" />
          <span>Kembali online — data siap disinkronkan</span>
        </div>
      ) : (
        <div className="inline-flex items-center gap-2.5 rounded-full bg-[#111318] border border-[#EE543D]/50 pl-3.5 pr-2 py-1.5 text-xs font-medium text-white shadow-[0_8px_28px_rgba(17,19,24,0.28)]">
          <span className="h-2 w-2 rounded-full bg-[#EE543D] animate-pulse shrink-0" />
          <span>Anda sedang offline</span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1 rounded-full bg-[#EE543D] hover:bg-[#D9442E] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            Muat Ulang
          </button>
        </div>
      )}
    </div>
  );
}
