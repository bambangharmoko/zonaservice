import { useState } from "react";
import { Link } from "react-router-dom";
import { AppLogo } from "@/components/AppLogo";
import { fetchPublicBlogList, resolveCmsAssetUrl } from "@/services/cms/cmsService";
import type { CmsBlogCategory, CmsBlogPost } from "@/services/cms/types";
import { ArrowLeft, Calendar, Clock, Loader2, Search } from "lucide-react";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useAbortableLoader } from "@/hooks/useAbortableLoader";
import { useSeo, absoluteSeoUrl, getSiteOrigin } from "@/lib/seo";

export default function BlogListPage() {
  const [posts, setPosts] = useState<CmsBlogPost[]>([]);
  const [categories, setCategories] = useState<CmsBlogCategory[]>([]);
  const [activeCategory, setActiveCategory] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const limit = 9;

  const debouncedSearch = useDebouncedValue(search, 300);

  useAbortableLoader(
    async (signal) => {
      const res = await fetchPublicBlogList(
        {
          page,
          limit,
          category: activeCategory || undefined,
          q: debouncedSearch.trim() || undefined,
        },
        { signal }
      );
      if (signal.aborted) return;
      setPosts(res?.items || []);
      setCategories(res?.categories || []);
      setTotal(res?.total || 0);
    },
    {
      key: `${page}|${limit}|${activeCategory}|${debouncedSearch}`,
      onStart: () => setLoading(true),
      onError: () => setPosts([]),
      onFinally: () => setLoading(false),
    }
  );

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const activeCategoryName = categories.find((c) => c.slug === activeCategory)?.name;
  const hasSearch = debouncedSearch.trim().length > 0;
  const seoTitle = hasSearch
    ? "Cari Artikel — Blog Zona Service Balikpapan"
    : activeCategoryName
      ? `Artikel ${activeCategoryName} — Blog Zona Service Balikpapan`
      : page > 1
        ? `Blog & Panduan Servis — Halaman ${page} | Zona Service Balikpapan`
        : "Blog & Panduan Servis Laptop & PC Balikpapan | Zona Service";
  const seoDescription = activeCategoryName
    ? `Kumpulan artikel ${activeCategoryName} dari Zona Service Balikpapan: tips perawatan laptop, PC, dan panduan servis.`
    : "Tips, panduan perawatan laptop & PC, review komponen, dan berita terbaru dari tim teknisi Zona Service Balikpapan.";
  const origin = getSiteOrigin();
  useSeo({
    title: seoTitle,
    description: seoDescription,
    path: "/blog",
    type: "website",
    robots: hasSearch ? "noindex,follow" : "index,follow,max-image-preview:large",
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "Blog",
        name: "Blog Zona Service Balikpapan",
        description: seoDescription,
        url: absoluteSeoUrl("/blog", origin),
        inLanguage: "id-ID",
        publisher: { "@type": "Organization", name: "Zona Service Balikpapan" },
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Beranda", item: absoluteSeoUrl("/", origin) },
          { "@type": "ListItem", position: 2, name: "Blog", item: absoluteSeoUrl("/blog", origin) },
        ],
      },
    ],
  });

  return (
    <div className="min-h-screen bg-white text-[#111111] font-display antialiased">
      {/* Compact Editorial Header */}
      <header className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-5">
        <nav className="h-14 px-4 sm:px-5 rounded-full bg-[#111318] text-white flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <AppLogo className="h-7 w-7 rounded-lg" />
            <span className="font-bold text-sm sm:text-[15px] tracking-tight">
              Zona<span className="text-[#FF7F6B]">Service</span>
            </span>
          </Link>

          <div className="flex items-center gap-2.5">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-white/85 hover:text-white px-3 py-1.5 rounded-full hover:bg-white/10 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Lacak Service</span>
            </Link>
          </div>
        </nav>

        <div className="py-12 sm:py-16 text-center max-w-2xl mx-auto">
          <span className="inline-flex items-center rounded-full bg-[#EE543D]/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#EE543D]">
            Blog &amp; Edukasi
          </span>
          <h1 className="mt-3 text-3xl sm:text-[42px] font-medium text-[#111111] leading-[1.15] tracking-[-0.025em]">
            Tips, Panduan &amp; Berita Zona Service
          </h1>
          <p className="mt-3 text-sm text-[#737373] leading-relaxed">
            Pelajari cara merawat laptop, memilih upgrade SSD/RAM yang tepat, dan kabar terbaru dari bengkel kami di Balikpapan.
          </p>
        </div>
      </header>

      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 pb-20 space-y-8">
        {/* Search & Category Pills */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveCategory("");
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                !activeCategory
                  ? "bg-[#111318] text-white"
                  : "bg-[#F6F6F6] text-[#555555] hover:bg-neutral-200"
              }`}
            >
              Semua Topik
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setActiveCategory(cat.slug);
                  setPage(1);
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  activeCategory === cat.slug
                    ? "bg-[#111318] text-white"
                    : "bg-[#F6F6F6] text-[#555555] hover:bg-neutral-200"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="h-4 w-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari artikel..."
              className="w-full h-10 pl-10 pr-4 rounded-xl border border-neutral-200 bg-[#FAFAFA] text-sm focus:outline-none focus:bg-white focus:border-[#EE543D]"
            />
          </div>
        </div>

        {/* Articles Grid */}
        {loading ? (
          <div className="flex items-center justify-center h-48 text-neutral-500">
            <Loader2 className="h-5 w-5 animate-spin mr-2" /> Memuat artikel...
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-[20px] bg-[#F6F6F6] p-12 text-center space-y-2">
            <p className="text-base font-medium text-[#111111]">Belum ada artikel ditemukan.</p>
            <p className="text-xs text-[#737373]">Coba ubah kata kunci pencarian atau pilih kategori lain.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {posts.map((post) => (
              <Link
                key={post.id}
                to={`/blog/${post.slug}`}
                className="group rounded-[20px] bg-[#F6F6F6] overflow-hidden border border-transparent hover:border-neutral-200 transition-all flex flex-col"
              >
                <div className="aspect-[16/10] bg-neutral-200 overflow-hidden">
                  {post.cover_image_url ? (
                    <img
                      src={resolveCmsAssetUrl(post.cover_image_url)}
                      alt={post.cover_image_alt || post.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      loading="lazy"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-[#111318] text-white/40 text-xs">
                      Zona Service
                    </div>
                  )}
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    {post.category_name && (
                      <span className="inline-flex items-center rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#EE543D]">
                        {post.category_name}
                      </span>
                    )}
                    <h2 className="text-base font-semibold text-[#111111] leading-snug group-hover:text-[#EE543D] transition-colors">
                      {post.title}
                    </h2>
                    {post.excerpt && (
                      <p className="text-xs text-[#737373] leading-relaxed line-clamp-2">
                        {post.excerpt}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-4 text-[11px] text-neutral-500">
                    {post.published_at && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {new Date(post.published_at).toLocaleDateString("id-ID", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {post.reading_time_minutes} mnt baca
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 pt-4">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-4 py-2 rounded-xl border border-neutral-200 text-xs font-medium disabled:opacity-40 cursor-pointer"
            >
              Sebelumnya
            </button>
            <span className="text-xs text-neutral-500 px-2">
              Halaman {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-4 py-2 rounded-xl border border-neutral-200 text-xs font-medium disabled:opacity-40 cursor-pointer"
            >
              Berikutnya
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
