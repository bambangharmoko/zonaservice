import { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import { useRealtimeSync } from "@/contexts/RealtimeProvider";
import {
  financeService,
  FinanceDeliveryOrder,
  FinanceInvoice,
  FinanceQuotation,
  FinanceSettings,
  isQuotationExpired,
  filterInvoicesByParams,
  resolveInvoiceDocumentCategory,
} from "@/services/financeService";
import { QuotationsManagementTab } from "@/pages/finance/FinanceQuotations";
import { InvoicesManagementTab } from "@/components/finance/InvoicesManagementTab";
import { DeliveryOrdersManagementTab } from "@/components/finance/DeliveryOrdersManagementTab";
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
  Truck,
  Plus,
} from "lucide-react";

type DocTab = "struk" | "invoice" | "surat_jalan" | "quotations";
type UnifiedDocTypeFilter =
  | "all"
  | "struk_a6"
  | "invoice_a4"
  | "surat_jalan"
  | "service"
  | "goods";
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
  defaultTab?: DocTab | "invoices";
}

const DEFAULT_SETTINGS: FinanceSettings = {
  id: "default",
  digital_signature_url: null,
  signer_name: "Bambang Harmoko",
  signer_title: "Finance",
  bank_name: "Bank Mandiri",
  bank_account_number: "1490013639838",
  bank_account_holder: "BAMBANG HARMOKO",
};

export default function FinanceDocuments({
  defaultTab = "struk",
}: FinanceDocumentsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryTab = searchParams.get("tab");
  const queryInvoiceId = searchParams.get("invoiceId");
  const queryTicketId = searchParams.get("ticketId");
  const queryPreviewId = searchParams.get("previewId");

  const resolvedInitialTab: DocTab = useMemo(() => {
    if (queryTab === "quotations" || queryTicketId || queryPreviewId) {
      return "quotations";
    }
    if (queryTab === "surat_jalan" || queryTab === "sj") {
      return "surat_jalan";
    }
    if (queryTab === "invoice") {
      return "invoice";
    }
    if (queryTab === "struk" || queryTab === "invoices" || queryInvoiceId) {
      return queryTab === "invoices" ? "invoice" : "struk";
    }
    if (defaultTab === "invoices") return "invoice";
    return defaultTab;
  }, [queryTab, queryTicketId, queryPreviewId, queryInvoiceId, defaultTab]);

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
  const [deliveryOrders, setDeliveryOrders] = useState<FinanceDeliveryOrder[]>([]);
  const [financeSettings, setFinanceSettings] =
    useState<FinanceSettings>(DEFAULT_SETTINGS);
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
        financeService.getDeliveryOrders(),
        financeService.getFinanceSettings(),
      ]);
      if (results[0].status === "fulfilled") setInvoices(results[0].value);
      if (results[1].status === "fulfilled") setQuotations(results[1].value);
      if (results[2].status === "fulfilled") setDeliveryOrders(results[2].value);
      if (results[3].status === "fulfilled") setFinanceSettings(results[3].value);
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
      "finance_delivery_orders",
      "service_orders",
    ],
    () => {
      loadDocumentsSummary(true);
    }
  );

  // React to URL query changes & deep-linked invoice format
  useEffect(() => {
    if (queryTab === "quotations" || queryTicketId || queryPreviewId) {
      setActiveTab("quotations");
    } else if (queryTab === "surat_jalan" || queryTab === "sj") {
      setActiveTab("surat_jalan");
    } else if (queryTab === "invoice") {
      setActiveTab("invoice");
    } else if (queryTab === "struk") {
      setActiveTab("struk");
    } else if ((queryTab === "invoices" || queryInvoiceId) && invoices.length > 0) {
      const target = queryInvoiceId
        ? invoices.find(
            (i) => i.id === queryInvoiceId || i.invoice_number === queryInvoiceId
          )
        : null;
      if (target && resolveInvoiceDocumentCategory(target) === "invoice") {
        setActiveTab("invoice");
      } else if (target) {
        setActiveTab("struk");
      }
    }
  }, [queryTab, queryInvoiceId, queryTicketId, queryPreviewId, invoices]);

  const handleDocTypeChange = (nextType: UnifiedDocTypeFilter) => {
    setDocTypeFilter(nextType);
    if (nextType === "struk_a6") {
      setActiveTab("struk");
    } else if (nextType === "invoice_a4") {
      setActiveTab("invoice");
    } else if (nextType === "surat_jalan") {
      setActiveTab("surat_jalan");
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
      if (activeTab !== "struk" && activeTab !== "invoice") {
        setActiveTab("struk");
      }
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
      if (docTypeFilter === "struk_a6" || docTypeFilter === "invoice_a4") {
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

  // Compute filtered counts across all 4 tabs
  const matchingCounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const baseInvoices =
      statusFilter !== "all" && statusFilter !== "paid" && statusFilter !== "void"
        ? []
        : filterInvoicesByParams(invoices, {
            search_query: searchQuery,
            status:
              statusFilter === "paid" || statusFilter === "void"
                ? statusFilter
                : "all",
            start_date: startDate,
            end_date: endDate,
          });

    const matchedStruks =
      docTypeFilter !== "all" && docTypeFilter !== "struk_a6"
        ? 0
        : baseInvoices.filter(
            (i) => resolveInvoiceDocumentCategory(i) === "struk"
          ).length;

    const matchedInvoicesA4 =
      docTypeFilter !== "all" && docTypeFilter !== "invoice_a4"
        ? 0
        : baseInvoices.filter(
            (i) => resolveInvoiceDocumentCategory(i) === "invoice"
          ).length;

    const matchedDeliveryOrders =
      docTypeFilter !== "all" && docTypeFilter !== "surat_jalan"
        ? 0
        : deliveryOrders.filter((sj) => {
            const dateStr = (sj.delivery_date || sj.created_at || "").slice(
              0,
              10
            );
            if (startDate && dateStr < startDate) return false;
            if (endDate && dateStr > endDate) return false;
            if (!q) return true;
            return (
              sj.delivery_number.toLowerCase().includes(q) ||
              (sj.source_number || "").toLowerCase().includes(q) ||
              (sj.invoice_number || "").toLowerCase().includes(q) ||
              sj.recipient_name.toLowerCase().includes(q) ||
              (sj.recipient_company || "").toLowerCase().includes(q)
            );
          }).length;

    const matchedQuotes =
      docTypeFilter === "struk_a6" ||
      docTypeFilter === "invoice_a4" ||
      docTypeFilter === "surat_jalan" ||
      statusFilter === "paid" ||
      statusFilter === "void"
        ? 0
        : quotations.filter((item) => {
            const qType =
              item.quotation_type ||
              (!item.ticket_id && !item.ticket_number ? "goods" : "service");
            if (docTypeFilter === "service" && qType !== "service") return false;
            if (docTypeFilter === "goods" && qType !== "goods") return false;

            const isExp = isQuotationExpired(item);
            const isInv = Boolean(
              item.is_converted ||
                item.is_invoiced ||
                item.status === "invoiced" ||
                item.invoice_id
            );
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

    return {
      matchedStruks,
      matchedInvoicesA4,
      matchedDeliveryOrders,
      matchedQuotes,
    };
  }, [
    quotations,
    invoices,
    deliveryOrders,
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

  const createLinkTarget =
    activeTab === "quotations"
      ? "/dashboard/finance/pos?tab=quotation"
      : activeTab === "surat_jalan"
        ? "/dashboard/finance/pos?tab=surat_jalan"
        : activeTab === "invoice"
          ? "/dashboard/finance/pos?tab=invoice"
          : "/dashboard/finance/pos?tab=struk";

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
                Kelola Dokumen
              </h1>
              <p className="text-sm text-muted-foreground">
                4 Kategori Resmi: Struk (A6), Invoice Resmi (A4), Surat Jalan (A4), &amp; Surat Penawaran (A4).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              asChild
              className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Link to={createLinkTarget}>
                <Plus className="h-4 w-4" />
                <span>Buat Dokumen Baru</span>
              </Link>
            </Button>

            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                setActiveTab("quotations");
                setSignatureSignal((s) => s + 1);
              }}
              title="Atur Tanda Tangan Digital & Rekening Bank Mandiri"
            >
              <PenTool className="h-4 w-4 text-primary" />
              <span>TTD Digital &amp; Rekening</span>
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
                <span>Pencarian &amp; Filter Terpadu Dokumen Keuangan</span>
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
              <div className="relative md:col-span-5">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cari ZS/STR, ZS/INV, ZS/SJ, ZS/OFF-SVC, ZS/OFF-BRG, pelanggan..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>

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
                  <option value="struk_a6">Struk Nota A6 (ZS/STR)</option>
                  <option value="invoice_a4">Invoice Resmi A4 (ZS/INV)</option>
                  <option value="surat_jalan">Surat Jalan A4 (ZS/SJ)</option>
                  <option value="service">Penawaran Jasa (-SVC)</option>
                  <option value="goods">Penawaran Barang (-BRG)</option>
                </select>
              </div>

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
                  <option value="paid">Lunas (Struk/Inv)</option>
                  <option value="void">Void (Struk/Inv)</option>
                  <option value="sent">Pending (Penawaran)</option>
                  <option value="approved">Disetujui (Penawaran)</option>
                  <option value="invoiced">Diterbitkan Struk (Penawaran)</option>
                  <option value="rejected">Ditolak (Penawaran)</option>
                  <option value="expired">Expired (Penawaran)</option>
                </select>
              </div>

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

        {/* 4 Kategori Tab Filter Utama */}
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-muted rounded-xl border border-border w-fit print:hidden">
          <button
            type="button"
            onClick={() => setActiveTab("struk")}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-2 ${
              activeTab === "struk"
                ? "bg-emerald-600 text-white shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Receipt className="h-4 w-4" />
            <span>Tab Struk (A6)</span>
            <Badge
              variant="secondary"
              className={`text-[10px] px-1.5 py-0 ${
                activeTab === "struk" ? "bg-white/20 text-white border-0" : ""
              }`}
            >
              {matchingCounts.matchedStruks}
            </Badge>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("invoice")}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-2 ${
              activeTab === "invoice"
                ? "bg-indigo-600 text-white shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileText className="h-4 w-4" />
            <span>Tab Invoice (A4)</span>
            <Badge
              variant="secondary"
              className={`text-[10px] px-1.5 py-0 ${
                activeTab === "invoice" ? "bg-white/20 text-white border-0" : ""
              }`}
            >
              {matchingCounts.matchedInvoicesA4}
            </Badge>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("surat_jalan")}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-2 ${
              activeTab === "surat_jalan"
                ? "bg-blue-600 text-white shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Truck className="h-4 w-4" />
            <span>Tab Surat Jalan (A4)</span>
            <Badge
              variant="secondary"
              className={`text-[10px] px-1.5 py-0 ${
                activeTab === "surat_jalan"
                  ? "bg-white/20 text-white border-0"
                  : ""
              }`}
            >
              {matchingCounts.matchedDeliveryOrders}
            </Badge>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("quotations")}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-2 ${
              activeTab === "quotations"
                ? "bg-primary text-primary-foreground shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileText className="h-4 w-4" />
            <span>Tab Penawaran (A4)</span>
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
        {activeTab === "struk" ? (
          <InvoicesManagementTab
            invoices={invoices}
            loading={loadingInvoices}
            onRefresh={handleRefreshAll}
            searchQuery={searchQuery}
            statusFilter={invoiceStatusProp}
            documentCategoryFilter="struk"
            documentFormatFilter="struk_a6"
            startDate={startDate}
            endDate={endDate}
            initialInvoiceId={queryInvoiceId}
            onClearInitialInvoiceId={clearInvoiceParam}
          />
        ) : activeTab === "invoice" ? (
          <InvoicesManagementTab
            invoices={invoices}
            loading={loadingInvoices}
            onRefresh={handleRefreshAll}
            searchQuery={searchQuery}
            statusFilter={invoiceStatusProp}
            documentCategoryFilter="invoice"
            documentFormatFilter="invoice_a4"
            startDate={startDate}
            endDate={endDate}
            initialInvoiceId={queryInvoiceId}
            onClearInitialInvoiceId={clearInvoiceParam}
          />
        ) : activeTab === "surat_jalan" ? (
          <DeliveryOrdersManagementTab
            deliveryOrders={deliveryOrders}
            invoices={invoices}
            financeSettings={financeSettings}
            loading={loadingInvoices}
            searchQuery={searchQuery}
            startDate={startDate}
            endDate={endDate}
            onRefresh={handleRefreshAll}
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
