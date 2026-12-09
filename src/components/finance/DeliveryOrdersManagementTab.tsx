import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  FinanceDeliveryOrder,
  FinanceInvoice,
  FinanceSettings,
  getDeliveryOrderTransactionType,
} from "@/services/financeService";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Truck,
  Printer,
  Edit,
  Plus,
  ExternalLink,
  MapPin,
  PackageCheck,
} from "lucide-react";
import {
  PrintSuratJalanA4,
  printSuratJalanA4,
} from "@/components/finance/print/PrintSuratJalanA4";
import { DeliveryOrderModal } from "@/components/finance/DeliveryOrderModal";
import { safeFormatDatePrint } from "@/components/finance/print/printUtils";

interface DeliveryOrdersManagementTabProps {
  deliveryOrders: FinanceDeliveryOrder[];
  invoices: FinanceInvoice[];
  financeSettings: FinanceSettings;
  loading: boolean;
  searchQuery?: string;
  startDate?: string;
  endDate?: string;
  onRefresh: () => Promise<void> | void;
}

export function DeliveryOrdersManagementTab({
  deliveryOrders,
  invoices,
  financeSettings,
  loading,
  searchQuery = "",
  startDate = "",
  endDate = "",
  onRefresh,
}: DeliveryOrdersManagementTabProps) {
  const [categoryFilter, setCategoryFilter] = useState<"all" | "jasa" | "penjualan">("all");
  const [previewTarget, setPreviewTarget] =
    useState<FinanceDeliveryOrder | null>(null);
  const [editTarget, setEditTarget] = useState<FinanceDeliveryOrder | null>(
    null
  );

  const filteredDeliveryOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deliveryOrders.filter((sj) => {
      const sjCat = getDeliveryOrderTransactionType(sj);
      if (categoryFilter !== "all" && sjCat !== categoryFilter) return false;

      const dateStr = (sj.delivery_date || sj.created_at || "").slice(0, 10);
      if (startDate && dateStr < startDate) return false;
      if (endDate && dateStr > endDate) return false;

      if (!q) return true;
      return (
        sj.delivery_number.toLowerCase().includes(q) ||
        (sj.source_number || "").toLowerCase().includes(q) ||
        (sj.invoice_number || "").toLowerCase().includes(q) ||
        (sj.quotation_number || "").toLowerCase().includes(q) ||
        sj.recipient_name.toLowerCase().includes(q) ||
        (sj.recipient_company || "").toLowerCase().includes(q) ||
        (sj.delivery_address || "").toLowerCase().includes(q) ||
        (sj.courier_name || "").toLowerCase().includes(q) ||
        (sj.items || []).some(
          (it) =>
            it.description.toLowerCase().includes(q) ||
            (it.sku || "").toLowerCase().includes(q) ||
            (it.serial_number || "").toLowerCase().includes(q)
        )
      );
    });
  }, [deliveryOrders, categoryFilter, searchQuery, startDate, endDate]);

  const linkedInvoiceForEdit: FinanceInvoice | null = useMemo(() => {
    if (!editTarget) return null;
    const found = invoices.find(
      (i) =>
        (editTarget.invoice_id && i.id === editTarget.invoice_id) ||
        (editTarget.invoice_number &&
          i.invoice_number === editTarget.invoice_number)
    );
    if (found) return found;
    return {
      id: editTarget.invoice_id || "manual-sj-ref",
      invoice_number:
        editTarget.source_number ||
        editTarget.invoice_number ||
        editTarget.quotation_number ||
        "-",
      date: editTarget.delivery_date,
      customer_name: editTarget.recipient_name,
      customer_company: editTarget.recipient_company,
      customer_phone: editTarget.contact_phone,
      customer_address: editTarget.delivery_address,
      subtotal: 0,
      discount_type: "fixed",
      discount_value: 0,
      total_discount: 0,
      total_hpp: 0,
      grand_total: 0,
      payment_method: "Tunai",
      amount_paid: 0,
      change_amount: 0,
      status: "paid",
      created_at: editTarget.created_at,
      updated_at: editTarget.updated_at,
      items: [],
    };
  }, [editTarget, invoices]);

  return (
    <div className="space-y-4">
      <Card className="border-border/60">
        <CardHeader className="py-3 px-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Truck className="h-4 w-4 text-blue-500" />
              <span>Daftar Surat Jalan / Delivery Order (A4) ({filteredDeliveryOrders.length})</span>
            </CardTitle>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Dokumen bukti serah terima barang/unit tanpa nominal harga (terhubung dengan Struk, Invoice, atau Penawaran).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-0.5 bg-muted rounded-lg border border-border">
              {(
                [
                  { id: "all", label: "Semua" },
                  { id: "jasa", label: "Jasa (-SVC)" },
                  { id: "penjualan", label: "Barang (-BRG)" },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    categoryFilter === cat.id
                      ? cat.id === "jasa"
                        ? "bg-blue-600 text-white font-semibold"
                        : cat.id === "penjualan"
                          ? "bg-emerald-600 text-white font-semibold"
                          : "bg-background text-foreground font-semibold shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <Button
              size="sm"
              asChild
              className="h-8 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white shrink-0"
            >
              <Link to="/dashboard/finance/pos?tab=surat_jalan">
                <Plus className="h-3.5 w-3.5" />
                <span>Buat Surat Jalan Baru</span>
              </Link>
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-muted/60 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border">
                <tr>
                  <th className="py-3 px-4">No. Surat Jalan</th>
                  <th className="py-3 px-4">Kategori (-SVC / -BRG)</th>
                  <th className="py-3 px-4">Dokumen Acuan</th>
                  <th className="py-3 px-4">Tujuan &amp; Alamat</th>
                  <th className="py-3 px-4">Barang / Qty</th>
                  <th className="py-3 px-4">Kurir / Catatan</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {loading ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-8 text-center text-muted-foreground"
                    >
                      Memuat daftar Surat Jalan...
                    </td>
                  </tr>
                ) : filteredDeliveryOrders.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-10 text-center text-muted-foreground space-y-2"
                    >
                      <p>Belum ada Surat Jalan yang tercatat.</p>
                      <Button size="sm" variant="outline" asChild className="text-xs">
                        <Link to="/dashboard/finance/pos?tab=surat_jalan">
                          + Buat Surat Jalan dari Struk / Invoice / Penawaran
                        </Link>
                      </Button>
                    </td>
                  </tr>
                ) : (
                  filteredDeliveryOrders.map((sj) => {
                    const sjCat = getDeliveryOrderTransactionType(sj);
                    const refNo =
                      sj.source_number ||
                      sj.invoice_number ||
                      sj.quotation_number ||
                      "-";
                    const totalQty = (sj.items || []).reduce(
                      (s, it) => s + (Number(it.quantity) || 0),
                      0
                    );
                    return (
                      <tr
                        key={sj.id}
                        className="hover:bg-muted/20 transition-colors"
                      >
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <p className="font-mono font-bold text-blue-500">
                            {sj.delivery_number}
                          </p>
                          <p className="text-[10.5px] text-muted-foreground mt-0.5">
                            {safeFormatDatePrint(sj.delivery_date, "dd MMM yyyy")}
                          </p>
                        </td>

                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          {sjCat === "jasa" ? (
                            <Badge
                              variant="outline"
                              className="text-[10px] px-2 py-0.5 border-blue-500/40 bg-blue-500/15 text-blue-500 font-semibold"
                            >
                              Jasa / Servis
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-[10px] px-2 py-0.5 border-emerald-500/40 bg-emerald-500/15 text-emerald-500 font-semibold"
                            >
                              Penjualan Barang
                            </Badge>
                          )}
                        </td>

                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <Badge
                              variant="outline"
                              className="text-[10px] font-mono border-border"
                            >
                              {refNo}
                            </Badge>
                            <span className="text-[10px] text-muted-foreground capitalize">
                              Sumber:{" "}
                              {sj.source_type === "quotation"
                                ? "Penawaran (A4)"
                                : sj.source_type === "struk"
                                ? "Struk (A6)"
                                : "Invoice (A4)"}
                            </span>
                          </div>
                        </td>

                        <td className="py-3 px-4 align-top">
                          <p className="font-semibold text-foreground">
                            {sj.recipient_company
                              ? `${sj.recipient_company} (${sj.recipient_name})`
                              : sj.recipient_name}
                          </p>
                          {sj.delivery_address && (
                            <p className="text-[10.5px] text-muted-foreground flex items-start gap-1 mt-0.5 max-w-[240px]">
                              <MapPin className="h-3 w-3 shrink-0 mt-0.5" />
                              <span className="line-clamp-2">
                                {sj.delivery_address}
                              </span>
                            </p>
                          )}
                          {sj.contact_phone && (
                            <p className="text-[10px] text-muted-foreground mt-0.5">
                              CP: {sj.contact_person || sj.recipient_name} ({sj.contact_phone})
                            </p>
                          )}
                        </td>

                        <td className="py-3 px-4 align-top">
                          <div className="flex items-center gap-1.5 font-medium text-foreground">
                            <PackageCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                            <span>
                              {(sj.items || []).length} Item ({totalQty} Qty)
                            </span>
                          </div>
                          <p className="text-[10.5px] text-muted-foreground line-clamp-2 max-w-[220px] mt-0.5">
                            {(sj.items || [])
                              .map((it) => `${it.description} (${it.quantity} ${it.unit || "Pcs"})`)
                              .join(", ")}
                          </p>
                        </td>

                        <td className="py-3 px-4 align-top">
                          <p className="font-medium text-foreground">
                            {sj.courier_name?.trim() || "Tim Zona Service"}
                          </p>
                          {sj.notes && (
                            <p className="text-[10.5px] text-muted-foreground italic line-clamp-2 max-w-[200px] mt-0.5">
                              "{sj.notes}"
                            </p>
                          )}
                        </td>

                        <td className="py-3 px-4 text-right align-top">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            <Button
                              size="sm"
                              onClick={() => setPreviewTarget(sj)}
                              className="h-7 px-2.5 text-xs gap-1 bg-blue-600 hover:bg-blue-700 text-white"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              <span>Cetak Surat Jalan (A4)</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setEditTarget(sj)}
                              className="h-7 px-2 text-xs gap-1"
                              title="Edit Qty & Keterangan Surat Jalan"
                            >
                              <Edit className="h-3.5 w-3.5" />
                              <span>Edit</span>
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

      {/* Preview & Print Dialog (Surat Jalan A4) */}
      <Dialog
        open={!!previewTarget}
        onOpenChange={(open) => !open && setPreviewTarget(null)}
      >
        <DialogContent className="w-[96vw] max-w-4xl max-h-[94vh] flex flex-col p-0 overflow-hidden">
          <DialogHeader className="p-4 pr-10 border-b bg-muted/20 flex flex-row items-center justify-between gap-2">
            <div>
              <DialogTitle className="flex items-center gap-2 text-base font-bold">
                <Truck className="h-5 w-5 text-blue-500" />
                <span>Pratinjau Surat Jalan Resmi (Format A4)</span>
              </DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5 font-mono">
                {previewTarget?.delivery_number} • Acuan:{" "}
                {previewTarget?.source_number || previewTarget?.invoice_number}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const t = previewTarget;
                  setPreviewTarget(null);
                  if (t) setEditTarget(t);
                }}
                className="h-8 text-xs gap-1"
              >
                <Edit className="h-3.5 w-3.5" /> Edit Catatan
              </Button>
              <Button
                size="sm"
                onClick={() => previewTarget && printSuratJalanA4(previewTarget)}
                className="h-8 text-xs gap-1 bg-blue-600 hover:bg-blue-700 text-white font-semibold"
              >
                <Printer className="h-3.5 w-3.5" /> Cetak Surat Jalan (A4)
              </Button>
            </div>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-muted/30 flex justify-center">
            {previewTarget && (
              <PrintSuratJalanA4
                deliveryOrder={previewTarget}
                settings={financeSettings}
              />
            )}
          </div>
          <DialogFooter className="p-3 border-t bg-muted/20">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setPreviewTarget(null)}
            >
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Delivery Order Modal */}
      <DeliveryOrderModal
        open={!!editTarget}
        onOpenChange={(open) => !open && setEditTarget(null)}
        invoice={linkedInvoiceForEdit}
        existingDeliveryOrder={editTarget}
        onSaved={(saved, autoPrint) => {
          setEditTarget(null);
          void onRefresh();
          setPreviewTarget(saved);
          if (autoPrint) {
            setTimeout(() => {
              printSuratJalanA4(saved);
            }, 250);
          }
        }}
      />
    </div>
  );
}
