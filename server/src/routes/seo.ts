/* eslint-disable @typescript-eslint/no-explicit-any */
import { Elysia } from "elysia";
import { config } from "../config";
import { sql } from "../db";

export interface SitemapPost {
  slug: string;
  updated_at?: string | Date | null;
}

export function escapeXml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function lastmod(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function buildSitemapXml(posts: SitemapPost[], siteUrl: string = config.publicSiteUrl): string {
  const base = siteUrl.replace(/\/+$/g, "");
  const urls: string[] = [
    `  <url><loc>${escapeXml(`${base}/`)}</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>`,
    `  <url><loc>${escapeXml(`${base}/blog`)}</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`,
  ];
  for (const post of posts) {
    if (!post?.slug) continue;
    const mod = lastmod(post.updated_at);
    urls.push(
      `  <url><loc>${escapeXml(`${base}/blog/${encodeURIComponent(post.slug)}`)}</loc>${
        mod ? `<lastmod>${mod}</lastmod>` : ""
      }<changefreq>monthly</changefreq><priority>0.7</priority></url>`
    );
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

export const seoRoutes = new Elysia().get(
  "/sitemap.xml",
  async ({ set }: any) => {
    const posts = await sql<{ slug: string; updated_at: string | Date | null }[]>`
      SELECT slug, updated_at
      FROM public.cms_blog_posts
      WHERE status = 'published'
         OR (status = 'scheduled' AND published_at IS NOT NULL AND published_at <= NOW())
      ORDER BY published_at DESC NULLS LAST, updated_at DESC
    `;
    set.headers["Content-Type"] = "application/xml; charset=utf-8";
    set.headers["Cache-Control"] = "public, max-age=300";
    return buildSitemapXml(posts, config.publicSiteUrl);
  },
  { detail: { tags: ["Ops"], summary: "Dynamic XML sitemap for landing + published blog posts" } }
);
