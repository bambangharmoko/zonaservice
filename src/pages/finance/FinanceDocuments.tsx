import { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import { useRealtimeSync } from "@/contexts/RealtimeProvider";
import {
  financeService,
  FinanceInvoice,
  FinanceQuotation,
  isQuotationExpired,
  filterInvoicesByParams,
} from "@/services/financeService";
import { QuotationsManagementTab } from "@/pages/finance/FinanceQuotations";
import { InvoicesManagementTab } from "@/components/finance/InvoicesManagementTab";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  FileText,
  Receipt,
  Search,
  RefreshCw,
  PenTool,
  Users,
  X,
  Calendar,
  SlidersHorizontal,
} from "lucide-react";

type DocTab = "quotations" | "invoices";
type UnifiedDocTypeFilter = "all" | "invoice" | "service" | "goods";
type UnifiedStatusFilter =
  | "all"
  | "paid"
  | "void"
  | "sent"
  | "approved"
  | "invoiced"
  | "rejected"
  | "expired";

interface FinanceDocumentsProps {
  defaultTab?: DocTab;
}

export default function FinanceDocuments({
  defaultTab = "invoices",
}: FinanceDocumentsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryTab = searchParams.get("tab");
  const queryInvoiceId = searchParams.get("invoiceId");
  const queryTicketId = searchParams.get("ticketId");
  const queryPreviewId = searchParams.get("previewId");

  const resolvedInitialTab: DocTab =
    queryTab === "quotations" || queryTicketId || queryPreviewId
      ? "quotations"
      : queryTab === "invoices" || queryInvoiceId
        ? "invoices"
        : defaultTab;

  const [activeTab, setActiveTab] = useState<DocTab>(resolvedInitialTab);

  // Shared Unified Search & Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [docTypeFilter, setDocTypeFilter] =
    useState<UnifiedDocTypeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<UnifiedStatusFilter>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  // Data state
  const [invoices, setInvoices] = useState<FinanceInvoice[]>([]);
  const [quotations, setQuotations] = useState<FinanceQuotation[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(true);

  // Trigger signals for Quotations management tab
  const [signatureSignal, setSignatureSignal] = useState(0);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const loadDocumentsSummary = useCallback(async (silent = false) => {
    if (!silent) setLoadingInvoices(true);
    try {
      const results = await Promise.allSettled([
        financeService.getInvoices(),
        financeService.getQuotations(),
      ]);
      if (results[0].status === "fulfilled") setInvoices(results[0].value);
      if (results[1].status === "fulfilled") setQuotations(results[1].value);
    } catch (err) {
      console.warn("Partial load warning on finance documents:", err);
    } finally {
      if (!silent) setLoadingInvoices(false);
    }
  }, []);

  useEffect(() => {
    loadDocumentsSummary();
  }, [loadDocumentsSummary]);

  useRealtimeSync(
    [
      "finance_invoices",
      "finance_invoice_items",
      "finance_quotations",
      "finance_quotation_items",
      "service_orders",
    ],
    () => {
      loadDocumentsSummary(true);
    }
  );

  // React to URL query changes
  useEffect(() => {
    if (queryTab === "invoices" || queryInvoiceId) {
      setActiveTab("invoices");
    } else if (queryTab === "quotations" || queryTicketId || queryPreviewId) {
      setActiveTab("quotations");
    }
  }, [queryTab, queryInvoiceId, queryTicketId, queryPreviewId]);

  const handleDocTypeChange = (nextType: UnifiedDocTypeFilter) => {
    setDocTypeFilter(nextType);
    if (nextType === "invoice") {
      setActiveTab("invoices");
      if (
        statusFilter !== "all" &&
        statusFilter !== "paid" &&
        statusFilter !== "void"
      ) {
        setStatusFilter("all");
      }
    } else if (nextType === "service" || nextType === "goods") {
      setActiveTab("quotations");
      if (statusFilter === "paid" || statusFilter === "void") {
        setStatusFilter("all");
      }
    }
  };

  const handleStatusChange = (nextStatus: UnifiedStatusFilter) => {
    setStatusFilter(nextStatus);
    if (nextStatus === "paid" || nextStatus === "void") {
      setActiveTab("invoices");
      if (docTypeFilter === "service" || docTypeFilter === "goods") {
        setDocTypeFilter("all");
      }
    } else if (
      nextStatus === "sent" ||
      nextStatus === "approved" ||
      nextStatus === "invoiced" ||
      nextStatus === "rejected" ||
      nextStatus === "expired"
    ) {
      setActiveTab("quotations");
      if (docTypeFilter === "invoice") {
        setDocTypeFilter("all");
      }
    }
  };

  const handleRefreshAll = async () => {
    setRefreshSignal((s) => s + 1);
    await loadDocumentsSummary();
  };

  const hasActiveFilter = Boolean(
    searchQuery.trim() ||
      docTypeFilter !== "all" ||
      statusFilter !== "all" ||
      startDate ||
      endDate
  );

  const handleResetFilters = () => {
    setSearchQuery("");
    setDocTypeFilter("all");
    setStatusFilter("all");
    setStartDate("");
    setEndDate("");
  };

  // Compute filtered counts across both tabs for live indicators
  const matchingCounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const matchedQuotes = quotations.filter((item) => {
      if (docTypeFilter === "invoice") return false;
      if (statusFilter === "paid" || statusFilter === "void") return false;

      const qType =
        item.quotation_type ||
        (!item.ticket_id && !item.ticket_number ? "goods" : "service");
      if (docTypeFilter === "service" && qType !== "service") return false;
      if (docTypeFilter === "goods" && qType !== "goods") return false;

      const isExp = isQuotationExpired(item);
      const isInv = Boolean(item.is_invoiced || item.status === "invoiced" || item.invoice_id);
      if (statusFilter === "expired" && !isExp) return false;
      if (statusFilter === "sent" && (item.status !== "sent" || isExp))
        return false;
      if (statusFilter === "invoiced" && !isInv) return false;
      if (statusFilter === "approved" && (item.status !== "approved" || isInv))
        return false;
      if (statusFilter === "rejected" && item.status !== "rejected")
        return false;

      const dateStr = (item.date || item.created_at || "").slice(0, 10);
      if (startDate && dateStr < startDate) return false;
      if (endDate && dateStr > endDate) return false;

      if (!q) return true;
      return (
        item.quotation_number.toLowerCase().includes(q) ||
        (item.ticket_number || "").toLowerCase().includes(q) ||
        item.customer_name.toLowerCase().includes(q) ||
        (item.customer_company || "").toLowerCase().includes(q) ||
        (item.device_info || "").toLowerCase().includes(q) ||
        item.items.some((it) => it.description.toLowerCase().includes(q))
      );
    }).length;

    const matchedInvoices =
      docTypeFilter === "service" ||
      docTypeFilter === "goods" ||
      (statusFilter !== "all" && statusFilter !== "paid" && statusFilter !== "void")
        ? 0
        : filterInvoicesByParams(invoices, {
            search_query: searchQuery,
            status:
              statusFilter === "paid" || statusFilter === "void"
                ? statusFilter
                : "all",
            start_date: startDate,
            end_date: endDate,
          }).length;

    return { matchedQuotes, matchedInvoices };
  }, [
    quotations,
    invoices,
    searchQuery,
    docTypeFilter,
    statusFilter,
    startDate,
    endDate,
  ]);

  const clearInvoiceParam = () => {
    if (!queryInvoiceId) return;
    const next = new URLSearchParams(searchParams);
    next.delete("invoiceId");
    setSearchParams(next, { replace: true });
  };

  // Map unified filters cleanly to each tab's expected types
  const quotationTypeProp: "all" | "service" | "goods" =
    docTypeFilter === "service" || docTypeFilter === "goods"
      ? docTypeFilter
      : "all";
  const quotationStatusProp:
    | "all"
    | "sent"
    | "approved"
    | "invoiced"
    | "rejected"
    | "expired" =
    statusFilter === "sent" ||
    statusFilter === "approved" ||
    statusFilter === "invoiced" ||
    statusFilter === "rejected" ||
    statusFilter === "expired"
      ? statusFilter
      : "all";
  const invoiceStatusProp =
    statusFilter === "paid" || statusFilter === "void" ? statusFilter : "all";

  return (
    <DashboardLayout>
      <div className="space-y-5 max-w-7xl mx-auto print:p-0 print:m-0">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-primary/10 text-primary rounded-lg shrink-0">
              <FileText className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                Kelola Penawaran & Struk
              </h1>
              <p className="text-sm text-muted-foreground">
                Management Center dokumen Penawaran (ZS/OFF-SVC, ZS/OFF-BRG) & Struk Invoice (ZS/INV).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                setActiveTab("quotations");
                setSignatureSignal((s) => s + 1);
              }}
              title="Atur Tanda Tangan Digital & Rekening BCA"
            >
              <PenTool className="h-4 w-4 text-primary" />
              <span>TTD Digital & Rekening</span>
            </Button>

            <Button variant="outline" size="sm" asChild className="gap-1.5">
              <Link to="/dashboard/finance/customers">
                <Users className="h-4 w-4" />
                <span className="hidden md:inline">Pelanggan</span>
              </Link>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleRefreshAll}
              disabled={loadingInvoices}
              title="Muat ulang seluruh dokumen"
            >
              <RefreshCw
                className={`h-4 w-4 ${loadingInvoices ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        </div>

        {/* Unified Search Bar & Filter Terpadu */}
        <Card className="border-border/70 print:hidden">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
                <span>Pencarian & Filter Terpadu Dokumen Keuangan</span>
              </div>
              {hasActiveFilter && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleResetFilters}
                  className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                >
                  <X className="h-3.5 w-3.5" /> Reset Filter
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              {/* Real-time Search */}
              <div className="relative md:col-span-5">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cari ZS/INV/..., ZS/OFF-SVC/..., ZS/OFF-BRG/..., tiket, pelanggan, atau instansi..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>

              {/* Filter Tipe Dokumen */}
              <div className="md:col-span-3">
                <select
                  value={docTypeFilter}
                  onChange={(e) =>
                    handleDocTypeChange(e.target.value as UnifiedDocTypeFilter)
                  }
                  aria-label="Filter tipe dokumen"
                  className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-xs font-medium"
                >
                  <option value="all">Tipe: Semua Dokumen</option>
                  <option value="invoice">Tipe: Struk Nota (ZS/INV)</option>
                  <option value="service">Tipe: Penawaran Servis (ZS/OFF-SVC)</option>
                  <option value="goods">Tipe: Penawaran Barang (ZS/OFF-BRG)</option>
                </select>
              </div>

              {/* Filter Status */}
              <div className="md:col-span-2">
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    handleStatusChange(e.target.value as UnifiedStatusFilter)
                  }
                  aria-label="Filter status dokumen"
                  className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-xs font-medium"
                >
                  <option value="all">Status: Semua</option>
                  <option value="paid">Lunas (Struk)</option>
                  <option value="void">Void (Struk)</option>
                  <option value="sent">Pending (Penawaran)</option>
                  <option value="approved">Disetujui (Penawaran)</option>
                  <option value="invoiced">Diterbitkan Struk (Penawaran)</option>
                  <option value="rejected">Ditolak (Penawaran)</option>
                  <option value="expired">Expired (Penawaran)</option>
                </select>
              </div>

              {/* Date Range */}
              <div className="md:col-span-2 flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Calendar className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    title="Dari Tanggal"
                    className="pl-7 h-9 text-[11px] px-1.5"
                  />
                </div>
                <span className="text-xs text-muted-foreground shrink-0">-</span>
                <div className="flex-1 min-w-0">
                  <Input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    title="Sampai Tanggal"
                    className="h-9 text-[11px] px-1.5"
                  />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Main Tab Switcher (Tab 1: Kelola Struk / Nota, Tab 2: Kelola Penawaran) */}
        <div className="flex flex-wrap items-center gap-2 p-1 bg-muted rounded-xl border border-border w-fit print:hidden">
          <button
            type="button"
            onClick={() => setActiveTab("invoices")}
            className={`px-4 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-2 ${
              activeTab === "invoices"
                ? "bg-emerald-600 text-white shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Receipt className="h-4 w-4" />
            <span>Kelola Struk / Nota</span>
            <Badge
              variant="secondary"
              className={`text-[10px] px-1.5 py-0 ${
                activeTab === "invoices"
                  ? "bg-white/20 text-white border-0"
                  : ""
              }`}
            >
              {matchingCounts.matchedInvoices}
            </Badge>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("quotations")}
            className={`px-4 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-2 ${
              activeTab === "quotations"
                ? "bg-primary text-primary-foreground shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileText className="h-4 w-4" />
            <span>Kelola Penawaran</span>
            <Badge
              variant="secondary"
              className={`text-[10px] px-1.5 py-0 ${
                activeTab === "quotations"
                  ? "bg-white/20 text-white border-0"
                  : ""
              }`}
            >
              {matchingCounts.matchedQuotes}
            </Badge>
          </button>
        </div>

        {/* Active Tab Workspace */}
        {activeTab === "invoices" ? (
          <InvoicesManagementTab
            invoices={invoices}
            loading={loadingInvoices}
            onRefresh={handleRefreshAll}
            searchQuery={searchQuery}
            statusFilter={invoiceStatusProp}
            startDate={startDate}
            endDate={endDate}
            initialInvoiceId={queryInvoiceId}
            onClearInitialInvoiceId={clearInvoiceParam}
          />
        ) : (
          <QuotationsManagementTab
            embedded
            externalSearch={searchQuery}
            externalTypeFilter={quotationTypeProp}
            externalStatusFilter={quotationStatusProp}
            externalStartDate={startDate}
            externalEndDate={endDate}
            signatureSignal={signatureSignal}
            refreshSignal={refreshSignal}
            onQuotationsUpdated={loadDocumentsSummary}
          />
        )}
      </div>
    </DashboardLayout>
  );
}
