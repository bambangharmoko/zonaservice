import { Fragment, useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Link } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import { useRealtimeSync } from "@/contexts/RealtimeProvider";
import {
  EXPENSE_CATEGORIES,
  financeService,
  type FinanceInvoice,
  type FinanceExpense,
  type FinanceProduct,
  type FinanceQuotation,
} from "@/services/financeService";
import {
  countActiveOverviewFilters,
  createDefaultOverviewFilters,
  computeFinanceOverviewAnalytics,
  exportFinanceOverviewToExcel,
  resolveOverviewDateRange,
  type OverviewDocTypeFilter,
  type OverviewFilterState,
  type OverviewPaymentFilter,
  type OverviewPeriodPreset,
  type OverviewSortOption,
  type OverviewTxCategoryFilter,
} from "@/lib/financeOverviewAnalytics";
import {
  downloadRevenueImportTemplate,
  parseAndValidateRevenueExcel,
  type RevenueExcelParseResult,
} from "@/lib/payrollExcel";
import { isServiceProduct } from "@/lib/financeFiltersAndExport";
import {
  OverviewMetricDetailDialog,
  type ActiveOverviewMetricModal,
} from "@/components/finance/OverviewMetricDetailDialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  TrendingUp,
  DollarSign,
  Receipt,
  ArrowUpRight,
  ArrowDownRight,
  AlertTriangle,
  Calendar,
  ShoppingBag,
  ChevronDown,
  ChevronRight,
  FileDown,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  Search,
  Wrench,
  CreditCard,
  Clock,
  CheckCircle2,
  Loader2,
  Award,
  PieChart,
  Download,
  Upload,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { toast } from "sonner";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";

const PERIOD_SHORTCUTS: Array<{ id: OverviewPeriodPreset; label: string }> = [
  { id: "today", label: "Hari Ini" },
  { id: "yesterday", label: "Kemarin" },
  { id: "last7days", label: "7 Hari Terakhir" },
  { id: "last30days", label: "30 Hari Terakhir" },
  { id: "thisMonth", label: "Bulan Ini" },
  { id: "lastMonth", label: "Bulan Lalu" },
  { id: "thisYear", label: "Tahun Ini" },
  { id: "custom", label: "Kustom" },
];

function DeltaBadge({ pct, inverse = false }: { pct: number | null | undefined; inverse?: boolean }) {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return null;
  const rounded = Number(pct.toFixed(1));
  if (rounded === 0) {
    return <span className="text-[10px] text-muted-foreground font-mono">0% vs sblm</span>;
  }
  const isPositive = rounded > 0;
  const isGood = inverse ? !isPositive : isPositive;
  return (
    <span
      className={`text-[10px] font-semibold font-mono ${
        isGood ? "text-emerald-400" : "text-rose-400"
      }`}
      title="Perbandingan terhadap periode sebelumnya yang berdurasi sama"
    >
      {isPositive ? `+${rounded}%` : `${rounded}%`} vs sblm
    </span>
  );
}

export default function FinanceOverview() {
  const [invoices, setInvoices] = useState<FinanceInvoice[]>([]);
  const [quotations, setQuotations] = useState<FinanceQuotation[]>([]);
  const [expenses, setExpenses] = useState<FinanceExpense[]>([]);
  const [products, setProducts] = useState<FinanceProduct[]>([]);
  const [loading, setLoading] = useState(true);

  // Unified Advanced Filter state
  const [filters, setFilters] = useState<OverviewFilterState>(() =>
    createDefaultOverviewFilters()
  );
  const [activeMetricModal, setActiveMetricModal] = useState<ActiveOverviewMetricModal>(null);

  // Profit-per-ticket quick controls & expanded row tracking
  const [ticketQuickSearch, setTicketQuickSearch] = useState("");
  const [onlyLowMarginOrLoss, setOnlyLowMarginOrLoss] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  // Revenue & HPP Excel Import
  const revImportInputRef = useRef<HTMLInputElement>(null);
  const [revParseResult, setRevParseResult] = useState<RevenueExcelParseResult | null>(null);
  const [revImportOpen, setRevImportOpen] = useState(false);
  const [importingRev, setImportingRev] = useState(false);
  const [exporting, setExporting] = useState(false);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const results = await Promise.allSettled([
        financeService.getInvoices(),
        financeService.getExpenses(),
        financeService.getProducts(),
        financeService.getQuotations(),
      ]);
      if (results[0].status === "fulfilled") setInvoices(results[0].value);
      if (results[1].status === "fulfilled") setExpenses(results[1].value);
      if (results[2].status === "fulfilled") setProducts(results[2].value);
      if (results[3].status === "fulfilled") setQuotations(results[3].value);
    } catch (err) {
      console.error("Failed to load finance data:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useRealtimeSync(
    [
      "finance_invoices",
      "finance_invoice_items",
      "finance_quotations",
      "finance_expenses",
      "finance_products",
      "service_orders",
    ],
    () => {
      loadData(true);
    }
  );

  const expenseCategoryOptions = useMemo(() => {
    const set = new Set<string>([
      ...EXPENSE_CATEGORIES,
      ...expenses.map((e) => e.category).filter(Boolean),
    ]);
    return ["Semua", ...Array.from(set)];
  }, [expenses]);

  const analytics = useMemo(
    () =>
      computeFinanceOverviewAnalytics({
        invoices,
        expenses,
        quotations,
        products,
        filters,
      }),
    [invoices, expenses, quotations, products, filters]
  );

  const activeFilterCount = useMemo(() => countActiveOverviewFilters(filters), [filters]);
  const hasFilterOrCustomSort = activeFilterCount > 0 || filters.sortBy !== "newest";

  const lowStockProducts = useMemo(
    () => products.filter((p) => !isServiceProduct(p) && p.stock <= p.min_stock),
    [products]
  );

  // Quick table filter specifically inside "Rincian Profit per Tiket & Transaksi"
  const displayedProfitTickets = useMemo(() => {
    const q = ticketQuickSearch.trim().toLowerCase();
    return analytics.filteredTickets.filter((t) => {
      if (onlyLowMarginOrLoss && !t.isLowMarginOrLoss) return false;
      if (q) {
        const hay = [
          t.invoiceNumber,
          t.ticketNumber,
          t.customerName,
          ...t.items.map((i) => i.productName),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [analytics.filteredTickets, ticketQuickSearch, onlyLowMarginOrLoss]);

  const handlePresetClick = (preset: OverviewPeriodPreset) => {
    if (preset === "custom") {
      setFilters((prev) => ({ ...prev, periodPreset: "custom" }));
      return;
    }
    const range = resolveOverviewDateRange(preset);
    setFilters((prev) => ({
      ...prev,
      periodPreset: preset,
      dateFrom: range.dateFrom,
      dateTo: range.dateTo,
    }));
  };

  const resetAllFilters = () => {
    setFilters(createDefaultOverviewFilters());
    setTicketQuickSearch("");
    setOnlyLowMarginOrLoss(false);
  };

  const toggleExpandTicket = (invoiceId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(invoiceId)) next.delete(invoiceId);
      else next.add(invoiceId);
      return next;
    });
  };

  const handleExportReportExcel = async () => {
    if (
      analytics.filteredTickets.length === 0 &&
      analytics.filteredExpenses.length === 0
    ) {
      toast.error("Tidak ada data transaksi atau pengeluaran pada filter aktif untuk diekspor.");
      return;
    }
    setExporting(true);
    try {
      const filename = await exportFinanceOverviewToExcel(analytics, filters);
      toast.success(`Laporan multi-sheet berhasil diunduh: ${filename}`);
    } catch (err: any) {
      toast.error(err?.message || "Gagal mengekspor laporan keuangan ke Excel");
    } finally {
      setExporting(false);
    }
  };

  const handleSelectRevenueFile = async (file: File | null) => {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseAndValidateRevenueExcel(buf, invoices);
      setRevParseResult(parsed);
      setRevImportOpen(true);
    } catch (err: any) {
      toast.error(err?.message || "Gagal membaca file Excel Omzet & HPP");
    }
  };

  const handleConfirmRevenueImport = async () => {
    if (!revParseResult || revParseResult.validDocuments.length === 0) return;
    setImportingRev(true);
    try {
      const res = await financeService.bulkImportRevenueInvoices(
        revParseResult.validDocuments
      );
      toast.success(
        `Impor Omzet & HPP selesai: ${res.insertedInvoices.length} nota tersimpan${
          res.skippedCount > 0 ? `, ${res.skippedCount} duplikat dilewati` : ""
        }.`
      );
      setRevImportOpen(false);
      setRevParseResult(null);
      await loadData(false);
    } catch (err: any) {
      toast.error(err?.message || "Gagal mengimpor rincian omzet & HPP");
    } finally {
      setImportingRev(false);
    }
  };

  const formatRupiah = (val: number) =>
    new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(val || 0);

  return (
    <DashboardLayout>
      <div className="space-y-5 max-w-7xl mx-auto print:p-4">
        {/* Printable Letterhead */}
        <div className="hidden print:block text-center pb-4 border-b border-border space-y-1">
          <h2 className="text-xl font-bold tracking-tight">ZONA SERVICE BALIKPAPAN — ZONTRA</h2>
          <p className="text-sm font-semibold">
            RINGKASAN KEUANGAN, ANALISIS PROFIT &amp; LAPORAN RINGKAS
          </p>
          <p className="text-xs text-muted-foreground">
            Periode Filter: {analytics.periodLabel} | Dicetak:{" "}
            {format(new Date(), "dd MMMM yyyy HH:mm", { locale: idLocale })}
          </p>
        </div>

        {/* Header Utama (tanpa tombol pintasan lama & tanpa search bar global) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight">Ringkasan Keuangan</h1>
              <Badge className="bg-emerald-600/20 text-emerald-400 border-emerald-500/30">
                Sub-Dashboard Finance
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">
              Analisis profit per tiket/item, arus kas, dan laporan laba rugi terpadu ({analytics.periodLabel})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => void downloadRevenueImportTemplate()}
              className="gap-1.5 text-xs h-8"
              title="Unduh template Excel rincian Omzet & Modal (HPP)"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Template Omzet &amp; HPP</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => revImportInputRef.current?.click()}
              className="gap-1.5 text-xs h-8 border-blue-500/40 text-blue-400 hover:bg-blue-500/10"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import Omzet &amp; HPP</span>
            </Button>
            <input
              ref={revImportInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                void handleSelectRevenueFile(e.target.files?.[0] || null);
                e.target.value = "";
              }}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={
                exporting ||
                loading ||
                (analytics.filteredTickets.length === 0 &&
                  analytics.filteredExpenses.length === 0)
              }
              onClick={() => void handleExportReportExcel()}
              className="gap-1.5 text-xs h-8 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10"
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileDown className="h-3.5 w-3.5" />
              )}
              <span>{exporting ? "Mengekspor..." : "Export Excel Laporan"}</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => window.print()}
              className="gap-1.5 text-xs h-8"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Cetak Laporan / PDF</span>
            </Button>
          </div>
        </div>

        {/* 1. SNAPSHOT HARI INI (Selalu Hari Berjalan) */}
        <Card className="border-emerald-500/30 bg-gradient-to-r from-emerald-500/10 via-card to-card shadow-sm">
          <CardContent className="p-3.5 sm:p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-emerald-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Snapshot Hari Ini ({analytics.todaySnapshot.date})
                </span>
              </div>
              <Badge variant="outline" className="text-[10px]">
                Real-Time Hari Berjalan
              </Badge>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg bg-background/60 border border-border/60 p-2.5">
                <p className="text-[11px] text-muted-foreground">Pemasukan (Omzet) Hari Ini</p>
                <p className="text-sm sm:text-base font-bold font-mono text-emerald-400 mt-0.5">
                  {formatRupiah(analytics.todaySnapshot.omzet)}
                </p>
              </div>
              <div className="rounded-lg bg-background/60 border border-border/60 p-2.5">
                <p className="text-[11px] text-muted-foreground">Modal (HPP) &amp; Pengeluaran Hari Ini</p>
                <p className="text-sm sm:text-base font-bold font-mono text-amber-400 mt-0.5">
                  {formatRupiah(analytics.todaySnapshot.hppAndExpenses)}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  HPP {formatRupiah(analytics.todaySnapshot.hpp)} • Biaya {formatRupiah(analytics.todaySnapshot.expenses)}
                </p>
              </div>
              <div className="rounded-lg bg-background/60 border border-border/60 p-2.5">
                <p className="text-[11px] text-muted-foreground">Keuntungan Bersih Hari Ini</p>
                <p
                  className={`text-sm sm:text-base font-bold font-mono mt-0.5 ${
                    analytics.todaySnapshot.netProfit >= 0 ? "text-cyan-400" : "text-rose-400"
                  }`}
                >
                  {formatRupiah(analytics.todaySnapshot.netProfit)}
                </p>
              </div>
              <div className="rounded-lg bg-background/60 border border-border/60 p-2.5">
                <p className="text-[11px] text-muted-foreground">Transaksi Lunas Hari Ini</p>
                <p className="text-sm sm:text-base font-bold mt-0.5">
                  {analytics.todaySnapshot.paidCount} Nota Lunas
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 2. PANEL FILTER LANJUTAN (Acuan Tunggal Seluruh Halaman) */}
        <Card className="border-border/70 bg-muted/20 print:hidden">
          <CardContent className="p-3.5 sm:p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-emerald-400" />
                <span className="font-bold uppercase tracking-wider text-xs">
                  Filter Lanjutan Terpadu
                </span>
                {activeFilterCount > 0 && (
                  <Badge className="h-5 px-2 text-[10px] bg-emerald-600 text-white">
                    {activeFilterCount} Filter Aktif
                  </Badge>
                )}
              </div>

              {hasFilterOrCustomSort && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={resetAllFilters}
                  className="h-7 px-2.5 text-xs gap-1 text-emerald-400 hover:text-emerald-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Filter</span>
                </Button>
              )}
            </div>

            {/* Pintasan Periode Cepat */}
            <div className="flex flex-wrap items-center gap-1.5">
              {PERIOD_SHORTCUTS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handlePresetClick(p.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                    filters.periodPreset === p.id
                      ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                      : "bg-background border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Grid Kontrol Filter */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 pt-1">
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground font-medium">Dari Tanggal</label>
                <Input
                  type="date"
                  aria-label="Dari Tanggal"
                  value={filters.dateFrom}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      periodPreset: "custom",
                      dateFrom: e.target.value,
                    }))
                  }
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground font-medium">Sampai Tanggal</label>
                <Input
                  type="date"
                  aria-label="Sampai Tanggal"
                  value={filters.dateTo}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      periodPreset: "custom",
                      dateTo: e.target.value,
                    }))
                  }
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground font-medium">Jenis Dokumen</label>
                <select
                  aria-label="Filter Jenis Dokumen"
                  value={filters.documentType}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      documentType: e.target.value as OverviewDocTypeFilter,
                    }))
                  }
                  className="w-full h-8 px-2 rounded-md border border-input bg-background text-xs"
                >
                  <option value="all">Semua Dokumen</option>
                  <option value="struk">Struk</option>
                  <option value="invoice">Invoice</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground font-medium">
                  Kategori Transaksi
                </label>
                <select
                  aria-label="Filter Kategori Transaksi"
                  value={filters.transactionCategory}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      transactionCategory: e.target.value as OverviewTxCategoryFilter,
                    }))
                  }
                  className="w-full h-8 px-2 rounded-md border border-input bg-background text-xs"
                >
                  <option value="all">Semua Transaksi</option>
                  <option value="jasa">Jasa Servis</option>
                  <option value="penjualan">Penjualan Barang</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground font-medium">
                  Metode Pembayaran
                </label>
                <select
                  aria-label="Filter Metode Pembayaran"
                  value={filters.paymentMethod}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      paymentMethod: e.target.value as OverviewPaymentFilter,
                    }))
                  }
                  className="w-full h-8 px-2 rounded-md border border-input bg-background text-xs"
                >
                  <option value="all">Semua Metode</option>
                  <option value="Tunai">Tunai</option>
                  <option value="Transfer Bank">Transfer Bank</option>
                  <option value="QRIS">QRIS</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground font-medium">
                  Kategori Pengeluaran
                </label>
                <select
                  aria-label="Filter Kategori Pengeluaran"
                  value={filters.expenseCategory}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, expenseCategory: e.target.value }))
                  }
                  className="w-full h-8 px-2 rounded-md border border-input bg-background text-xs"
                >
                  {expenseCategoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground font-medium">Urutan Data</label>
                <select
                  aria-label="Urutan Data"
                  value={filters.sortBy}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      sortBy: e.target.value as OverviewSortOption,
                    }))
                  }
                  className="w-full h-8 px-2 rounded-md border border-input bg-background text-xs"
                >
                  <option value="newest">Terbaru</option>
                  <option value="oldest">Terlama</option>
                  <option value="omzet_desc">Omzet Tertinggi</option>
                  <option value="profit_desc">Laba Tertinggi</option>
                  <option value="profit_asc">Laba Terendah</option>
                </select>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 3. LIMA KARTU METRIK UTAMA INTERAKTIF (Klik untuk Rincian Overview) */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3.5">
          {/* 1. Omzet (Kotor) */}
          <Card
            role="button"
            tabIndex={0}
            data-testid="metric-card-omzet"
            onClick={() => setActiveMetricModal("omzet")}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setActiveMetricModal("omzet")}
            className="border-border/60 shadow-sm hover:border-emerald-500/60 hover:bg-emerald-500/5 transition-all cursor-pointer overflow-hidden min-w-0"
          >
            <CardHeader className="p-3 sm:p-4 pb-1 flex flex-row items-center justify-between space-y-0 gap-1.5">
              <CardTitle className="text-[10.5px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground truncate">
                1. Omzet (Kotor)
              </CardTitle>
              <div className="h-7 w-7 sm:h-8 sm:w-8 shrink-0 rounded-lg bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                <TrendingUp className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </CardHeader>
            <CardContent className="p-3 sm:p-4 pt-1 space-y-1 min-w-0 overflow-hidden">
              <div className="text-sm sm:text-lg lg:text-xl font-bold tracking-tight text-foreground truncate">
                {formatRupiah(analytics.omzet)}
              </div>
              <div className="flex items-center justify-between gap-1 flex-wrap">
                <span className="text-[10px] sm:text-[11px] text-muted-foreground">
                  {analytics.filteredTickets.length} nota lunas • Klik rincian
                </span>
                <DeltaBadge pct={analytics.comparison?.omzetDeltaPct} />
              </div>
            </CardContent>
          </Card>

          {/* 2. Modal (HPP) */}
          <Card
            role="button"
            tabIndex={0}
            data-testid="metric-card-hpp"
            onClick={() => setActiveMetricModal("hpp")}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setActiveMetricModal("hpp")}
            className="border-border/60 shadow-sm hover:border-blue-500/60 hover:bg-blue-500/5 transition-all cursor-pointer overflow-hidden min-w-0"
          >
            <CardHeader className="p-3 sm:p-4 pb-1 flex flex-row items-center justify-between space-y-0 gap-1.5">
              <CardTitle className="text-[10.5px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground truncate">
                2. Modal (HPP)
              </CardTitle>
              <div className="h-7 w-7 sm:h-8 sm:w-8 shrink-0 rounded-lg bg-blue-500/10 text-blue-500 flex items-center justify-center">
                <ShoppingBag className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </CardHeader>
            <CardContent className="p-3 sm:p-4 pt-1 space-y-1 min-w-0 overflow-hidden">
              <div className="text-sm sm:text-lg lg:text-xl font-bold tracking-tight text-foreground truncate">
                {formatRupiah(analytics.hpp)}
              </div>
              <p className="text-[10px] sm:text-[11px] text-muted-foreground truncate">
                Jasa = Rp 0 • Klik rincian item
              </p>
            </CardContent>
          </Card>

          {/* 3. Laba Kotor */}
          <Card
            role="button"
            tabIndex={0}
            data-testid="metric-card-gross-profit"
            onClick={() => setActiveMetricModal("gross_profit")}
            onKeyDown={(e) =>
              (e.key === "Enter" || e.key === " ") && setActiveMetricModal("gross_profit")
            }
            className="border-border/60 shadow-sm hover:border-cyan-500/60 hover:bg-cyan-500/5 transition-all cursor-pointer overflow-hidden min-w-0"
          >
            <CardHeader className="p-3 sm:p-4 pb-1 flex flex-row items-center justify-between space-y-0 gap-1.5">
              <CardTitle className="text-[10.5px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground truncate">
                3. Laba Kotor
              </CardTitle>
              <div className="h-7 w-7 sm:h-8 sm:w-8 shrink-0 rounded-lg bg-cyan-500/10 text-cyan-500 flex items-center justify-center">
                <DollarSign className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </CardHeader>
            <CardContent className="p-3 sm:p-4 pt-1 space-y-1 min-w-0 overflow-hidden">
              <div className="text-sm sm:text-lg lg:text-xl font-bold tracking-tight text-cyan-400 truncate">
                {formatRupiah(analytics.grossProfit)}
              </div>
              <div className="flex items-center justify-between gap-1 flex-wrap">
                <span className="text-[10px] sm:text-[11px] text-muted-foreground">
                  Margin {analytics.grossMarginPct.toFixed(1)}% • Klik rincian
                </span>
                <DeltaBadge pct={analytics.comparison?.grossProfitDeltaPct} />
              </div>
            </CardContent>
          </Card>

          {/* 4. Biaya Operasional */}
          <Card
            role="button"
            tabIndex={0}
            data-testid="metric-card-expenses"
            onClick={() => setActiveMetricModal("expenses")}
            onKeyDown={(e) =>
              (e.key === "Enter" || e.key === " ") && setActiveMetricModal("expenses")
            }
            className="border-border/60 shadow-sm hover:border-amber-500/60 hover:bg-amber-500/5 transition-all cursor-pointer overflow-hidden min-w-0"
          >
            <CardHeader className="p-3 sm:p-4 pb-1 flex flex-row items-center justify-between space-y-0 gap-1.5">
              <CardTitle className="text-[10.5px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground truncate">
                4. Biaya Operasional
              </CardTitle>
              <div className="h-7 w-7 sm:h-8 sm:w-8 shrink-0 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center">
                <ArrowDownRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </CardHeader>
            <CardContent className="p-3 sm:p-4 pt-1 space-y-1 min-w-0 overflow-hidden">
              <div className="text-sm sm:text-lg lg:text-xl font-bold tracking-tight text-amber-400 truncate">
                {formatRupiah(analytics.operationalExpenses)}
              </div>
              <div className="flex items-center justify-between gap-1 flex-wrap">
                <span className="text-[10px] sm:text-[11px] text-muted-foreground">
                  {analytics.filteredExpenses.length} catatan • Klik rincian
                </span>
                <DeltaBadge pct={analytics.comparison?.expensesDeltaPct} inverse />
              </div>
            </CardContent>
          </Card>

          {/* 5. Laba Bersih */}
          <Card
            role="button"
            tabIndex={0}
            data-testid="metric-card-net-profit"
            onClick={() => setActiveMetricModal("net_profit")}
            onKeyDown={(e) =>
              (e.key === "Enter" || e.key === " ") && setActiveMetricModal("net_profit")
            }
            className="col-span-2 lg:col-span-1 border-border/60 shadow-sm bg-gradient-to-br from-emerald-500/10 via-card to-card hover:border-emerald-500/70 transition-all cursor-pointer overflow-hidden min-w-0"
          >
            <CardHeader className="p-3 sm:p-4 pb-1 flex flex-row items-center justify-between space-y-0 gap-1.5">
              <CardTitle className="text-[10.5px] sm:text-xs uppercase tracking-wider text-emerald-400 font-bold truncate">
                5. Laba Bersih
              </CardTitle>
              <div className="h-7 w-7 sm:h-8 sm:w-8 shrink-0 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                <ArrowUpRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </CardHeader>
            <CardContent className="p-3 sm:p-4 pt-1 space-y-1 min-w-0 overflow-hidden">
              <div
                className={`text-base sm:text-xl lg:text-2xl font-extrabold tracking-tight truncate ${
                  analytics.netProfit >= 0 ? "text-emerald-400" : "text-rose-500"
                }`}
              >
                {formatRupiah(analytics.netProfit)}
              </div>
              <div className="flex items-center justify-between gap-1 flex-wrap">
                <span className="text-[10px] sm:text-[11px] text-muted-foreground">
                  Margin {analytics.netMarginPct.toFixed(1)}% • Klik alur
                </span>
                <DeltaBadge pct={analytics.comparison?.netProfitDeltaPct} />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* PERINGATAN ANOMALI MODAL (Anti Laba Palsu) & STOK MENIPIS */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 print:hidden">
          {analytics.anomalies.totalCount > 0 ? (
            <div
              data-testid="anomaly-warning-banner"
              className="p-3.5 rounded-xl border border-rose-500/40 bg-rose-500/10 space-y-1.5 text-xs"
            >
              <div className="flex items-center gap-2 font-bold text-rose-400">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Deteksi Anomali Modal &amp; Margin ({analytics.anomalies.totalCount} Item Non-Jasa)
                </span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                {analytics.anomalies.zeroCostItems.length > 0 && (
                  <span>
                    • <strong>{analytics.anomalies.zeroCostItems.length} item barang/sparepart</strong>{" "}
                    memiliki Harga Modal <strong>Rp 0</strong> (berpotensi memicu laba semu).{" "}
                  </span>
                )}
                {analytics.anomalies.lowOrNegativeMarginItems.length > 0 && (
                  <span>
                    • <strong>{analytics.anomalies.lowOrNegativeMarginItems.length} item</strong>{" "}
                    dijual sama atau di bawah Harga Modal.
                  </span>
                )}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {[...analytics.anomalies.zeroCostItems, ...analytics.anomalies.lowOrNegativeMarginItems]
                  .slice(0, 4)
                  .map((it) => (
                    <Badge
                      key={it.id}
                      variant="outline"
                      className="text-[10px] border-rose-500/40 text-rose-300"
                    >
                      {it.productName} ({it.ticketNumber ? `#${it.ticketNumber}` : it.invoiceNumber})
                    </Badge>
                  ))}
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 flex items-center gap-2.5 text-xs">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="text-muted-foreground">
                <strong className="text-emerald-400">Validasi Modal &amp; Margin Aman:</strong> Tidak
                ditemukan item fisik bermodal Rp 0 atau penjualan rugi pada periode filter ini.
              </span>
            </div>
          )}

          {lowStockProducts.length > 0 ? (
            <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-center justify-between gap-3 flex-wrap text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                <div>
                  <span className="font-semibold text-amber-400">Peringatan Stok Menipis: </span>
                  <span className="text-muted-foreground">
                    {lowStockProducts.length} barang fisik berada pada atau di bawah batas stok minimum.
                  </span>
                </div>
              </div>
              <Link to="/dashboard/finance/inventory">
                <Button
                  size="sm"
                  variant="outline"
                  className="border-amber-500/40 text-amber-400 hover:bg-amber-500/20 text-xs h-7"
                >
                  Cek Stok
                </Button>
              </Link>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl border border-border/60 bg-card flex items-center gap-2.5 text-xs text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Seluruh stok fisik berada di atas ambang stok minimum.</span>
            </div>
          )}
        </div>

        {/* 5. GRAFIK KEUANGAN 4 SERI (Omzet, Modal HPP, Pengeluaran, Laba Bersih) */}
        <Card className="border-border/60 shadow-sm">
          <CardHeader className="p-4 sm:p-5 pb-2">
            <CardTitle className="text-base font-bold">
              Tren Omzet, Modal (HPP), Pengeluaran, &amp; Laba Bersih
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Perbandingan langsung pendapatan kotor, beban modal, biaya operasional, dan laba bersih ({analytics.periodLabel})
            </p>
          </CardHeader>
          <CardContent className="p-4 sm:p-5 pt-3">
            {analytics.chartData.length === 0 ? (
              <div className="h-60 flex flex-col items-center justify-center text-muted-foreground text-xs border border-dashed rounded-lg">
                <Receipt className="h-8 w-8 mb-2 opacity-40" />
                <p>Belum ada data transaksi atau pengeluaran pada filter periode ini</p>
              </div>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={analytics.chartData}
                    margin={{ top: 10, right: 10, left: -15, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="gradOmzet" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gradHpp" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gradPengeluaran" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gradLabaBersih" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                    <XAxis dataKey="label" stroke="rgba(255,255,255,0.45)" fontSize={11} tickLine={false} />
                    <YAxis
                      stroke="rgba(255,255,255,0.45)"
                      fontSize={11}
                      tickLine={false}
                      tickFormatter={(val) => `Rp${(val / 1000).toFixed(0)}k`}
                    />
                    <Tooltip
                      formatter={(val: number, name: string) => [formatRupiah(Number(val) || 0), name]}
                      contentStyle={{
                        backgroundColor: "#0f172a",
                        borderColor: "#334155",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Legend />
                    <Area
                      type="monotone"
                      dataKey="omzet"
                      name="Omzet"
                      stroke="#10b981"
                      strokeWidth={2}
                      fill="url(#gradOmzet)"
                    />
                    <Area
                      type="monotone"
                      dataKey="hpp"
                      name="Modal (HPP)"
                      stroke="#3b82f6"
                      strokeWidth={1.8}
                      fill="url(#gradHpp)"
                    />
                    <Area
                      type="monotone"
                      dataKey="pengeluaran"
                      name="Pengeluaran"
                      stroke="#f43f5e"
                      strokeWidth={2}
                      fill="url(#gradPengeluaran)"
                    />
                    <Area
                      type="monotone"
                      dataKey="labaBersih"
                      name="Laba Bersih"
                      stroke="#06b6d4"
                      strokeWidth={2.2}
                      fill="url(#gradLabaBersih)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* 6. WAWASAN PRAKTIS: SUMBER PROFIT, METODE PEMBAYARAN, & PIUTANG / DP */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
          {/* Pemisahan Sumber Profit: Jasa Murni vs Sparepart/Barang */}
          <Card className="border-border/60 shadow-sm">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Wrench className="h-4 w-4 text-indigo-400" />
                <span>Sumber Profit: Jasa vs Barang</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-1 space-y-2.5 text-xs">
              <div className="p-2.5 rounded-lg bg-indigo-500/10 border border-indigo-500/30 space-y-1">
                <div className="flex items-center justify-between font-semibold text-indigo-300">
                  <span>Jasa Servis (Modal Rp 0)</span>
                  <span>{analytics.profitSourceSplit.serviceShareOfProfitPct.toFixed(1)}% Laba</span>
                </div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted-foreground">Omzet &amp; Laba Kotor (100%):</span>
                  <span className="font-mono font-bold text-indigo-300">
                    {formatRupiah(analytics.profitSourceSplit.serviceGrossProfit)}
                  </span>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/30 space-y-1">
                <div className="flex items-center justify-between font-semibold text-blue-300">
                  <span>Sparepart &amp; Barang Fisik</span>
                  <span>{analytics.profitSourceSplit.physicalShareOfProfitPct.toFixed(1)}% Laba</span>
                </div>
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Omzet: {formatRupiah(analytics.profitSourceSplit.physicalRevenue)}</span>
                  <span>HPP: {formatRupiah(analytics.profitSourceSplit.physicalHpp)}</span>
                </div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted-foreground">
                    Laba Kotor ({analytics.profitSourceSplit.physicalMarginPct.toFixed(1)}%):
                  </span>
                  <span className="font-mono font-bold text-cyan-400">
                    {formatRupiah(analytics.profitSourceSplit.physicalGrossProfit)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Rekap per Metode Pembayaran */}
          <Card className="border-border/60 shadow-sm">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-emerald-400" />
                <span>Rekap per Metode Pembayaran</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-1 space-y-2 text-xs">
              {analytics.paymentReconciliation.map((m) => (
                <div
                  key={m.method}
                  className="p-2 rounded-lg bg-muted/40 border border-border/60 space-y-1"
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>{m.method}</span>
                    <span
                      className={`font-mono ${
                        m.netCash >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {formatRupiah(m.netCash)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[10.5px] text-muted-foreground font-mono">
                    <span>Masuk: +{formatRupiah(m.cashIn)}</span>
                    <span>Keluar: -{formatRupiah(m.cashOut)}</span>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Info Tagihan Belum Lunas / DP (Piutang Terpisah) */}
          <Card className="border-border/60 shadow-sm">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-400" />
                <span>Tagihan Belum Lunas / DP (Piutang)</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-1 space-y-2.5 text-xs">
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-1">
                <p className="text-[11px] text-muted-foreground">
                  Sisa Piutang Nota DP / Belum Lunas (Tidak dicampur ke Omzet Lunas)
                </p>
                <div className="flex items-baseline justify-between">
                  <span className="font-semibold text-amber-300">
                    {analytics.receivables.unpaidInvoices.length} Nota Aktif
                  </span>
                  <span className="text-sm font-bold font-mono text-amber-400">
                    {formatRupiah(analytics.receivables.unpaidInvoiceRemainingTotal)}
                  </span>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-muted/40 border border-border/60 space-y-1">
                <p className="text-[11px] text-muted-foreground">
                  Penawaran Disetujui Menunggu Terbit Nota
                </p>
                <div className="flex items-baseline justify-between">
                  <span className="font-semibold">
                    {analytics.receivables.approvedUnbilledQuotations.length} Penawaran
                  </span>
                  <span className="font-mono font-bold text-blue-400">
                    {formatRupiah(analytics.receivables.approvedQuotationTotal)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* SOROTAN TERATAS: Item/Jasa Paling Menguntungkan & Pos Pengeluaran Terbesar */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          <Card className="border-border/60 shadow-sm">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Award className="h-4 w-4 text-cyan-400" />
                <span>Item &amp; Jasa Paling Menguntungkan</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-1 text-xs">
              {analytics.topProfitItems.length === 0 ? (
                <p className="text-muted-foreground py-3 text-center">
                  Belum ada data penjualan/servis pada periode ini
                </p>
              ) : (
                <div className="space-y-2">
                  {analytics.topProfitItems.map((it, idx) => (
                    <div
                      key={`${it.name}-${idx}`}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-muted/30 border border-border/50"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{it.name}</p>
                        <p className="text-[10.5px] text-muted-foreground">
                          {it.isService ? "Jasa (Modal Rp 0)" : "Sparepart/Barang"} • {it.quantity}x • Omzet{" "}
                          {formatRupiah(it.revenue)}
                        </p>
                      </div>
                      <span className="font-mono font-bold text-cyan-400 shrink-0">
                        +{formatRupiah(it.grossProfit)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border/60 shadow-sm">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <PieChart className="h-4 w-4 text-rose-400" />
                <span>Pos Kategori Pengeluaran Terbesar</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-1 text-xs">
              {analytics.expenseByCategory.length === 0 ? (
                <p className="text-muted-foreground py-3 text-center">
                  Belum ada pengeluaran operasional pada periode ini
                </p>
              ) : (
                <div className="space-y-2">
                  {analytics.expenseByCategory.slice(0, 5).map((cat) => (
                    <div
                      key={cat.category}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-muted/30 border border-border/50"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{cat.category}</p>
                        <p className="text-[10.5px] text-muted-foreground">
                          {cat.count} transaksi • {cat.sharePct.toFixed(1)}% dari total biaya
                        </p>
                      </div>
                      <span className="font-mono font-bold text-rose-400 shrink-0">
                        -{formatRupiah(cat.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* 4. SECTION ANALISIS KEUNTUNGAN KOTOR & BERSIH PER TIKET / TRANSAKSI (EXPANDABLE PER ITEM) */}
        <Card className="border-border/70 shadow-sm">
          <CardHeader className="p-4 pb-3 border-b border-border/60 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base font-bold">
                  Rincian Profit per Tiket &amp; Transaksi
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Klik salah satu baris tiket/nota untuk melihat rincian Harga Jual, Modal (Jasa = Rp 0), dan Laba Kotor tiap item
                </p>
              </div>
              <Badge variant="outline" className="w-fit text-xs">
                {displayedProfitTickets.length} / {analytics.filteredTickets.length} Transaksi
              </Badge>
            </div>

            {/* Kontrol Cek Cepat Khusus di Tabel Rincian Profit */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 print:hidden">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Cek cepat No. Tiket, No. Nota, Pelanggan, atau Nama Item..."
                  value={ticketQuickSearch}
                  onChange={(e) => setTicketQuickSearch(e.target.value)}
                  className="pl-8 h-8 text-xs"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant={onlyLowMarginOrLoss ? "destructive" : "outline"}
                onClick={() => setOnlyLowMarginOrLoss((v) => !v)}
                className="h-8 text-xs gap-1.5"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Hanya yang Margin Rendah / Rugi</span>
              </Button>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/60 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border">
                  <tr>
                    <th className="py-2.5 px-3 w-8" />
                    <th className="py-2.5 px-3">No. Tiket / Nota</th>
                    <th className="py-2.5 px-3">Tanggal</th>
                    <th className="py-2.5 px-3">Pelanggan</th>
                    <th className="py-2.5 px-3">Jenis Transaksi</th>
                    <th className="py-2.5 px-3 text-right">Omzet (Jual)</th>
                    <th className="py-2.5 px-3 text-right">Modal (HPP)</th>
                    <th className="py-2.5 px-3 text-right">Laba Kotor (Rp &amp; %)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {displayedProfitTickets.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-muted-foreground">
                        Tidak ada tiket/transaksi yang cocok dengan filter saat ini
                      </td>
                    </tr>
                  ) : (
                    displayedProfitTickets.map((t) => {
                      const isExpanded = expandedIds.has(t.invoiceId);
                      return (
                        <Fragment key={t.invoiceId}>
                          <tr
                            role="button"
                            tabIndex={0}
                            data-testid={`profit-ticket-row-${t.invoiceId}`}
                            onClick={() => toggleExpandTicket(t.invoiceId)}
                            onKeyDown={(e) =>
                              (e.key === "Enter" || e.key === " ") &&
                              toggleExpandTicket(t.invoiceId)
                            }
                            className={`cursor-pointer transition-colors ${
                              isExpanded ? "bg-emerald-500/5" : "hover:bg-muted/30"
                            }`}
                          >
                            <td className="py-2.5 px-3 text-muted-foreground">
                              {isExpanded ? (
                                <ChevronDown className="h-4 w-4 text-emerald-400" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {t.ticketNumber && (
                                  <Badge className="bg-purple-600/20 text-purple-300 border-purple-500/30 text-[10px] px-1.5 py-0 font-mono">
                                    #{t.ticketNumber}
                                  </Badge>
                                )}
                                <span className="font-mono font-semibold">{t.invoiceNumber}</span>
                                {t.hasAnomaly && (
                                  <span
                                    title="Terdapat item fisik dengan modal Rp 0 atau margin <= 0"
                                    className="inline-flex items-center"
                                  >
                                    <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap text-muted-foreground">
                              {t.date}
                            </td>
                            <td className="py-2.5 px-3 font-medium">{t.customerName}</td>
                            <td className="py-2.5 px-3">
                              <Badge
                                variant="outline"
                                className={`text-[10px] ${
                                  t.mixKind === "Jasa Servis"
                                    ? "border-indigo-500/40 text-indigo-400"
                                    : t.mixKind === "Campuran"
                                    ? "border-purple-500/40 text-purple-400"
                                    : "border-blue-500/40 text-blue-400"
                                }`}
                              >
                                {t.documentLabel} • {t.mixKind}
                              </Badge>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold">
                              {formatRupiah(t.omzet)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-blue-400">
                              {formatRupiah(t.hpp)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono">
                              <span
                                className={`font-bold ${
                                  t.grossProfit >= 0 ? "text-emerald-400" : "text-rose-400"
                                }`}
                              >
                                {formatRupiah(t.grossProfit)}
                              </span>
                              <span className="text-[10.5px] text-muted-foreground ml-1.5">
                                ({t.marginPct.toFixed(1)}%)
                              </span>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-muted/25">
                              <td colSpan={8} className="p-3 sm:p-4">
                                <div className="rounded-lg border border-border bg-card overflow-hidden space-y-0">
                                  <div className="px-3 py-2 bg-muted/50 border-b border-border flex items-center justify-between text-[11px]">
                                    <span className="font-semibold">
                                      Rincian Item — {t.referenceLabel} ({t.paymentMethod})
                                    </span>
                                    <span className="text-muted-foreground">
                                      Jasa otomatis Modal Rp 0 (Margin 100%)
                                    </span>
                                  </div>
                                  <table className="w-full text-[11px]">
                                    <thead className="bg-muted/30 text-muted-foreground border-b border-border/60">
                                      <tr>
                                        <th className="py-2 px-3 text-left">Nama Item / Tindakan</th>
                                        <th className="py-2 px-3 text-left">Kategori Item</th>
                                        <th className="py-2 px-3 text-center">Qty</th>
                                        <th className="py-2 px-3 text-right">Harga Jual</th>
                                        <th className="py-2 px-3 text-right">Modal (HPP)</th>
                                        <th className="py-2 px-3 text-right">Laba Kotor Item</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/50">
                                      {t.items.length === 0 ? (
                                        <tr>
                                          <td
                                            colSpan={6}
                                            className="py-3 px-3 text-center text-muted-foreground"
                                          >
                                            Nota ringkas tanpa baris sub-item terpisah
                                          </td>
                                        </tr>
                                      ) : (
                                        t.items.map((it) => (
                                          <tr key={it.id}>
                                            <td className="py-2 px-3 font-medium">
                                              {it.productName}
                                              {it.sku && (
                                                <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">
                                                  [{it.sku}]
                                                </span>
                                              )}
                                              {it.hasZeroCostAnomaly && (
                                                <Badge
                                                  variant="outline"
                                                  className="ml-2 text-[9px] border-rose-500/40 text-rose-400"
                                                >
                                                  Cek Modal Rp 0
                                                </Badge>
                                              )}
                                              {!it.hasZeroCostAnomaly &&
                                                it.hasLowOrNegativeMarginAnomaly && (
                                                  <Badge
                                                    variant="outline"
                                                    className="ml-2 text-[9px] border-amber-500/40 text-amber-400"
                                                  >
                                                    Margin &le; 0%
                                                  </Badge>
                                                )}
                                            </td>
                                            <td className="py-2 px-3">
                                              {it.isService ? (
                                                <span className="text-indigo-400 font-medium">
                                                  Jasa (Modal Rp 0)
                                                </span>
                                              ) : (
                                                <span className="text-blue-400">
                                                  Sparepart / Barang
                                                </span>
                                              )}
                                            </td>
                                            <td className="py-2 px-3 text-center font-mono">
                                              {it.quantity} {it.unit}
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono">
                                              {formatRupiah(it.sellingSubtotal)}
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono text-blue-400">
                                              {formatRupiah(it.hppSubtotal)}
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-400">
                                              {formatRupiah(it.grossProfit)} ({it.marginPct.toFixed(0)}%)
                                            </td>
                                          </tr>
                                        ))
                                      )}
                                      {(t.discountAmount > 0 || t.taxAdjustment !== 0) && (
                                        <tr className="bg-muted/20 text-muted-foreground">
                                          <td colSpan={3} className="py-1.5 px-3 italic">
                                            Penyesuaian Diskon / Pajak Nota
                                          </td>
                                          <td className="py-1.5 px-3 text-right font-mono">
                                            {formatRupiah(t.taxAdjustment - t.discountAmount)}
                                          </td>
                                          <td className="py-1.5 px-3 text-right font-mono">Rp 0</td>
                                          <td className="py-1.5 px-3 text-right font-mono">
                                            {formatRupiah(t.taxAdjustment - t.discountAmount)}
                                          </td>
                                        </tr>
                                      )}
                                    </tbody>
                                    <tfoot className="bg-emerald-500/10 border-t border-emerald-500/30 font-bold">
                                      <tr>
                                        <td colSpan={3} className="py-2 px-3">
                                          SUBTOTAL TIKET / NOTA
                                        </td>
                                        <td className="py-2 px-3 text-right font-mono">
                                          {formatRupiah(t.omzet)}
                                        </td>
                                        <td className="py-2 px-3 text-right font-mono text-blue-400">
                                          {formatRupiah(t.hpp)}
                                        </td>
                                        <td className="py-2 px-3 text-right font-mono text-emerald-400">
                                          {formatRupiah(t.grossProfit)} ({t.marginPct.toFixed(1)}%)
                                        </td>
                                      </tr>
                                    </tfoot>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Hubungan Akumulasi ke Laba Bersih Final */}
            <div className="p-3.5 sm:p-4 bg-muted/40 border-t border-border flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  Total Laba Kotor Filter Aktif:{" "}
                  <strong className="font-mono text-cyan-400">
                    {formatRupiah(analytics.grossProfit)}
                  </strong>
                </span>
                <span className="text-muted-foreground">−</span>
                <span>
                  Biaya Operasional Periode Sama:{" "}
                  <strong className="font-mono text-amber-400">
                    {formatRupiah(analytics.operationalExpenses)}
                  </strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold uppercase text-[11px] text-muted-foreground">
                  = Laba Bersih Final:
                </span>
                <span
                  className={`text-base font-extrabold font-mono ${
                    analytics.netProfit >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {formatRupiah(analytics.netProfit)}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 7. SECTION PERMANEN: LAPORAN RINGKAS & REKAPITULASI ARUS KAS (Penggabungan FinanceReports) */}
        <Card className="border-border/70 shadow-sm">
          <CardHeader className="p-4 pb-3 border-b border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-base font-bold">
                  Laporan Ringkas &amp; Rekapitulasi Arus Kas
                </CardTitle>
                <Badge variant="outline" className="text-[11px]">
                  {analytics.periodLabel}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Rekap Laba Rugi dan buku besar arus kas masuk/keluar yang tersinkronisasi penuh dengan Filter Lanjutan
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <Button
                size="sm"
                variant="outline"
                disabled={
                  exporting ||
                  loading ||
                  (analytics.filteredTickets.length === 0 &&
                    analytics.filteredExpenses.length === 0)
                }
                onClick={() => void handleExportReportExcel()}
                className="gap-1.5 text-xs h-8 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10"
              >
                {exporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileDown className="h-3.5 w-3.5" />
                )}
                <span>Export Excel (3 Sheet)</span>
              </Button>
              <Button
                size="sm"
                onClick={() => window.print()}
                className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 text-xs h-8"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Cetak Laporan</span>
              </Button>
            </div>
          </CardHeader>

          <CardContent className="p-4 space-y-4">
            {/* Ringkasan Laba Rugi Kompak */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
              <div className="p-3 rounded-lg border border-border/60 bg-muted/20">
                <p className="text-[11px] text-muted-foreground">Pemasukan (Omzet)</p>
                <p className="font-mono font-bold text-sm text-emerald-400 mt-0.5">
                  {formatRupiah(analytics.omzet)}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-border/60 bg-muted/20">
                <p className="text-[11px] text-muted-foreground">Beban Modal (HPP)</p>
                <p className="font-mono font-bold text-sm text-blue-400 mt-0.5">
                  {formatRupiah(analytics.hpp)}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-border/60 bg-muted/20">
                <p className="text-[11px] text-muted-foreground">Laba Kotor</p>
                <p className="font-mono font-bold text-sm text-cyan-400 mt-0.5">
                  {formatRupiah(analytics.grossProfit)}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-border/60 bg-muted/20">
                <p className="text-[11px] text-muted-foreground">Biaya Operasional</p>
                <p className="font-mono font-bold text-sm text-amber-400 mt-0.5">
                  {formatRupiah(analytics.operationalExpenses)}
                </p>
              </div>
              <div className="col-span-2 lg:col-span-1 p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10">
                <p className="text-[11px] font-semibold text-emerald-400">Laba Bersih Akhir</p>
                <p
                  className={`font-mono font-extrabold text-sm mt-0.5 ${
                    analytics.netProfit >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {formatRupiah(analytics.netProfit)}
                </p>
              </div>
            </div>

            {/* Rekapitulasi Arus Kas (Masuk vs Keluar — HPP, Gaji Karyawan, Ops Lainnya) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 space-y-1.5">
                <div className="flex items-center justify-between font-semibold text-emerald-400">
                  <span>Arus Kas Masuk (Omzet)</span>
                  <span className="font-mono">{formatRupiah(analytics.cashflowSummary.cashInTotal)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>• Jasa Servis</span>
                  <span className="font-mono">{formatRupiah(analytics.cashflowSummary.cashInService)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>• Penjualan Barang</span>
                  <span className="font-mono">{formatRupiah(analytics.cashflowSummary.cashInGoods)}</span>
                </div>
              </div>

              <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/5 space-y-1.5">
                <div className="flex items-center justify-between font-semibold text-rose-400">
                  <span>Arus Kas Keluar Total</span>
                  <span className="font-mono">-{formatRupiah(analytics.cashflowSummary.cashOutTotal)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>• Beban Modal (HPP)</span>
                  <span className="font-mono">-{formatRupiah(analytics.cashflowSummary.cashOutHpp)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>• Total Gaji Karyawan</span>
                  <span className="font-mono">-{formatRupiah(analytics.cashflowSummary.cashOutPayroll)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>• Operasional Lainnya</span>
                  <span className="font-mono">-{formatRupiah(analytics.cashflowSummary.cashOutOtherExpenses)}</span>
                </div>
              </div>

              <div className="p-3 rounded-lg border border-cyan-500/30 bg-cyan-500/5 flex flex-col justify-between">
                <div>
                  <p className="font-semibold text-cyan-400">Arus Kas Bersih (Net Cash Flow)</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Arus Kas Masuk dikurangi Modal (HPP), Gaji Karyawan, &amp; Biaya Operasional Lainnya
                  </p>
                </div>
                <p
                  className={`font-mono font-extrabold text-lg mt-2 ${
                    analytics.cashflowSummary.netCashFlow >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {formatRupiah(analytics.cashflowSummary.netCashFlow)}
                </p>
              </div>
            </div>

            {/* Tabel Buku Besar Arus Kas Kronologis */}
            <div className="rounded-lg border border-border overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/70 text-muted-foreground uppercase text-[10px] tracking-wider sticky top-0 border-b border-border">
                  <tr>
                    <th className="py-2.5 px-3">Tanggal</th>
                    <th className="py-2.5 px-3">Arus</th>
                    <th className="py-2.5 px-3">Referensi</th>
                    <th className="py-2.5 px-3">Deskripsi</th>
                    <th className="py-2.5 px-3">Kategori</th>
                    <th className="py-2.5 px-3">Metode</th>
                    <th className="py-2.5 px-3 text-right">Nominal Arus Kas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {analytics.cashflowRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-muted-foreground">
                        Belum ada catatan arus kas pada periode &amp; filter ini
                      </td>
                    </tr>
                  ) : (
                    analytics.cashflowRows.map((row, idx) => (
                      <tr key={`${row.ref}-${idx}`} className="hover:bg-muted/20">
                        <td className="py-2 px-3 whitespace-nowrap text-muted-foreground">
                          {row.isoDate}
                        </td>
                        <td className="py-2 px-3">
                          <Badge
                            className={`text-[9px] px-1.5 py-0 ${
                              row.type === "in"
                                ? "bg-emerald-600/20 text-emerald-400 border-emerald-500/30"
                                : "bg-rose-500/20 text-rose-400 border-rose-500/30"
                            }`}
                          >
                            {row.type === "in" ? "Masuk" : "Keluar"}
                          </Badge>
                        </td>
                        <td className="py-2 px-3 font-mono font-medium">{row.ref}</td>
                        <td className="py-2 px-3 font-medium">{row.description}</td>
                        <td className="py-2 px-3 text-muted-foreground">{row.category}</td>
                        <td className="py-2 px-3">{row.paymentMethod}</td>
                        <td
                          className={`py-2 px-3 text-right font-mono font-bold ${
                            row.type === "in" ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {row.type === "in"
                            ? `+${formatRupiah(row.amount)}`
                            : `-${formatRupiah(row.amount)}`}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* MODAL RINCIAN 5 KARTU METRIK UTAMA */}
        <OverviewMetricDetailDialog
          activeMetric={activeMetricModal}
          onClose={() => setActiveMetricModal(null)}
          analytics={analytics}
          formatRupiah={formatRupiah}
        />

        {/* MODAL PRATINJAU IMPORT RINCIAN OMZET & HPP */}
        <Dialog open={revImportOpen} onOpenChange={setRevImportOpen}>
          <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Pratinjau Import Rincian Omzet &amp; Modal (HPP)</DialogTitle>
              <DialogDescription>
                Baris dikelompokkan berdasarkan Nomor_Nota_Unik. Nota yang sudah ada di POS atau pernah diimpor otomatis ditolak agar omzet tidak dobel.
              </DialogDescription>
            </DialogHeader>
            {revParseResult && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-2.5 rounded border bg-emerald-500/10">
                    <div className="text-muted-foreground">Nota Siap Impor</div>
                    <div className="text-lg font-bold text-emerald-400">
                      {revParseResult.validDocumentCount}
                    </div>
                  </div>
                  <div className="p-2.5 rounded border bg-rose-500/10">
                    <div className="text-muted-foreground">Ditolak / Duplikat</div>
                    <div className="text-lg font-bold text-rose-400">
                      {revParseResult.errorCount} ({revParseResult.duplicateDocumentCount} dup)
                    </div>
                  </div>
                  <div className="p-2.5 rounded border bg-muted/30">
                    <div className="text-muted-foreground">Total Omzet Valid</div>
                    <div className="text-sm font-bold text-emerald-400">
                      {formatRupiah(revParseResult.totalRevenue)}
                    </div>
                  </div>
                  <div className="p-2.5 rounded border bg-muted/30">
                    <div className="text-muted-foreground">Total Modal (HPP)</div>
                    <div className="text-sm font-bold text-blue-400">
                      {formatRupiah(revParseResult.totalHpp)}
                    </div>
                  </div>
                </div>

                <div className="rounded border overflow-x-auto max-h-64">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/60 border-b sticky top-0">
                      <tr>
                        <th className="py-2 px-2 text-left">Tanggal</th>
                        <th className="py-2 px-2 text-left">No. Nota</th>
                        <th className="py-2 px-2 text-left">Pelanggan</th>
                        <th className="py-2 px-2 text-right">Omzet</th>
                        <th className="py-2 px-2 text-right">Modal HPP</th>
                        <th className="py-2 px-2 text-left">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {revParseResult.rows.map((r) => (
                        <tr key={`${r.rowNumber}-${String(r.rawPreview.invoice_number)}`} className="border-b last:border-0">
                          <td className="py-1.5 px-2">{String(r.rawPreview.date)}</td>
                          <td className="py-1.5 px-2 font-mono">{String(r.rawPreview.invoice_number)}</td>
                          <td className="py-1.5 px-2">{String(r.rawPreview.customer_name)}</td>
                          <td className="py-1.5 px-2 text-right font-mono">
                            {formatRupiah(Number(r.rawPreview.grand_total) || 0)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono">
                            {formatRupiah(Number(r.rawPreview.total_hpp) || 0)}
                          </td>
                          <td className="py-1.5 px-2">
                            {r.isValid ? (
                              <span className="text-emerald-400">Valid ({String(r.rawPreview.item_count)})</span>
                            ) : (
                              <span className="text-rose-400">{r.errors.join("; ")}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setRevImportOpen(false)}>
                Batal
              </Button>
              <Button
                onClick={() => void handleConfirmRevenueImport()}
                disabled={importingRev || !revParseResult || revParseResult.validDocumentCount === 0}
                className="bg-emerald-600 hover:bg-emerald-700"
              >
                {importingRev
                  ? "Menyimpan..."
                  : `Import ${revParseResult?.validDocumentCount || 0} Nota Omzet`}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </DashboardLayout>
  );
}
