import { useState, useEffect, useMemo, useCallback } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { useAuth } from "@/contexts/AuthContext";
import { useRealtimeSync } from "@/contexts/RealtimeProvider";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_METHODS,
  financeService,
  FinanceExpense,
} from "@/services/financeService";
import { ExcelImportDialog, type ExcelPreviewColumn } from "@/components/finance/ExcelImportDialog";
import {
  downloadExpenseExcelTemplate,
  parseAndValidateExpenseExcel,
  type ExpenseImportPayload,
} from "@/lib/excelImport";
import {
  countActiveExpenseFilters,
  DEFAULT_EXPENSE_FILTERS,
  exportExpensesToExcel,
  extractExpensePaymentMethod,
  filterAndSortExpenses,
  resolveDateRangeForPreset,
  stripExpensePaymentMethodTag,
  type ExpenseDatePreset,
  type ExpenseFilterState,
  type ExpenseSortOption,
} from "@/lib/financeFiltersAndExport";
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
  ArrowDownRight,
  Calendar,
  Tag,
  Trash2,
  Edit,
  DollarSign,
  ReceiptText,
  Download,
  FileSpreadsheet,
  FileDown,
  Loader2,
  SlidersHorizontal,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { format, parseISO, startOfMonth, endOfMonth, isWithinInterval } from "date-fns";
import { id as idLocale } from "date-fns/locale";

const EXPENSE_PREVIEW_COLUMNS: ExcelPreviewColumn[] = [
  { key: "date", label: "Tanggal" },
  { key: "category", label: "Kategori" },
  { key: "title", label: "Deskripsi Pengeluaran" },
  { key: "amount", label: "Nominal", align: "right" },
  { key: "payment_method", label: "Metode" },
  { key: "notes", label: "Catatan" },
];

export default function FinanceExpenses() {
  const { hasRole } = useAuth();
  const canManageFinance = hasRole("owner") || hasRole("finance");

  const [expenses, setExpenses] = useState<FinanceExpense[]>([]);
  const [filters, setFilters] = useState<ExpenseFilterState>(DEFAULT_EXPENSE_FILTERS);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [loading, setLoading] = useState(true);

  // Modal states
  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<FinanceExpense | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FinanceExpense | null>(null);

  // Form states
  const [formDate, setFormDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [formTitle, setFormTitle] = useState("");
  const [formCategory, setFormCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [formAmount, setFormAmount] = useState<number>(0);
  const [formNotes, setFormNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await financeService.getExpenses();
      setExpenses(data);
    } catch (err: any) {
      console.error("Failed to load expenses:", err);
      if (!silent) {
        toast.error(err?.message || "Gagal memuat data pengeluaran dari database cloud.");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const handleVisibilityRefresh = () => {
      if (!document.hidden) {
        void loadData(true);
      }
    };
    window.addEventListener("focus", handleVisibilityRefresh);
    document.addEventListener("visibilitychange", handleVisibilityRefresh);
    return () => {
      window.removeEventListener("focus", handleVisibilityRefresh);
      document.removeEventListener("visibilitychange", handleVisibilityRefresh);
    };
  }, [loadData]);

  useRealtimeSync(["finance_expenses"], () => {
    loadData(true);
  });

  const categoryList = useMemo(() => {
    const set = new Set<string>([
      ...EXPENSE_CATEGORIES,
      ...expenses.map((e) => e.category).filter(Boolean),
    ]);
    return ["Semua", ...Array.from(set)];
  }, [expenses]);

  // Filter & sort expenses
  const filteredExpenses = useMemo(
    () => filterAndSortExpenses(expenses, filters),
    [expenses, filters]
  );

  const activeFilterCount = useMemo(() => countActiveExpenseFilters(filters), [filters]);
  const hasAnyFilterOrCustomSort = activeFilterCount > 0 || filters.sortBy !== "newest";

  const filteredTotalAmount = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [filteredExpenses]
  );

  const handleDatePresetChange = (preset: ExpenseDatePreset) => {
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
    setFilters(DEFAULT_EXPENSE_FILTERS);
  };

  const handleExportExpenses = async () => {
    if (!canManageFinance || filteredExpenses.length === 0) return;
    setExporting(true);
    try {
      const fileName = await exportExpensesToExcel(filteredExpenses, filters);
      toast.success(`Berhasil mengekspor ${filteredExpenses.length} catatan pengeluaran ke ${fileName}`);
    } catch (err: any) {
      toast.error(err?.message || "Gagal mengekspor data pengeluaran ke Excel");
    } finally {
      setExporting(false);
    }
  };

  // Summaries
  const thisMonthExpenses = useMemo(() => {
    const now = new Date();
    const start = startOfMonth(now);
    const end = endOfMonth(now);

    return expenses
      .filter((e) => {
        const d = parseISO(e.date || e.created_at);
        return isWithinInterval(d, { start, end });
      })
      .reduce((sum, e) => sum + (e.amount || 0), 0);
  }, [expenses]);

  const todayExpenses = useMemo(() => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    return expenses
      .filter((e) => (e.date || e.created_at).slice(0, 10) === todayStr)
      .reduce((sum, e) => sum + (e.amount || 0), 0);
  }, [expenses]);

  const openAddModal = () => {
    if (!canManageFinance) {
      toast.error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan mencatat pengeluaran.");
      return;
    }
    setEditingExpense(null);
    setFormDate(format(new Date(), "yyyy-MM-dd"));
    setFormTitle("");
    setFormCategory(EXPENSE_CATEGORIES[0]);
    setFormAmount(0);
    setFormNotes("");
    setModalOpen(true);
  };

  const handleConfirmExpenseImport = async (validItems: ExpenseImportPayload[]) => {
    if (!canManageFinance) {
      toast.error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan mengimpor pengeluaran.");
      throw new Error("Forbidden");
    }
    try {
      const created = await financeService.bulkImportExpenses(validItems);
      toast.success(`${created.length} catatan pengeluaran berhasil diimpor.`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal mengimpor data pengeluaran");
      throw err;
    }
  };

  const isPayrollSyncedExpense = (exp: FinanceExpense) =>
    exp.source_type === "payroll_sync" ||
    String(exp.source_ref_key || "").startsWith("payroll-");

  const openEditModal = (exp: FinanceExpense) => {
    if (isPayrollSyncedExpense(exp)) {
      toast.error(
        "Pengeluaran ini tersinkron otomatis dari modul Kelola Gaji & Karyawan. Silakan ubah dari halaman Kelola Gaji & Karyawan."
      );
      return;
    }
    setEditingExpense(exp);
    setFormDate(exp.date ? exp.date.slice(0, 10) : format(new Date(), "yyyy-MM-dd"));
    setFormTitle(exp.title);
    setFormCategory(exp.category);
    setFormAmount(exp.amount);
    setFormNotes(exp.notes || "");
    setModalOpen(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) {
      toast.error("Nama pengeluaran wajib diisi!");
      return;
    }
    if (formAmount <= 0) {
      toast.error("Nominal pengeluaran harus lebih dari 0!");
      return;
    }

    const catLower = formCategory.trim().toLowerCase();
    const targetMonth = String(formDate || "").slice(0, 7);
    if (
      !editingExpense &&
      (catLower === "gaji karyawan" || catLower === "gaji & uang makan staf") &&
      expenses.some(
        (exp) => isPayrollSyncedExpense(exp) && String(exp.date || "").slice(0, 7) === targetMonth
      )
    ) {
      toast.error(
        `Periode ${targetMonth} sudah memiliki catatan Gaji Karyawan tersinkron otomatis. Kelola via menu Kelola Gaji & Karyawan agar tidak dobel.`
      );
      return;
    }

    setSubmitting(true);
    try {
      if (editingExpense) {
        await financeService.updateExpense(editingExpense.id, {
          date: formDate,
          title: formTitle.trim(),
          category: formCategory,
          amount: Number(formAmount),
          notes: formNotes.trim() || null,
        });
        toast.success("Catatan pengeluaran berhasil diperbarui");
      } else {
        await financeService.createExpense({
          date: formDate,
          title: formTitle.trim(),
          category: formCategory,
          amount: Number(formAmount),
          notes: formNotes.trim() || null,
        });
        toast.success("Catatan pengeluaran berhasil ditambahkan");
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Gagal menyimpan pengeluaran");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    if (isPayrollSyncedExpense(deleteTarget)) {
      toast.error(
        "Pengeluaran tersinkron dari Penggajian tidak dapat dihapus langsung. Ubah status gaji di menu Kelola Gaji & Karyawan."
      );
      setDeleteTarget(null);
      return;
    }
    try {
      await financeService.deleteExpense(deleteTarget.id);
      toast.success("Pengeluaran berhasil dihapus");
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Gagal menghapus pengeluaran");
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
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Pengeluaran Operasional</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Catat seluruh biaya operasional toko/kantor di luar kulakan agar laba bersih akurat
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {canManageFinance && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={exporting || loading || filteredExpenses.length === 0}
                  onClick={() => void handleExportExpenses()}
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
                    void downloadExpenseExcelTemplate(expenses).catch(() =>
                      toast.error("Gagal membuat file template Excel Pengeluaran")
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
                  <span>Catat Pengeluaran Baru</span>
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3.5">
          <Card className="border-border/60 min-w-0 overflow-hidden">
            <CardContent className="p-3.5 sm:p-4 flex items-center justify-between gap-2 min-w-0 overflow-hidden">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] sm:text-xs text-muted-foreground uppercase font-semibold truncate">Pengeluaran Hari Ini</p>
                <p
                  className="text-base sm:text-xl font-bold mt-0.5 sm:mt-1 text-amber-400 truncate"
                  title={formatRupiah(todayExpenses)}
                >
                  {formatRupiah(todayExpenses)}
                </p>
              </div>
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0">
                <Calendar className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/60 min-w-0 overflow-hidden">
            <CardContent className="p-3.5 sm:p-4 flex items-center justify-between gap-2 min-w-0 overflow-hidden">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] sm:text-xs text-muted-foreground uppercase font-semibold truncate">Pengeluaran Bulan Ini</p>
                <p
                  className="text-base sm:text-xl font-bold mt-0.5 sm:mt-1 text-rose-400 truncate"
                  title={formatRupiah(thisMonthExpenses)}
                >
                  {formatRupiah(thisMonthExpenses)}
                </p>
              </div>
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-rose-500/10 text-rose-400 flex items-center justify-center shrink-0">
                <ArrowDownRight className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/60 min-w-0 overflow-hidden">
            <CardContent className="p-3.5 sm:p-4 flex items-center justify-between gap-2 min-w-0 overflow-hidden">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] sm:text-xs text-muted-foreground uppercase font-semibold truncate">Total Catatan</p>
                <p className="text-base sm:text-xl font-bold mt-0.5 sm:mt-1 truncate">{expenses.length} Transaksi</p>
              </div>
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0">
                <ReceiptText className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Search, Period Shortcuts, Sort & Advanced Filter */}
        <div className="space-y-2.5">
          <div className="flex flex-col lg:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Cari deskripsi pengeluaran, catatan, kategori, atau metode pembayaran..."
                value={filters.search}
                onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
                className="pl-9 h-9 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter Metode Pembayaran"
                value={filters.paymentMethod}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, paymentMethod: e.target.value }))
                }
                className="h-9 px-2.5 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="Semua">Semua Metode</option>
                {EXPENSE_PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
                <option value="Belum Ditentukan">Tanpa Label Metode</option>
              </select>

              <select
                aria-label="Urutkan Pengeluaran"
                value={filters.sortBy}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    sortBy: e.target.value as ExpenseSortOption,
                  }))
                }
                className="h-9 px-2.5 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="newest">Urutkan: Terbaru</option>
                <option value="oldest">Urutkan: Terlama</option>
                <option value="amount_desc">Urutkan: Nominal Tertinggi</option>
                <option value="amount_asc">Urutkan: Nominal Terendah</option>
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

          {/* Quick Period Shortcuts */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground mr-1">Periode:</span>
            {(
              [
                { id: "all", label: "Semua Waktu" },
                { id: "today", label: "Hari Ini" },
                { id: "last7days", label: "7 Hari Terakhir" },
                { id: "thisMonth", label: "Bulan Ini" },
                { id: "lastMonth", label: "Bulan Lalu" },
                { id: "thisYear", label: "Tahun Ini" },
                { id: "custom", label: "Kustom" },
              ] as Array<{ id: ExpenseDatePreset; label: string }>
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  handleDatePresetChange(preset.id);
                  if (preset.id === "custom") setShowAdvancedFilters(true);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors ${
                  filters.datePreset === preset.id
                    ? "bg-emerald-600/15 border-emerald-500/50 text-emerald-400 font-semibold"
                    : "bg-card border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {showAdvancedFilters && (
            <Card className="border-border/60 bg-muted/20">
              <CardContent className="p-3.5 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Dari Tanggal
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
                      Sampai Tanggal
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

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Nominal Minimum (Rp)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      placeholder="Contoh: 50000"
                      value={filters.minAmount}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, minAmount: e.target.value }))
                      }
                      className="h-8 text-xs font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Nominal Maksimum (Rp)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      placeholder="Contoh: 5000000"
                      value={filters.maxAmount}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, maxAmount: e.target.value }))
                      }
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-border/50">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Kategori Pengeluaran
                    </label>
                    <select
                      aria-label="Pilih Kategori Pengeluaran"
                      value={filters.category}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, category: e.target.value }))
                      }
                      className="w-full h-8 px-2.5 rounded-md border border-input bg-background text-xs"
                    >
                      {categoryList.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Metode Pembayaran
                    </label>
                    <select
                      aria-label="Pilih Metode Pembayaran"
                      value={filters.paymentMethod}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, paymentMethod: e.target.value }))
                      }
                      className="w-full h-8 px-2.5 rounded-md border border-input bg-background text-xs"
                    >
                      <option value="Semua">Semua Metode Pembayaran</option>
                      {EXPENSE_PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                      <option value="Belum Ditentukan">Tanpa Label Metode</option>
                    </select>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Quick Category Pills */}
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {categoryList.map((cat) => (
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

          {/* Kartu Ringkasan Hasil Filter */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/5 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge variant="outline" className="border-rose-500/40 text-rose-400 text-[11px]">
                Menampilkan: {filteredExpenses.length} / {expenses.length} Transaksi
              </Badge>
              <span className="text-muted-foreground">
                Total Nominal Terfilter:{" "}
                <strong className="text-rose-400 font-mono text-sm">
                  {formatRupiah(filteredTotalAmount)}
                </strong>
              </span>
            </div>
            {hasAnyFilterOrCustomSort && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-[11px] font-medium text-emerald-400 hover:underline flex items-center gap-1"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset Filter</span>
              </button>
            )}
          </div>
        </div>

        {/* Expenses Table */}
        <Card className="border-border/60 shadow-sm">
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/60 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border">
                  <tr>
                    <th className="py-3 px-4">Tanggal</th>
                    <th className="py-3 px-4">Nama Pengeluaran</th>
                    <th className="py-3 px-4">Kategori</th>
                    <th className="py-3 px-4">Catatan</th>
                    <th className="py-3 px-4 text-right">Nominal</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        {expenses.length > 0
                          ? "Tidak ada pengeluaran yang cocok dengan pencarian atau filter"
                          : "Belum ada catatan pengeluaran"}
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.map((exp) => {
                      const method = extractExpensePaymentMethod(exp);
                      const cleanNote = stripExpensePaymentMethodTag(exp.notes);
                      const isSyncedPayroll = isPayrollSyncedExpense(exp);
                      return (
                        <tr key={exp.id} className="hover:bg-muted/20 transition-colors">
                          <td className="py-3 px-4 text-muted-foreground whitespace-nowrap">
                            {format(parseISO(exp.date || exp.created_at), "dd MMMM yyyy", {
                              locale: idLocale,
                            })}
                          </td>
                          <td className="py-3 px-4 font-semibold text-foreground">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{exp.title}</span>
                              {isSyncedPayroll && (
                                <Badge className="bg-emerald-600/20 text-emerald-500 border-emerald-500/30 text-[10px] px-1.5 py-0">
                                  Sinkron dari Penggajian
                                </Badge>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <Badge variant="outline" className="text-[10px] px-2 py-0.5">
                              {exp.category}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-muted-foreground max-w-xs truncate">
                            <div className="flex items-center gap-1.5 truncate">
                              {method !== "-" && (
                                <Badge
                                  variant="secondary"
                                  className="text-[10px] px-1.5 py-0 shrink-0 font-normal"
                                >
                                  {method}
                                </Badge>
                              )}
                              <span className="truncate">{cleanNote || (method === "-" ? "-" : "")}</span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-rose-400 font-mono text-sm">
                            -{formatRupiah(exp.amount)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={isSyncedPayroll}
                                title={
                                  isSyncedPayroll
                                    ? "Terkunci: dikelola otomatis oleh menu Kelola Gaji & Karyawan"
                                    : "Edit pengeluaran"
                                }
                                onClick={() => openEditModal(exp)}
                                className="h-7 w-7 p-0 disabled:opacity-40"
                              >
                                <Edit className="h-3.5 w-3.5 text-muted-foreground hover:text-foreground" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={isSyncedPayroll}
                                title={
                                  isSyncedPayroll
                                    ? "Terkunci: dikelola otomatis oleh menu Kelola Gaji & Karyawan"
                                    : "Hapus pengeluaran"
                                }
                                onClick={() => setDeleteTarget(exp)}
                                className="h-7 w-7 p-0 text-destructive hover:bg-destructive/10 disabled:opacity-40"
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

        {/* DIALOG: TAMBAH / EDIT PENGELUARAN */}
        <Dialog open={modalOpen} onOpenChange={setModalOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>
                {editingExpense ? "Edit Pengeluaran" : "Catat Pengeluaran Operasional Baru"}
              </DialogTitle>
            </DialogHeader>

            <form onSubmit={handleSaveExpense} className="space-y-3.5 py-1 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-medium text-muted-foreground">Tanggal</label>
                  <Input
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="h-8 text-xs"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-medium text-muted-foreground">Kategori</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-medium text-muted-foreground">Nama / Deskripsi Biaya *</label>
                <Input
                  placeholder="Contoh: Tagihan Listrik PLN Bulan November"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  className="h-8 text-xs"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="font-medium text-muted-foreground">Nominal Biaya (Rp) *</label>
                <Input
                  type="number"
                  min={1}
                  value={formAmount || ""}
                  onChange={(e) => setFormAmount(Number(e.target.value) || 0)}
                  placeholder="0"
                  className="h-8 text-xs text-right font-bold font-mono text-rose-400"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="font-medium text-muted-foreground">Catatan Tambahan (Opsional)</label>
                <Input
                  placeholder="Contoh: No. resi / bukti transfer / nama penerima"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>

              <DialogFooter className="pt-3">
                <Button type="button" variant="outline" size="sm" onClick={() => setModalOpen(false)}>
                  Batal
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={submitting}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {submitting ? "Menyimpan..." : "Simpan Pengeluaran"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* ALERT DIALOG: DELETE EXPENSE */}
        <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Hapus Pengeluaran</AlertDialogTitle>
              <AlertDialogDescription>
                Apakah Anda yakin ingin menghapus catatan pengeluaran{" "}
                <strong>{deleteTarget?.title}</strong> senilai{" "}
                <strong>{formatRupiah(deleteTarget?.amount || 0)}</strong>? Tindakan ini tidak dapat
                dibatalkan.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Batal</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground">
                Hapus
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <ExcelImportDialog<ExpenseImportPayload>
          open={importModalOpen}
          onOpenChange={setImportModalOpen}
          title="Import Data Pengeluaran dari Excel"
          description="Unggah file Excel (.xlsx / .xls) sesuai template ZONTRA. Sistem memeriksa format tanggal (YYYY-MM-DD), kategori pengeluaran, dan nominal (> 0) sebelum disimpan."
          columns={EXPENSE_PREVIEW_COLUMNS}
          parseFile={(buffer) => parseAndValidateExpenseExcel(buffer, expenses)}
          onDownloadTemplate={() => downloadExpenseExcelTemplate(expenses)}
          onConfirmImport={handleConfirmExpenseImport}
          formatExtraSummary={(result) =>
            result.validCount > 0
              ? `Total Nominal Valid: ${formatRupiah(result.totalAmount || 0)}`
              : null
          }
          formatCellValue={(key, val) => {
            if (key === "amount" && typeof val === "number") {
              return formatRupiah(val);
            }
            return String(val);
          }}
        />
      </div>
    </DashboardLayout>
  );
}
