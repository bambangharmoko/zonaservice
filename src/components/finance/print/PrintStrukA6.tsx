import { QRCodeSVG } from "qrcode.react";
import { FinanceInvoice, getInvoiceTransactionType } from "@/services/financeService";
import {
  STORE_INFO,
  formatRupiahPrint,
  printDomElementInIframe,
  safeFormatDatePrint,
} from "./printUtils";
import {
  StrukA6PageSlice,
  paginateStrukA6Items,
} from "./PrintStrukA6Helper";

export type { StrukA6PageSlice };
export { paginateStrukA6Items };

export function printStrukA6(invoice: FinanceInvoice) {
  printDomElementInIframe({
    elementId: "printable-struk-a6",
    documentTitle: `Struk-${invoice.invoice_number}-A6`,
    wrapperId: "struk-a6-print-sheet",
    paperWidthCss: "105mm",
    fontFamilyCss:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    pageCss: `
      @page {
        size: A6 portrait;
        margin: 4mm;
      }
    `,
    extraPrintCss: `
      #struk-a6-print-sheet > #printable-struk-a6 {
        display: block !important;
      }
      .a6-page {
        width: 97mm !important;
        max-width: 97mm !important;
        min-height: 136mm !important;
        margin: 0 auto !important;
        padding: 2mm 2.5mm !important;
        box-shadow: none !important;
        border: none !important;
        border-radius: 0 !important;
        page-break-after: always;
        break-after: page;
        page-break-inside: avoid;
        break-inside: avoid;
        display: flex !important;
        flex-direction: column !important;
        justify-content: space-between !important;
      }
      .a6-page:last-child {
        page-break-after: auto !important;
        break-after: auto !important;
      }
    `,
  });
}

/**
 * Dokumen 1: STRUK NOTA BIASA (Kertas A6 Portrait)
 * - Tanpa slot tanda tangan (baik toko maupun pelanggan)
 * - Mendukung page-break otomatis multi-halaman dengan indikator "Halaman X dari Y (X/Y)" di pojok kanan bawah
 */
export function PrintStrukA6({ invoice }: { invoice: FinanceInvoice }) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const trackingUrl = invoice.ticket_number
    ? `${origin}/track/${invoice.ticket_number}`
    : STORE_INFO.whatsappUrl;

  const pages = paginateStrukA6Items(invoice.items || []);
  const txType = getInvoiceTransactionType(invoice);
  const txBadgeLabel = txType === "jasa" ? "JASA" : "PENJUALAN";

  return (
    <div id="printable-struk-a6" className="space-y-4 print:space-y-0">
      {pages.map((page) => (
        <div
          key={page.pageNumber}
          className="a6-page font-mono text-black text-[9px] leading-snug w-full max-w-[366px] mx-auto p-3.5 bg-white border border-neutral-300 rounded shadow-sm print:border-0 print:rounded-none print:shadow-none flex flex-col justify-between select-text"
          style={{ minHeight: "515px" }}
        >
          <div>
            {/* Kop Header Resmi */}
            {page.isFirstPage ? (
              <>
                <div className="flex items-center justify-between pb-1.5 border-b border-dashed border-black gap-1.5">
                  <div className="w-10 h-10 flex items-center justify-center shrink-0">
                    <QRCodeSVG
                      value={STORE_INFO.whatsappUrl}
                      size={38}
                      bgColor="#ffffff"
                      fgColor="#000000"
                      level="M"
                    />
                  </div>
                  <div className="text-center flex-1 min-w-0">
                    <h1 className="font-extrabold text-[11px] tracking-wide uppercase leading-tight text-black">
                      {STORE_INFO.name}
                    </h1>
                    <p className="text-[7px] text-neutral-700 leading-tight mt-0.5">
                      {STORE_INFO.address}
                    </p>
                    <p className="text-[7.5px] font-bold text-neutral-900">
                      WA: {STORE_INFO.phone}
                    </p>
                    <p className="text-[7px] text-neutral-600 truncate">
                      {STORE_INFO.email}
                    </p>
                  </div>
                  <div className="w-10 h-10 flex items-center justify-center shrink-0">
                    <QRCodeSVG
                      value={trackingUrl}
                      size={38}
                      bgColor="#ffffff"
                      fgColor="#000000"
                      level="M"
                    />
                  </div>
                </div>

                {/* Judul & Nomor Struk + Jenis Struk Otomatis */}
                <div className="text-center py-1 border-b border-dashed border-black">
                  <div className="flex items-center justify-center gap-1.5">
                    <p className="font-bold uppercase text-[9.5px] tracking-wide">
                      STRUK NOTA TRANSAKSI
                    </p>
                    <span className="inline-block border border-black px-1 py-0 text-[7.5px] font-bold uppercase tracking-wider">
                      {txBadgeLabel}
                    </span>
                  </div>
                  <p className="font-bold text-[9.5px] mt-0.5">
                    NO: {invoice.invoice_number}
                  </p>
                </div>

                {/* Metadata Transaksi & Data Pelanggan */}
                <div className="py-1 border-b border-dashed border-black text-[8.5px] space-y-0.5">
                  <div className="flex justify-between gap-2">
                    <span className="text-neutral-600 shrink-0">Tanggal:</span>
                    <span className="font-semibold text-right">
                      {safeFormatDatePrint(
                        invoice.date || invoice.created_at,
                        "dd/MM/yyyy HH:mm"
                      )}
                    </span>
                  </div>
                  {(invoice.customer_name || invoice.customer_company) && (
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-600 shrink-0">Pelanggan:</span>
                      <span className="font-bold text-black text-right">
                        {invoice.customer_company &&
                        invoice.customer_company.trim().toLowerCase() !==
                          (invoice.customer_name || "").trim().toLowerCase()
                          ? `${invoice.customer_name} (${invoice.customer_company})`
                          : invoice.customer_name || invoice.customer_company}
                      </span>
                    </div>
                  )}
                  {invoice.customer_phone && (
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-600 shrink-0">No. HP/WA:</span>
                      <span className="text-right">{invoice.customer_phone}</span>
                    </div>
                  )}
                  {invoice.quotation_number && (
                    <div className="flex justify-between gap-2 font-bold">
                      <span className="text-neutral-600 shrink-0">Ref. Penawaran:</span>
                      <span className="font-mono text-black text-right">
                        {invoice.quotation_number}
                      </span>
                    </div>
                  )}
                  {invoice.ticket_number && (
                    <div className="flex justify-between gap-2 font-bold">
                      <span className="text-neutral-600 shrink-0">Ref. Tiket:</span>
                      <span className="text-right">#{invoice.ticket_number}</span>
                    </div>
                  )}
                  {invoice.device_info && (
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-600 shrink-0">Perangkat:</span>
                      <span className="font-medium text-right max-w-[190px] truncate">
                        {invoice.device_info}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <span className="text-neutral-600 shrink-0">Kasir:</span>
                    <span className="font-semibold text-black text-right">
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
              </>
            ) : (
              <div className="pb-1.5 mb-1 border-b border-dashed border-black flex items-center justify-between text-[8px]">
                <span className="font-bold uppercase">{STORE_INFO.name}</span>
                <span className="font-mono font-bold">
                  {invoice.invoice_number} (Lanjutan)
                </span>
              </div>
            )}

            {/* Tabel Rincian Barang / Jasa Servis */}
            <div className="py-1 border-b border-dashed border-black space-y-1">
              <div className="flex justify-between font-bold text-[8px] uppercase border-b border-neutral-300 pb-0.5">
                <span>Deskripsi Item</span>
                <span>Jumlah (Rp)</span>
              </div>
              {page.items.map((item, idx) => (
                <div key={idx} className="space-y-0.5 text-[8.5px]">
                  <div className="font-semibold flex justify-between gap-1">
                    <span className="break-words">{item.product_name}</span>
                    {item.is_from_ticket && (
                      <span className="text-[7px] font-normal italic shrink-0">
                        [Servis]
                      </span>
                    )}
                  </div>
                  <div className="flex justify-between text-neutral-600 text-[8px]">
                    <span>
                      {item.quantity} {item.unit || ""} x{" "}
                      {formatRupiahPrint(item.selling_price)}
                    </span>
                    <span className="font-semibold text-black">
                      {formatRupiahPrint(item.subtotal)}
                    </span>
                  </div>
                </div>
              ))}
              {!page.isLastPage && (
                <p className="text-[7.5px] italic text-neutral-500 pt-1 text-right">
                  ...bersambung ke halaman {page.pageNumber + 1}...
                </p>
              )}
            </div>

            {/* Ringkasan Pembayaran, Garansi & Ketentuan hanya di halaman terakhir */}
            {page.isLastPage && (
              <>
                <div className="py-1 border-b border-dashed border-black text-[8.5px] space-y-0.5">
                  <div className="flex justify-between text-neutral-600">
                    <span>Subtotal:</span>
                    <span>{formatRupiahPrint(invoice.subtotal)}</span>
                  </div>
                  {invoice.total_discount > 0 && (
                    <div className="flex justify-between text-neutral-800">
                      <span>Diskon:</span>
                      <span>-{formatRupiahPrint(invoice.total_discount)}</span>
                    </div>
                  )}
                  {invoice.is_tax_active && (invoice.tax_amount || 0) > 0 && (
                    <div className="flex justify-between text-neutral-800">
                      <span>
                        {invoice.tax_type || "Pajak"} ({invoice.tax_rate || 0}%):
                      </span>
                      <span>
                        {invoice.tax_operation === "deduct" ? "-" : "+"}
                        {formatRupiahPrint(invoice.tax_amount || 0)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between font-extrabold text-[10px] pt-0.5 border-t border-neutral-300 text-black">
                    <span>TOTAL PEMBAYARAN:</span>
                    <span>{formatRupiahPrint(invoice.grand_total)}</span>
                  </div>
                  <div className="flex justify-between text-neutral-600 pt-0.5">
                    <span>Metode ({invoice.payment_method}):</span>
                    <span>{formatRupiahPrint(invoice.amount_paid)}</span>
                  </div>
                  {invoice.change_amount > 0 && (
                    <div className="flex justify-between text-neutral-600">
                      <span>Kembalian:</span>
                      <span className="font-semibold">
                        {formatRupiahPrint(invoice.change_amount)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Masa Garansi */}
                <div className="py-1 border-b border-dashed border-black text-[8px] space-y-0.5 bg-neutral-50 px-1">
                  <div className="flex justify-between font-bold">
                    <span>Masa Garansi:</span>
                    <span>
                      {invoice.warranty_duration && invoice.warranty_duration > 0
                        ? `${invoice.warranty_duration} Hari Kalender`
                        : "Tanpa Garansi"}
                    </span>
                  </div>
                  {invoice.warranty_duration &&
                    invoice.warranty_duration > 0 &&
                    invoice.warranty_end_date && (
                      <div className="flex justify-between text-neutral-700">
                        <span>Berlaku Hingga:</span>
                        <span className="font-semibold">
                          {safeFormatDatePrint(
                            invoice.warranty_end_date,
                            "dd MMMM yyyy"
                          )}
                        </span>
                      </div>
                    )}
                  {invoice.warranty_notes && (
                    <p className="text-[7.5px] text-neutral-600 italic mt-0.5">
                      Ketentuan: {invoice.warranty_notes}
                    </p>
                  )}
                </div>

                {/* Ketentuan Ringkas Tanpa Slot Tanda Tangan */}
                <div className="py-1 text-[7.5px] text-neutral-600 leading-tight space-y-0.5">
                  <p className="font-semibold text-black">
                    Ketentuan Transaksi &amp; Garansi:
                  </p>
                  <p>1. Simpan struk ini sebagai bukti sah pembayaran &amp; klaim garansi.</p>
                  <p>2. Garansi batal bila segel rusak, jatuh, cairan, atau human error.</p>
                  <p className="text-center font-semibold text-black pt-1">
                    Terima kasih atas kepercayaan Anda!
                  </p>
                </div>
              </>
            )}
          </div>

          {/* Footer Penomoran Halaman di Pojok Kanan Bawah */}
          <div className="pt-1.5 mt-1 border-t border-dashed border-neutral-300 flex items-center justify-between text-[7.5px] text-neutral-600">
            <span className="truncate">{invoice.invoice_number}</span>
            <span className="font-bold text-black shrink-0">
              Halaman {page.pageNumber} dari {page.totalPages} ({page.pageNumber}/{page.totalPages})
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}
