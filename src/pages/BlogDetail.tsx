import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import DOMPurify from "dompurify";
import { AppLogo } from "@/components/AppLogo";
import { fetchPublicBlogPost, resolveCmsAssetUrl } from "@/services/cms/cmsService";
import { isAbortLikeError } from "@/lib/resilientFetch";
import { useSeo, absoluteSeoUrl, getSiteOrigin } from "@/lib/seo";
import type { CmsBlogPost } from "@/services/cms/types";
import { ArrowLeft, Calendar, Clock, Loader2, User } from "lucide-react";

export default function BlogDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const [post, setPost] = useState<CmsBlogPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!slug) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setNotFound(false);
    setPost(null);

    fetchPublicBlogPost(slug, { signal: controller.signal })
      .then((data) => {
        if (!active) return;
        setPost(data);
      })
      .catch((err) => {
        if (active && !isAbortLikeError(err)) setNotFound(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [slug]);

  const sanitizedHtml = DOMPurify.sanitize(post?.content_html || "");

  const origin = getSiteOrigin();
  const canonicalPath = `/blog/${post?.slug || slug || ""}`;
  const pageUrl = absoluteSeoUrl(canonicalPath, origin);
  const seoTitle = loading
    ? "Memuat Artikel — Zona Service Balikpapan"
    : notFound || !post
      ? "Artikel Tidak Ditemukan — Zona Service Balikpapan"
      : `${post.seo_title || post.title} — Zona Service`;
  const seoDescription =
    post?.seo_description ||
    post?.excerpt ||
    "Panduan perawatan laptop, PC, dan tips servis dari tim Zona Service Balikpapan.";
  const seoImage = post?.cover_image_url
    ? absoluteSeoUrl(resolveCmsAssetUrl(post.cover_image_url), origin)
    : absoluteSeoUrl("/images/landing/hero-technician.jpg", origin);
  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Beranda", item: absoluteSeoUrl("/", origin) },
      { "@type": "ListItem", position: 2, name: "Blog", item: absoluteSeoUrl("/blog", origin) },
      ...(post
        ? [{ "@type": "ListItem", position: 3, name: post.title, item: pageUrl }]
        : []),
    ],
  };
  const jsonLd = post
    ? [
        {
          "@context": "https://schema.org",
          "@type": "BlogPosting",
          headline: post.title,
          description: seoDescription,
          image: seoImage,
          datePublished: post.published_at || undefined,
          dateModified: post.updated_at || post.published_at || undefined,
          author: { "@type": "Organization", name: post.author_name || "Tim Zona Service" },
          publisher: {
            "@type": "Organization",
            name: "Zona Service Balikpapan",
            logo: { "@type": "ImageObject", url: absoluteSeoUrl("/icon-512.png", origin) },
          },
          mainEntityOfPage: { "@type": "WebPage", "@id": pageUrl },
          articleSection: post.category_name || undefined,
          keywords: Array.isArray(post.tags) && post.tags.length ? post.tags.join(", ") : undefined,
          inLanguage: "id-ID",
        },
        breadcrumbLd,
      ]
    : [breadcrumbLd];

  useSeo({
    title: seoTitle,
    description: seoDescription,
    path: canonicalPath,
    image: seoImage,
    type: post ? "article" : "website",
    robots: post ? "index,follow,max-image-preview:large" : "noindex,follow",
    jsonLd,
  });

  return (
    <div className="min-h-screen bg-white text-[#111111] font-display antialiased">
      <header className="max-w-[920px] mx-auto px-4 sm:px-6 pt-5">
        <nav className="h-14 px-4 sm:px-5 rounded-full bg-[#111318] text-white flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <AppLogo className="h-7 w-7 rounded-lg" />
            <span className="font-bold text-sm sm:text-[15px] tracking-tight">
              Zona<span className="text-[#FF7F6B]">Service</span>
            </span>
          </Link>

          <Link
            to="/blog"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-white/85 hover:text-white px-3 py-1.5 rounded-full hover:bg-white/10 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Semua Artikel</span>
          </Link>
        </nav>
      </header>

      <main className="max-w-[820px] mx-auto px-4 sm:px-6 py-10 sm:py-14">
        {loading ? (
          <div className="flex items-center justify-center h-64 text-neutral-500">
            <Loader2 className="h-5 w-5 animate-spin mr-2" /> Memuat artikel...
          </div>
        ) : notFound || !post ? (
          <div className="rounded-[24px] bg-[#F6F6F6] p-12 text-center space-y-4">
            <h1 className="text-2xl font-semibold text-[#111111]">Artikel Tidak Ditemukan</h1>
            <p className="text-sm text-[#737373]">
              Artikel yang Anda cari mungkin sudah dihapus atau belum dipublikasikan.
            </p>
            <Link
              to="/blog"
              className="inline-flex items-center justify-center rounded-xl bg-[#EE543D] hover:bg-[#D9442E] text-white text-sm font-semibold px-6 py-2.5 transition-colors"
            >
              Kembali ke Blog
            </Link>
          </div>
        ) : (
          <article className="space-y-6">
            <div className="space-y-4">
              {post.category_name && (
                <span className="inline-flex items-center rounded-full bg-[#EE543D]/10 px-3 py-1 text-[11px] font-semibold text-[#EE543D]">
                  {post.category_name}
                </span>
              )}

              <h1 className="text-2xl sm:text-[38px] font-semibold text-[#111111] leading-[1.18] tracking-[-0.025em]">
                {post.title}
              </h1>

              {post.excerpt && (
                <p className="text-sm sm:text-base text-[#666666] leading-relaxed">
                  {post.excerpt}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-500 pt-1">
                <span className="inline-flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5" />
                  {post.author_name || "Tim Zona Service"}
                </span>
                {post.published_at && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    {new Date(post.published_at).toLocaleDateString("id-ID", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" />
                  {post.reading_time_minutes} menit baca
                </span>
              </div>
            </div>

            {post.cover_image_url && (
              <div className="overflow-hidden rounded-[20px] bg-[#F6F6F6]">
                <img
                  src={resolveCmsAssetUrl(post.cover_image_url)}
                  alt={post.cover_image_alt || post.title}
                  className="w-full max-h-[460px] object-cover"
                />
              </div>
            )}

            <div
              className="prose prose-neutral prose-base sm:prose-lg max-w-none prose-headings:tracking-tight prose-a:text-[#EE543D] prose-img:rounded-2xl pt-2"
              dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
            />

            {Array.isArray(post.tags) && post.tags.length > 0 && (
              <div className="pt-6 border-t border-neutral-200 flex flex-wrap gap-2">
                {post.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center rounded-full bg-[#F6F6F6] px-3 py-1 text-xs font-medium text-neutral-600"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </article>
        )}
      </main>
    </div>
  );
}
