import { useEffect } from "react";

export const DEFAULT_SEO_TITLE = "Servis Laptop & PC Balikpapan | Zona Service — Lacak Tiket Servis";
export const DEFAULT_SEO_DESCRIPTION =
  "Zona Service Balikpapan — layanan servis laptop, PC, dan printer terpercaya. Cek estimasi biaya, lacak progres tiket servis real-time, dan konsultasi gratis via WhatsApp.";
export const DEFAULT_SEO_IMAGE = "/images/landing/hero-technician.jpg";
export const DEFAULT_SITE_NAME = "Zona Service Balikpapan";
const DEFAULT_ORIGIN = "https://zonaservice.id";

export interface SeoJsonLd {
  [key: string]: unknown;
}

export interface SeoConfig {
  title: string;
  description: string;
  path: string;
  image?: string | null;
  type?: "website" | "article";
  robots?: string;
  jsonLd?: SeoJsonLd | SeoJsonLd[];
}

export function getSiteOrigin(): string {
  const override = String(import.meta.env.VITE_PUBLIC_URL || "").replace(/\/+$/, "");
  if (override) return override;
  if (typeof window !== "undefined") return window.location.origin;
  return DEFAULT_ORIGIN;
}

export function absoluteSeoUrl(value: string | null | undefined, origin: string = getSiteOrigin()): string {
  const raw = String(value || "").trim();
  if (!raw) return `${origin}${DEFAULT_SEO_IMAGE}`;
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${origin}${raw.startsWith("/") ? raw : `/${raw}`}`;
}

/**
 * Updates document title, meta tags (description/robots/OG/Twitter), canonical link and
 * JSON-LD for the current page, restoring previous values on cleanup (SPA route changes).
 */
export function useSeo(config: SeoConfig): void {
  const {
    title,
    description,
    path,
    image,
    type = "website",
    robots = "index,follow,max-image-preview:large",
    jsonLd,
  } = config;
  const jsonLdText = jsonLd ? JSON.stringify(jsonLd).replace(/</g, "\\u003c") : "";

  useEffect(() => {
    if (typeof document === "undefined") return;

    const origin = getSiteOrigin();
    const pageUrl = absoluteSeoUrl(path, origin);
    const imageUrl = absoluteSeoUrl(image || DEFAULT_SEO_IMAGE, origin);
    const restorers: Array<() => void> = [];

    const previousTitle = document.title;
    document.title = title;
    restorers.push(() => {
      document.title = previousTitle;
    });

    const setMeta = (attr: "name" | "property", key: string, content: string) => {
      let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
      let created = false;
      let previous: string | null = null;
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, key);
        document.head.appendChild(el);
        created = true;
      } else {
        previous = el.getAttribute("content");
      }
      el.setAttribute("content", content);
      restorers.push(() => {
        if (created) el?.remove();
        else if (previous === null) el?.removeAttribute("content");
        else el?.setAttribute("content", previous);
      });
    };

    setMeta("name", "description", description);
    setMeta("name", "robots", robots);
    setMeta("property", "og:type", type);
    setMeta("property", "og:site_name", DEFAULT_SITE_NAME);
    setMeta("property", "og:locale", "id_ID");
    setMeta("property", "og:title", title);
    setMeta("property", "og:description", description);
    setMeta("property", "og:url", pageUrl);
    setMeta("property", "og:image", imageUrl);
    setMeta("name", "twitter:card", "summary_large_image");
    setMeta("name", "twitter:title", title);
    setMeta("name", "twitter:description", description);
    setMeta("name", "twitter:image", imageUrl);

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    let createdCanonical = false;
    let previousHref: string | null = null;
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.setAttribute("rel", "canonical");
      document.head.appendChild(canonical);
      createdCanonical = true;
    } else {
      previousHref = canonical.getAttribute("href");
    }
    canonical.setAttribute("href", pageUrl);
    restorers.push(() => {
      if (createdCanonical) canonical?.remove();
      else if (previousHref === null) canonical?.removeAttribute("href");
      else canonical?.setAttribute("href", previousHref);
    });

    if (jsonLdText) {
      let script = document.getElementById("seo-jsonld") as HTMLScriptElement | null;
      let createdScript = false;
      let previousJsonLd = "";
      if (!script) {
        script = document.createElement("script");
        script.id = "seo-jsonld";
        script.setAttribute("type", "application/ld+json");
        document.head.appendChild(script);
        createdScript = true;
      } else {
        previousJsonLd = script.textContent || "";
      }
      script.textContent = jsonLdText;
      restorers.push(() => {
        if (createdScript) script?.remove();
        else if (script && previousJsonLd) script.textContent = previousJsonLd;
        else script?.remove();
      });
    }

    return () => {
      restorers.reverse().forEach((restore) => restore());
    };
  }, [title, description, path, image, type, robots, jsonLdText]);
}
