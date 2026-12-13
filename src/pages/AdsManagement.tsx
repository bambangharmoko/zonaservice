import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { useAuth } from "@/contexts/AuthContext";
import { useRealtimeSync } from "@/contexts/RealtimeProvider";
import {
  ADS_MAX_FILE_SIZE_BYTES,
  AdScheduleStatus,
  PublicAd,
  createPublicAd,
  deletePublicAd,
  getAdScheduleStatus,
  listAllAds,
  sanitizeTargetUrl,
  togglePublicAdStatus,
  updatePublicAd,
  validateAdImageFile,
} from "@/services/adsService";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { toast } from "sonner";
import {
  Calendar,
  Edit,
  ExternalLink,
  Eye,
  ImagePlus,
  Link2,
  Loader2,
  Megaphone,
  MousePointerClick,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  UploadCloud,
} from "lucide-react";

type FilterTab = "all" | "active" | "inactive" | "scheduled_or_expired";

function toDateInputValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // Format in local YYYY-MM-DD
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toStartIsoWita(dateStr: string): string | null {
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  return `${trimmed}T00:00:00+08:00`;
}

function toEndIsoWita(dateStr: string): string | null {
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  return `${trimmed}T23:59:59+08:00`;
}

function formatDateId(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function StatusBadgePill({ status }: { status: AdScheduleStatus }) {
  switch (status) {
    case "active":
      return (
        <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20">
          Aktif
        </Badge>
      );
    case "scheduled":
      return (
        <Badge className="bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30 hover:bg-blue-500/20">
          Terjadwal
        </Badge>
      );
    case "expired":
      return (
        <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/20">
          Kedaluwarsa
        </Badge>
      );
    default:
      return (
        <Badge variant="secondary" className="bg-muted text-muted-foreground border-border">
          Nonaktif
        </Badge>
      );
  }
}

export default function AdsManagement() {
  const { user, hasRole } = useAuth();
  const canManageAds = hasRole("owner") || hasRole("admin") || hasRole("finance");

  const [ads, setAds] = useState<PublicAd[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Form Modal State (Add & Edit)
  const [formOpen, setFormOpen] = useState(false);
  const [editingAd, setEditingAd] = useState<PublicAd | null>(null);
  const [title, setTitle] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [dragOver, setDragOver] = useState(false);
  const [saving, setSaving] = useState(false);

  // Delete Confirmation State
  const [deleteTarget, setDeleteTarget] = useState<PublicAd | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const revokeObjectPreview = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => revokeObjectPreview();
  }, [revokeObjectPreview]);

  const fetchAds = useCallback(
    async (showInitialLoader = false) => {
      if (!canManageAds) {
        setLoading(false);
        return;
      }
      if (showInitialLoader) setLoading(true);
      else setRefreshing(true);

      try {
        const list = await listAllAds();
        setAds(list);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Gagal memuat data iklan.";
        toast.error(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canManageAds]
  );

  useEffect(() => {
    void fetchAds(true);
  }, [fetchAds]);

  useRealtimeSync(
    ["public_ads"],
    () => {
      void fetchAds(false);
    },
    { enabled: canManageAds, debounceMs: 200 }
  );

  const stats = useMemo(() => {
    let activeNow = 0;
    let totalViews = 0;
    let totalClicks = 0;

    for (const ad of ads) {
      if (getAdScheduleStatus(ad) === "active") activeNow += 1;
      totalViews += ad.view_count || 0;
      totalClicks += ad.click_count || 0;
    }

    return {
      total: ads.length,
      activeNow,
      totalViews,
      totalClicks,
    };
  }, [ads]);

  const filteredAds = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ads.filter((ad) => {
      const st = getAdScheduleStatus(ad);
      if (filterTab === "active" && st !== "active") return false;
      if (filterTab === "inactive" && st !== "inactive") return false;
      if (filterTab === "scheduled_or_expired" && st !== "scheduled" && st !== "expired") {
        return false;
      }
      if (!q) return true;
      return (
        ad.title.toLowerCase().includes(q) ||
        (ad.target_url || "").toLowerCase().includes(q)
      );
    });
  }, [ads, filterTab, search]);

  const openCreateModal = () => {
    revokeObjectPreview();
    setEditingAd(null);
    setTitle("");
    setTargetUrl("");
    setIsActive(true);
    setStartDate("");
    setEndDate("");
    setSelectedFile(null);
    setPreviewUrl("");
    setFormOpen(true);
  };

  const openEditModal = (ad: PublicAd) => {
    revokeObjectPreview();
    setEditingAd(ad);
    setTitle(ad.title);
    setTargetUrl(ad.target_url || "");
    setIsActive(ad.is_active);
    setStartDate(toDateInputValue(ad.start_date));
    setEndDate(toDateInputValue(ad.end_date));
    setSelectedFile(null);
    setPreviewUrl(ad.image_url);
    setFormOpen(true);
  };

  const handleCloseFormModal = (open: boolean) => {
    if (saving) return;
    if (!open) {
      revokeObjectPreview();
      setSelectedFile(null);
    }
    setFormOpen(open);
  };

  const handlePickFile = (file: File | null | undefined) => {
    if (!file) return;
    const err = validateAdImageFile(file);
    if (err) {
      toast.error(err);
      return;
    }
    revokeObjectPreview();
    const localUrl = URL.createObjectURL(file);
    objectUrlRef.current = localUrl;
    setSelectedFile(file);
    setPreviewUrl(localUrl);
  };

  const handleSaveAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAds) {
      toast.error("Akses ditolak (403): Role Anda tidak diizinkan mengelola Ads.");
      return;
    }

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      toast.error("Judul kampanye iklan wajib diisi.");
      return;
    }

    if (!editingAd && !selectedFile) {
      toast.error("Silakan upload gambar banner iklan terlebih dahulu.");
      return;
    }

    if (targetUrl.trim() && !sanitizeTargetUrl(targetUrl)) {
      toast.error("Tautan Tujuan tidak valid. Gunakan URL http:// atau https://.");
      return;
    }

    if (startDate && endDate && endDate < startDate) {
      toast.error("Tanggal Berakhir tidak boleh lebih awal dari Tanggal Mulai.");
      return;
    }

    setSaving(true);
    try {
      const startIso = toStartIsoWita(startDate);
      const endIso = toEndIsoWita(endDate);

      if (editingAd) {
        await updatePublicAd({
          id: editingAd.id,
          title: cleanTitle,
          existingImageUrl: editingAd.image_url,
          existingStoragePath: editingAd.storage_path,
          newFile: selectedFile,
          targetUrl: targetUrl.trim() || null,
          isActive,
          startDate: startIso,
          endDate: endIso,
        });
        toast.success(`Iklan "${cleanTitle}" berhasil diperbarui.`);
      } else {
        await createPublicAd({
          title: cleanTitle,
          file: selectedFile!,
          targetUrl: targetUrl.trim() || null,
          isActive,
          startDate: startIso,
          endDate: endIso,
          createdBy: user?.id || null,
        });
        toast.success(`Iklan "${cleanTitle}" berhasil ditambahkan.`);
      }

      revokeObjectPreview();
      setFormOpen(false);
      await fetchAds(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal menyimpan iklan.";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (ad: PublicAd, nextVal: boolean) => {
    if (!canManageAds) return;
    setTogglingId(ad.id);
    try {
      const updated = await togglePublicAdStatus(ad.id, nextVal);
      setAds((prev) => prev.map((item) => (item.id === ad.id ? updated : item)));
      toast.success(
        nextVal
          ? `Iklan "${ad.title}" diaktifkan untuk halaman publik.`
          : `Iklan "${ad.title}" dinonaktifkan.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal mengubah status iklan.";
      toast.error(msg);
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canManageAds) return;
    setDeleting(true);
    try {
      await deletePublicAd(deleteTarget);
      setAds((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      toast.success(`Iklan "${deleteTarget.title}" & gambar storage berhasil dihapus.`);
      setDeleteTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal menghapus iklan.";
      toast.error(msg);
    } finally {
      setDeleting(false);
    }
  };

  if (!canManageAds) {
    return (
      <DashboardLayout>
        <div className="max-w-xl mx-auto mt-12">
          <Card className="border-destructive/30">
            <CardContent className="p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
                <ShieldAlert className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-bold">Akses Ditolak (403 Forbidden)</h2>
              <p className="text-sm text-muted-foreground">
                Halaman pengelolaan Ads halaman publik hanya dapat diakses oleh role Admin, Finance, dan Owner.
              </p>
            </CardContent>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="space-y-6 max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
                <Megaphone className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight">Manajemen Ads Publik</h1>
                <p className="text-sm text-muted-foreground">
                  Kelola banner pop-up promo yang tampil eksklusif untuk pengunjung halaman awal (belum login).
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchAds(false)}
              disabled={refreshing || loading}
              className="gap-1.5"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
              Muat Ulang
            </Button>
            <Button size="sm" onClick={openCreateModal} className="gap-1.5">
              <Plus className="h-4 w-4" />
              Tambah Iklan
            </Button>
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Card>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground font-medium">Total Kampanye</p>
                <p className="text-2xl font-bold mt-1">{stats.total}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-primary/10 text-primary">
                <Megaphone className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground font-medium">Tayang Saat Ini</p>
                <p className="text-2xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">
                  {stats.activeNow}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Sparkles className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground font-medium">Total Tayang</p>
                <p className="text-2xl font-bold mt-1">{stats.totalViews.toLocaleString("id-ID")}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <Eye className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground font-medium">Total Klik CTA</p>
                <p className="text-2xl font-bold mt-1">{stats.totalClicks.toLocaleString("id-ID")}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400">
                <MousePointerClick className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Search & Filter Toolbar */}
        <Card>
          <CardContent className="p-3 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari judul kampanye atau tautan CTA..."
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "Semua" },
                  { id: "active", label: "Aktif" },
                  { id: "scheduled_or_expired", label: "Terjadwal / Berakhir" },
                  { id: "inactive", label: "Nonaktif" },
                ] as const
              ).map((tab) => (
                <Button
                  key={tab.id}
                  type="button"
                  size="sm"
                  variant={filterTab === tab.id ? "default" : "outline"}
                  onClick={() => setFilterTab(tab.id)}
                  className="text-xs h-8"
                >
                  {tab.label}
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Ad Cards Grid */}
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
            <p className="text-sm">Memuat daftar banner iklan...</p>
          </div>
        ) : filteredAds.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="py-14 px-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-muted flex items-center justify-center mx-auto text-muted-foreground">
                <ImagePlus className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-semibold">
                  {ads.length === 0 ? "Belum Ada Iklan Pop-Up" : "Tidak Ada Iklan yang Cocok"}
                </h3>
                <p className="text-sm text-muted-foreground max-w-md mx-auto">
                  {ads.length === 0
                    ? "Tambahkan banner promo gambar untuk ditampilkan secara otomatis kepada pengunjung halaman awal yang belum login."
                    : "Coba ubah kata kunci pencarian atau filter status di atas."}
                </p>
              </div>
              {ads.length === 0 && (
                <Button onClick={openCreateModal} className="gap-1.5 mt-2">
                  <Plus className="h-4 w-4" />
                  Buat Iklan Pertama
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredAds.map((ad) => {
              const scheduleStatus = getAdScheduleStatus(ad);
              const safeUrl = sanitizeTargetUrl(ad.target_url);

              return (
                <Card key={ad.id} className="overflow-hidden flex flex-col border-border/80">
                  {/* Thumbnail Preview */}
                  <div className="relative aspect-video bg-muted/50 border-b border-border overflow-hidden">
                    <img
                      src={ad.image_url}
                      alt={ad.title}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                    <div className="absolute top-2.5 left-2.5">
                      <StatusBadgePill status={scheduleStatus} />
                    </div>
                  </div>

                  {/* Body */}
                  <CardContent className="p-4 flex-1 flex flex-col gap-3">
                    <div>
                      <h3 className="font-semibold text-base leading-snug line-clamp-2">
                        {ad.title}
                      </h3>
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1.5">
                        <Calendar className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {ad.start_date || ad.end_date
                            ? `${ad.start_date ? formatDateId(ad.start_date) : "Sekarang"} s/d ${
                                ad.end_date ? formatDateId(ad.end_date) : "Seterusnya"
                              }`
                            : "Tayang terus selama status Aktif"}
                        </span>
                      </div>
                    </div>

                    {/* CTA URL */}
                    <div className="text-xs">
                      {safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-primary hover:underline max-w-full"
                        >
                          <Link2 className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{safeUrl}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <Link2 className="h-3.5 w-3.5 shrink-0" />
                          Banner informasi statis (tanpa tautan)
                        </span>
                      )}
                    </div>

                    {/* Metrics */}
                    <div className="flex items-center gap-4 text-xs text-muted-foreground pt-1">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="h-3.5 w-3.5" />
                        {(ad.view_count || 0).toLocaleString("id-ID")} tayang
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MousePointerClick className="h-3.5 w-3.5" />
                        {(ad.click_count || 0).toLocaleString("id-ID")} klik
                      </span>
                    </div>

                    {/* Footer Controls */}
                    <div className="mt-auto pt-3 border-t border-border flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={ad.is_active}
                          disabled={togglingId === ad.id}
                          onCheckedChange={(checked) => void handleToggleActive(ad, checked)}
                          aria-label={`Aktifkan iklan ${ad.title}`}
                        />
                        <span className="text-xs font-medium">
                          {ad.is_active ? "Aktif" : "Nonaktif"}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEditModal(ad)}
                          className="h-8 px-2.5 gap-1"
                        >
                          <Edit className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setDeleteTarget(ad)}
                          className="h-8 px-2.5 text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/20"
                          aria-label={`Hapus iklan ${ad.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <Dialog open={formOpen} onOpenChange={handleCloseFormModal}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Megaphone className="h-5 w-5 text-primary" />
              {editingAd ? "Edit Iklan Pop-Up" : "Tambah Iklan Pop-Up Baru"}
            </DialogTitle>
            <DialogDescription>
              Banner iklan akan muncul otomatis dalam bentuk modal pop-up pada halaman awal untuk pengunjung yang belum login.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveAd} className="space-y-4">
            {/* Image Upload & Live Preview */}
            <div className="space-y-2">
              <Label>
                Gambar Banner Iklan {!editingAd && <span className="text-destructive">*</span>}
              </Label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  handlePickFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  handlePickFile(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`relative rounded-xl border-2 border-dashed transition-colors cursor-pointer overflow-hidden ${
                  dragOver
                    ? "border-primary bg-primary/5"
                    : "border-border hover:border-primary/60 bg-muted/30"
                }`}
              >
                {previewUrl ? (
                  <div className="relative">
                    <img
                      src={previewUrl}
                      alt="Preview banner iklan"
                      className="w-full max-h-64 object-contain bg-black/80"
                    />
                    <div className="p-2.5 bg-background/95 border-t border-border flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-muted-foreground">
                        {selectedFile
                          ? `${selectedFile.name} (${formatFileSize(selectedFile.size)})`
                          : "Gambar tersimpan saat ini"}
                      </span>
                      <Button type="button" variant="secondary" size="sm" className="h-7 text-xs shrink-0">
                        Ganti Gambar
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="py-10 px-4 flex flex-col items-center justify-center text-center gap-2">
                    <div className="p-3 rounded-full bg-primary/10 text-primary">
                      <UploadCloud className="h-6 w-6" />
                    </div>
                    <div>
                      <p className="text-sm font-medium">
                        Klik atau seret gambar banner ke sini
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Format JPG, PNG, atau WEBP • Maksimal {formatFileSize(ADS_MAX_FILE_SIZE_BYTES)}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Campaign Title */}
            <div className="space-y-1.5">
              <Label htmlFor="ad-title">
                Judul / Nama Kampanye Iklan <span className="text-destructive">*</span>
              </Label>
              <Input
                id="ad-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Promo Cleaning & Repasta Akhir Tahun"
                required
              />
            </div>

            {/* Target URL */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="ad-target-url">Tautan Tujuan / Link CTA (Opsional)</Label>
                <button
                  type="button"
                  onClick={() =>
                    setTargetUrl(
                      "https://wa.me/6285117081297?text=Halo%20Zona%20Service%20Balikpapan,%20saya%20tertarik%20dengan%20promo%20di%20website."
                    )
                  }
                  className="text-[11px] font-medium text-primary hover:underline"
                >
                  Isi Link WhatsApp Promo
                </button>
              </div>
              <Input
                id="ad-target-url"
                type="url"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                placeholder="https://wa.me/6285117081297?text=..."
              />
              <p className="text-[11px] text-muted-foreground">
                Kosongkan jika gambar hanya tampil sebagai info statis tanpa redirect saat diklik.
              </p>
            </div>

            {/* Schedule Dates */}
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ad-start-date">Tanggal Mulai (Opsional)</Label>
                <div className="flex items-center gap-1.5">
                  <Input
                    id="ad-start-date"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                  {startDate && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setStartDate("")}
                      className="px-2 text-xs"
                    >
                      Reset
                    </Button>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ad-end-date">Tanggal Berakhir (Opsional)</Label>
                <div className="flex items-center gap-1.5">
                  <Input
                    id="ad-end-date"
                    type="date"
                    value={endDate}
                    min={startDate || undefined}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                  {endDate && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setEndDate("")}
                      className="px-2 text-xs"
                    >
                      Reset
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Active Toggle */}
            <div className="flex items-center justify-between rounded-xl border border-border p-3.5 bg-muted/20">
              <div className="space-y-0.5">
                <Label htmlFor="ad-active-switch" className="text-sm font-medium cursor-pointer">
                  Status Tayang Iklan
                </Label>
                <p className="text-xs text-muted-foreground">
                  {isActive
                    ? "Aktif — langsung tampil di halaman awal (sesuai jadwal jika diisi)."
                    : "Nonaktif — tersimpan sebagai draft dan tidak muncul ke publik."}
                </p>
              </div>
              <Switch
                id="ad-active-switch"
                checked={isActive}
                onCheckedChange={setIsActive}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleCloseFormModal(false)}
                disabled={saving}
              >
                Batal
              </Button>
              <Button type="submit" disabled={saving} className="gap-1.5">
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {editingAd ? "Simpan Perubahan" : "Terbitkan Iklan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation AlertDialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Iklan Pop-Up?</AlertDialogTitle>
            <AlertDialogDescription>
              Iklan <strong>{deleteTarget?.title}</strong> beserta file gambarnya di storage akan dihapus permanen dan tidak bisa dikembalikan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 gap-1.5"
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
              Ya, Hapus Permanen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}
