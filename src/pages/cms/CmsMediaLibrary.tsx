import { useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ImageCropUploadDialog } from "@/components/cms/ImageCropUploadDialog";
import {
  deleteCmsMedia,
  listCmsMedia,
  resolveCmsAssetUrl,
  updateCmsMedia,
} from "@/services/cms/cmsService";
import type { CmsMediaItem } from "@/services/cms/types";
import { Copy, ImagePlus, Loader2, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useAbortableLoader } from "@/hooks/useAbortableLoader";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function CmsMediaLibrary() {
  const [items, setItems] = useState<CmsMediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [folder, setFolder] = useState("all");
  const [search, setSearch] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);

  const debouncedSearch = useDebouncedValue(search, 300);

  useAbortableLoader(
    async (signal) => {
      const data = await listCmsMedia({ folder, q: debouncedSearch.trim() || undefined }, { signal });
      if (!signal.aborted) setItems(data || []);
    },
    {
      key: `${folder}|${debouncedSearch}`,
      onStart: () => setLoading(true),
      onError: (err) => toast.error(err instanceof Error ? err.message : "Gagal memuat media library"),
      onFinally: () => setLoading(false),
    }
  );

  const handleCopyUrl = async (item: CmsMediaItem) => {
    const url = resolveCmsAssetUrl(item.storage_path);
    await navigator.clipboard.writeText(url).catch(() => null);
    toast.success("URL gambar disalin.");
  };

  const handleAltBlur = async (item: CmsMediaItem, nextAlt: string) => {
    if (nextAlt === item.alt_text) return;
    try {
      const updated = await updateCmsMedia(item.id, { alt_text: nextAlt });
      setItems((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      toast.success("Alt text diperbarui.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memperbarui alt text");
    }
  };

  const handleDelete = async (item: CmsMediaItem) => {
    try {
      await deleteCmsMedia(item.id);
      setItems((prev) => prev.filter((m) => m.id !== item.id));
      toast.success("Gambar dihapus dari server.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus gambar");
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-[1200px] mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-foreground tracking-[-0.02em]">
              Media Library (WebP)
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              Unggah gambar dengan crop &amp; kompresi WebP langsung di browser untuk hemat RAM/CPU server.
            </p>
          </div>
          <Button
            onClick={() => setUploadOpen(true)}
            className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            <ImagePlus className="h-4 w-4 mr-1.5" /> Upload &amp; Crop WebP
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama file atau alt text..."
              className="pl-9 rounded-xl bg-card"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {(["all", "landing", "blog", "general"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFolder(f)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium capitalize transition-colors cursor-pointer ${
                  folder === f
                    ? "bg-foreground text-background"
                    : "bg-card border border-border text-muted-foreground hover:bg-muted"
                }`}
              >
                {f === "all" ? "Semua" : f}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center h-48 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin mr-2" /> Memuat media...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-12 text-center text-sm text-muted-foreground">
            Belum ada file media di folder ini.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {items.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-border bg-card overflow-hidden flex flex-col"
              >
                <div className="aspect-[4/3] bg-muted/60 overflow-hidden">
                  <img
                    src={resolveCmsAssetUrl(item.thumb_path || item.storage_path)}
                    alt={item.alt_text || item.filename}
                    className="w-full h-full object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                </div>
                <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-foreground truncate">{item.filename}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {item.width && item.height ? `${item.width}×${item.height}px • ` : ""}
                      {formatBytes(item.size_bytes)} • {item.folder}
                    </p>
                    <Input
                      defaultValue={item.alt_text}
                      placeholder="Alt text..."
                      onBlur={(e) => void handleAltBlur(item, e.target.value)}
                      className="h-8 text-xs rounded-lg mt-1"
                    />
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleCopyUrl(item)}
                      className="h-7 text-[11px] rounded-lg"
                    >
                      <Copy className="h-3 w-3 mr-1" /> Salin URL
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => void handleDelete(item)}
                      className="h-7 w-7 rounded-lg text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ImageCropUploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        defaultFolder={folder === "all" ? "general" : folder}
        onUploaded={(media) => setItems((prev) => [media, ...prev])}
      />
    </DashboardLayout>
  );
}
