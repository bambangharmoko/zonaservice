import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FinanceInvoice,
  FinanceQuotation,
  isQuotationExpired,
  resolveInvoiceDocumentCategory,
} from "@/services/financeService";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Search,
  X,
  Receipt,
  Wrench,
  Package,
  Printer,
  Eye,
  ExternalLink,
} from "lucide-react";
import { format, parseISO } from "date-fns";
import { id as idLocale } from "date-fns/locale";

interface UnifiedDocRow {
  uid: string;
  id: string;
  docType: "invoice" | "offer_service" | "offer_goods";
  code: string;
  ticketNumber?: string | null;
  customerLabel: string;
  subLabel?: string | null;
  date: string;
  grandTotal: number;
  statusLabel: string;
  statusTone: "success" | "warning" | "danger" | "muted";
  targetUrl: string;
}

interface FinanceUnifiedSearchProps {
  invoices: FinanceInvoice[];
  quotations: FinanceQuotation[];
}

function formatRupiah(val: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val || 0);
}

function safeFormatDate(dateStr?: string | null): string {
  if (!dateStr) return "-";
  try {
    const parsed = parseISO(dateStr);
    if (!Number.isNaN(parsed.getTime())) {
      return format(parsed, "dd MMM yyyy", { locale: idLocale });
    }
  } catch {}
  return dateStr;
}

export function FinanceUnifiedSearch({
  invoices,
  quotations,
}: FinanceUnifiedSearchProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<
    "all" | "invoice" | "offer_service" | "offer_goods"
  >("all");
  const [showAllRecent, setShowAllRecent] = useState(false);

  const unifiedDocs = useMemo<UnifiedDocRow[]>(() => {
    const list: UnifiedDocRow[] = [];

    invoices.forEach((inv) => {
      const catTab =
        resolveInvoiceDocumentCategory(inv) === "invoice" ? "invoice" : "struk";
      list.push({
        uid: `inv-${inv.id}`,
        id: inv.id,
        docType: "invoice",
        code: inv.invoice_number,
        ticketNumber: inv.ticket_number,
        customerLabel: inv.customer_name || "Umum",
        subLabel: inv.device_info || inv.customer_phone || null,
        date: inv.date || inv.created_at,
        grandTotal: inv.grand_total || 0,
        statusLabel: inv.status === "paid" ? "Lunas" : "Dibatalkan (Void)",
        statusTone: inv.status === "paid" ? "success" : "danger",
        targetUrl: `/dashboard/finance/documents?tab=${catTab}&invoiceId=${encodeURIComponent(inv.id)}`,
      });
    });

    quotations.forEach((q) => {
      const isGoods =
        q.quotation_type === "goods" ||
        (!q.ticket_id && !q.ticket_number) ||
        q.quotation_number.includes("OFF-BRG");
      const expired = isQuotationExpired(q);

      let statusLabel = "Menunggu Respon";
      let statusTone: UnifiedDocRow["statusTone"] = "warning";
      if (q.status === "approved") {
        statusLabel = "Disetujui";
        statusTone = "success";
      } else if (q.status === "rejected") {
        statusLabel = "Ditolak";
        statusTone = "danger";
      } else if (expired) {
        statusLabel = "Expired";
        statusTone = "muted";
      }

      list.push({
        uid: `quot-${q.id}`,
        id: q.id,
        docType: isGoods ? "offer_goods" : "offer_service",
        code: q.quotation_number,
        ticketNumber: q.ticket_number,
        customerLabel: q.customer_company
          ? `${q.customer_company} (${q.customer_name})`
          : q.customer_name,
        subLabel: isGoods
          ? `${q.items?.length || 0} Item Barang`
          : q.device_info || null,
        date: q.date || q.created_at,
        grandTotal: q.grand_total || 0,
        statusLabel,
        statusTone,
        targetUrl: `/dashboard/finance/documents?tab=quotations&previewId=${encodeURIComponent(q.id)}`,
      });
    });

    return list.sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  }, [invoices, quotations]);

  const trimmedQuery = query.trim().toLowerCase();
  const isResultsVisible = trimmedQuery.length > 0 || showAllRecent;

  const filteredDocs = useMemo(() => {
    return unifiedDocs.filter((doc) => {
      if (typeFilter !== "all" && doc.docType !== typeFilter) return false;
      if (!trimmedQuery) return true;
      return (
        doc.code.toLowerCase().includes(trimmedQuery) ||
        (doc.ticketNumber || "").toLowerCase().includes(trimmedQuery) ||
        doc.customerLabel.toLowerCase().includes(trimmedQuery) ||
        (doc.subLabel || "").toLowerCase().includes(trimmedQuery)
      );
    });
  }, [unifiedDocs, typeFilter, trimmedQuery]);

  const renderDocBadge = (docType: UnifiedDocRow["docType"]) => {
    if (docType === "invoice") {
      return (
        <Badge className="bg-emerald-600/15 text-emerald-500 border-emerald-500/30 text-[10px] gap-1 shrink-0">
          <Receipt className="h-3 w-3" /> Nota
        </Badge>
      );
    }
    if (docType === "offer_service") {
      return (
        <Badge className="bg-purple-500/15 text-purple-400 border-purple-500/30 text-[10px] gap-1 shrink-0">
          <Wrench className="h-3 w-3" /> Penawaran Servis
        </Badge>
      );
    }
    return (
      <Badge className="bg-blue-500/15 text-blue-400 border-blue-500/30 text-[10px] gap-1 shrink-0">
        <Package className="h-3 w-3" /> Penawaran Barang
      </Badge>
    );
  };

  const renderStatusBadge = (
    label: string,
    tone: UnifiedDocRow["statusTone"]
  ) => {
    const cls =
      tone === "success"
        ? "bg-emerald-600/20 text-emerald-400 border-emerald-500/30"
        : tone === "warning"
        ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
        : tone === "danger"
        ? "bg-rose-500/20 text-rose-400 border-rose-500/30"
        : "bg-muted text-muted-foreground border-border";
    return (
      <Badge variant="outline" className={`text-[10px] ${cls}`}>
        {label}
      </Badge>
    );
  };

  return (
    <Card className="border-emerald-500/30 bg-card/90 shadow-sm">
      <CardContent className="p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-emerald-500" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Pencarian Terpadu: ketik kode ZS/INV/..., ZS/OFF-SVC/..., ZS/OFF-BRG/..., tiket, pelanggan, atau instansi..."
              className="pl-9 pr-9 h-9 text-xs sm:text-sm bg-background"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                aria-label="Hapus pencarian"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <Button
            type="button"
            variant={showAllRecent ? "secondary" : "outline"}
            size="sm"
            className="h-9 text-xs shrink-0 gap-1.5"
            onClick={() => setShowAllRecent((v) => !v)}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>
              {showAllRecent
                ? "Sembunyikan Daftar"
                : `Semua Dokumen (${unifiedDocs.length})`}
            </span>
          </Button>
        </div>

        {isResultsVisible && (
          <div className="space-y-2.5 pt-1 border-t border-border/60">
            {/* Filter Type Chips */}
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                <Button
                  size="sm"
                  variant={typeFilter === "all" ? "default" : "outline"}
                  className="h-7 text-[11px] px-2.5 shrink-0"
                  onClick={() => setTypeFilter("all")}
                >
                  Semua ({filteredDocs.length})
                </Button>
                <Button
                  size="sm"
                  variant={typeFilter === "invoice" ? "default" : "outline"}
                  className="h-7 text-[11px] px-2.5 shrink-0 gap-1"
                  onClick={() => setTypeFilter("invoice")}
                >
                  <Receipt className="h-3 w-3" /> Nota
                </Button>
                <Button
                  size="sm"
                  variant={typeFilter === "offer_service" ? "default" : "outline"}
                  className="h-7 text-[11px] px-2.5 shrink-0 gap-1"
                  onClick={() => setTypeFilter("offer_service")}
                >
                  <Wrench className="h-3 w-3" /> Penawaran Servis
                </Button>
                <Button
                  size="sm"
                  variant={typeFilter === "offer_goods" ? "default" : "outline"}
                  className="h-7 text-[11px] px-2.5 shrink-0 gap-1"
                  onClick={() => setTypeFilter("offer_goods")}
                >
                  <Package className="h-3 w-3" /> Penawaran Barang
                </Button>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Menampilkan {Math.min(filteredDocs.length, 25)} dari {filteredDocs.length} hasil
              </span>
            </div>

            {filteredDocs.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground border border-dashed rounded-lg">
                Tidak ada dokumen Nota maupun Penawaran yang cocok dengan "{query}".
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto rounded-lg border border-border/70">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-muted/60 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border">
                      <tr>
                        <th className="py-2.5 px-3">Jenis Dokumen</th>
                        <th className="py-2.5 px-3">Nomor Kode</th>
                        <th className="py-2.5 px-3">Pelanggan / Instansi</th>
                        <th className="py-2.5 px-3">Tanggal</th>
                        <th className="py-2.5 px-3 text-right">Total Biaya</th>
                        <th className="py-2.5 px-3 text-center">Status</th>
                        <th className="py-2.5 px-3 text-right">Aksi Cepat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {filteredDocs.slice(0, 25).map((doc) => (
                        <tr
                          key={doc.uid}
                          className="hover:bg-muted/30 transition-colors"
                        >
                          <td className="py-2.5 px-3">
                            {renderDocBadge(doc.docType)}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="font-mono font-bold text-foreground">
                              {doc.code}
                            </span>
                            {doc.ticketNumber && (
                              <span className="block text-[10px] text-muted-foreground font-mono">
                                Tiket #{doc.ticketNumber}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 max-w-[240px]">
                            <p className="font-medium text-foreground truncate">
                              {doc.customerLabel}
                            </p>
                            {doc.subLabel && (
                              <p className="text-[10.5px] text-muted-foreground truncate">
                                {doc.subLabel}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-muted-foreground whitespace-nowrap">
                            {safeFormatDate(doc.date)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground whitespace-nowrap">
                            {formatRupiah(doc.grandTotal)}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {renderStatusBadge(doc.statusLabel, doc.statusTone)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2.5 text-[11px] gap-1"
                              onClick={() => navigate(doc.targetUrl)}
                            >
                              <Printer className="h-3 w-3" />
                              <span>Lihat / Cetak PDF</span>
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="md:hidden space-y-2">
                  {filteredDocs.slice(0, 20).map((doc) => (
                    <div
                      key={doc.uid}
                      className="p-3 rounded-lg border border-border/70 bg-background space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        {renderDocBadge(doc.docType)}
                        {renderStatusBadge(doc.statusLabel, doc.statusTone)}
                      </div>
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-xs text-foreground break-all">
                          {doc.code}
                        </p>
                        <p className="text-xs font-medium text-foreground truncate mt-0.5">
                          {doc.customerLabel}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {safeFormatDate(doc.date)}
                          {doc.ticketNumber ? ` • Tiket #${doc.ticketNumber}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-1.5 border-t border-border/60 gap-2">
                        <span className="font-mono font-bold text-sm text-primary">
                          {formatRupiah(doc.grandTotal)}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-[11px] gap-1 shrink-0"
                          onClick={() => navigate(doc.targetUrl)}
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>Lihat / PDF</span>
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
