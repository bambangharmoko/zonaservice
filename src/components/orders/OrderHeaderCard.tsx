import { QRCodeSVG } from "qrcode.react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/StatusBadge";
import { getPublicUrl } from "@/lib/appUrls";
import {
  ArrowLeft,
  MessageCircle,
  Edit,
  StickyNote,
  Printer,
  AlertTriangle,
  RefreshCw,
  UserCheck,
  Bell,
  Link2,
  ExternalLink,
  CheckCircle,
  Lock,
  XCircle,
  FileText,
  ShieldCheck,
  Copy,
} from "lucide-react";
import {
  OrderDetailContextValue,
  InvoiceItem,
  QC_COMPONENTS,
  getRoleBadgeColor,
} from "@/hooks/useOrderDetail";

interface OrderHeaderCardProps {
  detail: OrderDetailContextValue;
}

export function OrderHeaderCard({ detail }: OrderHeaderCardProps) {
  const {
    navigate,
    hasRole,
    order,
    photos,
    creatorName,
    creatorUsername,
    creatorRole,
    assigneeName,
    isTechnician,
    isMyTicket,
    isWaitingCustomerApproval,
    isOrderLate,
    isStaleTechnicianTicket,
    delayReason,
    setDelayReason,
    saveDelayReason,
    savingDelayReason,
    sendingTechReminder,
    sendTechReminder,
    canEdit,
    handleEdit,
    sendWhatsApp,
    openNotepad,
    hasUnreadNotes,
    pendingQuotationLock,
    approvedQuotationBadge,
    latestTicketQuotation,
    isOwner,
    isAdminOrOwner,
    canReassign,
    assigningTech,
    handleSelfAssign,
    openAssignDialog,
    linkedOriginalTicket,
    linkedWarrantyTickets,
    setLinkedModalTicket,
    unitChecks,
    setLightboxUrl,
    handleCopyApprovalLink,
    handleSendCustomerApprovalWA,
  } = detail;

  if (!order) return null;

  return (
    <>
      {/* Print Layout - Only visible when printing */}
      <div className="hidden print:block text-black text-sm font-sans">
        <div className="flex justify-between items-center mb-2">
          <div className="flex flex-col items-center gap-1 w-24">
            <QRCodeSVG
              value="https://wa.me/6285117081297"
              size={54}
              bgColor="#ffffff"
              fgColor="#000000"
              level="M"
            />
            <p className="text-[9px] font-medium mt-1 text-center leading-tight">WhatsApp Kami</p>
          </div>

          <div className="text-center flex-1 px-2">
            <h1 className="text-base font-bold uppercase mb-0.5">
              Formulir Tanda Terima Servis / Perbaikan
            </h1>
            <h2 className="text-sm font-bold">Zona Service Balikpapan</h2>
            <p className="text-[9px]">
              Jalan Karya Mukti II No 28 RT 26 | Telp/WA: +62 851-1708-1297 | Email:
              zonaservicebalikpapan@gmail.com
            </p>
          </div>

          <div className="flex flex-col items-center gap-1 w-24">
            <QRCodeSVG
              value={getPublicUrl(`/track/${order.ticket_number}`)}
              size={54}
              bgColor="#ffffff"
              fgColor="#000000"
              level="M"
            />
            <p className="text-[9px] font-medium mt-1 text-center leading-tight">Lacak Tiket</p>
          </div>
        </div>

        {/* Informasi Pengguna */}
        <div className="mb-2">
          <h3 className="font-bold text-sm mb-1 border-b border-black pb-1">
            👤 INFORMASI PENGGUNA
          </h3>
          <table className="w-full text-[11px] border-collapse border border-black">
            <tbody>
              <tr>
                <td className="border border-black p-1 font-bold w-1/3 bg-gray-100">ID Service</td>
                <td className="border border-black p-1">{order.ticket_number}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold bg-gray-100">Nama Pelanggan</td>
                <td className="border border-black p-1">{order.customer_name}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold bg-gray-100">
                  Nomor Telepon/Ponsel
                </td>
                <td className="border border-black p-1">{order.customer_phone}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold bg-gray-100">Email</td>
                <td className="border border-black p-1">{order.customer_email || "-"}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold bg-gray-100">
                  Tanggal Masuk / Waktu
                </td>
                <td className="border border-black p-1">
                  {new Date(order.created_at).toLocaleString("id-ID", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Informasi Produk */}
        <div className="mb-2">
          <h3 className="font-bold text-sm mb-1 border-b border-black pb-1">
            💻 INFORMASI PRODUK
          </h3>
          <table className="w-full text-[11px] border-collapse border border-black">
            <tbody>
              <tr>
                <td className="border border-black p-1 font-bold w-1/3 bg-gray-100">
                  Jenis Perangkat
                </td>
                <td className="border border-black p-1">
                  {order.device_type}{" "}
                  {order.device_type_other ? `(${order.device_type_other})` : ""}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold bg-gray-100">Merek & Model</td>
                <td className="border border-black p-1">
                  {order.device_brand} {order.device_model}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold bg-gray-100">
                  Nomor Seri (SN) / IMEI
                </td>
                <td className="border border-black p-1">{order.serial_number || "-"}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold bg-gray-100">
                  Kelengkapan (Aksesori)
                </td>
                <td className="border border-black p-1">{order.unit_accessories || "-"}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Keluhan & Diagnosa Awal */}
        <div className="mb-2">
          <h3 className="font-bold text-sm mb-1 border-b border-black pb-1">
            🛠️ KELUHAN & DIAGNOSA AWAL
          </h3>
          <table className="w-full text-[11px] border-collapse border border-black">
            <tbody>
              <tr>
                <td className="border border-black p-1 font-bold w-1/3 bg-gray-100 align-top">
                  Permasalahan Unit
                </td>
                <td className="border border-black p-1">
                  {order.problem_explanation || order.damage_description || "-"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Syarat dan Ketentuan Layanan */}
        <div className="mb-2 text-[9px] leading-tight">
          <h3 className="font-bold text-sm mb-1 border-b border-black pb-1">
            📜 SYARAT DAN KETENTUAN LAYANAN
          </h3>
          <p className="italic mb-0.5">
            *(Silakan pelanggan membaca S&amp;K di bawah ini sebelum menandatangani)*
          </p>
          <ol className="list-decimal pl-4 space-y-0.5 mb-1.5">
            <li>
              <strong>Risiko Kehilangan Data:</strong> Kami tidak bertanggung jawab atas
              kehilangan, kerusakan, atau kebocoran data selama proses pengecekan maupun
              perbaikan. Pelanggan sangat disarankan untuk melakukan <em>backup</em> data pribadi
              secara mandiri sebelum menyerahkan unit.
            </li>
            <li>
              <strong>Batas Waktu Pengambilan Unit:</strong> Unit yang telah selesai diperbaiki
              atau dibatalkan, namun tidak diambil dalam kurun waktu <strong>3 (tiga) bulan</strong>{" "}
              sejak pelanggan dihubungi, maka segala bentuk kerusakan, kehilangan, atau penyusutan
              nilai barang sudah berada di luar tanggung jawab kami. Pihak toko berhak mengelola unit
              tersebut untuk menutupi biaya administrasi dan penyimpanan.
            </li>
            <li>
              <strong>Risiko Unit Mati Total:</strong> Untuk unit yang diserahkan dalam{" "}
              <strong>Kondisi apa pun</strong>, apabila sebelumnya pelanggan telah diinformasikan
              oleh teknisi bahwa terdapat risiko unit menjadi Mati Total selama proses
              pembongkaran, pengecekan, atau perbaikan, maka kami tidak bertanggung jawab jika hal
              tersebut benar-benar terjadi. Tindakan perbaikan komponen elektronik memiliki risiko
              teknis bawaan yang terkadang di luar kendali.
            </li>
            <li>
              <strong>Pengecekan Gratis (<em>Free Diagnostic</em>):</strong> Kami tidak memungut
              biaya pengecekan atau diagnosa. Apabila setelah dilakukan pengecekan pelanggan
              memutuskan untuk membatalkan perbaikan (misalnya karena estimasi biaya tidak
              disetujui), unit akan dirakit kembali dan dikembalikan{" "}
              <strong>tanpa dikenakan biaya apa pun</strong>.
            </li>
            <li>
              <strong>Garansi Perbaikan:</strong> Garansi servis berlaku selama{" "}
              <strong>30 Hari</strong> terhitung sejak unit selesai diperbaiki atau diambil. Garansi
              ini <strong>hanya berlaku</strong> untuk jenis keluhan dan pergantian suku cadang yang
              sama.
            </li>
            <li>
              <strong>Klaim &amp; Batalnya Garansi (Void):</strong> Garansi otomatis hangus atau
              tidak berlaku apabila unit kembali dengan keluhan/kerusakan pada komponen yang{" "}
              <strong>berbeda</strong> dari riwayat perbaikan sebelumnya. Garansi juga batal jika
              ditemukan indikasi kelalaian pemakaian (<em>human error</em>), seperti cacat fisik
              (jatuh, terbentur, pecah), atau indikasi unit terkena cairan setelah perbaikan selesai.
            </li>
            <li>
              <strong>Keamanan Unit &amp; Kejadian Tak Terduga:</strong> Kami berkomitmen penuh
              untuk menjaga keamanan unit Anda selama berada di bengkel kami. Namun, apabila terjadi
              kejadian luar biasa di luar kendali kami (<em>force majeure</em>) seperti bencana
              alam, kebakaran, atau musibah tak terduga lainnya, maka segala bentuk penyelesaian
              akan dibicarakan secara musyawarah dan kekeluargaan demi menemukan solusi terbaik bagi
              kedua belah pihak.
            </li>
          </ol>
          <div className="border border-black p-1 bg-gray-50">
            <p className="font-bold mb-0.5 text-[9px]">PERNYATAAN PELANGGAN</p>
            <p>
              Saya telah membaca, memahami, dan menyetujui seluruh Syarat dan Ketentuan di atas. Saya
              juga mengonfirmasi bahwa data informasi produk yang diserahkan adalah benar.
            </p>
          </div>
        </div>

        {/* Signatures */}
        <div className="mt-4">
          <table className="w-full text-center text-[11px]">
            <tbody>
              <tr>
                <td className="w-1/2 pb-8">
                  <strong>Tanda Tangan Pelanggan</strong>
                </td>
                <td className="w-1/2 pb-8">
                  <strong>Tanda Tangan Penerima</strong>
                </td>
              </tr>
              <tr>
                <td>( ................................................. )</td>
                <td>( ................................................. )</td>
              </tr>
              <tr>
                <td>
                  <strong>
                    Nama: {order.customer_name || "................................................."}
                  </strong>
                </td>
                <td>
                  <strong>
                    Nama:{" "}
                    {creatorUsername !== "Unknown" && creatorUsername !== "-"
                      ? creatorUsername
                      : "................................................."}
                  </strong>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Screen Header */}
      <div className="flex items-center justify-between print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-xl font-bold">{order.ticket_number}</h1>
            <p className="text-sm text-muted-foreground">{order.customer_name}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <StatusBadge status={order.status} />
          {pendingQuotationLock ? (
            <Badge
              variant="outline"
              className="text-[11px] font-semibold border-amber-500/50 bg-amber-500/15 text-amber-600 dark:text-amber-400 gap-1"
              title={`Tiket terkunci mutlak selama Penawaran Resmi ${pendingQuotationLock.quotation_number} berstatus Pending`}
            >
              <Lock className="h-3 w-3 shrink-0" />
              <span>Terkunci Penawaran</span>
            </Badge>
          ) : approvedQuotationBadge ? (
            <Badge
              variant="outline"
              className="text-[11px] font-semibold border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 gap-1"
              title={`Penawaran Resmi ${approvedQuotationBadge.quotation_number} telah disetujui pelanggan`}
            >
              <CheckCircle className="h-3 w-3 shrink-0" />
              <span>
                {latestTicketQuotation?.approval_source === "customer_token" ||
                order.approval_status === "approved"
                  ? "Penawaran Disetujui Pelanggan"
                  : "Penawaran Disetujui"}
              </span>
            </Badge>
          ) : latestTicketQuotation?.status === "rejected" ? (
            <Badge
              variant="outline"
              className="text-[11px] font-semibold border-destructive/50 bg-destructive/10 text-destructive gap-1"
              title={`Penawaran Resmi ${latestTicketQuotation.quotation_number} dibatalkan/ditolak`}
            >
              <XCircle className="h-3 w-3 shrink-0" />
              <span>
                {latestTicketQuotation?.approval_source === "customer_token" ||
                order.approval_status === "cancelled"
                  ? "Penawaran Dibatalkan Pelanggan"
                  : "Penawaran Ditolak"}
              </span>
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 print:hidden">
        {canEdit && (
          <Button variant="outline" size="sm" onClick={handleEdit}>
            <Edit className="h-3 w-3 mr-1" /> Edit
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={sendWhatsApp}>
          <MessageCircle className="h-3 w-3 mr-1" /> WhatsApp
        </Button>
        <Button variant="outline" size="sm" onClick={openNotepad} className="relative">
          <StickyNote className="h-3 w-3 mr-1" /> Notepad
          {hasUnreadNotes && (
            <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-destructive" />
          )}
        </Button>
        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <Printer className="h-3 w-3 mr-1" /> Cetak
        </Button>
      </div>

      {isTechnician && !isMyTicket && (
        <div className="text-xs text-muted-foreground bg-muted/50 p-2 rounded-lg text-center print:hidden">
          🔒 Mode View Only — Ambil tiket ini terlebih dahulu untuk mengupdate status.
        </div>
      )}

      {order.edited_by && (
        <div className="text-xs text-warning bg-warning/10 p-2 rounded-lg print:hidden">
          {order.edited_by}
        </div>
      )}

      {isWaitingCustomerApproval && (
        <Card className="border-amber-500/30 bg-amber-500/5 print:hidden">
          <CardContent className="p-3.5 text-xs sm:text-sm text-amber-700 dark:text-amber-300 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Menunggu konfirmasi pelanggan — penghitung keterlambatan update (SLA) dan input alasan
              terlambat dijeda otomatis hingga ada keputusan pelanggan.
            </span>
          </CardContent>
        </Card>
      )}

      {isStaleTechnicianTicket && (
        <Card className="border-destructive/40 bg-destructive/5 print:hidden">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base text-destructive">
              <AlertTriangle className="h-4 w-4" /> Tiket Terlambat Di-update
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-destructive">
              Tiket ini belum diperbarui lebih dari{" "}
              {order.status === "Menunggu Sparepart" ? "72 jam (3 hari)" : "24 jam"}. Isi alasan
              keterlambatan sebelum update status.
            </p>
            <Textarea
              value={delayReason}
              onChange={(e) => setDelayReason(e.target.value)}
              placeholder="Tulis alasan keterlambatan update..."
              className="min-h-[80px]"
            />
            <Button
              size="sm"
              onClick={saveDelayReason}
              disabled={savingDelayReason || !delayReason.trim()}
            >
              {savingDelayReason ? "Menyimpan..." : "Simpan Alasan"}
            </Button>
          </CardContent>
        </Card>
      )}

      {(order as any).update_delay_reason && (isOwner || isAdminOrOwner) && (
        <Card className="border-warning/30 bg-warning/10 print:hidden">
          <CardContent className="p-4 text-sm">
            <p className="font-medium text-warning">Alasan keterlambatan teknisi</p>
            <p className="mt-1 text-foreground">{(order as any).update_delay_reason}</p>
          </CardContent>
        </Card>
      )}

      {/* Creator & Assignee Attribution with Role */}
      <Card className="print:hidden">
        <CardContent className="p-4">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-muted-foreground mb-1">📝 Dibuat oleh (Creator)</p>
              <p className="font-medium">{creatorName}</p>
              <Badge className={`text-[10px] px-1.5 py-0 mt-1 ${getRoleBadgeColor(creatorRole)}`}>
                {creatorRole}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-1">🔧 Teknisi (Assignee)</p>
              <div className="flex items-center gap-1.5 flex-wrap">
                {order.assigned_technician ? (
                  <p className="font-medium">{assigneeName}</p>
                ) : (
                  <Badge
                    variant="outline"
                    className="text-destructive border-destructive/30 bg-destructive/10 text-xs font-normal"
                  >
                    Belum ditugaskan
                  </Badge>
                )}
              </div>

              {!["Close", "Cancelled"].includes(order.status) && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {!order.assigned_technician ? (
                    isTechnician ? (
                      <Button
                        variant="default"
                        size="sm"
                        className="h-6 text-[10px] gradient-primary px-2"
                        onClick={handleSelfAssign}
                        disabled={assigningTech}
                      >
                        <UserCheck className="h-2.5 w-2.5 mr-1" />
                        {assigningTech ? "Menugaskan..." : "Ambil Pengerjaan"}
                      </Button>
                    ) : isAdminOrOwner ? (
                      <Button
                        variant="default"
                        size="sm"
                        className="h-6 text-[10px] gradient-primary px-2"
                        onClick={() => openAssignDialog("")}
                      >
                        <UserCheck className="h-2.5 w-2.5 mr-1" /> Tugaskan Teknisi
                      </Button>
                    ) : null
                  ) : (
                    canReassign && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 text-[10px]"
                        onClick={() => openAssignDialog(order.assigned_technician || "")}
                      >
                        <RefreshCw className="h-2.5 w-2.5 mr-1" /> Reassign
                      </Button>
                    )
                  )}
                </div>
              )}

              {isOrderLate && (isOwner || isAdminOrOwner) && order.assigned_technician && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-1.5 h-6 text-[10px] border-destructive/40 text-destructive hover:bg-destructive/10"
                  disabled={sendingTechReminder}
                  onClick={sendTechReminder}
                >
                  <Bell className="h-2.5 w-2.5 mr-1" />
                  {sendingTechReminder ? "Mengirim..." : "Ingatkan"}
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tiket Servis Asal (Garansi Toko) */}
      {linkedOriginalTicket && (
        <Card className="border-primary/40 bg-gradient-to-r from-primary/5 via-primary/10 to-primary/5 print:hidden">
          <CardContent className="p-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link2 className="h-4 w-4 text-primary shrink-0" />
                  <span className="text-xs font-bold uppercase tracking-wider text-primary">
                    Tiket Servis Asal (Klaim Garansi)
                  </span>
                  <Badge variant="outline" className="text-[11px] font-bold">
                    #{linkedOriginalTicket.ticket_number}
                  </Badge>
                  <StatusBadge status={linkedOriginalTicket.status} />
                </div>
                <p className="text-sm font-medium text-foreground">
                  {[linkedOriginalTicket.device_brand, linkedOriginalTicket.device_model]
                    .filter(Boolean)
                    .join(" ") ||
                    linkedOriginalTicket.device_type ||
                    "-"}
                  <span className="text-muted-foreground font-normal ml-2">
                    — {linkedOriginalTicket.customer_name} ({linkedOriginalTicket.customer_phone})
                  </span>
                </p>
                {linkedOriginalTicket.damage_description && (
                  <p className="text-xs text-muted-foreground line-clamp-1">
                    Kerusakan Asal: {linkedOriginalTicket.damage_description}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs bg-background/80"
                  onClick={() => setLinkedModalTicket(linkedOriginalTicket)}
                >
                  Ringkasan
                </Button>
                <Button
                  size="sm"
                  className="h-8 text-xs gradient-primary"
                  onClick={() => navigate(`/dashboard/orders/${linkedOriginalTicket.ticket_number}`)}
                >
                  <ExternalLink className="h-3.5 w-3.5 mr-1" />
                  Buka Tiket Asal
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tiket Klaim Garansi Turunan */}
      {linkedWarrantyTickets.length > 0 && (
        <Card className="border-amber-500/40 bg-amber-500/5 print:hidden">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                Riwayat Tiket Klaim Garansi ({linkedWarrantyTickets.length})
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {linkedWarrantyTickets.map((wt) => (
                <div
                  key={wt.id}
                  className="p-3 rounded-lg border border-border bg-card/90 space-y-1.5 text-xs flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-foreground">#{wt.ticket_number}</span>
                    <StatusBadge status={wt.status} />
                  </div>
                  <p className="text-muted-foreground line-clamp-1">
                    {[wt.device_brand, wt.device_model].filter(Boolean).join(" ") ||
                      wt.device_type ||
                      "-"}
                  </p>
                  <div className="flex items-center justify-between pt-1 border-t border-border/50">
                    <span className="text-muted-foreground text-[10px]">
                      {new Date(wt.created_at).toLocaleDateString("id-ID")}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => setLinkedModalTicket(wt)}
                      >
                        Detail
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => navigate(`/dashboard/orders/${wt.ticket_number}`)}
                      >
                        Buka
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Customer & Unit Info */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print:hidden">
        <Card className="h-full">
          <CardContent className="p-4 space-y-1">
            <p className="font-semibold text-sm mb-2">Info Pelanggan</p>
            <p className="text-sm text-muted-foreground">
              Nama: <span className="text-foreground font-medium">{order.customer_name}</span>
            </p>
            <p className="text-sm text-muted-foreground">
              Telepon: <span className="text-foreground font-medium">{order.customer_phone}</span>
            </p>
            {order.customer_email && (
              <p className="text-sm text-muted-foreground">
                Email: <span className="text-foreground font-medium">{order.customer_email}</span>
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="h-full">
          <CardContent className="p-4 space-y-1">
            <p className="font-semibold text-sm mb-2">Info Unit</p>
            <p className="text-sm text-muted-foreground">
              Perangkat:{" "}
              <span className="text-foreground font-medium">
                {[order.device_brand, order.device_model].filter(Boolean).join(" ") ||
                  order.device_type ||
                  "-"}
              </span>
            </p>
            <p className="text-sm text-muted-foreground">
              Tipe Servis:{" "}
              <span className="text-foreground font-medium">{order.service_type || "-"}</span>
            </p>
            {order.unit_condition && (
              <p className="text-sm text-muted-foreground">
                Kondisi: <span className="text-foreground font-medium">{order.unit_condition}</span>
              </p>
            )}
            {order.unit_accessories && (
              <p className="text-sm text-muted-foreground">
                Kelengkapan:{" "}
                <span className="text-foreground font-medium">{order.unit_accessories}</span>
              </p>
            )}
            {(order as any).damage_description && (
              <p className="text-sm text-muted-foreground">
                Deskripsi:{" "}
                <span className="text-foreground font-medium">
                  {(order as any).damage_description}
                </span>
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Unit Checks */}
      {order.unit_checks && (
        <div className="space-y-4 print:hidden">
          {(() => {
            const STANDARD_CHECK_ITEMS = [
              "Speaker",
              "Camera",
              "Touchpad",
              "Keyboard",
              "Wifi",
              "LCD Panel",
            ];
            const validChecks: Record<string, boolean> = {};
            const qcChecksRead: Record<string, any> = {};

            const isManualInitialCheckOnly = Boolean(
              (unitChecks as any)._manual_initial_check_only
            );

            for (const [k, v] of Object.entries(unitChecks)) {
              if (k.startsWith("_")) continue;
              if (k.startsWith("qc_")) qcChecksRead[k.replace("qc_", "")] = v;
              else validChecks[k] = Boolean(v);
            }

            const uncheckedAwal: string[] = [];
            const checkedAwal: string[] = [];
            const manualComments: string[] = [];

            if (!isManualInitialCheckOnly) {
              for (const item of STANDARD_CHECK_ITEMS) {
                const label = item === "Wifi" ? "Wi-Fi" : item;
                if (!validChecks[item]) uncheckedAwal.push(label);
                else checkedAwal.push(label);
              }
            }

            for (const [k, v] of Object.entries(validChecks)) {
              if (!STANDARD_CHECK_ITEMS.includes(k) && k !== "Wi-Fi" && v) {
                manualComments.push(k);
              }
            }

            const hasInitialChecks =
              checkedAwal.length > 0 || uncheckedAwal.length > 0 || manualComments.length > 0;

            const hasQcChecks = Object.keys(qcChecksRead).length > 0;
            const uncheckedQc: string[] = [];
            const checkedQc: string[] = [];
            for (const item of QC_COMPONENTS) {
              if (qcChecksRead[item] !== undefined) {
                if (!qcChecksRead[item]) uncheckedQc.push(item);
                else checkedQc.push(item);
              }
            }

            return (
              <>
                {hasInitialChecks && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">Pengecekan Awal Unit</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-4">
                      {checkedAwal.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-sm font-semibold text-green-700 dark:text-green-500">
                            Kondisi Baik
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {checkedAwal.map((item) => (
                              <div
                                key={item}
                                className="flex items-center gap-1.5 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800 rounded-md px-2.5 py-1 text-xs"
                              >
                                <CheckCircle className="h-3.5 w-3.5" />
                                <span>{item}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {uncheckedAwal.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-sm font-semibold text-amber-600 dark:text-amber-500">
                            Tidak Dapat Diperiksa / Tidak Berfungsi
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {uncheckedAwal.map((item) => (
                              <div
                                key={item}
                                className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-md px-2.5 py-1 text-xs"
                              >
                                <AlertTriangle className="h-3.5 w-3.5" />
                                <span>{item}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {manualComments.length > 0 && (
                        <div
                          className={`space-y-2 ${
                            checkedAwal.length > 0 || uncheckedAwal.length > 0
                              ? "pt-2 border-t border-border mt-2"
                              : ""
                          }`}
                        >
                          <p className="text-sm font-semibold text-muted-foreground">
                            {isManualInitialCheckOnly
                              ? "Hasil Pengecekan Awal (Manual)"
                              : "Komentar Tambahan"}
                          </p>
                          <div className="flex flex-col gap-1.5">
                            {manualComments.map((comment, i) => (
                              <div key={i} className="text-sm flex items-start gap-2">
                                <StickyNote className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
                                <span className="whitespace-pre-line">{comment}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
                )}

                {hasQcChecks && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">Hasil Quality Control Unit</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-4">
                        {checkedQc.length > 0 && (
                          <div className="space-y-2">
                            <p className="text-sm font-semibold text-green-700 dark:text-green-500">
                              Kondisi Baik
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {checkedQc.map((item) => (
                                <div
                                  key={item}
                                  className="flex items-center gap-1.5 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800 rounded-md px-2.5 py-1 text-xs"
                                >
                                  <CheckCircle className="h-3.5 w-3.5" />
                                  <span>{item}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {uncheckedQc.length > 0 && (
                          <div className="space-y-2">
                            <p className="text-sm font-semibold text-amber-600 dark:text-amber-500">
                              Tidak Lolos QC / Perlu Perhatian
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {uncheckedQc.map((item) => (
                                <div
                                  key={item}
                                  className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-md px-2.5 py-1 text-xs"
                                >
                                  <AlertTriangle className="h-3.5 w-3.5" />
                                  <span>{item}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {qcChecksRead.note_text && (
                          <div className="space-y-2 pt-2 border-t border-border mt-2">
                            <p className="text-sm font-semibold text-muted-foreground">
                              Komentar Tambahan
                            </p>
                            <div className="text-sm flex items-start gap-2">
                              <StickyNote className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
                              <span>{qcChecksRead.note_text}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* Photos */}
      {photos.length > 0 && (
        <Card className="print:hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Foto Unit</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-3 gap-2">
              {photos.map((p: any) => (
                <div key={p.id} className="cursor-pointer" onClick={() => setLightboxUrl(p.photo_url)}>
                  <img
                    src={p.photo_url}
                    alt={p.label}
                    className="rounded-lg w-full aspect-square object-cover hover:opacity-80 transition-opacity"
                  />
                  <p className="text-xs text-center text-muted-foreground mt-1">{p.label}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Invoice Info */}
      {order.invoice_items && (
        <Card className="print:hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Invoice</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-1 text-sm">
              {(order.invoice_items as InvoiceItem[]).map((item, i) => (
                <div key={i} className="flex justify-between">
                  <span>{item.description}</span>
                  <span className="font-medium">
                    Rp {(item.amount ?? 0).toLocaleString("id-ID")}
                  </span>
                </div>
              ))}
              <div className="flex justify-between pt-2 border-t border-border font-bold">
                <span>Total</span>
                <span>Rp {order.final_cost?.toLocaleString("id-ID")}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Unassigned Technician Banner */}
      {!order.assigned_technician && !["Close", "Cancelled"].includes(order.status) && (
        <Card className="border-primary/40 bg-primary/5 print:hidden shadow-sm">
          <CardContent className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <p className="font-semibold text-sm flex items-center gap-1.5 text-foreground">
                <UserCheck className="h-4 w-4 text-primary" /> Tiket Belum Ditugaskan ke Teknisi
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {isTechnician
                  ? "Tiket ini belum memiliki teknisi penanggung jawab. Ambil tiket ini untuk mulai melakukan pengerjaan."
                  : "Pilih salah satu teknisi yang terdaftar untuk ditugaskan menangani tiket servis ini."}
              </p>
            </div>
            {isTechnician ? (
              <Button
                size="sm"
                className="gradient-primary shrink-0 w-full sm:w-auto"
                onClick={handleSelfAssign}
                disabled={assigningTech}
              >
                <UserCheck className="h-3.5 w-3.5 mr-1.5" />
                {assigningTech ? "Menugaskan..." : "Ambil Pengerjaan Tiket"}
              </Button>
            ) : isAdminOrOwner ? (
              <Button
                size="sm"
                className="gradient-primary shrink-0 w-full sm:w-auto"
                onClick={() => openAssignDialog("")}
              >
                <UserCheck className="h-3.5 w-3.5 mr-1.5" />
                Tugaskan Teknisi
              </Button>
            ) : null}
          </CardContent>
        </Card>
      )}

      {/* Banner Surat Penawaran Resmi */}
      {latestTicketQuotation && (
        <Card className="border-primary/40 bg-primary/5 print:hidden">
          <CardContent className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-primary/10 text-primary rounded-lg shrink-0">
                <FileText className="h-4 w-4" />
              </div>
              <div>
                <p className="font-semibold text-xs text-foreground flex items-center gap-1.5 flex-wrap">
                  <span>Surat Penawaran Resmi:</span>
                  <span className="font-mono text-primary font-bold">
                    {latestTicketQuotation.quotation_number}
                  </span>
                  <Badge
                    variant="outline"
                    className={`text-[10px] font-normal ${
                      latestTicketQuotation.status === "approved" ||
                      latestTicketQuotation.status === "invoiced"
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500 font-semibold"
                        : latestTicketQuotation.status === "rejected"
                          ? "border-destructive/40 text-destructive font-semibold"
                          : "border-amber-500/40 text-amber-500"
                    }`}
                  >
                    {latestTicketQuotation.status === "approved" ||
                    latestTicketQuotation.status === "invoiced"
                      ? latestTicketQuotation.approval_source === "customer_token" ||
                        order.approval_status === "approved"
                        ? "Penawaran Disetujui Pelanggan (Kunci Dibuka)"
                        : "Disetujui (Kunci Dibuka)"
                      : latestTicketQuotation.status === "rejected"
                        ? latestTicketQuotation.approval_source === "customer_token" ||
                          order.approval_status === "cancelled"
                          ? "Penawaran Dibatalkan Pelanggan"
                          : "Ditolak"
                        : "Pending"}
                  </Badge>
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Total:{" "}
                  {new Intl.NumberFormat("id-ID", {
                    style: "currency",
                    currency: "IDR",
                    maximumFractionDigits: 0,
                  }).format(latestTicketQuotation.grand_total || 0)}{" "}
                  • Berlaku s/d: {latestTicketQuotation.valid_until}
                </p>
              </div>
            </div>
            {(isAdminOrOwner || hasRole("finance")) && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1 shrink-0"
                onClick={() =>
                  navigate(
                    `/dashboard/finance/documents?tab=quotations&previewId=${encodeURIComponent(
                      latestTicketQuotation.id || latestTicketQuotation.quotation_number
                    )}`
                  )
                }
              >
                <ExternalLink className="h-3 w-3" /> Buka Penawaran
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Token Persetujuan Mandiri Pelanggan */}
      {order.status === "Menunggu Persetujuan Pelanggan" &&
        (isAdminOrOwner || hasRole("finance")) && (
          <Card className="border-emerald-500/40 bg-emerald-500/5 print:hidden">
            <CardContent className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="p-2 bg-emerald-500/15 text-emerald-500 rounded-lg shrink-0">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-xs text-foreground flex items-center gap-1.5 flex-wrap">
                    <span>Tautan Verifikasi Mandiri Pelanggan</span>
                    {(order as any).approval_token ? (
                      <Badge
                        variant="outline"
                        className="text-[10px] font-mono border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
                      >
                        {(order as any).approval_token}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                        Otomatis dibuat saat Kirim WA
                      </Badge>
                    )}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Pelanggan dapat menyetujui atau membatalkan pengerjaan langsung dari halaman
                    tracking jika membuka tautan ber-token ini.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleCopyApprovalLink}
                  className="h-8 text-xs gap-1"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin Link</span>
                </Button>
                <Button
                  size="sm"
                  onClick={handleSendCustomerApprovalWA}
                  className="h-8 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Kirim Konfirmasi WA</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
    </>
  );
}
