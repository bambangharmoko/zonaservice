import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Wrench, Plus, RotateCcw, XCircle, Trash2, Edit, Lock, Save, Check } from "lucide-react";
import { OrderDetailContextValue } from "@/hooks/useOrderDetail";
import {
  canEditTicketEstimation,
  isEstimationLockedForTechnician,
} from "@/lib/ticketRules";

interface OrderEstimationSectionProps {
  detail: OrderDetailContextValue;
}

export function OrderEstimationSection({ detail }: OrderEstimationSectionProps) {
  const {
    order,
    hasRole,
    estimateCardRef,
    estimateHighlight,
    isTechnician,
    isMyTicket,
    isOwner,
    canEditTechnicalProgress,
    ticketSpareparts,
    togglingPartId,
    handleOpenAddPart,
    setNewPartModalOpen,
    handleToggleSparepartStatus,
    handleRemoveSparepart,
    handleUpdateSparepartItem,
    handleSaveTicketActionNote,
    openOwnerEditWarrantyModal,
  } = detail;

  const [editingPartId, setEditingPartId] = useState<string | null>(null);
  const [editQty, setEditQty] = useState<number>(1);
  const [editPrice, setEditPrice] = useState<number>(0);
  const [savingItemEdit, setSavingItemEdit] = useState(false);

  const rawSavedActionNote = String(
    (order?.unit_checks as any)?._technician_action_note || ""
  );
  const [actionNoteDraft, setActionNoteDraft] = useState(rawSavedActionNote);
  const [savingActionNote, setSavingActionNote] = useState(false);

  useEffect(() => {
    setActionNoteDraft(String((order?.unit_checks as any)?._technician_action_note || ""));
  }, [order?.id, (order?.unit_checks as any)?._technician_action_note]);

  if (!order) return null;

  const resolvedIsOwner = Boolean(isOwner || hasRole?.("owner"));
  const isTechEstimationLocked = isEstimationLockedForTechnician(
    Boolean(isTechnician) && !resolvedIsOwner,
    order.status
  );
  const canModifyEstimation = canEditTicketEstimation({
    status: order.status,
    isOwner: resolvedIsOwner,
    isTechnician: Boolean(isTechnician),
    isMyTicket: Boolean(isMyTicket ?? canEditTechnicalProgress),
  });
  const statusDisplayLabel =
    order.status === "Siap diAmbil" ? "Siap Diambil" : order.status;

  const activeItems = ticketSpareparts.filter((p) => p.status !== "cancelled");
  const activeItemsTotal = activeItems.reduce(
    (sum, p) => sum + Number(p.selling_price || 0) * Number(p.quantity || 0),
    0
  );
  const legacyLaborCost = Number((order.unit_checks as any)?._service_labor_cost || 0);
  const legacyActionNote = String(
    (order.unit_checks as any)?._technician_action_note || ""
  ).trim();
  const displayTotal = activeItemsTotal + (activeItems.length === 0 ? legacyLaborCost : 0);

  return (
    <>
      <Card
        ref={estimateCardRef}
        className={`shadow-sm print:hidden transition-all ${
          estimateHighlight
            ? "border-destructive ring-2 ring-destructive/60"
            : order.status === "Diagnosa" || order.status === "Menunggu Persetujuan Pelanggan"
              ? "border-amber-500/50"
              : "border-border/80"
        }`}
      >
        <CardHeader className="pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2 flex-wrap">
              <Wrench className="h-4 w-4 text-emerald-500" />
              <span>Keterangan Tindakan Perbaikan dan Estimasi Total Biaya</span>
              {order.status === "Diagnosa" ? (
                <Badge
                  variant="outline"
                  className="text-[10px] font-semibold border-amber-500/50 bg-amber-500/10 text-amber-500"
                >
                  Wajib min. 1 item sebelum keluar dari Diagnosa
                </Badge>
              ) : isTechEstimationLocked ? (
                <Badge
                  variant="outline"
                  className="text-[10px] font-semibold border-amber-500/50 bg-amber-500/15 text-amber-600 dark:text-amber-400 gap-1"
                >
                  <Lock className="h-3 w-3 shrink-0" />
                  <span>Terkunci</span>
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="text-[10px] font-normal text-muted-foreground"
                >
                  Rincian Item &amp; Jasa
                </Badge>
              )}
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              {isTechEstimationLocked
                ? `Data tindakan & estimasi sudah dikunci pada status ${statusDisplayLabel} dan hanya bersifat baca untuk Teknisi.`
                : order.status === "Diagnosa"
                  ? 'Tambahkan minimal 1 item melalui "Pilih dari Stok" atau "+ Input Barang / Jasa Baru" sebelum keluar dari status Diagnosa.'
                  : "Daftar item barang/sparepart & jasa perbaikan yang tercatat sebagai dasar estimasi, Penawaran, Invoice A4, dan Struk A6."}
            </p>
          </div>
          {canModifyEstimation && (
            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
              <Button
                size="sm"
                variant="outline"
                onClick={handleOpenAddPart}
                className="text-xs h-8 gap-1.5 border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/10"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Pilih dari Stok</span>
              </Button>
              <Button
                size="sm"
                onClick={() => setNewPartModalOpen(true)}
                className="text-xs h-8 gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>+ Input Barang / Jasa Baru</span>
              </Button>
            </div>
          )}
        </CardHeader>

        <CardContent className="space-y-4 pt-1">
          {ticketSpareparts.length === 0 ? (
            <div
              className={`p-4 rounded-lg border border-dashed text-xs text-center space-y-1 transition-colors ${
                estimateHighlight
                  ? "border-destructive bg-destructive/5 text-destructive font-medium"
                  : "border-border/80 bg-muted/20 text-muted-foreground"
              }`}
            >
              {canModifyEstimation ? (
                <>
                  <p>Belum ada item estimasi/tindakan perbaikan yang ditambahkan.</p>
                  <p>
                    Klik <strong>Pilih dari Stok</strong> atau{" "}
                    <strong>+ Input Barang / Jasa Baru</strong> di atas untuk memasukkan sparepart
                    maupun item jasa teknis.
                  </p>
                </>
              ) : (
                <span>Belum ada item barang/jasa yang ditambahkan oleh teknisi.</span>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase text-muted-foreground tracking-wider flex items-center justify-between gap-2 flex-wrap">
                <span>Daftar Komponen / Jasa Terpakai</span>
                <div className="flex items-center gap-1.5">
                  <Badge variant="secondary" className="text-[10px]">
                    {activeItems.length} Aktif
                  </Badge>
                  {ticketSpareparts.some((p) => p.status === "cancelled") && (
                    <Badge variant="destructive" className="text-[10px]">
                      {ticketSpareparts.filter((p) => p.status === "cancelled").length} Dibatalkan
                    </Badge>
                  )}
                </div>
              </div>

              <div className="divide-y divide-border/60 border rounded-lg bg-card/50 overflow-hidden">
                {ticketSpareparts.map((p) => {
                  const isCancelled = p.status === "cancelled";
                  const canPartialCancel =
                    canModifyEstimation &&
                    (order.status === "Diagnosa" ||
                      order.status === "Menunggu Persetujuan Pelanggan");
                  return (
                    <div
                      key={p.id}
                      className={`p-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 text-xs transition-colors ${
                        isCancelled ? "bg-rose-500/5 opacity-75" : ""
                      }`}
                    >
                      <div className="min-w-0 flex-1 w-full">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p
                            className={`font-semibold break-words whitespace-normal leading-snug ${
                              isCancelled ? "line-through text-muted-foreground" : "text-foreground"
                            }`}
                          >
                            {p.product_name}
                          </p>
                          {p.is_service && (
                            <Badge
                              variant="outline"
                              className="text-[10px] border-indigo-400/40 text-indigo-400"
                            >
                              Jasa
                            </Badge>
                          )}
                          {isCancelled && (
                            <Badge variant="destructive" className="text-[10px]">
                              Dibatalkan
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground mt-0.5">
                          {p.sku && <span className="font-mono break-all">SKU: {p.sku}</span>}
                          <span>
                            Kuantitas:{" "}
                            <strong className="text-foreground">
                              {p.quantity} {p.unit || "item"}
                            </strong>
                          </span>
                          <span>Harga: Rp {p.selling_price.toLocaleString("id-ID")}</span>
                          {!isCancelled && p.stock_deducted === false && !p.is_service && (
                            <span className="text-amber-500 font-medium">
                              • Stok gudang 0 (Pre-order)
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 w-full sm:w-auto shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-border/40">
                        <span
                          className={`font-bold font-mono ${
                            isCancelled ? "line-through text-muted-foreground" : "text-emerald-400"
                          }`}
                        >
                          Rp {(p.selling_price * p.quantity).toLocaleString("id-ID")}
                        </span>
                        <div className="flex items-center gap-1">
                          {canPartialCancel && (
                            <Button
                              size="sm"
                              variant={isCancelled ? "outline" : "ghost"}
                              disabled={togglingPartId === p.id}
                              onClick={() =>
                                handleToggleSparepartStatus(
                                  p.id,
                                  isCancelled ? "approved" : "cancelled"
                                )
                              }
                              className={`h-7 px-2 text-[11px] gap-1 ${
                                isCancelled
                                  ? "text-emerald-500 border-emerald-500/40 hover:bg-emerald-500/10"
                                  : "text-amber-500 hover:bg-amber-500/10"
                              }`}
                              title={
                                isCancelled
                                  ? "Aktifkan kembali item ini"
                                  : "Batalkan item secara parsial & hitung ulang total"
                              }
                            >
                              {isCancelled ? (
                                <>
                                  <RotateCcw className="h-3 w-3" />
                                  <span>Aktifkan</span>
                                </>
                              ) : (
                                <>
                                  <XCircle className="h-3 w-3" />
                                  <span>Batalkan Item</span>
                                </>
                              )}
                            </Button>
                          )}
                          {canModifyEstimation && (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  if (editingPartId === p.id) {
                                    setEditingPartId(null);
                                  } else {
                                    setEditingPartId(p.id);
                                    setEditQty(Number(p.quantity || 1));
                                    setEditPrice(Number(p.selling_price || 0));
                                  }
                                }}
                                className="h-7 w-7 p-0 text-primary hover:bg-primary/10"
                                title="Edit kuantitas atau harga satuan item"
                              >
                                <Edit className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleRemoveSparepart(p.id)}
                                className="h-7 w-7 p-0 text-destructive hover:bg-destructive/10"
                                title="Hapus permanen dari tiket & kembalikan stok"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                      {canModifyEstimation && editingPartId === p.id && handleUpdateSparepartItem && (
                        <div className="w-full pt-2 mt-1 border-t border-border/50 flex flex-wrap items-end gap-2">
                          <div className="w-24">
                            <span className="text-[10px] text-muted-foreground block mb-0.5">
                              Qty
                            </span>
                            <Input
                              type="number"
                              min={1}
                              value={editQty}
                              onChange={(e) =>
                                setEditQty(Math.max(1, Math.trunc(Number(e.target.value) || 1)))
                              }
                              className="h-7 text-xs"
                            />
                          </div>
                          <div className="flex-1 min-w-[120px]">
                            <span className="text-[10px] text-muted-foreground block mb-0.5">
                              Harga Satuan (Rp)
                            </span>
                            <Input
                              type="number"
                              min={0}
                              value={editPrice}
                              onChange={(e) =>
                                setEditPrice(Math.max(0, Number(e.target.value) || 0))
                              }
                              className="h-7 text-xs"
                            />
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            disabled={savingItemEdit}
                            onClick={async () => {
                              setSavingItemEdit(true);
                              try {
                                await handleUpdateSparepartItem(p.id, {
                                  quantity: editQty,
                                  selling_price: editPrice,
                                });
                                setEditingPartId(null);
                              } finally {
                                setSavingItemEdit(false);
                              }
                            }}
                            className="h-7 text-[11px] gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <Check className="h-3 w-3" />
                            <span>{savingItemEdit ? "Menyimpan..." : "Simpan"}</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingPartId(null)}
                            className="h-7 text-[11px]"
                          >
                            Batal
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between text-xs px-2 py-1.5 rounded bg-muted/40">
                <span className="text-muted-foreground font-medium">
                  Subtotal Item Aktif (Tidak termasuk yang dibatalkan):
                </span>
                <span className="font-bold text-emerald-500 font-mono">
                  Rp {activeItemsTotal.toLocaleString("id-ID")}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground italic">
                * Stok barang yang tersedia otomatis terpotong saat ditambahkan, dan langsung
                dikembalikan jika item dibatalkan/dihapus. Item baru yang diinput langsung otomatis
                masuk ke Master Stok Barang.
              </p>
            </div>
          )}

          {/* Keterangan Tindakan Perbaikan & Catatan Estimasi */}
          {canModifyEstimation && handleSaveTicketActionNote ? (
            <div className="p-3 rounded-lg bg-muted/30 border space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <label className="font-semibold text-foreground">
                  Keterangan Tindakan Perbaikan / Catatan Estimasi
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingActionNote}
                  onClick={async () => {
                    setSavingActionNote(true);
                    try {
                      await handleSaveTicketActionNote(actionNoteDraft);
                    } finally {
                      setSavingActionNote(false);
                    }
                  }}
                  className="h-7 text-[11px] gap-1 border-primary/40 text-primary hover:bg-primary/10"
                >
                  <Save className="h-3 w-3" />
                  <span>{savingActionNote ? "Menyimpan..." : "Simpan Keterangan"}</span>
                </Button>
              </div>
              <Textarea
                value={actionNoteDraft}
                onChange={(e) => setActionNoteDraft(e.target.value)}
                placeholder="Catatan tindakan teknis perbaikan atau rincian estimasi tambahan..."
                className="min-h-[60px] text-xs bg-background"
              />
            </div>
          ) : legacyActionNote ? (
            <div className="p-3 rounded-lg bg-muted/30 border space-y-1 text-xs">
              <p className="text-[11px] font-medium text-muted-foreground">
                Keterangan Tindakan Perbaikan:
              </p>
              <p className="text-foreground whitespace-pre-wrap">{legacyActionNote}</p>
            </div>
          ) : null}

          {/* Ringkasan Estimasi Total Biaya (Single Source of Truth) */}
          <div className="p-3.5 rounded-lg bg-muted/40 border space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground">
                Estimasi Total Biaya ({activeItems.length} item aktif):
              </span>
              <span className="text-base font-bold font-mono text-emerald-500">
                Rp {displayTotal.toLocaleString("id-ID")}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Warranty Info (Final Siap diAmbil or legacy Close/Closed/Diambil tickets) */}
      {(order.status === "Close" ||
        order.status === "Closed" ||
        order.status === "Diambil" ||
        ((order.status === "Siap diAmbil" || order.status === "Siap Diambil") &&
          (typeof (order as any).warranty_duration === "number" ||
            typeof (order.unit_checks as any)?._warranty_duration === "number"))) &&
        (() => {
          const wChecks = (order.unit_checks || {}) as Record<string, any>;
          const currentWarrantyDays =
            typeof (order as any).warranty_duration === "number"
              ? (order as any).warranty_duration
              : typeof wChecks._warranty_duration === "number"
                ? wChecks._warranty_duration
                : 0;
          const currentWarrantyUnit =
            (order as any).warranty_unit || wChecks._warranty_unit || "hari";
          const currentWarrantyExpiry =
            (order as any).warranty_expiry || wChecks._warranty_expiry || null;
          const currentWarrantyNotes =
            (order as any).warranty_notes || wChecks._warranty_notes || "";
          const lastWarrantyEditAt =
            (order as any).warranty_updated_at || wChecks._warranty_updated_at || null;
          const lastWarrantyReason = wChecks._warranty_revision_reason || null;

          return (
            <Card className="border-primary/30 print:hidden">
              <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2 space-y-0">
                <CardTitle className="text-base">🛡️ Garansi Toko</CardTitle>
                {hasRole("owner") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      openOwnerEditWarrantyModal(currentWarrantyDays, currentWarrantyNotes)
                    }
                    className="h-7 text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/10"
                  >
                    <Edit className="h-3.5 w-3.5" />
                    <span>Edit Masa Garansi</span>
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p>
                  <span className="text-muted-foreground">Durasi:</span>{" "}
                  {currentWarrantyDays === 0 ? (
                    <span className="font-medium text-destructive">Tanpa Garansi (0 Hari)</span>
                  ) : !currentWarrantyExpiry ? (
                    <span className="font-medium">
                      {currentWarrantyDays} {currentWarrantyUnit}{" "}
                      <span className="text-amber-600 dark:text-amber-400 font-normal">
                        (Belum Aktif — mulai berjalan saat Struk/Invoice terbit)
                      </span>
                    </span>
                  ) : (
                    <span>
                      {currentWarrantyDays} {currentWarrantyUnit}
                    </span>
                  )}
                </p>
                <p>
                  <span className="text-muted-foreground">Berlaku sampai:</span>{" "}
                  <span className="font-medium">
                    {currentWarrantyDays === 0
                      ? "-"
                      : currentWarrantyExpiry
                        ? new Date(currentWarrantyExpiry).toLocaleDateString("id-ID", {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                          })
                        : "Menunggu Struk / Invoice terbit"}
                  </span>
                  {currentWarrantyDays > 0 && !currentWarrantyExpiry && (
                    <Badge variant="outline" className="ml-2 text-[10px] border-amber-500/40 text-amber-600 dark:text-amber-400">
                      Belum Aktif
                    </Badge>
                  )}
                  {currentWarrantyDays > 0 && currentWarrantyExpiry && (
                    <>
                      {new Date(currentWarrantyExpiry) < new Date() ? (
                        <Badge variant="destructive" className="ml-2 text-[10px]">
                          Expired
                        </Badge>
                      ) : (
                        <Badge className="ml-2 text-[10px] bg-success text-success-foreground">
                          Aktif
                        </Badge>
                      )}
                    </>
                  )}
                  {currentWarrantyDays === 0 && (
                    <Badge variant="secondary" className="ml-2 text-[10px]">
                      Tanpa Garansi
                    </Badge>
                  )}
                </p>
                {currentWarrantyNotes && (
                  <p>
                    <span className="text-muted-foreground">Catatan:</span> {currentWarrantyNotes}
                  </p>
                )}
                {lastWarrantyEditAt && (
                  <p className="text-[11px] text-muted-foreground pt-1 border-t border-border/50 mt-2">
                    Terakhir direvisi Owner pada{" "}
                    {new Date(lastWarrantyEditAt).toLocaleString("id-ID", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                    {lastWarrantyReason ? ` • Alasan: ${lastWarrantyReason}` : ""}
                  </p>
                )}
              </CardContent>
            </Card>
          );
        })()}
    </>
  );
}
