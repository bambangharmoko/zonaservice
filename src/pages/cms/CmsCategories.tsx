import { useCallback, useEffect, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SortableList } from "@/components/cms/SortableList";
import {
  createBlogCategory,
  deleteBlogCategory,
  listBlogCategories,
  reorderCmsItems,
  slugifyClient,
  updateBlogCategory,
} from "@/services/cms/cmsService";
import type { CmsBlogCategory } from "@/services/cms/types";
import { Edit, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { isAbortLikeError } from "@/lib/resilientFetch";
import { useAbortableLoader } from "@/hooks/useAbortableLoader";

export default function CmsCategories() {
  const [categories, setCategories] = useState<CmsBlogCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CmsBlogCategory | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const data = await listBlogCategories({ signal });
      if (signal?.aborted) return;
      setCategories(data || []);
    } catch (err) {
      if (signal?.aborted || isAbortLikeError(err)) return;
      toast.error(err instanceof Error ? err.message : "Gagal memuat kategori");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useAbortableLoader((signal) => load(signal), {
    key: "cms-categories",
    onStart: () => setLoading(true),
    onFinally: () => setLoading(false),
  });

  const openCreate = () => {
    setEditing(null);
    setName("");
    setSlug("");
    setDescription("");
    setDialogOpen(true);
  };

  const openEdit = (cat: CmsBlogCategory) => {
    setEditing(cat);
    setName(cat.name);
    setSlug(cat.slug);
    setDescription(cat.description || "");
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error("Nama kategori wajib diisi.");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateBlogCategory(editing.id, {
          name: name.trim(),
          slug: slugifyClient(slug || name),
          description: description.trim(),
        });
        toast.success("Kategori diperbarui.");
      } else {
        await createBlogCategory({
          name: name.trim(),
          slug: slugifyClient(slug || name),
          description: description.trim(),
        });
        toast.success("Kategori baru ditambahkan.");
      }
      setDialogOpen(false);
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan kategori");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (cat: CmsBlogCategory) => {
    try {
      await deleteBlogCategory(cat.id);
      setCategories((prev) => prev.filter((c) => c.id !== cat.id));
      toast.success("Kategori dihapus.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus kategori");
    }
  };

  const handleReorder = async (ids: string[], next: CmsBlogCategory[]) => {
    setCategories(next);
    try {
      await reorderCmsItems({ target: "blog_categories", ids });
      toast.success("Urutan kategori disimpan.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengurutkan kategori");
      void load();
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-[900px] mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-foreground tracking-[-0.02em]">
              Kategori Blog
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              Seret untuk mengubah urutan filter kategori di halaman Blog publik.
            </p>
          </div>
          <Button
            onClick={openCreate}
            className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            <Plus className="h-4 w-4 mr-1.5" /> Tambah Kategori
          </Button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center h-40 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin mr-2" /> Memuat kategori...
          </div>
        ) : categories.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
            Belum ada kategori blog.
          </div>
        ) : (
          <SortableList
            items={categories}
            onReorder={(ids, next) => void handleReorder(ids, next)}
            renderItem={(cat, dragHandle) => (
              <div className="flex items-center gap-3 p-4 rounded-2xl border border-border bg-card">
                {dragHandle}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-foreground truncate">{cat.name}</p>
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted/60 text-muted-foreground">
                      {cat.post_count ?? 0} artikel
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">
                    /{cat.slug} {cat.description ? `• ${cat.description}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg" onClick={() => openEdit(cat)}>
                    <Edit className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 rounded-lg text-destructive"
                    onClick={() => void handleDelete(cat)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          />
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Kategori" : "Tambah Kategori Blog"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <Label>Nama Kategori</Label>
              <Input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!editing) setSlug(slugifyClient(e.target.value));
                }}
                placeholder="Tips & Panduan"
                className="rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Slug</Label>
              <Input
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="tips-panduan"
                className="rounded-xl font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Deskripsi</Label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Deskripsi singkat kategori"
                className="rounded-xl"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="rounded-xl">
              Batal
            </Button>
            <Button
              disabled={saving}
              onClick={() => void handleSave()}
              className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {saving ? "Menyimpan..." : "Simpan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
