import { useEffect, useMemo, useState } from "react";
import {
  DeliveryOrderSourceType,
  financeService,
  FinanceDeliveryOrder,
  FinanceDeliveryOrderItem,
  FinanceInvoice,
  FinanceProduct,
  FinanceQuotation,
  FinanceSettings,
  InvoiceTransactionType,
  getDocumentCategoryCode,
  getInvoiceTransactionType,
  resolveInvoiceDocumentCategory,
} from "@/services/financeService";
import { useAuth } from "@/contexts/AuthContext";
import { useRealtimeSync } from "@/contexts/RealtimeProvider";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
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
  Search,
  CheckCircle2,
  Printer,
  Save,
  Eye,
  FileText,
  Receipt,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import {
  PrintSuratJalanA4,
  printSuratJalanA4,
} from "@/components/finance/print/PrintSuratJalanA4";
import { safeFormatDatePrint } from "@/components/finance/print/printUtils";

interface SuratJalanFormWorkspaceProps {
  products: FinanceProduct[];
  quotations: FinanceQuotation[];
  financeSettings: FinanceSettings;
  initialSourceId?: string | null;
  onClearInitialSourceId?: () => void;
  onSaved?: (saved: FinanceDeliveryOrder) => void;
}

type SourceOption = {
  key: string;
  sourceType: DeliveryOrderSourceType;
  txCategory: InvoiceTransactionType;
  id: string;
  number: string;
  customerName: string;
  customerCompany?: string | null;
  customerAddress?: string | null;
  customerPhone?: string | null;
  date: string;
  itemCount: number;
  rawInvoice?: FinanceInvoice;
  rawQuotation?: FinanceQuotation;
};

export function SuratJalanFormWorkspace({
  products,
  quotations,
  financeSettings,
  initialSourceId,
  onClearInitialSourceId,
  onSaved,
}: SuratJalanFormWorkspaceProps) {
  const { user, profile } = useAuth();
  const [invoices, setInvoices] = useState<FinanceInvoice[]>([]);
  const [existingDeliveryOrders, setExistingDeliveryOrders] = useState<
    FinanceDeliveryOrder[]
  >([]);
  const [loadingSources, setLoadingSources] = useState(true);

  const [sourceFilter, setSourceFilter] = useState<
    "all" | DeliveryOrderSourceType
  >("all");
  const [sourceSearch, setSourceSearch] = useState("");
  const [selectedSource, setSelectedSource] = useState<SourceOption | null>(
    null
  );

  // Editable Surat Jalan fields
  const [existingSjId, setExistingSjId] = useState<string | undefined>(undefined);
  const [recipientName, setRecipientName] = useState("");
  const [recipientCompany, setRecipientCompany] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [deliveryDate, setDeliveryDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [courierName, setCourierName] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<FinanceDeliveryOrderItem[]>([]);

  const [saving, setSaving] = useState(false);
  const [previewDelivery, setPreviewDelivery] =
    useState<FinanceDeliveryOrder | null>(null);

  const loadSources = async () => {
    setLoadingSources(true);
    try {
      const [invs, dOrders] = await Promise.all([
        financeService.getInvoices(),
        financeService.getDeliveryOrders(),
      ]);
      setInvoices(invs.filter((i) => i.status !== "void"));
      setExistingDeliveryOrders(dOrders);
    } catch (err) {
      console.warn("Failed to load SJ source documents:", err);
    } finally {
      setLoadingSources(false);
    }
  };

  useEffect(() => {
    void loadSources();
  }, []);

  useRealtimeSync(
    ["finance_invoices", "finance_quotations", "finance_delivery_orders"],
    () => {
      void loadSources();
    }
  );

  const allSourceOptions = useMemo<SourceOption[]>(() => {
    const invOptions: SourceOption[] = invoices.map((inv) => {
      const docCat = resolveInvoiceDocumentCategory(inv);
      const txCategory = getInvoiceTransactionType(inv);
      return {
        key: `inv:${inv.id}`,
        sourceType: docCat === "invoice" ? "invoice" : "struk",
        txCategory,
        id: inv.id,
        number: inv.invoice_number,
        customerName: inv.customer_name,
        customerCompany: inv.customer_company,
        customerAddress: inv.customer_address,
        customerPhone: inv.customer_phone,
        date: inv.date || inv.created_at,
        itemCount: (inv.items || []).length,
        rawInvoice: inv,
      };
    });

    const quoteOptions: SourceOption[] = quotations
      .filter((q) => q.status !== "rejected" && q.status !== "expired")
      .map((q) => {
        const isSvc =
          q.quotation_type === "service" ||
          Boolean(q.ticket_id) ||
          /^ZS\/OFF-SVC/i.test(q.quotation_number || "");
        return {
          key: `quote:${q.id}`,
          sourceType: "quotation",
          txCategory: isSvc ? "jasa" : "penjualan",
          id: q.id,
          number: q.quotation_number,
          customerName: q.customer_name,
          customerCompany: q.customer_company,
          customerAddress: null,
          customerPhone: q.customer_phone,
          date: q.date || q.created_at,
          itemCount: (q.items || []).length,
          rawQuotation: q,
        };
      });

    return [...invOptions, ...quoteOptions];
  }, [invoices, quotations]);

  const filteredSources = useMemo(() => {
    const q = sourceSearch.trim().toLowerCase();
    return allSourceOptions.filter((opt) => {
      if (sourceFilter !== "all" && opt.sourceType !== sourceFilter) return false;
      if (!q) return true;
      return (
        opt.number.toLowerCase().includes(q) ||
        opt.customerName.toLowerCase().includes(q) ||
        (opt.customerCompany || "").toLowerCase().includes(q)
      );
    });
  }, [allSourceOptions, sourceFilter, sourceSearch]);

  const applySourceDocument = (opt: SourceOption) => {
    setSelectedSource(opt);

    const matchedExisting = existingDeliveryOrders.find(
      (d) =>
        (opt.rawInvoice && d.invoice_id === opt.rawInvoice.id) ||
        (opt.rawQuotation && d.quotation_id === opt.rawQuotation.id) ||
        d.source_number === opt.number
    );

    if (matchedExisting) {
      setExistingSjId(matchedExisting.id);
      setRecipientName(matchedExisting.recipient_name || opt.customerName);
      setRecipientCompany(
        matchedExisting.recipient_company || opt.customerCompany || ""
      );
      setDeliveryAddress(
        matchedExisting.delivery_address || opt.customerAddress || ""
      );
      setContactPerson(
        matchedExisting.contact_person || opt.customerName || ""
      );
      setContactPhone(
        matchedExisting.contact_phone || opt.customerPhone || ""
      );
      setDeliveryDate(
        (matchedExisting.delivery_date || new Date().toISOString()).slice(0, 10)
      );
      setCourierName(matchedExisting.courier_name || "");
      setNotes(matchedExisting.notes || "");
      setItems(matchedExisting.items || []);
      toast.info(
        `Surat Jalan ${matchedExisting.delivery_number} sudah ada dan dimuat untuk diedit.`
      );
      return;
    }

    setExistingSjId(undefined);
    setRecipientName(opt.customerName || "");
    setRecipientCompany(opt.customerCompany || "");
    setDeliveryAddress(opt.customerAddress || "");
    setContactPerson(opt.customerName || "");
    setContactPhone(opt.customerPhone || "");
    setDeliveryDate(new Date().toISOString().slice(0, 10));
    setCourierName("");
    setNotes("");

    if (opt.rawInvoice) {
      setItems(
        financeService.buildDefaultDeliveryItemsFromInvoice(
          opt.rawInvoice,
          products
        )
      );
    } else if (opt.rawQuotation) {
      setItems(
        financeService.buildDefaultDeliveryItemsFromQuotation(
          opt.rawQuotation,
          products
        )
      );
    } else {
      setItems([]);
    }
  };

  useEffect(() => {
    if (!initialSourceId || allSourceOptions.length === 0) return;
    const match = allSourceOptions.find(
      (o) => o.id === initialSourceId || o.number === initialSourceId
    );
    if (match) {
      applySourceDocument(match);
      onClearInitialSourceId?.();
    }
  }, [initialSourceId, allSourceOptions]);

  const updateItemField = (
    idx: number,
    field: keyof FinanceDeliveryOrderItem,
    value: string | number
  ) => {
    setItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it))
    );
  };

  const handleSave = async (autoPrint = false) => {
    if (!selectedSource) {
      toast.error(
        "Wajib memilih dokumen sumber (Struk / Invoice / Penawaran) terlebih dahulu!"
      );
      return;
    }
    if (!recipientName.trim()) {
      toast.error("Nama penerima / customer wajib diisi!");
      return;
    }
    if (items.length === 0) {
      toast.error("Daftar barang Surat Jalan tidak boleh kosong!");
      return;
    }

    setSaving(true);
    try {
      const authorName =
        profile?.full_name?.trim() ||
        profile?.username?.trim() ||
        user?.email?.split("@")[0] ||
        "Finance";

      const saved = await financeService.saveDeliveryOrder({
        id: existingSjId,
        delivery_category: selectedSource.txCategory,
        source_type: selectedSource.sourceType,
        invoice_id: selectedSource.rawInvoice?.id || null,
        invoice_number: selectedSource.rawInvoice?.invoice_number || null,
        quotation_id: selectedSource.rawQuotation?.id || null,
        quotation_number:
          selectedSource.rawQuotation?.quotation_number || null,
        source_number: selectedSource.number,
        delivery_date: deliveryDate
          ? new Date(`${deliveryDate}T09:00:00`).toISOString()
          : new Date().toISOString(),
        recipient_name: recipientName,
        recipient_company: recipientCompany || null,
        delivery_address: deliveryAddress || null,
        contact_person: contactPerson || recipientName,
        contact_phone: contactPhone || null,
        courier_name: courierName || null,
        notes: notes || null,
        items,
        created_by: user?.id || null,
        author_name: authorName,
      });

      setExistingSjId(saved.id);
      toast.success(`Surat Jalan ${saved.delivery_number} berhasil disimpan!`);
      onSaved?.(saved);
      void loadSources();
      setPreviewDelivery(saved);
      if (autoPrint) {
        setTimeout(() => {
          printSuratJalanA4(saved);
        }, 250);
      }
    } catch (err: any) {
      toast.error(err?.message || "Gagal menyimpan Surat Jalan");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* LEFT: Step 1 — Mandatory Source Document Picker (5 cols) */}
      <Card className="lg:col-span-5 border-border/80">
        <CardHeader className="p-4 pb-3 border-b bg-muted/20">
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <Truck className="h-4 w-4 text-blue-500" />
            <span>1. Pilih Sumber Transaksi / Dokumen Acuan *</span>
          </CardTitle>
          <p className="text-[11px] text-muted-foreground">
            Wajib memilih Struk (ZS/STR), Invoice (ZS/INV), atau Penawaran (ZS/OFF) sebagai acuan Surat Jalan.
          </p>
        </CardHeader>
        <CardContent className="p-4 space-y-3">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={sourceSearch}
              onChange={(e) => setSourceSearch(e.target.value)}
              placeholder="Cari ZS/STR, ZS/INV, ZS/OFF, atau nama pelanggan..."
              className="pl-8 h-9 text-xs"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "all", label: "Semua" },
                { id: "struk", label: "Struk (ZS/STR)" },
                { id: "invoice", label: "Invoice (ZS/INV)" },
                { id: "quotation", label: "Penawaran (ZS/OFF)" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSourceFilter(f.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                  sourceFilter === f.id
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-background text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="max-h-[420px] overflow-y-auto space-y-2 pr-1">
            {loadingSources ? (
              <div className="py-8 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
                <Loader2 className="h-5 w-5 animate-spin text-blue-500" />
                <span>Memuat daftar dokumen sumber...</span>
              </div>
            ) : filteredSources.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground border border-dashed rounded-lg">
                Tidak ada dokumen sumber yang cocok.
              </div>
            ) : (
              filteredSources.map((opt) => {
                const isSelected = selectedSource?.key === opt.key;
                const hasExistingSj = existingDeliveryOrders.some(
                  (d) =>
                    (opt.rawInvoice && d.invoice_id === opt.rawInvoice.id) ||
                    (opt.rawQuotation &&
                      d.quotation_id === opt.rawQuotation.id) ||
                    d.source_number === opt.number
                );
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => applySourceDocument(opt)}
                    className={`w-full text-left p-3 rounded-xl border transition-all space-y-1 ${
                      isSelected
                        ? "border-blue-500 bg-blue-500/10 ring-1 ring-blue-500/40"
                        : "border-border bg-card hover:border-blue-500/40 hover:bg-muted/30"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-mono font-bold text-xs text-foreground">
                        {opt.number}
                      </span>
                      <div className="flex items-center gap-1">
                        <Badge
                          variant="outline"
                          className={`text-[9.5px] px-1.5 py-0 ${
                            opt.sourceType === "invoice"
                              ? "border-primary/40 text-primary bg-primary/10"
                              : opt.sourceType === "struk"
                              ? "border-emerald-500/40 text-emerald-500 bg-emerald-500/10"
                              : "border-amber-500/40 text-amber-500 bg-amber-500/10"
                          }`}
                        >
                          {opt.sourceType === "invoice"
                            ? "Invoice A4"
                            : opt.sourceType === "struk"
                            ? "Struk A6"
                            : "Penawaran"}
                        </Badge>
                        {hasExistingSj && (
                          <Badge className="text-[9.5px] px-1.5 py-0 bg-blue-600/20 text-blue-400 border border-blue-500/30">
                            Ada SJ ✓
                          </Badge>
                        )}
                      </div>
                    </div>
                    <p className="text-xs font-semibold text-foreground truncate">
                      {opt.customerCompany
                        ? `${opt.customerCompany} (${opt.customerName})`
                        : opt.customerName}
                    </p>
                    <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
                      <span>{opt.itemCount} Item</span>
                      <span>
                        {safeFormatDatePrint(opt.date, "dd MMM yyyy")}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>

      {/* RIGHT: Step 2 — Auto-Populated & Editable Surat Jalan Form (7 cols) */}
      <Card className="lg:col-span-7 border-border/80">
        <CardHeader className="p-4 pb-3 border-b bg-muted/20 flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <FileText className="h-4 w-4 text-blue-500" />
              <span>2. Rincian &amp; Catatan Pengiriman Surat Jalan (A4)</span>
            </CardTitle>
            <p className="text-[11px] text-muted-foreground">
              Data barang otomatis terisi tanpa nominal harga. Anda bebas mengubah Qty serta menambahkan keterangan per baris maupun catatan kurir.
            </p>
          </div>
          {selectedSource && (
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <Badge
                variant="outline"
                className={`text-[10px] font-semibold ${
                  getDocumentCategoryCode(
                    selectedSource.number,
                    selectedSource.txCategory
                  ) === "SVC"
                    ? "border-blue-500/40 bg-blue-500/15 text-blue-400"
                    : "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                }`}
              >
                {getDocumentCategoryCode(
                  selectedSource.number,
                  selectedSource.txCategory
                ) === "SVC"
                  ? "ZS/SJ-SVC (Jasa/Servis)"
                  : "ZS/SJ-BRG (Barang)"}
              </Badge>
              <Badge className="bg-blue-600 text-white font-mono text-[10px]">
                Acuan: {selectedSource.number}
              </Badge>
            </div>
          )}
        </CardHeader>

        <CardContent className="p-4 space-y-4">
          {!selectedSource ? (
            <div className="py-16 text-center border border-dashed rounded-xl space-y-2 text-muted-foreground">
              <AlertCircle className="h-9 w-9 mx-auto text-blue-500/70" />
              <p className="text-sm font-semibold text-foreground">
                Belum Ada Dokumen Sumber Dipilih
              </p>
              <p className="text-xs max-w-sm mx-auto">
                Silakan pilih salah satu <strong>Struk (ZS/STR)</strong>,{" "}
                <strong>Invoice (ZS/INV)</strong>, atau{" "}
                <strong>Penawaran (ZS/OFF)</strong> di panel sebelah kiri untuk mengisi Surat Jalan otomatis.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">
                    Nama Penerima / Customer <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">
                    Nama Perusahaan / Instansi
                  </Label>
                  <Input
                    value={recipientCompany}
                    onChange={(e) => setRecipientCompany(e.target.value)}
                    placeholder="PT / CV / Dinas (opsional)"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Contact Person</Label>
                  <Input
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">No. HP / WA Tujuan</Label>
                  <Input
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Tanggal Pengiriman</Label>
                  <Input
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">
                    Pengirim / Kurir (Contoh: Kurir Grab)
                  </Label>
                  <Input
                    value={courierName}
                    onChange={(e) => setCourierName(e.target.value)}
                    placeholder="Diantar via Kurir Grab / Nama Kurir"
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold">Alamat Pengiriman</Label>
                <Textarea
                  rows={2}
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Alamat lengkap pengiriman..."
                  className="text-xs"
                />
              </div>

              {/* Editable Item Table (Qty + Keterangan / Serial Number per Item — NO PRICES) */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold block">
                  Daftar Barang / Unit Dikirim (Qty &amp; Keterangan Editable, Tanpa Harga)
                </Label>
                <div className="border rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/60 text-muted-foreground border-b">
                      <tr>
                        <th className="p-2 w-8 text-center">No</th>
                        <th className="p-2 w-24 text-left">Kode / SKU</th>
                        <th className="p-2 text-left">Nama Barang / Unit</th>
                        <th className="p-2 w-16 text-center">Qty</th>
                        <th className="p-2 w-20 text-center">Satuan</th>
                        <th className="p-2 w-56 text-left">
                          Keterangan / Catatan Tambahan &amp; S/N
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {items.map((item, idx) => (
                        <tr key={idx}>
                          <td className="p-1.5 text-center font-mono">
                            {idx + 1}
                          </td>
                          <td className="p-1.5">
                            <Input
                              value={item.sku || ""}
                              onChange={(e) =>
                                updateItemField(idx, "sku", e.target.value)
                              }
                              placeholder="SKU"
                              className="h-7 text-[11px] font-mono"
                            />
                          </td>
                          <td className="p-1.5 font-medium text-foreground">
                            {item.description}
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="number"
                              min={1}
                              value={item.quantity}
                              onChange={(e) =>
                                updateItemField(
                                  idx,
                                  "quantity",
                                  Math.max(1, Number(e.target.value) || 1)
                                )
                              }
                              className="h-7 text-[11px] text-center font-mono"
                            />
                          </td>
                          <td className="p-1.5">
                            <Input
                              value={item.unit || "Pcs"}
                              onChange={(e) =>
                                updateItemField(idx, "unit", e.target.value)
                              }
                              className="h-7 text-[11px] text-center"
                            />
                          </td>
                          <td className="p-1.5 space-y-1">
                            <Input
                              value={item.serial_number || ""}
                              onChange={(e) =>
                                updateItemField(
                                  idx,
                                  "serial_number",
                                  e.target.value
                                )
                              }
                              placeholder="Nomor Serial: SN-..."
                              className="h-7 text-[11px]"
                            />
                            <Input
                              value={item.notes || ""}
                              onChange={(e) =>
                                updateItemField(idx, "notes", e.target.value)
                              }
                              placeholder="Kelengkapan: Adaptor + Kabel Power, Garansi..."
                              className="h-7 text-[11px]"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold">
                  Catatan Tambahan Footer Surat Jalan
                </Label>
                <Textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Kondisi kelengkapan Adaptor + Kabel Power • Garansi Toko 1 Bulan • Diantar via Kurir Grab"
                  className="text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => handleSave(false)}
                  className="gap-1.5"
                >
                  <Save className="h-4 w-4" />
                  <span>Simpan &amp; Pratinjau (A4)</span>
                </Button>
                <Button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(true)}
                  className="bg-blue-600 hover:bg-blue-700 text-white gap-1.5 font-semibold"
                >
                  <Printer className="h-4 w-4" />
                  <span>
                    {saving
                      ? "Menyimpan..."
                      : "Simpan & Cetak Surat Jalan (A4)"}
                  </span>
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Preview & Print Dialog for Surat Jalan (A4) */}
      <Dialog
        open={!!previewDelivery}
        onOpenChange={(open) => !open && setPreviewDelivery(null)}
      >
        <DialogContent className="w-[96vw] max-w-4xl max-h-[94vh] flex flex-col p-0 overflow-hidden">
          <DialogHeader className="p-4 pr-10 border-b bg-muted/20 flex flex-row items-center justify-between gap-2">
            <div>
              <DialogTitle className="flex items-center gap-2 text-base font-bold">
                <Truck className="h-5 w-5 text-blue-500" />
                <span>Pratinjau Surat Jalan Resmi (Format A4)</span>
              </DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5 font-mono">
                {previewDelivery?.delivery_number} • Ref:{" "}
                {previewDelivery?.source_number ||
                  previewDelivery?.invoice_number}
              </p>
            </div>
            <Button
              size="sm"
              onClick={() =>
                previewDelivery && printSuratJalanA4(previewDelivery)
              }
              className="bg-blue-600 hover:bg-blue-700 text-white gap-1.5"
            >
              <Printer className="h-4 w-4" />
              <span>Cetak Surat Jalan (A4)</span>
            </Button>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-muted/30 flex justify-center">
            {previewDelivery && (
              <PrintSuratJalanA4
                deliveryOrder={previewDelivery}
                settings={financeSettings}
              />
            )}
          </div>
          <DialogFooter className="p-3 border-t bg-muted/20">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setPreviewDelivery(null)}
            >
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
