import { useState, useMemo, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  financeService,
  FinanceInvoice,
  InvoiceDocumentCategory,
  InvoiceDocumentFormat,
  InvoicePaymentFilter,
  InvoiceTransactionTypeFilter,
  filterInvoicesByParams,
  getInvoiceTicketNumber,
  getInvoiceQuotationNumber,
  getInvoiceTransactionType,
  resolveInvoiceDocumentCategory,
  resolveInvoiceDocumentFormat,
} from "@/services/financeService";
import { useAuth } from "@/contexts/AuthContext";
import { ReceiptPreviewDialog, InvoicePrintDocMode } from "@/components/finance/ReceiptPreviewDialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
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
  Printer,
  RotateCcw,
  Edit,
  AlertCircle,
  Plus,
  Trash2,
  Receipt,
  CreditCard,
  Banknote,
  QrCode,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Wrench,
  Package,
  UserSearch,
  Filter,
  X,
  ExternalLink,
  FileText,
  Truck,
} from "lucide-react";
import { toast } from "sonner";
import { format, parseISO, startOfMonth, endOfMonth } from "date-fns";
import { id as idLocale } from "date-fns/locale";

interface EditItemDraft {
  id?: string;
  product_id?: string | null;
  product_name: string;
  purchase_price: number;
  selling_price: number;
  quantity: number;
  is_from_ticket?: boolean;
}

interface InvoicesManagementTabProps {
  invoices: FinanceInvoice[];
  loading: boolean;
  onRefresh: () => Promise<void> | void;
  searchQuery?: string;
  statusFilter?: string; // "all" | "paid" | "void" | ...
  documentCategoryFilter?: "all" | InvoiceDocumentCategory;
  documentFormatFilter?: "all" | InvoiceDocumentFormat;
  startDate?: string;
  endDate?: string;
  initialInvoiceId?: string | null;
  onClearInitialInvoiceId?: () => void;
}

type DatePreset = "all" | "today" | "this_month" | "custom";

function formatRupiah(val: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val || 0);
}

function renderPaymentMethodBadge(method?: string | null) {
  const m = (method || "Tunai").toLowerCase();
  if (m.includes("transfer")) {
    return (
      <Badge
        variant="outline"
        className="text-[10.5px] gap-1 border-sky-500/40 bg-sky-500/10 text-sky-500 font-medium"
      >
        <CreditCard className="h-3 w-3 shrink-0" />
        <span>Transfer</span>
      </Badge>
    );
  }
  if (m.includes("qris")) {
    return (
      <Badge
        variant="outline"
        className="text-[10.5px] gap-1 border-purple-500/40 bg-purple-500/10 text-purple-400 font-medium"
      >
        <QrCode className="h-3 w-3 shrink-0" />
        <span>QRIS</span>
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="text-[10.5px] gap-1 border-emerald-500/40 bg-emerald-500/10 text-emerald-500 font-medium"
    >
      <Banknote className="h-3 w-3 shrink-0" />
      <span>Tunai</span>
    </Badge>
  );
}

export function InvoicesManagementTab({
  invoices,
  loading,
  onRefresh,
  searchQuery = "",
  statusFilter = "all",
  documentCategoryFilter,
  documentFormatFilter = "all",
  startDate = "",
  endDate = "",
  initialInvoiceId = null,
  onClearInitialInvoiceId,
}: InvoicesManagementTabProps) {
  const { user, hasRole } = useAuth();
  const isOwner = hasRole("owner");

  // Granular Multi-Filter State (syncs with unified top bar + local invoice controls)
  const [searchCustomerName, setSearchCustomerName] = useState("");
  const [paymentMethodFilter, setPaymentMethodFilter] =
    useState<InvoicePaymentFilter>("all");
  const [transactionTypeFilter, setTransactionTypeFilter] =
    useState<InvoiceTransactionTypeFilter>("all");
  const [localStatusFilter, setLocalStatusFilter] = useState<
    "all" | "paid" | "void"
  >("all");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [localStartDate, setLocalStartDate] = useState("");
  const [localEndDate, setLocalEndDate] = useState("");

  const [printedInvoice, setPrintedInvoice] = useState<FinanceInvoice | null>(null);
  const [printedDocMode, setPrintedDocMode] =
    useState<InvoicePrintDocMode>(
      documentFormatFilter === "invoice_a4" ? "invoice_a4" : "struk_a6"
    );

  const openPrintPreview = (
    inv: FinanceInvoice,
    mode: InvoicePrintDocMode
  ) => {
    setPrintedDocMode(mode);
    setPrintedInvoice(inv);
  };

  // Void Modal State
  const [voidTarget, setVoidTarget] = useState<FinanceInvoice | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidLoading, setVoidLoading] = useState(false);

  // Owner Edit Struk State
  const [editTarget, setEditTarget] = useState<FinanceInvoice | null>(null);
  const [editCustomerName, setEditCustomerName] = useState("");
  const [editCustomerPhone, setEditCustomerPhone] = useState("");
  const [editPaymentMethod, setEditPaymentMethod] = useState<"Tunai" | "Transfer" | "QRIS">("Tunai");
  const [editDiscountType, setEditDiscountType] = useState<"fixed" | "percent">("fixed");
  const [editDiscountValue, setEditDiscountValue] = useState<number>(0);
  const [editAmountPaid, setEditAmountPaid] = useState<number>(0);
  const [editNotes, setEditNotes] = useState("");
  const [editItems, setEditItems] = useState<EditItemDraft[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  // Auto-open invoice preview when deep-linked
  useEffect(() => {
    if (!initialInvoiceId || invoices.length === 0) return;
    const match = invoices.find(
      (inv) => inv.id === initialInvoiceId || inv.invoice_number === initialInvoiceId
    );
    if (match) {
      setPrintedInvoice(match);
      onClearInitialInvoiceId?.();
    }
  }, [initialInvoiceId, invoices, onClearInitialInvoiceId]);

  const handleDatePresetChange = (preset: DatePreset) => {
    setDatePreset(preset);
    const now = new Date();
    if (preset === "all") {
      setLocalStartDate("");
      setLocalEndDate("");
    } else if (preset === "today") {
      const todayStr = format(now, "yyyy-MM-dd");
      setLocalStartDate(todayStr);
      setLocalEndDate(todayStr);
    } else if (preset === "this_month") {
      setLocalStartDate(format(startOfMonth(now), "yyyy-MM-dd"));
      setLocalEndDate(format(endOfMonth(now), "yyyy-MM-dd"));
    }
  };

  const effectiveStatusFilter: "all" | "paid" | "void" =
    statusFilter === "paid" || statusFilter === "void"
      ? statusFilter
      : localStatusFilter;

  const effectiveStartDate = localStartDate || startDate;
  const effectiveEndDate = localEndDate || endDate;

  const targetCategory: "all" | InvoiceDocumentCategory =
    documentCategoryFilter ||
    (documentFormatFilter === "invoice_a4"
      ? "invoice"
      : documentFormatFilter === "struk_a6"
        ? "struk"
        : "all");

  const filteredInvoices = useMemo(() => {
    return filterInvoicesByParams(invoices, {
      document_category: targetCategory,
      search_customer_name: searchCustomerName,
      search_query: searchQuery,
      payment_method: paymentMethodFilter,
      transaction_type: transactionTypeFilter,
      status: effectiveStatusFilter,
      start_date: effectiveStartDate,
      end_date: effectiveEndDate,
    });
  }, [
    invoices,
    targetCategory,
    searchCustomerName,
    searchQuery,
    paymentMethodFilter,
    transactionTypeFilter,
    effectiveStatusFilter,
    effectiveStartDate,
    effectiveEndDate,
  ]);

  const hasLocalFilter = Boolean(
    searchCustomerName.trim() ||
      paymentMethodFilter !== "all" ||
      transactionTypeFilter !== "all" ||
      localStatusFilter !== "all" ||
      datePreset !== "all" ||
      localStartDate ||
      localEndDate
  );

  const handleResetLocalFilters = () => {
    setSearchCustomerName("");
    setPaymentMethodFilter("all");
    setTransactionTypeFilter("all");
    setLocalStatusFilter("all");
    setDatePreset("all");
    setLocalStartDate("");
    setLocalEndDate("");
  };

  const stats = useMemo(() => {
    const paidList = filteredInvoices.filter((i) => i.status === "paid");
    const voidList = filteredInvoices.filter((i) => i.status === "void");
    const jasaCount = filteredInvoices.filter(
      (i) => getInvoiceTransactionType(i) === "jasa"
    ).length;
    const penjualanCount = filteredInvoices.length - jasaCount;
    const totalPaidNominal = paidList.reduce(
      (sum, i) => sum + (i.grand_total || 0),
      0
    );
    return {
      total: filteredInvoices.length,
      paidCount: paidList.length,
      voidCount: voidList.length,
      jasaCount,
      penjualanCount,
      totalPaidNominal,
    };
  }, [filteredInvoices]);

  const handleOpenVoid = (inv: FinanceInvoice) => {
    setVoidTarget(inv);
    setVoidReason("");
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    if (!voidReason.trim()) {
      toast.error("Alasan pembatalan (Void) wajib diisi!");
      return;
    }

    setVoidLoading(true);
    try {
      await financeService.voidInvoice(voidTarget.id, voidReason.trim(), user?.id);
      toast.success(
        `Nota ${voidTarget.invoice_number} berhasil di-Void. Stok retail & status tiket telah dipulihkan.`
      );
      setVoidTarget(null);
      setVoidReason("");
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || "Gagal membatalkan nota");
    } finally {
      setVoidLoading(false);
    }
  };

  const handleOpenEdit = (inv: FinanceInvoice) => {
    if (!isOwner) return;
    setEditTarget(inv);
    setEditCustomerName(inv.customer_name || "Umum");
    setEditCustomerPhone(inv.customer_phone || "");
    setEditPaymentMethod(inv.payment_method || "Tunai");
    setEditDiscountType(inv.discount_type || "fixed");
    setEditDiscountValue(Number(inv.discount_value || 0));
    setEditAmountPaid(Number(inv.amount_paid || inv.grand_total || 0));
    setEditNotes(inv.notes || "");
    setEditItems(
      (inv.items || []).map((it) => ({
        id: it.id,
        product_id: it.product_id || null,
        product_name: it.product_name,
        purchase_price: Number(it.purchase_price || 0),
        selling_price: Number(it.selling_price || 0),
        quantity: Number(it.quantity || 1),
        is_from_ticket: Boolean(it.is_from_ticket),
      }))
    );
  };

  const editSubtotal = useMemo(
    () =>
      editItems.reduce(
        (sum, it) => sum + (Number(it.quantity) || 1) * (Number(it.selling_price) || 0),
        0
      ),
    [editItems]
  );

  const editDiscountTotal = useMemo(() => {
    if (editDiscountType === "percent") {
      return Math.round((editSubtotal * (Number(editDiscountValue) || 0)) / 100);
    }
    return Math.min(editSubtotal, Math.max(0, Number(editDiscountValue) || 0));
  }, [editSubtotal, editDiscountType, editDiscountValue]);

  const editGrandTotal = Math.max(0, editSubtotal - editDiscountTotal);
  const editChangeAmount = Math.max(0, (Number(editAmountPaid) || 0) - editGrandTotal);

  const handleSaveEditStruk = async () => {
    if (!isOwner || !editTarget) return;
    if (editItems.length === 0) {
      toast.error("Minimal harus ada 1 item pada struk.");
      return;
    }
    if (editItems.some((it) => !it.product_name.trim())) {
      toast.error("Nama item tidak boleh kosong.");
      return;
    }

    setSavingEdit(true);
    try {
      const updated = await financeService.updateInvoice(
        editTarget.id,
        {
          customer_name: editCustomerName.trim() || "Umum",
          customer_phone: editCustomerPhone.trim(),
          payment_method: editPaymentMethod,
          discount_type: editDiscountType,
          discount_value: Number(editDiscountValue) || 0,
          amount_paid:
            editPaymentMethod === "Tunai"
              ? Math.max(Number(editAmountPaid) || 0, editGrandTotal)
              : editGrandTotal,
          notes: editNotes.trim() || null,
          items: editItems,
        },
        user?.id
      );

      toast.success(`Struk ${updated.invoice_number} berhasil diperbarui oleh Owner.`);
      setEditTarget(null);
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || "Gagal memperbarui data struk");
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Mini Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <Card className="hover:shadow-sm transition-shadow min-w-0">
          <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground font-medium truncate">
                Total Struk / Nota
              </p>
              <p className="text-lg sm:text-2xl font-bold mt-0.5">{stats.total}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
                {stats.jasaCount} Jasa • {stats.penjualanCount} Penjualan
              </p>
            </div>
            <div className="p-2.5 bg-muted rounded-xl text-primary shrink-0">
              <Receipt className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="hover:shadow-sm transition-shadow min-w-0">
          <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground font-medium truncate">
                Nota Lunas (Aktif)
              </p>
              <p className="text-lg sm:text-2xl font-bold mt-0.5 text-emerald-500">
                {stats.paidCount}
              </p>
            </div>
            <div className="p-2.5 bg-emerald-500/10 rounded-xl text-emerald-500 shrink-0">
              <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="hover:shadow-sm transition-shadow min-w-0">
          <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground font-medium truncate">
                Nota Void (Dibatalkan)
              </p>
              <p className="text-lg sm:text-2xl font-bold mt-0.5 text-rose-500">
                {stats.voidCount}
              </p>
            </div>
            <div className="p-2.5 bg-rose-500/10 rounded-xl text-rose-500 shrink-0">
              <XCircle className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="hover:shadow-sm transition-shadow min-w-0">
          <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground font-medium truncate">
                Total Omzet Nota Lunas
              </p>
              <p
                className="text-sm sm:text-lg font-bold mt-0.5 truncate text-foreground"
                title={formatRupiah(stats.totalPaidNominal)}
              >
                {formatRupiah(stats.totalPaidNominal)}
              </p>
            </div>
            <div className="p-2.5 bg-primary/10 rounded-xl text-primary shrink-0">
              <Banknote className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Granular Multi-Filter Panel */}
      <Card className="border-border/60 bg-card/60">
        <CardContent className="p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Filter className="h-3.5 w-3.5 text-primary" />
              <span>Filter Granular Struk / Nota</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={transactionTypeFilter === "all" ? "default" : "outline"}
                onClick={() => setTransactionTypeFilter("all")}
                className="h-7 px-2.5 text-[11px]"
              >
                Semua Jenis
              </Button>
              <Button
                type="button"
                size="sm"
                variant={transactionTypeFilter === "jasa" ? "default" : "outline"}
                onClick={() => setTransactionTypeFilter("jasa")}
                className={`h-7 px-2.5 text-[11px] gap-1 ${
                  transactionTypeFilter === "jasa"
                    ? "bg-blue-600 hover:bg-blue-700 text-white border-blue-600"
                    : "text-blue-500 border-blue-500/30 hover:bg-blue-500/10"
                }`}
              >
                <Wrench className="h-3 w-3" />
                Jasa / Servis (-SVC)
              </Button>
              <Button
                type="button"
                size="sm"
                variant={transactionTypeFilter === "penjualan" ? "default" : "outline"}
                onClick={() => setTransactionTypeFilter("penjualan")}
                className={`h-7 px-2.5 text-[11px] gap-1 ${
                  transactionTypeFilter === "penjualan"
                    ? "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600"
                    : "text-emerald-500 border-emerald-500/30 hover:bg-emerald-500/10"
                }`}
              >
                <Package className="h-3 w-3" />
                Penjualan Barang (-BRG)
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {/* Search by Customer Name / Company / WA / Ticket */}
            <div className="relative">
              <UserSearch className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchCustomerName}
                onChange={(e) => setSearchCustomerName(e.target.value)}
                placeholder="Cari Nama Pelanggan / Instansi / No. WA..."
                className="h-9 pl-8 text-xs"
              />
            </div>

            {/* Payment Method Dropdown */}
            <select
              aria-label="Filter Metode Pembayaran"
              value={paymentMethodFilter}
              onChange={(e) =>
                setPaymentMethodFilter(e.target.value as InvoicePaymentFilter)
              }
              className="h-9 px-3 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">Semua Metode Pembayaran</option>
              <option value="cash">Tunai (Cash)</option>
              <option value="transfer">Transfer Bank</option>
              <option value="qris">QRIS</option>
            </select>

            {/* Category / Invoice Type Dropdown */}
            <select
              aria-label="Filter Kategori Struk"
              value={transactionTypeFilter}
              onChange={(e) =>
                setTransactionTypeFilter(
                  e.target.value as InvoiceTransactionTypeFilter
                )
              }
              className="h-9 px-3 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">Semua Kategori (-SVC &amp; -BRG)</option>
              <option value="jasa">Jasa / Servis (-SVC)</option>
              <option value="penjualan">Penjualan Barang (-BRG)</option>
            </select>

            {/* Status Filter */}
            <select
              aria-label="Filter Status Pembayaran"
              value={localStatusFilter}
              onChange={(e) =>
                setLocalStatusFilter(e.target.value as "all" | "paid" | "void")
              }
              className="h-9 px-3 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">Semua Status (Ikuti Filter Atas)</option>
              <option value="paid">Lunas</option>
              <option value="void">Void (Dibatalkan)</option>
            </select>
          </div>

          {/* Date Range Presets + Custom Date Inputs */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/50">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted-foreground mr-1">
                Periode:
              </span>
              {(
                [
                  { id: "all", label: "Semua" },
                  { id: "today", label: "Hari Ini" },
                  { id: "this_month", label: "Bulan Ini" },
                  { id: "custom", label: "Custom" },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleDatePresetChange(preset.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors border ${
                    datePreset === preset.id
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-muted-foreground border-border hover:text-foreground"
                  }`}
                >
                  {preset.label}
                </button>
              ))}

              {(datePreset === "custom" || localStartDate || localEndDate) && (
                <div className="flex items-center gap-1.5 ml-1">
                  <Input
                    type="date"
                    value={localStartDate}
                    onChange={(e) => {
                      setDatePreset("custom");
                      setLocalStartDate(e.target.value);
                    }}
                    className="h-7 text-[11px] w-[130px]"
                  />
                  <span className="text-[11px] text-muted-foreground">-</span>
                  <Input
                    type="date"
                    value={localEndDate}
                    onChange={(e) => {
                      setDatePreset("custom");
                      setLocalEndDate(e.target.value);
                    }}
                    className="h-7 text-[11px] w-[130px]"
                  />
                </div>
              )}
            </div>

            {hasLocalFilter && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={handleResetLocalFilters}
                className="h-7 px-2.5 text-[11px] text-rose-500 hover:text-rose-400 hover:bg-rose-500/10 gap-1"
              >
                <X className="h-3 w-3" />
                Reset Filter Struk
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card className="border-border/60">
        <CardHeader className="py-3 px-4 border-b flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-sm font-semibold">
            {documentFormatFilter === "invoice_a4"
              ? `Daftar Invoice Resmi A4 (${filteredInvoices.length})`
              : documentFormatFilter === "struk_a6"
                ? `Daftar Struk Nota Biasa A6 (${filteredInvoices.length})`
                : `Daftar Struk / Invoice Pembayaran (${filteredInvoices.length})`}
          </CardTitle>
          {isOwner && (
            <Badge
              variant="outline"
              className="text-[10px] border-amber-500/40 bg-amber-500/10 text-amber-500 gap-1"
            >
              <ShieldCheck className="h-3 w-3" />
              Akses Edit Struk Owner Aktif
            </Badge>
          )}
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-muted/60 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border">
                <tr>
                  <th className="py-3 px-4">
                    {targetCategory === "invoice"
                      ? "No. Invoice"
                      : targetCategory === "struk"
                        ? "No. Struk"
                        : "No. Dokumen"}
                  </th>
                  <th className="py-3 px-4">Kategori (-SVC / -BRG)</th>
                  <th className="py-3 px-4">Nama Pelanggan / Instansi</th>
                  <th className="py-3 px-4">Metode Pembayaran</th>
                  <th className="py-3 px-4 text-right">Total Nominal (Rp)</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-muted-foreground">
                      Memuat riwayat struk / invoice...
                    </td>
                  </tr>
                ) : filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-muted-foreground">
                      Tidak ada data struk / invoice yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => {
                    const rowCat = resolveInvoiceDocumentCategory(inv);
                    const txType = getInvoiceTransactionType(inv);
                    const ticketNumber = getInvoiceTicketNumber(inv);
                    const quoteRef = getInvoiceQuotationNumber(inv);
                    const unitSummary =
                      inv.device_info ||
                      inv.items?.map((i) => i.product_name).join(", ") ||
                      "Servis Unit";

                    return (
                    <tr key={inv.id} className="hover:bg-muted/20 transition-colors">
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <p className="font-mono font-bold text-emerald-500">
                          {inv.invoice_number}
                        </p>
                        <p className="text-[10.5px] text-muted-foreground mt-0.5">
                          {format(
                            parseISO(inv.date || inv.created_at),
                            "dd MMM yyyy, HH:mm",
                            {
                              locale: idLocale,
                            }
                          )}
                        </p>
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="flex flex-col items-start gap-1">
                          {txType === "jasa" ? (
                            <>
                              <Badge
                                variant="outline"
                                className="text-[10px] px-2 py-0.5 border-blue-500/40 bg-blue-500/15 text-blue-500 font-semibold gap-1"
                              >
                                <Wrench className="h-3 w-3 shrink-0" />
                                <span>Jasa / Servis</span>
                              </Badge>
                              {ticketNumber && (
                                <Link
                                  to={`/dashboard/orders/${ticketNumber}`}
                                  className="inline-flex items-center gap-1 text-[10.5px] font-mono font-medium text-blue-400 hover:text-blue-300 hover:underline"
                                  title={`Lihat Tiket #${ticketNumber} — ${unitSummary}`}
                                >
                                  <span>#{ticketNumber}</span>
                                  <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                </Link>
                              )}
                            </>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-[10px] px-2 py-0.5 border-emerald-500/40 bg-emerald-500/15 text-emerald-500 font-semibold gap-1"
                            >
                              <Package className="h-3 w-3 shrink-0" />
                              <span>Penjualan Barang</span>
                            </Badge>
                          )}
                          {quoteRef && (
                            <Link
                              to={`/dashboard/finance/documents?tab=quotations&previewId=${encodeURIComponent(
                                inv.quotation_id || quoteRef
                              )}`}
                              className="inline-flex items-center gap-1 text-[10px] font-mono text-primary hover:underline"
                              title={`Dibuat dari Surat Penawaran ${quoteRef}`}
                            >
                              <span>Ref: {quoteRef}</span>
                              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                            </Link>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <p className="font-semibold text-foreground">{inv.customer_name}</p>
                        {inv.customer_company && (
                          <p className="text-[10.5px] text-primary/90 font-medium truncate max-w-[220px]">
                            {inv.customer_company}
                          </p>
                        )}
                        {inv.device_info && (
                          <p className="text-[10.5px] text-muted-foreground truncate max-w-[220px]">
                            {inv.device_info}
                          </p>
                        )}
                        {inv.customer_phone && (
                          <p className="text-[10.5px] text-muted-foreground">
                            {inv.customer_phone}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top">
                        {renderPaymentMethodBadge(inv.payment_method)}
                      </td>
                      <td className="py-3 px-4 text-right font-bold font-mono align-top">
                        <span
                          className={
                            inv.status === "void"
                              ? "line-through text-muted-foreground"
                              : "text-foreground"
                          }
                        >
                          {formatRupiah(inv.grand_total)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center align-top">
                        {inv.status === "paid" ? (
                          <Badge className="bg-emerald-600/20 text-emerald-400 border-emerald-500/30 text-[10px]">
                            Lunas
                          </Badge>
                        ) : (
                          <div className="inline-flex flex-col items-center gap-1 max-w-[180px]">
                            <Badge className="bg-rose-500/20 text-rose-400 border-rose-500/30 text-[10px]">
                              Void (Dibatalkan)
                            </Badge>
                            {inv.void_reason && (
                              <span
                                className="text-[10px] text-rose-400/90 italic leading-tight line-clamp-2"
                                title={inv.void_reason}
                              >
                                "{inv.void_reason}"
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right align-top">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {rowCat === "struk" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openPrintPreview(inv, "struk_a6")}
                              className="h-7 px-2 text-xs gap-1 border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/10"
                              title="Cetak Struk Nota Biasa (A6)"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              <span>Cetak Struk (A6)</span>
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openPrintPreview(inv, "invoice_a4")}
                              className="h-7 px-2 text-xs gap-1 border-indigo-500/40 text-indigo-400 hover:bg-indigo-500/10"
                              title="Cetak Invoice Resmi (A4)"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              <span>Cetak Invoice (A4)</span>
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openPrintPreview(inv, "surat_jalan_a4")}
                            className="h-7 px-2 text-xs gap-1 border-blue-500/40 text-blue-500 hover:bg-blue-500/10"
                            title="Cetak / Buat Surat Jalan (A4)"
                          >
                            <Truck className="h-3.5 w-3.5" />
                            <span>Surat Jalan (A4)</span>
                          </Button>

                          {isOwner && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleOpenEdit(inv)}
                              className="h-7 px-2 text-xs gap-1 text-amber-500 border-amber-500/40 hover:bg-amber-500/10"
                              title="Edit Struk (Khusus Owner)"
                            >
                              <Edit className="h-3.5 w-3.5" />
                              <span>Edit Struk</span>
                            </Button>
                          )}

                          {inv.status === "paid" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleOpenVoid(inv)}
                              className="h-7 px-2 text-xs gap-1 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border-rose-500/30"
                              title="Batalkan Nota (Void) dengan Alasan Wajib"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Void</span>
                            </Button>
                          )}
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

      {/* SHARED RECEIPT (A6), INVOICE (A4) & SURAT JALAN (A4) PREVIEW DIALOG */}
      <ReceiptPreviewDialog
        invoice={printedInvoice}
        initialDocMode={printedDocMode}
        onClose={() => setPrintedInvoice(null)}
      />

      {/* MANDATORY REASON VOID CONFIRMATION DIALOG */}
      <AlertDialog
        open={!!voidTarget}
        onOpenChange={(open) => {
          if (!open && !voidLoading) {
            setVoidTarget(null);
            setVoidReason("");
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-rose-400 flex items-center gap-2">
              <AlertCircle className="h-5 w-5" />
              Void / Batalkan Struk Nota
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2.5 pt-2 text-xs text-muted-foreground">
                <p className="text-foreground">
                  Anda akan membatalkan struk{" "}
                  <strong>{voidTarget?.invoice_number}</strong> senilai{" "}
                  <strong>{formatRupiah(voidTarget?.grand_total || 0)}</strong>.
                </p>
                <div className="p-2.5 rounded-md bg-rose-500/10 border border-rose-500/20 text-rose-300 space-y-1">
                  <p className="font-semibold">⚠️ Efek Pembatalan (Void):</p>
                  <p>
                    • Nota dicatat berstatus <strong>Void</strong> beserta identitas penanggung jawab & waktu batal.
                  </p>
                  <p>
                    • Nominal transaksi otomatis dikeluarkan dari laporan omzet & laba bersih.
                  </p>
                  <p>
                    • Stok barang retail dalam nota otomatis dikembalikan ke inventaris, dan tiket servis acuan (jika ada) dibuka kembali agar dapat ditagih ulang.
                  </p>
                </div>
                <div className="pt-1 space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">
                    Alasan Pembatalan (Wajib Diisi) <span className="text-rose-500">*</span>
                  </Label>
                  <Textarea
                    rows={2}
                    placeholder="Contoh: Salah input item sparepart / pelanggan membatalkan transaksi"
                    value={voidReason}
                    onChange={(e) => setVoidReason(e.target.value)}
                    className="text-xs text-foreground"
                  />
                  {!voidReason.trim() && (
                    <p className="text-[11px] text-rose-400">
                      Mohon tuliskan alasan pembatalan untuk melanjutkan proses Void.
                    </p>
                  )}
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={voidLoading}>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleConfirmVoid();
              }}
              disabled={voidLoading || !voidReason.trim()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50"
            >
              {voidLoading ? "Memproses Void..." : "Konfirmasi Void Struk"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* OWNER-ONLY EDIT STRUK MODAL */}
      {isOwner && (
        <Dialog
          open={!!editTarget}
          onOpenChange={(open) => {
            if (!open && !savingEdit) setEditTarget(null);
          }}
        >
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-bold">
                <ShieldCheck className="h-5 w-5 text-amber-500" />
                <span>Edit Struk Nota (Khusus Owner) — {editTarget?.invoice_number}</span>
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4 text-xs py-1">
              <div className="p-2.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-300">
                Mode koreksi administratif Owner: perubahan detail item, diskon, metode pembayaran, atau pelanggan langsung memperbarui nominal nota & sinkron dengan laporan keuangan.
              </div>

              {/* Customer Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Nama Pelanggan</Label>
                  <Input
                    value={editCustomerName}
                    onChange={(e) => setEditCustomerName(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">No. Telepon / WhatsApp</Label>
                  <Input
                    value={editCustomerPhone}
                    onChange={(e) => setEditCustomerPhone(e.target.value)}
                    placeholder="08..."
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              {/* Items List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold">Rincian Item Struk</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs gap-1"
                    onClick={() =>
                      setEditItems((prev) => [
                        ...prev,
                        {
                          product_name: "Item Tambahan",
                          purchase_price: 0,
                          selling_price: 0,
                          quantity: 1,
                          is_from_ticket: false,
                        },
                      ])
                    }
                  >
                    <Plus className="h-3 w-3" /> Tambah Item
                  </Button>
                </div>

                <div className="border rounded-lg overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/60 text-muted-foreground text-[10px] uppercase">
                      <tr>
                        <th className="p-2 text-left">Nama Item / Jasa</th>
                        <th className="p-2 w-20 text-center">Qty</th>
                        <th className="p-2 w-32 text-right">Harga Satuan</th>
                        <th className="p-2 w-28 text-right">Subtotal</th>
                        <th className="p-2 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {editItems.map((it, idx) => (
                        <tr key={idx}>
                          <td className="p-1.5">
                            <Input
                              value={it.product_name}
                              onChange={(e) =>
                                setEditItems((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx ? { ...row, product_name: e.target.value } : row
                                  )
                                )
                              }
                              className="h-7 text-xs"
                            />
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="number"
                              min={1}
                              value={it.quantity}
                              onChange={(e) =>
                                setEditItems((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx
                                      ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) }
                                      : row
                                  )
                                )
                              }
                              className="h-7 text-xs text-center font-mono"
                            />
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="number"
                              min={0}
                              value={it.selling_price}
                              onChange={(e) =>
                                setEditItems((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx
                                      ? { ...row, selling_price: Math.max(0, Number(e.target.value) || 0) }
                                      : row
                                  )
                                )
                              }
                              className="h-7 text-xs text-right font-mono"
                            />
                          </td>
                          <td className="p-1.5 text-right font-mono font-semibold">
                            {formatRupiah((it.quantity || 1) * (it.selling_price || 0))}
                          </td>
                          <td className="p-1.5 text-center">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              disabled={editItems.length <= 1}
                              onClick={() =>
                                setEditItems((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                              }
                              className="h-7 w-7 text-rose-400 hover:bg-rose-500/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Payment Method, Discount, Amount Paid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="space-y-1">
                  <Label className="text-xs">Metode Pembayaran</Label>
                  <div className="grid grid-cols-3 gap-1">
                    {(["Tunai", "Transfer", "QRIS"] as const).map((method) => (
                      <Button
                        key={method}
                        type="button"
                        size="sm"
                        variant={editPaymentMethod === method ? "default" : "outline"}
                        onClick={() => setEditPaymentMethod(method)}
                        className="h-8 text-[11px] px-1.5 gap-1"
                      >
                        {method === "Tunai" && <Banknote className="h-3 w-3" />}
                        {method === "Transfer" && <CreditCard className="h-3 w-3" />}
                        {method === "QRIS" && <QrCode className="h-3 w-3" />}
                        <span>{method}</span>
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Diskon Nota</Label>
                  <div className="flex gap-1">
                    <select
                      value={editDiscountType}
                      onChange={(e) => setEditDiscountType(e.target.value as "fixed" | "percent")}
                      className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                    >
                      <option value="fixed">Rp</option>
                      <option value="percent">%</option>
                    </select>
                    <Input
                      type="number"
                      min={0}
                      value={editDiscountValue}
                      onChange={(e) => setEditDiscountValue(Number(e.target.value) || 0)}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Nominal Bayar (Rp)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={editPaymentMethod === "Tunai" ? editAmountPaid : editGrandTotal}
                    disabled={editPaymentMethod !== "Tunai"}
                    onChange={(e) => setEditAmountPaid(Number(e.target.value) || 0)}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Catatan Transaksi</Label>
                <Input
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Catatan tambahan nota..."
                  className="h-8 text-xs"
                />
              </div>

              {/* Financial Summary */}
              <div className="p-3 rounded-lg bg-muted/50 border space-y-1 text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal Item:</span>
                  <span className="font-mono">{formatRupiah(editSubtotal)}</span>
                </div>
                {editDiscountTotal > 0 && (
                  <div className="flex justify-between text-rose-400">
                    <span>Total Diskon:</span>
                    <span className="font-mono">-{formatRupiah(editDiscountTotal)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm pt-1 border-t">
                  <span>Grand Total Baru:</span>
                  <span className="font-mono text-emerald-500">
                    {formatRupiah(editGrandTotal)}
                  </span>
                </div>
                {editPaymentMethod === "Tunai" && (
                  <div className="flex justify-between text-muted-foreground text-[11px]">
                    <span>Kembalian:</span>
                    <span className="font-mono">{formatRupiah(editChangeAmount)}</span>
                  </div>
                )}
              </div>
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditTarget(null)}
                disabled={savingEdit}
              >
                Batal
              </Button>
              <Button
                size="sm"
                onClick={handleSaveEditStruk}
                disabled={savingEdit}
                className="bg-amber-600 hover:bg-amber-700 text-white"
              >
                {savingEdit ? "Menyimpan..." : "Simpan Perubahan Struk"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
