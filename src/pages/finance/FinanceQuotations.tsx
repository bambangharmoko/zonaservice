import { useState, useEffect, useMemo, useCallback } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import {
  financeService,
  FinanceQuotation,
  FinanceProduct,
  FinanceSavedCustomer,
  FinanceSettings,
  isQuotationExpired,
} from "@/services/financeService";
import { useAuth } from "@/contexts/AuthContext";
import { useRealtimeSync } from "@/contexts/RealtimeProvider";
import {
  QuotationPreviewDialog,
  printQuotationA4,
  sendQuotationWhatsApp,
  formatRupiah,
  safeFormatDateId,
} from "@/components/finance/QuotationPreviewDialog";
import { QuotationFormWorkspace } from "@/components/finance/QuotationFormWorkspace";
import { SignaturePadDialog } from "@/components/finance/SignaturePadDialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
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
import {
  Search,
  Trash2,
  Printer,
  FileText,
  CheckCircle2,
  XCircle,
  MessageCircle,
  Building2,
  Clock,
  Eye,
  Package,
  Wrench,
  Edit,
  Receipt,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";

export interface QuotationsManagementTabProps {
  embedded?: boolean;
  externalSearch?: string;
  externalTypeFilter?: "all" | "service" | "goods";
  externalStatusFilter?: "all" | "sent" | "approved" | "invoiced" | "rejected" | "expired";
  externalStartDate?: string;
  externalEndDate?: string;
  signatureSignal?: number;
  refreshSignal?: number;
  onQuotationsUpdated?: () => void;
}

export function QuotationsManagementTab({
  embedded = false,
  externalSearch,
  externalTypeFilter,
  externalStatusFilter,
  externalStartDate = "",
  externalEndDate = "",
  signatureSignal = 0,
  refreshSignal = 0,
  onQuotationsUpdated,
}: QuotationsManagementTabProps) {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryTicketId = searchParams.get("ticketId");
  const queryPreviewId = searchParams.get("previewId");

  const [quotations, setQuotations] = useState<FinanceQuotation[]>([]);
  const [products, setProducts] = useState<FinanceProduct[]>([]);
  const [savedCustomers, setSavedCustomers] = useState<FinanceSavedCustomer[]>([]);
  const [financeSettings, setFinanceSettings] = useState<FinanceSettings>({
    id: "default",
    digital_signature_url: null,
    signer_name: "Bambang Harmoko",
    signer_title: "Finance",
    bank_name: "Bank Mandiri",
    bank_account_number: "1490013639838",
    bank_account_holder: "BAMBANG HARMOKO",
  });

  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "sent" | "approved" | "invoiced" | "rejected" | "expired"
  >("all");
  const [typeFilter, setTypeFilter] = useState<"all" | "service" | "goods">("all");

  // Management modals ONLY (No Creation Flow here)
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [editingQuotation, setEditingQuotation] = useState<FinanceQuotation | null>(null);
  const [previewQuotation, setPreviewQuotation] = useState<FinanceQuotation | null>(null);

  const [approveConfirmTarget, setApproveConfirmTarget] =
    useState<FinanceQuotation | null>(null);
  const [approving, setApproving] = useState(false);
  const [rejectConfirmTarget, setRejectConfirmTarget] =
    useState<FinanceQuotation | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [deleteConfirmTarget, setDeleteConfirmTarget] =
    useState<FinanceQuotation | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAllData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const results = await Promise.allSettled([
        financeService.getQuotations(),
        financeService.getProducts(),
        financeService.getSavedCustomers(),
        financeService.getFinanceSettings(),
      ]);
      if (results[0].status === "fulfilled") {
        const nextQuotes = results[0].value;
        setQuotations(nextQuotes);
        setPreviewQuotation((curr) =>
          curr ? nextQuotes.find((q) => q.id === curr.id) || curr : null
        );
      }
      if (results[1].status === "fulfilled") setProducts(results[1].value);
      if (results[2].status === "fulfilled") setSavedCustomers(results[2].value);
      if (results[3].status === "fulfilled") setFinanceSettings(results[3].value);
      onQuotationsUpdated?.();
    } catch (err) {
      console.warn("Load quotations warning:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onQuotationsUpdated]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  useRealtimeSync(
    [
      "finance_quotations",
      "finance_quotation_items",
      "finance_products",
      "saved_customers",
      "finance_invoices",
      "service_orders",
    ],
    () => {
      loadAllData(true);
    }
  );

  useEffect(() => {
    if (signatureSignal > 0) setSignatureModalOpen(true);
  }, [signatureSignal]);

  useEffect(() => {
    if (refreshSignal > 0) loadAllData(true);
  }, [refreshSignal, loadAllData]);

  // Redirect ?ticketId=... to Transaksi & Penawaran Baru Tab 2
  useEffect(() => {
    if (!queryTicketId) return;
    navigate(
      `/dashboard/finance/pos?tab=quotation&ticketId=${encodeURIComponent(queryTicketId)}`,
      { replace: true }
    );
  }, [queryTicketId, navigate]);

  // Auto-open preview modal when navigated via ?previewId=...
  useEffect(() => {
    if (!queryPreviewId || quotations.length === 0) return;
    const match = quotations.find(
      (q) => q.id === queryPreviewId || q.quotation_number === queryPreviewId
    );
    if (match) {
      setPreviewQuotation(match);
      const next = new URLSearchParams(searchParams);
      next.delete("previewId");
      setSearchParams(next, { replace: true });
    }
  }, [queryPreviewId, quotations]);

  const handleApproveQuotation = async () => {
    if (!approveConfirmTarget) return;
    setApproving(true);
    try {
      await financeService.updateQuotationStatus(
        approveConfirmTarget.id,
        "approved",
        {
          authorName: profile?.full_name || "Finance",
          userId: user?.id,
          nextTicketStatus: "Disetujui Pelanggan",
        }
      );

      const isGoods =
        approveConfirmTarget.quotation_type === "goods" ||
        !approveConfirmTarget.ticket_id;

      toast.success(
        isGoods
          ? `Penawaran Barang ${approveConfirmTarget.quotation_number} disetujui! Silakan proses transaksi di Transaksi & Penawaran Baru.`
          : `Penawaran ${approveConfirmTarget.quotation_number} disetujui! Status tiket otomatis menjadi "Disetujui Pelanggan".`
      );
      setApproveConfirmTarget(null);
      if (previewQuotation?.id === approveConfirmTarget.id) {
        setPreviewQuotation((prev) =>
          prev ? { ...prev, status: "approved" } : null
        );
      }
      loadAllData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal menyetujui penawaran");
    } finally {
      setApproving(false);
    }
  };

  const handleToggleQuotationItemStatus = async (
    quote: FinanceQuotation,
    itemId: string,
    nextStatus: "approved" | "cancelled"
  ) => {
    try {
      const updated = await financeService.toggleQuotationItemStatus(
        quote.id,
        itemId,
        nextStatus
      );
      setPreviewQuotation(updated);
      setQuotations((prev) => prev.map((q) => (q.id === updated.id ? updated : q)));
      toast.success(
        nextStatus === "cancelled"
          ? "Item penawaran dibatalkan & Grand Total / DP diperbarui otomatis"
          : "Item penawaran diaktifkan kembali & total diperbarui"
      );
      await loadAllData(true);
    } catch (err: any) {
      toast.error(err?.message || "Gagal memperbarui status item penawaran");
    }
  };

  const handleRejectQuotation = async () => {
    if (!rejectConfirmTarget) return;
    setRejecting(true);
    try {
      await financeService.updateQuotationStatus(
        rejectConfirmTarget.id,
        "rejected",
        {
          authorName: profile?.full_name || "Finance",
          userId: user?.id,
        }
      );

      const isGoods =
        rejectConfirmTarget.quotation_type === "goods" ||
        !rejectConfirmTarget.ticket_id;

      toast.info(
        isGoods
          ? `Penawaran Barang ${rejectConfirmTarget.quotation_number} ditandai Ditolak.`
          : `Penawaran ${rejectConfirmTarget.quotation_number} ditolak. Status tiket servis otomatis diubah menjadi "Cancel by Customer".`
      );
      setRejectConfirmTarget(null);
      if (previewQuotation?.id === rejectConfirmTarget.id) {
        setPreviewQuotation((prev) =>
          prev ? { ...prev, status: "rejected" } : null
        );
      }
      loadAllData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal mengubah status penawaran");
    } finally {
      setRejecting(false);
    }
  };

  const handleManualStatusSelect = async (
    quote: FinanceQuotation,
    nextStatus: "sent" | "approved" | "rejected" | "expired"
  ) => {
    if (quote.is_invoiced || quote.status === "invoiced") {
      toast.info(
        `Penawaran ${quote.quotation_number} sudah diterbitkan struk (${
          quote.invoice_number || "ZS/INV"
        }). Void struk terkait terlebih dahulu bila ingin mengubah status.`
      );
      return;
    }
    if (nextStatus === quote.status) return;
    if (nextStatus === "approved") {
      setApproveConfirmTarget(quote);
      return;
    }
    if (nextStatus === "rejected") {
      setRejectConfirmTarget(quote);
      return;
    }

    try {
      await financeService.updateQuotationStatus(quote.id, nextStatus, {
        authorName: profile?.full_name || "Finance",
        userId: user?.id,
      });
      toast.success(
        `Status penawaran ${quote.quotation_number} diubah menjadi ${
          nextStatus === "expired" ? "Expired" : "Pending / Terkirim"
        }.`
      );
      loadAllData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal memperbarui status penawaran");
    }
  };

  const handleDeleteQuotation = async () => {
    if (!deleteConfirmTarget) return;
    setDeleting(true);
    try {
      await financeService.deleteQuotation(deleteConfirmTarget.id);
      toast.success(
        `Surat Penawaran ${deleteConfirmTarget.quotation_number} berhasil dihapus.`
      );
      setDeleteConfirmTarget(null);
      if (previewQuotation?.id === deleteConfirmTarget.id) {
        setPreviewQuotation(null);
      }
      loadAllData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal menghapus surat penawaran");
    } finally {
      setDeleting(false);
    }
  };

  const effectiveSearch = externalSearch !== undefined ? externalSearch : searchQuery;
  const effectiveTypeFilter =
    externalTypeFilter !== undefined && externalTypeFilter !== "all"
      ? externalTypeFilter
      : typeFilter;
  const effectiveStatusFilter =
    externalStatusFilter !== undefined ? externalStatusFilter : statusFilter;

  const filteredQuotations = useMemo(() => {
    return quotations.filter((q) => {
      const qType =
        q.quotation_type || (!q.ticket_id && !q.ticket_number ? "goods" : "service");
      const query = effectiveSearch.trim().toLowerCase();
      const matchSearch =
        !query ||
        q.quotation_number.toLowerCase().includes(query) ||
        (q.ticket_number || "").toLowerCase().includes(query) ||
        q.customer_name.toLowerCase().includes(query) ||
        (q.customer_company || "").toLowerCase().includes(query) ||
        (q.device_info || "").toLowerCase().includes(query) ||
        q.items.some((it) => it.description.toLowerCase().includes(query));

      const isExp = isQuotationExpired(q);
      const isInv = Boolean(
        q.is_converted || q.is_invoiced || q.status === "invoiced" || q.invoice_id
      );
      const matchStatus =
        effectiveStatusFilter === "all" ||
        (effectiveStatusFilter === "expired"
          ? isExp
          : effectiveStatusFilter === "sent"
            ? q.status === "sent" && !isExp
            : effectiveStatusFilter === "invoiced"
              ? isInv
              : effectiveStatusFilter === "approved"
                ? q.status === "approved" && !isInv
                : q.status === effectiveStatusFilter);
      const matchType = effectiveTypeFilter === "all" || qType === effectiveTypeFilter;

      const dateStr = (q.date || q.created_at || "").slice(0, 10);
      const matchStart = !externalStartDate || (dateStr && dateStr >= externalStartDate);
      const matchEnd = !externalEndDate || (dateStr && dateStr <= externalEndDate);

      return matchSearch && matchStatus && matchType && matchStart && matchEnd;
    });
  }, [
    quotations,
    effectiveSearch,
    effectiveStatusFilter,
    effectiveTypeFilter,
    externalStartDate,
    externalEndDate,
  ]);

  const stats = useMemo(() => {
    const total = quotations.length;
    const sent = quotations.filter((q) => q.status === "sent" && !isQuotationExpired(q)).length;
    const invoiced = quotations.filter(
      (q) => Boolean(q.is_converted || q.is_invoiced || q.status === "invoiced" || q.invoice_id)
    ).length;
    const approved = quotations.filter(
      (q) =>
        q.status === "approved" &&
        !q.is_converted &&
        !q.is_invoiced &&
        !q.invoice_id
    ).length;
    const rejected = quotations.filter((q) => q.status === "rejected").length;
    const expired = quotations.filter((q) => isQuotationExpired(q)).length;
    const totalNominal = quotations
      .filter((q) => q.status !== "rejected")
      .reduce((sum, q) => sum + (q.grand_total || 0), 0);
    return { total, sent, approved, invoiced, rejected, expired, totalNominal };
  }, [quotations]);

  const content = (
    <div className="space-y-5 max-w-7xl mx-auto print:p-0 print:m-0">
      {/* Stats Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 print:hidden">
        <Card className="hover:shadow-sm transition-shadow min-w-0 overflow-hidden">
          <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] sm:text-xs text-muted-foreground font-medium truncate">
                Total Penawaran
              </p>
              <p className="text-lg sm:text-2xl font-bold mt-0.5 truncate">
                {stats.total}
              </p>
              <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-0.5 truncate">
                Servis & Pengadaan Barang
              </p>
            </div>
            <div className="p-2 sm:p-3 bg-muted rounded-lg sm:rounded-xl text-primary shrink-0">
              <FileText className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="hover:shadow-sm transition-shadow min-w-0 overflow-hidden">
          <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] sm:text-xs text-muted-foreground font-medium truncate">
                Menunggu Respon
              </p>
              <p className="text-lg sm:text-2xl font-bold mt-0.5 text-amber-500 truncate">
                {stats.sent}
              </p>
              <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-0.5 truncate">
                Pending konfirmasi
              </p>
            </div>
            <div className="p-2 sm:p-3 bg-amber-500/10 rounded-lg sm:rounded-xl text-amber-500 shrink-0">
              <Clock className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="hover:shadow-sm transition-shadow min-w-0 overflow-hidden">
          <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] sm:text-xs text-muted-foreground font-medium truncate">
                Disetujui / Terbit Struk
              </p>
              <p className="text-lg sm:text-2xl font-bold mt-0.5 text-success truncate">
                {stats.approved + stats.invoiced}
              </p>
              <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-0.5 truncate">
                {stats.approved} Siap struk • {stats.invoiced} Sudah struk
              </p>
            </div>
            <div className="p-2 sm:p-3 bg-success/10 rounded-lg sm:rounded-xl text-success shrink-0">
              <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="col-span-2 sm:col-span-1 hover:shadow-sm transition-shadow min-w-0 overflow-hidden">
          <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] sm:text-xs text-muted-foreground font-medium truncate">
                Total Nilai Penawaran
              </p>
              <p
                className="text-sm sm:text-base lg:text-lg font-bold mt-0.5 truncate text-foreground"
                title={formatRupiah(stats.totalNominal)}
              >
                {formatRupiah(stats.totalNominal)}
              </p>
              <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-0.5 truncate">
                Akumulasi estimasi aktif
              </p>
            </div>
            <div className="p-2 sm:p-3 bg-primary/10 rounded-lg sm:rounded-xl text-primary shrink-0">
              <Building2 className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Standalone Filter Bar (hidden when embedded in FinanceDocuments) */}
      {!embedded && (
        <Card className="print:hidden">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
              <div className="relative w-full sm:w-96">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cari no penawaran, instansi, pelanggan, atau barang..."
                  className="pl-9 h-9 text-xs"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="flex items-center gap-1.5 self-end sm:self-auto w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
                <Button
                  size="sm"
                  variant={typeFilter === "all" ? "secondary" : "outline"}
                  className="h-8 text-xs shrink-0"
                  onClick={() => setTypeFilter("all")}
                >
                  Semua Kategori
                </Button>
                <Button
                  size="sm"
                  variant={typeFilter === "service" ? "secondary" : "outline"}
                  className="h-8 text-xs shrink-0 gap-1"
                  onClick={() => setTypeFilter("service")}
                >
                  <Wrench className="h-3 w-3" /> Jasa (-SVC)
                </Button>
                <Button
                  size="sm"
                  variant={typeFilter === "goods" ? "secondary" : "outline"}
                  className="h-8 text-xs shrink-0 gap-1"
                  onClick={() => setTypeFilter("goods")}
                >
                  <Package className="h-3 w-3" /> Barang (-BRG)
                </Button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              <Button
                size="sm"
                variant={statusFilter === "all" ? "default" : "outline"}
                className="h-7 text-xs shrink-0"
                onClick={() => setStatusFilter("all")}
              >
                Semua ({quotations.length})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === "sent" ? "default" : "outline"}
                className="h-7 text-xs shrink-0"
                onClick={() => setStatusFilter("sent")}
              >
                Pending ({stats.sent})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === "approved" ? "default" : "outline"}
                className="h-7 text-xs shrink-0"
                onClick={() => setStatusFilter("approved")}
              >
                Disetujui ({stats.approved})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === "invoiced" ? "default" : "outline"}
                className="h-7 text-xs shrink-0"
                onClick={() => setStatusFilter("invoiced")}
              >
                Terbit Struk ({stats.invoiced})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === "rejected" ? "default" : "outline"}
                className="h-7 text-xs shrink-0"
                onClick={() => setStatusFilter("rejected")}
              >
                Ditolak ({stats.rejected})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === "expired" ? "default" : "outline"}
                className="h-7 text-xs shrink-0"
                onClick={() => setStatusFilter("expired")}
              >
                Expired ({stats.expired})
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Quotations List (Management Only) */}
      <Card className="print:hidden">
        <CardHeader className="py-3 px-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <span>
              Daftar Riwayat Penawaran Resmi ({filteredQuotations.length})
            </span>
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            {embedded && (
              <div className="flex items-center gap-1 p-0.5 bg-muted rounded-lg border border-border">
                {(
                  [
                    { id: "all", label: "Semua" },
                    { id: "service", label: "Jasa (-SVC)" },
                    { id: "goods", label: "Barang (-BRG)" },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setTypeFilter(cat.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      effectiveTypeFilter === cat.id
                        ? cat.id === "service"
                          ? "bg-blue-600 text-white font-semibold"
                          : cat.id === "goods"
                            ? "bg-emerald-600 text-white font-semibold"
                            : "bg-background text-foreground font-semibold shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            )}
            <span className="text-[11px] font-normal text-muted-foreground hidden sm:inline">
              {financeSettings.digital_signature_url
                ? "✓ TTD Digital Aktif"
                : "TTD Digital Belum Diatur"}
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              Memuat data penawaran...
            </div>
          ) : filteredQuotations.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <div className="mx-auto w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                <FileText className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium">
                Tidak ada dokumen penawaran yang sesuai filter
              </p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Untuk menerbitkan Surat Penawaran Servis maupun Barang baru, silakan buka menu{" "}
                <strong>Transaksi & Penawaran Baru</strong>.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {filteredQuotations.map((quote) => {
                const isGoods =
                  quote.quotation_type === "goods" ||
                  (!quote.ticket_id && !quote.ticket_number);
                const isInvoiced = Boolean(
                  quote.is_converted ||
                    quote.is_invoiced ||
                    quote.status === "invoiced" ||
                    quote.invoice_id
                );
                const isApprovedReady = quote.status === "approved" && !isInvoiced;
                return (
                  <div
                    key={quote.id}
                    className="p-4 hover:bg-muted/40 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-primary tracking-wide font-mono">
                          {quote.quotation_number}
                        </span>
                        {isGoods ? (
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-emerald-500/10 text-emerald-500 border-emerald-500/30 gap-1 font-semibold"
                          >
                            <Package className="h-2.5 w-2.5" /> Penjualan Barang
                          </Badge>
                        ) : (
                          <>
                            <Badge
                              variant="outline"
                              className="text-[10px] bg-blue-500/10 text-blue-500 border-blue-500/30 gap-1 font-semibold"
                            >
                              <Wrench className="h-2.5 w-2.5" /> Jasa / Servis
                            </Badge>
                            {quote.ticket_number && (
                              <Badge variant="outline" className="text-[10px] font-mono gap-1">
                                #{quote.ticket_number}
                              </Badge>
                            )}
                          </>
                        )}

                        {quote.status === "expired" && (
                          <Badge
                            variant="secondary"
                            className="bg-muted text-muted-foreground text-[10px]"
                          >
                            Expired (Kadaluarsa)
                          </Badge>
                        )}
                        {quote.status === "sent" &&
                          (isQuotationExpired(quote) ? (
                            <Badge
                              variant="secondary"
                              className="bg-muted text-muted-foreground text-[10px]"
                            >
                              Expired (Kadaluarsa)
                            </Badge>
                          ) : (
                            <Badge
                              variant="secondary"
                              className="bg-amber-500/10 text-amber-500 text-[10px] border-amber-500/20"
                            >
                              Pending (Menunggu Respon)
                            </Badge>
                          ))}
                        {isApprovedReady && (
                          <Badge
                            variant="secondary"
                            className="bg-success/10 text-success text-[10px] border-success/20"
                          >
                            {quote.approval_source === "customer_token"
                              ? "Disetujui Pelanggan (Via Link Token)"
                              : "Disetujui Pelanggan"}
                          </Badge>
                        )}
                        {isInvoiced && (
                          <Badge
                            variant="secondary"
                            className="bg-emerald-600/15 text-emerald-500 text-[10px] border-emerald-500/30 gap-1"
                          >
                            <Receipt className="h-2.5 w-2.5" />
                            Selesai / Sudah Diterbitkan Nota
                            {quote.invoice_number ? ` (${quote.invoice_number})` : ""}
                          </Badge>
                        )}
                        {quote.status === "rejected" && (
                          <Badge
                            variant="secondary"
                            className="bg-destructive/10 text-destructive text-[10px] border-destructive/20"
                          >
                            {quote.approval_source === "customer_token"
                              ? "Dibatalkan Pelanggan (Via Link Token)"
                              : quote.approval_source === "ticket_cancel"
                                ? "Ditolak (Tiket Dibatalkan)"
                                : "Ditolak"}
                          </Badge>
                        )}
                        {quote.items?.some((it) => it.status === "cancelled") && (
                          <Badge
                            variant="outline"
                            className="text-[10px] border-rose-500/40 bg-rose-500/10 text-rose-500"
                          >
                            {quote.items.filter((it) => it.status === "cancelled").length} Item Dibatalkan
                          </Badge>
                        )}
                      </div>

                      <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <span className="font-semibold text-foreground">
                          {quote.customer_company
                            ? `${quote.customer_company} (UP: ${quote.customer_name})`
                            : quote.customer_name}
                        </span>
                        <span>•</span>
                        <span>
                          {isGoods
                            ? `${quote.items.length} Item Barang`
                            : quote.device_info}
                        </span>
                        <span>•</span>
                        <span>
                          Tanggal: {safeFormatDateId(quote.date || quote.created_at, "dd/MM/yyyy")}
                        </span>
                        <span>•</span>
                        <span className="text-amber-500">
                          Berlaku s/d: {safeFormatDateId(quote.valid_until, "dd/MM/yyyy")}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between md:justify-end gap-2.5 sm:gap-3 shrink-0 pt-2.5 md:pt-0 border-t md:border-0 border-border/60 min-w-0">
                      <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto min-w-0">
                        <span className="text-xs text-muted-foreground sm:hidden font-medium">
                          Total Penawaran:
                        </span>
                        <div className="text-right min-w-0">
                          <p className="text-xs text-muted-foreground hidden sm:block">
                            Total Penawaran
                          </p>
                          <p
                            className="text-sm sm:text-base font-bold text-foreground font-mono truncate"
                            title={formatRupiah(quote.grand_total)}
                          >
                            {formatRupiah(quote.grand_total)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap justify-end w-full sm:w-auto">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs gap-1 px-2.5"
                          onClick={() => setPreviewQuotation(quote)}
                          title="Lihat & Cetak Format A4"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Preview A4</span>
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs gap-1 px-2.5 text-primary hover:bg-primary/10 border-primary/30"
                          onClick={() => {
                            setPreviewQuotation(quote);
                            setTimeout(() => {
                              printQuotationA4(quote);
                            }, 150);
                          }}
                          title="Cetak / Download PDF Format A4"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          <span>Cetak Penawaran (A4)</span>
                        </Button>

                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-success hover:text-success hover:bg-success/10 shrink-0"
                          onClick={() => sendQuotationWhatsApp(quote, financeSettings)}
                          title="Kirim ke WhatsApp"
                        >
                          <MessageCircle className="h-4 w-4" />
                        </Button>

                        {quote.status !== "approved" && !isInvoiced && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs gap-1 px-2.5 shrink-0"
                            onClick={() => setEditingQuotation(quote)}
                            title="Edit Rincian / Pajak Penawaran"
                          >
                            <Edit className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </Button>
                        )}

                        {/* Conversion Action: Approved -> Buat Struk / Invoice | Converted -> Lihat Nota */}
                        {isInvoiced ? (
                          <Button
                            variant="outline"
                            size="sm"
                            asChild
                            className="h-8 text-xs gap-1 px-2.5 shrink-0 border-emerald-500/40 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 font-semibold"
                            title="Lihat Nota yang telah diterbitkan (Anti-Double Billing)"
                          >
                            <Link
                              to={`/dashboard/finance/documents?tab=${
                                /^ZS\/INV/i.test(quote.invoice_number || "")
                                  ? "invoice"
                                  : "struk"
                              }&invoiceId=${encodeURIComponent(
                                quote.invoice_id || quote.invoice_number || ""
                              )}`}
                            >
                              <Receipt className="h-3.5 w-3.5" />
                              <span>
                                Lihat Nota {quote.invoice_number ? `#${quote.invoice_number}` : ""}
                              </span>
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          </Button>
                        ) : isApprovedReady ? (
                          <>
                            <Button
                              size="sm"
                              asChild
                              className="h-8 text-xs gap-1 px-2.5 shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm font-semibold"
                              title="Tarik ke Pembuatan Struk (A6)"
                            >
                              <Link
                                to={`/dashboard/finance/pos?tab=struk&quotationId=${encodeURIComponent(
                                  quote.id
                                )}`}
                              >
                                <Receipt className="h-3.5 w-3.5" />
                                <span>Buat Struk (A6)</span>
                              </Link>
                            </Button>
                            <Button
                              size="sm"
                              asChild
                              className="h-8 text-xs gap-1 px-2.5 shrink-0 bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm font-semibold"
                              title="Tarik ke Pembuatan Invoice Resmi (A4)"
                            >
                              <Link
                                to={`/dashboard/finance/pos?tab=invoice&quotationId=${encodeURIComponent(
                                  quote.id
                                )}`}
                              >
                                <FileText className="h-3.5 w-3.5" />
                                <span>Buat Invoice (A4)</span>
                              </Link>
                            </Button>
                          </>
                        ) : (
                          <span
                            className="inline-flex shrink-0"
                            title="Hanya penawaran berstatus Disetujui yang dapat diterbitkan Struk / Invoice"
                          >
                            <Button
                              variant="outline"
                              size="sm"
                              disabled
                              className="h-8 text-xs gap-1 px-2.5 opacity-50 pointer-events-none"
                            >
                              <Receipt className="h-3.5 w-3.5" />
                              <span>Buat Nota</span>
                            </Button>
                          </span>
                        )}

                        {isInvoiced ? (
                          <span
                            className="h-8 inline-flex items-center px-2.5 rounded-md border border-emerald-500/30 bg-emerald-500/5 text-[11px] font-medium text-emerald-500 shrink-0"
                            title="Status terkunci karena Struk Nota telah diterbitkan"
                          >
                            Status: Invoiced
                          </span>
                        ) : (
                          <select
                            value={
                              quote.status === "sent" && isQuotationExpired(quote)
                                ? "expired"
                                : quote.status
                            }
                            onChange={(e) =>
                              handleManualStatusSelect(
                                quote,
                                e.target.value as "sent" | "approved" | "rejected" | "expired"
                              )
                            }
                            aria-label="Ubah status penawaran"
                            title="Ubah Status Penawaran Secara Manual"
                            className="h-8 rounded-md border border-input bg-background px-2 text-xs font-medium cursor-pointer"
                          >
                            <option value="sent">Status: Pending</option>
                            <option value="approved">Status: Disetujui</option>
                            <option value="rejected">Status: Ditolak</option>
                            <option value="expired">Status: Expired</option>
                          </select>
                        )}

                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-rose-500 hover:bg-rose-500/10 shrink-0"
                          onClick={() => setDeleteConfirmTarget(quote)}
                          title="Hapus Dokumen Penawaran"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* DIALOG EDIT PENAWARAN (EXISTING QUOTATIONS ONLY) */}
      <Dialog
        open={!!editingQuotation}
        onOpenChange={(open) => !open && setEditingQuotation(null)}
      >
        <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <FileText className="h-5 w-5 text-primary" />
              Edit Surat Penawaran ({editingQuotation?.quotation_number})
            </DialogTitle>
          </DialogHeader>

          {editingQuotation && (
            <QuotationFormWorkspace
              mode="edit"
              editingQuotation={editingQuotation}
              products={products}
              savedCustomers={savedCustomers}
              quotations={quotations}
              financeSettings={financeSettings}
              onCancel={() => setEditingQuotation(null)}
              onSaved={(savedQuote) => {
                setEditingQuotation(null);
                setPreviewQuotation(savedQuote);
                loadAllData();
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* PREVIEW & PRINT PDF A4 DIALOG */}
      <QuotationPreviewDialog
        quotation={previewQuotation}
        settings={financeSettings}
        onClose={() => setPreviewQuotation(null)}
        onOpenSignatureSettings={() => setSignatureModalOpen(true)}
        onEdit={(q) => {
          setPreviewQuotation(null);
          setEditingQuotation(q);
        }}
        onApprove={(q) => setApproveConfirmTarget(q)}
        onReject={(q) => setRejectConfirmTarget(q)}
        onToggleItemStatus={handleToggleQuotationItemStatus}
      />

      {/* PENGATURAN TANDA TANGAN DIGITAL & REKENING */}
      <SignaturePadDialog
        open={signatureModalOpen}
        onOpenChange={setSignatureModalOpen}
        settings={financeSettings}
        userId={user?.id}
        onSaved={(updated) => {
          setFinanceSettings(updated);
          if (previewQuotation) {
            setPreviewQuotation((prev) =>
              prev
                ? {
                    ...prev,
                    digital_signature_url: updated.digital_signature_url,
                    signer_name: updated.signer_name,
                  }
                : null
            );
          }
          toast.success("Pengaturan TTD Digital & Rekening Bank Mandiri berhasil disimpan!");
        }}
      />

      {/* KONFIRMASI PERSETUJUAN */}
      <AlertDialog
        open={!!approveConfirmTarget}
        onOpenChange={(open) => !open && setApproveConfirmTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-success">
              <CheckCircle2 className="h-5 w-5" />
              Konfirmasi Persetujuan Penawaran
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs space-y-2">
              <p>
                Apakah pelanggan{" "}
                <strong>
                  {approveConfirmTarget?.customer_company ||
                    approveConfirmTarget?.customer_name}
                </strong>{" "}
                telah menyetujui Surat Penawaran{" "}
                <strong>#{approveConfirmTarget?.quotation_number}</strong> sebesar{" "}
                <strong>
                  {formatRupiah(approveConfirmTarget?.grand_total || 0)}
                </strong>
                ?
              </p>
              {approveConfirmTarget?.ticket_id ? (
                <p className="p-2.5 rounded bg-muted text-foreground">
                  ⚙️ <strong>Tindakan Otomatis Sistem:</strong> Status tiket servis{" "}
                  <strong>#{approveConfirmTarget?.ticket_number}</strong> akan otomatis
                  berubah menjadi <strong>"Disetujui Pelanggan"</strong> dan kunci status dibuka.
                </p>
              ) : (
                <p className="p-2.5 rounded bg-muted text-foreground">
                  📦 Penawaran Barang ini akan ditandai sebagai <strong>Disetujui</strong>.
                  Anda dapat memproses nota transaksi di menu{" "}
                  <strong>Transaksi & Penawaran Baru</strong>.
                </p>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={approving}>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleApproveQuotation}
              disabled={approving}
              className="bg-success text-success-foreground hover:bg-success/90"
            >
              {approving ? "Memproses..." : "Ya, Pelanggan Menyetujui"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* KONFIRMASI PENOLAKAN */}
      <AlertDialog
        open={!!rejectConfirmTarget}
        onOpenChange={(open) => !open && setRejectConfirmTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <XCircle className="h-5 w-5" />
              Tandai Penawaran Ditolak
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs space-y-2">
              <p>
                Apakah Anda yakin ingin menandai Surat Penawaran{" "}
                <strong>#{rejectConfirmTarget?.quotation_number}</strong> sebagai ditolak
                oleh pelanggan?
              </p>
              {rejectConfirmTarget?.ticket_id ? (
                <div className="p-2 rounded bg-destructive/10 text-destructive text-[11px] space-y-1">
                  <p className="font-semibold">⚠️ Tindakan Otomatis Sistem:</p>
                  <p>
                    • Status tiket servis terkait{" "}
                    <strong>#{rejectConfirmTarget?.ticket_number}</strong> akan otomatis
                    diubah menjadi <strong>"Cancel by Customer"</strong>.
                  </p>
                  <p>
                    • Komponen sparepart (jika ada yang sempat dialokasikan pada tiket ini)
                    akan otomatis dikembalikan ke inventaris stok.
                  </p>
                </div>
              ) : (
                <p className="p-2 rounded bg-muted text-muted-foreground text-[11px]">
                  Penawaran Barang ini akan ditandai berstatus <strong>Ditolak</strong> dan
                  tidak mengurangi stok inventaris.
                </p>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rejecting}>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRejectQuotation}
              disabled={rejecting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {rejecting
                ? "Menyimpan..."
                : rejectConfirmTarget?.ticket_id
                  ? "Konfirmasi Tolak (Cancel by Customer)"
                  : "Konfirmasi Tolak Penawaran"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* KONFIRMASI HAPUS PENAWARAN */}
      <AlertDialog
        open={!!deleteConfirmTarget}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteConfirmTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-rose-500">
              <Trash2 className="h-5 w-5" />
              Hapus Dokumen Penawaran
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs space-y-2 pt-1">
              <p>
                Apakah Anda yakin ingin menghapus surat penawaran{" "}
                <strong>#{deleteConfirmTarget?.quotation_number}</strong> atas nama{" "}
                <strong>
                  {deleteConfirmTarget?.customer_company ||
                    deleteConfirmTarget?.customer_name}
                </strong>
                ?
              </p>
              <p className="text-muted-foreground">
                Tindakan ini akan menghapus dokumen penawaran dari daftar. Jika penawaran ini terkait tiket servis, kunci penawaran aktif pada tiket tersebut akan dilepas.
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleDeleteQuotation();
              }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Menghapus..." : "Ya, Hapus Penawaran"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );

  return embedded ? content : <DashboardLayout>{content}</DashboardLayout>;
}

export default function FinanceQuotations() {
  return <QuotationsManagementTab />;
}
