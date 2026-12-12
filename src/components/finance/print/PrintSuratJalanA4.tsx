import { QRCodeSVG } from "qrcode.react";
import { FinanceDeliveryOrder, FinanceSettings } from "@/services/financeService";
import { useAuth } from "@/contexts/AuthContext";
import {
  STORE_INFO,
  printDomElementInIframe,
  resolvePrintSigner,
  safeFormatDatePrint,
} from "./printUtils";

export function printSuratJalanA4(deliveryOrder: FinanceDeliveryOrder) {
  printDomElementInIframe({
    elementId: "printable-surat-jalan-a4",
    documentTitle: `SuratJalan-${deliveryOrder.delivery_number}-A4`,
    wrapperId: "surat-jalan-a4-print-sheet",
    paperWidthCss: "210mm",
    pageCss: `
      @page {
        size: A4 portrait;
        margin: 10mm 12mm 10mm 12mm;
      }
    `,
    extraPrintCss: `
      #surat-jalan-a4-print-sheet > #printable-surat-jalan-a4 {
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
 * Dokumen 3: SURAT JALAN / DELIVERY ORDER (Kertas A4 Portrait)
 * - Relasi langsung dengan Invoice A4 (Ref. Invoice ZS/INV/...)
 * - Kolom Tabel: No | Kode/SKU | Nama Barang / Unit Perangkat | Kuantitas (Qty) | Satuan | Keterangan / Serial Number
 * - Harga satuan & total nominal rupiah 100% DISEMBUNYIKAN / DITIADAKAN
 * - 3 Slot Pengesahan: Yang Menerima | Pengirim / Kurir | Hormat Kami (Zona Service Balikpapan)
 */
export function PrintSuratJalanA4({
  deliveryOrder,
  settings,
}: {
  deliveryOrder: FinanceDeliveryOrder;
  settings?: FinanceSettings;
}) {
  const { user, profile, roles } = useAuth();
  const signer = resolvePrintSigner(
    profile,
    roles,
    user?.email,
    settings?.signer_name,
    settings?.signer_title
  );
  const signatureUrl = (settings?.digital_signature_url || "").trim() || null;

  const companyTrim = deliveryOrder.recipient_company?.trim() || "";
  const nameTrim = deliveryOrder.recipient_name?.trim() || "";
  const contactTrim = deliveryOrder.contact_person?.trim() || "";
  const hasDistinctCompany = Boolean(
    companyTrim && companyTrim.toLowerCase() !== nameTrim.toLowerCase()
  );
  const recipientHeader = hasDistinctCompany
    ? `${companyTrim} (UP: ${nameTrim})`
    : companyTrim || nameTrim || "-";

  return (
    <div
      id="printable-surat-jalan-a4"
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
            value={`${STORE_INFO.whatsappUrl}?text=${encodeURIComponent(
              `Konfirmasi Surat Jalan ${deliveryOrder.delivery_number}`
            )}`}
            size={52}
            bgColor="#ffffff"
            fgColor="#000000"
            level="M"
          />
        </div>
      </div>

      {/* B. Judul Surat Jalan */}
      <div className="text-center mb-4">
        <h2 className="text-base font-black uppercase tracking-wider border-b-2 border-black inline-block pb-0.5">
          SURAT JALAN (DELIVERY ORDER)
        </h2>
        <p className="text-[10.5px] font-mono font-bold text-black mt-1">
          Nomor Surat Jalan: {deliveryOrder.delivery_number}
        </p>
      </div>

      {/* C. Data Tujuan Pengiriman & Referensi Invoice */}
      <div className="grid grid-cols-2 gap-3 mb-4 text-[10.5px]">
        <div className="border border-black p-2.5 bg-neutral-50 space-y-1">
          <p className="text-[9px] font-bold uppercase tracking-wider text-neutral-600">
            TUJUAN PENGIRIMAN / PENERIMA
          </p>
          <p className="font-bold text-black text-xs">{recipientHeader}</p>
          <p className="text-neutral-800">
            <span className="font-semibold">Alamat Pengiriman:</span>{" "}
            {deliveryOrder.delivery_address?.trim() || "-"}
          </p>
          <p className="text-neutral-800">
            <span className="font-semibold">Contact Person:</span>{" "}
            {deliveryOrder.contact_person?.trim() || deliveryOrder.recipient_name}
            {deliveryOrder.contact_phone ? ` (${deliveryOrder.contact_phone})` : ""}
          </p>
        </div>

        <div className="border border-black p-2.5 space-y-1">
          <p className="text-[9px] font-bold uppercase tracking-wider text-neutral-600">
            REFERENSI DOKUMEN PENGIRIMAN
          </p>
          <table className="w-full text-[10.5px]">
            <tbody>
              <tr>
                <td className="text-neutral-600 py-0.5">Ref. Dokumen Acuan</td>
                <td className="font-mono font-bold text-right text-black">
                  {deliveryOrder.source_number ||
                    deliveryOrder.invoice_number ||
                    deliveryOrder.quotation_number ||
                    "-"}
                </td>
              </tr>
              <tr>
                <td className="text-neutral-600 py-0.5">Tanggal Kirim</td>
                <td className="font-semibold text-right">
                  {safeFormatDatePrint(deliveryOrder.delivery_date, "dd MMMM yyyy")}
                </td>
              </tr>
              <tr>
                <td className="text-neutral-600 py-0.5">Pengirim / Kurir</td>
                <td className="font-semibold text-right">
                  {deliveryOrder.courier_name?.trim() || "Tim Zona Service"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-[10.5px] mb-3">
        Bersama surat jalan ini kami kirimkan / serahkan barang maupun unit perangkat
        dalam kondisi baik dengan rincian sebagai berikut:
      </p>

      {/* D. Tabel Barang TANPA NOMINAL HARGA */}
      <div className="mb-4">
        <table className="w-full text-[10.5px] border-collapse border border-black">
          <thead>
            <tr className="bg-neutral-100 text-center font-bold">
              <th className="border border-black p-1.5 w-9">No</th>
              <th className="border border-black p-1.5 w-24">Kode / SKU</th>
              <th className="border border-black p-1.5 text-left">
                Nama Barang / Unit Perangkat
              </th>
              <th className="border border-black p-1.5 w-16">Kuantitas (Qty)</th>
              <th className="border border-black p-1.5 w-16">Satuan</th>
              <th className="border border-black p-1.5 w-40 text-left">
                Keterangan / Serial Number
              </th>
            </tr>
          </thead>
          <tbody>
            {(deliveryOrder.items || []).map((item, idx) => (
              <tr key={idx}>
                <td className="border border-black p-1.5 text-center font-mono">
                  {idx + 1}
                </td>
                <td className="border border-black p-1.5 text-center font-mono text-[10px]">
                  {item.sku || "-"}
                </td>
                <td className="border border-black p-1.5 font-semibold text-black">
                  {item.description}
                </td>
                <td className="border border-black p-1.5 text-center font-mono font-bold">
                  {item.quantity}
                </td>
                <td className="border border-black p-1.5 text-center">
                  {item.unit || "Pcs"}
                </td>
                <td className="border border-black p-1.5 text-[10px]">
                  {[item.serial_number, item.notes].filter(Boolean).join(" • ") || "-"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {deliveryOrder.notes && (
        <div className="mb-4 p-2 border border-black bg-neutral-50 text-[10px]">
          <span className="font-bold">Catatan Pengiriman: </span>
          <span>{deliveryOrder.notes}</span>
        </div>
      )}

      <div className="mb-5 p-2 border border-dashed border-neutral-400 text-[9.5px] text-neutral-700">
        <strong>Catatan Penerimaan:</strong> Mohon periksa jumlah dan kondisi fisik barang/unit
        sebelum menandatangani Surat Jalan ini. Surat Jalan ini merupakan bukti sah serah terima fisik
        dan bukan merupakan bukti penagihan harga.
      </div>

      {/* E. Slot Pengesahan: 3 Kolom Tanda Tangan A4 */}
      <div
        className="mt-8 pt-3 border-t border-black"
        style={{ pageBreakInside: "avoid", breakInside: "avoid" }}
      >
        <table className="w-full text-center text-[10.5px]">
          <tbody>
            <tr>
              <td className="w-1/3 align-top px-2">
                <p className="font-bold">Yang Menerima,</p>
                <p className="text-[9.5px] text-neutral-700 font-semibold">
                  {companyTrim || "Customer / Instansi"}
                </p>
                <div className="h-20" />
              </td>
              <td className="w-1/3 align-top px-2">
                <p className="font-bold">Pengirim / Kurir,</p>
                <p className="text-[9.5px] text-neutral-700">Ekspedisi / Petugas</p>
                <div className="h-20" />
              </td>
              <td className="w-1/3 align-top px-2">
                <p className="font-bold">Hormat Kami,</p>
                <p className="text-[9.5px] text-neutral-700 font-semibold">
                  Zona Service Balikpapan
                </p>
                <div className="h-20 flex items-center justify-center px-2">
                  {signatureUrl ? (
                    <img
                      src={signatureUrl}
                      alt="Tanda Tangan Digital Zona Service"
                      className="max-h-16 max-w-[140px] object-contain mx-auto"
                    />
                  ) : null}
                </div>
              </td>
            </tr>
            <tr>
              <td className="px-2">
                <p className="font-bold underline">
                  ( {contactTrim || nameTrim || companyTrim || "............................"} )
                </p>
                <p className="text-[9px] text-neutral-600">
                  {companyTrim
                    ? `${companyTrim} • Nama & Stempel`
                    : "Nama & Stempel"}
                </p>
              </td>
              <td className="px-2">
                <p className="font-bold underline">
                  ( {deliveryOrder.courier_name?.trim() || "............................"} )
                </p>
                <p className="text-[9px] text-neutral-600">Petugas Pengirim</p>
              </td>
              <td className="px-2">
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
