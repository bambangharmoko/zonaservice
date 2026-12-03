import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FinanceInvoice } from "@/services/financeService";
import { useAuth } from "@/contexts/AuthContext";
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
} from "lucide-react";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { QRCodeSVG } from "qrcode.react";
import {
  generateReceiptPngBlob,
  generateReceiptA6PdfBlob,
  downloadBlob,
  formatWhatsAppReceiptText,
} from "@/utils/receiptGenerator";

function formatRupiahHelper(val: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val || 0);
}

function sanitizeFilename(val: string) {
  return (val || "").replace(/[\\/:*?"<>|]/g, "-");
}

// ─────────────────────────────────────────────────────────────
// OFFICIAL A6 RECEIPT DOCUMENT VIEW (105 mm x 148 mm)
// ─────────────────────────────────────────────────────────────
export function ReceiptDocumentViewA6({ invoice }: { invoice: FinanceInvoice }) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const trackingUrl = invoice.ticket_number
    ? `${origin}/track/${invoice.ticket_number}`
    : "https://wa.me/6285117081297";

  return (
    <div className="font-mono text-black text-[9px] leading-snug w-full max-w-[360px] mx-auto p-1 bg-white select-text">
      {/* Kop Toko Resmi */}
      <div className="flex items-center justify-between pb-1.5 border-b border-dashed border-black gap-2">
        <div className="w-11 h-11 flex items-center justify-center shrink-0">
          <QRCodeSVG
            value="https://wa.me/6285117081297"
            size={42}
            bgColor="#ffffff"
            fgColor="#000000"
            level="M"
          />
        </div>
        <div className="text-center flex-1">
          <h1 className="font-extrabold text-[12px] tracking-wider uppercase leading-tight text-black">
            ZONA SERVICE
          </h1>
          <p className="text-[8px] font-semibold text-neutral-800">
            Spesialis Laptop, Komputer & Suku Cadang
          </p>
          <p className="text-[7.5px] text-neutral-600 mt-0.5 leading-tight">
            Jl. Karya Mukti II No 28 RT 26, Balikpapan
          </p>
          <p className="text-[7.5px] font-bold text-neutral-800">
            Telp / WA: 0851-1708-1297
          </p>
        </div>
        <div className="w-11 h-11 flex items-center justify-center shrink-0">
          <QRCodeSVG
            value={trackingUrl}
            size={42}
            bgColor="#ffffff"
            fgColor="#000000"
            level="M"
          />
        </div>
      </div>

      {/* Judul & Nomor Nota */}
      <div className="text-center py-1 border-b border-dashed border-black">
        <p className="font-bold uppercase text-[9.5px] tracking-wide">
          NOTA TRANSAKSI / STRUK PEMBAYARAN
        </p>
        <p className="font-bold text-[9.5px] mt-0.5">
          NO: {invoice.invoice_number}
        </p>
      </div>

      {/* Metadata Transaksi */}
      <div className="py-1 border-b border-dashed border-black text-[8.5px] space-y-0.5">
        <div className="flex justify-between">
          <span className="text-neutral-600">Tanggal:</span>
          <span className="font-semibold">
            {format(parseISO(invoice.date || invoice.created_at), "dd/MM/yyyy HH:mm")}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-neutral-600">Pelanggan:</span>
          <span className="font-bold text-black text-right">
            {invoice.customer_company
              ? `${invoice.customer_name} (${invoice.customer_company})`
              : invoice.customer_name}
          </span>
        </div>
        {invoice.quotation_number && (
          <div className="flex justify-between font-bold">
            <span className="text-neutral-600">Ref. Penawaran:</span>
            <span className="font-mono text-black">{invoice.quotation_number}</span>
          </div>
        )}
        {invoice.ticket_number && (
          <div className="flex justify-between font-bold">
            <span className="text-neutral-600">Ref. Tiket Servis:</span>
            <span>#{invoice.ticket_number}</span>
          </div>
        )}
        {invoice.device_info && (
          <div className="flex justify-between">
            <span className="text-neutral-600">Perangkat:</span>
            <span className="font-medium text-right max-w-[200px] truncate">{invoice.device_info}</span>
          </div>
        )}
        <div className="flex justify-between">
          <span className="text-neutral-600">Kasir / Petugas:</span>
          <span className="font-semibold text-black">
            {invoice.author_name || "Petugas"}
          </span>
        </div>
        {invoice.status === "void" && (
          <div className="p-0.5 text-center font-bold text-red-600 border border-red-600 mt-1">
            *** NOTA TELAH DIBATALKAN (VOID) ***
            {invoice.void_reason ? ` (${invoice.void_reason})` : ""}
          </div>
        )}
      </div>

      {/* Rincian Item (Itemized List) */}
      <div className="py-1 border-b border-dashed border-black space-y-1">
        <div className="flex justify-between font-bold text-[8px] uppercase border-b border-neutral-300 pb-0.5">
          <span>Deskripsi Item</span>
          <span>Jumlah (Rp)</span>
        </div>
        {(invoice.items || []).map((item, idx) => (
          <div key={idx} className="space-y-0.5 text-[8.5px]">
            <div className="font-semibold flex justify-between">
              <span>{item.product_name}</span>
              {item.is_from_ticket && (
                <span className="text-[7.5px] font-normal italic">[Sparepart Servis]</span>
              )}
            </div>
            <div className="flex justify-between text-neutral-600 text-[8px]">
              <span>
                {item.quantity} x {formatRupiahHelper(item.selling_price)}
              </span>
              <span className="font-semibold text-black">{formatRupiahHelper(item.subtotal)}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Perhitungan Pembayaran */}
      <div className="py-1 border-b border-dashed border-black text-[8.5px] space-y-0.5">
        <div className="flex justify-between text-neutral-600">
          <span>Subtotal:</span>
          <span>{formatRupiahHelper(invoice.subtotal)}</span>
        </div>
        {invoice.total_discount > 0 && (
          <div className="flex justify-between text-neutral-800">
            <span>Diskon:</span>
            <span>-{formatRupiahHelper(invoice.total_discount)}</span>
          </div>
        )}
        {invoice.is_tax_active && (invoice.tax_amount || 0) > 0 && (
          <div className="flex justify-between text-neutral-800">
            <span>
              {invoice.tax_type || "Pajak"} ({invoice.tax_rate || 0}%):
            </span>
            <span>
              {invoice.tax_operation === "deduct" ? "-" : "+"}
              {formatRupiahHelper(invoice.tax_amount || 0)}
            </span>
          </div>
        )}
        <div className="flex justify-between font-extrabold text-[10px] pt-0.5 border-t border-neutral-300 text-black">
          <span>TOTAL AKHIR:</span>
          <span>{formatRupiahHelper(invoice.grand_total)}</span>
        </div>
        <div className="flex justify-between text-neutral-600 pt-0.5">
          <span>Bayar ({invoice.payment_method}):</span>
          <span>{formatRupiahHelper(invoice.amount_paid)}</span>
        </div>
        {invoice.change_amount > 0 && (
          <div className="flex justify-between text-neutral-600">
            <span>Kembalian:</span>
            <span className="font-semibold">{formatRupiahHelper(invoice.change_amount)}</span>
          </div>
        )}
      </div>

      {/* Masa Garansi Servis */}
      <div className="py-1 border-b border-dashed border-black text-[8px] space-y-0.5 bg-neutral-50 px-1">
        <div className="flex justify-between font-bold">
          <span>Masa Garansi Servis:</span>
          <span>
            {invoice.warranty_duration && invoice.warranty_duration > 0
              ? `${invoice.warranty_duration} Hari Kalender`
              : "Tanpa Garansi"}
          </span>
        </div>
        {invoice.warranty_duration && invoice.warranty_duration > 0 && invoice.warranty_end_date && (
          <div className="flex justify-between text-neutral-700">
            <span>Berlaku Hingga:</span>
            <span className="font-semibold">
              {format(parseISO(invoice.warranty_end_date), "dd MMMM yyyy", { locale: idLocale })}
            </span>
          </div>
        )}
        {invoice.warranty_notes && (
          <p className="text-[7.5px] text-neutral-600 italic mt-0.5">
            Ketentuan: {invoice.warranty_notes}
          </p>
        )}
      </div>

      {/* Syarat & Ketentuan Singkat Toko */}
      <div className="py-1 border-b border-dashed border-black text-[7.5px] text-neutral-600 leading-tight space-y-0.5">
        <p className="font-semibold text-black">Ketentuan Transaksi & Garansi:</p>
        <p>1. Simpan nota struk ini sebagai bukti sah klaim garansi servis.</p>
        <p>2. Garansi tidak berlaku bila segel rusak, human error, atau cairan.</p>
        <p>3. Barang retail yang dibeli tidak dapat ditukar kecuali bergaransi.</p>
      </div>

      {/* Footer & Tanda Tangan */}
      <div className="pt-1.5 text-center text-[7.5px] text-neutral-600 space-y-1">
        <p className="font-semibold text-black text-[8px]">
          Terima kasih atas kunjungan & kepercayaan Anda!
        </p>
        <p>Scan QR code di atas untuk cek garansi/tiket atau hubungi WhatsApp.</p>
        <div className="flex justify-between pt-2 px-3 text-center text-[7.5px]">
          <div>
            <p className="pb-5">Pelanggan,</p>
            <p className="font-semibold">( {invoice.customer_name} )</p>
          </div>
          <div>
            <p className="pb-5">Hormat Kami,</p>
            <p className="font-semibold">( Zona Service )</p>
          </div>
        </div>
      </div>
    </div>
  );
}

interface ReceiptPreviewDialogProps {
  invoice: FinanceInvoice | null;
  onClose: () => void;
  showManagementLink?: boolean;
}

export function ReceiptPreviewDialog({
  invoice,
  onClose,
  showManagementLink = false,
}: ReceiptPreviewDialogProps) {
  const { user, profile } = useAuth();
  const printAreaRef = useRef<HTMLDivElement>(null);
  const [exportingType, setExportingType] = useState<"pdf" | "photo" | "whatsapp" | null>(null);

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

  // Print A6 Receipt using isolated hidden iframe (guarantees A6 paper size & avoids modal traps)
  const handlePrint = () => {
    if (!effectiveInvoice) return;

    const safeTitle = `Nota-${sanitizeFilename(effectiveInvoice.invoice_number)}`;
    const prevTitle = document.title;
    document.title = safeTitle;

    const printNode = document.getElementById("printable-receipt-a6");
    if (!printNode) {
      window.print();
      document.title = prevTitle;
      return;
    }

    const iframe = document.createElement("iframe");
    iframe.id = "receipt-print-frame";
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.visibility = "hidden";
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      window.print();
      document.title = prevTitle;
      return;
    }

    let styles = "";
    document.querySelectorAll('link[rel="stylesheet"], style').forEach((el) => {
      styles += el.outerHTML;
    });

    doc.open();
    doc.write(`
      <!DOCTYPE html>
      <html lang="id">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>${safeTitle}</title>
          ${styles}
          <style>
            @page {
              size: 105mm 148mm;
              margin: 4mm 5mm 4mm 5mm;
            }
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              background-color: #ffffff !important;
              color: #000000 !important;
              font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            * {
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
              box-sizing: border-box;
            }
            #receipt-a6-sheet {
              width: 100% !important;
              max-width: 95mm !important;
              margin: 0 auto !important;
              padding: 0 !important;
              background: #ffffff !important;
              color: #000000 !important;
              font-size: 9px !important;
              line-height: 1.35 !important;
            }
            #receipt-a6-sheet > div {
              box-shadow: none !important;
              border: none !important;
              padding: 0 !important;
              margin: 0 !important;
              min-height: 0 !important;
              max-width: 100% !important;
            }
          </style>
        </head>
        <body>
          <div id="receipt-a6-sheet">
            ${printNode.innerHTML}
          </div>
        </body>
      </html>
    `);
    doc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.error("Print iframe failed, fallback to window.print():", err);
        window.print();
      } finally {
        setTimeout(() => {
          document.title = prevTitle;
          try {
            document.body.removeChild(iframe);
          } catch {}
        }, 1500);
      }
    }, 250);
  };

  // Direct download A6 PDF (105mm x 148mm)
  const handleDownloadA6Pdf = async () => {
    if (!effectiveInvoice) return;
    setExportingType("pdf");
    try {
      const pdfBlob = await generateReceiptA6PdfBlob(effectiveInvoice, printAreaRef.current);
      downloadBlob(pdfBlob, `Nota-${sanitizeFilename(effectiveInvoice.invoice_number)}-A6.pdf`);
      toast.success("PDF Nota ukuran A6 (105×148mm) berhasil diunduh!");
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
      const pngBlob = await generateReceiptPngBlob(effectiveInvoice, printAreaRef.current);
      downloadBlob(pngBlob, `Struk-${sanitizeFilename(effectiveInvoice.invoice_number)}.png`);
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
      const pngBlob = await generateReceiptPngBlob(effectiveInvoice, printAreaRef.current);
      const waText = formatWhatsAppReceiptText(effectiveInvoice);
      const fileName = `Struk-${sanitizeFilename(effectiveInvoice.invoice_number)}.png`;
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
            title: `Struk Nota ${invoice.invoice_number}`,
            text: waText,
          });
          toast.success("Foto struk & detail transaksi siap dikirim via WhatsApp!");
          return;
        } catch (shareErr: any) {
          if (shareErr?.name === "AbortError") {
            return;
          }
          console.warn("Web Share failed, falling back to download + wa.me:", shareErr);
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
          ? "Foto struk diunduh & disalin ke clipboard! Tekan Ctrl+V (atau lampirkan file) di chat WhatsApp."
          : "Foto struk otomatis diunduh! Silakan lampirkan foto struk tersebut ke chat WhatsApp pelanggan."
      );
    } catch (err) {
      console.error("Failed to share receipt via WhatsApp:", err);
      toast.error("Gagal menyiapkan foto struk untuk WhatsApp.");
    } finally {
      setExportingType(null);
    }
  };

  return (
    <>
      {effectiveInvoice && (
        <>
          <style type="text/css" media="print">
            {`@page { size: 105mm 148mm; margin: 4mm 5mm; }`}
          </style>
          <div className="hidden print:block text-black bg-white w-full p-0 m-0">
            <ReceiptDocumentViewA6 invoice={effectiveInvoice} />
          </div>
        </>
      )}

      <Dialog open={!!effectiveInvoice} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="w-[96vw] max-w-lg max-h-[92vh] flex flex-col p-0 overflow-hidden bg-background">
          <DialogHeader className="p-3.5 sm:p-4 pr-10 border-b bg-muted/20">
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <Printer className="h-5 w-5 text-emerald-500 shrink-0" />
              <span>Struk Nota Transaksi</span>
            </DialogTitle>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <Badge variant="outline" className="text-[10px] bg-emerald-500/10 text-emerald-500 border-emerald-500/30">
                Kertas A6 (105 × 148 mm)
              </Badge>
              <span className="text-xs font-mono text-muted-foreground font-semibold">
                {invoice?.invoice_number}
              </span>
            </div>
          </DialogHeader>

          <div className="px-3.5 py-2 bg-blue-500/10 border-b border-blue-500/20 text-[11px] text-blue-600 dark:text-blue-300 flex items-start gap-2">
            <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>
              Gunakan <strong>Simpan PDF (A6)</strong> untuk langsung unduh file PDF ukuran A6 tanpa setting kertas browser, atau <strong>WA + Foto</strong> untuk kirim struk gambar ke pelanggan.
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-muted/30 flex justify-center">
            {effectiveInvoice && (
              <div
                id="printable-receipt-a6"
                ref={printAreaRef}
                className="bg-white text-black w-full max-w-[360px] shadow-md rounded border border-neutral-300 p-3.5 sm:p-4 font-mono text-xs h-fit"
              >
                <ReceiptDocumentViewA6 invoice={effectiveInvoice} />
              </div>
            )}
          </div>

          <DialogFooter className="p-3 border-t bg-muted/20 flex-col gap-2 sm:gap-2">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
              <Button
                size="sm"
                variant="outline"
                disabled={exportingType !== null}
                onClick={handleDownloadA6Pdf}
                className="h-9 text-xs gap-1.5 border-blue-500/40 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10"
                title="Langsung unduh file PDF ukuran A6 (105 x 148 mm)"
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
                title="Unduh Foto / Gambar Struk (PNG)"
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
                title="Bagikan Foto Struk + Rincian via WhatsApp"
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
                onClick={handlePrint}
                className="h-9 text-xs gap-1.5 font-semibold"
                title="Cetak lewat printer / dialog browser (Ukuran A6)"
              >
                <Printer className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Cetak A6</span>
              </Button>
            </div>

            <div className="flex items-center gap-2 w-full">
              {showManagementLink && (
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="flex-1 h-8 text-xs gap-1.5"
                >
                  <Link to="/dashboard/finance/documents?tab=invoices">
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Lihat di Kelola Penawaran & Struk</span>
                  </Link>
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                className={`${showManagementLink ? "flex-1" : "w-full"} h-8 text-xs text-muted-foreground`}
                onClick={onClose}
              >
                Tutup
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
