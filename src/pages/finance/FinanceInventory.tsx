import { useState, useEffect, useMemo, useCallback } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { useAuth } from "@/contexts/AuthContext";
import { useRealtimeSync } from "@/contexts/RealtimeProvider";
import {
  financeService,
  FinanceProduct,
  FinanceStockLog,
} from "@/services/financeService";
import { UnifiedInventoryModal } from "@/components/finance/UnifiedInventoryForm";
import { ExcelImportDialog, type ExcelPreviewColumn } from "@/components/finance/ExcelImportDialog";
import {
  downloadInventoryExcelTemplate,
  parseAndValidateInventoryExcel,
  type InventoryImportPayload,
} from "@/lib/excelImport";
import {
  countActiveInventoryFilters,
  DEFAULT_INVENTORY_FILTERS,
  exportInventoryToExcel,
  filterAndSortInventory,
  isServiceProduct,
  resolveDateRangeForPreset,
  type InventoryDatePreset,
  type InventoryFilterState,
  type InventoryItemTypeFilter,
  type InventoryPriceBasis,
  type InventorySortOption,
  type InventoryStockStatusFilter,
} from "@/lib/financeFiltersAndExport";
import { STANDARD_INVENTORY_CATEGORIES } from "@/services/financeService";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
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
import {
  Search,
  Plus,
  Package,
  Boxes,
  ArrowUpRight,
  ArrowDownRight,
  Edit,
  Trash2,
  History,
  AlertTriangle,
  CheckCircle,
  TrendingUp,
  Download,
  FileSpreadsheet,
  FileDown,
  Loader2,
  SlidersHorizontal,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { id as idLocale } from "date-fns/locale";

const INVENTORY_PREVIEW_COLUMNS: ExcelPreviewColumn[] = [
  { key: "sku", label: "Kode SKU" },
  { key: "name", label: "Nama Barang" },
  { key: "category", label: "Kategori" },
  { key: "type", label: "Tipe" },
  { key: "stock", label: "Stok Awal", align: "right" },
  { key: "unit", label: "Satuan" },
  { key: "purchase_price", label: "Harga Beli", align: "right" },
  { key: "selling_price", label: "Harga Jual", align: "right" },
];

export default function FinanceInventory() {
  const { hasRole } = useAuth();
  const canManageFinance = hasRole("owner") || hasRole("finance");

  const [products, setProducts] = useState<FinanceProduct[]>([]);
  const [stockLogs, setStockLogs] = useState<FinanceStockLog[]>([]);
  const [filters, setFilters] = useState<InventoryFilterState>(DEFAULT_INVENTORY_FILTERS);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [loading, setLoading] = useState(true);

  // Modals
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<FinanceProduct | null>(null);
  const [quickStockTarget, setQuickStockTarget] = useState<FinanceProduct | null>(null);
  const [quickStockType, setQuickStockType] = useState<"kulakan" | "adjustment">("kulakan");
  const [quickStockQty, setQuickStockQty] = useState<number>(1);
  const [quickStockNotes, setQuickStockNotes] = useState("");
  const [stockActionLoading, setStockActionLoading] = useState(false);

  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FinanceProduct | null>(null);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const results = await Promise.allSettled([
        financeService.getProducts(),
        financeService.getStockLogs(),
      ]);
      if (results[0].status === "fulfilled") {
        setProducts(results[0].value);
      } else if (!silent) {
        toast.error(results[0].reason?.message || "Gagal memuat data Master Stok Barang");
      }
      if (results[1].status === "fulfilled") {
        setStockLogs(results[1].value);
      }
    } catch (err: any) {
      console.error("Failed to load inventory:", err);
      if (!silent) {
        toast.error(err?.message || "Gagal memuat data inventaris");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        loadData(true);
      }
    };
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    return () => {
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [loadData]);

  useRealtimeSync(
    ["finance_products", "finance_stock_logs", "finance_invoices", "service_orders"],
    () => {
      loadData(true);
    }
  );

  const categories = useMemo(() => {
    const base = STANDARD_INVENTORY_CATEGORIES.filter((c) => c !== "Lainnya");
    const set = new Set<string>([...base, ...products.map((p) => p.category).filter(Boolean)]);
    return ["Semua", ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(
    () => filterAndSortInventory(products, filters),
    [products, filters]
  );

  const activeFilterCount = useMemo(() => countActiveInventoryFilters(filters), [filters]);
  const hasAnyFilterOrCustomSort = activeFilterCount > 0 || filters.sortBy !== "newest";

  const filteredAssetValue = useMemo(() => {
    return filteredProducts
      .filter((p) => !isServiceProduct(p))
      .reduce((sum, p) => sum + (p.purchase_price || 0) * (p.stock || 0), 0);
  }, [filteredProducts]);

  const handleDatePresetChange = (preset: InventoryDatePreset) => {
    if (preset === "custom") {
      setFilters((prev) => ({ ...prev, datePreset: "custom" }));
      return;
    }
    const range = resolveDateRangeForPreset(preset);
    setFilters((prev) => ({
      ...prev,
      datePreset: preset,
      dateFrom: range.dateFrom,
      dateTo: range.dateTo,
    }));
  };

  const resetFilters = () => {
    setFilters(DEFAULT_INVENTORY_FILTERS);
  };

  const handleExportInventory = async () => {
    if (!canManageFinance || filteredProducts.length === 0) return;
    setExporting(true);
    try {
      const fileName = await exportInventoryToExcel(filteredProducts);
      toast.success(`Berhasil mengekspor ${filteredProducts.length} data stok ke ${fileName}`);
    } catch (err: any) {
      toast.error(err?.message || "Gagal mengekspor data stok barang ke Excel");
    } finally {
      setExporting(false);
    }
  };

  const totalAssetValue = useMemo(() => {
    return products
      .filter((p) => !(p.is_service || p.category === "Jasa"))
      .reduce((sum, p) => sum + p.purchase_price * p.stock, 0);
  }, [products]);

  const openAddModal = () => {
    if (!canManageFinance) {
      toast.error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan menambah barang.");
      return;
    }
    setEditingProduct(null);
    setProductModalOpen(true);
  };

  const handleConfirmInventoryImport = async (validItems: InventoryImportPayload[]) => {
    if (!canManageFinance) {
      toast.error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan mengimpor stok.");
      throw new Error("Forbidden");
    }
    try {
      const created = await financeService.bulkImportProducts(validItems);
      toast.success(`${created.length} item stok barang berhasil diimpor ke Master Stok.`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal mengimpor data stok barang");
      throw err;
    }
  };

  const openEditModal = (p: FinanceProduct) => {
    setEditingProduct(p);
    setProductModalOpen(true);
  };

  const handleDeleteProduct = async () => {
    if (!deleteTarget) return;
    try {
      await financeService.deleteProduct(deleteTarget.id);
      toast.success(`Produk "${deleteTarget.name}" berhasil dihapus`);
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Gagal menghapus produk");
    }
  };

  const handleQuickStockAction = async () => {
    if (!quickStockTarget) return;
    if (quickStockQty <= 0) {
      toast.error("Jumlah stok harus lebih dari 0");
      return;
    }

    setStockActionLoading(true);
    try {
      if (quickStockType === "kulakan") {
        await financeService.adjustStock(
          quickStockTarget.id,
          quickStockQty,
          "in",
          quickStockNotes || `Kulakan / Tambah Stok (+${quickStockQty})`
        );
        toast.success(`Berhasil menambah ${quickStockQty} ${quickStockTarget.unit} untuk ${quickStockTarget.name}`);
      } else {
        await financeService.adjustStock(
          quickStockTarget.id,
          -quickStockQty,
          "adjustment",
          quickStockNotes || `Penyesuaian stok berkurang / rusak / hilang (-${quickStockQty})`
        );
        toast.success(`Berhasil menyesuaikan stok (-${quickStockQty}) untuk ${quickStockTarget.name}`);
      }
      setQuickStockTarget(null);
      setQuickStockQty(1);
      setQuickStockNotes("");
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Gagal memperbarui stok");
    } finally {
      setStockActionLoading(false);
    }
  };

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(val || 0);
  };

  return (
    <DashboardLayout>
      <div className="space-y-5 max-w-7xl mx-auto">
        {/* Header & Action Buttons */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">Manajemen Stok Barang</h1>
              <Badge variant="outline" className="text-xs">
                {products.length} SKU Barang
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">
              Kelola harga modal (HPP), harga jual, kulakan stok, dan histori mutasi barang
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setHistoryModalOpen(true)}
              className="gap-1.5 text-xs"
            >
              <History className="h-4 w-4" />
              <span>Riwayat Mutasi</span>
            </Button>
            {canManageFinance && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={exporting || loading || filteredProducts.length === 0}
                  onClick={() => void handleExportInventory()}
                  className="gap-1.5 text-xs"
                >
                  {exporting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileDown className="h-4 w-4" />
                  )}
                  <span>{exporting ? "Mengekspor..." : "Export Excel"}</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void downloadInventoryExcelTemplate(products).catch(() =>
                      toast.error("Gagal membuat file template Excel Stok Barang")
                    );
                  }}
                  className="gap-1.5 text-xs"
                >
                  <Download className="h-4 w-4" />
                  <span>Template Excel</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setImportModalOpen(true)}
                  className="gap-1.5 text-xs border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/10"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Import Excel</span>
                </Button>
                <Button
                  size="sm"
                  onClick={openAddModal}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 text-xs shadow-sm"
                >
                  <Plus className="h-4 w-4" />
                  <span>Tambah Barang Baru</span>
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Top Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3.5">
          <Card className="border-border/60 min-w-0 overflow-hidden">
            <CardContent className="p-3.5 sm:p-4 flex items-center justify-between gap-2 min-w-0 overflow-hidden">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] sm:text-xs text-muted-foreground uppercase font-semibold truncate">Total Item Barang</p>
                <p className="text-base sm:text-xl font-bold mt-0.5 sm:mt-1 truncate">{products.length} Produk</p>
              </div>
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0">
                <Package className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/60 min-w-0 overflow-hidden">
            <CardContent className="p-3.5 sm:p-4 flex items-center justify-between gap-2 min-w-0 overflow-hidden">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] sm:text-xs text-muted-foreground uppercase font-semibold truncate">Estimasi Nilai Aset Stok (HPP)</p>
                <p
                  className="text-base sm:text-xl font-bold mt-0.5 sm:mt-1 text-emerald-400 truncate"
                  title={formatRupiah(totalAssetValue)}
                >
                  {formatRupiah(totalAssetValue)}
                </p>
              </div>
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0">
                <TrendingUp className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/60 min-w-0 overflow-hidden">
            <CardContent className="p-3.5 sm:p-4 flex items-center justify-between gap-2 min-w-0 overflow-hidden">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] sm:text-xs text-muted-foreground uppercase font-semibold truncate">Stok Menipis / Kritis</p>
                <p className="text-base sm:text-xl font-bold mt-0.5 sm:mt-1 text-amber-400 truncate">
                  {products.filter((p) => !(p.is_service || p.category === "Jasa") && p.stock <= p.min_stock).length} Produk
                </p>
              </div>
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Search, Sort & Collapsible Advanced Filter */}
        <div className="space-y-2.5">
          <div className="flex flex-col lg:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Cari nama barang, kode SKU, kategori, atau keterangan..."
                value={filters.search}
                onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
                className="pl-9 h-9 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter Status Stok"
                value={filters.stockStatus}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    stockStatus: e.target.value as InventoryStockStatusFilter,
                  }))
                }
                className="h-9 px-2.5 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="all">Semua Status Stok</option>
                <option value="available">Tersedia (&gt; Min)</option>
                <option value="low">Menipis (&le; Min)</option>
                <option value="out">Habis (0)</option>
              </select>

              <select
                aria-label="Urutkan Stok"
                value={filters.sortBy}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    sortBy: e.target.value as InventorySortOption,
                  }))
                }
                className="h-9 px-2.5 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="newest">Urutkan: Terbaru</option>
                <option value="oldest">Urutkan: Terlama</option>
                <option value="stock_asc">Urutkan: Stok Terendah</option>
                <option value="stock_desc">Urutkan: Stok Tertinggi</option>
                <option value="price_desc">Urutkan: Harga Tertinggi</option>
                <option value="price_asc">Urutkan: Harga Terendah</option>
                <option value="name_asc">Urutkan: Nama A–Z</option>
                <option value="name_desc">Urutkan: Nama Z–A</option>
              </select>

              <Button
                type="button"
                size="sm"
                variant={showAdvancedFilters || activeFilterCount > 0 ? "secondary" : "outline"}
                onClick={() => setShowAdvancedFilters((v) => !v)}
                className="h-9 gap-1.5 text-xs"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Filter Lanjutan</span>
                {activeFilterCount > 0 && (
                  <Badge className="ml-0.5 h-4 px-1.5 text-[10px] bg-emerald-600 text-white">
                    {activeFilterCount}
                  </Badge>
                )}
              </Button>

              {hasAnyFilterOrCustomSort && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={resetFilters}
                  className="h-9 gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Filter</span>
                </Button>
              )}
            </div>
          </div>

          {showAdvancedFilters && (
            <Card className="border-border/60 bg-muted/20">
              <CardContent className="p-3.5 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Kategori
                    </label>
                    <select
                      aria-label="Pilih Kategori Stok"
                      value={filters.category}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, category: e.target.value }))
                      }
                      className="w-full h-8 px-2.5 rounded-md border border-input bg-background text-xs"
                    >
                      {categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Tipe Item
                    </label>
                    <select
                      aria-label="Pilih Tipe Item"
                      value={filters.itemType}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          itemType: e.target.value as InventoryItemTypeFilter,
                        }))
                      }
                      className="w-full h-8 px-2.5 rounded-md border border-input bg-background text-xs"
                    >
                      <option value="all">Semua Tipe Item</option>
                      <option value="physical">Semua Barang Fisik (Non-Jasa)</option>
                      <option value="sparepart">Sparepart</option>
                      <option value="retail">Produk Penjualan</option>
                      <option value="service">Jasa / Layanan</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Dari Tanggal Update/Input
                    </label>
                    <Input
                      type="date"
                      value={filters.dateFrom}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          datePreset: "custom",
                          dateFrom: e.target.value,
                        }))
                      }
                      className="h-8 text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Sampai Tanggal Update/Input
                    </label>
                    <Input
                      type="date"
                      value={filters.dateTo}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          datePreset: "custom",
                          dateTo: e.target.value,
                        }))
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground mr-1">Pintasan Waktu:</span>
                  {(
                    [
                      { id: "all", label: "Semua Waktu" },
                      { id: "today", label: "Hari Ini" },
                      { id: "last7days", label: "7 Hari Terakhir" },
                      { id: "thisMonth", label: "Bulan Ini" },
                    ] as Array<{ id: InventoryDatePreset; label: string }>
                  ).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleDatePresetChange(preset.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors ${
                        filters.datePreset === preset.id
                          ? "bg-emerald-600/15 border-emerald-500/50 text-emerald-400 font-semibold"
                          : "bg-background border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-border/50">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Acuan Filter Harga
                    </label>
                    <select
                      aria-label="Acuan Filter Harga"
                      value={filters.priceBasis}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          priceBasis: e.target.value as InventoryPriceBasis,
                        }))
                      }
                      className="w-full h-8 px-2.5 rounded-md border border-input bg-background text-xs"
                    >
                      <option value="selling_price">Harga Jual</option>
                      <option value="purchase_price">Harga Beli (HPP)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Harga Minimum (Rp)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      placeholder="Contoh: 50000"
                      value={filters.minPrice}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, minPrice: e.target.value }))
                      }
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Harga Maksimum (Rp)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      placeholder="Contoh: 2000000"
                      value={filters.maxPrice}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, maxPrice: e.target.value }))
                      }
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Quick Category Pills */}
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, category: cat }))}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border ${
                  filters.category === cat
                    ? "bg-emerald-600/15 border-emerald-500/50 text-emerald-400 font-semibold"
                    : "bg-card border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {hasAnyFilterOrCustomSort && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 text-[11px]">
                  Hasil Filter: {filteredProducts.length} / {products.length} Item
                </Badge>
                <span className="text-muted-foreground">
                  Nilai Aset Terfilter:{" "}
                  <strong className="text-emerald-400 font-mono">
                    {formatRupiah(filteredAssetValue)}
                  </strong>
                </span>
              </div>
              <button
                type="button"
                onClick={resetFilters}
                className="text-[11px] font-medium text-emerald-400 hover:underline"
              >
                Reset Semua Filter
              </button>
            </div>
          )}
        </div>

        {/* Product Table */}
        <Card className="border-border/60 shadow-sm">
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/60 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border">
                  <tr>
                    <th className="py-3 px-4">Nama Barang & SKU</th>
                    <th className="py-3 px-4">Kategori</th>
                    <th className="py-3 px-4 text-right">Harga Beli (Modal)</th>
                    <th className="py-3 px-4 text-right">Harga Jual</th>
                    <th className="py-3 px-4 text-right">Margin / Unit</th>
                    <th className="py-3 px-4 text-center">Stok</th>
                    <th className="py-3 px-4 text-right">Aksi Stok & Kelola</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-muted-foreground">
                        Tidak ada barang yang cocok dengan pencarian
                      </td>
                    </tr>
                  ) : (
                    filteredProducts.map((p) => {
                      const isServiceItem = Boolean(p.is_service || p.category === "Jasa");
                      const margin = isServiceItem ? p.selling_price : p.selling_price - p.purchase_price;
                      const isLowStock = !isServiceItem && p.stock <= p.min_stock;
                      return (
                        <tr key={p.id} className="hover:bg-muted/20 transition-colors">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-foreground text-sm leading-tight">{p.name}</p>
                            {p.sku && (
                              <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
                                SKU: {p.sku}
                              </p>
                            )}
                            {isServiceItem && p.description && (
                              <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">
                                {p.description}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <Badge
                              variant="outline"
                              className={`text-[10px] px-2 py-0.5 ${
                                isServiceItem ? "border-indigo-400/40 bg-indigo-500/10 text-indigo-400" : ""
                              }`}
                            >
                              {p.category}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-right text-muted-foreground font-mono">
                            {isServiceItem ? "-" : formatRupiah(p.purchase_price)}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-foreground font-mono">
                            {formatRupiah(p.selling_price)}
                          </td>
                          <td className="py-3 px-4 text-right text-emerald-400 font-mono font-medium">
                            {isServiceItem ? (
                              <span className="text-[11px] text-indigo-400 font-sans">Tarif Jasa</span>
                            ) : (
                              `+${formatRupiah(margin)}`
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {isServiceItem ? (
                              <Badge className="text-[11px] font-semibold bg-indigo-500/15 text-indigo-400 border-indigo-500/30">
                                Layanan Jasa
                              </Badge>
                            ) : (
                              <Badge
                                className={`text-[11px] font-bold ${
                                  p.stock === 0
                                    ? "bg-rose-500/20 text-rose-400 border-rose-500/30"
                                    : isLowStock
                                    ? "bg-amber-500/20 text-amber-400 border-amber-500/30"
                                    : "bg-emerald-600/20 text-emerald-400 border-emerald-500/30"
                                }`}
                              >
                                {p.stock} {p.unit}
                              </Badge>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {!isServiceItem && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setQuickStockTarget(p);
                                      setQuickStockType("kulakan");
                                      setQuickStockQty(5);
                                    }}
                                    className="h-7 px-2 text-xs text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 border-emerald-500/30"
                                    title="Tambah Stok / Kulakan Cepat"
                                  >
                                    <ArrowUpRight className="h-3 w-3 mr-1" />
                                    <span>Kulakan</span>
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setQuickStockTarget(p);
                                      setQuickStockType("adjustment");
                                      setQuickStockQty(1);
                                    }}
                                    className="h-7 px-2 text-xs text-amber-400 hover:text-amber-300 hover:bg-amber-500/10 border-amber-500/30"
                                    title="Penyesuaian Stok (Rusak / Hilang)"
                                  >
                                    <ArrowDownRight className="h-3 w-3 mr-1" />
                                    <span>Koreksi</span>
                                  </Button>
                                </>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => openEditModal(p)}
                                className="h-7 w-7 p-0"
                                title="Edit Detail Barang"
                              >
                                <Edit className="h-3.5 w-3.5 text-muted-foreground hover:text-foreground" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setDeleteTarget(p)}
                                className="h-7 w-7 p-0 text-destructive hover:bg-destructive/10"
                                title="Hapus Barang"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* DIALOG: TAMBAH / EDIT BARANG (UNIFIED INVENTORY FORM) */}
        <UnifiedInventoryModal
          open={productModalOpen}
          onOpenChange={setProductModalOpen}
          mode="inventory"
          editingProduct={editingProduct}
          onSuccess={async () => {
            await loadData();
          }}
        />

        {/* DIALOG: QUICK KULAKAN / PENYESUAIAN STOK */}
        <Dialog open={!!quickStockTarget} onOpenChange={(open) => !open && setQuickStockTarget(null)}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {quickStockType === "kulakan" ? (
                  <>
                    <ArrowUpRight className="h-5 w-5 text-emerald-400" />
                    <span>Tambah Stok / Kulakan</span>
                  </>
                ) : (
                  <>
                    <ArrowDownRight className="h-5 w-5 text-amber-400" />
                    <span>Penyesuaian Stok (Koreksi)</span>
                  </>
                )}
              </DialogTitle>
            </DialogHeader>

            {quickStockTarget && (
              <div className="space-y-3 py-1 text-xs">
                <div className="p-2.5 rounded-lg bg-muted/50 border space-y-1">
                  <p className="font-bold text-foreground">{quickStockTarget.name}</p>
                  <p className="text-muted-foreground">
                    Sisa stok saat ini:{" "}
                    <strong>
                      {quickStockTarget.stock} {quickStockTarget.unit}
                    </strong>
                  </p>
                </div>

                <div className="space-y-1">
                  <label className="font-medium text-muted-foreground">
                    {quickStockType === "kulakan" ? "Jumlah Masuk (Tambah)" : "Jumlah Berkurang (Koreksi)"}
                  </label>
                  <Input
                    type="number"
                    min={1}
                    value={quickStockQty || ""}
                    onChange={(e) => setQuickStockQty(Number(e.target.value) || 0)}
                    className="h-9 font-bold text-center text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-medium text-muted-foreground">Catatan / Supplier / Alasan</label>
                  <Input
                    placeholder={
                      quickStockType === "kulakan"
                        ? "Kulakan nota no. xxx dari supplier"
                        : "Barang rusak, hilang, atau selisih opname"
                    }
                    value={quickStockNotes}
                    onChange={(e) => setQuickStockNotes(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>

                <DialogFooter className="pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={stockActionLoading}
                    onClick={() => setQuickStockTarget(null)}
                  >
                    Batal
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={stockActionLoading}
                    onClick={handleQuickStockAction}
                    className={
                      quickStockType === "kulakan"
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                        : "bg-amber-600 hover:bg-amber-700 text-white"
                    }
                  >
                    {stockActionLoading ? "Menyimpan..." : "Konfirmasi Perubahan Stok"}
                  </Button>
                </DialogFooter>
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* DIALOG: RIWAYAT MUTASI STOK */}
        <Dialog open={historyModalOpen} onOpenChange={setHistoryModalOpen}>
          <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <History className="h-5 w-5 text-emerald-400" />
                Riwayat Mutasi Stok Barang
              </DialogTitle>
            </DialogHeader>

            <div className="overflow-y-auto flex-1 pr-1">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/70 text-muted-foreground uppercase text-[10px] tracking-wider border-b">
                  <tr>
                    <th className="py-2.5 px-3">Waktu</th>
                    <th className="py-2.5 px-3">Barang</th>
                    <th className="py-2.5 px-3 text-center">Tipe Mutasi</th>
                    <th className="py-2.5 px-3 text-right">Perubahan</th>
                    <th className="py-2.5 px-3 text-right">Sisa Akhir</th>
                    <th className="py-2.5 px-3">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {stockLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-muted-foreground">
                        Belum ada riwayat mutasi stok
                      </td>
                    </tr>
                  ) : (
                    stockLogs.map((log) => {
                      const isPlus = log.type === "in" || log.type === "void_return";
                      return (
                        <tr key={log.id} className="hover:bg-muted/20">
                          <td className="py-2 px-3 text-muted-foreground whitespace-nowrap">
                            {format(parseISO(log.created_at), "dd/MM/yy HH:mm")}
                          </td>
                          <td className="py-2 px-3 font-medium text-foreground">
                            {log.product_name || "Produk"}
                          </td>
                          <td className="py-2 px-3 text-center">
                            <Badge
                              variant="outline"
                              className={`text-[9px] px-1.5 py-0.5 ${
                                log.type === "sale"
                                  ? "border-blue-500/40 text-blue-400"
                                  : log.type === "void_return"
                                  ? "border-emerald-500/40 text-emerald-400"
                                  : log.type === "in"
                                  ? "border-emerald-500/40 text-emerald-400"
                                  : log.type === "out"
                                  ? "border-purple-500/40 text-purple-400"
                                  : "border-amber-500/40 text-amber-400"
                              }`}
                            >
                              {log.type === "sale"
                                ? "Penjualan"
                                : log.type === "void_return"
                                ? "Retur Void"
                                : log.type === "in"
                                ? "Kulakan"
                                : log.type === "out"
                                ? "Servis / Terpakai"
                                : "Penyesuaian"}
                            </Badge>
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-bold ${
                              isPlus ? "text-emerald-400" : "text-rose-400"
                            }`}
                          >
                            {isPlus ? `+${log.quantity}` : `-${log.quantity}`}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-medium">
                            {log.current_stock}
                          </td>
                          <td className="py-2 px-3 text-muted-foreground truncate max-w-[180px]">
                            {log.notes || "-"}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <DialogFooter className="pt-2 border-t">
              <Button size="sm" variant="outline" onClick={() => setHistoryModalOpen(false)}>
                Tutup
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ALERT DIALOG: DELETE PRODUCT */}
        <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Hapus Barang</AlertDialogTitle>
              <AlertDialogDescription>
                Apakah Anda yakin ingin menghapus barang <strong>{deleteTarget?.name}</strong>? Tindakan
                ini tidak dapat dibatalkan.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Batal</AlertDialogCancel>
              <AlertDialogAction onClick={handleDeleteProduct} className="bg-destructive text-destructive-foreground">
                Hapus
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <ExcelImportDialog<InventoryImportPayload>
          open={importModalOpen}
          onOpenChange={setImportModalOpen}
          title="Import Data Stok Barang dari Excel"
          description="Unggah file Excel (.xlsx / .xls) sesuai template ZONTRA. Sistem mengecek duplikasi SKU/nama barang dan validasi angka sebelum disimpan."
          columns={INVENTORY_PREVIEW_COLUMNS}
          parseFile={(buffer) => parseAndValidateInventoryExcel(buffer, products)}
          onDownloadTemplate={() => downloadInventoryExcelTemplate(products)}
          onConfirmImport={handleConfirmInventoryImport}
          formatCellValue={(key, val) => {
            if ((key === "purchase_price" || key === "selling_price") && typeof val === "number") {
              return formatRupiah(val);
            }
            return String(val);
          }}
        />
      </div>
    </DashboardLayout>
  );
}
