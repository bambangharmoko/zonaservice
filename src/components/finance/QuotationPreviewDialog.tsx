import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FinanceQuotation, FinanceSettings, resolvePrimaryRole } from "@/services/financeService";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  FileText,
  PenTool,
  MessageCircle,
  Printer,
  Edit,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Receipt,
  RotateCcw,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { format, parseISO } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { toast } from "sonner";
import { printDomElementInIframe } from "@/components/finance/print/printUtils";

const OFFICIAL_TERMS = [
  {
    title: "Risiko Kehilangan Data",
    desc: "Kami tidak bertanggung jawab atas kehilangan, kerusakan, atau kebocoran data selama proses pengecekan maupun perbaikan. Pelanggan sangat disarankan untuk melakukan backup data pribadi secara mandiri sebelum menyerahkan unit.",
  },
  {
    title: "Batas Waktu Pengambilan Unit",
    desc: "Unit yang telah selesai diperbaiki atau dibatalkan, namun tidak diambil dalam kurun waktu 3 (tiga) bulan sejak pelanggan dihubungi, maka segala bentuk kerusakan, kehilangan, atau penyusutan nilai barang sudah berada di luar tanggung jawab kami. Pihak toko berhak mengelola unit tersebut untuk menutupi biaya administrasi dan penyimpanan.",
  },
  {
    title: "Risiko Unit Mati Total",
    desc: "Untuk unit yang diserahkan dalam Kondisi apa pun, apabila sebelumnya pelanggan telah diinformasikan oleh teknisi bahwa terdapat risiko unit menjadi Mati Total selama proses pembongkaran, pengecekan, atau perbaikan, maka kami tidak bertanggung jawab jika hal tersebut benar-benar terjadi. Tindakan perbaikan komponen elektronik memiliki risiko teknis bawaan yang terkadang di luar kendali.",
  },
  {
    title: "Pengecekan Gratis (Free Diagnostic)",
    desc: "Kami tidak memungut biaya pengecekan atau diagnosa. Apabila setelah dilakukan pengecekan pelanggan memutuskan untuk membatalkan perbaikan (misalnya karena estimasi biaya tidak disetujui), unit akan dirakit kembali dan dikembalikan tanpa dikenakan biaya apa pun.",
  },
  {
    title: "Garansi Perbaikan",
    desc: "Garansi servis berlaku selama 30 Hari terhitung sejak unit selesai diperbaiki atau diambil. Garansi ini hanya berlaku untuk jenis keluhan dan pergantian suku cadang yang sama.",
  },
  {
    title: "Klaim & Batalnya Garansi (Void)",
    desc: "Garansi otomatis hangus atau tidak berlaku apabila unit kembali dengan keluhan/kerusakan pada komponen yang berbeda dari riwayat perbaikan sebelumnya. Garansi juga batal jika ditemukan indikasi kelalaian pemakaian (human error), seperti cacat fisik (jatuh, terbentur, pecah), atau indikasi unit terkena cairan setelah perbaikan selesai.",
  },
  {
    title: "Keamanan Unit & Kejadian Tak Terduga",
    desc: "Kami berkomitmen penuh untuk menjaga keamanan unit Anda selama berada di bengkel kami. Namun, apabila terjadi kejadian luar biasa di luar kendali kami (force majeure) seperti bencana alam, kebakaran, atau musibah tak terduga lainnya, maka segala bentuk penyelesaian akan dibicarakan secara musyawarah dan kekeluargaan demi menemukan solusi terbaik bagi kedua belah pihak.",
  },
];

const GOODS_TERMS_BASE = [
  {
    title: "Ketersediaan Stok & Waktu Pengadaan",
    desc: "Barang ready stock dikirim/diserahkan dalam 1–2 hari kerja setelah pesanan dikonfirmasi. Untuk barang khusus/inden, estimasi waktu pengadaan akan diinformasikan terlebih dahulu.",
  },
  {
    title: "Ketentuan Garansi Barang",
    desc: "Seluruh barang baru dan komponen suku cadang dilindungi garansi resmi distributor/toko sesuai masa garansi masing-masing produk, dengan syarat segel utuh, fisik tidak cacat/terbakar/terkena cairan, dan disertai bukti transaksi.",
  },
  {
    title: "Pemeriksaan & Retur Barang",
    desc: "Pelanggan atau perwakilan instansi wajib memeriksa kondisi dan kelengkapan barang saat serah terima. Klaim ketidaksesuaian jumlah atau cacat pabrik wajib dilaporkan maksimal 2×24 jam setelah barang diterima.",
  },
];

export const QUOTATION_DP_THRESHOLD = 1000000;
export const QUOTATION_DP_RATE = 0.2;

export function getQuotationPaymentTerms(grandTotal: number) {
  const total = Math.max(0, Number(grandTotal) || 0);
  const requiresDp = total > QUOTATION_DP_THRESHOLD;
  const dpAmount = requiresDp ? Math.round(total * QUOTATION_DP_RATE) : 0;

  return {
    requiresDp,
    dpAmount,
    title: requiresDp ? "Ketentuan Pembayaran (DP)" : "Ketentuan Pembayaran",
    description: requiresDp
      ? `Wajib melakukan Uang Muka / Down Payment (DP) sebesar 20% dari total nominal penawaran (sebesar ${formatRupiah(
          dpAmount
        )}), dan sisa pelunasan dilakukan saat pengambilan unit / penyerahan barang.`
      : "Pembayaran dapat dilakukan secara penuh (100%) setelah pengerjaan selesai / saat penyerahan barang.",
  };
}

export function formatRupiah(num: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(num || 0);
}

export function safeFormatDateId(
  dateStr?: string | null,
  pattern = "dd MMMM yyyy"
): string {
  if (!dateStr) return "-";
  try {
    const parsed = parseISO(dateStr);
    if (!Number.isNaN(parsed.getTime())) {
      return format(parsed, pattern, { locale: idLocale });
    }
    const d = new Date(dateStr);
    if (!Number.isNaN(d.getTime())) {
      return format(d, pattern, { locale: idLocale });
    }
  } catch {}
  return dateStr;
}

export function getQuotationPdfFilename(quote: FinanceQuotation): string {
  const rawCompany = (
    quote.customer_company ||
    quote.customer_name ||
    "Penawaran"
  ).trim();
  const safeCompany = rawCompany.replace(/[\\/:*?"<>|]/g, "-");
  const safeNumber = (quote.quotation_number || "")
    .trim()
    .replace(/[\\/:*?"<>|]/g, "-");
  return safeNumber ? `${safeCompany} - ${safeNumber}` : safeCompany;
}

export function sendQuotationWhatsApp(
  quote: FinanceQuotation,
  financeSettings: FinanceSettings
) {
  if (!quote.customer_phone) {
    toast.error("Nomor WhatsApp pelanggan tidak tersedia");
    return;
  }
  const cleanPhone = quote.customer_phone.replace(/\D/g, "");
  const formattedPhone = cleanPhone.startsWith("0")
    ? `62${cleanPhone.slice(1)}`
    : cleanPhone;

  const isGoods =
    quote.quotation_type === "goods" ||
    (!quote.ticket_id && !quote.ticket_number);

  const recipientLabel = quote.customer_company
    ? `${quote.customer_company} (UP: ${quote.customer_name})`
    : quote.customer_name;

  const itemsPreview = quote.items
    .slice(0, 6)
    .map(
      (it) =>
        `• ${it.description} (${it.quantity} ${it.unit || "Pcs"}) = ${formatRupiah(
          it.subtotal
        )}`
    )
    .join("\n");

  const bankInfo = `\n🏦 *Informasi Pembayaran:*\nBank ${financeSettings.bank_name} • No. Rek: *${financeSettings.bank_account_number}*\na.n. *${financeSettings.bank_account_holder}*\n`;

  const taxSummary = quote.is_tax_active
    ? `🧾 *${quote.tax_type || "PPN"}${
        quote.tax_rate ? ` (${quote.tax_rate}%)` : ""
      }:* ${
        (quote.tax_amount || 0) > 0 &&
        quote.grand_total <
          Math.max(0, quote.subtotal - (quote.total_discount || 0))
          ? "-"
          : "+"
      }${formatRupiah(quote.tax_amount || 0)}\n`
    : "";

  const paymentTerms = getQuotationPaymentTerms(quote.grand_total);
  const dpWaNote = paymentTerms.requiresDp
    ? `💳 *Ketentuan DP (20%):* Wajib DP ${formatRupiah(paymentTerms.dpAmount)}, sisa pelunasan saat pengambilan/penyerahan.\n`
    : `💳 *Ketentuan Pembayaran:* Pembayaran penuh (100%) setelah pengerjaan selesai / saat penyerahan.\n`;

  const bodyMessage = isGoods
    ? `Yth. *${recipientLabel}*,\n\n` +
      `Bersama ini kami dari *Zona Service Balikpapan* mengirimkan *Surat Penawaran Harga Barang & Komponen*:\n\n` +
      `📄 *Nomor Penawaran:* ${quote.quotation_number}\n` +
      `📅 *Tanggal:* ${quote.date}\n` +
      `⏳ *Masa Berlaku:* 14 Hari Kalender (s/d ${quote.valid_until})\n\n` +
      `*Rincian Penawaran:*\n${itemsPreview}\n\n` +
      taxSummary +
      `💰 *Total Penawaran:* ${formatRupiah(quote.grand_total)}\n` +
      dpWaNote +
      bankInfo +
      `\nMohon konfirmasi apabila penawaran pengadaan barang ini disetujui agar dapat segera kami proses. Terima kasih! 🙏\n\n` +
      `*Zona Service Balikpapan*\n` +
      `Jalan Karya Mukti II No 28 RT 26\n` +
      `WhatsApp: 0851-1708-1297 | Email: zonaservicebalikpapan@gmail.com`
    : `Yth. Bapak/Ibu/Instansi *${recipientLabel}*,\n\n` +
      `Sehubungan dengan pengecekan unit *${quote.device_info}* dengan No. Tiket *#${quote.ticket_number}*, kami dari *Zona Service Balikpapan* telah menerbitkan *Surat Penawaran Resmi*:\n\n` +
      `📄 *Nomor Penawaran:* ${quote.quotation_number}\n` +
      `📅 *Tanggal:* ${quote.date}\n` +
      `⏳ *Masa Berlaku:* 14 Hari Kalender (s/d ${quote.valid_until})\n` +
      taxSummary +
      `💰 *Total Estimasi Biaya:* ${formatRupiah(quote.grand_total)}\n` +
      dpWaNote +
      bankInfo +
      `\n🔍 Pantau detail progres & rincian servis melalui:\n👉 ${window.location.origin}/track/${quote.ticket_number}\n\n` +
      `Mohon informasikan kepada kami apabila penawaran ini telah disetujui agar teknisi kami dapat segera melanjutkan pengerjaan unit. Terima kasih! 🙏\n\n` +
      `*Zona Service Balikpapan*\n` +
      `Jalan Karya Mukti II No 28 RT 26\n` +
      `WhatsApp: 0851-1708-1297 | Email: zonaservicebalikpapan@gmail.com`;

  window.open(
    `https://wa.me/${formattedPhone}?text=${encodeURIComponent(bodyMessage)}`,
    "_blank"
  );
}

export function printQuotationA4(quote: FinanceQuotation) {
  printDomElementInIframe({
    elementId: "printable-quotation",
    documentTitle: getQuotationPdfFilename(quote),
    wrapperId: "quotation-print-sheet",
    paperWidthCss: "210mm",
    pageCss: `
      @page {
        size: A4 portrait;
        margin: 8mm 12mm 8mm 12mm;
      }
    `,
    extraPrintCss: `
      #quotation-print-sheet > #printable-quotation {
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

// ─────────────────────────────────────────────────────────────
// DOKUMEN SURAT PENAWARAN RESMI (FORMAT A4)
// ─────────────────────────────────────────────────────────────
export function QuotationDocumentView({
  quote,
  settings,
}: {
  quote: FinanceQuotation;
  settings: FinanceSettings;
}) {
  const { user, profile, roles } = useAuth();
  const isGoods =
    quote.quotation_type === "goods" ||
    (!quote.ticket_id && !quote.ticket_number);

  const companyTrim = quote.customer_company?.trim() || "";
  const nameTrim = quote.customer_name?.trim() || "";
  const hasDistinctCompany = Boolean(
    companyTrim && companyTrim.toLowerCase() !== nameTrim.toLowerCase()
  );
  const primaryRecipient = hasDistinctCompany
    ? `${companyTrim} (UP: ${nameTrim})`
    : companyTrim || nameTrim || "-";

  const signatureUrl =
    (quote.digital_signature_url ?? settings.digital_signature_url ?? "").trim() ||
    null;

  const activeFullName =
    profile?.full_name?.trim() ||
    profile?.username?.trim() ||
    user?.email?.split("@")[0] ||
    "";
  const activeRole = resolvePrimaryRole(roles, profile?.requested_role);

  const signerName =
    quote.signer_name || activeFullName || settings.signer_name || "Petugas";
  const signerRole =
    quote.signer_role || activeRole || settings.signer_title || "Staff";

  const paymentTerms = getQuotationPaymentTerms(quote.grand_total);
  const termsList = isGoods
    ? [{ title: paymentTerms.title, desc: paymentTerms.description }, ...GOODS_TERMS_BASE]
    : [{ title: paymentTerms.title, desc: paymentTerms.description }, ...OFFICIAL_TERMS];

  const rightQrValue =
    !isGoods && quote.ticket_number
      ? `${window.location.origin}/track/${quote.ticket_number}`
      : `https://wa.me/6285117081297?text=${encodeURIComponent(
          `Konfirmasi Penawaran ${quote.quotation_number}`
        )}`;

  return (
    <div className="font-sans text-xs leading-relaxed text-black">
      {/* A. Kop Surat Resmi Toko */}
      <div className="flex items-center justify-between pb-2.5 border-b-2 border-black mb-3 gap-3">
        <div className="w-14 h-14 flex items-center justify-center shrink-0">
          <QRCodeSVG
            value="https://wa.me/6285117081297"
            size={52}
            bgColor="#ffffff"
            fgColor="#000000"
            level="M"
          />
        </div>

        <div className="text-center flex-1">
          <h1 className="text-lg font-black tracking-wider uppercase text-black leading-tight">
            ZONA SERVICE BALIKPAPAN
          </h1>
          <p className="text-[10px] font-semibold text-neutral-800 mt-0.5">
            Spesialis Service Laptop, Komputer, Maintenance & Pengadaan Barang / Komponen
          </p>
          <p className="text-[9px] text-neutral-600 mt-0.5">
            Jalan Karya Mukti II No 28 RT 26 • WhatsApp: 0851-1708-1297 • Email: zonaservicebalikpapan@gmail.com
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

      {/* Judul Surat & Nomor Penawaran */}
      <div className="text-center mb-3">
        <h2 className="text-sm font-bold uppercase tracking-wide border-b border-black inline-block pb-0.5">
          {isGoods
            ? "SURAT PENAWARAN HARGA BARANG & KOMPONEN"
            : "SURAT PENAWARAN BIAYA PERBAIKAN"}
        </h2>
        <p className="text-[9.5px] font-mono mt-0.5 font-semibold text-neutral-800">
          Nomor: {quote.quotation_number}
        </p>
      </div>

      {/* B. Header Tujuan Surat */}
      <div className="flex justify-between items-start mb-3 text-[10px] gap-4">
        <div className="flex-1 min-w-0">
          <table className="text-left text-[10px]">
            <tbody>
              <tr>
                <td className="w-24 font-semibold align-top text-neutral-700">
                  Kepada Yth.
                </td>
                <td className="font-bold text-black text-[11px]">
                  : {primaryRecipient}
                  {quote.customer_phone?.trim() && (
                    <span className="block text-[9.5px] font-normal text-neutral-700 mt-0.5">
                      Telp / WA: {quote.customer_phone.trim()}
                    </span>
                  )}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="text-right shrink-0">
          <table className="text-right text-[10px] ml-auto">
            <tbody>
              <tr>
                <td className="font-semibold text-neutral-700">Tanggal Surat:</td>
                <td className="font-bold pl-2">
                  {safeFormatDateId(quote.date || quote.created_at, "dd MMMM yyyy")}
                </td>
              </tr>
              <tr>
                <td className="font-semibold text-neutral-700">Berlaku s/d:</td>
                <td className="font-bold text-neutral-800 pl-2">
                  {safeFormatDateId(quote.valid_until, "dd MMMM yyyy")}
                </td>
              </tr>
              {!isGoods && quote.ticket_number ? (
                <tr>
                  <td className="font-semibold text-neutral-700">ID Tiket Servis:</td>
                  <td className="font-mono font-bold text-black pl-2">
                    #{quote.ticket_number}
                  </td>
                </tr>
              ) : (
                <tr>
                  <td className="font-semibold text-neutral-700">Kategori:</td>
                  <td className="font-bold text-black pl-2">
                    Pengadaan Barang / Retail
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* C. Paragraf Pembuka */}
      <div className="mb-2.5 text-[10px] leading-relaxed text-justify">
        <p>
          Dengan hormat,
          <br />
          Bersama surat ini, kami dari <strong>Zona Service Balikpapan</strong> mengajukan
          penawaran harga untuk{" "}
          <strong>
            {isGoods ? "Pengadaan Barang & Komponen" : "Perbaikan Unit Servis"}
          </strong>{" "}
          dengan rincian sebagai berikut:
        </p>
      </div>

      {/* Identitas Unit & Diagnosa (Khusus Servis) */}
      {!isGoods && (
        <div className="mb-3">
          <h3 className="font-bold text-[9.5px] uppercase bg-neutral-100 px-1.5 py-0.5 border border-black mb-1">
            A. IDENTITAS PERANGKAT & HASIL DIAGNOSA AWAL
          </h3>
          <table className="w-full text-[10px] border-collapse border border-black">
            <tbody>
              <tr>
                <td className="border border-black p-1 font-semibold bg-neutral-50 w-1/4">
                  Perangkat & Tipe
                </td>
                <td className="border border-black p-1 font-medium">
                  {quote.device_info || "-"}
                </td>
                <td className="border border-black p-1 font-semibold bg-neutral-50 w-1/5">
                  No. Seri / SN
                </td>
                <td className="border border-black p-1 font-mono">
                  {quote.serial_number || "-"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-semibold bg-neutral-50">
                  Keluhan / Kerusakan
                </td>
                <td className="border border-black p-1" colSpan={3}>
                  {quote.damage_description || "-"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-semibold bg-neutral-50">
                  Hasil Diagnosa Teknisi
                </td>
                <td className="border border-black p-1" colSpan={3}>
                  {quote.technician_diagnosis || "Pemeriksaan teknis selesai."}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* Tabel Rincian */}
      <div className="mb-3">
        <h3 className="font-bold text-[9.5px] uppercase bg-neutral-100 px-1.5 py-0.5 border border-black mb-1">
          {isGoods
            ? "A. RINCIAN PENAWARAN BARANG & KOMPONEN"
            : "B. RINCIAN ESTIMASI BIAYA & KOMPONEN"}
        </h3>
        <table className="w-full text-[10px] border-collapse border border-black">
          <thead>
            <tr className="bg-neutral-100 text-center font-bold">
              <th className="border border-black p-1 w-8">No</th>
              <th className="border border-black p-1 text-left">
                Deskripsi ({isGoods ? "Nama Barang / Komponen" : "Nama Barang / Jasa Servis"})
              </th>
              <th className="border border-black p-1 w-11">Qty</th>
              <th className="border border-black p-1 w-14">Satuan</th>
              <th className="border border-black p-1 w-24 text-right">
                Harga Satuan (Rp)
              </th>
              <th className="border border-black p-1 w-24 text-right">
                Total (Rp)
              </th>
            </tr>
          </thead>
          <tbody>
            {quote.items.map((it, idx) => {
              const isCancelled = it.status === "cancelled";
              return (
                <tr key={idx} className={isCancelled ? "bg-red-50/40 text-neutral-400" : ""}>
                  <td className="border border-black p-1 text-center font-mono">
                    {idx + 1}
                  </td>
                  <td className="border border-black p-1">
                    <span className={`font-medium ${isCancelled ? "line-through" : ""}`}>
                      {it.description}
                    </span>
                    {isCancelled && (
                      <span className="ml-1.5 text-[8.5px] font-bold text-red-600 uppercase">
                        [Dibatalkan]
                      </span>
                    )}
                    {it.is_sparepart && !isCancelled && (
                      <span className="text-[8.5px] text-neutral-500 block italic">
                        Komponen / Suku Cadang
                      </span>
                    )}
                    {(it.item_discount || 0) > 0 && !isCancelled && (
                      <span className="text-[8.5px] text-neutral-700 block italic">
                        Potongan / Diskon item: -{formatRupiah(it.item_discount || 0)}
                      </span>
                    )}
                  </td>
                  <td className={`border border-black p-1 text-center font-mono ${isCancelled ? "line-through" : ""}`}>
                    {it.quantity}
                  </td>
                  <td className={`border border-black p-1 text-center ${isCancelled ? "line-through" : ""}`}>
                    {it.unit || (isGoods ? "Pcs" : it.is_sparepart ? "Pcs" : "Jasa")}
                  </td>
                  <td className={`border border-black p-1 text-right font-mono ${isCancelled ? "line-through" : ""}`}>
                    {formatRupiah(it.unit_price)}
                  </td>
                  <td className="border border-black p-1 text-right font-mono font-semibold">
                    {isCancelled ? (
                      <span className="line-through">{formatRupiah(it.subtotal)}</span>
                    ) : (
                      formatRupiah(it.subtotal)
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td
                colSpan={5}
                className="border border-black p-1 text-right font-semibold bg-neutral-50"
              >
                Subtotal:
              </td>
              <td className="border border-black p-1 text-right font-mono font-semibold bg-neutral-50">
                {formatRupiah(quote.subtotal)}
              </td>
            </tr>
            {quote.total_discount > 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="border border-black p-1 text-right font-semibold bg-neutral-50"
                >
                  Diskon Tambahan:
                </td>
                <td className="border border-black p-1 text-right font-mono font-semibold text-neutral-800 bg-neutral-50">
                  -{formatRupiah(quote.total_discount)}
                </td>
              </tr>
            )}
            {quote.is_tax_active &&
              (() => {
                const netBeforeTax = Math.max(
                  0,
                  quote.subtotal - (quote.total_discount || 0)
                );
                const isDeduct =
                  (quote.tax_amount || 0) > 0 && quote.grand_total < netBeforeTax;
                const rateNum = Number(quote.tax_rate || 0);
                const taxLabel = `${quote.tax_type || "PPN"}${
                  rateNum > 0 ? ` (${rateNum}%)` : ""
                }:`;
                return (
                  <tr>
                    <td
                      colSpan={5}
                      className="border border-black p-1 text-right font-semibold bg-neutral-50"
                    >
                      {taxLabel}
                    </td>
                    <td className="border border-black p-1 text-right font-mono font-semibold text-neutral-900 bg-neutral-50">
                      {isDeduct ? "-" : "+"}
                      {formatRupiah(quote.tax_amount || 0)}
                    </td>
                  </tr>
                );
              })()}
            <tr className="bg-neutral-100 font-bold text-[10.5px]">
              <td colSpan={5} className="border border-black p-1.5 text-right uppercase">
                GRAND TOTAL PENAWARAN:
              </td>
              <td className="border border-black p-1.5 text-right font-mono text-xs">
                {formatRupiah(quote.grand_total)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {quote.notes && (
        <div className="mb-2.5 p-1.5 border border-black bg-neutral-50 text-[9.5px]">
          <span className="font-bold">Catatan Penawaran: </span>
          <span>{quote.notes}</span>
        </div>
      )}

      {/* D. Informasi Pembayaran & Ketentuan DP */}
      <div
        className="mb-2.5 p-2 border border-black bg-neutral-50 text-[9.5px] space-y-1.5"
        style={{ pageBreakInside: "avoid", breakInside: "avoid" }}
      >
        <p className="font-bold uppercase text-[9px] border-b border-neutral-400 pb-0.5">
          INFORMASI & SYARAT PEMBAYARAN RESMI (TRANSFER BANK)
        </p>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <span className="text-neutral-600 block text-[8.5px]">Bank</span>
            <span className="font-bold text-black">
              {settings.bank_name || "Bank Mandiri"}
            </span>
          </div>
          <div>
            <span className="text-neutral-600 block text-[8.5px]">Nomor Rekening</span>
            <span className="font-mono font-bold text-black">
              {settings.bank_account_number || "1490013639838"}
            </span>
          </div>
          <div>
            <span className="text-neutral-600 block text-[8.5px]">Atas Nama</span>
            <span className="font-bold text-black">
              {settings.bank_account_holder || "BAMBANG HARMOKO"}
            </span>
          </div>
        </div>
        <div className="pt-1 border-t border-neutral-300 text-[9px] leading-snug">
          <span className="font-bold">{paymentTerms.title}: </span>
          <span>{paymentTerms.description}</span>
        </div>
      </div>

      {/* E. Masa Berlaku & Syarat Ketentuan */}
      <div className="mb-2 p-1.5 bg-neutral-50 border border-black text-[9px] space-y-0.5">
        <p className="font-bold">⏳ MASA BERLAKU PENAWARAN:</p>
        <p>
          Penawaran ini berlaku selama <strong>14 (empat belas) hari kalender</strong> sejak
          tanggal surat diterbitkan (berlaku s/d{" "}
          <strong>{safeFormatDateId(quote.valid_until, "dd MMMM yyyy")}</strong>). Apabila
          persetujuan diterima setelah batas waktu tersebut, harga dan ketersediaan barang/komponen
          dapat menyesuaikan kondisi terkini.
        </p>
      </div>

      <div
        className="mb-2 text-[8.5px] leading-tight"
        style={{ pageBreakInside: "avoid", breakInside: "avoid" }}
      >
        <h3 className="font-bold text-[9px] uppercase border-b border-black pb-0.5 mb-1">
          {isGoods
            ? "B. SYARAT & KETENTUAN PEMBAYARAN SERTA GARANSI BARANG"
            : "C. SYARAT & KETENTUAN PEMBAYARAN SERTA LAYANAN SERVIS"}
        </h3>
        <ol className="list-decimal pl-3 space-y-0.5 text-neutral-800">
          {termsList.map((term, tIdx) => (
            <li key={tIdx}>
              <strong>{term.title}:</strong> {term.desc}
            </li>
          ))}
        </ol>
      </div>

      {/* F. Blok Tanda Tangan */}
      <div
        className="mt-2.5 pt-2 border-t border-black"
        style={{ pageBreakInside: "avoid", breakInside: "avoid" }}
      >
        <table className="w-full text-center text-[10px]">
          <tbody>
            <tr>
              <td className="w-1/2 align-top">
                <p className="font-bold">Disetujui Oleh,</p>
                <p className="text-neutral-700 font-semibold">
                  {companyTrim || "Pelanggan / Pihak Pemesan"}
                </p>
                <div className="h-16" />
              </td>
              <td className="w-1/2 align-top">
                <p className="font-bold">Hormat Kami,</p>
                <p className="text-neutral-700 font-semibold">Zona Service Balikpapan</p>
                <div className="h-16 flex items-center justify-center px-4">
                  {signatureUrl ? (
                    <img
                      src={signatureUrl}
                      alt="Tanda Tangan Digital Zona Service"
                      className="max-h-14 max-w-[160px] object-contain mx-auto"
                    />
                  ) : null}
                </div>
              </td>
            </tr>
            <tr>
              <td>
                <p className="font-bold underline">
                  ( {nameTrim || companyTrim || "Nama / Stempel Instansi"} )
                </p>
                <p className="text-[9px] text-neutral-600">
                  {companyTrim
                    ? `${companyTrim} • Nama / Stempel Instansi`
                    : "Customer / Pelanggan"}
                </p>
              </td>
              <td>
                <p className="font-bold underline">( {signerName} )</p>
                <p className="text-[9px] text-neutral-600">{signerRole}</p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface QuotationPreviewDialogProps {
  quotation: FinanceQuotation | null;
  settings: FinanceSettings;
  onClose: () => void;
  onOpenSignatureSettings?: () => void;
  onEdit?: (quote: FinanceQuotation) => void;
  onApprove?: (quote: FinanceQuotation) => void;
  onReject?: (quote: FinanceQuotation) => void;
  onToggleItemStatus?: (
    quote: FinanceQuotation,
    itemId: string,
    nextStatus: "approved" | "cancelled"
  ) => Promise<void> | void;
  showManagementLink?: boolean;
}

export function QuotationPreviewDialog({
  quotation,
  settings,
  onClose,
  onOpenSignatureSettings,
  onEdit,
  onApprove,
  onReject,
  onToggleItemStatus,
  showManagementLink = false,
}: QuotationPreviewDialogProps) {
  const [togglingItemId, setTogglingItemId] = useState<string | null>(null);
  // Keep document.title synced with "<Company> - <QuotationNumber>"
  useEffect(() => {
    if (!quotation) return;
    const prevTitle = document.title;
    document.title = getQuotationPdfFilename(quotation);
    return () => {
      document.title = prevTitle;
    };
  }, [quotation]);

  return (
    <>
      {quotation && (
        <div className="hidden print:block text-black bg-white w-full p-0 m-0">
          <QuotationDocumentView quote={quotation} settings={settings} />
        </div>
      )}

      <Dialog open={!!quotation} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="max-w-4xl max-h-[95vh] flex flex-col p-0 overflow-hidden bg-background print:hidden">
          <DialogHeader className="p-4 pr-10 border-b bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" />
                Pratinjau Surat Penawaran Resmi (Format A4)
              </DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Nomor:{" "}
                <span className="font-mono font-semibold">
                  {quotation?.quotation_number}
                </span>{" "}
                • Berlaku 14 Hari Kalender
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {onOpenSignatureSettings && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1"
                  onClick={onOpenSignatureSettings}
                  title="Ubah Tanda Tangan Digital / Rekening"
                >
                  <PenTool className="h-3.5 w-3.5" /> TTD Digital
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1 text-success border-success/30 hover:bg-success/10"
                onClick={() =>
                  quotation && sendQuotationWhatsApp(quotation, settings)
                }
              >
                <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
              </Button>
              <Button
                size="sm"
                className="gradient-primary h-8 text-xs gap-1 shadow-sm"
                onClick={() => quotation && printQuotationA4(quotation)}
              >
                <Printer className="h-3.5 w-3.5" /> Cetak / Simpan PDF (A4)
              </Button>
            </div>
          </DialogHeader>

          {/* Partial Item Cancellation Bar for Pending Quotations */}
          {quotation?.status === "sent" &&
            onToggleItemStatus &&
            (quotation.items?.length || 0) > 0 && (
              <div className="px-4 py-2.5 border-b bg-amber-500/5 text-xs space-y-2 print:hidden">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    Kelola Persetujuan Item Parsial (Pending Konfirmasi):
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Batalkan item tertentu bila pelanggan hanya menyetujui sebagian item — total otomatis dihitung ulang.
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {quotation.items.map((it) => {
                    const isCancelled = it.status === "cancelled";
                    const busy = togglingItemId === it.id;
                    return (
                      <Button
                        key={it.id}
                        type="button"
                        size="sm"
                        variant={isCancelled ? "outline" : "secondary"}
                        disabled={busy}
                        onClick={async () => {
                          if (!it.id) return;
                          setTogglingItemId(it.id);
                          try {
                            await onToggleItemStatus(
                              quotation,
                              it.id,
                              isCancelled ? "approved" : "cancelled"
                            );
                          } finally {
                            setTogglingItemId(null);
                          }
                        }}
                        className={`h-7 text-[11px] gap-1 ${
                          isCancelled
                            ? "border-rose-500/40 text-rose-500 hover:bg-rose-500/10"
                            : "hover:bg-amber-500/15"
                        }`}
                      >
                        {isCancelled ? (
                          <RotateCcw className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <XCircle className="h-3 w-3 text-amber-500" />
                        )}
                        <span className={isCancelled ? "line-through" : ""}>
                          {it.description}
                        </span>
                        <span className="font-mono opacity-80">
                          ({isCancelled ? "Aktifkan" : "Batalkan"})
                        </span>
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}

          {/* A4 Canvas */}
          <div className="flex-1 overflow-auto p-4 sm:p-6 bg-muted/30 flex justify-center">
            {quotation && (
              <div
                id="printable-quotation"
                className="bg-white text-black w-full min-w-[680px] max-w-[794px] shadow-lg rounded-sm border border-neutral-300 p-8 font-sans text-xs leading-relaxed h-fit print:border-0 print:shadow-none print:p-0 print:min-w-0 print:max-w-none print:rounded-none"
                style={{ minHeight: "1050px" }}
              >
                <QuotationDocumentView quote={quotation} settings={settings} />
              </div>
            )}
          </div>

          <DialogFooter className="p-3 border-t bg-muted/20 flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              {showManagementLink && (
                <Button size="sm" variant="outline" asChild className="text-xs gap-1">
                  <Link to="/dashboard/finance/documents?tab=quotations">
                    <ExternalLink className="h-3.5 w-3.5" /> Kelola di Kelola Penawaran & Struk
                  </Link>
                </Button>
              )}
              {quotation?.status !== "approved" &&
                quotation?.status !== "invoiced" &&
                !quotation?.is_invoiced &&
                onEdit && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs gap-1"
                  onClick={() => quotation && onEdit(quotation)}
                >
                  <Edit className="h-3.5 w-3.5" /> Edit / Pajak
                </Button>
              )}
              {quotation &&
              (quotation.is_invoiced ||
                quotation.status === "invoiced" ||
                quotation.invoice_id) ? (
                <Button
                  size="sm"
                  variant="outline"
                  asChild
                  className="text-xs border-emerald-500/40 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 gap-1 font-semibold"
                >
                  <Link
                    to={`/dashboard/finance/documents?tab=invoices&invoiceId=${encodeURIComponent(
                      quotation.invoice_id || quotation.invoice_number || ""
                    )}`}
                  >
                    <Receipt className="h-3.5 w-3.5" />
                    Lihat Struk {quotation.invoice_number ? `#${quotation.invoice_number}` : ""}
                  </Link>
                </Button>
              ) : quotation?.status === "approved" ? (
                <Button
                  size="sm"
                  asChild
                  className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1 font-semibold"
                >
                  <Link
                    to={`/dashboard/finance/pos?tab=pos&quotationId=${encodeURIComponent(
                      quotation.id
                    )}`}
                  >
                    <Receipt className="h-3.5 w-3.5" /> Cetak Struk / Buat Nota
                  </Link>
                </Button>
              ) : null}
              {quotation?.status === "sent" && onApprove && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs text-success border-success/30 hover:bg-success/10 gap-1"
                  onClick={() => quotation && onApprove(quotation)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Pelanggan Menyetujui
                </Button>
              )}
              {quotation?.status === "sent" && onReject && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs text-destructive border-destructive/30 hover:bg-destructive/10 gap-1"
                  onClick={() => quotation && onReject(quotation)}
                >
                  <XCircle className="h-3.5 w-3.5" /> Pelanggan Menolak
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={onClose}>
                Tutup
              </Button>
              <Button
                size="sm"
                className="gradient-primary"
                onClick={() => quotation && printQuotationA4(quotation)}
              >
                <Printer className="h-3.5 w-3.5 mr-1" /> Cetak / Simpan PDF
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
