import { QRCodeSVG } from "qrcode.react";
import { FinanceInvoice, FinanceSettings } from "@/services/financeService";
import { useAuth } from "@/contexts/AuthContext";
import {
  STORE_INFO,
  formatRupiahPrint,
  printDomElementInIframe,
  resolvePrintSigner,
  safeFormatDatePrint,
} from "./printUtils";

export function printInvoiceA4(invoice: FinanceInvoice) {
  printDomElementInIframe({
    elementId: "printable-invoice-a4",
    documentTitle: `Invoice-${invoice.invoice_number}-A4`,
    wrapperId: "invoice-a4-print-sheet",
    paperWidthCss: "210mm",
    pageCss: `
      @page {
        size: A4 portrait;
        margin: 10mm 12mm 10mm 12mm;
      }
    `,
    extraPrintCss: `
      #invoice-a4-print-sheet > #printable-invoice-a4 {
        border: none !important;
        box-shadow: none !important;
        padding: 0 !important;
        margin: 0 !important;
        min-height: 0 !important;
        max-width: 100% !important;
        width: 100% !important;
        min-width: 0 !important;
      }
    `,
  });
}

/**
 * Dokumen 2: INVOICE RESMI (Kertas A4 Portrait)
 * - Kop Header Resmi + Logo QR
 * - Data Tujuan Penagihan (Customer/Instansi, Alamat, Telepon)
 * - Tabel Rincian Lengkap (No | Deskripsi | Qty | Satuan | Harga Satuan | Total Nominal)
 * - Informasi Rekening Bank Mandiri (1490013639838 a.n BAMBANG HARMOKO)
 * - 2 Slot Tanda Tangan Wajib: Kiri (Penerima / Pembeli) & Kanan (Hormat Kami - Zona Service Balikpapan)
 */
export function PrintInvoiceA4({
  invoice,
  settings,
}: {
  invoice: FinanceInvoice;
  settings: FinanceSettings;
}) {
  const { user, profile, roles } = useAuth();
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const rightQrValue = invoice.ticket_number
    ? `${origin}/track/${invoice.ticket_number}`
    : `${STORE_INFO.whatsappUrl}?text=${encodeURIComponent(
        `Konfirmasi Invoice ${invoice.invoice_number}`
      )}`;

  const companyTrim = invoice.customer_company?.trim() || "";
  const nameTrim = invoice.customer_name?.trim() || "";
  const hasDistinctCompany = Boolean(
    companyTrim && companyTrim.toLowerCase() !== nameTrim.toLowerCase()
  );
  const primaryRecipient = hasDistinctCompany
    ? `${companyTrim} (${nameTrim})`
    : companyTrim || nameTrim || "-";

  const signer = resolvePrintSigner(
    profile,
    roles,
    user?.email,
    settings.signer_name,
    settings.signer_title
  );
  const signatureUrl = (settings.digital_signature_url || "").trim() || null;

  return (
    <div
      id="printable-invoice-a4"
      className="bg-white text-black w-full min-w-[680px] max-w-[794px] mx-auto p-8 font-sans text-xs leading-relaxed border border-neutral-300 shadow-lg rounded-sm print:border-0 print:shadow-none print:p-0 print:min-w-0 print:max-w-none print:rounded-none"
      style={{ minHeight: "1050px" }}
    >
      {/* A. Kop Header Resmi */}
      <div className="flex items-center justify-between pb-3 border-b-2 border-black mb-4 gap-3">
        <div className="w-14 h-14 flex items-center justify-center shrink-0">
          <QRCodeSVG
            value={STORE_INFO.whatsappUrl}
            size={52}
            bgColor="#ffffff"
            fgColor="#000000"
            level="M"
          />
        </div>

        <div className="text-center flex-1">
          <h1 className="text-lg font-black tracking-wider uppercase text-black leading-tight">
            {STORE_INFO.name}
          </h1>
          <p className="text-[10px] font-semibold text-neutral-800 mt-0.5">
            {STORE_INFO.subtitle}
          </p>
          <p className="text-[9px] text-neutral-600 mt-0.5">
            {STORE_INFO.address} • Telp/WA: {STORE_INFO.phone} • Email: {STORE_INFO.email}
          </p>
        </div>

        <div className="w-14 h-14 flex items-center justify-center shrink-0">
          <QRCodeSVG
            value={rightQrValue}
            size={52}
            bgColor="#ffffff"
            fgColor="#000000"
            level="M"
          />
        </div>
      </div>

      {/* B. Judul Invoice & Metadata */}
      <div className="flex flex-row justify-between items-start gap-4 mb-4">
        <div className="flex-1 border border-black p-2.5 bg-neutral-50 rounded-none min-w-0">
          <p className="text-[9px] font-bold uppercase tracking-wider text-neutral-600 mb-1">
            TAGIHAN KEPADA (BILL TO)
          </p>
          <p className="font-bold text-sm text-black">{primaryRecipient}</p>
          <p className="text-[10.5px] text-neutral-700 mt-0.5">
            Alamat: {invoice.customer_address?.trim() || "-"}
          </p>
          <p className="text-[10.5px] text-neutral-700">
            No. Telepon / WA: {invoice.customer_phone?.trim() || "-"}
          </p>
        </div>

        <div className="w-72 shrink-0 border border-black p-2.5">
          <h2 className="text-sm font-black uppercase tracking-wider text-black border-b border-black pb-1 mb-1.5">
            INVOICE RESMI
          </h2>
          <table className="w-full text-[10.5px]">
            <tbody>
              <tr>
                <td className="text-neutral-600 py-0.5">Nomor Invoice</td>
                <td className="font-mono font-bold text-right text-black">
                  {invoice.invoice_number}
                </td>
              </tr>
              <tr>
                <td className="text-neutral-600 py-0.5">Tanggal Terbit</td>
                <td className="font-semibold text-right">
                  {safeFormatDatePrint(invoice.date || invoice.created_at, "dd MMMM yyyy")}
                </td>
              </tr>
              <tr>
                <td className="text-neutral-600 py-0.5">Status</td>
                <td className="font-bold text-right">
                  {invoice.status === "void" ? "VOID (DIBATALKAN)" : "LUNAS (PAID)"}
                </td>
              </tr>
              {invoice.ticket_number && (
                <tr>
                  <td className="text-neutral-600 py-0.5">Ref. Tiket Servis</td>
                  <td className="font-mono font-bold text-right">
                    #{invoice.ticket_number}
                  </td>
                </tr>
              )}
              {invoice.quotation_number && (
                <tr>
                  <td className="text-neutral-600 py-0.5">Ref. Penawaran</td>
                  <td className="font-mono font-semibold text-right">
                    {invoice.quotation_number}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {invoice.status === "void" && (
        <div className="mb-3 p-2 border-2 border-red-600 bg-red-50 text-red-700 text-center font-bold text-xs uppercase">
          *** INVOICE INI TELAH DIBATALKAN (VOID)
          {invoice.void_reason ? ` — Alasan: ${invoice.void_reason}` : ""} ***
        </div>
      )}

      {/* C. Tabel Rincian Item */}
      <div className="mb-4">
        <table className="w-full text-[10.5px] border-collapse border border-black">
          <thead>
            <tr className="bg-neutral-100 text-center font-bold">
              <th className="border border-black p-1.5 w-9">No</th>
              <th className="border border-black p-1.5 text-left">
                Deskripsi Barang / Jasa Servis
              </th>
              <th className="border border-black p-1.5 w-12">Qty</th>
              <th className="border border-black p-1.5 w-16">Satuan</th>
              <th className="border border-black p-1.5 w-28 text-right">
                Harga Satuan
              </th>
              <th className="border border-black p-1.5 w-28 text-right">
                Total Nominal
              </th>
            </tr>
          </thead>
          <tbody>
            {(invoice.items || []).map((item, idx) => {
              const isService = /^Jasa\s+(Servis|Perbaikan)/i.test(
                item.product_name || ""
              );
              return (
                <tr key={item.id || idx}>
                  <td className="border border-black p-1.5 text-center font-mono">
                    {idx + 1}
                  </td>
                  <td className="border border-black p-1.5">
                    <span className="font-semibold text-black">
                      {item.product_name}
                    </span>
                    {item.sku && (
                      <span className="block text-[9px] font-mono text-neutral-600">
                        Kode / SKU: {item.sku}
                      </span>
                    )}
                    {item.is_from_ticket && (
                      <span className="block text-[9px] text-neutral-600 italic">
                        Komponen / Suku Cadang Servis
                      </span>
                    )}
                  </td>
                  <td className="border border-black p-1.5 text-center font-mono">
                    {item.quantity}
                  </td>
                  <td className="border border-black p-1.5 text-center">
                    {item.unit || (isService ? "Jasa" : "Pcs")}
                  </td>
                  <td className="border border-black p-1.5 text-right font-mono">
                    {formatRupiahPrint(item.selling_price)}
                  </td>
                  <td className="border border-black p-1.5 text-right font-mono font-semibold">
                    {formatRupiahPrint(item.subtotal)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td
                colSpan={5}
                className="border border-black p-1.5 text-right font-semibold bg-neutral-50"
              >
                Subtotal:
              </td>
              <td className="border border-black p-1.5 text-right font-mono font-semibold bg-neutral-50">
                {formatRupiahPrint(invoice.subtotal)}
              </td>
            </tr>
            {invoice.total_discount > 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="border border-black p-1.5 text-right font-semibold bg-neutral-50"
                >
                  Diskon:
                </td>
                <td className="border border-black p-1.5 text-right font-mono font-semibold bg-neutral-50">
                  -{formatRupiahPrint(invoice.total_discount)}
                </td>
              </tr>
            )}
            {invoice.is_tax_active && (invoice.tax_amount || 0) > 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="border border-black p-1.5 text-right font-semibold bg-neutral-50"
                >
                  {invoice.tax_type || "Pajak"} ({invoice.tax_rate || 0}%):
                </td>
                <td className="border border-black p-1.5 text-right font-mono font-semibold bg-neutral-50">
                  {invoice.tax_operation === "deduct" ? "-" : "+"}
                  {formatRupiahPrint(invoice.tax_amount || 0)}
                </td>
              </tr>
            )}
            <tr className="bg-neutral-100 font-bold text-xs">
              <td colSpan={5} className="border border-black p-2 text-right uppercase">
                GRAND TOTAL INVOICE:
              </td>
              <td className="border border-black p-2 text-right font-mono text-sm">
                {formatRupiahPrint(invoice.grand_total)}
              </td>
            </tr>
            <tr>
              <td colSpan={5} className="border border-black p-1.5 text-right text-[10px]">
                Pembayaran ({invoice.payment_method}):
              </td>
              <td className="border border-black p-1.5 text-right font-mono text-[10px] font-semibold">
                {formatRupiahPrint(invoice.amount_paid)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Catatan & Garansi */}
      {(invoice.notes ||
        invoice.warranty_duration !== null && invoice.warranty_duration !== undefined) && (
        <div className="mb-4 p-2 border border-black bg-neutral-50 text-[10px] space-y-1">
          {invoice.warranty_duration !== null && invoice.warranty_duration !== undefined && (
            <p>
              <strong>Garansi:</strong>{" "}
              {invoice.warranty_duration > 0
                ? `${invoice.warranty_duration} Hari${
                    invoice.warranty_end_date
                      ? ` (Berlaku s/d ${safeFormatDatePrint(
                          invoice.warranty_end_date,
                          "dd/MM/yyyy"
                        )})`
                      : ""
                  }`
                : "Tanpa Garansi"}
              {invoice.warranty_notes ? ` — ${invoice.warranty_notes}` : ""}
            </p>
          )}
          {invoice.notes && (
            <p>
              <strong>Catatan Transaksi:</strong> {invoice.notes}
            </p>
          )}
        </div>
      )}

      {/* D. Informasi Rekening Pembayaran (Wajib Tampil) */}
      <div
        className="mb-5 p-2.5 border border-black bg-neutral-50 text-[10px] space-y-1.5"
        style={{ pageBreakInside: "avoid", breakInside: "avoid" }}
      >
        <p className="font-bold uppercase text-[9.5px] border-b border-neutral-400 pb-0.5">
          INFORMASI REKENING PEMBAYARAN RESMI
        </p>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <span className="text-neutral-600 block text-[9px]">Bank</span>
            <span className="font-bold text-black text-xs">
              {settings.bank_name || "Bank Mandiri"}
            </span>
          </div>
          <div>
            <span className="text-neutral-600 block text-[9px]">Nomor Rekening</span>
            <span className="font-mono font-bold text-black text-xs">
              {settings.bank_account_number || "1490013639838"}
            </span>
          </div>
          <div>
            <span className="text-neutral-600 block text-[9px]">Atas Nama</span>
            <span className="font-bold text-black text-xs">
              {settings.bank_account_holder || "BAMBANG HARMOKO"}
            </span>
          </div>
        </div>
      </div>

      {/* E. 2 Slot Tanda Tangan Resmi (Kiri: Penerima / Pembeli, Kanan: Hormat Kami) */}
      <div
        className="mt-6 pt-3 border-t border-black"
        style={{ pageBreakInside: "avoid", breakInside: "avoid" }}
      >
        <table className="w-full text-center text-[10.5px]">
          <tbody>
            <tr>
              <td className="w-1/2 align-top">
                <p className="font-bold">Penerima / Pembeli,</p>
                <p className="text-[9.5px] text-neutral-700 font-semibold">
                  {companyTrim || "Customer / Pihak Pembeli"}
                </p>
                <div className="h-20" />
              </td>
              <td className="w-1/2 align-top">
                <p className="font-bold">Hormat Kami,</p>
                <p className="text-[9.5px] text-neutral-700 font-semibold">
                  Zona Service Balikpapan
                </p>
                <div className="h-20 flex items-center justify-center px-4">
                  {signatureUrl ? (
                    <img
                      src={signatureUrl}
                      alt="Tanda Tangan Digital Zona Service"
                      className="max-h-16 max-w-[160px] object-contain mx-auto"
                    />
                  ) : null}
                </div>
              </td>
            </tr>
            <tr>
              <td>
                <p className="font-bold underline">
                  ( {nameTrim || companyTrim || "................................................"} )
                </p>
                <p className="text-[9px] text-neutral-600">
                  {companyTrim
                    ? `${companyTrim} • Stempel Instansi`
                    : "Customer / Stempel Instansi"}
                </p>
              </td>
              <td>
                <p className="font-bold underline">( {signer.name} )</p>
                <p className="text-[9px] text-neutral-600">{signer.role}</p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
