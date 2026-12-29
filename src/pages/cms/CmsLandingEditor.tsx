import { useCallback, useEffect, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SortableList } from "@/components/cms/SortableList";
import { MediaPickerDialog } from "@/components/cms/MediaPickerDialog";
import { RevisionHistoryDrawer } from "@/components/cms/RevisionHistoryDrawer";
import { CmsStatusBadge } from "./CmsStatusBadge";
import {
  createLandingItem,
  deleteLandingItem,
  getCmsSetting,
  listLandingItems,
  reorderCmsItems,
  resolveCmsAssetUrl,
  toDatetimeLocal,
  updateCmsSetting,
  updateLandingItem,
} from "@/services/cms/cmsService";
import { clearLandingContentCache, DEFAULT_LANDING_SETTINGS } from "@/hooks/useLandingContent";
import { STORE_INFO } from "@/components/landing/landingData";
import type {
  CmsEntityType,
  CmsLandingItem,
  CmsLandingSection,
  CmsStatus,
  LandingSettings,
  StoreInfo,
} from "@/services/cms/types";
import {
  Edit,
  History,
  Image as ImageIcon,
  Loader2,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { isAbortLikeError } from "@/lib/resilientFetch";
import { useAbortableLoader } from "@/hooks/useAbortableLoader";

const SECTION_TABS: Array<{ section: CmsLandingSection; label: string }> = [
  { section: "nav_link", label: "Navigasi" },
  { section: "workflow_card", label: "Alur Servis" },
  { section: "faq", label: "FAQ" },
  { section: "featured_service", label: "Layanan" },
  { section: "cost_guide", label: "Panduan Biaya" },
];

const COLOR_SWATCHES = [
  { label: "Abu Soft", bg: "#EAEAEA", swirl: "rgba(0,0,0,0.05)" },
  { label: "Krem Hangat", bg: "#EFE0C3", swirl: "rgba(181,148,91,0.18)" },
  { label: "Sage Hijau", bg: "#DBE4CA", swirl: "rgba(118,142,88,0.18)" },
  { label: "Biru Lembut", bg: "#DCE8F2", swirl: "rgba(77,125,168,0.16)" },
];

interface ItemFormState {
  id?: string;
  section: CmsLandingSection;
  slug: string;
  title: string;
  subtitle: string;
  body: string;
  image_url: string;
  image_alt: string;
  status: CmsStatus;
  published_at: string;
  meta: Record<string, unknown>;
}

export default function CmsLandingEditor() {
  const [settings, setSettings] = useState<LandingSettings>(DEFAULT_LANDING_SETTINGS);
  const [storeInfo, setStoreInfo] = useState<StoreInfo>(STORE_INFO);
  const [items, setItems] = useState<CmsLandingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [itemForm, setItemForm] = useState<ItemFormState | null>(null);
  const [savingItem, setSavingItem] = useState(false);
  const [bulletsText, setBulletsText] = useState("");

  const [mediaTarget, setMediaTarget] = useState<
    "hero_image" | "bottom_cta_image" | "item_image" | null
  >(null);

  const [revDrawer, setRevDrawer] = useState<{
    open: boolean;
    entityType: CmsEntityType;
    entityId: string | null;
    title: string;
  }>({ open: false, entityType: "site_setting", entityId: null, title: "Riwayat Revisi" });

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const [sRes, storeRes, allItems] = await Promise.all([
        getCmsSetting<Partial<LandingSettings>>("landing_settings", { signal }),
        getCmsSetting<Partial<StoreInfo>>("store_info", { signal }),
        listLandingItems(undefined, { signal }),
      ]);
      if (signal?.aborted) return;
      setSettings({ ...DEFAULT_LANDING_SETTINGS, ...(sRes?.data || {}) });
      setStoreInfo({ ...STORE_INFO, ...(storeRes?.data || {}) });
      setItems(allItems || []);
    } catch (err) {
      if (signal?.aborted || isAbortLikeError(err)) return;
      toast.error(err instanceof Error ? err.message : "Gagal memuat konten landing page");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useAbortableLoader((signal) => loadAll(signal), {
    key: "cms-landing-editor",
    onStart: () => setLoading(true),
    onFinally: () => setLoading(false),
  });

  const handleSaveSetting = async (key: "landing_settings" | "store_info") => {
    setSavingSettings(true);
    try {
      const payload = key === "landing_settings" ? settings : storeInfo;
      await updateCmsSetting(
        key,
        payload as unknown as Record<string, unknown>,
        key === "landing_settings" ? "Update teks & hero landing page" : "Update info toko & peta"
      );
      clearLandingContentCache();
      toast.success("Pengaturan berhasil disimpan & dipublikasikan.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan pengaturan");
    } finally {
      setSavingSettings(false);
    }
  };

  const openCreateItem = (section: CmsLandingSection) => {
    setBulletsText("");
    setItemForm({
      section,
      slug: "",
      title: "",
      subtitle: "",
      body: "",
      image_url: "",
      image_alt: "",
      status: "published",
      published_at: "",
      meta:
        section === "featured_service"
          ? { accentBg: "#EAEAEA", swirlColor: "rgba(0,0,0,0.05)", cta_url: "" }
          : section === "workflow_card"
          ? { pill: "Info", action: "external-link", cta_url: "" }
          : section === "nav_link"
          ? { href: "#alur-servis" }
          : section === "cost_guide"
          ? { number: "04", cta_url: "" }
          : {},
    });
    setItemDialogOpen(true);
  };

  const openEditItem = (item: CmsLandingItem) => {
    const rawBullets = Array.isArray(item.meta?.bullets)
      ? (item.meta.bullets as Array<{ label: string; text: string }>)
          .map((b) => `${b.label} | ${b.text}`)
          .join("\n")
      : "";
    setBulletsText(rawBullets);
    setItemForm({
      id: item.id,
      section: item.section,
      slug: item.slug,
      title: item.title,
      subtitle: item.subtitle || "",
      body: item.body || "",
      image_url: item.image_url || "",
      image_alt: item.image_alt || "",
      status: item.status,
      published_at: toDatetimeLocal(item.published_at),
      meta: { ...(item.meta || {}) },
    });
    setItemDialogOpen(true);
  };

  const handleSaveItem = async () => {
    if (!itemForm) return;
    if (!itemForm.title.trim()) {
      toast.error("Judul wajib diisi.");
      return;
    }
    setSavingItem(true);
    try {
      const nextMeta = { ...itemForm.meta };
      if (itemForm.section === "faq") {
        const parsed = bulletsText
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => {
            const [label, ...rest] = line.split("|");
            return { label: label.trim(), text: rest.join("|").trim() };
          })
          .filter((b) => b.label);
        nextMeta.bullets = parsed.length > 0 ? parsed : undefined;
      }

      const payload = {
        section: itemForm.section,
        slug: itemForm.slug.trim() || undefined,
        title: itemForm.title.trim(),
        subtitle: itemForm.subtitle.trim() || null,
        body: itemForm.body.trim() || null,
        image_url: itemForm.image_url.trim() || null,
        image_alt: itemForm.image_alt.trim() || null,
        status: itemForm.status,
        published_at: itemForm.published_at ? new Date(itemForm.published_at).toISOString() : null,
        meta: nextMeta,
      };

      if (itemForm.id) {
        const updated = await updateLandingItem(itemForm.id, payload);
        setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
        toast.success("Item berhasil diperbarui.");
      } else {
        const created = await createLandingItem(payload);
        setItems((prev) => [...prev, created]);
        toast.success("Item baru ditambahkan.");
      }
      clearLandingContentCache();
      setItemDialogOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan item");
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteItem = async (id: string) => {
    try {
      await deleteLandingItem(id);
      setItems((prev) => prev.filter((it) => it.id !== id));
      clearLandingContentCache();
      toast.success("Item dihapus.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus item");
    }
  };

  const handleReorder = async (section: CmsLandingSection, ids: string[], reordered: CmsLandingItem[]) => {
    setItems((prev) => {
      const others = prev.filter((i) => i.section !== section);
      return [...others, ...reordered];
    });
    try {
      await reorderCmsItems({ target: "landing_items", section, ids });
      clearLandingContentCache();
      toast.success("Urutan disimpan.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan urutan");
      void loadAll();
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-[1200px] mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-foreground tracking-[-0.02em]">
              Studio Landing Page
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              Seret ikon pegangan (⋮⋮) untuk mengurutkan item, atur status Draft/Scheduled/Published, dan pantau riwayat revisi.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center h-48 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin mr-2" /> Memuat konten landing page...
          </div>
        ) : (
          <Tabs defaultValue="settings" className="space-y-5">
            <TabsList className="flex flex-wrap h-auto gap-1 bg-[#F0F0F0] p-1 rounded-xl">
              <TabsTrigger value="settings" className="rounded-lg text-xs">Hero &amp; Teks</TabsTrigger>
              <TabsTrigger value="store" className="rounded-lg text-xs">Info Toko</TabsTrigger>
              {SECTION_TABS.map((t) => (
                <TabsTrigger key={t.section} value={t.section} className="rounded-lg text-xs">
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>

            {/* Tab: Hero & Headings */}
            <TabsContent value="settings">
              <Card className="rounded-2xl border-border shadow-none">
                <CardHeader className="flex flex-row items-center justify-between gap-3">
                  <CardTitle className="text-base">Hero, Heading Section &amp; Footer</CardTitle>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setRevDrawer({
                          open: true,
                          entityType: "site_setting",
                          entityId: "landing_settings",
                          title: "Revisi Hero & Teks",
                        })
                      }
                      className="rounded-xl"
                    >
                      <History className="h-4 w-4 mr-1.5" /> Revisi
                    </Button>
                    <Button
                      size="sm"
                      disabled={savingSettings}
                      onClick={() => void handleSaveSetting("landing_settings")}
                      className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
                    >
                      <Save className="h-4 w-4 mr-1.5" />
                      {savingSettings ? "Menyimpan..." : "Simpan"}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5 md:col-span-2">
                    <Label>SEO Meta Title (opsional)</Label>
                    <Input
                      value={settings.seo_title || ""}
                      onChange={(e) => setSettings({ ...settings, seo_title: e.target.value })}
                      placeholder="Servis Laptop & PC Balikpapan | Zona Service — Lacak Tiket Servis"
                      className="rounded-xl"
                    />
                    <p className="text-[11px] text-muted-foreground">Ideal 50–60 karakter untuk judul hasil pencarian Google.</p>
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <Label>SEO Meta Description (opsional)</Label>
                    <Textarea
                      rows={2}
                      value={settings.seo_description || ""}
                      onChange={(e) => setSettings({ ...settings, seo_description: e.target.value })}
                      placeholder="Zona Service Balikpapan — layanan servis laptop, PC, dan printer terpercaya..."
                      className="rounded-xl"
                    />
                    <p className="text-[11px] text-muted-foreground">Ideal 140–160 karakter untuk deskripsi hasil pencarian Google.</p>
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <Label>Judul Hero Utama</Label>
                    <Input
                      value={settings.hero_title}
                      onChange={(e) => setSettings({ ...settings, hero_title: e.target.value })}
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <Label>Subjudul Hero</Label>
                    <Textarea
                      rows={2}
                      value={settings.hero_subtitle}
                      onChange={(e) => setSettings({ ...settings, hero_subtitle: e.target.value })}
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Gambar Background Hero</Label>
                    <div className="flex gap-2">
                      <Input
                        value={settings.hero_image}
                        onChange={(e) => setSettings({ ...settings, hero_image: e.target.value })}
                        className="rounded-xl"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setMediaTarget("hero_image")}
                        className="rounded-xl shrink-0"
                      >
                        <ImageIcon className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Label Tombol Lacak</Label>
                    <Input
                      value={settings.tracking_cta_label}
                      onChange={(e) =>
                        setSettings({ ...settings, tracking_cta_label: e.target.value })
                      }
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Heading Alur Servis</Label>
                    <Input
                      value={settings.workflow_heading}
                      onChange={(e) =>
                        setSettings({ ...settings, workflow_heading: e.target.value })
                      }
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Heading FAQ</Label>
                    <Input
                      value={settings.faq_heading}
                      onChange={(e) => setSettings({ ...settings, faq_heading: e.target.value })}
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Heading Layanan</Label>
                    <Input
                      value={settings.services_heading}
                      onChange={(e) =>
                        setSettings({ ...settings, services_heading: e.target.value })
                      }
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Heading Panduan Biaya</Label>
                    <Input
                      value={settings.cost_guides_heading}
                      onChange={(e) =>
                        setSettings({ ...settings, cost_guides_heading: e.target.value })
                      }
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <Label>Judul Banner CTA Bawah</Label>
                    <Input
                      value={settings.bottom_cta_title}
                      onChange={(e) =>
                        setSettings({ ...settings, bottom_cta_title: e.target.value })
                      }
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Gambar Banner CTA Bawah</Label>
                    <div className="flex gap-2">
                      <Input
                        value={settings.bottom_cta_image}
                        onChange={(e) =>
                          setSettings({ ...settings, bottom_cta_image: e.target.value })
                        }
                        className="rounded-xl"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setMediaTarget("bottom_cta_image")}
                        className="rounded-xl shrink-0"
                      >
                        <ImageIcon className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tagline Footer</Label>
                    <Input
                      value={settings.footer_tagline}
                      onChange={(e) =>
                        setSettings({ ...settings, footer_tagline: e.target.value })
                      }
                      className="rounded-xl"
                    />
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Tab: Store Info */}
            <TabsContent value="store">
              <Card className="rounded-2xl border-border shadow-none">
                <CardHeader className="flex flex-row items-center justify-between gap-3">
                  <CardTitle className="text-base">Informasi Toko &amp; Google Maps</CardTitle>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setRevDrawer({
                          open: true,
                          entityType: "site_setting",
                          entityId: "store_info",
                          title: "Revisi Info Toko",
                        })
                      }
                      className="rounded-xl"
                    >
                      <History className="h-4 w-4 mr-1.5" /> Revisi
                    </Button>
                    <Button
                      size="sm"
                      disabled={savingSettings}
                      onClick={() => void handleSaveSetting("store_info")}
                      className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
                    >
                      <Save className="h-4 w-4 mr-1.5" /> Simpan
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label>Nama Brand</Label>
                    <Input value={storeInfo.brand} onChange={(e) => setStoreInfo({ ...storeInfo, brand: e.target.value })} className="rounded-xl" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Kota</Label>
                    <Input value={storeInfo.city} onChange={(e) => setStoreInfo({ ...storeInfo, city: e.target.value })} className="rounded-xl" />
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <Label>Alamat Lengkap</Label>
                    <Input value={storeInfo.address} onChange={(e) => setStoreInfo({ ...storeInfo, address: e.target.value })} className="rounded-xl" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Nomor WhatsApp / Telepon (Tampilan)</Label>
                    <Input value={storeInfo.phoneDisplay} onChange={(e) => setStoreInfo({ ...storeInfo, phoneDisplay: e.target.value })} className="rounded-xl" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>URL WhatsApp</Label>
                    <Input value={storeInfo.whatsappUrl} onChange={(e) => setStoreInfo({ ...storeInfo, whatsappUrl: e.target.value })} className="rounded-xl" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Email Resmi</Label>
                    <Input value={storeInfo.email} onChange={(e) => setStoreInfo({ ...storeInfo, email: e.target.value })} className="rounded-xl" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Jam Buka</Label>
                    <Input value={storeInfo.hoursOpen} onChange={(e) => setStoreInfo({ ...storeInfo, hoursOpen: e.target.value })} className="rounded-xl" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Link Google Maps</Label>
                    <Input value={storeInfo.mapsUrl} onChange={(e) => setStoreInfo({ ...storeInfo, mapsUrl: e.target.value })} className="rounded-xl" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>URL Embed Peta</Label>
                    <Input value={storeInfo.mapsEmbedUrl} onChange={(e) => setStoreInfo({ ...storeInfo, mapsEmbedUrl: e.target.value })} className="rounded-xl" />
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Tabs: Ordered Landing Item Collections */}
            {SECTION_TABS.map(({ section, label }) => {
              const sectionItems = items
                .filter((i) => i.section === section)
                .sort((a, b) => a.sort_order - b.sort_order);
              return (
                <TabsContent key={section} value={section}>
                  <Card className="rounded-2xl border-border shadow-none">
                    <CardHeader className="flex flex-row items-center justify-between gap-3">
                      <div>
                        <CardTitle className="text-base">{label}</CardTitle>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {sectionItems.length} item • Seret untuk mengubah urutan tampilan
                        </p>
                      </div>
                      <Button
                        size="sm"
                        onClick={() => openCreateItem(section)}
                        className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
                      >
                        <Plus className="h-4 w-4 mr-1.5" /> Tambah {label}
                      </Button>
                    </CardHeader>
                    <CardContent>
                      {sectionItems.length === 0 ? (
                        <div className="rounded-xl bg-muted/60 p-8 text-center text-sm text-muted-foreground">
                          Belum ada item di section {label}.
                        </div>
                      ) : (
                        <SortableList
                          items={sectionItems}
                          onReorder={(ids, next) => void handleReorder(section, ids, next)}
                          renderItem={(item, dragHandle) => (
                            <div className="flex items-center gap-3 p-3 rounded-xl border border-border bg-card">
                              {dragHandle}
                              {item.image_url && (
                                <img
                                  src={resolveCmsAssetUrl(item.image_url)}
                                  alt={item.image_alt || item.title}
                                  className="w-12 h-12 rounded-lg object-cover shrink-0 bg-muted/60"
                                  loading="lazy"
                                  decoding="async"
                                />
                              )}
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <p className="text-sm font-medium text-foreground truncate">
                                    {item.title}
                                  </p>
                                  <CmsStatusBadge status={item.status} />
                                </div>
                                <p className="text-xs text-muted-foreground truncate mt-0.5">
                                  {section === "nav_link"
                                    ? String(item.meta?.href || "")
                                    : item.body || item.subtitle || item.slug}
                                </p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 rounded-lg"
                                  onClick={() =>
                                    setRevDrawer({
                                      open: true,
                                      entityType: "landing_item",
                                      entityId: item.id,
                                      title: `Revisi: ${item.title}`,
                                    })
                                  }
                                  title="Riwayat revisi"
                                >
                                  <History className="h-4 w-4 text-muted-foreground" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 rounded-lg"
                                  onClick={() => openEditItem(item)}
                                  title="Edit"
                                >
                                  <Edit className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 rounded-lg text-destructive"
                                  onClick={() => void handleDeleteItem(item.id)}
                                  title="Hapus"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            </div>
                          )}
                        />
                      )}
                    </CardContent>
                  </Card>
                </TabsContent>
              );
            })}
          </Tabs>
        )}
      </div>

      {/* Create/Edit Landing Item Dialog */}
      <Dialog open={itemDialogOpen} onOpenChange={setItemDialogOpen}>
        <DialogContent className="sm:max-w-xl rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{itemForm?.id ? "Edit Item Landing" : "Tambah Item Landing"}</DialogTitle>
          </DialogHeader>
          {itemForm && (
            <div className="space-y-3.5">
              <div className="space-y-1.5">
                <Label>Judul / Label</Label>
                <Input
                  value={itemForm.title}
                  onChange={(e) => setItemForm({ ...itemForm, title: e.target.value })}
                  className="rounded-xl"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Status</Label>
                  <Select
                    value={itemForm.status}
                    onValueChange={(v) => setItemForm({ ...itemForm, status: v as CmsStatus })}
                  >
                    <SelectTrigger className="rounded-xl">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="draft">Draft</SelectItem>
                      <SelectItem value="scheduled">Scheduled</SelectItem>
                      <SelectItem value="published">Published</SelectItem>
                      <SelectItem value="archived">Archived</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {itemForm.status === "scheduled" && (
                  <div className="space-y-1.5">
                    <Label>Jadwal Tayang</Label>
                    <Input
                      type="datetime-local"
                      value={itemForm.published_at}
                      onChange={(e) => setItemForm({ ...itemForm, published_at: e.target.value })}
                      className="rounded-xl"
                    />
                  </div>
                )}
              </div>

              {itemForm.section === "nav_link" && (
                <div className="space-y-1.5">
                  <Label>URL / Anchor Target</Label>
                  <Input
                    value={String(itemForm.meta.href || "")}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, meta: { ...itemForm.meta, href: e.target.value } })
                    }
                    placeholder="#layanan atau /blog"
                    className="rounded-xl"
                  />
                </div>
              )}

              {itemForm.section !== "nav_link" && (
                <div className="space-y-1.5">
                  <Label>Deskripsi / Jawaban</Label>
                  <Textarea
                    rows={3}
                    value={itemForm.body}
                    onChange={(e) => setItemForm({ ...itemForm, body: e.target.value })}
                    className="rounded-xl"
                  />
                </div>
              )}

              {itemForm.section === "faq" && (
                <div className="space-y-1.5">
                  <Label>Poin Bullet (opsional, 1 per baris: `Label | Penjelasan`)</Label>
                  <Textarea
                    rows={3}
                    value={bulletsText}
                    onChange={(e) => setBulletsText(e.target.value)}
                    placeholder="Masukkan kode tiket / WhatsApp / email | Ketik kata kunci di kolom Lacak Service."
                    className="rounded-xl font-mono text-xs"
                  />
                </div>
              )}

              {itemForm.section === "cost_guide" && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Nomor Urut Label</Label>
                    <Input
                      value={String(itemForm.meta.number || "")}
                      onChange={(e) =>
                        setItemForm({
                          ...itemForm,
                          meta: { ...itemForm.meta, number: e.target.value },
                        })
                      }
                      placeholder="01"
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Meta / Label Harga</Label>
                    <Input
                      value={itemForm.subtitle}
                      onChange={(e) => setItemForm({ ...itemForm, subtitle: e.target.value })}
                      placeholder="Garansi Toko"
                      className="rounded-xl"
                    />
                  </div>
                </div>
              )}

              {(itemForm.section === "workflow_card" ||
                itemForm.section === "featured_service" ||
                itemForm.section === "cost_guide") && (
                <>
                  <div className="space-y-1.5">
                    <Label>Gambar (WebP)</Label>
                    <div className="flex gap-2">
                      <Input
                        value={itemForm.image_url}
                        onChange={(e) => setItemForm({ ...itemForm, image_url: e.target.value })}
                        placeholder="/images/... atau pilih dari Media Library"
                        className="rounded-xl"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setMediaTarget("item_image")}
                        className="rounded-xl shrink-0"
                      >
                        <ImageIcon className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>URL CTA / WhatsApp (opsional)</Label>
                    <Input
                      value={String(itemForm.meta.cta_url || "")}
                      onChange={(e) =>
                        setItemForm({
                          ...itemForm,
                          meta: { ...itemForm.meta, cta_url: e.target.value },
                        })
                      }
                      placeholder="https://wa.me/6285117081297"
                      className="rounded-xl"
                    />
                  </div>
                </>
              )}

              {itemForm.section === "featured_service" && (
                <div className="space-y-1.5">
                  <Label>Warna Kartu</Label>
                  <div className="flex flex-wrap gap-2">
                    {COLOR_SWATCHES.map((sw) => (
                      <button
                        key={sw.bg}
                        type="button"
                        onClick={() =>
                          setItemForm({
                            ...itemForm,
                            meta: { ...itemForm.meta, accentBg: sw.bg, swirlColor: sw.swirl },
                          })
                        }
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs cursor-pointer ${
                          itemForm.meta.accentBg === sw.bg
                            ? "border-foreground font-semibold"
                            : "border-border"
                        }`}
                      >
                        <span className="w-4 h-4 rounded-full border border-black/10" style={{ backgroundColor: sw.bg }} />
                        {sw.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setItemDialogOpen(false)} className="rounded-xl">
              Batal
            </Button>
            <Button
              disabled={savingItem}
              onClick={() => void handleSaveItem()}
              className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {savingItem ? "Menyimpan..." : "Simpan Item"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MediaPickerDialog
        open={mediaTarget !== null}
        onOpenChange={(open) => !open && setMediaTarget(null)}
        defaultFolder="landing"
        onSelect={(media) => {
          if (mediaTarget === "hero_image") {
            setSettings({
              ...settings,
              hero_image: media.storage_path,
              hero_image_alt: media.alt_text || settings.hero_image_alt,
            });
          } else if (mediaTarget === "bottom_cta_image") {
            setSettings({
              ...settings,
              bottom_cta_image: media.storage_path,
              bottom_cta_image_alt: media.alt_text || settings.bottom_cta_image_alt,
            });
          } else if (mediaTarget === "item_image" && itemForm) {
            setItemForm({
              ...itemForm,
              image_url: media.storage_path,
              image_alt: media.alt_text || itemForm.image_alt,
            });
          }
          setMediaTarget(null);
        }}
      />

      <RevisionHistoryDrawer
        open={revDrawer.open}
        onOpenChange={(open) => setRevDrawer((prev) => ({ ...prev, open }))}
        entityType={revDrawer.entityType}
        entityId={revDrawer.entityId}
        title={revDrawer.title}
        onRestored={() => {
          clearLandingContentCache();
          void loadAll();
        }}
      />
    </DashboardLayout>
  );
}
