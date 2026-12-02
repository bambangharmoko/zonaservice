import { useState, useMemo, useEffect } from "react";
import { financeService, FinanceInvoice } from "@/services/financeService";
import { useAuth } from "@/contexts/AuthContext";
import { ReceiptPreviewDialog } from "@/components/finance/ReceiptPreviewDialog";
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
} from "lucide-react";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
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
  startDate?: string;
  endDate?: string;
  initialInvoiceId?: string | null;
  onClearInitialInvoiceId?: () => void;
}

function formatRupiah(val: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val || 0);
}

function getDateOnlyStr(isoOrDate?: string | null): string {
  if (!isoOrDate) return "";
  return isoOrDate.slice(0, 10);
}

export function InvoicesManagementTab({
  invoices,
  loading,
  onRefresh,
  searchQuery = "",
  statusFilter = "all",
  startDate = "",
  endDate = "",
  initialInvoiceId = null,
  onClearInitialInvoiceId,
}: InvoicesManagementTabProps) {
  const { user, hasRole } = useAuth();
  const isOwner = hasRole("owner");

  const [printedInvoice, setPrintedInvoice] = useState<FinanceInvoice | null>(null);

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

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      const matchSearch =
        !q ||
        inv.invoice_number.toLowerCase().includes(q) ||
        inv.customer_name.toLowerCase().includes(q) ||
        (inv.customer_phone || "").toLowerCase().includes(q) ||
        (inv.ticket_number || "").toLowerCase().includes(q) ||
        (inv.device_info || "").toLowerCase().includes(q) ||
        (inv.items || []).some((it) => it.product_name.toLowerCase().includes(q));

      const matchStatus =
        statusFilter === "all" ||
        (statusFilter === "paid" && inv.status === "paid") ||
        (statusFilter === "void" && inv.status === "void");

      const dateStr = getDateOnlyStr(inv.date || inv.created_at);
      const matchStart = !startDate || (dateStr && dateStr >= startDate);
      const matchEnd = !endDate || (dateStr && dateStr <= endDate);

      return matchSearch && matchStatus && matchStart && matchEnd;
    });
  }, [invoices, searchQuery, statusFilter, startDate, endDate]);

  const stats = useMemo(() => {
    const paidList = invoices.filter((i) => i.status === "paid");
    const voidList = invoices.filter((i) => i.status === "void");
    const totalPaidNominal = paidList.reduce((sum, i) => sum + (i.grand_total || 0), 0);
    return {
      total: invoices.length,
      paidCount: paidList.length,
      voidCount: voidList.length,
      totalPaidNominal,
    };
  }, [invoices]);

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

      {/* Table */}
      <Card className="border-border/60">
        <CardHeader className="py-3 px-4 border-b flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-semibold">
            Daftar Struk / Invoice Pembayaran ({filteredInvoices.length})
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
                  <th className="py-3 px-4">Nomor Invoice</th>
                  <th className="py-3 px-4">Tanggal & Waktu</th>
                  <th className="py-3 px-4">Pelanggan & Tiket Acuan</th>
                  <th className="py-3 px-4">Metode</th>
                  <th className="py-3 px-4 text-right">Total Nominal</th>
                  <th className="py-3 px-4 text-center">Status Pembayaran</th>
                  <th className="py-3 px-4 text-right">Akses Aksi</th>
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
                  filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-muted/20 transition-colors">
                      <td className="py-3 px-4 align-top">
                        <p className="font-mono font-bold text-emerald-500">
                          {inv.invoice_number}
                        </p>
                        {inv.ticket_number ? (
                          <Badge
                            variant="outline"
                            className="text-[9px] px-1.5 py-0 border-purple-500/40 text-purple-400 bg-purple-500/10 mt-1"
                          >
                            Tiket #{inv.ticket_number}
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="text-[9px] px-1.5 py-0 text-muted-foreground border-border mt-1"
                          >
                            Retail / Umum
                          </Badge>
                        )}
                      </td>
                      <td className="py-3 px-4 text-muted-foreground align-top whitespace-nowrap">
                        {format(parseISO(inv.date || inv.created_at), "dd MMM yyyy, HH:mm", {
                          locale: idLocale,
                        })}
                      </td>
                      <td className="py-3 px-4 align-top">
                        <p className="font-semibold text-foreground">{inv.customer_name}</p>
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
                      <td className="py-3 px-4 font-medium align-top">
                        {inv.payment_method}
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
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPrintedInvoice(inv)}
                            className="h-7 px-2 text-xs gap-1"
                            title="Lihat Struk, Simpan PDF A6 & Kirim WhatsApp"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>Struk / PDF</span>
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
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* SHARED A6 RECEIPT PREVIEW / DOWNLOAD PDF / WA + PHOTO MODAL */}
      <ReceiptPreviewDialog
        invoice={printedInvoice}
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
