import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useReconnectableChannel } from "@/hooks/useReconnectableChannel";
import {
  PUBLIC_ADS_SYNC_CHANNEL,
  PUBLIC_AD_DISMISSED_KEY,
  PublicAd,
  listActivePublicAds,
  sanitizeTargetUrl,
  trackPublicAdMetric,
} from "@/services/adsService";

function readDismissedFlag(): boolean {
  try {
    return sessionStorage.getItem(PUBLIC_AD_DISMISSED_KEY) === "true";
  } catch {
    return false;
  }
}

function writeDismissedFlag(): void {
  try {
    sessionStorage.setItem(PUBLIC_AD_DISMISSED_KEY, "true");
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function PublicAdPopupModal() {
  const { user, session, loading: authLoading, isAuthInitialized } = useAuth();

  // Strictly block rendering & fetching for logged-in users or while auth is hydrating
  const isLoggedIn = Boolean(user || session);
  const isPublicGuestReady = isAuthInitialized && !authLoading && !isLoggedIn;

  const [ads, setAds] = useState<PublicAd[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [dismissed, setDismissed] = useState<boolean>(() => readDismissedFlag());
  const [currentIndex, setCurrentIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const viewedIdsRef = useRef<Set<string>>(new Set());

  const fetchActiveAds = useCallback(async () => {
    if (!isPublicGuestReady) return;
    try {
      const active = await listActivePublicAds();
      setAds(active);
      setCurrentIndex((prev) => (active.length === 0 ? 0 : prev % active.length));
    } catch (err) {
      console.warn("[PublicAdPopupModal] Failed to load active ads:", err);
    } finally {
      setLoaded(true);
    }
  }, [isPublicGuestReady]);

  useEffect(() => {
    if (!isPublicGuestReady) {
      setAds([]);
      return;
    }
    void fetchActiveAds();
  }, [fetchActiveAds, isPublicGuestReady]);

  // Real-time WebSocket sync for public landing visitors
  const buildAdsChannel = useCallback(() => {
    const channel = supabase.channel(PUBLIC_ADS_SYNC_CHANNEL);
    channel
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "public_ads" },
        () => {
          void fetchActiveAds();
        }
      )
      .on("broadcast", { event: "ads_changed" }, () => {
        void fetchActiveAds();
      });
    return channel;
  }, [fetchActiveAds]);

  useReconnectableChannel(isPublicGuestReady, buildAdsChannel, fetchActiveAds);

  const handleDismiss = useCallback(() => {
    writeDismissedFlag();
    setDismissed(true);
  }, []);

  const isVisible = isPublicGuestReady && loaded && !dismissed && ads.length > 0;
  const activeAd = isVisible ? ads[currentIndex % ads.length] : null;

  // Close with Escape key
  useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleDismiss();
      } else if (e.key === "ArrowRight" && ads.length > 1) {
        setCurrentIndex((prev) => (prev + 1) % ads.length);
      } else if (e.key === "ArrowLeft" && ads.length > 1) {
        setCurrentIndex((prev) => (prev - 1 + ads.length) % ads.length);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ads.length, handleDismiss, isVisible]);

  // Auto-slide when multiple active ads exist
  useEffect(() => {
    if (!isVisible || ads.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % ads.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [ads.length, isVisible, paused]);

  // Record view once per ad per browser tab lifecycle
  useEffect(() => {
    if (!activeAd) return;
    if (viewedIdsRef.current.has(activeAd.id)) return;
    viewedIdsRef.current.add(activeAd.id);
    void trackPublicAdMetric(activeAd.id, "view");
  }, [activeAd]);

  // Explicit auth guard: never render or show modal if logged in or auth not ready
  if (isLoggedIn || !isPublicGuestReady) {
    return null;
  }

  const safeTargetUrl = activeAd ? sanitizeTargetUrl(activeAd.target_url) : null;

  const imageContent = activeAd ? (
    <img
      src={activeAd.image_url}
      alt={activeAd.title}
      className="block max-h-[78vh] w-full object-contain rounded-2xl select-none bg-slate-950"
    />
  ) : null;

  return (
    <AnimatePresence>
      {isVisible && activeAd && (
      <motion.div
        key="public-ad-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={handleDismiss}
        role="dialog"
        aria-modal="true"
        aria-label={activeAd.title}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-sm"
      >
        <motion.div
          key="public-ad-card"
          initial={{ opacity: 0, scale: 0.94, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 8 }}
          transition={{ type: "spring", stiffness: 320, damping: 26 }}
          onClick={(e) => e.stopPropagation()}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          className="relative w-full max-w-[92vw] sm:max-w-lg md:max-w-2xl"
        >
          {/* Clear Close Button */}
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Tutup iklan"
            className="absolute -top-3 -right-3 sm:top-3 sm:right-3 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/90 hover:bg-slate-800 text-white border border-white/25 shadow-xl transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-slate-950 shadow-2xl">
            {safeTargetUrl ? (
              <a
                href={safeTargetUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void trackPublicAdMetric(activeAd.id, "click")}
                className="group relative block cursor-pointer focus:outline-none"
                title={activeAd.title}
              >
                {imageContent}
                <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-slate-900/85 px-3 py-1.5 text-[11px] font-medium text-white border border-white/20 shadow-lg backdrop-blur-sm opacity-90 group-hover:opacity-100 group-hover:bg-blue-600 transition-all">
                  <span>Buka Tautan</span>
                  <ExternalLink className="h-3 w-3" />
                </span>
              </a>
            ) : (
              imageContent
            )}

            {/* Carousel Controls when > 1 active ads */}
            {ads.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setCurrentIndex((prev) => (prev - 1 + ads.length) % ads.length)
                  }
                  aria-label="Iklan sebelumnya"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 backdrop-blur-sm transition-colors"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentIndex((prev) => (prev + 1) % ads.length)}
                  aria-label="Iklan berikutnya"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 backdrop-blur-sm transition-colors"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>

                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1.5 backdrop-blur-sm border border-white/10">
                  {ads.map((ad, idx) => (
                    <button
                      key={ad.id}
                      type="button"
                      onClick={() => setCurrentIndex(idx)}
                      aria-label={`Lihat iklan ${idx + 1}`}
                      className={`h-2 rounded-full transition-all ${
                        idx === currentIndex % ads.length
                          ? "w-5 bg-white"
                          : "w-2 bg-white/45 hover:bg-white/75"
                      }`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        </motion.div>
      </motion.div>
      )}
    </AnimatePresence>
  );
}
