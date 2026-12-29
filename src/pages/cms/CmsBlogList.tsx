import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CmsStatusBadge } from "./CmsStatusBadge";
import {
  deleteBlogPost,
  listBlogPosts,
  resolveCmsAssetUrl,
} from "@/services/cms/cmsService";
import type { CmsBlogPost } from "@/services/cms/types";
import { Edit, Loader2, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useAbortableLoader } from "@/hooks/useAbortableLoader";

const STATUS_FILTERS = [
  { value: "", label: "Semua" },
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
  { value: "scheduled", label: "Scheduled" },
  { value: "archived", label: "Archived" },
];

export default function CmsBlogList() {
  const navigate = useNavigate();
  const [posts, setPosts] = useState<CmsBlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<CmsBlogPost | null>(null);

  const debouncedSearch = useDebouncedValue(search, 300);

  useAbortableLoader(
    async (signal) => {
      const data = await listBlogPosts(
        {
          status: status || undefined,
          q: debouncedSearch.trim() || undefined,
        },
        { signal }
      );
      if (!signal.aborted) setPosts(data || []);
    },
    {
      key: `${status}|${debouncedSearch}`,
      onStart: () => setLoading(true),
      onError: (err) => toast.error(err instanceof Error ? err.message : "Gagal memuat daftar artikel"),
      onFinally: () => setLoading(false),
    }
  );

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteBlogPost(deleteTarget.id);
      setPosts((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      toast.success("Artikel berhasil dihapus.");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus artikel");
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-[1200px] mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-foreground tracking-[-0.02em]">
              Artikel Blog
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              Kelola panduan, tips perawatan, dan berita resmi Zona Service.
            </p>
          </div>
          <Button
            onClick={() => navigate("/dashboard/cms/blog/new")}
            className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            <Plus className="h-4 w-4 mr-1.5" /> Artikel Baru
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul atau slug artikel..."
              className="pl-9 rounded-xl bg-card"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value || "all"}
                type="button"
                onClick={() => setStatus(f.value)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  status === f.value
                    ? "bg-foreground text-background"
                    : "bg-card border border-border text-muted-foreground hover:bg-muted"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center h-48 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin mr-2" /> Memuat artikel...
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-12 text-center space-y-3">
            <p className="text-sm text-muted-foreground">Belum ada artikel blog.</p>
            <Button
              onClick={() => navigate("/dashboard/cms/blog/new")}
              className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              <Plus className="h-4 w-4 mr-1.5" /> Tulis Artikel Pertama
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {posts.map((post) => (
              <div
                key={post.id}
                className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-2xl border border-border bg-card hover:border-border transition-colors"
              >
                <div className="w-full sm:w-28 h-20 rounded-xl overflow-hidden bg-muted/60 shrink-0">
                  {post.cover_image_url ? (
                    <img
                      src={resolveCmsAssetUrl(post.cover_image_url)}
                      alt={post.cover_image_alt || post.title}
                      className="w-full h-full object-cover"
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[11px] text-muted-foreground">
                      No Cover
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm sm:text-base font-semibold text-foreground truncate">
                      {post.title}
                    </h3>
                    <CmsStatusBadge status={post.status} />
                  </div>
                  <p className="text-xs text-muted-foreground truncate mt-1">
                    /blog/{post.slug} • {post.category_name || "Tanpa kategori"} •{" "}
                    {post.reading_time_minutes} mnt baca
                  </p>
                  {post.published_at && (
                    <p className="text-[11px] text-muted-foreground mt-1">
                      Tayang: {new Date(post.published_at).toLocaleString("id-ID")}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate(`/dashboard/cms/blog/${post.id}`)}
                    className="rounded-xl"
                  >
                    <Edit className="h-3.5 w-3.5 mr-1.5" /> Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="rounded-xl text-destructive"
                    onClick={() => setDeleteTarget(post)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus artikel?</AlertDialogTitle>
            <AlertDialogDescription>
              Artikel "{deleteTarget?.title}" beserta riwayat tampilnya akan dihapus permanen.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDelete()}
              className="rounded-xl bg-destructive text-white"
            >
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}
