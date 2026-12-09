import { useEffect, useState } from "react";
import {
  financeService,
  FinanceDeliveryOrder,
  FinanceDeliveryOrderItem,
  FinanceInvoice,
  getInvoiceTransactionType,
  resolveInvoiceDocumentCategory,
} from "@/services/financeService";
import { useAuth } from "@/contexts/AuthContext";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Truck, Printer, Save, Loader2 } from "lucide-react";
import { toast } from "sonner";

interface DeliveryOrderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: FinanceInvoice | null;
  existingDeliveryOrder?: FinanceDeliveryOrder | null;
  onSaved: (saved: FinanceDeliveryOrder, autoPrint?: boolean) => void;
}

export function DeliveryOrderModal({
  open,
  onOpenChange,
  invoice,
  existingDeliveryOrder,
  onSaved,
}: DeliveryOrderModalProps) {
  const { user, profile } = useAuth();
  const [recipientName, setRecipientName] = useState("");
  const [recipientCompany, setRecipientCompany] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [courierName, setCourierName] = useState("");
  const [deliveryDate, setDeliveryDate] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<FinanceDeliveryOrderItem[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !invoice) return;

    let active = true;
    (async () => {
      if (existingDeliveryOrder) {
        setRecipientName(existingDeliveryOrder.recipient_name || "");
        setRecipientCompany(existingDeliveryOrder.recipient_company || "");
        setDeliveryAddress(existingDeliveryOrder.delivery_address || "");
        setContactPerson(existingDeliveryOrder.contact_person || "");
        setContactPhone(existingDeliveryOrder.contact_phone || "");
        setCourierName(existingDeliveryOrder.courier_name || "");
        setDeliveryDate(
          (existingDeliveryOrder.delivery_date || new Date().toISOString()).slice(0, 10)
        );
        setNotes(existingDeliveryOrder.notes || "");
        setItems(existingDeliveryOrder.items || []);
        return;
      }

      setRecipientName(invoice.customer_name || "");
      setRecipientCompany(invoice.customer_company || "");
      setDeliveryAddress(invoice.customer_address || "");
      setContactPerson(invoice.customer_name || "");
      setContactPhone(invoice.customer_phone || "");
      setCourierName("");
      setDeliveryDate(new Date().toISOString().slice(0, 10));
      setNotes("");

      const productsPool = await financeService.getProducts().catch(() => []);
      if (!active) return;
      setItems(
        financeService.buildDefaultDeliveryItemsFromInvoice(invoice, productsPool)
      );
    })();

    return () => {
      active = false;
    };
  }, [open, invoice, existingDeliveryOrder]);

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
    if (!invoice) return;
    if (!recipientName.trim()) {
      toast.error("Nama penerima / customer wajib diisi!");
      return;
    }

    setSaving(true);
    try {
      const authorName =
        profile?.full_name?.trim() ||
        profile?.username?.trim() ||
        user?.email?.split("@")[0] ||
        "Finance";

      const docCat = resolveInvoiceDocumentCategory(invoice);
      const txType = getInvoiceTransactionType(invoice);

      const saved = await financeService.saveDeliveryOrder({
        id: existingDeliveryOrder?.id,
        delivery_category: txType,
        source_type: docCat === "invoice" ? "invoice" : "struk",
        invoice_id: invoice.id,
        invoice_number: invoice.invoice_number,
        quotation_id: invoice.quotation_id || null,
        quotation_number: invoice.quotation_number || null,
        source_number: invoice.invoice_number,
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

      toast.success(
        `Surat Jalan ${saved.delivery_number} berhasil disimpan!`
      );
      onSaved(saved, autoPrint);
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || "Gagal menyimpan Surat Jalan");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="w-[96vw] max-w-3xl max-h-[90vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="p-4 border-b bg-muted/20">
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <Truck className="h-5 w-5 text-blue-500" />
            <span>
              {existingDeliveryOrder
                ? `Edit Surat Jalan (${existingDeliveryOrder.delivery_number})`
                : "Buat Surat Jalan / Delivery Order (A4)"}
            </span>
          </DialogTitle>
          {invoice && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
              <Badge variant="outline" className="font-mono text-[10px]">
                Ref. Invoice: {invoice.invoice_number}
              </Badge>
              <span>• Harga &amp; nominal otomatis disembunyikan pada cetakan Surat Jalan.</span>
            </div>
          )}
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">
                Nama Customer / Penerima <span className="text-rose-500">*</span>
              </Label>
              <Input
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="Nama penerima / PIC"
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
                placeholder="Nama kontak di lokasi tujuan"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">No. HP / Telepon</Label>
              <Input
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="08..."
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
              <Label className="text-xs font-semibold">Pengirim / Kurir</Label>
              <Input
                value={courierName}
                onChange={(e) => setCourierName(e.target.value)}
                placeholder="Nama kurir / tim pengantar"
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
              placeholder="Alamat lengkap instansi / lokasi pengiriman..."
              className="text-xs"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-semibold block">
              Daftar Barang / Unit yang Dikirim (Tanpa Harga)
            </Label>
            <div className="border rounded-lg overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/60 text-muted-foreground border-b">
                  <tr>
                    <th className="p-2 text-center w-8">No</th>
                    <th className="p-2 text-left w-24">Kode / SKU</th>
                    <th className="p-2 text-left">Nama Barang / Unit</th>
                    <th className="p-2 text-center w-16">Qty</th>
                    <th className="p-2 text-center w-20">Satuan</th>
                    <th className="p-2 text-left w-44">Keterangan / Serial No.</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {items.map((item, idx) => (
                    <tr key={idx}>
                      <td className="p-1.5 text-center font-mono">{idx + 1}</td>
                      <td className="p-1.5">
                        <Input
                          value={item.sku || ""}
                          onChange={(e) => updateItemField(idx, "sku", e.target.value)}
                          className="h-7 text-[11px] font-mono"
                          placeholder="SKU"
                        />
                      </td>
                      <td className="p-1.5">
                        <Input
                          value={item.description}
                          onChange={(e) =>
                            updateItemField(idx, "description", e.target.value)
                          }
                          className="h-7 text-[11px]"
                        />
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
                          onChange={(e) => updateItemField(idx, "unit", e.target.value)}
                          className="h-7 text-[11px] text-center"
                        />
                      </td>
                      <td className="p-1.5">
                        <Input
                          value={item.serial_number || ""}
                          onChange={(e) =>
                            updateItemField(idx, "serial_number", e.target.value)
                          }
                          placeholder="S/N atau Keterangan"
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
            <Label className="text-xs font-semibold">Catatan Pengiriman (Opsional)</Label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Misal: Unit dikemas dalam kardus + charger original"
              className="h-8 text-xs"
            />
          </div>
        </div>

        <DialogFooter className="p-3 border-t bg-muted/20 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={() => handleSave(false)}
            className="gap-1.5"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>Simpan Surat Jalan</span>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={saving}
            onClick={() => handleSave(true)}
            className="bg-blue-600 hover:bg-blue-700 text-white gap-1.5"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
            <span>Simpan &amp; Cetak Surat Jalan (A4)</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
