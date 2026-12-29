import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import DOMPurify from "dompurify";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RichTextEditor } from "@/components/cms/RichTextEditor";
import { MediaPickerDialog } from "@/components/cms/MediaPickerDialog";
import { RevisionHistoryDrawer } from "@/components/cms/RevisionHistoryDrawer";
import { CmsStatusBadge } from "./CmsStatusBadge";
import {
  createBlogPost,
  getBlogPost,
  listBlogCategories,
  resolveCmsAssetUrl,
  slugifyClient,
  toDatetimeLocal,
  updateBlogPost,
} from "@/services/cms/cmsService";
import type { CmsBlogCategory, CmsStatus } from "@/services/cms/types";
import {
  ArrowLeft,
  Eye,
  History,
  Image as ImageIcon,
  Loader2,
  Save,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { isAbortLikeError } from "@/lib/resilientFetch";
import { useAbortableLoader } from "@/hooks/useAbortableLoader";

export default function CmsBlogEditor() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === "new";
  const navigate = useNavigate();

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [categories, setCategories] = useState<CmsBlogCategory[]>([]);

  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [excerpt, setExcerpt] = useState("");
  const [contentHtml, setContentHtml] = useState("");
  const [contentMd, setContentMd] = useState("");
  const [editorMode, setEditorMode] = useState<"wysiwyg" | "markdown">("wysiwyg");
  const [coverUrl, setCoverUrl] = useState("");
  const [coverAlt, setCoverAlt] = useState("");
  const [categoryId, setCategoryId] = useState<string>("none");
  const [authorName, setAuthorName] = useState("Tim Zona Service");
  const [tagsInput, setTagsInput] = useState("");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [status, setStatus] = useState<CmsStatus>("draft");
  const [publishedAt, setPublishedAt] = useState("");
  const [changeSummary, setChangeSummary] = useState("");

  const [mediaOpen, setMediaOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [revOpen, setRevOpen] = useState(false);

  const loadData = useCallback(async (signal?: AbortSignal) => {
    try {
      const cats = await listBlogCategories({ signal });
      if (signal?.aborted) return;
      setCategories(cats || []);
      if (!isNew && id) {
        const post = await getBlogPost(id, { signal });
        if (signal?.aborted) return;
        setTitle(post.title);
        setSlug(post.slug);
        setSlugTouched(true);
        setExcerpt(post.excerpt || "");
        setContentHtml(post.content_html || "");
        setContentMd(post.content_md || "");
        setEditorMode(post.editor_mode === "markdown" ? "markdown" : "wysiwyg");
        setCoverUrl(post.cover_image_url || "");
        setCoverAlt(post.cover_image_alt || "");
        setCategoryId(post.category_id || "none");
        setAuthorName(post.author_name || "Tim Zona Service");
        setTagsInput(Array.isArray(post.tags) ? post.tags.join(", ") : "");
        setSeoTitle(post.seo_title || "");
        setSeoDescription(post.seo_description || "");
        setStatus(post.status || "draft");
        setPublishedAt(toDatetimeLocal(post.published_at));
      }
    } catch (err) {
      if (signal?.aborted || isAbortLikeError(err)) return;
      toast.error(err instanceof Error ? err.message : "Gagal memuat artikel");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [id, isNew]);

  useAbortableLoader((signal) => loadData(signal), {
    key: `${id || "new"}|${isNew}`,
    onFinally: () => setLoading(false),
  });

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!slugTouched) setSlug(slugifyClient(val));
  };

  const handleSave = async () => {
    if (!title.trim()) {
      toast.error("Judul artikel wajib diisi.");
      return;
    }
    if (status === "scheduled" && !publishedAt) {
      toast.error("Pilih jadwal tayang untuk status Scheduled.");
      return;
    }
    setSaving(true);
    try {
      const tags = tagsInput
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);

      const payload = {
        title: title.trim(),
        slug: slugifyClient(slug || title),
        excerpt: excerpt.trim(),
        content_html: contentHtml,
        content_md: contentMd,
        editor_mode: editorMode,
        cover_image_url: coverUrl.trim() || null,
        cover_image_alt: coverAlt.trim() || null,
        category_id: categoryId === "none" ? null : categoryId,
        author_name: authorName.trim() || "Tim Zona Service",
        tags,
        seo_title: seoTitle.trim() || null,
        seo_description: seoDescription.trim() || null,
        status,
        published_at: publishedAt ? new Date(publishedAt).toISOString() : null,
        change_summary: changeSummary.trim() || undefined,
      };

      if (isNew) {
        const created = await createBlogPost(payload);
        toast.success("Artikel baru berhasil disimpan.");
        navigate(`/dashboard/cms/blog/${created.id}`, { replace: true });
      } else if (id) {
        await updateBlogPost(id, payload);
        setChangeSummary("");
        toast.success("Perubahan artikel tersimpan.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan artikel");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-[1280px] mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              onClick={() => navigate("/dashboard/cms/blog")}
              className="rounded-xl h-9 w-9"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-semibold text-[#111111] tracking-[-0.02em]">
                  {isNew ? "Tulis Artikel Baru" : "Edit Artikel Blog"}
                </h1>
                <CmsStatusBadge status={status} />
              </div>
              <p className="text-xs text-[#737373] mt-0.5">
                Editor dual-mode (Visual WYSIWYG ↔ Markdown) dengan auto-revisi &amp; penjadwalan.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isNew && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRevOpen(true)}
                className="rounded-xl"
              >
                <History className="h-4 w-4 mr-1.5" /> Revisi
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPreviewOpen(true)}
              className="rounded-xl"
            >
              <Eye className="h-4 w-4 mr-1.5" /> Pratinjau
            </Button>
            <Button
              size="sm"
              disabled={saving}
              onClick={() => void handleSave()}
              className="rounded-xl bg-[#EE543D] hover:bg-[#D9442E] text-white"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> Menyimpan...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-1.5" /> Simpan
                </>
              )}
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center h-64 text-neutral-500">
            <Loader2 className="h-5 w-5 animate-spin mr-2" /> Memuat editor artikel...
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Main Column */}
            <div className="lg:col-span-8 space-y-4">
              <div className="rounded-2xl border border-neutral-200/80 bg-white p-5 space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="blog-title">Judul Artikel</Label>
                  <Input
                    id="blog-title"
                    value={title}
                    onChange={(e) => handleTitleChange(e.target.value)}
                    placeholder="Contoh: Kapan Waktu Ideal Ganti Thermal Paste Laptop?"
                    className="rounded-xl text-base font-medium h-11"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="blog-slug">Slug URL</Label>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-neutral-500 shrink-0">/blog/</span>
                    <Input
                      id="blog-slug"
                      value={slug}
                      onChange={(e) => {
                        setSlugTouched(true);
                        setSlug(e.target.value);
                      }}
                      placeholder="kapan-waktu-ideal-ganti-thermal-paste"
                      className="rounded-xl font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="blog-excerpt">Ringkasan Singkat (Excerpt)</Label>
                  <Textarea
                    id="blog-excerpt"
                    rows={2}
                    value={excerpt}
                    onChange={(e) => setExcerpt(e.target.value)}
                    placeholder="Ringkasan 1–2 kalimat yang tampil di daftar blog dan hasil pencarian."
                    className="rounded-xl"
                  />
                </div>
              </div>

              <RichTextEditor
                html={contentHtml}
                markdown={contentMd}
                mode={editorMode}
                onChange={(next) => {
                  setContentHtml(next.html);
                  setContentMd(next.markdown);
                  setEditorMode(next.mode);
                }}
              />
            </div>

            {/* Sidebar Column */}
            <div className="lg:col-span-4 space-y-4">
              {/* Publish Card */}
              <Card className="rounded-2xl border-neutral-200/80 shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold">Publikasi &amp; Jadwal</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1.5">
                    <Label>Status</Label>
                    <Select value={status} onValueChange={(v) => setStatus(v as CmsStatus)}>
                      <SelectTrigger className="rounded-xl">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="draft">Draft (Tersembunyi)</SelectItem>
                        <SelectItem value="scheduled">Scheduled (Terjadwal)</SelectItem>
                        <SelectItem value="published">Published (Tayang)</SelectItem>
                        <SelectItem value="archived">Archived (Arsip)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {(status === "scheduled" || status === "published") && (
                    <div className="space-y-1.5">
                      <Label>Tanggal Tayang</Label>
                      <Input
                        type="datetime-local"
                        value={publishedAt}
                        onChange={(e) => setPublishedAt(e.target.value)}
                        className="rounded-xl"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label>Catatan Revisi (opsional)</Label>
                    <Input
                      value={changeSummary}
                      onChange={(e) => setChangeSummary(e.target.value)}
                      placeholder="Contoh: Perbaikan harga & foto"
                      className="rounded-xl text-xs"
                    />
                  </div>
                </CardContent>
              </Card>

              {/* Cover Image */}
              <Card className="rounded-2xl border-neutral-200/80 shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold">Gambar Sampul (16:9 WebP)</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {coverUrl ? (
                    <div className="relative overflow-hidden rounded-xl border border-neutral-200 aspect-[16/9] bg-[#F6F6F6]">
                      <img
                        src={resolveCmsAssetUrl(coverUrl)}
                        alt={coverAlt || title}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setCoverUrl("")}
                        className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                        aria-label="Hapus cover"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setMediaOpen(true)}
                      className="w-full h-32 rounded-xl border-2 border-dashed border-neutral-300 bg-[#F6F6F6] hover:border-[#EE543D] flex flex-col items-center justify-center gap-1.5 text-neutral-500 text-xs cursor-pointer transition-colors"
                    >
                      <ImageIcon className="h-5 w-5" />
                      Pilih / Upload Cover WebP
                    </button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setMediaOpen(true)}
                    className="w-full rounded-xl"
                  >
                    Buka Media Library
                  </Button>
                  <Input
                    value={coverAlt}
                    onChange={(e) => setCoverAlt(e.target.value)}
                    placeholder="Alt text gambar sampul"
                    className="rounded-xl text-xs"
                  />
                </CardContent>
              </Card>

              {/* Taxonomy & Author */}
              <Card className="rounded-2xl border-neutral-200/80 shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold">Kategori, Penulis &amp; Tag</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1.5">
                    <Label>Kategori</Label>
                    <Select value={categoryId} onValueChange={setCategoryId}>
                      <SelectTrigger className="rounded-xl">
                        <SelectValue placeholder="Pilih kategori" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Tanpa Kategori</SelectItem>
                        {categories.map((cat) => (
                          <SelectItem key={cat.id} value={cat.id}>
                            {cat.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Nama Penulis</Label>
                    <Input
                      value={authorName}
                      onChange={(e) => setAuthorName(e.target.value)}
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tag (pisahkan dengan koma)</Label>
                    <Input
                      value={tagsInput}
                      onChange={(e) => setTagsInput(e.target.value)}
                      placeholder="laptop, thermal paste, tips"
                      className="rounded-xl text-xs"
                    />
                  </div>
                </CardContent>
              </Card>

              {/* SEO */}
              <Card className="rounded-2xl border-neutral-200/80 shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold">SEO Meta</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <Label>Meta Title</Label>
                      <span className="text-neutral-400">{seoTitle.length}/60</span>
                    </div>
                    <Input
                      value={seoTitle}
                      onChange={(e) => setSeoTitle(e.target.value)}
                      placeholder={title || "Judul SEO"}
                      className="rounded-xl text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <Label>Meta Description</Label>
                      <span className="text-neutral-400">{seoDescription.length}/160</span>
                    </div>
                    <Textarea
                      rows={2}
                      value={seoDescription}
                      onChange={(e) => setSeoDescription(e.target.value)}
                      placeholder={excerpt || "Deskripsi hasil pencarian"}
                      className="rounded-xl text-xs"
                    />
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </div>

      <MediaPickerDialog
        open={mediaOpen}
        onOpenChange={setMediaOpen}
        defaultFolder="blog"
        onSelect={(media) => {
          setCoverUrl(media.storage_path);
          if (media.alt_text && !coverAlt) setCoverAlt(media.alt_text);
        }}
      />

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="sm:max-w-3xl rounded-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Pratinjau Artikel</DialogTitle>
          </DialogHeader>
          <article className="space-y-4">
            {coverUrl && (
              <img
                src={resolveCmsAssetUrl(coverUrl)}
                alt={coverAlt || title}
                className="w-full max-h-72 object-cover rounded-2xl"
              />
            )}
            <h1 className="text-2xl sm:text-3xl font-semibold text-[#111111] tracking-tight">
              {title || "Judul Artikel"}
            </h1>
            <p className="text-xs text-[#737373]">
              Oleh {authorName || "Tim Zona Service"} • /blog/{slug || "slug"}
            </p>
            <div
              className="prose prose-neutral max-w-none prose-a:text-[#EE543D]"
              dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(contentHtml || "") }}
            />
          </article>
        </DialogContent>
      </Dialog>

      {!isNew && id && (
        <RevisionHistoryDrawer
          open={revOpen}
          onOpenChange={setRevOpen}
          entityType="blog_post"
          entityId={id}
          title={`Revisi: ${title}`}
          onRestored={() => void loadData()}
        />
      )}
    </DashboardLayout>
  );
}
