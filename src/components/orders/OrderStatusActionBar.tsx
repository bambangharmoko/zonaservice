import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/StatusBadge";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
} from "@/components/ui/alert-dialog";
import {
  CheckCircle,
  MessageCircle,
  FileText,
  Receipt,
  Lock,
  Users,
  XCircle,
  Wrench,
  Camera,
  Upload,
  Plus,
  Trash2,
  PartyPopper,
  ShieldAlert,
} from "lucide-react";
import { validateSafeImageFile } from "@/lib/security";
import { OrderDetailContextValue, QC_COMPONENTS } from "@/hooks/useOrderDetail";

interface OrderStatusActionBarProps {
  detail: OrderDetailContextValue;
}

export function OrderStatusActionBar({ detail }: OrderStatusActionBarProps) {
  const {
    navigate,
    order,
    assigneeName,
    isTechnician,
    isOwner,
    isFinance,
    isAdminOrOwner,
    isFinanceOrAdmin,
    canOwnerFullOverride,
    canCancelOrder,
    canCloseTicket,
    canEditTechnicalProgress,
    canReactivate,
    pendingQuotationLock,
    shouldLockStatusForDelayReason,
    activeStatusFlow,
    currentIndex,
    nextStatusOptions,
    isTechStatusBlocked,
    isInRepairStatus,
    isReadyForPickupStatus,
    ownerSelectValue,
    openOwnerRollbackForTarget,
    triggerQuotationLockIfNeeded,
    handleSendCustomerApprovalWA,
    handleNextStatus,
    handleStartServiceClick,
    startingRepair,
    completingRepair,
    setCompleteRepairConfirmOpen,
    statusActionsRef,
    statusActionsHighlight,
    setCancelDialogOpen,
    setReactivateOpen,
    handleCancelledToClose,
    // Modals state & handlers
    statusDialogOpen,
    setStatusDialogOpen,
    pendingStatus,
    setPendingStatus,
    clearDrafts,
    ticketSpareparts,
    internalDiagNote,
    setInternalDiagNote,
    isDiagnosaToKonfirmasi,
    isCameraActiveRef,
    diagnosisPhotos,
    setDiagnosisPhotos,
    isClosingStatus,
    statusNote,
    setStatusNote,
    warrantyPreset,
    setWarrantyPreset,
    warrantyDuration,
    setWarrantyDuration,
    warrantyUnit,
    setWarrantyUnit,
    warrantyNotes,
    setWarrantyNotes,
    confirmStatusUpdate,
    uploadingDiagPhotos,
    confirmationOpen,
    setConfirmationOpen,
    confirmDiagnosisData,
    confirmSpareParts,
    setConfirmSpareParts,
    confirmEstCost,
    setConfirmEstCost,
    confirmDuration,
    setConfirmDuration,
    submitConfirmation,
    ownerRollbackOpen,
    setOwnerRollbackOpen,
    ownerRollbackTarget,
    setOwnerRollbackTarget,
    ownerRollbackNote,
    setOwnerRollbackNote,
    setOwnerSelectValue,
    rollbackNeedsReassign,
    reassignTechId,
    setReassignTechId,
    technicians,
    confirmOwnerRollback,
    rollbackToPerbaikanOpen,
    setRollbackToPerbaikanOpen,
    rollbackNote,
    setRollbackNote,
    rollbackSiapToPerbaikan,
    cancelDialogOpen,
    cancelType,
    setCancelType,
    cancelReason,
    setCancelReason,
    confirmCancel,
    qcDialogOpen,
    setQcDialogOpen,
    qcChecks,
    setQcChecks,
    qcNote,
    setQcNote,
    confirmQcAndComplete,
    invoiceOpen,
    setInvoiceOpen,
    invoiceItems,
    setInvoiceItems,
    saveInvoice,
    reactivateOpen,
    reactivateReason,
    setReactivateReason,
    confirmReactivate,
    accAnnouncementOpen,
    accAnnouncementQuoteNo,
    handleDismissAccAnnouncement,
    quotationLockModalOpen,
    setQuotationLockModalOpen,
    lockedQuoteInfo,
    isStartWorkModalOpen,
    setIsStartWorkModalOpen,
    handleConfirmStartWorkTarget,
    completeRepairConfirmOpen,
    handleCompleteUnitRepair,
  } = detail;

  if (!order) return null;

  return (
    <>
      {/* Customer Approved Announcement Card ("Disetujui Pelanggan") */}
      {order.status === "Disetujui Pelanggan" && (
        <Card className="border-emerald-500/50 bg-emerald-500/10 print:hidden">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs sm:text-sm">
            <div className="flex items-start gap-2.5">
              <CheckCircle className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-emerald-700 dark:text-emerald-300">
                  Persetujuan Diterima — Siap Dikaitkan ke Pengerjaan Teknisi
                </p>
                <p className="text-muted-foreground text-xs mt-0.5">
                  Pelanggan telah menyetujui estimasi biaya/penawaran. Teknisi dapat langsung
                  memindahkan status ke <strong>Dalam Pengerjaan (Perbaikan)</strong> hingga{" "}
                  <strong>Siap diAmbil</strong>.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Administrative & Finance Actions (Permitted for Non-Technicians on Menunggu Persetujuan Pelanggan) */}
      {order.status === "Menunggu Persetujuan Pelanggan" && (isAdminOrOwner || isFinance) && (
        <Card className="print:hidden border-emerald-500/30">
          <CardContent className="p-4 flex flex-wrap gap-2">
            <Button
              onClick={handleSendCustomerApprovalWA}
              disabled={shouldLockStatusForDelayReason}
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
              title="Kirim tautan persetujuan resmi berisi token verifikasi unik via WhatsApp"
            >
              <MessageCircle className="h-4 w-4" />
              <span>Kirim Konfirmasi WA</span>
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                const latestQuote = (order.unit_checks as any)?._latest_quotation;
                if (latestQuote?.id || latestQuote?.quotation_number) {
                  navigate(
                    `/dashboard/finance/documents?tab=quotations&previewId=${encodeURIComponent(
                      latestQuote.id || latestQuote.quotation_number
                    )}`
                  );
                } else {
                  navigate(`/dashboard/finance/pos?tab=quotation&ticketId=${order.id}`);
                }
              }}
              className="gap-1.5 border-primary/40 text-primary hover:bg-primary/10"
            >
              <FileText className="h-4 w-4" />
              {(order.unit_checks as any)?._latest_quotation
                ? "Kelola Penawaran A4"
                : "Buat Penawaran Resmi (A4)"}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Non-Technician View-Only Progress Card + Owner Status Dropdown (Locked on Quotation) + Cancel */}
      {!isTechnician &&
        order.status !== "Cancelled" &&
        (order.status !== "Close" || canOwnerFullOverride) && (
          <Card className="print:hidden border-border/80 bg-muted/20">
            <CardContent className="p-4 flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Status Pengerjaan Saat Ini:
                  </span>
                  <StatusBadge status={order.status} />
                </div>
                <span className="text-xs text-muted-foreground">
                  Teknisi: <strong className="text-foreground">{assigneeName}</strong>
                </span>
              </div>

              {pendingQuotationLock ? (
                <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/40 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
                  <Lock className="h-4 w-4 shrink-0 mt-0.5 text-amber-500" />
                  <div className="space-y-0.5">
                    <p className="font-semibold">
                      Status Tiket Terkunci — Sedang dalam Penawaran (
                      {pendingQuotationLock.quotation_number})
                    </p>
                    <p className="text-[11px] opacity-90">
                      Seluruh perpindahan status (termasuk dropdown Owner) diblokir hingga penawaran
                      disetujui pelanggan atau Finance. Satu-satunya aksi status yang diizinkan
                      adalah <strong>Batalkan Tiket (Cancel)</strong>.
                    </p>
                  </div>
                </div>
              ) : !canOwnerFullOverride ? (
                <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  <span>
                    Mode View-Only — Pembaruan progres pengerjaan unit hanya dapat dilakukan secara
                    linear oleh role Teknisi.
                  </span>
                </div>
              ) : null}

              {/* Pengecualian Khusus Role Owner: Dropdown Pemilihan Status Bebas (Terkunci jika Aktif Penawaran) */}
              {canOwnerFullOverride && (
                <div className="space-y-2 pt-2 border-t border-border/60">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-primary flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" />
                      Ubah Status Tiket (Khusus Owner)
                    </span>
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${
                        pendingQuotationLock
                          ? "border-amber-500/40 text-amber-500"
                          : "border-primary/40 text-primary"
                      }`}
                    >
                      {pendingQuotationLock ? "Terkunci (Aktif Penawaran)" : "Owner Full Override"}
                    </Badge>
                  </div>
                  <Select
                    value={ownerSelectValue}
                    disabled={Boolean(pendingQuotationLock)}
                    onValueChange={openOwnerRollbackForTarget}
                  >
                    <SelectTrigger className="w-full bg-background">
                      <SelectValue
                        placeholder={
                          pendingQuotationLock
                            ? "Terkunci selama Penawaran aktif (hanya tombol Cancel yang diizinkan)"
                            : "Pilih status tujuan (termasuk Cancel)..."
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {activeStatusFlow
                        .filter((s) => s !== order.status && s !== "Cancelled")
                        .map((s) => (
                          <SelectItem key={s} value={s}>
                            {activeStatusFlow.indexOf(s) < currentIndex ? "↩ " : "→ "}
                            {s}
                          </SelectItem>
                        ))}
                      {canCancelOrder && (
                        <SelectItem value="Cancelled" className="text-destructive font-semibold">
                          ✕ Cancel / Dibatalkan
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Action Buttons: Direct Cetak Struk & Cetak Invoice on Siap Diambil (Finance/Owner Only) + Role-Based Cancel */}
              {(isReadyForPickupStatus(order.status) && canCloseTicket) || canCancelOrder ? (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
                  {isReadyForPickupStatus(order.status) && canCloseTicket && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        disabled={Boolean(pendingQuotationLock)}
                        onClick={() => {
                          if (triggerQuotationLockIfNeeded()) return;
                          navigate(`/dashboard/finance/pos?tab=struk&orderId=${order.id}`);
                        }}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                      >
                        <Receipt className="h-4 w-4" />
                        <span>Cetak Struk</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={Boolean(pendingQuotationLock)}
                        onClick={() => {
                          if (triggerQuotationLockIfNeeded()) return;
                          navigate(`/dashboard/finance/pos?tab=invoice&orderId=${order.id}`);
                        }}
                        className="bg-blue-600 hover:bg-blue-700 text-white gap-1.5"
                      >
                        <FileText className="h-4 w-4" />
                        <span>Cetak Invoice</span>
                      </Button>
                    </>
                  )}
                  {canCancelOrder && (
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={() => setCancelDialogOpen(true)}
                      className="gap-1.5"
                    >
                      <XCircle className="h-4 w-4" />
                      <span>Batalkan Tiket (Cancel)</span>
                    </Button>
                  )}
                </div>
              ) : null}
            </CardContent>
          </Card>
        )}

      {/* Technician Exclusive Linear Status Actions (Zero Dropdowns) */}
      {order.status !== "Close" && order.status !== "Cancelled" && canEditTechnicalProgress && (
        <Card
          ref={statusActionsRef}
          className={`print:hidden transition-all ${
            statusActionsHighlight ? "border-emerald-500 ring-2 ring-emerald-500/60 shadow-md" : ""
          }`}
        >
          <CardContent className="p-4 flex flex-wrap gap-2">
            {pendingQuotationLock && (
              <div className="w-full p-3 rounded-lg bg-amber-500/10 border border-amber-500/40 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2 mb-1">
                <Lock className="h-4 w-4 shrink-0 mt-0.5 text-amber-500" />
                <div>
                  <p className="font-semibold">
                    Status Terkunci — Sedang dalam Penawaran ({pendingQuotationLock.quotation_number}
                    )
                  </p>
                  <p className="text-[11px] opacity-90">
                    Seluruh tombol pindah status dinonaktifkan hingga Penawaran Resmi disetujui
                    pelanggan atau Finance (kecuali pembatalan/Cancel oleh Admin, Finance, atau
                    Owner).
                  </p>
                </div>
              </div>
            )}
            {order.status === "Disetujui Pelanggan" ? (
              <div className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <Badge className="w-fit bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 gap-1.5 px-3 py-1.5 text-xs font-semibold">
                  <CheckCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>✓ Penawaran Disetujui Pelanggan</span>
                </Badge>
                <Button
                  type="button"
                  onClick={handleStartServiceClick}
                  disabled={
                    startingRepair || Boolean(pendingQuotationLock) || shouldLockStatusForDelayReason
                  }
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-2 shadow-sm px-5"
                >
                  <Wrench className="h-4 w-4 shrink-0" />
                  <span>{startingRepair ? "Memproses..." : "Mulai Mengerjakan Tiket Service"}</span>
                </Button>
              </div>
            ) : isInRepairStatus(order.status) ? (
              <div className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <Badge className="w-fit bg-blue-600/15 text-blue-700 dark:text-blue-300 border border-blue-500/40 gap-1.5 px-3 py-1.5 text-xs font-semibold">
                  <span>🔧 Sedang Dikerjakan</span>
                </Badge>
                <Button
                  type="button"
                  onClick={() => handleNextStatus("Selesai")}
                  disabled={Boolean(pendingQuotationLock) || shouldLockStatusForDelayReason}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-2 shadow-sm px-5"
                >
                  <span>🔍 Selesai Dikerjakan (Quality Control / QC)</span>
                </Button>
              </div>
            ) : order.status === "Selesai" ? (
              <div className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <Badge className="w-fit bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 gap-1.5 px-3 py-1.5 text-xs font-semibold">
                  <span>✅ QC Selesai</span>
                </Badge>
                <Button
                  type="button"
                  onClick={() => handleNextStatus("Siap diAmbil")}
                  disabled={Boolean(pendingQuotationLock) || shouldLockStatusForDelayReason}
                  className="gradient-primary text-white font-semibold gap-2 shadow-sm px-5"
                >
                  <span>📦 Siap Diambil (Tahap Akhir)</span>
                </Button>
              </div>
            ) : isReadyForPickupStatus(order.status) ? (
              <div className="w-full flex items-center">
                <Badge className="w-fit bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 gap-1.5 px-3 py-1.5 text-xs font-semibold">
                  <span>✅ Tahap Akhir: Unit Siap Diambil</span>
                </Badge>
              </div>
            ) : (
              <>
                {nextStatusOptions
                  .filter((ns) => !isTechStatusBlocked(ns))
                  .map((ns) => {
                    let label = `→ ${ns}`;
                    if (order.status === "Diagnosa") {
                      if (ns === "Menunggu Persetujuan Pelanggan")
                        label = "→ Menunggu Persetujuan Pelanggan";
                      if (ns === "Menunggu Sparepart") label = "→ Menunggu Sparepart";
                      if (ns === "Perbaikan") label = "→ Langsung Perbaikan";
                    } else if (order.status === "Menunggu Persetujuan Pelanggan") {
                      if (ns === "Disetujui Pelanggan") label = "→ Disetujui Pelanggan";
                      if (ns === "Perbaikan") label = "→ Langsung Perbaikan";
                    }
                    return (
                      <Button
                        key={ns}
                        onClick={() => handleNextStatus(ns)}
                        disabled={Boolean(pendingQuotationLock) || shouldLockStatusForDelayReason}
                        className="gradient-primary"
                      >
                        {label}
                      </Button>
                    );
                  })}
              </>
            )}
            {shouldLockStatusForDelayReason && (
              <p className="w-full text-xs text-destructive">
                Update status terkunci sampai alasan terlambat disimpan.
              </p>
            )}
            {canCancelOrder && (
              <div className="w-full flex items-center justify-end pt-2 border-t border-border/60">
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={() => setCancelDialogOpen(true)}
                  className="gap-1.5"
                >
                  <XCircle className="h-4 w-4" />
                  <span>Batalkan Tiket (Cancel)</span>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Technician Cancel Card for unassigned Diterima tickets (allowed on active pre-Siap diAmbil statuses) */}
      {isTechnician && canCancelOrder && !canEditTechnicalProgress && (
        <Card className="print:hidden border-destructive/30">
          <CardContent className="p-4 flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs text-muted-foreground">
              Tiket belum diambil. Anda dapat membatalkan tiket ini jika diperlukan.
            </span>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => setCancelDialogOpen(true)}
              className="gap-1.5"
            >
              <XCircle className="h-4 w-4" />
              <span>Batalkan Tiket (Cancel)</span>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Owner/Finance: Reactivate/Close Cancelled ticket */}
      {order.status === "Cancelled" && (isOwner || canCloseTicket) && (
        <Card className="border-primary/30 print:hidden">
          <CardContent className="p-4 space-y-3">
            <p className="text-xs text-muted-foreground">
              Tiket ini telah dibatalkan.{" "}
              {isOwner ? "Sebagai Owner, Anda dapat mengaktifkannya kembali, atau " : ""}
              {canCloseTicket ? "menandai unit sebagai sudah diambil oleh pelanggan (Close)." : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              {canReactivate && (
                <Button
                  size="sm"
                  className="gradient-primary"
                  disabled={Boolean(pendingQuotationLock)}
                  onClick={() => {
                    if (triggerQuotationLockIfNeeded()) return;
                    setReactivateOpen(true);
                  }}
                >
                  🔄 Reaktivasi Tiket
                </Button>
              )}
              {canCloseTicket && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={Boolean(pendingQuotationLock)}
                  onClick={handleCancelledToClose}
                >
                  ✅ Unit Sudah Diambil (Close)
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Status Update Dialog */}
      <Dialog
        open={statusDialogOpen}
        onOpenChange={(open) => {
          setStatusDialogOpen(open);
          if (!open) clearDrafts();
        }}
      >
        <DialogContent
          onInteractOutside={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          onFocusOutside={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>
              Update Status ke "{pendingStatus === "Siap diAmbil" ? "Siap Diambil" : pendingStatus}"
            </DialogTitle>
            <DialogDescription>
              {pendingStatus === "Menunggu Persetujuan Pelanggan"
                ? "Periksa rincian estimasi biaya yang telah diisi sebelumnya. Keterangan internal bersifat opsional."
                : isClosingStatus
                  ? "Lengkapi catatan penyelesaian dan ketentuan garansi pascaservis sebelum menetapkan tahap akhir Siap Diambil."
                  : "Masukkan keterangan untuk perubahan status."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {pendingStatus === "Menunggu Persetujuan Pelanggan" ? (
              <>
                <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs space-y-2">
                  <p className="font-semibold text-emerald-500 flex items-center gap-1.5">
                    ✓ Rincian Estimasi Biaya (Ditampilkan ke Pelanggan &amp; Finance)
                  </p>
                  <div className="space-y-1">
                    <p className="text-muted-foreground font-medium">Rincian Item Barang / Jasa:</p>
                    {ticketSpareparts.filter((p) => p.status !== "cancelled").length > 0 ? (
                      <ul className="space-y-0.5 pl-3 list-disc text-foreground">
                        {ticketSpareparts
                          .filter((p) => p.status !== "cancelled")
                          .map((p) => (
                            <li key={p.id}>
                              <span className="font-medium">{p.product_name}</span> ({p.quantity}x @
                              Rp {p.selling_price.toLocaleString("id-ID")}) ={" "}
                              <strong>Rp {(p.selling_price * p.quantity).toLocaleString("id-ID")}</strong>
                            </li>
                          ))}
                      </ul>
                    ) : (
                      <p className="pl-2 font-medium text-destructive">
                        • Belum ada item aktif yang ditambahkan.
                      </p>
                    )}
                  </div>
                  <div className="flex justify-between text-sm font-bold text-emerald-500 pt-1 border-t border-emerald-500/30">
                    <span>Total Estimasi Biaya:</span>
                    <span>
                      Rp{" "}
                      {ticketSpareparts
                        .filter((p) => p.status !== "cancelled")
                        .reduce((s, p) => s + p.selling_price * p.quantity, 0)
                        .toLocaleString("id-ID")}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Keterangan Internal (hanya staf, opsional)</Label>
                  <Textarea
                    value={internalDiagNote}
                    onChange={(e) => setInternalDiagNote(e.target.value)}
                    placeholder="Diagnosa teknis internal atau catatan tambahan untuk staf (opsional)..."
                  />
                </div>

                {isDiagnosaToKonfirmasi && (
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1">
                      <Camera className="h-3 w-3" /> Lampiran Bukti Diagnosa (opsional)
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Unggah foto bukti kerusakan dari kamera atau galeri perangkat.
                    </p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="relative"
                        onClick={() => {
                          isCameraActiveRef.current = true;
                          document.getElementById("camera-input")?.click();
                        }}
                      >
                        <Camera className="h-3 w-3 mr-1" /> Kamera
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          isCameraActiveRef.current = true;
                          document.getElementById("gallery-input")?.click();
                        }}
                      >
                        <Upload className="h-3 w-3 mr-1" /> Galeri
                      </Button>
                    </div>
                    {diagnosisPhotos.length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-2">
                        {diagnosisPhotos.map((file, i) => (
                          <div key={i} className="relative group">
                            <img
                              src={URL.createObjectURL(file)}
                              alt={`Diagnosa ${i + 1}`}
                              className="h-16 w-16 object-cover rounded-lg border border-border"
                            />
                            <button
                              type="button"
                              className="absolute -top-1 -right-1 bg-destructive text-destructive-foreground rounded-full h-4 w-4 text-[10px] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                              onClick={() =>
                                setDiagnosisPhotos((prev) => prev.filter((_, j) => j !== i))
                              }
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-2">
                <Label>{isClosingStatus ? "Keterangan (opsional)" : "Keterangan *"}</Label>
                <Textarea
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  placeholder="Masukkan keterangan..."
                />
              </div>
            )}

            {isClosingStatus && (
              <div className="space-y-3 border-t pt-3">
                <p className="text-sm font-medium">🛡️ Garansi Pascaservis</p>
                <div className="space-y-1">
                  <Label className="text-xs">Masa Garansi</Label>
                  <Select
                    value={warrantyPreset}
                    onValueChange={(value) => {
                      setWarrantyPreset(value);
                      setWarrantyUnit("hari");
                      if (value !== "manual") setWarrantyDuration(Number(value));
                      else setWarrantyDuration(null);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Pilih masa garansi" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="7">7 Hari</SelectItem>
                      <SelectItem value="14">14 Hari</SelectItem>
                      <SelectItem value="30">30 Hari</SelectItem>
                      <SelectItem value="manual">Input Manual Hari</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Durasi Garansi (Hari)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={warrantyDuration ?? ""}
                    onChange={(e) => {
                      setWarrantyPreset("manual");
                      setWarrantyUnit("hari");
                      setWarrantyDuration(
                        e.target.value === "" ? null : Math.max(0, Number(e.target.value))
                      );
                    }}
                    placeholder="Contoh: 30"
                  />
                  {warrantyDuration === null && (
                    <p className="text-xs text-destructive">
                      Durasi garansi wajib diisi (isi 0 jika tidak ada garansi)
                    </p>
                  )}
                  {warrantyDuration === 0 && (
                    <p className="text-xs text-muted-foreground">
                      Unit ini tidak akan memiliki masa garansi
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Catatan Teknis Garansi</Label>
                  <Textarea
                    value={warrantyNotes}
                    onChange={(e) => setWarrantyNotes(e.target.value)}
                    placeholder="Detail purnajual, kondisi garansi, dll."
                    className="min-h-[60px]"
                  />
                </div>
                {warrantyDuration !== null && warrantyDuration > 0 && (
                  pendingStatus === "Siap diAmbil" ? (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      ⏳ <strong>{warrantyDuration} Hari (Belum Aktif)</strong> — hitung mundur garansi mulai berjalan saat Struk / Invoice diterbitkan oleh Finance.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Garansi berlaku hingga:{" "}
                      <span className="font-medium text-foreground">
                        {(() => {
                          const d = new Date();
                          d.setDate(d.getDate() + warrantyDuration);
                          return d.toLocaleDateString("id-ID", {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                          });
                        })()}
                      </span>
                    </p>
                  )
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStatusDialogOpen(false)}>
              Batal
            </Button>
            <Button
              onClick={confirmStatusUpdate}
              disabled={uploadingDiagPhotos || (isClosingStatus && warrantyDuration === null)}
              className="gradient-primary"
            >
              {uploadingDiagPhotos
                ? "Mengupload..."
                : isClosingStatus
                  ? "Simpan & Tetapkan Siap Diambil"
                  : "Konfirmasi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation Modal */}
      <Dialog open={confirmationOpen} onOpenChange={setConfirmationOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>✅ Konfirmasi &amp; Kirim Rincian ke Pelanggan</DialogTitle>
            <DialogDescription>Isi rincian spare part, biaya, dan durasi pengerjaan.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 max-h-[60vh] overflow-y-auto">
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Hasil Diagnosa Teknisi</Label>
              <div className="bg-muted/50 p-3 rounded-lg text-sm">{confirmDiagnosisData}</div>
            </div>
            <div className="space-y-2">
              <Label>Rincian Spare Part *</Label>
              <Textarea
                value={confirmSpareParts}
                onChange={(e) => setConfirmSpareParts(e.target.value)}
                placeholder="Contoh: LCD 14 inch, Baterai Original, Keyboard US Layout..."
              />
            </div>
            <div className="space-y-2">
              <Label>Estimasi Biaya (Rp) *</Label>
              <Input
                type="number"
                min={0}
                value={confirmEstCost || ""}
                onChange={(e) => setConfirmEstCost(Number(e.target.value))}
                placeholder="Contoh: 500000"
              />
              {confirmEstCost > 0 && (
                <p className="text-xs text-muted-foreground">
                  = Rp {confirmEstCost.toLocaleString("id-ID")}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label>Estimasi Durasi Pengerjaan *</Label>
              <Input
                value={confirmDuration}
                onChange={(e) => setConfirmDuration(e.target.value)}
                placeholder="Contoh: 3-5 hari kerja"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmationOpen(false)}>
              Batal
            </Button>
            <Button
              onClick={submitConfirmation}
              className="bg-success text-success-foreground hover:bg-success/90"
            >
              <MessageCircle className="h-4 w-4 mr-1" /> Simpan &amp; Kirim WhatsApp
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Owner Dynamic Status Change Dialog */}
      <Dialog
        open={ownerRollbackOpen}
        onOpenChange={(open) => {
          setOwnerRollbackOpen(open);
          if (!open) setOwnerSelectValue("");
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {activeStatusFlow.indexOf(ownerRollbackTarget) < activeStatusFlow.indexOf(order.status)
                ? `↩ Rollback ke ${ownerRollbackTarget}`
                : `→ Override ke ${ownerRollbackTarget}`}
            </DialogTitle>
            <DialogDescription>Masukkan catatan dan konfirmasi perubahan status.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Status tiket akan diubah dari <strong>{order.status}</strong> ke{" "}
              <strong>{ownerRollbackTarget}</strong>.
              {activeStatusFlow.indexOf(ownerRollbackTarget) < currentIndex && (
                <>
                  {activeStatusFlow.indexOf(ownerRollbackTarget) <
                    activeStatusFlow.indexOf("Selesai") && " Data QC unit akan dihapus."}
                  {activeStatusFlow.indexOf(ownerRollbackTarget) <
                    activeStatusFlow.indexOf("Siap diAmbil") && " Data invoice akan dihapus."}
                </>
              )}
            </p>
            <div className="space-y-2">
              <Label>Catatan *</Label>
              <Textarea
                value={ownerRollbackNote}
                onChange={(e) => setOwnerRollbackNote(e.target.value)}
                placeholder="Jelaskan alasan perubahan status..."
              />
            </div>
            {rollbackNeedsReassign && (
              <div className="space-y-2">
                <Label>
                  <Users className="h-3 w-3 inline mr-1" />
                  Pilih Teknisi Baru *
                </Label>
                <Select value={reassignTechId} onValueChange={setReassignTechId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Pilih teknisi..." />
                  </SelectTrigger>
                  <SelectContent>
                    {technicians
                      .filter((t) => t.role === "technician")
                      .map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.full_name} {t.username ? `(@${t.username})` : ""}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setOwnerRollbackOpen(false);
                setOwnerSelectValue("");
              }}
            >
              Batal
            </Button>
            <Button onClick={confirmOwnerRollback} className="gradient-primary">
              Konfirmasi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rollback Siap diAmbil → Perbaikan */}
      <Dialog open={rollbackToPerbaikanOpen} onOpenChange={setRollbackToPerbaikanOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>↩ Rollback ke Perbaikan</DialogTitle>
            <DialogDescription>Kembalikan status jika ada masalah saat pengecekan unit.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Kembalikan status ke Perbaikan jika pelanggan menemukan masalah saat pengecekan unit
              di tempat.
            </p>
            <div className="space-y-2">
              <Label>Alasan Perbaikan Ulang *</Label>
              <Textarea
                value={rollbackNote}
                onChange={(e) => setRollbackNote(e.target.value)}
                placeholder="Jelaskan alasan perbaikan ulang..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRollbackToPerbaikanOpen(false)}>
              Batal
            </Button>
            <Button onClick={rollbackSiapToPerbaikan} className="gradient-primary">
              Konfirmasi Rollback
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cancel Dialog */}
      <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Batalkan Tiket Servis (Cancel)</DialogTitle>
            <DialogDescription>
              Pilih jenis pembatalan dan wajib isi alasan pembatalan. Stok sparepart yang terpakai
              akan dikembalikan otomatis.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {pendingQuotationLock && (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/40 text-xs text-amber-700 dark:text-amber-300">
                Tiket ini sedang terhubung dengan Surat Penawaran{" "}
                <strong className="font-mono">{pendingQuotationLock.quotation_number}</strong>.
                Membatalkan tiket akan otomatis mengubah status Surat Penawaran tersebut menjadi{" "}
                <strong>Ditolak (Rejected)</strong>.
              </div>
            )}
            <RadioGroup value={cancelType} onValueChange={setCancelType}>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="Cancel by Customer" id="cc" />
                <Label htmlFor="cc">Cancel by Customer</Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="Cancel by Zona Service" id="cs" />
                <Label htmlFor="cs">Cancel by Zona Service</Label>
              </div>
            </RadioGroup>
            <div className="space-y-2">
              <Label>Alasan Pembatalan *</Label>
              <Textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Masukkan alasan..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelDialogOpen(false)}>
              Batal
            </Button>
            <Button
              variant="destructive"
              onClick={confirmCancel}
              disabled={!cancelReason.trim()}
            >
              Konfirmasi Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* QC Check Dialog */}
      <Dialog open={qcDialogOpen} onOpenChange={setQcDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>🔍 Cek Unit - Quality Control</DialogTitle>
            <DialogDescription>
              Verifikasi kondisi komponen sebelum menyelesaikan perbaikan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Verifikasi kondisi komponen perangkat sebelum menyelesaikan perbaikan.
            </p>
            <div className="grid grid-cols-2 gap-3">
              {QC_COMPONENTS.map((comp) => (
                <div key={comp} className="flex items-center gap-2">
                  <Checkbox
                    id={`qc-${comp}`}
                    checked={qcChecks[comp] || false}
                    onCheckedChange={(checked) =>
                      setQcChecks((prev) => ({ ...prev, [comp]: !!checked }))
                    }
                  />
                  <Label htmlFor={`qc-${comp}`} className="text-sm cursor-pointer">
                    {comp}
                  </Label>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <Label>Keterangan QC *</Label>
              <Textarea
                value={qcNote}
                onChange={(e) => setQcNote(e.target.value)}
                placeholder="Catatan hasil pengecekan akhir..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setQcDialogOpen(false)}>
              Batal
            </Button>
            <Button onClick={confirmQcAndComplete} className="gradient-primary">
              Selesaikan Perbaikan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Konfirmasi Siap Diambil Dialog */}
      <Dialog open={invoiceOpen} onOpenChange={setInvoiceOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle className="h-5 w-5 text-emerald-500" />
              <span>Konfirmasi Siap Diambil &amp; Rincian Servis</span>
            </DialogTitle>
            <DialogDescription>
              Periksa rincian biaya servis, komponen yang diganti, dan tentukan masa garansi untuk
              pelanggan sebelum unit siap diambil.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-foreground">
                  Rincian Komponen &amp; Jasa Servis
                </Label>
                <span className="text-[11px] text-muted-foreground">
                  Otomatis terisi dari pengerjaan
                </span>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {invoiceItems.map((item, i) => (
                  <div
                    key={i}
                    className="flex gap-2 items-end p-2 rounded-lg bg-muted/40 border border-border/60"
                  >
                    <div className="flex-1 space-y-1">
                      <Label className="text-[10px] text-muted-foreground">
                        Deskripsi Item / Jasa
                      </Label>
                      <Input
                        value={item.description}
                        onChange={(e) => {
                          const items = [...invoiceItems];
                          items[i].description = e.target.value;
                          setInvoiceItems(items);
                        }}
                        placeholder="Nama komponen / tindakan jasa..."
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="w-32 space-y-1">
                      <Label className="text-[10px] text-muted-foreground">Biaya (Rp)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.amount ?? ""}
                        onChange={(e) => {
                          const items = [...invoiceItems];
                          const value = e.target.value;
                          items[i].amount = value === "" ? null : Math.max(0, Number(value));
                          setInvoiceItems(items);
                        }}
                        className="h-8 text-xs font-bold"
                        placeholder="0"
                      />
                    </div>
                    {invoiceItems.length > 1 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setInvoiceItems(invoiceItems.filter((_, j) => j !== i))}
                        className="h-8 w-8 text-destructive hover:bg-destructive/10 shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setInvoiceItems([...invoiceItems, { description: "", amount: null }])
                  }
                  className="h-7 text-xs gap-1"
                >
                  <Plus className="h-3 w-3" /> Tambah Item
                </Button>
                <div className="text-right">
                  <span className="text-xs text-muted-foreground mr-2">Total Biaya:</span>
                  <span className="font-extrabold text-sm text-emerald-500">
                    Rp {invoiceItems.reduce((s, i) => s + (i.amount ?? 0), 0).toLocaleString("id-ID")}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-border">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-foreground">
                  Ketentuan Masa Garansi Servis
                </Label>
                <Badge variant="outline" className="text-[10px] text-purple-400 border-purple-500/40">
                  {warrantyDuration && warrantyDuration > 0
                    ? `${warrantyDuration} Hari`
                    : "Tanpa Garansi"}
                </Badge>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {[
                  { label: "Tanpa Garansi", value: 0 },
                  { label: "7 Hari", value: 7 },
                  { label: "14 Hari", value: 14 },
                  { label: "30 Hari", value: 30 },
                  { label: "90 Hari", value: 90 },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setWarrantyDuration(opt.value);
                      setWarrantyPreset(String(opt.value));
                    }}
                    className={`px-2 py-1.5 rounded-md text-[11px] font-medium border transition-all text-center ${
                      warrantyDuration === opt.value && warrantyPreset !== "kustom"
                        ? "bg-purple-600 text-white font-bold border-purple-600 shadow-sm"
                        : "bg-muted/40 hover:bg-muted border-border text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setWarrantyPreset("kustom")}
                  className={`px-2 py-1.5 rounded-md text-[11px] font-medium border transition-all text-center ${
                    warrantyPreset === "kustom"
                      ? "bg-purple-600 text-white font-bold border-purple-600 shadow-sm"
                      : "bg-muted/40 hover:bg-muted border-border text-foreground"
                  }`}
                >
                  Kustom
                </button>
              </div>

              {warrantyPreset === "kustom" && (
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                    Jumlah Hari Garansi:
                  </span>
                  <Input
                    type="number"
                    min={0}
                    value={warrantyDuration ?? ""}
                    onChange={(e) =>
                      setWarrantyDuration(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="h-8 text-xs font-bold w-24"
                    placeholder="0"
                  />
                  <span className="text-[11px] text-muted-foreground">hari</span>
                </div>
              )}

              <div className="space-y-1 pt-1">
                <Label className="text-[11px] text-muted-foreground">Catatan Garansi (Opsional)</Label>
                <Input
                  value={warrantyNotes}
                  onChange={(e) => setWarrantyNotes(e.target.value)}
                  placeholder="Contoh: Garansi berlaku khusus pergantian IC Power & LCD"
                  className="h-8 text-xs"
                />
              </div>

              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-muted-foreground leading-relaxed">
                ℹ️ <strong>Ketentuan Garansi:</strong> Durasi garansi baru tersimpan sebagai
                ketentuan tiket dan <strong>belum mulai dihitung mundur</strong>. Hitung mundur
                garansi akan otomatis aktif saat kasir Finance menerbitkan nota pembayaran.
              </div>
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button variant="outline" size="sm" onClick={() => setInvoiceOpen(false)}>
              Batal
            </Button>
            <Button onClick={saveInvoice} size="sm" className="gradient-primary font-semibold">
              Simpan &amp; Ubah Status ke Siap Diambil
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reactivate Dialog */}
      <Dialog open={reactivateOpen} onOpenChange={setReactivateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reaktivasi Tiket</DialogTitle>
            <DialogDescription>Aktifkan kembali tiket yang telah dibatalkan.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Tiket ini akan dikembalikan ke status <strong>Diterima</strong> dan masuk kembali ke
              antrean pengerjaan.
            </p>
            <div className="space-y-2">
              <Label>Alasan Reaktivasi *</Label>
              <Textarea
                value={reactivateReason}
                onChange={(e) => setReactivateReason(e.target.value)}
                placeholder="Contoh: Pelanggan setuju melanjutkan setelah negosiasi ulang biaya..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReactivateOpen(false)}>
              Batal
            </Button>
            <Button onClick={confirmReactivate} className="gradient-primary">
              Konfirmasi Reaktivasi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hidden Global Inputs for Android OOM Tab Recovery */}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        id="camera-input"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            const err = validateSafeImageFile(file);
            if (err) toast.error(err);
            else setDiagnosisPhotos((prev) => [...prev, file]);
          }
          e.target.value = "";
        }}
      />
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        id="gallery-input"
        className="sr-only"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          const safeFiles: File[] = [];
          for (const f of files) {
            const err = validateSafeImageFile(f);
            if (err) toast.error(`${f.name}: ${err}`);
            else safeFiles.push(f);
          }
          if (safeFiles.length > 0) setDiagnosisPhotos((prev) => [...prev, ...safeFiles]);
          e.target.value = "";
        }}
      />

      {/* One-Time ACC Announcement Popup */}
      <Dialog
        open={accAnnouncementOpen}
        onOpenChange={(open) => {
          if (!open) handleDismissAccAnnouncement(false);
        }}
      >
        <DialogContent className="max-w-md border-emerald-500/50">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-500">
              <PartyPopper className="h-5 w-5 shrink-0" />
              <span>🎉 Status Berubah ke &quot;Disetujui Pelanggan&quot;!</span>
            </DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-3 pt-2 text-xs sm:text-sm text-foreground">
                <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-foreground leading-relaxed">
                  {accAnnouncementQuoteNo ? (
                    <>
                      Pelanggan telah menyetujui Penawaran Resmi (
                      <span className="font-mono font-bold text-primary">
                        {accAnnouncementQuoteNo}
                      </span>
                      ). Status tiket otomatis diperbarui menjadi{" "}
                      <strong>Disetujui Pelanggan</strong> dan siap dilanjutkan ke pengerjaan
                      fisik.
                    </>
                  ) : (
                    <>
                      Pelanggan telah menyetujui estimasi perbaikan melalui tautan resmi. Status
                      tiket kini <strong>Disetujui Pelanggan</strong> dan siap dilanjutkan ke
                      pengerjaan fisik.
                    </>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Kunci status tiket telah dilepas. Anda dapat memilih status{" "}
                  <strong>Dalam Pengerjaan (Perbaikan)</strong> hingga <strong>Siap diAmbil</strong>
                  .
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleDismissAccAnnouncement(false)}
            >
              Tutup
            </Button>
            <Button
              type="button"
              onClick={() => handleDismissAccAnnouncement(true)}
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 font-semibold"
            >
              <CheckCircle className="h-4 w-4" />
              <span>Lanjutkan Pengerjaan</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Absolute Lock Pending Penawaran Resmi AlertDialog */}
      <AlertDialog
        open={quotationLockModalOpen}
        onOpenChange={(open) => {
          setQuotationLockModalOpen(open);
          if (!open) {
            setOwnerSelectValue("");
            setPendingStatus("");
            setOwnerRollbackTarget("");
          }
        }}
      >
        <AlertDialogContent className="max-w-md border-rose-500/50">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-rose-500">
              <ShieldAlert className="h-5 w-5 shrink-0" />
              <span>🔒 Aksi Ditolak: Tiket Sedang dalam Penawaran</span>
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 pt-2 text-xs sm:text-sm text-foreground">
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-foreground leading-relaxed">
                  Status tiket servis ini <strong>terkunci untuk semua role</strong> karena sedang
                  dalam tahap <strong>Pending Penawaran Resmi</strong> (
                  <span className="font-mono font-bold text-primary">
                    {lockedQuoteInfo?.quotation_number || "ZS/OFF-SVC"}
                  </span>
                  ).
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Status hanya dapat dilanjutkan setelah penawaran disetujui pelanggan via Link Token
                  atau Finance. Satu-satunya aksi status yang diperbolehkan selama tahap penawaran
                  adalah <strong className="text-foreground">Batalkan Tiket (Cancel)</strong> oleh
                  Admin, Finance, atau Owner (yang otomatis mengubah penawaran menjadi Ditolak).
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            {isFinanceOrAdmin && (
              <Button
                type="button"
                variant="outline"
                className="gap-1.5 border-primary/40 text-primary hover:bg-primary/10"
                onClick={() => {
                  const previewTarget =
                    lockedQuoteInfo?.id || lockedQuoteInfo?.quotation_number || "";
                  setQuotationLockModalOpen(false);
                  navigate(
                    `/dashboard/finance/documents?tab=quotations${
                      previewTarget ? `&previewId=${encodeURIComponent(previewTarget)}` : ""
                    }`
                  );
                }}
              >
                <FileText className="h-4 w-4" />
                <span>Lihat Penawaran di Finance</span>
              </Button>
            )}
            <AlertDialogAction
              onClick={() => {
                setQuotationLockModalOpen(false);
                setOwnerSelectValue("");
                setPendingStatus("");
                setOwnerRollbackTarget("");
              }}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              Mengerti / Tutup
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Modal Pilihan Tujuan Status saat Teknisi Mulai Mengerjakan Tiket Service dari "Disetujui Pelanggan" */}
      <Dialog open={isStartWorkModalOpen} onOpenChange={setIsStartWorkModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wrench className="h-5 w-5 text-emerald-500 shrink-0" />
              <span>Pilih Tahap Pengerjaan Selanjutnya</span>
            </DialogTitle>
            <DialogDescription>
              Pelanggan telah menyetujui estimasi servis. Pilih kondisi kesiapan pengerjaan untuk
              tiket ini:
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <button
              type="button"
              disabled={startingRepair}
              onClick={() => void handleConfirmStartWorkTarget("Menunggu Sparepart")}
              className="w-full text-left p-3.5 rounded-lg border border-amber-500/40 bg-amber-500/5 hover:bg-amber-500/15 hover:border-amber-500 transition-all space-y-1 disabled:opacity-50"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-foreground">A. Menunggu Sparepart</span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-amber-500/40 text-amber-600 dark:text-amber-400"
                >
                  SLA Normal 3 Hari
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Komponen/sparepart perlu dipesan atau ditunggu terlebih dahulu (SLA normal 3 hari).
              </p>
            </button>

            <button
              type="button"
              disabled={startingRepair}
              onClick={() => void handleConfirmStartWorkTarget("Perbaikan")}
              className="w-full text-left p-3.5 rounded-lg border border-emerald-500/40 bg-emerald-500/5 hover:bg-emerald-500/15 hover:border-emerald-500 transition-all space-y-1 disabled:opacity-50"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-foreground">B. Perbaikan</span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                >
                  Kerjakan Langsung
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Sparepart tersedia atau jasa teknis langsung mulai dikerjakan sekarang.
              </p>
            </button>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsStartWorkModalOpen(false)}
              disabled={startingRepair}
            >
              Batal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* AlertDialog Konfirmasi Selesai Dikerjakan */}
      <AlertDialog
        open={completeRepairConfirmOpen}
        onOpenChange={(open) => {
          if (!completingRepair) setCompleteRepairConfirmOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Konfirmasi Selesai Pengerjaan</AlertDialogTitle>
            <AlertDialogDescription>
              Pastikan unit telah selesai diperbaiki dan lolos pengecekan. Ubah status menjadi Siap
              Diambil?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={completingRepair}>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleCompleteUnitRepair();
              }}
              disabled={completingRepair}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {completingRepair ? "Memproses..." : "✅ Ya, Siap Diambil"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
