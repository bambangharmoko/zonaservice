import { afterEach, describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { absoluteSeoUrl, useSeo } from "@/lib/seo";

describe("useSeo", () => {
  afterEach(() => {
    document.title = "";
    document.head.querySelectorAll("meta[name], meta[property]").forEach((el) => el.remove());
    document.head.querySelectorAll('link[rel="canonical"], script#seo-jsonld').forEach((el) => el.remove());
  });

  it("sets title, canonical, robots, Open Graph, Twitter and JSON-LD then restores on unmount", () => {
    document.title = "Base Title";
    const { unmount } = renderHook(() =>
      useSeo({
        title: "Blog Zona Service",
        description: "Deskripsi blog",
        path: "/blog",
        image: "/images/test.jpg",
        type: "website",
        jsonLd: { "@context": "https://schema.org", "@type": "Blog", name: "Blog" },
      })
    );

    expect(document.title).toBe("Blog Zona Service");
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      `${window.location.origin}/blog`
    );
    expect(document.querySelector('meta[name="description"]')?.getAttribute("content")).toBe("Deskripsi blog");
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toContain("index,follow");
    expect(document.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe("Blog Zona Service");
    expect(document.querySelector('meta[property="og:image"]')?.getAttribute("content")).toContain(
      "/images/test.jpg"
    );
    expect(document.querySelector('meta[name="twitter:card"]')?.getAttribute("content")).toBe("summary_large_image");
    const ld = JSON.parse(document.getElementById("seo-jsonld")?.textContent || "{}");
    expect(ld["@type"]).toBe("Blog");

    unmount();
    expect(document.title).toBe("Base Title");
    expect(document.querySelector('link[rel="canonical"]')).toBeNull();
    expect(document.querySelector('meta[name="description"]')).toBeNull();
    expect(document.getElementById("seo-jsonld")).toBeNull();
  });

  it("builds absolute URLs", () => {
    expect(absoluteSeoUrl("/blog", "https://zonaservice.id")).toBe("https://zonaservice.id/blog");
    expect(absoluteSeoUrl("https://cdn.example/x.jpg", "https://zonaservice.id")).toBe(
      "https://cdn.example/x.jpg"
    );
  });
});
