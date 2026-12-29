import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { redirectToAdmin } from "@/lib/appUrls";
import { motion, AnimatePresence } from "framer-motion";
import {
  Search,
  LogIn,
  MapPin,
  Phone,
  Mail,
  Clock,
  ExternalLink,
  MessageCircle,
  ArrowUpRight,
  Loader2,
  X,
  Menu,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { AppLogo } from "@/components/AppLogo";
import { api } from "@/integrations/api/client";
import { useReconnectableChannel } from "@/hooks/useReconnectableChannel";
import { PublicAdPopupModal } from "@/components/PublicAdPopupModal";
import { useAuth } from "@/contexts/AuthContext";
import {
  type OrderResult,
  type WorkflowCardItem,
} from "@/components/landing/landingData";
import { useLandingContent } from "@/hooks/useLandingContent";
import { resolveCmsAssetUrl, sanitizeClientUrl } from "@/services/cms/cmsService";
import { useSeo, absoluteSeoUrl, getSiteOrigin } from "@/lib/seo";
import { TrackingResultsPanel } from "@/components/landing/TrackingResultsPanel";
import { TrackingDetailDialog } from "@/components/landing/TrackingDetailDialog";
import { FaqSection } from "@/components/landing/FaqSection";
import { FeaturedServicesCarousel } from "@/components/landing/FeaturedServicesCarousel";
import { CostGuidesSection } from "@/components/landing/CostGuidesSection";

export default function IndexPage() {
  const {
    settings: cmsSettings,
    storeInfo,
    navLinks,
    workflowCards,
    faqs,
    featuredServices,
    costGuides,
  } = useLandingContent();
  const [searchInput, setSearchInput] = useState("");
  const [bottomSearchInput, setBottomSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [results, setResults] = useState<OrderResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [detailTicket, setDetailTicket] = useState<string | null>(null);
  const detailSummary = detailTicket
    ? results.find((item) => item.ticket_number === detailTicket) || null
    : null;

  const navigate = useNavigate();
  const { user, isAuthInitialized, loading: authLoading, isApproved, hasRole } = useAuth();

  const openSupport = useCallback(
    (prompt: string) => {
      const base = sanitizeClientUrl(storeInfo.whatsappUrl) || "https://wa.me/6285117081297";
      let target = base;
      try {
        const url = new URL(base);
        url.searchParams.set("text", prompt);
        target = url.toString();
      } catch {
        // keep base URL when CMS value is not a parseable absolute URL
      }
      window.open(target, "_blank", "noopener,noreferrer");
    },
    [storeInfo.whatsappUrl]
  );

  const seoOrigin = getSiteOrigin();
  const seoTitle =
    cmsSettings.seo_title?.trim() ||
    "Servis Laptop & PC Balikpapan | Zona Service — Lacak Tiket Servis";
  const seoDescription =
    cmsSettings.seo_description?.trim() ||
    cmsSettings.hero_subtitle ||
    "Zona Service Balikpapan — layanan servis laptop, PC, dan printer terpercaya.";
  const seoImage = resolveCmsAssetUrl(cmsSettings.hero_image) || "/images/landing/hero-technician.jpg";
  useSeo({
    title: seoTitle,
    description: seoDescription,
    path: "/",
    image: seoImage,
    type: "website",
    robots: "index,follow,max-image-preview:large",
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "LocalBusiness",
        name: storeInfo.brand || "Zona Service Balikpapan",
        description: seoDescription,
        url: absoluteSeoUrl("/", seoOrigin),
        image: absoluteSeoUrl(seoImage, seoOrigin),
        telephone: storeInfo.phoneDisplay,
        email: storeInfo.email,
        address: {
          "@type": "PostalAddress",
          streetAddress: storeInfo.address,
          addressLocality: storeInfo.city || "Balikpapan",
          addressRegion: "Kalimantan Timur",
          addressCountry: "ID",
        },
        geo: { "@type": "GeoCoordinates", latitude: -1.2399723, longitude: 116.8956648 },
        openingHours: "Mo-Sa 09:00-20:00",
        priceRange: "Rp",
        hasMap: storeInfo.mapsUrl,
      },
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: "Zona Service Balikpapan",
        url: absoluteSeoUrl("/", seoOrigin),
        inLanguage: "id-ID",
      },
    ],
  });

  const heroInputRef = useRef<HTMLInputElement>(null);
  const lastQueryRef = useRef<string | null>(null);
  const orderIdsRef = useRef<string[]>([]);

  // Auto-redirect: hanya staf terverifikasi & aktif yang otomatis masuk ke dashboard
  // Akun customer/pending tetap di halaman publik agar tidak terjadi loop redirect.
  useEffect(() => {
    if (!isAuthInitialized || authLoading || !user || !isApproved) return;
    const isStaff =
      hasRole("owner") || hasRole("admin") || hasRole("technician") || hasRole("finance");
    if (isStaff) {
      redirectToAdmin("/dashboard");
    }
  }, [authLoading, hasRole, isApproved, isAuthInitialized, navigate, user]);

  // ─── Fetch results by ticket code, phone/WhatsApp, or email ─────────────
  const fetchOrdersBySearch = useCallback(async (queryValue: string): Promise<OrderResult[]> => {
    const rpcClient = api.rpc as unknown as (
      fn: string,
      args: { _query: string }
    ) => Promise<{ data: OrderResult[] | null; error: { message: string } | null }>;
    const { data, error } = await rpcClient("get_public_orders_by_search", {
      _query: queryValue,
    });
    if (error) {
      console.error("Failed to query service orders by search term:", error);
      toast.error("Gagal mencari tiket: " + error.message);
      return [];
    }
    return data || [];
  }, []);

  const fetchResults = useCallback(async () => {
    if (!lastQueryRef.current) return;
    const fresh = await fetchOrdersBySearch(lastQueryRef.current);
    setResults(fresh);
    orderIdsRef.current = fresh.map((r) => r.id);
  }, [fetchOrdersBySearch]);

  // Handle incoming realtime events by updating local state directly
  const handleRealtimeUpdate = useCallback(
    (payload: { new?: { order_id?: string; status?: string } | null }) => {
      const newRecord = payload.new;
      if (!newRecord || !newRecord.order_id || !newRecord.status) return;

      setResults((prevResults) => {
        const index = prevResults.findIndex((r) => r.id === newRecord.order_id);
        if (index === -1) return prevResults;

        const newResults = [...prevResults];
        newResults[index] = { ...newResults[index], status: newRecord.status! };
        return newResults;
      });
    },
    []
  );

  const buildChannel = useCallback(() => {
    const ids = orderIdsRef.current;
    if (ids.length === 0) return api.channel("empty-channel");

    const querySeed =
      (lastQueryRef.current || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 48) || "query";
    const channel = api.channel(`public-search-${querySeed}`);

    channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table: "public_service_updates" },
      handleRealtimeUpdate
    );

    return channel;
  }, [handleRealtimeUpdate]);

  useReconnectableChannel(results.length > 0, buildChannel, fetchResults);

  // ─── Search handler ──────────────────────────────────────────────────────
  const handleSearch = async (forcedVal?: string, scrollToResults = false) => {
    const val = (forcedVal !== undefined ? forcedVal : searchInput).trim();
    if (!val) return;

    lastQueryRef.current = val;
    setActiveQuery(val);
    setSearching(true);
    setSearched(true);

    if (scrollToResults) {
      window.setTimeout(() => {
        document.getElementById("hasil-pelacakan")?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 80);
    }

    const data = await fetchOrdersBySearch(val);
    setResults(data);
    orderIdsRef.current = data.map((r) => r.id);
    setSearching(false);
  };

  const handleResetSearch = () => {
    setSearched(false);
    setResults([]);
    setActiveQuery("");
    lastQueryRef.current = null;
    orderIdsRef.current = [];
    setDetailTicket(null);
  };

  const focusTrackingBar = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    window.setTimeout(() => {
      heroInputRef.current?.focus();
    }, 320);
  };

  const handleWorkflowAction = (card: WorkflowCardItem) => {
    if (card.action === "focus-tracking") {
      focusTrackingBar();
    } else if (card.action === "scroll-guides") {
      document.getElementById("panduan-biaya")?.scrollIntoView({ behavior: "smooth" });
    } else if (card.action === "external-link") {
      const safeUrl = sanitizeClientUrl(card.ctaUrl);
      if (safeUrl) window.open(safeUrl, "_blank", "noopener,noreferrer");
    } else if (card.action === "open-ai" && card.aiPrompt) {
      openSupport(card.aiPrompt);
    }
  };

  const scrollToSection = (href: string) => {
    setMobileMenuOpen(false);
    if (href.startsWith("/")) {
      navigate(href);
      return;
    }
    if (href.startsWith("http://") || href.startsWith("https://")) {
      const safe = sanitizeClientUrl(href);
      if (safe) window.open(safe, "_blank", "noopener,noreferrer");
      return;
    }
    const id = href.replace("#", "");
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="min-h-screen bg-white text-[#111111] font-display antialiased overflow-x-hidden selection:bg-[#EE543D] selection:text-white">
      {/* ═══ SECTION 1: FRAMED ROUNDED PHOTOGRAPHIC HERO ═══ */}
      <header className="max-w-[1380px] mx-auto px-2.5 sm:px-5 pt-2.5 sm:pt-5">
        <div className="relative rounded-[20px] sm:rounded-[24px] overflow-hidden min-h-[480px] sm:min-h-[580px] lg:min-h-[620px] flex flex-col justify-between bg-[#1c2128] shadow-[0_12px_40px_rgba(17,19,24,0.08)]">
          {/* Background Image */}
          <img
            src={cmsSettings.hero_image}
            alt={cmsSettings.hero_image_alt}
            loading="eager"
            className="absolute inset-0 w-full h-full object-cover object-[72%_center] sm:object-center"
          />
          {/* Balanced Editorial Dark Scrim for Crisp White Text & Navbar */}
          <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/45 to-black/65" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.42)_0%,transparent_70%)] pointer-events-none" />

          {/* Top Area: Floating Glassmorphic Pill Navbar + Breadcrumb */}
          <div className="relative z-20 px-3.5 sm:px-7 pt-3.5 sm:pt-6">
            <nav
              aria-label="Navigasi utama"
              className="mx-auto max-w-[1220px] h-12 sm:h-14 px-3 sm:px-5 rounded-full bg-white/20 backdrop-blur-md border border-white/30 flex items-center justify-between gap-2 sm:gap-3 shadow-sm"
            >
              {/* Brand */}
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="flex items-center gap-2 sm:gap-2.5 shrink-0"
              >
                <AppLogo className="h-6 w-6 sm:h-7 sm:w-7 rounded-lg shadow-xs" />
                <span className="font-bold text-sm sm:text-[15px] tracking-tight text-white">
                  Zona<span className="text-[#FF7F6B]">Service</span>
                </span>
              </a>

              {/* Center Desktop Links */}
              <div className="hidden lg:flex items-center gap-6 text-[13px] font-medium text-white/90">
                {navLinks.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection(link.href);
                    }}
                    className="hover:text-white transition-colors whitespace-nowrap"
                  >
                    {link.label}
                  </a>
                ))}
              </div>

              {/* Right Actions */}
              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                <a
                  href={storeInfo.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 h-8 sm:h-9 px-3 sm:px-4 rounded-full bg-white text-[#111318] hover:bg-neutral-100 text-[11px] sm:text-xs font-semibold shadow-sm transition-all whitespace-nowrap"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>Chat WhatsApp</span>
                </a>

                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((prev) => !prev)}
                  aria-label={mobileMenuOpen ? "Tutup menu" : "Buka menu"}
                  className="lg:hidden inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-white/15 border border-white/25 text-white hover:bg-white/25 transition-colors cursor-pointer"
                >
                  {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                </button>
              </div>
            </nav>

            {/* Mobile Dropdown Menu (Floating overlay so hero height never shifts) */}
            <AnimatePresence>
              {mobileMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18 }}
                  className="lg:hidden absolute left-3.5 right-3.5 sm:left-7 sm:right-7 top-[68px] sm:top-[84px] z-30 rounded-2xl bg-[#111318]/92 backdrop-blur-xl border border-white/15 p-3 shadow-xl space-y-1"
                >
                  {navLinks.map((link) => (
                    <a
                      key={link.href}
                      href={link.href}
                      onClick={(e) => {
                        e.preventDefault();
                        scrollToSection(link.href);
                      }}
                      className="block px-3.5 py-2.5 rounded-xl text-sm font-medium text-white/90 hover:text-white hover:bg-white/10 transition-colors"
                    >
                      {link.label}
                    </a>
                  ))}
                  <a
                    href={storeInfo.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMobileMenuOpen(false)}
                    className="w-full flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium text-emerald-300 hover:bg-white/10 transition-colors text-left"
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span>Chat WhatsApp</span>
                  </a>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Breadcrumb & Live Status */}
            <div className="mx-auto max-w-[1220px] mt-3.5 sm:mt-5 flex items-center justify-between gap-2 text-[11px] sm:text-xs text-white/80">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span className="sm:hidden truncate">Zona Service • Balikpapan</span>
                <span className="hidden sm:inline">Zona Service</span>
                <span className="hidden sm:inline opacity-60">/</span>
                <span className="hidden sm:inline">Balikpapan</span>
                <span className="hidden sm:inline opacity-60">/</span>
                <span className="hidden sm:inline text-white underline underline-offset-4 font-medium">
                  Lacak Service
                </span>
              </div>

              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/30 backdrop-blur-sm border border-white/20 text-[10px] sm:text-[11px] font-medium text-white shrink-0 whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Sistem Online
              </span>
            </div>
          </div>

          {/* Center Hero Copy & Tracking Bar */}
          <div className="relative z-10 px-4 sm:px-8 pt-6 pb-10 sm:pt-10 sm:pb-20 text-center max-w-3xl mx-auto w-full">
            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: "easeOut" }}
              className="text-[28px] sm:text-[44px] lg:text-[56px] font-medium text-white leading-[1.14] tracking-[-0.025em] drop-shadow-sm text-balance"
            >
              {cmsSettings.hero_title}
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.08, ease: "easeOut" }}
              className="mt-3.5 sm:mt-5 text-[13px] sm:text-[15px] text-white/95 max-w-[330px] sm:max-w-xl mx-auto leading-relaxed font-normal drop-shadow-sm"
            >
              {cmsSettings.hero_subtitle}
            </motion.p>

            {/* Primary Focal Point: Tracking Input + "Lacak Service" Coral CTA */}
            <motion.form
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.16, ease: "easeOut" }}
              onSubmit={(e) => {
                e.preventDefault();
                void handleSearch();
              }}
              className="mt-7 sm:mt-8 max-w-[540px] mx-auto flex flex-col sm:flex-row gap-2.5"
            >
              <div className="relative w-full sm:flex-1 flex items-center bg-white rounded-xl h-12 px-4 shadow-lg focus-within:ring-2 focus-within:ring-[#EE543D]/40 transition-all shrink-0">
                <Search className="h-4 w-4 text-[#EE543D] shrink-0 mr-2.5" />
                <input
                  ref={heroInputRef}
                  type="text"
                  aria-label="Kode tiket, nomor WhatsApp, atau email"
                  placeholder={cmsSettings.tracking_placeholder}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="w-full h-full bg-transparent text-sm text-[#111111] placeholder:text-neutral-400 focus:outline-none"
                />
                {searchInput && (
                  <button
                    type="button"
                    aria-label="Hapus pencarian"
                    onClick={() => setSearchInput("")}
                    className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={searching}
                className="h-12 px-7 rounded-xl bg-[#EE543D] hover:bg-[#D9442E] active:scale-[0.98] text-white text-sm font-semibold shadow-lg transition-all disabled:opacity-60 flex items-center justify-center gap-2 shrink-0 whitespace-nowrap cursor-pointer"
              >
                {searching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Melacak...</span>
                  </>
                ) : (
                  <span>{cmsSettings.tracking_cta_label}</span>
                )}
              </button>
            </motion.form>
            <p className="mt-3 text-[11px] sm:text-xs text-white/80 drop-shadow-sm">
              Cari menggunakan kode tiket (contoh: G26028), nomor WhatsApp, atau email terdaftar.
            </p>
          </div>
        </div>
      </header>

      <main>
        {/* ═══ SEARCH RESULTS PANEL (shown after phone lookup) ═══ */}
        <TrackingResultsPanel
          searched={searched}
          searching={searching}
          results={results}
          query={activeQuery}
          onReset={handleResetSearch}
          onSelectOrder={(ticketNumber) => setDetailTicket(ticketNumber)}
        />
        <TrackingDetailDialog
          open={Boolean(detailTicket)}
          ticketNumber={detailTicket}
          summary={detailSummary}
          onOpenChange={(open) => {
            if (!open) setDetailTicket(null);
          }}
        />

        {/* ═══ SECTION 2: ALUR SERVIS (3-CARD GRID) ═══ */}
        <section id="alur-servis" className="bg-white py-14 sm:py-20 md:py-24">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
            <div className="text-center max-w-xl mx-auto mb-9 sm:mb-12">
              <h2 className="text-[26px] sm:text-[34px] lg:text-[36px] font-medium text-[#111111] leading-[1.15] tracking-[-0.02em] text-balance">
                {cmsSettings.workflow_heading}
              </h2>
              <p className="mt-3 text-xs sm:text-sm text-[#737373] leading-relaxed">
                {cmsSettings.workflow_subtitle}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
              {workflowCards.map((card, idx) => {
                const isWideOnTablet = idx === 2;
                return (
                  <motion.article
                    key={card.id}
                    whileHover={{ y: -3 }}
                    transition={{ duration: 0.2 }}
                    onClick={() => handleWorkflowAction(card)}
                    className={`rounded-[20px] bg-[#F6F6F6] p-5 sm:p-6 min-h-0 lg:min-h-[340px] cursor-pointer group border border-transparent hover:border-neutral-200 transition-colors ${
                      isWideOnTablet
                        ? "md:col-span-2 lg:col-span-1 flex flex-col justify-between md:grid md:grid-cols-12 md:items-center md:gap-6 lg:flex lg:flex-col lg:items-stretch lg:justify-between lg:gap-0"
                        : "flex flex-col justify-between"
                    }`}
                  >
                    <div className={isWideOnTablet ? "md:col-span-7 lg:col-span-12" : undefined}>
                      <h3 className="text-[16px] sm:text-[17px] font-semibold text-[#111111] leading-snug text-balance">
                        {card.title}
                      </h3>
                      <p className="mt-2 sm:mt-2.5 text-xs sm:text-[13px] text-[#737373] leading-relaxed">
                        {card.description}
                      </p>

                      {isWideOnTablet && (
                        <div className="hidden md:flex lg:hidden items-center justify-between pt-5 max-w-[260px]">
                          <span className="inline-flex items-center rounded-full bg-white px-3.5 py-1.5 text-[11px] font-medium text-[#111111] shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
                            {card.pill}
                          </span>
                          <span className="w-9 h-9 rounded-full bg-[#111318] text-white flex items-center justify-center group-hover:bg-[#EE543D] transition-colors">
                            <ArrowUpRight className="h-4 w-4" />
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Monochrome 3D Clay Illustration */}
                    <div
                      className={`flex items-center justify-center ${
                        isWideOnTablet
                          ? "my-3 sm:my-4 md:my-0 md:col-span-5 lg:my-5"
                          : "my-3 sm:my-4 lg:my-5"
                      }`}
                    >
                      <img
                        src={card.image}
                        alt={card.imageAlt}
                        className="w-28 h-28 sm:w-32 sm:h-32 lg:w-40 lg:h-40 object-contain mix-blend-multiply transition-transform duration-300 group-hover:scale-105"
                        loading="lazy"
                      />
                    </div>

                    {/* Bottom Pill + Circular Arrow */}
                    <div
                      className={`flex items-center justify-between pt-1 ${
                        isWideOnTablet ? "md:hidden lg:flex" : ""
                      }`}
                    >
                      <span className="inline-flex items-center rounded-full bg-white px-3.5 py-1.5 text-[11px] font-medium text-[#111111] shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
                        {card.pill}
                      </span>
                      <span className="w-9 h-9 rounded-full bg-[#111318] text-white flex items-center justify-center group-hover:bg-[#EE543D] transition-colors">
                        <ArrowUpRight className="h-4 w-4" />
                      </span>
                    </div>
                  </motion.article>
                );
              })}
            </div>

            <div className="mt-8 sm:mt-10 text-center">
              <button
                type="button"
                onClick={focusTrackingBar}
                className="inline-flex items-center justify-center rounded-xl bg-[#111318] hover:bg-[#EE543D] text-white text-xs sm:text-sm font-semibold px-7 py-3.5 shadow-sm transition-colors cursor-pointer"
              >
                {cmsSettings.workflow_cta_label}
              </button>
            </div>
          </div>
        </section>

        {/* ═══ SECTION 3: FAQ & CONTACT ADMIN ═══ */}
        <FaqSection
          onContactSupport={openSupport}
          items={faqs}
          heading={cmsSettings.faq_heading}
          subtitle={cmsSettings.faq_subtitle}
        />

        {/* ═══ SECTION 4: FEATURED SERVICES CAROUSEL ═══ */}
        <FeaturedServicesCarousel
          onContactSupport={openSupport}
          items={featuredServices}
          heading={cmsSettings.services_heading}
        />

        {/* ═══ SECTION 5: COST & CARE GUIDES ═══ */}
        <CostGuidesSection
          onContactSupport={openSupport}
          items={costGuides}
          heading={cmsSettings.cost_guides_heading}
        />

        {/* ═══ SECTION 6: BOTTOM DARK PHOTOGRAPHIC CTA BANNER ═══ */}
        <section className="max-w-[1200px] mx-auto px-4 sm:px-6 pb-12 sm:pb-16 lg:pb-20">
          <div className="relative rounded-[20px] sm:rounded-[24px] overflow-hidden min-h-[300px] sm:min-h-[360px] flex items-center justify-center bg-[#181a1f]">
            <img
              src={cmsSettings.bottom_cta_image}
              alt={cmsSettings.bottom_cta_image_alt}
              className="absolute inset-0 w-full h-full object-cover object-center"
              loading="lazy"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#111318]/90 via-[#111318]/75 to-[#111318]/55" />

            <div className="relative z-10 px-5 sm:px-8 py-12 sm:py-14 text-center max-w-2xl mx-auto w-full">
              <h2 className="text-[24px] sm:text-[34px] lg:text-[38px] font-medium text-white leading-[1.18] tracking-[-0.02em] text-balance">
                {cmsSettings.bottom_cta_title}
              </h2>
              <p className="mt-3.5 sm:mt-4 text-xs sm:text-sm text-white/80 max-w-md mx-auto leading-relaxed">
                {cmsSettings.bottom_cta_subtitle}
              </p>

              {/* Unified Input Bar + Coral "Lacak Service" */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSearch(bottomSearchInput, true);
                }}
                className="mt-7 sm:mt-8 mx-auto max-w-[520px] flex flex-col sm:flex-row sm:items-stretch p-1.5 sm:p-0 gap-1.5 sm:gap-0 rounded-2xl sm:rounded-xl overflow-hidden bg-white shadow-xl"
              >
                <input
                  type="text"
                  aria-label="Masukkan kode tiket, nomor WhatsApp, atau email"
                  placeholder="Kode tiket, No. WhatsApp, atau email"
                  value={bottomSearchInput}
                  onChange={(e) => setBottomSearchInput(e.target.value)}
                  className="w-full sm:flex-1 h-11 sm:h-12 px-3.5 sm:px-4 text-sm text-[#111111] placeholder:text-neutral-400 focus:outline-none min-w-0 shrink-0"
                />

                <div className="hidden sm:flex items-center gap-1.5 px-3.5 border-l border-neutral-200 text-xs font-medium text-neutral-600 shrink-0">
                  <MapPin className="h-3.5 w-3.5 text-[#EE543D]" />
                  <span>{storeInfo.city}</span>
                </div>

                <button
                  type="submit"
                  disabled={searching}
                  className="h-11 sm:h-12 px-6 rounded-xl sm:rounded-none bg-[#EE543D] hover:bg-[#D9442E] text-white text-sm font-semibold transition-colors shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  {searching ? "Melacak..." : "Lacak Service"}
                </button>
              </form>
            </div>
          </div>
        </section>

        {/* ═══ SECTION 6B: LOKASI TOKO & PETA GOOGLE MAPS ═══ */}
        <section id="lokasi" className="max-w-[1200px] mx-auto px-4 sm:px-6 pb-14 sm:pb-20">
          <div className="rounded-[20px] sm:rounded-[24px] bg-[#F6F6F6] p-5 sm:p-7 lg:p-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-7 lg:gap-10 items-center">
              <div className="lg:col-span-5 space-y-5">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#EE543D]">
                    Lokasi Bengkel &amp; Counter
                  </span>
                  <h2 className="mt-2 text-2xl sm:text-[28px] font-medium text-[#111111] leading-tight tracking-[-0.02em]">
                    Kunjungi Zona Service Balikpapan
                  </h2>
                  <p className="mt-2.5 text-xs sm:text-sm text-[#737373] leading-relaxed">
                    Datang langsung untuk pengecekan unit laptop maupun PC desktop, konsultasi perbaikan, atau pengambilan unit servis.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3.5 sm:gap-4 rounded-2xl bg-white p-4 sm:p-5 border border-neutral-200/80 text-xs sm:text-[13px]">
                  <div className="flex items-start gap-3">
                    <MapPin className="h-4 w-4 text-[#EE543D] shrink-0 mt-0.5" />
                    <div>
                      <span className="block text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">
                        Alamat Lengkap
                      </span>
                      <span className="text-[#111111] font-medium leading-relaxed">
                        {storeInfo.address}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Phone className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="block text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">
                        WhatsApp / Telepon
                      </span>
                      <a
                        href={storeInfo.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#111111] hover:text-[#EE543D] font-mono font-semibold transition-colors"
                      >
                        {storeInfo.phoneDisplay}
                      </a>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Mail className="h-4 w-4 text-neutral-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="block text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">
                        Email Resmi
                      </span>
                      <a
                        href={`mailto:${storeInfo.email}`}
                        className="text-[#111111] hover:text-[#EE543D] font-medium transition-colors break-all"
                      >
                        {storeInfo.email}
                      </a>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Clock className="h-4 w-4 text-neutral-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="block text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">
                        Jam Operasional
                      </span>
                      <span className="block text-[#111111] font-medium">
                        {storeInfo.hoursOpen}
                      </span>
                      <span className="block text-neutral-500 text-xs">
                        {storeInfo.hoursClosed}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2.5">
                  <a
                    href={storeInfo.mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#111318] hover:bg-[#EE543D] text-white text-xs sm:text-sm font-semibold px-4 py-2.5 transition-colors"
                  >
                    <MapPin className="h-4 w-4 shrink-0" />
                    <span>Buka Google Maps</span>
                    <ExternalLink className="h-3.5 w-3.5 opacity-80 shrink-0" />
                  </a>

                  <a
                    href={storeInfo.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-white hover:bg-emerald-50 border border-neutral-200 hover:border-emerald-300 text-[#111111] text-xs sm:text-sm font-semibold px-4 py-2.5 transition-colors"
                  >
                    <MessageCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Chat WhatsApp</span>
                  </a>
                </div>
              </div>

              <div className="lg:col-span-7">
                <div className="relative w-full h-[260px] sm:h-[320px] lg:h-[370px] rounded-[18px] overflow-hidden border border-neutral-200 bg-white shadow-xs">
                  <iframe
                    title="Peta Lokasi Zona Service Balikpapan"
                    src={storeInfo.mapsEmbedUrl}
                    className="w-full h-full border-0"
                    loading="lazy"
                    allowFullScreen
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ═══ SECTION 7: CLEAN WHITE FOOTER ═══ */}
      <footer className="bg-white border-t border-neutral-100">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-12 sm:pt-14 pb-24 lg:pb-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 pb-10 lg:pb-12">
            {/* Left Brand Column */}
            <div className="lg:col-span-4 space-y-5 md:flex md:items-start md:justify-between md:gap-8 md:space-y-0 lg:block lg:space-y-5">
              <div className="space-y-3.5 max-w-xs">
                <div className="flex items-center gap-2.5">
                  <AppLogo className="h-7 w-7 rounded-lg" />
                  <span className="font-bold text-lg tracking-tight text-[#111111]">
                    Zona<span className="text-[#EE543D]">Service</span>
                  </span>
                </div>

                <p className="text-xs sm:text-[13px] text-[#737373] leading-relaxed">
                  {cmsSettings.footer_tagline}
                </p>

                <div className="flex items-center gap-2 text-xs font-medium text-neutral-700">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>{cmsSettings.footer_guarantee_text}</span>
                </div>
              </div>

              {/* Action Badges (Store-badge aesthetic) */}
              <div className="flex flex-wrap gap-2.5 pt-1 shrink-0">
                <a
                  href={storeInfo.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2.5 rounded-lg bg-[#111318] hover:bg-[#EE543D] text-white px-3.5 py-2 transition-colors"
                >
                  <MapPin className="h-4 w-4 shrink-0" />
                  <div className="text-left leading-tight">
                    <span className="block text-[9px] text-white/70">Kunjungi Toko</span>
                    <span className="block text-xs font-semibold">Google Maps</span>
                  </div>
                </a>

                <a
                  href={storeInfo.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2.5 rounded-lg bg-[#111318] hover:bg-emerald-600 text-white px-3.5 py-2 transition-colors"
                >
                  <MessageCircle className="h-4 w-4 shrink-0" />
                  <div className="text-left leading-tight">
                    <span className="block text-[9px] text-white/70">Hubungi Kami</span>
                    <span className="block text-xs font-semibold">Chat WhatsApp</span>
                  </div>
                </a>
              </div>
            </div>

            {/* Right 4 Columns */}
            <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-8 text-xs">
              <div>
                <h4 className="font-semibold text-[#111111] mb-3.5">Layanan</h4>
                <ul className="space-y-2.5 text-[#737373]">
                  <li>
                    <button
                      type="button"
                      onClick={focusTrackingBar}
                      className="text-left hover:text-[#EE543D] transition-colors cursor-pointer"
                    >
                      Lacak Service
                    </button>
                  </li>
                  <li>
                    <a
                      href="#layanan"
                      onClick={(e) => {
                        e.preventDefault();
                        scrollToSection("#layanan");
                      }}
                      className="hover:text-[#EE543D] transition-colors"
                    >
                      Thermal &amp; Upgrade
                    </a>
                  </li>
                  <li>
                    <a
                      href="#panduan-biaya"
                      onClick={(e) => {
                        e.preventDefault();
                        scrollToSection("#panduan-biaya");
                      }}
                      className="hover:text-[#EE543D] transition-colors"
                    >
                      Estimasi Biaya
                    </a>
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="font-semibold text-[#111111] mb-3.5">Bantuan</h4>
                <ul className="space-y-2.5 text-[#737373]">
                  <li>
                    <a
                      href="#faq"
                      onClick={(e) => {
                        e.preventDefault();
                        scrollToSection("#faq");
                      }}
                      className="hover:text-[#EE543D] transition-colors"
                    >
                      FAQ
                    </a>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => openSupport("Bagaimana ketentuan garansi servis toko di Zona Service Balikpapan?")}
                      className="text-left hover:text-[#EE543D] transition-colors cursor-pointer"
                    >
                      Info Garansi
                    </button>
                  </li>
                  <li>
                    <a
                      href="/blog"
                      onClick={(e) => {
                        e.preventDefault();
                        navigate("/blog");
                      }}
                      className="hover:text-[#EE543D] transition-colors"
                    >
                      Blog &amp; Panduan
                    </a>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => openSupport("Halo Zona Service, saya ingin konsultasi kerusakan unit saya.")}
                      className="text-left hover:text-[#EE543D] transition-colors cursor-pointer"
                    >
                      WhatsApp Admin
                    </button>
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="font-semibold text-[#111111] mb-3.5">Tentang</h4>
                <ul className="space-y-2.5 text-[#737373]">
                  <li>
                    <a
                      href="#alur-servis"
                      onClick={(e) => {
                        e.preventDefault();
                        scrollToSection("#alur-servis");
                      }}
                      className="hover:text-[#EE543D] transition-colors"
                    >
                      Alur Servis
                    </a>
                  </li>
                  <li>
                    <a
                      href="#lokasi"
                      onClick={(e) => {
                        e.preventDefault();
                        scrollToSection("#lokasi");
                      }}
                      className="hover:text-[#EE543D] transition-colors"
                    >
                      Lokasi Toko
                    </a>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => redirectToAdmin("/login")}
                      className="inline-flex items-center gap-1 text-left hover:text-[#EE543D] transition-colors cursor-pointer"
                    >
                      <LogIn className="h-3 w-3 opacity-70" />
                      <span>Login Staff</span>
                      <ExternalLink className="h-2.5 w-2.5 opacity-50" />
                    </button>
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="font-semibold text-[#111111] mb-3.5">Kontak</h4>
                <ul className="space-y-2.5 text-[#737373]">
                  <li>
                    <a
                      href={storeInfo.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-[#EE543D] transition-colors font-mono whitespace-nowrap"
                    >
                      {storeInfo.phoneDisplay}
                    </a>
                  </li>
                  <li>
                    <a
                      href={`mailto:${storeInfo.email}`}
                      className="hover:text-[#EE543D] transition-colors break-all"
                    >
                      Email Resmi
                    </a>
                  </li>
                  <li className="text-neutral-500">Sen–Sab, 09.00–20.00</li>
                </ul>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-neutral-200/80 flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left text-[11px] text-neutral-500">
            <span>© {new Date().getFullYear()} Zona Service Balikpapan. Hak Cipta Dilindungi.</span>
            <span>Powered by ZONTRA — Zona Tracking &amp; Real-Time Application</span>
          </div>
        </div>
      </footer>

      {/* Pop-Up Iklan Publik (eksklusif pengunjung belum login) */}
      <PublicAdPopupModal />
    </div>
  );
}
