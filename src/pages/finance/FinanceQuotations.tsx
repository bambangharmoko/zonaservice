import { useState, useEffect, useMemo, useRef } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import {
  financeService,
  FinanceQuotation,
  FinanceProduct,
  FinanceSavedCustomer,
  FinanceSettings,
  TicketSparepart,
  isQuotationActive,
  isQuotationExpired,
} from "@/services/financeService";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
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
  Search,
  Plus,
  Trash2,
  Printer,
  FileText,
  CheckCircle2,
  XCircle,
  MessageCircle,
  RefreshCw,
  Building2,
  Clock,
  ArrowRight,
  Eye,
  Info,
  Package,
  Wrench,
  PenTool,
  Users,
  Check,
  ShoppingCart,
  Edit,
  Percent,
} from "lucide-react";
import { toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";
import { format, parseISO } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { SignaturePadDialog } from "@/components/finance/SignaturePadDialog";

// ─────────────────────────────────────────────────────────────
// Syarat & Ketentuan Resmi Servis (Sama dengan Tanda Terima Awal)
// ─────────────────────────────────────────────────────────────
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

// ─────────────────────────────────────────────────────────────
// Syarat & Ketentuan Pengadaan Barang / Corporate Purchase
// ─────────────────────────────────────────────────────────────
const GOODS_TERMS = [
  {
    title: "Pembayaran & Pemesanan",
    desc: "Pemesanan / pengadaan barang diproses setelah surat penawaran disetujui (PO / konfirmasi tertulis) dan dilakukan pembayaran uang muka (DP) atau pelunasan ke rekening resmi yang tercantum di atas.",
  },
  {
    title: "Ketersediaan Stok & Waktu Pengadaan",
    desc: "Barang ready stock dikirim/diserahkan dalam 1–2 hari kerja setelah pembayaran dikonfirmasi. Untuk barang khusus/inden, estimasi waktu pengadaan akan diinformasikan terlebih dahulu.",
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

const UNIT_PRESETS = ["Pcs", "Unit", "Set", "Paket", "Box", "Roll", "Meter", "Jasa"];

function formatRupiah(num: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(num || 0);
}

function safeFormatDateId(dateStr?: string | null, pattern = "dd MMMM yyyy"): string {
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
  } catch { }
  return dateStr;
}

function getQuotationPdfFilename(quote: FinanceQuotation): string {
  const rawCompany = (quote.customer_company || quote.customer_name || "Penawaran").trim();
  const safeCompany = rawCompany.replace(/[\\/:*?"<>|]/g, "-");
  const safeNumber = (quote.quotation_number || "").trim().replace(/[\\/:*?"<>|]/g, "-");
  return safeNumber ? `${safeCompany} - ${safeNumber}` : safeCompany;
}

interface QuotationItemDraft {
  product_id?: string | null;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  item_discount: number;
  is_sparepart?: boolean;
}

// ─────────────────────────────────────────────────────────────
// DOKUMEN SURAT PENAWARAN RESMI (FORMAT A4)
// ─────────────────────────────────────────────────────────────
function QuotationDocumentView({
  quote,
  settings,
}: {
  quote: FinanceQuotation;
  settings: FinanceSettings;
}) {
  const isGoods =
    quote.quotation_type === "goods" ||
    (!quote.ticket_id && !quote.ticket_number);

  const primaryRecipient = quote.customer_company?.trim()
    ? quote.customer_company.trim()
    : quote.customer_name;

  const signatureUrl =
    quote.digital_signature_url ?? settings.digital_signature_url ?? null;
  const signerName =
    quote.signer_name || settings.signer_name || "Bambang Harmoko";
  const signerTitle = settings.signer_title || "Finance";

  const rightQrValue =
    !isGoods && quote.ticket_number
      ? `${window.location.origin}/track/${quote.ticket_number}`
      : `https://wa.me/6285183267911?text=${encodeURIComponent(
        `Konfirmasi Penawaran ${quote.quotation_number}`
      )}`;

  return (
    <div className="font-sans text-xs leading-relaxed text-black">
      {/* A. Kop Surat Resmi Toko (Statis & Otomatis) */}
      <div className="flex items-center justify-between pb-2.5 border-b-2 border-black mb-3 gap-3">
        <div className="w-14 h-14 flex items-center justify-center shrink-0">
          <QRCodeSVG
            value="https://wa.me/6285183267911"
            size={52}
            bgColor="#ffffff"
            fgColor="#000000"
            level="M"
          />
        </div>

        <div className="text-center flex-1">
          <h1 className="text-base sm:text-lg font-black tracking-wider uppercase text-black leading-tight">
            ZONA SERVICE BALIKPAPAN
          </h1>
          <p className="text-[10px] font-semibold text-neutral-800 mt-0.5">
            Spesialis Service Laptop, Komputer, Maintenance & Pengadaan Barang / Komponen
          </p>
          <p className="text-[9px] text-neutral-600 mt-0.5">
            Jalan Karya Mukti II No 28 RT 26 • WhatsApp: 0851-8326-7911 • Email: zonaservicebalikpapan@gmail.com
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
        <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wide border-b border-black inline-block pb-0.5">
          {isGoods
            ? "SURAT PENAWARAN HARGA BARANG & KOMPONEN"
            : "SURAT PENAWARAN BIAYA PERBAIKAN"}
        </h2>
        <p className="text-[9.5px] font-mono mt-0.5 font-semibold text-neutral-800">
          Nomor: {quote.quotation_number}
        </p>
      </div>

      {/* B. Header Tujuan Surat (Kepada Yth.) & Metadata Tanggal */}
      <div className="flex justify-between items-start mb-3 text-[10px] gap-4">
        <div className="flex-1 min-w-0">
          <table className="text-left text-[10px]">
            <tbody>
              <tr>
                <td className="w-24 font-semibold align-top text-neutral-700">Kepada Yth.</td>
                <td className="font-bold text-black text-[11px]">
                  : {primaryRecipient}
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

      {/* C. Paragraf Pembuka Resmi */}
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

      {/* Identitas Unit & Diagnosa (Khusus Penawaran Servis) */}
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

      {/* Tabel Rincian (No | Deskripsi | Qty | Satuan | Harga Satuan | Total) */}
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
            {quote.items.map((it, idx) => (
              <tr key={idx}>
                <td className="border border-black p-1 text-center font-mono">
                  {idx + 1}
                </td>
                <td className="border border-black p-1">
                  <span className="font-medium">{it.description}</span>
                  {it.is_sparepart && (
                    <span className="text-[8.5px] text-neutral-500 block italic">
                      Komponen / Suku Cadang
                    </span>
                  )}
                  {(it.item_discount || 0) > 0 && (
                    <span className="text-[8.5px] text-neutral-700 block italic">
                      Potongan / Diskon item: -{formatRupiah(it.item_discount || 0)}
                    </span>
                  )}
                </td>
                <td className="border border-black p-1 text-center font-mono">
                  {it.quantity}
                </td>
                <td className="border border-black p-1 text-center">
                  {it.unit || (isGoods ? "Pcs" : it.is_sparepart ? "Pcs" : "Jasa")}
                </td>
                <td className="border border-black p-1 text-right font-mono">
                  {formatRupiah(it.unit_price)}
                </td>
                <td className="border border-black p-1 text-right font-mono font-semibold">
                  {formatRupiah(it.subtotal)}
                </td>
              </tr>
            ))}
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
            {quote.is_tax_active && (() => {
              const netBeforeTax = Math.max(0, quote.subtotal - (quote.total_discount || 0));
              const isDeduct =
                (quote.tax_amount || 0) > 0 && quote.grand_total < netBeforeTax;
              const rateNum = Number(quote.tax_rate || 0);
              const taxLabel = `${quote.tax_type || "PPN"}${rateNum > 0 ? ` (${rateNum}%)` : ""}:`;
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

      {/* D. Informasi Pembayaran (Payment Details) */}
      <div
        className="mb-2.5 p-2 border border-black bg-neutral-50 text-[9.5px]"
        style={{ pageBreakInside: "avoid", breakInside: "avoid" }}
      >
        <p className="font-bold uppercase text-[9px] border-b border-neutral-400 pb-0.5 mb-1">
          INFORMASI PEMBAYARAN RESMI (TRANSFER BANK)
        </p>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <span className="text-neutral-600 block text-[8.5px]">Bank</span>
            <span className="font-bold text-black">
              {settings.bank_name || "BCA"}
            </span>
          </div>
          <div>
            <span className="text-neutral-600 block text-[8.5px]">Nomor Rekening</span>
            <span className="font-mono font-bold text-black">
              {settings.bank_account_number || "781-562-6567"}
            </span>
          </div>
          <div>
            <span className="text-neutral-600 block text-[8.5px]">Atas Nama</span>
            <span className="font-bold text-black">
              {settings.bank_account_holder || "Bambang Harmoko"}
            </span>
          </div>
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
            ? "B. KETENTUAN GARANSI BARANG & PEMBAYARAN"
            : "C. SYARAT DAN KETENTUAN LAYANAN SERVIS"}
        </h3>
        <ol className="list-decimal pl-3 space-y-0.5 text-neutral-800">
          {(isGoods ? GOODS_TERMS : OFFICIAL_TERMS).map((term, tIdx) => (
            <li key={tIdx}>
              <strong>{term.title}:</strong> {term.desc}
            </li>
          ))}
        </ol>
      </div>

      {/* F. Blok Tanda Tangan & Tanda Tangan Digital */}
      <div
        className="mt-2.5 pt-2 border-t border-black"
        style={{ pageBreakInside: "avoid", breakInside: "avoid" }}
      >
        <table className="w-full text-center text-[10px]">
          <tbody>
            <tr>
              <td className="w-1/2 align-top">
                <p className="font-bold">Disetujui Oleh,</p>
                <p className="text-neutral-700">Pelanggan / Perwakilan Instansi</p>
                <div className="h-16 flex items-center justify-center">
                  <span className="text-[8.5px] text-neutral-400 italic">
                    (Tanda Tangan & Stempel Perusahaan/Instansi)
                  </span>
                </div>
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
                  ) : (
                    <div className="border border-dashed border-neutral-300 rounded px-3 py-1.5 text-[8.5px] text-neutral-400 italic">
                      Slot Tanda Tangan Digital
                    </div>
                  )}
                </div>
              </td>
            </tr>
            <tr>
              <td>
                <p className="font-bold underline">
                  ( {primaryRecipient || "................................................."} )
                </p>
                <p className="text-[9px] text-neutral-600">Perusahaan / Instansi</p>
              </td>
              <td>
                <p className="font-bold underline">
                  ( {signerName} )
                </p>
                <p className="text-[9px] text-neutral-600">
                  {signerTitle} — Zona Service Balikpapan
                </p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export interface QuotationsManagementTabProps {
  embedded?: boolean;
  externalSearch?: string;
  externalTypeFilter?: "all" | "service" | "goods";
  externalStatusFilter?: "all" | "sent" | "approved" | "rejected" | "expired";
  externalStartDate?: string;
  externalEndDate?: string;
  createSignal?: number;
  signatureSignal?: number;
  refreshSignal?: number;
  onQuotationsUpdated?: () => void;
}

export function QuotationsManagementTab({
  embedded = false,
  externalSearch,
  externalTypeFilter,
  externalStatusFilter,
  externalStartDate = "",
  externalEndDate = "",
  createSignal = 0,
  signatureSignal = 0,
  refreshSignal = 0,
  onQuotationsUpdated,
}: QuotationsManagementTabProps) {
  const { user, profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryTicketId = searchParams.get("ticketId");
  const queryPreviewId = searchParams.get("previewId");

  const [quotations, setQuotations] = useState<FinanceQuotation[]>([]);
  const [products, setProducts] = useState<FinanceProduct[]>([]);
  const [savedCustomers, setSavedCustomers] = useState<FinanceSavedCustomer[]>([]);
  const [financeSettings, setFinanceSettings] = useState<FinanceSettings>({
    id: "default",
    digital_signature_url: null,
    signer_name: "Bambang Harmoko",
    signer_title: "Finance",
    bank_name: "BCA",
    bank_account_number: "781-562-6567",
    bank_account_holder: "Bambang Harmoko",
  });

  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "sent" | "approved" | "rejected" | "expired"
  >("all");
  const [typeFilter, setTypeFilter] = useState<"all" | "service" | "goods">("all");

  // Settings Modal (Digital Signature + Bank)
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);

  // Create / Edit form modal state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingQuotation, setEditingQuotation] = useState<FinanceQuotation | null>(null);
  const [quotationType, setQuotationType] = useState<"service" | "goods">("service");

  // Tax Settings State (Default OFF)
  const [isTaxActive, setIsTaxActive] = useState(false);
  const [taxPreset, setTaxPreset] = useState<"PPN" | "PPh 23" | "PPh 21" | "Kustom">("PPN");
  const [customTaxName, setCustomTaxName] = useState("");
  const [taxRate, setTaxRate] = useState<number>(11);
  const [taxOperation, setTaxOperation] = useState<"add" | "deduct">("add");
  const [taxAmountManual, setTaxAmountManual] = useState<number>(0);
  const [isTaxManualOverride, setIsTaxManualOverride] = useState(false);

  // Service Ticket Selector
  const [ticketSelectorOpen, setTicketSelectorOpen] = useState(false);
  const [serviceOrders, setServiceOrders] = useState<any[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [ticketSearch, setTicketSearch] = useState("");
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null);

  // Goods Mode: Customer Autocomplete & Inventory Picker
  const customerSearchRef = useRef<HTMLDivElement>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);
  const [saveNewCustomer, setSaveNewCustomer] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [productPickerOpen, setProductPickerOpen] = useState(false);

  // Form Fields
  const [customerName, setCustomerName] = useState("");
  const [customerCompany, setCustomerCompany] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [deviceInfo, setDeviceInfo] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [accessories, setAccessories] = useState("");
  const [damageDesc, setDamageDesc] = useState("");
  const [techDiagnosis, setTechDiagnosis] = useState("");
  const [quotationItems, setQuotationItems] = useState<QuotationItemDraft[]>([]);
  const [discountType, setDiscountType] = useState<"fixed" | "percent">("fixed");
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [notes, setNotes] = useState("");
  const [savingQuotation, setSavingQuotation] = useState(false);

  // Preview / Print Modal State
  const [previewQuotation, setPreviewQuotation] = useState<FinanceQuotation | null>(null);

  // Approval / Rejection / Delete confirmation
  const [approveConfirmTarget, setApproveConfirmTarget] =
    useState<FinanceQuotation | null>(null);
  const [approving, setApproving] = useState(false);
  const [rejectConfirmTarget, setRejectConfirmTarget] =
    useState<FinanceQuotation | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [deleteConfirmTarget, setDeleteConfirmTarget] =
    useState<FinanceQuotation | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAllData = async () => {
    setLoading(true);
    try {
      const [quotesData, productsData, customersData, settingsData] =
        await Promise.all([
          financeService.getQuotations(),
          financeService.getProducts(),
          financeService.getSavedCustomers(),
          financeService.getFinanceSettings(),
        ]);
      setQuotations(quotesData);
      setProducts(productsData);
      setSavedCustomers(customersData);
      setFinanceSettings(settingsData);
      onQuotationsUpdated?.();
    } catch (err) {
      console.error("Failed to load quotations module data:", err);
      toast.error("Gagal memuat data modul penawaran");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllData();
  }, []);

  useEffect(() => {
    if (createSignal > 0) {
      resetCreateForm("service");
      setCreateModalOpen(true);
    }
  }, [createSignal]);

  useEffect(() => {
    if (signatureSignal > 0) {
      setSignatureModalOpen(true);
    }
  }, [signatureSignal]);

  useEffect(() => {
    if (refreshSignal > 0) {
      loadAllData();
    }
  }, [refreshSignal]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        customerSearchRef.current &&
        !customerSearchRef.current.contains(e.target as Node)
      ) {
        setShowCustomerSuggestions(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // Auto-open for ticketId param if present
  useEffect(() => {
    if (queryTicketId) {
      openCreateForTicketId(queryTicketId);
    }
  }, [queryTicketId]);

  // Auto-open preview modal when navigated from Unified Search (?previewId=...)
  useEffect(() => {
    if (!queryPreviewId || quotations.length === 0) return;
    const match = quotations.find(
      (q) => q.id === queryPreviewId || q.quotation_number === queryPreviewId
    );
    if (match) {
      setPreviewQuotation(match);
      const next = new URLSearchParams(searchParams);
      next.delete("previewId");
      setSearchParams(next, { replace: true });
    }
  }, [queryPreviewId, quotations]);

  const resetCreateForm = (targetType: "service" | "goods" = "service") => {
    setEditingQuotation(null);
    setQuotationType(targetType);
    setSelectedTicket(null);
    setCustomerSearch("");
    setShowCustomerSuggestions(false);
    setSaveNewCustomer(false);
    setCustomerName("");
    setCustomerCompany("");
    setCustomerPhone("");
    setCustomerEmail("");
    setDeviceInfo("");
    setSerialNumber("");
    setAccessories("");
    setDamageDesc("");
    setTechDiagnosis("");
    setQuotationItems([]);
    setDiscountType("fixed");
    setDiscountValue(0);
    setIsTaxActive(false);
    setTaxPreset("PPN");
    setCustomTaxName("");
    setTaxRate(11);
    setTaxOperation("add");
    setTaxAmountManual(0);
    setIsTaxManualOverride(false);
    setNotes("");
    setProductSearch("");
  };

  const openEditQuotation = (quote: FinanceQuotation) => {
    const qType: "service" | "goods" =
      quote.quotation_type === "goods" ||
      (!quote.ticket_id && !quote.ticket_number)
        ? "goods"
        : "service";
    setEditingQuotation(quote);
    setQuotationType(qType);
    setSelectedTicket(
      qType === "service"
        ? {
            id: quote.ticket_id,
            ticket_number: quote.ticket_number,
            customer_name: quote.customer_name,
            customer_phone: quote.customer_phone,
            device_type: quote.device_info,
            status: "Menunggu Persetujuan Pelanggan",
            created_at: quote.created_at,
          }
        : null
    );
    setCustomerName(quote.customer_name || "");
    setCustomerCompany(quote.customer_company || "");
    setCustomerPhone(quote.customer_phone || "");
    setCustomerEmail(quote.customer_email || "");
    setDeviceInfo(quote.device_info || "");
    setSerialNumber(quote.serial_number || "");
    setAccessories(quote.accessories || "");
    setDamageDesc(quote.damage_description || "");
    setTechDiagnosis(quote.technician_diagnosis || "");
    setQuotationItems(
      (quote.items || []).map((it) => ({
        product_id: it.product_id || null,
        description: it.description,
        quantity: it.quantity,
        unit: it.unit || (qType === "goods" ? "Pcs" : "Jasa"),
        unit_price: it.unit_price,
        item_discount: it.item_discount || 0,
        is_sparepart: it.is_sparepart,
      }))
    );
    setDiscountType(quote.discount_type || "fixed");
    setDiscountValue(quote.discount_value || 0);

    // Populate tax fields
    const taxActive = Boolean(quote.is_tax_active);
    setIsTaxActive(taxActive);
    const tType = quote.tax_type || "PPN";
    if (tType === "PPN" || tType === "PPh 23" || tType === "PPh 21") {
      setTaxPreset(tType);
      setCustomTaxName("");
    } else {
      setTaxPreset("Kustom");
      setCustomTaxName(tType);
    }
    const tRate = Number(quote.tax_rate ?? (tType === "PPN" ? 11 : 2));
    setTaxRate(tRate);
    const netBeforeTax = Math.max(0, (quote.subtotal || 0) - (quote.total_discount || 0));
    const isDeduct =
      (quote.tax_amount || 0) > 0 && quote.grand_total < netBeforeTax;
    setTaxOperation(
      isDeduct || (/pph/i.test(tType) && quote.grand_total <= netBeforeTax)
        ? "deduct"
        : "add"
    );
    const savedTaxAmt = Number(quote.tax_amount || 0);
    setTaxAmountManual(savedTaxAmt);
    const autoExpected = Math.round((netBeforeTax * tRate) / 100);
    setIsTaxManualOverride(taxActive && savedTaxAmt !== autoExpected);

    setNotes(quote.notes || "");
    setCreateModalOpen(true);
  };

  const handleSwitchQuotationType = (nextType: "service" | "goods") => {
    if (nextType === quotationType) return;
    resetCreateForm(nextType);
  };

  const openCreateForTicketId = async (tId: string) => {
    try {
      const [orders, custs] = await Promise.all([
        financeService.getServiceOrdersForQuotation(),
        financeService.getSavedCustomers(),
      ]);
      if (custs.length > 0) setSavedCustomers(custs);
      const match = orders.find((o) => o.id === tId || o.ticket_number === tId);
      if (match) {
        if (match.has_active_quotation) {
          toast.warning(
            `Tiket #${match.ticket_number} sedang dalam proses penawaran aktif (${match.active_quotation?.quotation_number}).`
          );
          if (match.active_quotation) {
            setPreviewQuotation(match.active_quotation);
          }
          return;
        }
        if (match.status !== "Menunggu Persetujuan Pelanggan") {
          toast.warning(
            `Tiket #${match.ticket_number} berstatus "${match.status}". Hanya tiket "Menunggu Persetujuan Pelanggan" yang dapat dibuatkan penawaran.`
          );
          return;
        }
        setQuotationType("service");
        handleSelectTicket(match, custs);
        setCreateModalOpen(true);
      } else {
        toast.error("Tiket servis tidak ditemukan");
      }
    } catch (err) {
      console.error("Error finding ticket:", err);
    }
  };

  const handleOpenTicketSelector = async () => {
    setTicketSelectorOpen(true);
    setLoadingOrders(true);
    try {
      const orders = await financeService.getServiceOrdersForQuotation();
      setServiceOrders(orders);
    } catch (err) {
      console.error("Failed to load service orders:", err);
      toast.error("Gagal mengambil data tiket servis");
    } finally {
      setLoadingOrders(false);
    }
  };

  const handleSelectTicket = (
    order: any,
    customersPool: FinanceSavedCustomer[] = savedCustomers
  ) => {
    setSelectedTicket(order);
    setTicketSelectorOpen(false);

    // Try matching saved_customers for company name (prioritize saved_customer_id)
    const cleanTicketPhone = (order.customer_phone || "").replace(/\D/g, "");
    const matchedCust = customersPool.find((c) => {
      if (order.saved_customer_id && c.id === order.saved_customer_id) {
        return true;
      }
      const cleanDbPhone = (c.customer_phone || "").replace(/\D/g, "");
      return (
        (cleanTicketPhone && cleanDbPhone === cleanTicketPhone) ||
        c.customer_name.toLowerCase() === (order.customer_name || "").toLowerCase()
      );
    });

    const checks = (order.unit_checks || {}) as Record<string, any>;

    setCustomerName(order.customer_name || "");
    setCustomerPhone(order.customer_phone || "");
    setCustomerEmail(order.customer_email || matchedCust?.customer_email || "");
    setCustomerCompany(checks._customer_company || matchedCust?.nama_perusahaan || "");

    const dev = [order.device_type, order.device_brand, order.device_model]
      .filter(Boolean)
      .join(" ");
    setDeviceInfo(dev || order.device_type || "Perangkat Elektronik");
    setSerialNumber(order.serial_number || "");
    setAccessories(order.unit_accessories || "");
    setDamageDesc(order.damage_description || order.problem_explanation || "-");

    const actionNote = checks._technician_action_note || "";
    setTechDiagnosis(actionNote || "Pengecekan komponen & kelistrikan modul selesai.");

    const parts = (checks._used_spareparts || []) as TicketSparepart[];
    const laborCost = Number(checks._service_labor_cost ?? order.estimated_cost ?? 0);

    const initialItems: QuotationItemDraft[] = [];

    parts.forEach((p) => {
      initialItems.push({
        product_id: p.product_id || null,
        description: `Penggantian ${p.product_name}`,
        quantity: p.quantity,
        unit: "Pcs",
        unit_price: p.selling_price,
        item_discount: 0,
        is_sparepart: true,
      });
    });

    const laborTitle = actionNote
      ? `Jasa Perbaikan: ${actionNote}`
      : `Biaya Jasa Servis & Analisis Teknis`;
    initialItems.push({
      description: laborTitle,
      quantity: 1,
      unit: "Jasa",
      unit_price: laborCost > 0 ? laborCost : 150000,
      item_discount: 0,
      is_sparepart: false,
    });

    setQuotationItems(initialItems);
    setDiscountType("fixed");
    setDiscountValue(0);
    setNotes("");
  };

  // Goods Mode: Select Saved Customer from Autocomplete
  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return savedCustomers.slice(0, 8);
    return savedCustomers
      .filter(
        (c) =>
          c.customer_name.toLowerCase().includes(q) ||
          (c.nama_perusahaan || "").toLowerCase().includes(q) ||
          (c.customer_phone || "").includes(q) ||
          (c.customer_email || "").toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [savedCustomers, customerSearch]);

  const handleSelectSavedCustomer = (cust: FinanceSavedCustomer) => {
    setCustomerName(cust.customer_name || "");
    setCustomerCompany(cust.nama_perusahaan || "");
    setCustomerPhone(cust.customer_phone || "");
    setCustomerEmail(cust.customer_email || "");
    setCustomerSearch(
      cust.nama_perusahaan
        ? `${cust.nama_perusahaan} (${cust.customer_name})`
        : cust.customer_name
    );
    setSaveNewCustomer(false);
    setShowCustomerSuggestions(false);
  };

  // Goods Mode: Select Product from Inventory
  const filteredInventoryProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q)
    );
  }, [products, productSearch]);

  const handleAddProductItem = (prod: FinanceProduct) => {
    setQuotationItems((prev) => {
      const existingIdx = prev.findIndex((it) => it.product_id === prod.id);
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          quantity: next[existingIdx].quantity + 1,
        };
        return next;
      }
      return [
        ...prev,
        {
          product_id: prod.id,
          description: prod.name,
          quantity: 1,
          unit: prod.unit || "Pcs",
          unit_price: prod.selling_price,
          item_discount: 0,
          is_sparepart: true,
        },
      ];
    });
    toast.success(`${prod.name} ditambahkan ke penawaran`);
  };

  // Generic item management
  const handleAddCustomItem = () => {
    setQuotationItems((prev) => [
      ...prev,
      {
        description: "",
        quantity: 1,
        unit: quotationType === "goods" ? "Pcs" : "Jasa",
        unit_price: 0,
        item_discount: 0,
        is_sparepart: false,
      },
    ]);
  };

  const handleRemoveItem = (index: number) => {
    setQuotationItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleItemChange = (
    index: number,
    field: keyof QuotationItemDraft,
    value: any
  ) => {
    setQuotationItems((prev) => {
      const next = [...prev];
      (next[index] as any)[field] = value;
      return next;
    });
  };

  const calcItemSubtotal = (it: QuotationItemDraft) => {
    const gross = (Number(it.unit_price) || 0) * (Number(it.quantity) || 1);
    const disc = Math.min(gross, Math.max(0, Number(it.item_discount) || 0));
    return Math.max(0, gross - disc);
  };

  const formSubtotal = useMemo(() => {
    return quotationItems.reduce((acc, it) => acc + calcItemSubtotal(it), 0);
  }, [quotationItems]);

  const formDiscount = useMemo(() => {
    if (discountType === "percent") {
      return Math.round((formSubtotal * (Number(discountValue) || 0)) / 100);
    }
    return Math.min(formSubtotal, Number(discountValue) || 0);
  }, [formSubtotal, discountType, discountValue]);

  const formNetAfterDiscount = Math.max(0, formSubtotal - formDiscount);

  const effectiveTaxType =
    taxPreset === "Kustom" ? customTaxName.trim() || "Pajak Lainnya" : taxPreset;

  const autoCalculatedTax = useMemo(() => {
    return Math.round((formNetAfterDiscount * (Number(taxRate) || 0)) / 100);
  }, [formNetAfterDiscount, taxRate]);

  const formTaxAmount = useMemo(() => {
    if (!isTaxActive) return 0;
    return isTaxManualOverride
      ? Math.max(0, Math.round(Number(taxAmountManual) || 0))
      : autoCalculatedTax;
  }, [isTaxActive, isTaxManualOverride, taxAmountManual, autoCalculatedTax]);

  const formGrandTotal = useMemo(() => {
    if (!isTaxActive) return formNetAfterDiscount;
    return taxOperation === "deduct"
      ? Math.max(0, formNetAfterDiscount - formTaxAmount)
      : formNetAfterDiscount + formTaxAmount;
  }, [isTaxActive, formNetAfterDiscount, taxOperation, formTaxAmount]);

  const handleToggleTax = (checked: boolean) => {
    setIsTaxActive(checked);
    if (checked && !isTaxManualOverride) {
      setTaxAmountManual(Math.round((formNetAfterDiscount * (Number(taxRate) || 0)) / 100));
    }
  };

  const handleSelectTaxPreset = (
    preset: "PPN" | "PPh 23" | "PPh 21" | "Kustom"
  ) => {
    setTaxPreset(preset);
    setIsTaxManualOverride(false);
    if (preset === "PPN") {
      setTaxRate(11);
      setTaxOperation("add");
    } else if (preset === "PPh 23") {
      setTaxRate(2);
      setTaxOperation("deduct");
    } else if (preset === "PPh 21") {
      setTaxRate(2.5);
      setTaxOperation("deduct");
    }
  };

  const handleTaxRateChange = (val: string) => {
    const parsed = Math.max(0, Number(val) || 0);
    setTaxRate(parsed);
    setIsTaxManualOverride(false);
    setTaxAmountManual(Math.round((formNetAfterDiscount * parsed) / 100));
  };

  const handleTaxManualAmountChange = (val: string) => {
    const parsed = Math.max(0, Number(val) || 0);
    setIsTaxManualOverride(true);
    setTaxAmountManual(parsed);
  };

  const handleSaveQuotation = async () => {
    if (!editingQuotation && quotationType === "service" && !selectedTicket) {
      toast.error("Pilih tiket servis terlebih dahulu!");
      return;
    }
    if (!customerName.trim() && !customerCompany.trim()) {
      toast.error("Isi Nama Perusahaan/Instansi atau Nama Pelanggan/PIC!");
      return;
    }
    if (quotationItems.length === 0) {
      toast.error(
        quotationType === "goods"
          ? "Tambahkan minimal 1 barang/item ke daftar penawaran!"
          : "Minimal harus ada 1 baris rincian biaya!"
      );
      return;
    }

    const hasEmptyItem = quotationItems.some((it) => !it.description.trim());
    if (hasEmptyItem) {
      toast.error("Deskripsi barang / jasa tidak boleh kosong!");
      return;
    }

    setSavingQuotation(true);
    try {
      const resolvedCustomerName =
        customerName.trim() || customerCompany.trim();

      // Optionally save new customer to saved_customers
      if (
        !editingQuotation &&
        quotationType === "goods" &&
        saveNewCustomer &&
        user?.id &&
        customerPhone.trim()
      ) {
        const createdCust = await financeService.createSavedCustomer({
          customer_name: resolvedCustomerName,
          customer_phone: customerPhone.trim(),
          customer_email: customerEmail.trim() || null,
          nama_perusahaan: customerCompany.trim() || null,
          created_by: user.id,
        });
        if (createdCust) {
          setSavedCustomers((prev) => [createdCust, ...prev]);
        }
      }

      const mappedItems = quotationItems.map((it) => ({
        product_id: it.product_id || null,
        description: it.description.trim(),
        quantity: Number(it.quantity) || 1,
        unit: it.unit.trim() || "Pcs",
        unit_price: Number(it.unit_price) || 0,
        item_discount: Number(it.item_discount) || 0,
        is_sparepart: Boolean(it.is_sparepart),
      }));

      let savedQuote: FinanceQuotation;
      if (editingQuotation) {
        savedQuote = await financeService.updateQuotation(editingQuotation.id, {
          customer_name: resolvedCustomerName,
          customer_company: customerCompany.trim() || null,
          customer_phone: customerPhone.trim(),
          customer_email: customerEmail.trim() || null,
          device_info:
            quotationType === "service"
              ? deviceInfo.trim()
              : "Pengadaan Barang & Komponen",
          serial_number:
            quotationType === "service" ? serialNumber.trim() || null : null,
          accessories:
            quotationType === "service" ? accessories.trim() || null : null,
          damage_description:
            quotationType === "service" ? damageDesc.trim() || null : null,
          technician_diagnosis:
            quotationType === "service" ? techDiagnosis.trim() || null : null,
          items: mappedItems,
          discount_type: discountType,
          discount_value: Number(discountValue) || 0,
          is_tax_active: isTaxActive,
          tax_type: isTaxActive ? effectiveTaxType : null,
          tax_rate: isTaxActive ? Number(taxRate) || 0 : 0,
          tax_amount: isTaxActive ? formTaxAmount : 0,
          tax_operation: taxOperation,
          notes: notes.trim() || null,
        });
        toast.success(
          `Surat Penawaran ${savedQuote.quotation_number} berhasil diperbarui!`
        );
      } else {
        savedQuote = await financeService.createQuotation({
          quotation_type: quotationType,
          ticket_id: quotationType === "service" ? selectedTicket?.id : null,
          ticket_number:
            quotationType === "service" ? selectedTicket?.ticket_number : null,
          customer_name: resolvedCustomerName,
          customer_company: customerCompany.trim() || null,
          customer_phone: customerPhone.trim(),
          customer_email: customerEmail.trim() || null,
          device_info:
            quotationType === "service"
              ? deviceInfo.trim()
              : "Pengadaan Barang & Komponen",
          serial_number:
            quotationType === "service" ? serialNumber.trim() || null : null,
          accessories:
            quotationType === "service" ? accessories.trim() || null : null,
          damage_description:
            quotationType === "service" ? damageDesc.trim() || null : null,
          technician_diagnosis:
            quotationType === "service" ? techDiagnosis.trim() || null : null,
          digital_signature_url: financeSettings.digital_signature_url || null,
          signer_name: financeSettings.signer_name || "Bambang Harmoko",
          items: mappedItems,
          discount_type: discountType,
          discount_value: Number(discountValue) || 0,
          is_tax_active: isTaxActive,
          tax_type: isTaxActive ? effectiveTaxType : null,
          tax_rate: isTaxActive ? Number(taxRate) || 0 : 0,
          tax_amount: isTaxActive ? formTaxAmount : 0,
          tax_operation: taxOperation,
          notes: notes.trim() || null,
          created_by: user?.id,
          author_name: profile?.full_name || "Finance",
        });
        toast.success(
          `Surat Penawaran ${savedQuote.quotation_number} berhasil diterbitkan!`
        );
      }

      setCreateModalOpen(false);
      resetCreateForm("service");
      loadAllData();
      setPreviewQuotation(savedQuote);
    } catch (err: any) {
      console.error("Failed to save quotation:", err);
      toast.error(err?.message || "Gagal menyimpan surat penawaran");
    } finally {
      setSavingQuotation(false);
    }
  };

  // Approve quotation
  const handleApproveQuotation = async () => {
    if (!approveConfirmTarget) return;
    setApproving(true);
    try {
      await financeService.updateQuotationStatus(
        approveConfirmTarget.id,
        "approved",
        {
          authorName: profile?.full_name || "Finance",
          userId: user?.id,
          nextTicketStatus: "Perbaikan",
        }
      );

      const isGoods =
        approveConfirmTarget.quotation_type === "goods" ||
        !approveConfirmTarget.ticket_id;

      toast.success(
        isGoods
          ? `Penawaran Barang ${approveConfirmTarget.quotation_number} disetujui! Silakan proses transaksi di Kasir POS.`
          : `Penawaran ${approveConfirmTarget.quotation_number} disetujui! Status tiket dilanjutkan ke Perbaikan.`
      );
      setApproveConfirmTarget(null);
      if (previewQuotation?.id === approveConfirmTarget.id) {
        setPreviewQuotation((prev) =>
          prev ? { ...prev, status: "approved" } : null
        );
      }
      loadAllData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal menyetujui penawaran");
    } finally {
      setApproving(false);
    }
  };

  // Reject quotation
  const handleRejectQuotation = async () => {
    if (!rejectConfirmTarget) return;
    setRejecting(true);
    try {
      await financeService.updateQuotationStatus(
        rejectConfirmTarget.id,
        "rejected",
        {
          authorName: profile?.full_name || "Finance",
          userId: user?.id,
        }
      );

      const isGoods =
        rejectConfirmTarget.quotation_type === "goods" ||
        !rejectConfirmTarget.ticket_id;

      toast.info(
        isGoods
          ? `Penawaran Barang ${rejectConfirmTarget.quotation_number} ditandai Ditolak.`
          : `Penawaran ${rejectConfirmTarget.quotation_number} ditolak. Status tiket servis otomatis diubah menjadi "Cancel by Customer".`
      );
      setRejectConfirmTarget(null);
      if (previewQuotation?.id === rejectConfirmTarget.id) {
        setPreviewQuotation((prev) =>
          prev ? { ...prev, status: "rejected" } : null
        );
      }
      loadAllData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal mengubah status penawaran");
    } finally {
      setRejecting(false);
    }
  };

  // Manual status switch (Pending / Disetujui / Ditolak / Expired)
  const handleManualStatusSelect = async (
    quote: FinanceQuotation,
    nextStatus: "sent" | "approved" | "rejected" | "expired"
  ) => {
    if (nextStatus === quote.status) return;
    if (nextStatus === "approved") {
      setApproveConfirmTarget(quote);
      return;
    }
    if (nextStatus === "rejected") {
      setRejectConfirmTarget(quote);
      return;
    }

    try {
      await financeService.updateQuotationStatus(quote.id, nextStatus, {
        authorName: profile?.full_name || "Finance",
        userId: user?.id,
      });
      toast.success(
        `Status penawaran ${quote.quotation_number} diubah menjadi ${
          nextStatus === "expired" ? "Expired" : "Pending / Terkirim"
        }.`
      );
      loadAllData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal memperbarui status penawaran");
    }
  };

  // Delete quotation
  const handleDeleteQuotation = async () => {
    if (!deleteConfirmTarget) return;
    setDeleting(true);
    try {
      await financeService.deleteQuotation(deleteConfirmTarget.id);
      toast.success(
        `Surat Penawaran ${deleteConfirmTarget.quotation_number} berhasil dihapus.`
      );
      setDeleteConfirmTarget(null);
      if (previewQuotation?.id === deleteConfirmTarget.id) {
        setPreviewQuotation(null);
      }
      loadAllData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal menghapus surat penawaran");
    } finally {
      setDeleting(false);
    }
  };

  // WhatsApp share
  const sendQuotationWhatsApp = (quote: FinanceQuotation) => {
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
      ? `🧾 *${quote.tax_type || "PPN"}${quote.tax_rate ? ` (${quote.tax_rate}%)` : ""}:* ${
          (quote.tax_amount || 0) > 0 &&
          quote.grand_total < Math.max(0, quote.subtotal - (quote.total_discount || 0))
            ? "-"
            : "+"
        }${formatRupiah(quote.tax_amount || 0)}\n`
      : "";

    const bodyMessage = isGoods
      ? `Yth. *${recipientLabel}*,\n\n` +
      `Bersama ini kami dari *Zona Service Balikpapan* mengirimkan *Surat Penawaran Harga Barang & Komponen*:\n\n` +
      `📄 *Nomor Penawaran:* ${quote.quotation_number}\n` +
      `📅 *Tanggal:* ${quote.date}\n` +
      `⏳ *Masa Berlaku:* 14 Hari Kalender (s/d ${quote.valid_until})\n\n` +
      `*Rincian Penawaran:*\n${itemsPreview}\n\n` +
      taxSummary +
      `💰 *Total Penawaran:* ${formatRupiah(quote.grand_total)}\n` +
      bankInfo +
      `\nMohon konfirmasi apabila penawaran pengadaan barang ini disetujui agar dapat segera kami proses. Terima kasih! 🙏\n\n` +
      `*Zona Service Balikpapan*\n` +
      `Jalan Karya Mukti II No 28 RT 26\n` +
      `WhatsApp: 0851-8326-7911 | Email: zonaservicebalikpapan@gmail.com`
      : `Yth. Bapak/Ibu/Instansi *${recipientLabel}*,\n\n` +
      `Sehubungan dengan pengecekan unit *${quote.device_info}* dengan No. Tiket *#${quote.ticket_number}*, kami dari *Zona Service Balikpapan* telah menerbitkan *Surat Penawaran Resmi*:\n\n` +
      `📄 *Nomor Penawaran:* ${quote.quotation_number}\n` +
      `📅 *Tanggal:* ${quote.date}\n` +
      `⏳ *Masa Berlaku:* 14 Hari Kalender (s/d ${quote.valid_until})\n` +
      taxSummary +
      `💰 *Total Estimasi Biaya:* ${formatRupiah(quote.grand_total)}\n` +
      bankInfo +
      `\n🔍 Pantau detail progres & rincian servis melalui:\n👉 ${window.location.origin}/track/${quote.ticket_number}\n\n` +
      `Mohon informasikan kepada kami apabila penawaran ini telah disetujui agar teknisi kami dapat segera melanjutkan pengerjaan unit. Terima kasih! 🙏\n\n` +
      `*Zona Service Balikpapan*\n` +
      `Jalan Karya Mukti II No 28 RT 26\n` +
      `WhatsApp: 0851-8326-7911 | Email: zonaservicebalikpapan@gmail.com`;

    window.open(
      `https://wa.me/${formattedPhone}?text=${encodeURIComponent(bodyMessage)}`,
      "_blank"
    );
  };

  // Keep document.title synced with PDF filename when previewing (ensures Save as PDF uses "<Company> - <QuotationNumber>")
  useEffect(() => {
    if (!previewQuotation) return;
    const prevTitle = document.title;
    document.title = getQuotationPdfFilename(previewQuotation);
    return () => {
      document.title = prevTitle;
    };
  }, [previewQuotation]);

  // Print PDF via clean isolated iframe (waits for signature image & styles)
  const handlePrintQuotation = (targetQuote?: FinanceQuotation) => {
    const quote = targetQuote || previewQuotation;
    if (!quote) return;

    const pdfTitle = getQuotationPdfFilename(quote);
    const safeHtmlTitle = pdfTitle
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    const prevDocTitle = document.title;
    document.title = pdfTitle;

    const printNode = document.getElementById("printable-quotation");
    if (!printNode) {
      window.print();
      document.title = prevDocTitle;
      return;
    }

    const iframe = document.createElement("iframe");
    iframe.id = "quotation-print-frame";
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
      document.title = prevDocTitle;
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
          <title>${safeHtmlTitle}</title>
          ${styles}
          <style>
            @page {
              size: A4 portrait;
              margin: 8mm 12mm 8mm 12mm;
            }
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              background-color: #ffffff !important;
              color: #000000 !important;
              font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            * {
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
              box-sizing: border-box;
            }
            #quotation-print-sheet {
              width: 100% !important;
              max-width: 100% !important;
              margin: 0 !important;
              padding: 0 !important;
              background: #ffffff !important;
              color: #000000 !important;
            }
            #quotation-print-sheet > div {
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
          <div id="quotation-print-sheet">
            ${printNode.innerHTML}
          </div>
        </body>
      </html>
    `);
    doc.close();

    const triggerPrint = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.error("Print iframe failed, fallback to window.print():", err);
        window.print();
      } finally {
        setTimeout(() => {
          document.title = prevDocTitle;
          try {
            document.body.removeChild(iframe);
          } catch { }
        }, 1500);
      }
    };

    const imgs = Array.from(doc.querySelectorAll("img"));
    const imgPromises = imgs.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
        setTimeout(resolve, 1500);
      });
    });

    setTimeout(() => {
      Promise.all(imgPromises).then(triggerPrint);
    }, 250);
  };

  const effectiveSearch = externalSearch !== undefined ? externalSearch : searchQuery;
  const effectiveTypeFilter =
    externalTypeFilter !== undefined ? externalTypeFilter : typeFilter;
  const effectiveStatusFilter =
    externalStatusFilter !== undefined ? externalStatusFilter : statusFilter;

  const filteredQuotations = useMemo(() => {
    return quotations.filter((q) => {
      const qType =
        q.quotation_type || (!q.ticket_id && !q.ticket_number ? "goods" : "service");
      const query = effectiveSearch.trim().toLowerCase();
      const matchSearch =
        !query ||
        q.quotation_number.toLowerCase().includes(query) ||
        (q.ticket_number || "").toLowerCase().includes(query) ||
        q.customer_name.toLowerCase().includes(query) ||
        (q.customer_company || "").toLowerCase().includes(query) ||
        (q.device_info || "").toLowerCase().includes(query) ||
        q.items.some((it) => it.description.toLowerCase().includes(query));

      const isExp = isQuotationExpired(q);
      const matchStatus =
        effectiveStatusFilter === "all" ||
        (effectiveStatusFilter === "expired"
          ? isExp
          : effectiveStatusFilter === "sent"
            ? q.status === "sent" && !isExp
            : q.status === effectiveStatusFilter);
      const matchType = effectiveTypeFilter === "all" || qType === effectiveTypeFilter;

      const dateStr = (q.date || q.created_at || "").slice(0, 10);
      const matchStart = !externalStartDate || (dateStr && dateStr >= externalStartDate);
      const matchEnd = !externalEndDate || (dateStr && dateStr <= externalEndDate);

      return matchSearch && matchStatus && matchType && matchStart && matchEnd;
    });
  }, [
    quotations,
    effectiveSearch,
    effectiveStatusFilter,
    effectiveTypeFilter,
    externalStartDate,
    externalEndDate,
  ]);

  const stats = useMemo(() => {
    const total = quotations.length;
    const sent = quotations.filter((q) => q.status === "sent" && !isQuotationExpired(q)).length;
    const approved = quotations.filter((q) => q.status === "approved").length;
    const rejected = quotations.filter((q) => q.status === "rejected").length;
    const expired = quotations.filter((q) => isQuotationExpired(q)).length;
    const totalNominal = quotations
      .filter((q) => q.status !== "rejected")
      .reduce((sum, q) => sum + (q.grand_total || 0), 0);
    return { total, sent, approved, rejected, expired, totalNominal };
  }, [quotations]);

  const content = (
    <div className="space-y-6 max-w-7xl mx-auto print:p-0 print:m-0">
      {/* Printable Document (Only visible when printing via browser Ctrl+P) */}
      {previewQuotation && (
        <div className="hidden print:block text-black bg-white w-full p-0 m-0">
          <QuotationDocumentView quote={previewQuotation} settings={financeSettings} />
        </div>
      )}

      {/* Header (only when standalone, omitted when embedded in Kelola Penawaran & Struk) */}
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-primary/10 text-primary rounded-lg shrink-0">
              <FileText className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                Penawaran Resmi (Quotation)
              </h1>
              <p className="text-sm text-muted-foreground">
                Surat penawaran A4 untuk Servis Unit maupun Pengadaan Barang / Corporate.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => setSignatureModalOpen(true)}
              title="Atur Tanda Tangan Digital & Rekening BCA"
            >
              <PenTool className="h-4 w-4 text-primary" />
              <span>TTD Digital & Rekening</span>
            </Button>
            <Button variant="outline" size="sm" asChild className="gap-1.5">
              <Link to="/dashboard/finance/customers">
                <Users className="h-4 w-4" />
                <span className="hidden md:inline">Pelanggan</span>
              </Link>
            </Button>
            <Button variant="outline" size="sm" onClick={loadAllData} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
            <Button
              size="sm"
              className="gradient-primary gap-1.5 shadow-sm"
              onClick={() => {
                resetCreateForm("service");
                setCreateModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> Buat Penawaran Baru
            </Button>
          </div>
        </div>
      )}

        {/* Stats Summary Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 print:hidden">
          <Card className="hover:shadow-sm transition-shadow min-w-0 overflow-hidden">
            <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <p className="text-[10.5px] sm:text-xs text-muted-foreground font-medium truncate">
                  Total Penawaran
                </p>
                <p className="text-lg sm:text-2xl font-bold mt-0.5 truncate">
                  {stats.total}
                </p>
                <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-0.5 truncate">
                  Servis & Pengadaan Barang
                </p>
              </div>
              <div className="p-2 sm:p-3 bg-muted rounded-lg sm:rounded-xl text-primary shrink-0">
                <FileText className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="hover:shadow-sm transition-shadow min-w-0 overflow-hidden">
            <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <p className="text-[10.5px] sm:text-xs text-muted-foreground font-medium truncate">
                  Menunggu Respon
                </p>
                <p className="text-lg sm:text-2xl font-bold mt-0.5 text-amber-500 truncate">
                  {stats.sent}
                </p>
                <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-0.5 truncate">
                  Berlaku 14 hari
                </p>
              </div>
              <div className="p-2 sm:p-3 bg-amber-500/10 rounded-lg sm:rounded-xl text-amber-500 shrink-0">
                <Clock className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="hover:shadow-sm transition-shadow min-w-0 overflow-hidden">
            <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <p className="text-[10.5px] sm:text-xs text-muted-foreground font-medium truncate">
                  Disetujui Pelanggan
                </p>
                <p className="text-lg sm:text-2xl font-bold mt-0.5 text-success truncate">
                  {stats.approved}
                </p>
                <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-0.5 truncate">
                  Siap diproses
                </p>
              </div>
              <div className="p-2 sm:p-3 bg-success/10 rounded-lg sm:rounded-xl text-success shrink-0">
                <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="col-span-2 sm:col-span-1 hover:shadow-sm transition-shadow min-w-0 overflow-hidden">
            <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <p className="text-[10.5px] sm:text-xs text-muted-foreground font-medium truncate">
                  Total Nilai Penawaran
                </p>
                <p
                  className="text-sm sm:text-base lg:text-lg font-bold mt-0.5 truncate text-foreground"
                  title={formatRupiah(stats.totalNominal)}
                >
                  {formatRupiah(stats.totalNominal)}
                </p>
                <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-0.5 truncate">
                  Akumulasi estimasi aktif
                </p>
              </div>
              <div className="p-2 sm:p-3 bg-primary/10 rounded-lg sm:rounded-xl text-primary shrink-0">
                <Building2 className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filter & Search Bar (hidden when embedded because unified bar handles it) */}
        {!embedded && (
        <Card className="print:hidden">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
              <div className="relative w-full sm:w-96">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cari no penawaran, instansi, pelanggan, atau barang..."
                  className="pl-9 h-9 text-xs"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="flex items-center gap-1.5 self-end sm:self-auto w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
                <Button
                  size="sm"
                  variant={typeFilter === "all" ? "secondary" : "outline"}
                  className="h-8 text-xs shrink-0"
                  onClick={() => setTypeFilter("all")}
                >
                  Semua Tipe
                </Button>
                <Button
                  size="sm"
                  variant={typeFilter === "service" ? "secondary" : "outline"}
                  className="h-8 text-xs shrink-0 gap-1"
                  onClick={() => setTypeFilter("service")}
                >
                  <Wrench className="h-3 w-3" /> Servis
                </Button>
                <Button
                  size="sm"
                  variant={typeFilter === "goods" ? "secondary" : "outline"}
                  className="h-8 text-xs shrink-0 gap-1"
                  onClick={() => setTypeFilter("goods")}
                >
                  <Package className="h-3 w-3" /> Barang
                </Button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              <Button
                size="sm"
                variant={statusFilter === "all" ? "default" : "outline"}
                className="h-7 text-xs shrink-0"
                onClick={() => setStatusFilter("all")}
              >
                Semua ({quotations.length})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === "sent" ? "default" : "outline"}
                className="h-7 text-xs shrink-0"
                onClick={() => setStatusFilter("sent")}
              >
                Pending ({stats.sent})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === "approved" ? "default" : "outline"}
                className="h-7 text-xs shrink-0"
                onClick={() => setStatusFilter("approved")}
              >
                Disetujui ({stats.approved})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === "rejected" ? "default" : "outline"}
                className="h-7 text-xs shrink-0"
                onClick={() => setStatusFilter("rejected")}
              >
                Ditolak ({stats.rejected})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === "expired" ? "default" : "outline"}
                className="h-7 text-xs shrink-0"
                onClick={() => setStatusFilter("expired")}
              >
                Expired ({stats.expired})
              </Button>
            </div>
          </CardContent>
        </Card>
        )}

        {/* Quotations List */}
        <Card className="print:hidden">
          <CardHeader className="py-3 px-4 border-b">
            <CardTitle className="text-sm font-semibold flex items-center justify-between">
              <span>
                Daftar Riwayat Penawaran Resmi ({filteredQuotations.length})
              </span>
              <span className="text-[11px] font-normal text-muted-foreground hidden sm:inline">
                {financeSettings.digital_signature_url
                  ? "✓ TTD Digital Aktif"
                  : "TTD Digital Belum Diatur"}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                Memuat data penawaran...
              </div>
            ) : filteredQuotations.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <div className="mx-auto w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                  <FileText className="h-6 w-6" />
                </div>
                <p className="text-sm font-medium">
                  Belum ada penawaran resmi yang diterbitkan
                </p>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  Buat penawaran resmi A4 untuk Tiket Servis ("Menunggu Persetujuan Pelanggan") atau Penawaran Barang dari Stok Inventaris.
                </p>
                <Button
                  size="sm"
                  onClick={() => {
                    resetCreateForm("service");
                    setCreateModalOpen(true);
                  }}
                  className="gradient-primary text-xs"
                >
                  <Plus className="h-3.5 w-3.5 mr-1" /> Buat Penawaran Pertama
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {filteredQuotations.map((quote) => {
                  const isGoods =
                    quote.quotation_type === "goods" ||
                    (!quote.ticket_id && !quote.ticket_number);
                  return (
                    <div
                      key={quote.id}
                      className="p-4 hover:bg-muted/40 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-primary tracking-wide">
                            {quote.quotation_number}
                          </span>
                          {isGoods ? (
                            <Badge
                              variant="outline"
                              className="text-[10px] bg-blue-500/10 text-blue-500 border-blue-500/30 gap-1"
                            >
                              <Package className="h-2.5 w-2.5" /> Penawaran Barang
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] font-mono gap-1">
                              <Wrench className="h-2.5 w-2.5" /> Tiket #{quote.ticket_number}
                            </Badge>
                          )}

                          {quote.status === "expired" && (
                            <Badge
                              variant="secondary"
                              className="bg-muted text-muted-foreground text-[10px]"
                            >
                              Expired (Kadaluarsa)
                            </Badge>
                          )}
                          {quote.status === "sent" && (
                            isQuotationExpired(quote) ? (
                              <Badge
                                variant="secondary"
                                className="bg-muted text-muted-foreground text-[10px]"
                              >
                                Expired (Kadaluarsa)
                              </Badge>
                            ) : (
                              <Badge
                                variant="secondary"
                                className="bg-amber-500/10 text-amber-500 text-[10px] border-amber-500/20"
                              >
                                Pending (Menunggu Respon)
                              </Badge>
                            )
                          )}
                          {quote.status === "approved" && (
                            <Badge
                              variant="secondary"
                              className="bg-success/10 text-success text-[10px] border-success/20"
                            >
                              Disetujui Pelanggan
                            </Badge>
                          )}
                          {quote.status === "rejected" && (
                            <Badge
                              variant="secondary"
                              className="bg-destructive/10 text-destructive text-[10px] border-destructive/20"
                            >
                              Ditolak
                            </Badge>
                          )}
                        </div>

                        <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                          <span className="font-semibold text-foreground">
                            {quote.customer_company
                              ? `${quote.customer_company} (UP: ${quote.customer_name})`
                              : quote.customer_name}
                          </span>
                          <span>•</span>
                          <span>
                            {isGoods
                              ? `${quote.items.length} Item Barang`
                              : quote.device_info}
                          </span>
                          <span>•</span>
                          <span>
                            Tanggal: {safeFormatDateId(quote.date || quote.created_at, "dd/MM/yyyy")}
                          </span>
                          <span>•</span>
                          <span className="text-amber-500">
                            Berlaku s/d: {safeFormatDateId(quote.valid_until, "dd/MM/yyyy")}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between md:justify-end gap-2.5 sm:gap-3 shrink-0 pt-2.5 md:pt-0 border-t md:border-0 border-border/60 min-w-0">
                        <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto min-w-0">
                          <span className="text-xs text-muted-foreground sm:hidden font-medium">
                            Total Penawaran:
                          </span>
                          <div className="text-right min-w-0">
                            <p className="text-xs text-muted-foreground hidden sm:block">
                              Total Penawaran
                            </p>
                            <p
                              className="text-sm sm:text-base font-bold text-foreground font-mono truncate"
                              title={formatRupiah(quote.grand_total)}
                            >
                              {formatRupiah(quote.grand_total)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap justify-end w-full sm:w-auto">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs gap-1 px-2.5"
                            onClick={() => setPreviewQuotation(quote)}
                            title="Lihat & Cetak Format A4"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Preview A4</span>
                          </Button>

                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs gap-1 px-2.5 text-primary hover:bg-primary/10 border-primary/30"
                            onClick={() => {
                              setPreviewQuotation(quote);
                              setTimeout(() => {
                                handlePrintQuotation(quote);
                              }, 150);
                            }}
                            title="Cetak Langsung Format A4"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>Cetak</span>
                          </Button>

                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-success hover:text-success hover:bg-success/10 shrink-0"
                            onClick={() => sendQuotationWhatsApp(quote)}
                            title="Kirim ke WhatsApp"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </Button>

                          {quote.status !== "approved" && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 text-xs gap-1 px-2.5 shrink-0"
                              onClick={() => openEditQuotation(quote)}
                              title="Edit Rincian / Pajak Penawaran"
                            >
                              <Edit className="h-3.5 w-3.5" />
                              <span>Edit</span>
                            </Button>
                          )}

                          {/* Manual Status Selector */}
                          <select
                            value={quote.status === "sent" && isQuotationExpired(quote) ? "expired" : quote.status}
                            onChange={(e) =>
                              handleManualStatusSelect(
                                quote,
                                e.target.value as "sent" | "approved" | "rejected" | "expired"
                              )
                            }
                            aria-label="Ubah status penawaran"
                            title="Ubah Status Penawaran Secara Manual"
                            className="h-8 rounded-md border border-input bg-background px-2 text-xs font-medium cursor-pointer"
                          >
                            <option value="sent">Status: Pending</option>
                            <option value="approved">Status: Disetujui</option>
                            <option value="rejected">Status: Ditolak</option>
                            <option value="expired">Status: Expired</option>
                          </select>

                          {quote.status === "sent" && (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 text-xs text-success border-success/30 hover:bg-success/10 gap-1 px-2.5 shrink-0"
                                onClick={() => setApproveConfirmTarget(quote)}
                                title="Tandai Disetujui"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Setujui</span>
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-destructive hover:bg-destructive/10 shrink-0"
                                onClick={() => setRejectConfirmTarget(quote)}
                                title="Tandai Ditolak"
                              >
                                <XCircle className="h-4 w-4" />
                              </Button>
                            </>
                          )}

                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-rose-500 hover:bg-rose-500/10 shrink-0"
                            onClick={() => setDeleteConfirmTarget(quote)}
                            title="Hapus Dokumen Penawaran"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* ─────────────────────────────────────────────────────────────
            MODAL 1: FORM BUAT / EDIT PENAWARAN (DUAL MODE: SERVIS & BARANG)
           ───────────────────────────────────────────────────────────── */}
        <Dialog
          open={createModalOpen}
          onOpenChange={(open) => {
            setCreateModalOpen(open);
            if (!open) setEditingQuotation(null);
          }}
        >
          <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-bold">
                <FileText className="h-5 w-5 text-primary" />
                {editingQuotation
                  ? `Edit Surat Penawaran (${editingQuotation.quotation_number})`
                  : "Terbitkan Surat Penawaran Resmi (Quotation)"}
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4 py-1 text-xs">
              {/* Toggle Switch: Penawaran Servis vs Penawaran Barang */}
              {!editingQuotation && (
                <div className="space-y-1.5">
                  <label className="font-semibold text-foreground block">
                    Pilih Tipe Penawaran:
                  </label>
                  <div className="grid grid-cols-2 p-1 bg-muted rounded-lg border gap-1">
                    <button
                      type="button"
                      onClick={() => handleSwitchQuotationType("service")}
                      className={`py-2 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-2 transition-all ${quotationType === "service"
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                      <Wrench className="h-4 w-4 shrink-0" />
                      <span>Penawaran Servis</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchQuotationType("goods")}
                      className={`py-2 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-2 transition-all ${quotationType === "goods"
                        ? "bg-emerald-600 text-white shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                      <Package className="h-4 w-4 shrink-0" />
                      <span>Penawaran Barang</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Kop Surat Toko & Info Pembayaran Ringkas */}
              <div className="p-3 rounded-lg bg-muted/40 border space-y-1">
                <div className="flex items-center justify-between flex-wrap gap-1">
                  <span className="font-bold text-foreground">
                    Zona Service Balikpapan (Kop Surat & Rekening Otomatis)
                  </span>
                  <Badge
                    variant="outline"
                    className="text-[10px] bg-primary/5 text-primary border-primary/20"
                  >
                    {financeSettings.bank_name} {financeSettings.bank_account_number} (
                    {financeSettings.bank_account_holder})
                  </Badge>
                </div>
                <p className="text-muted-foreground text-[11px]">
                  Jalan Karya Mukti II No 28 RT 26 • WA: 0851-8326-7911 • Email: zonaservicebalikpapan@gmail.com
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Kode Otomatis:{" "}
                  <span className="font-mono font-semibold text-foreground">
                    {quotationType === "goods"
                      ? "ZS/OFF-BRG/DDMMYYYY/XXXX"
                      : "ZS/OFF-SVC/DDMMYYYY/XXXX"}
                  </span>{" "}
                  • Masa Berlaku: 14 Hari Kalender
                </p>
              </div>

              {/* ──────── MODE 1: PENAWARAN TIKET SERVIS ──────── */}
              {quotationType === "service" && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-foreground flex items-center gap-1.5">
                      <span>1. Tiket Servis Acuan</span>
                      <span className="text-destructive">*</span>
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs gap-1"
                      onClick={handleOpenTicketSelector}
                    >
                      <Search className="h-3 w-3" />
                      {selectedTicket ? "Ganti Tiket" : "Pilih Tiket Servis"}
                    </Button>
                  </div>

                  {selectedTicket ? (
                    <div className="p-3 rounded-lg border border-primary/30 bg-primary/5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-primary font-mono text-sm">
                            #{selectedTicket.ticket_number}
                          </span>
                          <Badge variant="secondary" className="text-[10px]">
                            {selectedTicket.status}
                          </Badge>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          {new Date(selectedTicket.created_at).toLocaleDateString("id-ID")}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] pt-1">
                        <div>
                          <span className="text-muted-foreground">Pelanggan:</span>{" "}
                          <span className="font-medium text-foreground">
                            {selectedTicket.customer_name}
                          </span>{" "}
                          ({selectedTicket.customer_phone})
                        </div>
                        <div>
                          <span className="text-muted-foreground">Unit:</span>{" "}
                          <span className="font-medium text-foreground">
                            {selectedTicket.device_brand} {selectedTicket.device_model} (
                            {selectedTicket.device_type})
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      onClick={handleOpenTicketSelector}
                      className="p-4 rounded-lg border border-dashed text-center cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-all text-muted-foreground"
                    >
                      <Search className="h-5 w-5 mx-auto mb-1 text-primary opacity-70" />
                      <p className="font-medium">
                        Klik di sini untuk memilih Tiket Servis
                      </p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        Hanya tiket berstatus{" "}
                        <strong>"Menunggu Persetujuan Pelanggan"</strong> yang dapat dipilih.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* ──────── MODE 2: PENAWARAN BARANG (AUTOCOMPLETE PELANGGAN) ──────── */}
              {quotationType === "goods" && (
                <div className="space-y-2 p-3 rounded-lg border bg-emerald-500/5 border-emerald-500/20">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="font-semibold text-foreground flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-emerald-500" />
                      <span>1. Cari Pelanggan / Instansi Tersimpan (Opsional)</span>
                    </label>
                    <Link
                      to="/dashboard/finance/customers"
                      className="text-[11px] text-primary hover:underline"
                    >
                      Kelola Data Pelanggan →
                    </Link>
                  </div>

                  <div className="relative" ref={customerSearchRef}>
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      placeholder="Ketik nama perusahaan/instansi, nama pelanggan, atau no HP..."
                      className="pl-8 h-8 text-xs bg-background"
                      value={customerSearch}
                      onFocus={() => setShowCustomerSuggestions(true)}
                      onChange={(e) => {
                        setCustomerSearch(e.target.value);
                        setShowCustomerSuggestions(true);
                      }}
                    />

                    {showCustomerSuggestions && (
                      <div className="absolute z-50 left-0 right-0 mt-1 bg-popover border rounded-lg shadow-lg max-h-52 overflow-y-auto divide-y">
                        {filteredCustomers.length === 0 ? (
                          <div className="p-3 text-center text-[11px] text-muted-foreground">
                            Tidak ada data pelanggan cocok. Anda dapat langsung mengisi data baru di bawah.
                          </div>
                        ) : (
                          filteredCustomers.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => handleSelectSavedCustomer(c)}
                              className="w-full text-left px-3 py-2 hover:bg-muted/60 transition-colors flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold text-foreground">
                                    {c.nama_perusahaan || c.customer_name}
                                  </span>
                                  {c.nama_perusahaan && (
                                    <span className="text-[11px] text-muted-foreground">
                                      (PIC: {c.customer_name})
                                    </span>
                                  )}
                                </div>
                                <p className="text-[10.5px] text-muted-foreground truncate">
                                  {c.customer_phone}
                                  {c.customer_email ? ` • ${c.customer_email}` : ""}
                                </p>
                              </div>
                              <Badge variant="outline" className="text-[10px] shrink-0">
                                Pilih
                              </Badge>
                            </button>
                          ))
                        )}
                        <div className="p-1.5 bg-muted/30 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 text-[10px]"
                            onClick={() => setShowCustomerSuggestions(false)}
                          >
                            Tutup Daftar
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Data Tujuan Surat (Tampil untuk Barang, dan untuk Servis setelah tiket dipilih) */}
              {(quotationType === "goods" || selectedTicket) && (
                <div className="space-y-3 pt-2 border-t">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="font-semibold text-foreground">
                      {quotationType === "goods"
                        ? "2. Data Tujuan Surat (Kepada Yth.)"
                        : "2. Data Tujuan Surat (Pelanggan / Instansi)"}
                    </div>
                    {quotationType === "goods" && (
                      <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
                        <Checkbox
                          checked={saveNewCustomer}
                          onCheckedChange={(v) => setSaveNewCustomer(Boolean(v))}
                        />
                        <span>Simpan ke daftar pelanggan</span>
                      </label>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted-foreground">
                        Nama Perusahaan / Instansi{" "}
                        {quotationType === "goods" ? "(Utama di Kop Tujuan)" : "(Opsional)"}
                      </label>
                      <Input
                        value={customerCompany}
                        onChange={(e) => setCustomerCompany(e.target.value)}
                        placeholder="Contoh: PT Nusantara Jaya / Dinas Pendidikan"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted-foreground">
                        Nama Pelanggan / UP (PIC){" "}
                      </label>
                      <Input
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Contoh: Bpk. Bambang / Bagian Pengadaan"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted-foreground">
                        Nomor Telepon / WhatsApp
                      </label>
                      <Input
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="08..."
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted-foreground">
                        Email Kontak (Opsional)
                      </label>
                      <Input
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        placeholder="pengadaan@instansi.com"
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Step 3 (Khusus Servis): Identitas Unit & Diagnosa */}
              {quotationType === "service" && selectedTicket && (
                <div className="space-y-3 pt-2 border-t">
                  <div className="font-semibold text-foreground">
                    3. Identitas Unit & Temuan Diagnosa
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted-foreground">
                        Tipe & Model Perangkat
                      </label>
                      <Input
                        value={deviceInfo}
                        onChange={(e) => setDeviceInfo(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted-foreground">
                        Nomor Seri (SN) / IMEI
                      </label>
                      <Input
                        value={serialNumber}
                        onChange={(e) => setSerialNumber(e.target.value)}
                        placeholder="Tidak ada / SN..."
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-[11px] text-muted-foreground">
                        Keluhan & Masalah Unit
                      </label>
                      <Input
                        value={damageDesc}
                        onChange={(e) => setDamageDesc(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-[11px] text-muted-foreground">
                        Hasil Pemeriksaan / Diagnosa Teknisi
                      </label>
                      <Textarea
                        value={techDiagnosis}
                        onChange={(e) => setTechDiagnosis(e.target.value)}
                        placeholder="Hasil analisa teknisi terkait komponen yang rusak/perlu diganti..."
                        className="min-h-[50px] text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Step Rincian Biaya / Barang */}
              {(quotationType === "goods" || selectedTicket) && (
                <div className="space-y-3 pt-2 border-t">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="font-semibold text-foreground">
                      {quotationType === "goods"
                        ? "3. Rincian Penawaran Barang (Dari Stok / Custom)"
                        : "4. Rincian Estimasi Biaya (Itemized Table)"}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {quotationType === "goods" && (
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                          onClick={() => setProductPickerOpen(true)}
                        >
                          <ShoppingCart className="h-3 w-3" /> Pilih dari Stok Barang
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={handleAddCustomItem}
                      >
                        <Plus className="h-3 w-3 mr-1" />{" "}
                        {quotationType === "goods" ? "Item Custom" : "Tambah Baris Biaya"}
                      </Button>
                    </div>
                  </div>

                  {quotationItems.length === 0 ? (
                    <div className="p-4 rounded-lg border border-dashed text-center text-muted-foreground space-y-2">
                      <Package className="h-6 w-6 mx-auto opacity-50 text-emerald-500" />
                      <p>Belum ada barang dipilih.</p>
                      <div className="flex items-center justify-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => setProductPickerOpen(true)}
                        >
                          Pilih dari Master Stok Barang
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          onClick={handleAddCustomItem}
                        >
                          + Tulis Manual
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {quotationItems.map((item, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-lg bg-muted/30 border space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <Input
                              placeholder="Nama barang atau deskripsi jasa..."
                              value={item.description}
                              onChange={(e) =>
                                handleItemChange(idx, "description", e.target.value)
                              }
                              className="h-8 text-xs flex-1"
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive hover:bg-destructive/10 shrink-0"
                              onClick={() => handleRemoveItem(idx)}
                              disabled={
                                quotationType === "service" &&
                                quotationItems.length === 1
                              }
                              title="Hapus baris"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-center">
                            <div>
                              <label className="text-[10px] text-muted-foreground block mb-0.5">
                                Qty
                              </label>
                              <Input
                                type="number"
                                min={1}
                                value={item.quantity}
                                onChange={(e) =>
                                  handleItemChange(
                                    idx,
                                    "quantity",
                                    Math.max(1, Number(e.target.value) || 1)
                                  )
                                }
                                className="h-7 text-xs text-center"
                              />
                            </div>

                            <div>
                              <label className="text-[10px] text-muted-foreground block mb-0.5">
                                Satuan
                              </label>
                              <Input
                                list="unit-presets-list"
                                value={item.unit}
                                onChange={(e) =>
                                  handleItemChange(idx, "unit", e.target.value)
                                }
                                placeholder="Pcs / Unit"
                                className="h-7 text-xs"
                              />
                            </div>

                            <div>
                              <label className="text-[10px] text-muted-foreground block mb-0.5">
                                Harga Satuan (Rp)
                              </label>
                              <Input
                                type="number"
                                min={0}
                                value={item.unit_price}
                                onChange={(e) =>
                                  handleItemChange(
                                    idx,
                                    "unit_price",
                                    Number(e.target.value) || 0
                                  )
                                }
                                className="h-7 text-xs text-right font-mono"
                              />
                            </div>

                            <div>
                              <label className="text-[10px] text-muted-foreground block mb-0.5">
                                Diskon Item (Rp)
                              </label>
                              <Input
                                type="number"
                                min={0}
                                value={item.item_discount || ""}
                                placeholder="0"
                                onChange={(e) =>
                                  handleItemChange(
                                    idx,
                                    "item_discount",
                                    Number(e.target.value) || 0
                                  )
                                }
                                className="h-7 text-xs text-right font-mono"
                              />
                            </div>

                            <div className="col-span-2 sm:col-span-1 text-right">
                              <label className="text-[10px] text-muted-foreground block mb-0.5">
                                Total Item
                              </label>
                              <div className="font-mono text-xs font-bold text-foreground h-7 flex items-center justify-end">
                                {formatRupiah(calcItemSubtotal(item))}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}

                      <datalist id="unit-presets-list">
                        {UNIT_PRESETS.map((u) => (
                          <option key={u} value={u} />
                        ))}
                      </datalist>
                    </div>
                  )}

                  {/* Pengaturan Pajak Opsional (PPN / PPh) */}
                  <div className="p-3 rounded-lg border border-border/80 bg-background space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Percent className="h-4 w-4 text-primary shrink-0" />
                        <div>
                          <Label
                            htmlFor="quotation-tax-toggle"
                            className="text-xs font-semibold text-foreground cursor-pointer"
                          >
                            Aktifkan Pajak (PPN / PPh)
                          </Label>
                          <p className="text-[10.5px] text-muted-foreground">
                            Opsional — nonaktif secara default jika penawaran tanpa pajak
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge
                          variant={isTaxActive ? "default" : "secondary"}
                          className={`text-[10px] ${
                            isTaxActive
                              ? "bg-emerald-600 text-white"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {isTaxActive ? "ON" : "OFF"}
                        </Badge>
                        <Switch
                          id="quotation-tax-toggle"
                          checked={isTaxActive}
                          onCheckedChange={handleToggleTax}
                        />
                      </div>
                    </div>

                    {isTaxActive && (
                      <div className="pt-2.5 border-t border-border/60 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <label className="text-[10.5px] font-medium text-muted-foreground block">
                              Jenis Pajak
                            </label>
                            <select
                              className="w-full h-8 text-xs border rounded px-2 bg-background"
                              value={taxPreset}
                              onChange={(e) =>
                                handleSelectTaxPreset(e.target.value as any)
                              }
                            >
                              <option value="PPN">PPN (Pertambahan Nilai)</option>
                              <option value="PPh 23">PPh 23 (Jasa / Pemotongan)</option>
                              <option value="PPh 21">PPh 21 (Perorangan / Jasa)</option>
                              <option value="Kustom">Kustom / Lainnya</option>
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10.5px] font-medium text-muted-foreground block">
                              Pengaruh ke Grand Total
                            </label>
                            <select
                              className="w-full h-8 text-xs border rounded px-2 bg-background"
                              value={taxOperation}
                              onChange={(e) =>
                                setTaxOperation(e.target.value as "add" | "deduct")
                              }
                            >
                              <option value="add">Penambah Total (+)</option>
                              <option value="deduct">Pemotong / Deduction (-)</option>
                            </select>
                          </div>
                        </div>

                        {taxPreset === "Kustom" && (
                          <div className="space-y-1">
                            <label className="text-[10.5px] font-medium text-muted-foreground block">
                              Nama Pajak Kustom
                            </label>
                            <Input
                              value={customTaxName}
                              onChange={(e) => setCustomTaxName(e.target.value)}
                              placeholder="Contoh: Pajak Daerah / PPN 12% / PPh Final"
                              className="h-8 text-xs"
                            />
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <label className="text-[10.5px] font-medium text-muted-foreground block">
                              Persentase Pajak (%)
                            </label>
                            <Input
                              type="number"
                              min={0}
                              step="0.1"
                              value={taxRate}
                              onChange={(e) => handleTaxRateChange(e.target.value)}
                              placeholder="11"
                              className="h-8 text-xs font-mono"
                            />
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <label className="text-[10.5px] font-medium text-muted-foreground">
                                Nominal Pajak (Rp) — Manual Overwrite
                              </label>
                              {isTaxManualOverride && (
                                <button
                                  type="button"
                                  className="text-[10px] text-primary hover:underline"
                                  onClick={() => {
                                    setIsTaxManualOverride(false);
                                    setTaxAmountManual(autoCalculatedTax);
                                  }}
                                >
                                  Hitung Ulang (%)
                                </button>
                              )}
                            </div>
                            <Input
                              type="number"
                              min={0}
                              value={formTaxAmount}
                              onChange={(e) =>
                                handleTaxManualAmountChange(e.target.value)
                              }
                              className="h-8 text-xs font-mono text-right"
                            />
                          </div>
                        </div>

                        <p className="text-[10.5px] text-muted-foreground bg-muted/40 px-2.5 py-1.5 rounded">
                          {isTaxManualOverride ? (
                            <span>
                              Mode <strong>Manual Overwrite</strong> aktif: nominal pajak disesuaikan manual sebesar{" "}
                              <strong>{formatRupiah(formTaxAmount)}</strong>.
                            </span>
                          ) : (
                            <span>
                              Kalkulasi otomatis: {taxRate}% × {formatRupiah(formNetAfterDiscount)} ={" "}
                              <strong>{formatRupiah(formTaxAmount)}</strong>
                            </span>
                          )}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Totals, Diskon Total & Pajak */}
                  <div className="p-3 rounded-lg bg-muted/40 space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-muted-foreground">Subtotal:</span>
                      <span className="font-mono font-medium">
                        {formatRupiah(formSubtotal)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3 text-xs flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Diskon Total:</span>
                        <select
                          className="h-7 text-xs border rounded px-1.5 bg-background"
                          value={discountType}
                          onChange={(e) => setDiscountType(e.target.value as any)}
                        >
                          <option value="fixed">Nominal (Rp)</option>
                          <option value="percent">Persen (%)</option>
                        </select>
                        <Input
                          type="number"
                          min={0}
                          value={discountValue || ""}
                          onChange={(e) =>
                            setDiscountValue(Number(e.target.value) || 0)
                          }
                          placeholder="0"
                          className="h-7 w-24 text-xs font-mono"
                        />
                      </div>
                      {formDiscount > 0 && (
                        <span className="font-mono text-destructive">
                          -{formatRupiah(formDiscount)}
                        </span>
                      )}
                    </div>

                    {isTaxActive && (
                      <div className="flex justify-between items-center text-xs pt-1 border-t border-border/50">
                        <span className="text-foreground font-medium">
                          {effectiveTaxType}
                          {Number(taxRate) > 0 ? ` (${taxRate}%)` : ""}:
                        </span>
                        <span
                          className={`font-mono font-semibold ${
                            taxOperation === "deduct"
                              ? "text-amber-500"
                              : "text-emerald-500"
                          }`}
                        >
                          {taxOperation === "deduct" ? "-" : "+"}
                          {formatRupiah(formTaxAmount)}
                        </span>
                      </div>
                    )}

                    <div className="flex justify-between items-center pt-2 border-t border-border font-bold text-sm">
                      <span>Grand Total Penawaran:</span>
                      <span className="font-mono text-primary text-base">
                        {formatRupiah(formGrandTotal)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Catatan Tambahan */}
              {(quotationType === "goods" || selectedTicket) && (
                <div className="space-y-1 pt-2 border-t">
                  <label className="text-[11px] font-semibold text-foreground">
                    Catatan Khusus Penawaran (Opsional)
                  </label>
                  <Input
                    placeholder={
                      quotationType === "goods"
                        ? "Contoh: Harga sudah termasuk ongkos kirim area Balikpapan & garansi resmi..."
                        : "Contoh: Estimasi pengerjaan 2 hari kerja setelah sparepart tiba..."
                    }
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
              )}
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateModalOpen(false)}
              >
                Batal
              </Button>
              <Button
                type="button"
                className="gradient-primary"
                onClick={handleSaveQuotation}
                disabled={
                  (!editingQuotation && quotationType === "service" && !selectedTicket) ||
                  quotationItems.length === 0 ||
                  savingQuotation
                }
              >
                {savingQuotation
                  ? "Menyimpan..."
                  : editingQuotation
                  ? "Simpan Perubahan & Preview A4"
                  : "Terbitkan & Buka Preview A4"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ─────────────────────────────────────────────────────────────
            MODAL 2: PILIH BARANG DARI STOK INVENTARIS (PENAWARAN BARANG)
           ───────────────────────────────────────────────────────────── */}
        <Dialog open={productPickerOpen} onOpenChange={setProductPickerOpen}>
          <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
            <DialogHeader>
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <Package className="h-5 w-5 text-emerald-500" />
                Pilih Barang dari Master Stok Inventaris
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-3 flex-1 overflow-hidden flex flex-col">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cari nama barang, SKU, atau kategori..."
                  className="pl-9 h-9 text-xs"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                />
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {filteredInventoryProducts.length === 0 ? (
                  <div className="p-8 text-center text-xs text-muted-foreground">
                    Tidak ada barang ditemukan di stok inventaris.
                  </div>
                ) : (
                  filteredInventoryProducts.map((prod) => {
                    const existing = quotationItems.find(
                      (it) => it.product_id === prod.id
                    );
                    return (
                      <div
                        key={prod.id}
                        className="p-3 rounded-lg border bg-card hover:border-emerald-500/50 transition-all flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-xs text-foreground">
                              {prod.name}
                            </span>
                            {prod.sku && (
                              <Badge variant="outline" className="text-[10px] font-mono">
                                {prod.sku}
                              </Badge>
                            )}
                            <Badge variant="secondary" className="text-[10px]">
                              {prod.category}
                            </Badge>
                          </div>
                          <div className="text-[11px] text-muted-foreground flex items-center gap-3">
                            <span>
                              Stok:{" "}
                              <strong
                                className={
                                  prod.stock > 0
                                    ? "text-foreground"
                                    : "text-amber-500"
                                }
                              >
                                {prod.stock} {prod.unit}
                              </strong>
                            </span>
                            <span>
                              Harga Jual:{" "}
                              <strong className="text-emerald-500 font-mono">
                                {formatRupiah(prod.selling_price)}
                              </strong>
                            </span>
                          </div>
                        </div>

                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleAddProductItem(prod)}
                          className="h-8 text-xs gap-1 shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          {existing ? (
                            <>
                              <Check className="h-3.5 w-3.5" /> +1 ({existing.quantity})
                            </>
                          ) : (
                            <>
                              <Plus className="h-3.5 w-3.5" /> Tambah
                            </>
                          )}
                        </Button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setProductPickerOpen(false)}>
                Selesai Memilih
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ─────────────────────────────────────────────────────────────
            MODAL 3: PILIH TIKET SERVIS (FILTER LOGIC STRICT)
           ───────────────────────────────────────────────────────────── */}
        <Dialog open={ticketSelectorOpen} onOpenChange={setTicketSelectorOpen}>
          <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
            <DialogHeader>
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <Search className="h-5 w-5 text-primary" />
                Pilih Tiket Servis untuk Surat Penawaran
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-3 py-1 flex-1 overflow-hidden flex flex-col">
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-600 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <Info className="h-4 w-4 shrink-0" /> Ketentuan Pemilihan Tiket Servis:
                </p>
                <p className="text-[11px] leading-relaxed">
                  Sesuai SOP resmi, Surat Penawaran Servis hanya dapat diterbitkan untuk
                  tiket dengan status <strong>"Menunggu Persetujuan Pelanggan"</strong>.
                  Tiket berstatus lain tetap ditampilkan untuk transparansi namun berstatus{" "}
                  <em>non-aktif (disabled)</em>.
                </p>
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Ketik nomor tiket, nama pelanggan, atau tipe unit..."
                  className="pl-9 h-9 text-xs"
                  value={ticketSearch}
                  onChange={(e) => setTicketSearch(e.target.value)}
                />
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {loadingOrders ? (
                  <div className="p-8 text-center text-xs text-muted-foreground">
                    Memuat data tiket servis...
                  </div>
                ) : serviceOrders.length === 0 ? (
                  <div className="p-8 text-center text-xs text-muted-foreground">
                    Tidak ada tiket servis ditemukan.
                  </div>
                ) : (
                  serviceOrders
                    .filter((o) => {
                      const q = ticketSearch.toLowerCase();
                      return (
                        o.ticket_number?.toLowerCase().includes(q) ||
                        o.customer_name?.toLowerCase().includes(q) ||
                        o.customer_phone?.toLowerCase().includes(q) ||
                        o.device_brand?.toLowerCase().includes(q) ||
                        o.device_model?.toLowerCase().includes(q)
                      );
                    })
                    .map((order) => {
                      const activeQuote =
                        order.active_quotation ||
                        quotations.find(
                          (q) =>
                            isQuotationActive(q) &&
                            (q.ticket_id === order.id ||
                              (order.ticket_number && q.ticket_number === order.ticket_number))
                        ) ||
                        null;
                      const hasActiveQuotation = Boolean(activeQuote);
                      const isSelectable =
                        order.status === "Menunggu Persetujuan Pelanggan" &&
                        !hasActiveQuotation;

                      return (
                        <div
                          key={order.id}
                          className={`p-3 rounded-lg border transition-all flex items-center justify-between gap-3 ${isSelectable
                            ? "border-primary/40 bg-card hover:bg-primary/5 cursor-pointer shadow-sm"
                            : "border-border/40 bg-muted/30 opacity-60 cursor-not-allowed"
                            }`}
                          onClick={() => {
                            if (isSelectable) {
                              handleSelectTicket(order);
                            } else if (hasActiveQuotation) {
                              toast.warning(
                                `Tiket #${order.ticket_number} sedang dalam proses penawaran aktif (${activeQuote.quotation_number}). Penawaran baru hanya diizinkan bila penawaran sebelumnya ditolak/dibatalkan/expired.`
                              );
                            } else {
                              toast.warning(
                                `Tiket #${order.ticket_number} berstatus "${order.status}". Hanya tiket "Menunggu Persetujuan Pelanggan" yang dapat dibuatkan penawaran.`
                              );
                            }
                          }}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`font-mono font-bold text-sm ${isSelectable ? "text-primary" : "text-muted-foreground"
                                  }`}
                              >
                                #{order.ticket_number}
                              </span>
                              <Badge
                                variant={isSelectable ? "default" : "secondary"}
                                className={`text-[10px] ${isSelectable
                                  ? "bg-amber-500 hover:bg-amber-600 text-white"
                                  : "bg-muted text-muted-foreground"
                                  }`}
                              >
                                {order.status}
                              </Badge>
                              {hasActiveQuotation && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] text-amber-600 border-amber-500/40 bg-amber-500/10 font-semibold"
                                >
                                  Dalam Proses Penawaran Aktif ({activeQuote.quotation_number})
                                </Badge>
                              )}
                              {isSelectable && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] text-success border-success/30 bg-success/5 font-semibold"
                                >
                                  ✓ Siap Dibuat Penawaran
                                </Badge>
                              )}
                            </div>

                            <p className="text-xs font-medium text-foreground truncate">
                              {order.customer_name} ({order.customer_phone})
                            </p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {order.device_brand} {order.device_model} ({order.device_type})
                              {order.damage_description && ` • ${order.damage_description}`}
                            </p>
                          </div>

                          <div className="shrink-0">
                            {isSelectable ? (
                              <Button
                                size="sm"
                                className="gradient-primary h-8 text-xs gap-1"
                              >
                                Pilih Tiket <ArrowRight className="h-3 w-3" />
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled
                                className="h-8 text-xs opacity-50"
                              >
                                {hasActiveQuotation ? "Penawaran Aktif" : "Tidak Tersedia"}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })
                )}
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setTicketSelectorOpen(false)}>
                Tutup
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ─────────────────────────────────────────────────────────────
            MODAL 4: PREVIEW DOKUMEN RESMI FORMAT A4 & PRINT VIEW
           ───────────────────────────────────────────────────────────── */}
        <Dialog
          open={!!previewQuotation}
          onOpenChange={(open) => !open && setPreviewQuotation(null)}
        >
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
                    {previewQuotation?.quotation_number}
                  </span>{" "}
                  • Berlaku 14 Hari Kalender
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1"
                  onClick={() => setSignatureModalOpen(true)}
                  title="Ubah Tanda Tangan Digital / Rekening"
                >
                  <PenTool className="h-3.5 w-3.5" /> TTD Digital
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1 text-success border-success/30 hover:bg-success/10"
                  onClick={() =>
                    previewQuotation && sendQuotationWhatsApp(previewQuotation)
                  }
                >
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                </Button>
                <Button
                  size="sm"
                  className="gradient-primary h-8 text-xs gap-1 shadow-sm"
                  onClick={() => handlePrintQuotation()}
                >
                  <Printer className="h-3.5 w-3.5" /> Cetak / Simpan PDF (A4)
                </Button>
              </div>
            </DialogHeader>

            {/* A4 Paper Canvas Container */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-muted/30 flex justify-center">
              {previewQuotation && (
                <div
                  id="printable-quotation"
                  className="bg-white text-black w-full max-w-[800px] shadow-lg rounded-sm border border-neutral-300 p-6 sm:p-10 font-sans text-xs leading-relaxed h-fit"
                  style={{ minHeight: "1100px" }}
                >
                  <QuotationDocumentView
                    quote={previewQuotation}
                    settings={financeSettings}
                  />
                </div>
              )}
            </div>

            <DialogFooter className="p-3 border-t bg-muted/20 flex flex-col sm:flex-row items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                {previewQuotation?.status === "sent" && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs gap-1"
                      onClick={() => {
                        if (!previewQuotation) return;
                        const target = previewQuotation;
                        setPreviewQuotation(null);
                        openEditQuotation(target);
                      }}
                    >
                      <Edit className="h-3.5 w-3.5" /> Edit / Pajak
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs text-success border-success/30 hover:bg-success/10 gap-1"
                      onClick={() =>
                        previewQuotation && setApproveConfirmTarget(previewQuotation)
                      }
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Pelanggan Menyetujui
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs text-destructive border-destructive/30 hover:bg-destructive/10 gap-1"
                      onClick={() =>
                        previewQuotation && setRejectConfirmTarget(previewQuotation)
                      }
                    >
                      <XCircle className="h-3.5 w-3.5" /> Pelanggan Menolak
                    </Button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPreviewQuotation(null)}
                >
                  Tutup
                </Button>
                <Button
                  size="sm"
                  className="gradient-primary"
                  onClick={() => handlePrintQuotation()}
                >
                  <Printer className="h-3.5 w-3.5 mr-1" /> Cetak / Simpan PDF
                </Button>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* MODAL 5: PENGATURAN TANDA TANGAN DIGITAL & REKENING */}
        <SignaturePadDialog
          open={signatureModalOpen}
          onOpenChange={setSignatureModalOpen}
          settings={financeSettings}
          userId={user?.id}
          onSaved={(updated) => {
            setFinanceSettings(updated);
            if (previewQuotation) {
              setPreviewQuotation((prev) =>
                prev
                  ? {
                    ...prev,
                    digital_signature_url: updated.digital_signature_url,
                    signer_name: updated.signer_name,
                  }
                  : null
              );
            }
          }}
        />

        {/* ALERT DIALOG: KONFIRMASI PERSETUJUAN */}
        <AlertDialog
          open={!!approveConfirmTarget}
          onOpenChange={(open) => !open && setApproveConfirmTarget(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 text-success">
                <CheckCircle2 className="h-5 w-5" />
                Konfirmasi Persetujuan Penawaran
              </AlertDialogTitle>
              <AlertDialogDescription className="space-y-2 text-xs">
                <p>
                  Apakah pelanggan/instansi{" "}
                  <strong>
                    {approveConfirmTarget?.customer_company ||
                      approveConfirmTarget?.customer_name}
                  </strong>{" "}
                  telah menyetujui Surat Penawaran{" "}
                  <strong>#{approveConfirmTarget?.quotation_number}</strong> sebesar{" "}
                  <strong>
                    {formatRupiah(approveConfirmTarget?.grand_total || 0)}
                  </strong>
                  ?
                </p>
                {approveConfirmTarget?.ticket_id ? (
                  <p className="p-2.5 rounded bg-muted text-foreground">
                    ⚙️ <strong>Tindakan Otomatis Sistem:</strong> Status tiket servis{" "}
                    <strong>#{approveConfirmTarget?.ticket_number}</strong> akan otomatis
                    dilanjutkan ke tahap <strong>"Perbaikan"</strong>.
                  </p>
                ) : (
                  <p className="p-2.5 rounded bg-muted text-foreground">
                    📦 Penawaran Barang ini akan ditandai sebagai <strong>Disetujui</strong>.
                    Anda dapat melanjutkan transaksi ke menu Kasir & Buat Nota (POS).
                  </p>
                )}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={approving}>Batal</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleApproveQuotation}
                disabled={approving}
                className="bg-success text-success-foreground hover:bg-success/90"
              >
                {approving ? "Memproses..." : "Ya, Pelanggan Menyetujui"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* ALERT DIALOG: KONFIRMASI PENOLAKAN */}
        <AlertDialog
          open={!!rejectConfirmTarget}
          onOpenChange={(open) => !open && setRejectConfirmTarget(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 text-destructive">
                <XCircle className="h-5 w-5" />
                Tandai Penawaran Ditolak
              </AlertDialogTitle>
              <AlertDialogDescription className="text-xs space-y-2">
                <p>
                  Apakah Anda yakin ingin menandai Surat Penawaran{" "}
                  <strong>#{rejectConfirmTarget?.quotation_number}</strong> sebagai ditolak
                  oleh pelanggan?
                </p>
                {rejectConfirmTarget?.ticket_id ? (
                  <div className="p-2 rounded bg-destructive/10 text-destructive text-[11px] space-y-1">
                    <p className="font-semibold">⚠️ Tindakan Otomatis Sistem:</p>
                    <p>
                      • Status tiket servis terkait{" "}
                      <strong>#{rejectConfirmTarget?.ticket_number}</strong> akan otomatis
                      diubah menjadi <strong>"Cancel by Customer"</strong>.
                    </p>
                    <p>
                      • Komponen sparepart (jika ada yang sempat dialokasikan pada tiket ini)
                      akan otomatis dikembalikan ke inventaris stok.
                    </p>
                  </div>
                ) : (
                  <p className="p-2 rounded bg-muted text-muted-foreground text-[11px]">
                    Penawaran Barang ini akan ditandai berstatus <strong>Ditolak</strong> dan
                    tidak mengurangi stok inventaris.
                  </p>
                )}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={rejecting}>Batal</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleRejectQuotation}
                disabled={rejecting}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {rejecting
                  ? "Menyimpan..."
                  : rejectConfirmTarget?.ticket_id
                    ? "Konfirmasi Tolak (Cancel by Customer)"
                    : "Konfirmasi Tolak Penawaran"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* ALERT DIALOG: KONFIRMASI HAPUS PENAWARAN */}
        <AlertDialog
          open={!!deleteConfirmTarget}
          onOpenChange={(open) => {
            if (!open && !deleting) setDeleteConfirmTarget(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 text-rose-500">
                <Trash2 className="h-5 w-5" />
                Hapus Dokumen Penawaran
              </AlertDialogTitle>
              <AlertDialogDescription className="text-xs space-y-2 pt-1">
                <p>
                  Apakah Anda yakin ingin menghapus surat penawaran{" "}
                  <strong>#{deleteConfirmTarget?.quotation_number}</strong> atas nama{" "}
                  <strong>
                    {deleteConfirmTarget?.customer_company ||
                      deleteConfirmTarget?.customer_name}
                  </strong>
                  ?
                </p>
                <p className="text-muted-foreground">
                  Tindakan ini akan menghapus dokumen penawaran dari daftar. Jika penawaran ini terkait tiket servis, kunci penawaran aktif pada tiket tersebut akan dilepas.
                </p>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>Batal</AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  handleDeleteQuotation();
                }}
                disabled={deleting}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {deleting ? "Menghapus..." : "Ya, Hapus Penawaran"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
  );

  return embedded ? content : <DashboardLayout>{content}</DashboardLayout>;
}

export default function FinanceQuotations() {
  return <QuotationsManagementTab />;
}
