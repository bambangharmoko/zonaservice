import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listCmsMedia, resolveCmsAssetUrl } from "@/services/cms/cmsService";
import type { CmsMediaItem } from "@/services/cms/types";
import { ImageCropUploadDialog } from "./ImageCropUploadDialog";
import { Check, ImagePlus, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useAbortableLoader } from "@/hooks/useAbortableLoader";

interface MediaPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultFolder?: string;
  onSelect: (media: CmsMediaItem) => void;
}

export function MediaPickerDialog({
  open,
  onOpenChange,
  defaultFolder = "general",
  onSelect,
}: MediaPickerDialogProps) {
  const [items, setItems] = useState<CmsMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [folder, setFolder] = useState("all");
  const [uploadOpen, setUploadOpen] = useState(false);

  const debouncedSearch = useDebouncedValue(search, 300);

  useAbortableLoader(
    async (signal) => {
      const data = await listCmsMedia({ folder, q: debouncedSearch.trim() || undefined }, { signal });
      if (!signal.aborted) setItems(data || []);
    },
    {
      key: `${open}|${folder}|${debouncedSearch}`,
      enabled: open,
      onStart: () => setLoading(true),
      onError: (err) => toast.error(err instanceof Error ? err.message : "Gagal memuat media library"),
      onFinally: () => setLoading(false),
    }
  );

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-3xl rounded-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between pr-6">
              <span>Pilih Media</span>
              <Button
                type="button"
                size="sm"
                onClick={() => setUploadOpen(true)}
                className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                <ImagePlus className="h-4 w-4 mr-1.5" />
                Upload WebP
              </Button>
            </DialogTitle>
            <DialogDescription>
              Pilih gambar dari library atau unggah gambar baru dengan crop &amp; kompresi WebP otomatis.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center gap-2 py-1">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama file atau alt text..."
                className="pl-9 rounded-xl h-9"
              />
            </div>
            {(["all", "landing", "blog", "general"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFolder(f)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium capitalize transition-colors cursor-pointer ${
                  folder === f
                    ? "bg-foreground text-background"
                    : "bg-muted/60 text-muted-foreground hover:bg-neutral-200"
                }`}
              >
                {f === "all" ? "Semua" : f}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto min-h-[260px] pr-1">
            {loading ? (
              <div className="flex items-center justify-center h-48 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin mr-2" /> Memuat media...
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 rounded-2xl bg-muted/60 text-muted-foreground text-sm gap-2">
                <p>Belum ada gambar di folder ini.</p>
                <Button type="button" size="sm" variant="outline" onClick={() => setUploadOpen(true)} className="rounded-xl">
                  Upload Gambar Pertama
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelect(item);
                      onOpenChange(false);
                    }}
                    className="group text-left rounded-xl border border-border overflow-hidden bg-card hover:border-primary transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/25"
                  >
                    <div className="relative aspect-[4/3] bg-muted/60 overflow-hidden">
                      <img
                        src={resolveCmsAssetUrl(item.thumb_path || item.storage_path)}
                        alt={item.alt_text || item.filename}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        loading="lazy"
                      />
                      <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-2 right-2 w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center shadow">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="p-2">
                      <p className="text-[11px] font-medium text-foreground truncate">{item.filename}</p>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {item.width && item.height ? `${item.width}×${item.height}` : item.folder}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ImageCropUploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        defaultFolder={defaultFolder}
        onUploaded={(media) => {
          setItems((prev) => [media, ...prev]);
          onSelect(media);
          onOpenChange(false);
        }}
      />
    </>
  );
}
