import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/StatusBadge";
import {
  Users,
  Edit,
  Trash2,
  UserCheck,
  Link2,
  ExternalLink,
  ShieldCheck,
  CheckCircle,
} from "lucide-react";
import { OrderDetailContextValue, getRoleBadgeColor } from "@/hooks/useOrderDetail";

interface OrderUtilityModalsProps {
  detail: OrderDetailContextValue;
}

export function OrderUtilityModals({ detail }: OrderUtilityModalsProps) {
  const {
    navigate,
    user,
    hasRole,
    order,
    updates,
    assigneeName,
    isOwner,
    isLinkedCustomer,
    editOpen,
    setEditOpen,
    editForm,
    setEditForm,
    saveEdit,
    notepadOpen,
    setNotepadOpen,
    internalNotes,
    noteProfiles,
    noteRoles,
    editingNoteId,
    setEditingNoteId,
    editingNoteContent,
    setEditingNoteContent,
    updateNote,
    deleteNote,
    newNote,
    setNewNote,
    submitNote,
    assignDialogOpen,
    setAssignDialogOpen,
    selectedTechId,
    setSelectedTechId,
    technicians,
    assigningTech,
    confirmAssignOrReassign,
    lightboxUrl,
    setLightboxUrl,
    linkedModalTicket,
    setLinkedModalTicket,
    editWarrantyOpen,
    setEditWarrantyOpen,
    editWarrantyDays,
    setEditWarrantyDays,
    editWarrantyPreset,
    setEditWarrantyPreset,
    editWarrantyNotes,
    setEditWarrantyNotes,
    editWarrantyReason,
    setEditWarrantyReason,
    savingEditWarranty,
    handleSaveEditedWarranty,
  } = detail;

  if (!order) return null;

  return (
    <>
      {/* Edit Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Data Tiket</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Tipe Servis</Label>
              <Select
                value={editForm.service_type}
                onValueChange={(v) => setEditForm({ ...editForm, service_type: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[
                    "Non Garansi",
                    "Garansi Toko",
                    "Garansi Partner",
                    "Install Software/Hardware",
                  ].map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {isLinkedCustomer ? (
              <>
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 mb-2 space-y-1">
                  <div className="flex items-center gap-1.5 text-primary mb-2">
                    <Users className="h-4 w-4" />
                    <p className="font-medium text-sm">Pelanggan Tersimpan</p>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Data pelanggan tersimpan hanya dapat diubah melalui halaman Kelola Pelanggan.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label>Nama Pelanggan</Label>
                  <Input
                    value={order.customer_name}
                    disabled
                    readOnly
                    className="bg-muted cursor-not-allowed opacity-70"
                  />
                </div>
                <div className="space-y-2">
                  <Label>No HP / WhatsApp</Label>
                  <Input
                    value={order.customer_phone}
                    disabled
                    readOnly
                    className="bg-muted cursor-not-allowed opacity-70"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Email</Label>
                  <Input
                    value={order.customer_email || ""}
                    disabled
                    readOnly
                    className="bg-muted cursor-not-allowed opacity-70"
                  />
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>Nama Pelanggan</Label>
                  <Input
                    value={editForm.customer_name}
                    onChange={(e) => setEditForm({ ...editForm, customer_name: e.target.value })}
                    placeholder="Nama pelanggan"
                  />
                </div>
                <div className="space-y-2">
                  <Label>No HP / WhatsApp</Label>
                  <Input
                    value={editForm.customer_phone}
                    onChange={(e) => setEditForm({ ...editForm, customer_phone: e.target.value })}
                    placeholder="No HP pelanggan"
                    inputMode="tel"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Email</Label>
                  <Input
                    value={editForm.customer_email}
                    onChange={(e) => setEditForm({ ...editForm, customer_email: e.target.value })}
                  />
                </div>
              </>
            )}

            <div className="space-y-2">
              <Label>Jenis Perangkat</Label>
              <Input
                value={editForm.device_type}
                onChange={(e) => setEditForm({ ...editForm, device_type: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Merk</Label>
              <Input
                value={editForm.device_brand}
                onChange={(e) => setEditForm({ ...editForm, device_brand: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Model</Label>
              <Input
                value={editForm.device_model}
                onChange={(e) => setEditForm({ ...editForm, device_model: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Password/PIN</Label>
              <Input
                value={editForm.device_password}
                onChange={(e) => setEditForm({ ...editForm, device_password: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>
              Batal
            </Button>
            <Button onClick={saveEdit} className="gradient-primary">
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Notepad / Catatan Internal Dialog */}
      <Dialog open={notepadOpen} onOpenChange={setNotepadOpen}>
        <DialogContent className="max-w-md max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>📝 Catatan Internal</DialogTitle>
            <DialogDescription>Catatan hanya dapat dilihat oleh staf internal.</DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto space-y-3 min-h-0">
            {internalNotes.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">
                Belum ada catatan internal.
              </p>
            )}
            {internalNotes.map((note: any) => {
              const noteProfile = noteProfiles[note.user_id];
              const noteRole = noteRoles[note.user_id] || "unknown";
              const isMyNote = note.user_id === user?.id;
              return (
                <div
                  key={note.id}
                  className={`border rounded-lg p-3 space-y-1 ${
                    isMyNote ? "border-primary/30 bg-primary/5" : "border-border"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium">
                        {noteProfile?.full_name || "Unknown"}
                      </span>
                      {noteProfile?.username && (
                        <span className="text-[10px] text-muted-foreground">
                          @{noteProfile.username}
                        </span>
                      )}
                      <Badge className={`text-[9px] px-1 py-0 ${getRoleBadgeColor(noteRole)}`}>
                        {noteRole}
                      </Badge>
                    </div>
                    <span className="text-[10px] text-muted-foreground">
                      {new Date(note.created_at).toLocaleString("id-ID")}
                      {note.updated_at !== note.created_at && " (diedit)"}
                    </span>
                  </div>
                  {editingNoteId === note.id ? (
                    <div className="space-y-2">
                      <Textarea
                        value={editingNoteContent}
                        onChange={(e) => setEditingNoteContent(e.target.value)}
                        className="min-h-[60px]"
                      />
                      <div className="flex gap-1">
                        <Button size="sm" onClick={() => updateNote(note.id)}>
                          Simpan
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditingNoteId(null)}>
                          Batal
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm whitespace-pre-wrap">{note.content}</p>
                      {isMyNote && (
                        <div className="flex gap-1 pt-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 text-[10px] px-2"
                            onClick={() => {
                              setEditingNoteId(note.id);
                              setEditingNoteContent(note.content);
                            }}
                          >
                            <Edit className="h-3 w-3 mr-1" /> Edit
                          </Button>
                          {isOwner && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 text-[10px] px-2 text-destructive"
                              onClick={() => deleteNote(note.id)}
                            >
                              <Trash2 className="h-3 w-3 mr-1" /> Hapus
                            </Button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex gap-2 pt-2 border-t">
            <Textarea
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="Tulis catatan internal..."
              className="min-h-[60px] flex-1"
            />
            <Button onClick={submitNote} disabled={!newNote.trim()} className="self-end gradient-primary">
              Kirim
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Assign / Reassign Technician Dialog */}
      <Dialog open={assignDialogOpen} onOpenChange={setAssignDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <UserCheck className="h-5 w-5 text-primary" />
              {order?.assigned_technician ? "Reassign Teknisi" : "Tugaskan Teknisi"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {order?.assigned_technician
                ? `Alihkan penanganan tiket #${order.ticket_number} ke teknisi lain.`
                : `Pilih akun teknisi yang terdaftar untuk menangani tiket #${order.ticket_number}.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="p-3 rounded-lg border border-border bg-muted/40 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Nomor Tiket:</span>
                <span className="font-semibold text-foreground">#{order.ticket_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Pelanggan:</span>
                <span className="font-medium text-foreground">{order.customer_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Perangkat:</span>
                <span className="font-medium text-foreground">
                  {[order.device_brand, order.device_model].filter(Boolean).join(" ") ||
                    order.device_type ||
                    "-"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Teknisi Saat Ini:</span>
                <span className="font-medium text-foreground">{assigneeName}</span>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs">Pilih Teknisi (Role Teknisi) *</Label>
              <Select value={selectedTechId} onValueChange={setSelectedTechId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pilih akun teknisi..." />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {technicians.length === 0 ? (
                    <div className="p-3 text-center text-xs text-muted-foreground">
                      Tidak ada akun dengan role teknisi yang aktif.
                    </div>
                  ) : (
                    technicians.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        <div className="flex items-center justify-between gap-3 w-full">
                          <span>
                            {t.full_name} {t.username ? `(@${t.username})` : ""}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded font-medium bg-blue-500/10 text-blue-600 dark:text-blue-400">
                            Teknisi
                          </span>
                        </div>
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setAssignDialogOpen(false)}
              disabled={assigningTech}
            >
              Batal
            </Button>
            <Button
              onClick={confirmAssignOrReassign}
              className="gradient-primary"
              disabled={assigningTech || !selectedTechId}
            >
              {assigningTech ? "Menugaskan..." : "Konfirmasi Penugasan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Photo Lightbox */}
      <Dialog open={!!lightboxUrl} onOpenChange={() => setLightboxUrl(null)}>
        <DialogContent className="max-w-3xl p-2">
          <DialogHeader>
            <DialogTitle className="sr-only">Preview Foto</DialogTitle>
          </DialogHeader>
          {lightboxUrl && (
            <img
              src={lightboxUrl}
              alt="Preview"
              className="w-full max-h-[80vh] object-contain rounded-lg"
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog Ringkasan Tiket Terkait */}
      <Dialog open={!!linkedModalTicket} onOpenChange={(open) => !open && setLinkedModalTicket(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between text-base">
              <div className="flex items-center gap-2">
                <Link2 className="h-5 w-5 text-primary" />
                <span>Detail Tiket #{linkedModalTicket?.ticket_number}</span>
              </div>
              {linkedModalTicket?.status && <StatusBadge status={linkedModalTicket.status} />}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Tipe Servis:{" "}
              <span className="font-semibold text-foreground">
                {linkedModalTicket?.service_type || "-"}
              </span>
            </DialogDescription>
          </DialogHeader>

          {linkedModalTicket && (
            <div className="space-y-3 py-2 text-xs">
              <div className="p-3 rounded-lg border border-border bg-muted/40 space-y-1.5">
                <p className="font-semibold text-muted-foreground uppercase text-[10px] tracking-wide">
                  Informasi Pelanggan
                </p>
                <div className="grid grid-cols-2 gap-1">
                  <div>
                    <span className="text-muted-foreground">Nama:</span>
                    <p className="font-medium text-foreground">{linkedModalTicket.customer_name}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">No HP:</span>
                    <p className="font-medium text-foreground">
                      {linkedModalTicket.customer_phone}
                    </p>
                  </div>
                </div>
                {linkedModalTicket.customer_email && (
                  <div>
                    <span className="text-muted-foreground">Email:</span>
                    <p className="font-medium text-foreground">
                      {linkedModalTicket.customer_email}
                    </p>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg border border-border bg-muted/40 space-y-1.5">
                <p className="font-semibold text-muted-foreground uppercase text-[10px] tracking-wide">
                  Informasi Unit
                </p>
                <div className="grid grid-cols-2 gap-1">
                  <div>
                    <span className="text-muted-foreground">Perangkat:</span>
                    <p className="font-medium text-foreground">
                      {[linkedModalTicket.device_brand, linkedModalTicket.device_model]
                        .filter(Boolean)
                        .join(" ") ||
                        linkedModalTicket.device_type ||
                        "-"}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Tanggal Masuk:</span>
                    <p className="font-medium text-foreground">
                      {new Date(linkedModalTicket.created_at).toLocaleDateString("id-ID")}
                    </p>
                  </div>
                </div>
                {linkedModalTicket.unit_condition && (
                  <div>
                    <span className="text-muted-foreground">Kondisi:</span>
                    <p className="font-medium text-foreground">
                      {linkedModalTicket.unit_condition}
                    </p>
                  </div>
                )}
                {linkedModalTicket.damage_description && (
                  <div>
                    <span className="text-muted-foreground">Deskripsi Kerusakan:</span>
                    <p className="font-medium text-foreground whitespace-pre-line">
                      {linkedModalTicket.damage_description}
                    </p>
                  </div>
                )}
                {linkedModalTicket.unit_accessories && (
                  <div>
                    <span className="text-muted-foreground">Kelengkapan:</span>
                    <p className="font-medium text-foreground">
                      {linkedModalTicket.unit_accessories}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="flex flex-row justify-between sm:justify-between gap-2 border-t pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLinkedModalTicket(null)}
              className="text-xs"
            >
              Tutup
            </Button>
            {linkedModalTicket && (
              <Button
                type="button"
                size="sm"
                className="text-xs gradient-primary"
                onClick={() => {
                  const targetNum = linkedModalTicket.ticket_number;
                  setLinkedModalTicket(null);
                  navigate(`/dashboard/orders/${targetNum}`);
                }}
              >
                <ExternalLink className="h-3.5 w-3.5 mr-1" />
                Buka Halaman Lengkap
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Owner-Only Modal: Edit Masa Garansi Tiket Status "Close" */}
      {hasRole("owner") &&
        order.status === "Close" &&
        (() => {
          const wChecks = (order.unit_checks || {}) as Record<string, any>;
          const closeUpdateRow = [...updates].reverse().find((u) => u.status === "Close");
          const closedAtStr =
            wChecks._warranty_start_date ||
            wChecks._invoiced_at ||
            closeUpdateRow?.created_at ||
            order.updated_at;
          const closedAtDate = new Date(closedAtStr);
          const currentDays =
            typeof (order as any).warranty_duration === "number"
              ? (order as any).warranty_duration
              : typeof wChecks._warranty_duration === "number"
                ? wChecks._warranty_duration
                : 0;
          const currentExpiry =
            (order as any).warranty_expiry || wChecks._warranty_expiry || null;
          const previewExpiryDate =
            editWarrantyDays > 0
              ? new Date(closedAtDate.getTime() + editWarrantyDays * 24 * 60 * 60 * 1000)
              : null;
          const unitLabel =
            [order.device_brand, order.device_model].filter(Boolean).join(" ") ||
            order.device_type ||
            "-";

          return (
            <Dialog open={editWarrantyOpen} onOpenChange={setEditWarrantyOpen}>
              <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-primary" />
                    <span>Edit Masa Garansi (Khusus Owner)</span>
                  </DialogTitle>
                  <DialogDescription>
                    Revisi, tambah, atau hapus masa garansi pada tiket servis yang sudah berstatus
                    Close. Perubahan otomatis tersinkron ke nota &amp; halaman tracking pelanggan.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-1 text-xs">
                  <div className="p-3 rounded-lg bg-muted/50 border space-y-1">
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">No. Tiket:</span>
                      <span className="font-mono font-bold text-foreground">
                        #{order.ticket_number}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Pelanggan:</span>
                      <span className="font-semibold text-foreground">{order.customer_name}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Unit Perangkat:</span>
                      <span className="font-medium text-foreground">{unitLabel}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Tanggal Selesai (Close):</span>
                      <span className="font-medium text-foreground">
                        {closedAtDate.toLocaleDateString("id-ID", {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 pt-1 border-t border-border/60">
                      <span className="text-muted-foreground">Garansi Saat Ini:</span>
                      <span className="font-semibold text-foreground">
                        {currentDays === 0
                          ? "Tanpa Garansi (0 Hari)"
                          : `${currentDays} Hari${
                              currentExpiry
                                ? ` (s/d ${new Date(currentExpiry).toLocaleDateString("id-ID", {
                                    day: "numeric",
                                    month: "short",
                                    year: "numeric",
                                  })})`
                                : ""
                            }`}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs font-bold text-foreground">
                      Input Masa Garansi Baru (Hari)
                    </Label>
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
                            setEditWarrantyDays(opt.value);
                            setEditWarrantyPreset(String(opt.value));
                          }}
                          className={`px-2 py-1.5 rounded-md text-[11px] font-medium border transition-all text-center ${
                            editWarrantyDays === opt.value && editWarrantyPreset !== "kustom"
                              ? "bg-primary text-primary-foreground font-bold border-primary shadow-sm"
                              : "bg-muted/40 hover:bg-muted border-border text-foreground"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setEditWarrantyPreset("kustom")}
                        className={`px-2 py-1.5 rounded-md text-[11px] font-medium border transition-all text-center ${
                          editWarrantyPreset === "kustom"
                            ? "bg-primary text-primary-foreground font-bold border-primary shadow-sm"
                            : "bg-muted/40 hover:bg-muted border-border text-foreground"
                        }`}
                      >
                        Kustom
                      </button>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <Input
                        type="number"
                        min={0}
                        value={editWarrantyDays}
                        onChange={(e) => {
                          const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                          setEditWarrantyDays(val);
                          setEditWarrantyPreset(
                            [0, 7, 14, 30, 90].includes(val) ? String(val) : "kustom"
                          );
                        }}
                        className="h-9 w-32 text-xs font-bold"
                      />
                      <span className="text-xs text-muted-foreground font-medium">
                        Hari Kalender (0 = Tanpa Garansi)
                      </span>
                    </div>
                  </div>

                  <div
                    className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                      previewExpiryDate
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                        : "bg-muted/40 border-border text-muted-foreground"
                    }`}
                  >
                    <span className="font-medium">Preview Tanggal Berakhir Baru:</span>
                    <span className="font-bold">
                      {previewExpiryDate
                        ? previewExpiryDate.toLocaleDateString("id-ID", {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                          })
                        : "Tanpa Garansi (0 Hari)"}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">
                      Catatan Ketentuan Garansi (Opsional)
                    </Label>
                    <Input
                      value={editWarrantyNotes}
                      onChange={(e) => setEditWarrantyNotes(e.target.value)}
                      placeholder="Contoh: Garansi penggantian LCD (segel utuh)..."
                      className="h-9 text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">
                      Alasan Revisi / Catatan Audit (Opsional)
                    </Label>
                    <Textarea
                      value={editWarrantyReason}
                      onChange={(e) => setEditWarrantyReason(e.target.value)}
                      placeholder="Contoh: Perpanjangan garansi khusus pelanggan korporat / koreksi input awal..."
                      className="min-h-[60px] text-xs"
                    />
                  </div>
                </div>

                <DialogFooter className="gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditWarrantyOpen(false)}
                    disabled={savingEditWarranty}
                  >
                    Batal
                  </Button>
                  <Button
                    type="button"
                    onClick={handleSaveEditedWarranty}
                    disabled={savingEditWarranty}
                    className="gradient-primary gap-1.5"
                  >
                    <CheckCircle className="h-4 w-4" />
                    <span>{savingEditWarranty ? "Menyimpan..." : "Simpan Perubahan Garansi"}</span>
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          );
        })()}
    </>
  );
}
