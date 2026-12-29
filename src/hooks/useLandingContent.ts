import { useEffect, useState } from "react";
import {
  COST_GUIDES,
  FAQ_ITEMS,
  FEATURED_SERVICES,
  NAV_LINKS,
  STORE_INFO,
  WORKFLOW_CARDS,
  type CostGuideItem,
  type FaqItem,
  type FeaturedServiceItem,
  type NavLinkItem,
  type WorkflowCardItem,
} from "@/components/landing/landingData";
import {
  fetchPublicLanding,
  resolveCmsAssetUrl,
  sanitizeClientUrl,
} from "@/services/cms/cmsService";
import type { CmsPublicLandingPayload, LandingSettings, StoreInfo } from "@/services/cms/types";

export const DEFAULT_LANDING_SETTINGS: LandingSettings = {
  hero_title: "Lacak progres servis unit Anda secara real-time",
  hero_subtitle:
    "Masukkan kode tiket, nomor WhatsApp, atau email untuk memantau status perbaikan laptop, PC desktop, dan masa garansi servis langsung dari tim teknisi Zona Service Balikpapan.",
  hero_image: "/images/landing/hero-technician.jpg",
  hero_image_alt: "Teknisi Zona Service memeriksa laptop di meja kerja modern",
  tracking_placeholder: "Kode tiket (G26028), WhatsApp, atau email",
  tracking_cta_label: "Lacak Service",
  workflow_heading: "Alur Servis di Zona Service",
  workflow_subtitle:
    "Pantau perbaikan perangkat Anda dengan cepat — mulai dari pelacakan tiket real-time, transparansi garansi, hingga konsultasi langsung via WhatsApp.",
  workflow_cta_label: "Lacak Service Sekarang",
  faq_heading: "Ada Pertanyaan?\nKami Siap Bantu.",
  faq_subtitle:
    "Temukan informasi lengkap seputar pelacakan servis, garansi toko, dan estimasi perbaikan laptop maupun PC desktop Anda.",
  services_heading: "Jaga Performa Perangkat\nTetap Optimal",
  cost_guides_heading: "Panduan Estimasi &\nPerawatan Perangkat",
  bottom_cta_title: "Servis transparan tanpa biaya terselubung — cek unit Anda sekarang juga.",
  bottom_cta_subtitle:
    "Masukkan kode tiket, nomor WhatsApp, atau email terdaftar untuk memantau progres servis langsung dari database toko.",
  bottom_cta_image: "/images/landing/guide-thermal.jpg",
  bottom_cta_image_alt: "Komponen pendingin laptop presisi Zona Service",
  footer_tagline:
    "Pusat layanan perbaikan independen untuk laptop dan PC desktop di Balikpapan, Kalimantan Timur.",
  footer_guarantee_text: "Garansi Servis Toko & Transparansi Biaya",
  seo_title: "Servis Laptop & PC Balikpapan | Zona Service — Lacak Tiket Servis",
  seo_description:
    "Zona Service Balikpapan — layanan servis laptop, PC, dan printer terpercaya. Cek estimasi biaya, lacak progres tiket servis real-time, dan konsultasi gratis via WhatsApp.",
};

export interface HydratedLandingContent {
  settings: LandingSettings;
  storeInfo: StoreInfo;
  navLinks: NavLinkItem[];
  workflowCards: WorkflowCardItem[];
  faqs: FaqItem[];
  featuredServices: FeaturedServiceItem[];
  costGuides: CostGuideItem[];
  isFromCms: boolean;
}

const DEFAULT_CONTENT: HydratedLandingContent = {
  settings: DEFAULT_LANDING_SETTINGS,
  storeInfo: STORE_INFO,
  navLinks: NAV_LINKS,
  workflowCards: WORKFLOW_CARDS,
  faqs: FAQ_ITEMS,
  featuredServices: FEATURED_SERVICES,
  costGuides: COST_GUIDES,
  isFromCms: false,
};

let cachedContent: HydratedLandingContent | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

export function clearLandingContentCache() {
  cachedContent = null;
  cachedAt = 0;
}

export function mergeLandingPayload(payload: CmsPublicLandingPayload): HydratedLandingContent {
  const settings: LandingSettings = {
    ...DEFAULT_LANDING_SETTINGS,
    ...(payload.settings || {}),
    hero_image:
      resolveCmsAssetUrl(payload.settings?.hero_image) || DEFAULT_LANDING_SETTINGS.hero_image,
    bottom_cta_image:
      resolveCmsAssetUrl(payload.settings?.bottom_cta_image) ||
      DEFAULT_LANDING_SETTINGS.bottom_cta_image,
  };

  const storeInfo: StoreInfo = {
    ...STORE_INFO,
    ...(payload.storeInfo || {}),
    whatsappUrl: sanitizeClientUrl(payload.storeInfo?.whatsappUrl) || STORE_INFO.whatsappUrl,
    mapsUrl: sanitizeClientUrl(payload.storeInfo?.mapsUrl) || STORE_INFO.mapsUrl,
    mapsEmbedUrl: sanitizeClientUrl(payload.storeInfo?.mapsEmbedUrl) || STORE_INFO.mapsEmbedUrl,
  };

  const navLinks: NavLinkItem[] =
    payload.navLinks && payload.navLinks.length > 0
      ? payload.navLinks
          .map((item) => ({
            label: item.title,
            href: sanitizeClientUrl(String(item.meta?.href || "")),
          }))
          .filter((l) => Boolean(l.label && l.href))
      : NAV_LINKS;

  const workflowCards: WorkflowCardItem[] =
    payload.workflowCards && payload.workflowCards.length > 0
      ? payload.workflowCards.map((item) => {
          const actionRaw = String(item.meta?.action || "focus-tracking");
          const action =
            actionRaw === "scroll-guides" ||
            actionRaw === "open-ai" ||
            actionRaw === "external-link"
              ? actionRaw
              : "focus-tracking";
          return {
            id: item.slug || item.id,
            title: item.title,
            description: item.body || "",
            pill: String(item.meta?.pill || "Info"),
            image: resolveCmsAssetUrl(item.image_url) || "/images/landing/step-realtime-v2.jpg",
            imageAlt: item.image_alt || item.title,
            action: action as WorkflowCardItem["action"],
            aiPrompt: typeof item.meta?.prompt === "string" ? item.meta.prompt : undefined,
            ctaUrl: sanitizeClientUrl(typeof item.meta?.cta_url === "string" ? item.meta.cta_url : ""),
          } as WorkflowCardItem & { ctaUrl?: string };
        })
      : WORKFLOW_CARDS;

  const faqs: FaqItem[] =
    payload.faqs && payload.faqs.length > 0
      ? payload.faqs.map((item) => ({
          id: item.slug || item.id,
          question: item.title,
          answer: item.body || "",
          bullets: Array.isArray(item.meta?.bullets)
            ? (item.meta.bullets as Array<{ label: string; text: string }>).filter(
                (b) => b && typeof b.label === "string" && typeof b.text === "string"
              )
            : undefined,
        }))
      : FAQ_ITEMS;

  const featuredServices: FeaturedServiceItem[] =
    payload.featuredServices && payload.featuredServices.length > 0
      ? payload.featuredServices.map((item) => ({
          id: item.slug || item.id,
          title: item.title,
          description: item.body || "",
          image:
            resolveCmsAssetUrl(item.image_url) || "/images/landing/service-laptop-repair.jpg",
          imageAlt: item.image_alt || item.title,
          accentBg: String(item.meta?.accentBg || "#EAEAEA"),
          swirlColor: String(item.meta?.swirlColor || "rgba(0,0,0,0.05)"),
          prompt: String(
            item.meta?.prompt || `Halo Zona Service, saya ingin tanya layanan ${item.title}.`
          ),
          ctaUrl: sanitizeClientUrl(typeof item.meta?.cta_url === "string" ? item.meta.cta_url : ""),
        }))
      : FEATURED_SERVICES;

  const costGuides: CostGuideItem[] =
    payload.costGuides && payload.costGuides.length > 0
      ? payload.costGuides.map((item, idx) => ({
          id: item.slug || item.id,
          number: String(item.meta?.number || String(idx + 1).padStart(2, "0")),
          title: item.title,
          description: item.body || "",
          meta: item.subtitle || "",
          image: resolveCmsAssetUrl(item.image_url) || "/images/landing/guide-thermal.jpg",
          imageAlt: item.image_alt || item.title,
          prompt: String(
            item.meta?.prompt || `Berapa estimasi biaya untuk ${item.title} di Zona Service?`
          ),
          ctaUrl: sanitizeClientUrl(typeof item.meta?.cta_url === "string" ? item.meta.cta_url : ""),
        }))
      : COST_GUIDES;

  return {
    settings,
    storeInfo,
    navLinks: navLinks.length > 0 ? navLinks : NAV_LINKS,
    workflowCards,
    faqs,
    featuredServices,
    costGuides,
    isFromCms: true,
  };
}

/**
 * Hydrates landing page content from the built-in CMS with a 5-minute TTL cache.
 * Falls back cleanly to static landingData.ts when offline, timed out, or unseeded.
 */
export function useLandingContent(): HydratedLandingContent {
  const [content, setContent] = useState<HydratedLandingContent>(() => {
    if (cachedContent && Date.now() - cachedAt < CACHE_TTL_MS) {
      return cachedContent;
    }
    return DEFAULT_CONTENT;
  });

  useEffect(() => {
    if (cachedContent && Date.now() - cachedAt < CACHE_TTL_MS) {
      setContent(cachedContent);
      return;
    }

    const controller = new AbortController();
    let active = true;

    fetchPublicLanding(controller.signal)
      .then((payload) => {
        if (!active || !payload) return;
        const merged = mergeLandingPayload(payload);
        cachedContent = merged;
        cachedAt = Date.now();
        setContent(merged);
      })
      .catch(() => {
        // Silently keep static landingData.ts fallback when CMS is unavailable
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  return content;
}
