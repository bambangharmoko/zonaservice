import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  financeService,
  FinanceDeliveryOrder,
  FinanceInvoice,
  FinanceSettings,
  resolveInvoiceDocumentCategory,
} from "@/services/financeService";
import { useAuth } from "@/contexts/AuthContext";
import { useRealtimeSync } from "@/contexts/RealtimeProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Printer,
  Info,
  MessageCircle,
  FileDown,
  Image as ImageIcon,
  Loader2,
  ExternalLink,
  FileText,
  Truck,
  Receipt,
  PlusCircle,
  Edit,
} from "lucide-react";
import { toast } from "sonner";
import {
  generateReceiptPngBlob,
  generateReceiptA6PdfBlob,
  downloadBlob,
  formatWhatsAppReceiptText,
} from "@/utils/receiptGenerator";
import { PrintStrukA6, printStrukA6 } from "@/components/finance/print/PrintStrukA6";
import { PrintInvoiceA4, printInvoiceA4 } from "@/components/finance/print/PrintInvoiceA4";
import {
  PrintSuratJalanA4,
  printSuratJalanA4,
} from "@/components/finance/print/PrintSuratJalanA4";
import { DeliveryOrderModal } from "@/components/finance/DeliveryOrderModal";
import { sanitizePrintFilename } from "@/components/finance/print/printUtils";

export type InvoicePrintDocMode = "struk_a6" | "invoice_a4" | "surat_jalan_a4";

export { PrintStrukA6 as ReceiptDocumentViewA6 };

interface ReceiptPreviewDialogProps {
  invoice: FinanceInvoice | null;
  onClose: () => void;
  showManagementLink?: boolean;
  initialDocMode?: InvoicePrintDocMode;
  financeSettings?: FinanceSettings;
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

export function ReceiptPreviewDialog({
  invoice,
  onClose,
  showManagementLink = false,
  initialDocMode = "struk_a6",
  financeSettings,
}: ReceiptPreviewDialogProps) {
  const { user, profile } = useAuth();
  const printAreaRef = useRef<HTMLDivElement>(null);

  const [docMode, setDocMode] = useState<InvoicePrintDocMode>(initialDocMode);
  const [settings, setSettings] = useState<FinanceSettings>(
    financeSettings || DEFAULT_SETTINGS
  );
  const [deliveryOrder, setDeliveryOrder] =
    useState<FinanceDeliveryOrder | null>(null);
  const [loadingDelivery, setLoadingDelivery] = useState(false);
  const [deliveryModalOpen, setDeliveryModalOpen] = useState(false);
  const [exportingType, setExportingType] = useState<
    "pdf" | "photo" | "whatsapp" | null
  >(null);

  const activeUsername =
    profile?.username?.trim() ||
    profile?.full_name?.trim() ||
    user?.email?.split("@")[0] ||
    "Petugas";

  const effectiveInvoice: FinanceInvoice | null = invoice
    ? {
        ...invoice,
        author_name: invoice.author_name || activeUsername,
      }
    : null;

  const docCategory = effectiveInvoice
    ? resolveInvoiceDocumentCategory(effectiveInvoice)
    : initialDocMode === "invoice_a4"
      ? "invoice"
      : "struk";

  useEffect(() => {
    if (!invoice) {
      setDocMode(initialDocMode);
      return;
    }
    const cat = resolveInvoiceDocumentCategory(invoice);
    if (initialDocMode === "surat_jalan_a4") {
      setDocMode("surat_jalan_a4");
    } else {
      setDocMode(cat === "invoice" ? "invoice_a4" : "struk_a6");
    }
  }, [initialDocMode, invoice?.id]);

  useEffect(() => {
    if (financeSettings) {
      setSettings(financeSettings);
      return;
    }
    if (!invoice) return;
    financeService
      .getFinanceSettings()
      .then(setSettings)
      .catch(() => {});
  }, [financeSettings, invoice]);

  const loadDeliveryOrder = async (inv: FinanceInvoice | null) => {
    if (!inv) {
      setDeliveryOrder(null);
      return;
    }
    setLoadingDelivery(true);
    try {
      const existing = await financeService.getDeliveryOrderByInvoice({
        invoiceId: inv.id,
        invoiceNumber: inv.invoice_number,
      });
      setDeliveryOrder(existing);
    } catch {
      setDeliveryOrder(null);
    } finally {
      setLoadingDelivery(false);
    }
  };

  useEffect(() => {
    void loadDeliveryOrder(invoice);
  }, [invoice?.id, invoice?.invoice_number]);

  useRealtimeSync(
    ["finance_delivery_orders", "finance_settings"],
    () => {
      if (invoice) {
        void loadDeliveryOrder(invoice);
      }
    },
    { enabled: Boolean(invoice) }
  );

  // Direct download A6 PDF (multi-page supported)
  const handleDownloadA6Pdf = async () => {
    if (!effectiveInvoice) return;
    setExportingType("pdf");
    try {
      const pdfBlob = await generateReceiptA6PdfBlob(
        effectiveInvoice,
        printAreaRef.current
      );
      downloadBlob(
        pdfBlob,
        `Struk-${sanitizePrintFilename(effectiveInvoice.invoice_number)}-A6.pdf`
      );
      toast.success("PDF Struk ukuran A6 (105×148mm) berhasil diunduh!");
    } catch (err) {
      console.error("Failed to generate A6 PDF:", err);
      toast.error("Gagal membuat PDF ukuran A6. Silakan coba lagi.");
    } finally {
      setExportingType(null);
    }
  };

  // Direct download PNG Receipt Photo
  const handleDownloadReceiptPhoto = async () => {
    if (!effectiveInvoice) return;
    setExportingType("photo");
    try {
      const pngBlob = await generateReceiptPngBlob(
        effectiveInvoice,
        printAreaRef.current
      );
      downloadBlob(
        pngBlob,
        `Struk-${sanitizePrintFilename(effectiveInvoice.invoice_number)}.png`
      );
      toast.success("Foto struk berhasil diunduh!");
    } catch (err) {
      console.error("Failed to generate receipt photo:", err);
      toast.error("Gagal membuat gambar struk.");
    } finally {
      setExportingType(null);
    }
  };

  // WhatsApp receipt share WITH receipt photo attachment
  const sendInvoiceWhatsApp = async () => {
    if (!effectiveInvoice) return;
    setExportingType("whatsapp");
    try {
      const pngBlob = await generateReceiptPngBlob(
        effectiveInvoice,
        printAreaRef.current
      );
      const waText = formatWhatsAppReceiptText(effectiveInvoice);
      const fileName = `Struk-${sanitizePrintFilename(
        effectiveInvoice.invoice_number
      )}.png`;
      const receiptFile = new File([pngBlob], fileName, { type: "image/png" });

      const cleanPhone = (effectiveInvoice.customer_phone || "").replace(/\D/g, "");
      const formattedPhone = cleanPhone.startsWith("0")
        ? `62${cleanPhone.slice(1)}`
        : cleanPhone;

      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [receiptFile] })
      ) {
        try {
          await navigator.clipboard?.writeText(waText);
        } catch {}

        try {
          await navigator.share({
            files: [receiptFile],
            title: `Struk Nota ${effectiveInvoice.invoice_number}`,
            text: waText,
          });
          toast.success("Foto struk & detail transaksi siap dikirim via WhatsApp!");
          return;
        } catch (shareErr: any) {
          if (shareErr?.name === "AbortError") {
            return;
          }
        }
      }

      downloadBlob(pngBlob, fileName);

      let copiedImage = false;
      try {
        if (navigator.clipboard && typeof ClipboardItem !== "undefined") {
          await navigator.clipboard.write([
            new ClipboardItem({ "image/png": pngBlob }),
          ]);
          copiedImage = true;
        }
      } catch {}

      const encodedMsg = encodeURIComponent(waText);
      const waUrl = formattedPhone
        ? `https://wa.me/${formattedPhone}?text=${encodedMsg}`
        : `https://wa.me/?text=${encodedMsg}`;

      window.open(waUrl, "_blank");

      toast.success(
        copiedImage
          ? "Foto struk diunduh & disalin ke clipboard! Tekan Ctrl+V di chat WhatsApp."
          : "Foto struk otomatis diunduh! Silakan lampirkan foto struk tersebut ke chat WhatsApp pelanggan."
      );
    } catch (err) {
      console.error("Failed to share receipt via WhatsApp:", err);
      toast.error("Gagal menyiapkan foto struk untuk WhatsApp.");
    } finally {
      setExportingType(null);
    }
  };

  const isWideA4 = docMode === "invoice_a4" || docMode === "surat_jalan_a4";

  return (
    <>
      <Dialog
        open={!!effectiveInvoice}
        onOpenChange={(open) => !open && onClose()}
      >
        <DialogContent
          className={`w-[96vw] ${
            isWideA4 ? "max-w-4xl" : "max-w-xl"
          } max-h-[94vh] flex flex-col p-0 overflow-hidden bg-background transition-all`}
        >
          <DialogHeader className="p-3.5 sm:p-4 pr-10 border-b bg-muted/20 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <DialogTitle className="flex items-center gap-2 text-base font-bold">
                  {docMode === "struk_a6" ? (
                    <Receipt className="h-5 w-5 text-emerald-500 shrink-0" />
                  ) : docMode === "invoice_a4" ? (
                    <FileText className="h-5 w-5 text-primary shrink-0" />
                  ) : (
                    <Truck className="h-5 w-5 text-blue-500 shrink-0" />
                  )}
                  <span>
                    {docMode === "struk_a6"
                      ? "Cetak Struk Nota Biasa (Kertas A6)"
                      : docMode === "invoice_a4"
                      ? "Cetak Invoice Resmi (Kertas A4)"
                      : "Cetak Surat Jalan / Delivery Order (Kertas A4)"}
                  </span>
                </DialogTitle>
                <div className="flex flex-wrap items-center gap-2 mt-1">
                  <Badge
                    variant="outline"
                    className={`text-[10px] ${
                      docMode === "struk_a6"
                        ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/30"
                        : docMode === "invoice_a4"
                        ? "bg-primary/10 text-primary border-primary/30"
                        : "bg-blue-500/10 text-blue-500 border-blue-500/30"
                    }`}
                  >
                    {docMode === "struk_a6"
                      ? "Ukuran A6 Portrait • Tanpa TTD"
                      : docMode === "invoice_a4"
                      ? "Ukuran A4 Portrait • Bank Mandiri & 2 Slot TTD"
                      : "Ukuran A4 Portrait • Tanpa Harga & 3 Slot TTD"}
                  </Badge>
                  <span className="text-xs font-mono text-muted-foreground font-semibold">
                    {effectiveInvoice?.invoice_number}
                  </span>
                </div>
              </div>
            </div>

            {/* Exclusive Mode Switcher: Struk (A6) or Invoice (A4) + optional Surat Jalan (A4) */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-muted rounded-lg border border-border">
              {docCategory === "struk" ? (
                <button
                  type="button"
                  onClick={() => setDocMode("struk_a6")}
                  className={`py-1.5 px-2 rounded-md text-xs font-medium transition-all flex items-center justify-center gap-1.5 ${
                    docMode === "struk_a6"
                      ? "bg-emerald-600 text-white shadow-sm font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Printer className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Struk (A6)</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setDocMode("invoice_a4")}
                  className={`py-1.5 px-2 rounded-md text-xs font-medium transition-all flex items-center justify-center gap-1.5 ${
                    docMode === "invoice_a4"
                      ? "bg-primary text-primary-foreground shadow-sm font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Invoice Resmi (A4)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setDocMode("surat_jalan_a4")}
                className={`py-1.5 px-2 rounded-md text-xs font-medium transition-all flex items-center justify-center gap-1.5 ${
                  docMode === "surat_jalan_a4"
                    ? "bg-blue-600 text-white shadow-sm font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Truck className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  Surat Jalan {deliveryOrder ? "✓" : "(A4)"}
                </span>
              </button>
            </div>
          </DialogHeader>

          {docMode === "struk_a6" && (
            <div className="px-3.5 py-2 bg-blue-500/10 border-b border-blue-500/20 text-[11px] text-blue-600 dark:text-blue-300 flex items-start gap-2">
              <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                Struk Nota Biasa (A6) otomatis terbagi multi-halaman (1/2, 2/2) jika item banyak dan tanpa slot tanda tangan.
              </span>
            </div>
          )}

          {/* Document Preview Viewport */}
          <div className="flex-1 overflow-auto p-3 sm:p-6 bg-muted/30 flex justify-center">
            {effectiveInvoice && docMode === "struk_a6" && (
              <div ref={printAreaRef} className="w-full flex justify-center h-fit">
                <PrintStrukA6 invoice={effectiveInvoice} />
              </div>
            )}

            {effectiveInvoice && docMode === "invoice_a4" && (
              <div className="w-full h-fit">
                <PrintInvoiceA4 invoice={effectiveInvoice} settings={settings} />
              </div>
            )}

            {effectiveInvoice && docMode === "surat_jalan_a4" && (
              <div className="w-full h-fit">
                {loadingDelivery ? (
                  <div className="py-12 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
                    <Loader2 className="h-6 w-6 animate-spin text-blue-500" />
                    <span>Memuat data Surat Jalan...</span>
                  </div>
                ) : deliveryOrder ? (
                  <PrintSuratJalanA4
                    deliveryOrder={deliveryOrder}
                    settings={settings}
                  />
                ) : (
                  <div className="max-w-md mx-auto my-8 p-6 rounded-xl border border-dashed border-blue-500/40 bg-card text-center space-y-3">
                    <Truck className="h-10 w-10 mx-auto text-blue-500 opacity-80" />
                    <div>
                      <h3 className="font-bold text-sm text-foreground">
                        Surat Jalan Belum Dibuat untuk Invoice Ini
                      </h3>
                      <p className="text-xs text-muted-foreground mt-1">
                        Buat Surat Jalan (Delivery Order A4) dengan menarik daftar barang otomatis dari Invoice{" "}
                        <span className="font-mono font-semibold text-foreground">
                          {effectiveInvoice.invoice_number}
                        </span>{" "}
                        tanpa menampilkan nominal harga.
                      </p>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => setDeliveryModalOpen(true)}
                      className="bg-blue-600 hover:bg-blue-700 text-white gap-1.5"
                    >
                      <PlusCircle className="h-4 w-4" />
                      <span>Tambah / Buat Surat Jalan (A4)</span>
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dynamic Footer Actions per Selected Document */}
          <DialogFooter className="p-3 border-t bg-muted/20 flex-col gap-2 sm:gap-2">
            {docMode === "struk_a6" && (
              <div className="space-y-2 w-full">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={exportingType !== null}
                    onClick={handleDownloadA6Pdf}
                    className="h-9 text-xs gap-1.5 border-blue-500/40 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10"
                  >
                    {exportingType === "pdf" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    ) : (
                      <FileDown className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">Simpan PDF A6</span>
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={exportingType !== null}
                    onClick={handleDownloadReceiptPhoto}
                    className="h-9 text-xs gap-1.5 border-purple-500/40 text-purple-600 dark:text-purple-400 hover:bg-purple-500/10"
                  >
                    {exportingType === "photo" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    ) : (
                      <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">Foto Struk</span>
                  </Button>

                  <Button
                    size="sm"
                    disabled={exportingType !== null}
                    onClick={sendInvoiceWhatsApp}
                    className="h-9 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                  >
                    {exportingType === "whatsapp" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    ) : (
                      <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">WA + Foto</span>
                  </Button>

                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={exportingType !== null}
                    onClick={() => effectiveInvoice && printStrukA6(effectiveInvoice)}
                    className="h-9 text-xs gap-1.5 font-semibold"
                  >
                    <Printer className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Cetak Struk (A6)</span>
                  </Button>
                </div>

                {deliveryOrder && (
                  <Button
                    size="sm"
                    onClick={() => setDocMode("surat_jalan_a4")}
                    className="w-full h-9 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                  >
                    <Truck className="h-3.5 w-3.5" />
                    <span>Cetak Surat Jalan Terkait ({deliveryOrder.delivery_number})</span>
                  </Button>
                )}
              </div>
            )}

            {docMode === "invoice_a4" && effectiveInvoice && (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <Button
                  size="sm"
                  variant={deliveryOrder ? "default" : "outline"}
                  onClick={() => {
                    if (deliveryOrder) setDocMode("surat_jalan_a4");
                    else setDeliveryModalOpen(true);
                  }}
                  className={`h-9 text-xs gap-1.5 ${
                    deliveryOrder
                      ? "bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                      : "border-blue-500/40 text-blue-500 hover:bg-blue-500/10"
                  }`}
                >
                  <Truck className="h-3.5 w-3.5" />
                  <span>
                    {deliveryOrder
                      ? `Cetak Surat Jalan Terkait (${deliveryOrder.delivery_number})`
                      : "Tambah / Cetak Surat Jalan (A4)"}
                  </span>
                </Button>

                <Button
                  size="sm"
                  onClick={() => printInvoiceA4(effectiveInvoice)}
                  className="h-9 text-xs gap-1.5 gradient-primary font-semibold"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Cetak / Simpan PDF (A4)</span>
                </Button>
              </div>
            )}

            {docMode === "surat_jalan_a4" && effectiveInvoice && (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDeliveryModalOpen(true)}
                  className="h-9 text-xs gap-1.5"
                >
                  {deliveryOrder ? (
                    <>
                      <Edit className="h-3.5 w-3.5" />
                      <span>Edit Data Surat Jalan</span>
                    </>
                  ) : (
                    <>
                      <PlusCircle className="h-3.5 w-3.5" />
                      <span>Buat Surat Jalan</span>
                    </>
                  )}
                </Button>

                {deliveryOrder && (
                  <Button
                    size="sm"
                    onClick={() => printSuratJalanA4(deliveryOrder)}
                    className="h-9 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Cetak / Simpan PDF (A4)</span>
                  </Button>
                )}
              </div>
            )}

            <div className="flex items-center gap-2 w-full">
              {showManagementLink && (
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="flex-1 h-8 text-xs gap-1.5"
                >
                  <Link
                    to={`/dashboard/finance/documents?tab=${
                      docCategory === "invoice" ? "invoice" : "struk"
                    }`}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Lihat di Kelola Dokumen</span>
                  </Link>
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                className={`${
                  showManagementLink ? "flex-1" : "w-full"
                } h-8 text-xs text-muted-foreground`}
                onClick={onClose}
              >
                Tutup
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DeliveryOrderModal
        open={deliveryModalOpen}
        onOpenChange={setDeliveryModalOpen}
        invoice={effectiveInvoice}
        existingDeliveryOrder={deliveryOrder}
        onSaved={(saved, autoPrint) => {
          setDeliveryOrder(saved);
          setDocMode("surat_jalan_a4");
          if (autoPrint) {
            setTimeout(() => {
              printSuratJalanA4(saved);
            }, 250);
          }
        }}
      />
    </>
  );
}
