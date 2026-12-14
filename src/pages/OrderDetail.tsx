import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { useParams, useNavigate } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import { supabase } from "@/integrations/supabase/client";
import { useReconnectableChannel } from "@/hooks/useReconnectableChannel";
import { useAuth } from "@/contexts/AuthContext";
import { validateSafeImageFile } from "@/lib/security";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/StatusBadge";
import { StatusTimeline } from "@/components/StatusTimeline";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { toast } from "sonner";
import {
  ArrowLeft,
  MessageCircle,
  Edit,
  Plus,
  StickyNote,
  Users,
  CheckCircle,
  Camera,
  Upload,
  RefreshCw,
  AlertTriangle,
  Printer,
  Trash2,
  Bell,
  Link2,
  ExternalLink,
  UserCheck,
  Wrench,
  Boxes,
  FileText,
  Lock,
  ShieldAlert,
  PartyPopper,
  Copy,
  ShieldCheck,
  XCircle,
  RotateCcw,
} from "lucide-react";
import { UnifiedInventoryModal } from "@/components/finance/UnifiedInventoryForm";
import {
  financeService,
  FinanceProduct,
  FinanceQuotation,
  TicketSparepart,
  getTicketPendingQuotation,
  getTicketApprovedQuotation,
  parseQuotationLockError,
} from "@/services/financeService";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { openDirectWhatsApp } from "@/lib/whatsapp";
import { runSupabaseQuery, isAbortLikeError } from "@/lib/resilientFetch";

const STATUS_FLOW = [
  "Diterima",
  "Diagnosa",
  "Menunggu Persetujuan Pelanggan",
  "Disetujui Pelanggan",
  "Menunggu Sparepart",
  "Perbaikan",
  "Selesai",
  "Siap diAmbil",
  // Catatan: "Cancelled" disisipkan sebelum "Close" dalam alur konseptual.
  // Close = unit sudah tidak ada di toko (sudah diambil pelanggan).
  // Cancelled = tiket batal, tapi unit mungkin masih perlu diambil → posisi sebelum Close.
  "Cancelled",
  "Close",
];

// Alur status khusus untuk tiket "Install Software/Hardware"
// Skip: Diagnosa, Menunggu Konfirmasi, Pending
const INSTALL_STATUS_FLOW = [
  "Diterima",
  "Perbaikan",
  "Selesai",
  "Siap diAmbil",
  // Cancelled disisipkan sebelum Close (sama dengan alur normal)
  "Cancelled",
  "Close",
];

type EstimationCategory = "sparepart" | "jasa_murni";
const TARGET_POST_DIAGNOSIS_STATUSES = [
  "Menunggu Persetujuan Pelanggan",
  "Menunggu Sparepart",
  "Perbaikan",
];

const isInstallServiceType = (serviceType?: string) => {
  if (!serviceType) return false;
  return serviceType.includes("Install Software") || serviceType.includes("Install Hardware");
};

// Status yang tidak bisa di-cancel oleh teknisi biasa.
// Owner memiliki override tersendiri untuk Selesai & Siap diAmbil.
const NON_CANCELABLE = ["Selesai", "Siap diAmbil", "Close", "Cancelled"];

interface InvoiceItem {
  description: string;
  amount: number | null;
}

// IndexedDB for persisting photo File objects across page reloads (OOM Recovery)
const DB_NAME = "super_komputer_order_detail";
const STORE_NAME = "diagnosis_photos";

const openDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

const savePhotosToDB = async (photos: File[]) => {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);

    await new Promise<void>((resolve, reject) => {
      const clearReq = store.clear();
      clearReq.onsuccess = () => resolve();
      clearReq.onerror = () => reject(clearReq.error);
    });

    for (let i = 0; i < photos.length; i++) {
      await new Promise<void>((resolve, reject) => {
        const putReq = store.put({ id: i.toString(), file: photos[i] });
        putReq.onsuccess = () => resolve();
        putReq.onerror = () => reject(putReq.error);
      });
    }
  } catch (e) {
    console.error("Failed to save photos to IndexedDB:", e);
  }
};

const loadPhotosFromDB = async (): Promise<File[]> => {
  try {
    const db = await openDB();
    return await new Promise<File[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const request = store.getAll();
      request.onsuccess = () => {
        const data = request.result || [];
        const restored: File[] = data.map((item: any) => item.file);
        resolve(restored);
      };
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.error("Failed to load photos from IndexedDB:", e);
    return [];
  }
};

const clearPhotosFromDB = async () => {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    console.error("Failed to clear photos from IndexedDB:", e);
  }
};

export default function OrderDetailPage() {
  const { ticketId } = useParams();
  const navigate = useNavigate();
  const { user, profile, hasRole } = useAuth();
  const [order, setOrder] = useState<any>(null);
  const [updates, setUpdates] = useState<any[]>([]);
  const [photos, setPhotos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const fetchRunRef = useRef(0);

  // Resolved UUID from ticket_number lookup
  const resolvedId = order?.id as string | undefined;

  // Names for creator & assignee
  const [creatorName, setCreatorName] = useState<string>("-");
  const [creatorUsername, setCreatorUsername] = useState<string>("-");
  const [creatorRole, setCreatorRole] = useState<string>("-");
  const [assigneeName, setAssigneeName] = useState<string>("-");

  // Status update
  const [statusNote, setStatusNote] = useState(() => sessionStorage.getItem("draft_statusNote") || "");
  const [statusDialogOpen, setStatusDialogOpen] = useState(() => sessionStorage.getItem("draft_statusDialogOpen") === "true");

  // Internal note for Diagnosa → Menunggu Persetujuan Pelanggan (opsional)
  const [internalDiagNote, setInternalDiagNote] = useState(() => sessionStorage.getItem("draft_internalDiagNote") || "");

  // Rollback dialogs
  const [rollbackToPerbaikanOpen, setRollbackToPerbaikanOpen] = useState(false);
  const [rollbackNote, setRollbackNote] = useState("");

  // Warranty (for Close - all service types, admin/owner only)
  const [warrantyDuration, setWarrantyDuration] = useState<number | null>(null);
  const [warrantyPreset, setWarrantyPreset] = useState<string>("manual");
  const [warrantyUnit, setWarrantyUnit] = useState<string>("hari");
  const [warrantyNotes, setWarrantyNotes] = useState("");
  const [pendingStatus, setPendingStatus] = useState(() => sessionStorage.getItem("draft_pendingStatus") || "");

  // Owner-only Edit Warranty Modal on Close tickets
  const [editWarrantyOpen, setEditWarrantyOpen] = useState(false);
  const [editWarrantyDays, setEditWarrantyDays] = useState<number>(0);
  const [editWarrantyPreset, setEditWarrantyPreset] = useState<string>("0");
  const [editWarrantyNotes, setEditWarrantyNotes] = useState("");
  const [editWarrantyReason, setEditWarrantyReason] = useState("");
  const [savingEditWarranty, setSavingEditWarranty] = useState(false);

  // Cancel
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelType, setCancelType] = useState("Cancel by Customer");
  const [cancelReason, setCancelReason] = useState("");

  // Reactivate (Owner only)
  const [reactivateOpen, setReactivateOpen] = useState(false);
  const [reactivateReason, setReactivateReason] = useState("");

  // QC Check (Perbaikan → Selesai)
  const QC_COMPONENTS = ["Speaker", "Camera", "Touchpad", "Keyboard", "Wi-Fi", "USB Port", "LCD Panel"];
  const [qcDialogOpen, setQcDialogOpen] = useState(false);
  const [qcChecks, setQcChecks] = useState<Record<string, boolean>>({});
  const [qcNote, setQcNote] = useState("");

  // Invoice
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [invoiceItems, setInvoiceItems] = useState<InvoiceItem[]>([{ description: "", amount: null }]);

  // Edit
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    service_type: "",
    customer_name: "",
    customer_phone: "",
    customer_email: "",
    device_type: "",
    device_brand: "",
    device_model: "",
    device_password: "",
  });

  // Enriched updates with user info
  const [enrichedUpdates, setEnrichedUpdates] = useState<any[]>([]);

  // Notepad (internal notes)
  const [notepadOpen, setNotepadOpen] = useState(false);
  const [internalNotes, setInternalNotes] = useState<any[]>([]);
  const [newNote, setNewNote] = useState("");
  const [delayReason, setDelayReason] = useState("");
  const [savingDelayReason, setSavingDelayReason] = useState(false);
  const [sendingTechReminder, setSendingTechReminder] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteContent, setEditingNoteContent] = useState("");
  const [hasUnreadNotes, setHasUnreadNotes] = useState(false);

  // Confirmation modal (Menunggu Konfirmasi → Admin/Owner)
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [confirmSpareParts, setConfirmSpareParts] = useState("");
  const [confirmEstCost, setConfirmEstCost] = useState<number>(0);
  const [confirmDuration, setConfirmDuration] = useState("");
  const [confirmDiagnosisData, setConfirmDiagnosisData] = useState("");

  // Owner regressive rollback / dynamic status change
  const [ownerRollbackOpen, setOwnerRollbackOpen] = useState(false);
  const [ownerRollbackTarget, setOwnerRollbackTarget] = useState("");
  const [ownerRollbackNote, setOwnerRollbackNote] = useState("");
  const [reassignTechId, setReassignTechId] = useState<string>("");
  const [technicians, setTechnicians] = useState<any[]>([]);

  // Ticket Spareparts & Service Action Note State (Dashboard Teknisi & Finance Sync)
  const [ticketSpareparts, setTicketSpareparts] = useState<TicketSparepart[]>([]);
  const [ticketQuotations, setTicketQuotations] = useState<FinanceQuotation[]>([]);
  const [quotationLockModalOpen, setQuotationLockModalOpen] = useState(false);
  const [lockedQuoteInfo, setLockedQuoteInfo] = useState<{
    id?: string;
    quotation_number: string;
  } | null>(null);
  const [accAnnouncementOpen, setAccAnnouncementOpen] = useState(false);
  const [accAnnouncementQuoteNo, setAccAnnouncementQuoteNo] = useState<string>("");
  const accToastShownRef = useRef<string | null>(null);
  const [techQuickStatusValue, setTechQuickStatusValue] = useState<string>("");
  const [startingRepair, setStartingRepair] = useState(false);
  const [completeRepairConfirmOpen, setCompleteRepairConfirmOpen] = useState(false);
  const [completingRepair, setCompletingRepair] = useState(false);
  const [statusActionsHighlight, setStatusActionsHighlight] = useState(false);
  const statusActionsRef = useRef<HTMLDivElement>(null);
  const [ownerSelectValue, setOwnerSelectValue] = useState<string>("");
  const [availableProducts, setAvailableProducts] = useState<FinanceProduct[]>([]);
  const [addPartModalOpen, setAddPartModalOpen] = useState(false);
  const [newPartModalOpen, setNewPartModalOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [partQty, setPartQty] = useState<number>(1);
  const [addingPartLoading, setAddingPartLoading] = useState(false);
  const [togglingPartId, setTogglingPartId] = useState<string | null>(null);
  const [techActionNote, setTechActionNote] = useState<string>("");
  const [techLaborCost, setTechLaborCost] = useState<number>(0);
  const [isPureService, setIsPureService] = useState<boolean>(false);
  const [estimationCategory, setEstimationCategory] = useState<EstimationCategory | "">("");
  const [estimateHighlight, setEstimateHighlight] = useState<boolean>(false);
  const estimateCardRef = useRef<HTMLDivElement>(null);
  const [savingActionLoading, setSavingActionLoading] = useState(false);

  const assertTechnicianProgressAccess = (): boolean => {
    if (!canEditTechnicalProgress) {
      toast.error(
        "Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui progres pengerjaan tiket servis."
      );
      return false;
    }
    return true;
  };

  const handleOpenAddPart = async () => {
    if (!assertTechnicianProgressAccess()) return;
    try {
      const prods = await financeService.getProducts();
      setAvailableProducts(prods);
      if (prods.length > 0) setSelectedProductId(prods[0].id);
      setPartQty(1);
      setAddPartModalOpen(true);
    } catch (err: any) {
      toast.error("Gagal memuat daftar stok barang");
    }
  };

  const handleAddSparepart = async () => {
    if (!assertTechnicianProgressAccess()) return;
    if (!selectedProductId || !order) return;
    const prod = availableProducts.find((p) => p.id === selectedProductId);
    if (!prod) {
      toast.error("Barang tidak ditemukan");
      return;
    }
    if (partQty <= 0) {
      toast.error("Kuantitas harus minimal 1");
      return;
    }

    setAddingPartLoading(true);
    try {
      const updated = await financeService.addSparepartToTicket(order, prod, partQty, user?.id);
      setTicketSpareparts(updated);
      setIsPureService(false);
      setEstimationCategory("sparepart");
      setOrder((prev: any) => ({
        ...prev,
        unit_checks: {
          ...(prev?.unit_checks || {}),
          _used_spareparts: updated,
          _is_pure_service: false,
        },
      }));
      const isServiceItem = Boolean(prod.is_service || prod.category === "Jasa");
      const deducted = isServiceItem ? 0 : Math.min(Math.max(0, prod.stock), partQty);
      toast.success(
        deducted > 0
          ? `Item "${prod.name}" berhasil ditambahkan & stok terpotong (-${deducted})`
          : `Item "${prod.name}" berhasil ditambahkan ke estimasi tiket`
      );
      setAddPartModalOpen(false);
    } catch (err: any) {
      toast.error(err.message || "Gagal menambahkan item");
    } finally {
      setAddingPartLoading(false);
    }
  };

  const handleToggleSparepartStatus = async (
    sparepartId: string,
    nextStatus: "approved" | "cancelled"
  ) => {
    if (!assertTechnicianProgressAccess()) return;
    if (!order) return;
    setTogglingPartId(sparepartId);
    try {
      const { updatedParts, estimatedCost } = await financeService.toggleTicketSparepartStatus(
        order,
        sparepartId,
        nextStatus
      );
      setTicketSpareparts(updatedParts);
      setOrder((prev: any) => ({
        ...prev,
        estimated_cost: estimatedCost,
        unit_checks: {
          ...(prev?.unit_checks || {}),
          _used_spareparts: updatedParts,
        },
      }));
      toast.success(
        nextStatus === "cancelled"
          ? "Item dibatalkan dari estimasi & total biaya diperbarui otomatis"
          : "Item diaktifkan kembali & total biaya diperbarui"
      );
    } catch (err: any) {
      toast.error(err?.message || "Gagal memperbarui status item");
    } finally {
      setTogglingPartId(null);
    }
  };

  const handleRemoveSparepart = async (sparepartId: string) => {
    if (!assertTechnicianProgressAccess()) return;
    if (!order) return;
    try {
      const updated = await financeService.removeSparepartFromTicket(order, sparepartId);
      setTicketSpareparts(updated);
      setOrder((prev: any) => ({
        ...prev,
        unit_checks: {
          ...(prev?.unit_checks || {}),
          _used_spareparts: updated,
        },
      }));
      toast.success("Sparepart dihapus dan stok barang dikembalikan");
    } catch (err: any) {
      toast.error(err.message || "Gagal menghapus sparepart");
    }
  };

  const handleSaveActionNote = async () => {
    if (!assertTechnicianProgressAccess()) return;
    if (!order) return;
    const activePartsCount = ticketSpareparts.filter((p) => p.status !== "cancelled").length;
    const effectivePureService =
      estimationCategory === "jasa_murni" && activePartsCount === 0;
    setSavingActionLoading(true);
    try {
      const updatedChecks = await financeService.saveTicketServiceAction(
        order,
        techActionNote,
        techLaborCost,
        effectivePureService
      );
      setIsPureService(effectivePureService);
      setOrder((prev: any) => ({
        ...prev,
        unit_checks: updatedChecks,
        estimated_cost: techLaborCost,
      }));
      if (user?.id) {
        const activePartsTotal = ticketSpareparts
          .filter((p) => p.status !== "cancelled")
          .reduce((s, p) => s + p.selling_price * p.quantity, 0);
        const estSummary = `${techActionNote.trim() || "Estimasi diperbarui"} (Total Estimasi: Rp ${(
          activePartsTotal + (Number(techLaborCost) || 0)
        ).toLocaleString("id-ID")})`;
        supabase.functions
          .invoke("notify-staff-update", {
            body: {
              order_id: order.id,
              status: order.status,
              updated_by: user.id,
              action: "estimate_update",
              note_content: estSummary,
            },
          })
          .catch((err) => console.warn("Failed to notify estimate update:", err));
      }
      toast.success("Keterangan tindakan, kategori estimasi & biaya berhasil disimpan");
    } catch (err: any) {
      toast.error(err.message || "Gagal menyimpan keterangan tindakan");
    } finally {
      setSavingActionLoading(false);
    }
  };

  const highlightEstimationCard = (msg: string): false => {
    toast.error(msg);
    setEstimateHighlight(true);
    window.setTimeout(() => setEstimateHighlight(false), 3500);
    estimateCardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    return false;
  };

  const validatePostDiagnosisEstimation = (targetStatus?: string): boolean => {
    const activeParts = ticketSpareparts.filter((p) => p.status !== "cancelled");
    const validActiveParts = activeParts.filter(
      (p) =>
        Boolean(p.product_name?.trim()) &&
        Number(p.quantity) > 0 &&
        Number(p.selling_price) >= 0
    );
    const activePartsSubtotal = validActiveParts.reduce(
      (sum, p) => sum + Number(p.selling_price || 0) * Number(p.quantity || 0),
      0
    );
    const laborVal = Number(techLaborCost || 0);
    const totalEstimate = activePartsSubtotal + laborVal;

    if (!estimationCategory) {
      return highlightEstimationCard(
        "Wajib pilih kategori estimasi ('Pemakaian Sparepart' atau 'Jasa Murni') sebelum melanjutkan dari status Diagnosa."
      );
    }

    if (estimationCategory === "sparepart") {
      if (validActiveParts.length === 0) {
        return highlightEstimationCard(
          "Kategori Pemakaian Sparepart dipilih: wajib menambahkan minimal 1 item sparepart/barang aktif (dari stok atau input manual), atau ganti ke kategori Jasa Murni."
        );
      }
      if (targetStatus === "Menunggu Persetujuan Pelanggan" && totalEstimate <= 0) {
        return highlightEstimationCard(
          "Total estimasi biaya (Sparepart + Jasa) harus lebih dari Rp 0 sebelum dikirim untuk persetujuan pelanggan."
        );
      }
      return true;
    }

    // Kategori: Jasa Murni (Tanpa Sparepart)
    if (activeParts.length > 0) {
      return highlightEstimationCard(
        "Kategori Jasa Murni tidak boleh memiliki item sparepart aktif. Batalkan/hapus item sparepart atau ubah kategori ke Pemakaian Sparepart."
      );
    }
    if (!techActionNote.trim() || laborVal <= 0) {
      return highlightEstimationCard(
        "Kategori Jasa Murni dipilih: wajib mengisi Keterangan Tindakan Perbaikan dan Nominal Biaya Jasa (> Rp 0) sebelum melanjutkan."
      );
    }
    return true;
  };

  const validateEstimateForApproval = (): boolean => {
    if (order?.status === "Diagnosa") {
      return validatePostDiagnosisEstimation("Menunggu Persetujuan Pelanggan");
    }
    const activeParts = ticketSpareparts.filter((p) => p.status !== "cancelled");
    const hasActiveParts = activeParts.some(
      (p) => Boolean(p.product_name?.trim()) && Number(p.quantity) > 0
    );
    const totalEstimate =
      activeParts.reduce(
        (sum, p) => sum + Number(p.selling_price || 0) * Number(p.quantity || 0),
        0
      ) + Number(techLaborCost || 0);
    if (hasActiveParts && totalEstimate > 0) {
      return true;
    }
    if (!techActionNote.trim() || Number(techLaborCost) <= 0) {
      return highlightEstimationCard(
        "Gagal mengubah status: Harap lengkapi item sparepart atau isi Keterangan Tindakan Perbaikan dan Nominal Biaya Jasa (> Rp 0) terlebih dahulu."
      );
    }
    return true;
  };

  // Linked warranty tickets (Integrasi Garansi Toko)
  const [linkedOriginalTicket, setLinkedOriginalTicket] = useState<any | null>(null);
  const [linkedWarrantyTickets, setLinkedWarrantyTickets] = useState<any[]>([]);
  const [linkedModalTicket, setLinkedModalTicket] = useState<any | null>(null);

  // Diagnosis evidence photos
  const [diagnosisPhotos, setDiagnosisPhotos] = useState<File[]>([]);
  const [uploadingDiagPhotos, setUploadingDiagPhotos] = useState(false);

  // OOM Kill Recovery with IndexedDB
  const photosRef = useRef<File[]>(diagnosisPhotos);

  useEffect(() => {
    photosRef.current = diagnosisPhotos;
    if (diagnosisPhotos.length > 0) {
      savePhotosToDB(diagnosisPhotos);
    } else {
      clearPhotosFromDB();
    }
  }, [diagnosisPhotos]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden" && photosRef.current.length > 0) {
        savePhotosToDB(photosRef.current);
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  useEffect(() => {
    const loadSavedPhotos = async () => {
      const restored = await loadPhotosFromDB();
      if (restored.length > 0) {
        setDiagnosisPhotos(restored);
      }
    };
    loadSavedPhotos();
  }, []);



  // Assign / Reassign technician
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [selectedTechId, setSelectedTechId] = useState("");
  const [assigningTech, setAssigningTech] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const fetchStaffIdentities = async (userIds: string[]) => {
    const uniqueIds = [...new Set(userIds.filter(Boolean))];
    if (uniqueIds.length === 0) {
      return { profileMap: {} as Record<string, any>, roleMap: {} as Record<string, string> };
    }

    const { data, error } = await supabase.rpc("get_staff_identities", {
      _user_ids: uniqueIds,
    });

    if (error) {
      console.error("Failed to fetch staff identities", error);
      return { profileMap: {} as Record<string, any>, roleMap: {} as Record<string, string> };
    }

    const profileMap: Record<string, any> = {};
    const roleMap: Record<string, string> = {};

    for (const item of data || []) {
      profileMap[item.user_id] = {
        id: item.user_id,
        full_name: item.full_name,
        username: item.username,
      };
      roleMap[item.user_id] = item.role;
    }

    return { profileMap, roleMap };
  };

  const insertServiceUpdate = async (
    payload: any,
    options?: { skipPush?: boolean }
  ) => {
    const { data, error } = await supabase.from("service_updates").insert(payload).select("id").single();
    if (error) throw error;

    if (!options?.skipPush) {
      let actionType = "status_update";
      const desc = payload.description || "";
      if (desc.startsWith("[ALASAN TERLAMBAT]")) {
        actionType = "delay_reason";
      } else if (desc.startsWith("[EDIT DATA]")) {
        actionType = "edit_data";
      }

      supabase.functions.invoke("notify-staff-update", {
        body: {
          update_id: data.id,
          order_id: payload.order_id,
          status: payload.status,
          updated_by: payload.updated_by,
          action: actionType,
          note_content: desc,
        },
      }).catch(console.error);
    }

    return { data, error };
  };

  const fetchData = async () => {
    if (!ticketId) return;
    const fetchRun = ++fetchRunRef.current;
    try {
      // First, resolve ticket_number to the order (with auto-retry on transient failure)
      const orderData = await runSupabaseQuery(
        () =>
          supabase
            .from("service_orders")
            .select("*")
            .eq("ticket_number", ticketId.toUpperCase())
            .single(),
        { retries: 2, delayMs: 450 }
      );
      if (fetchRun !== fetchRunRef.current) return;
      const oid = orderData?.id;
      if (!oid) throw new Error("Tiket tidak ditemukan");

      const [updatesData, photosData, linkedQuotesData] = await Promise.all([
        runSupabaseQuery(
          () =>
            supabase
              .from("service_updates")
              .select("*")
              .eq("order_id", oid)
              .order("created_at", { ascending: true }),
          { retries: 2, delayMs: 450 }
        ),
        runSupabaseQuery(
          () =>
            supabase
              .from("service_photos")
              .select("*")
              .eq("order_id", oid),
          { retries: 2, delayMs: 450 }
        ),
        financeService
          .getQuotationsByTicketId(oid, orderData.ticket_number || ticketId)
          .catch(() => [] as FinanceQuotation[]),
      ]);
      const orderRes = { data: orderData };
      const updatesRes = { data: updatesData };
      const photosRes = { data: photosData };
      if (fetchRun !== fetchRunRef.current) return;
      setTicketQuotations(Array.isArray(linkedQuotesData) ? linkedQuotesData : []);
      if (orderRes.data) {
        setOrder(orderRes.data);
        setDelayReason((orderRes.data as any).update_delay_reason || "");

        // Sync ticket spareparts & technician action notes
        const checks = (orderRes.data.unit_checks || {}) as Record<string, any>;
        const loadedSpareparts = financeService.getTicketSpareparts(orderRes.data);
        const activeLoadedParts = loadedSpareparts.filter((p) => p.status !== "cancelled");
        setTicketSpareparts(loadedSpareparts);
        setTechActionNote(checks._technician_action_note || orderRes.data.notes || "");
        setTechLaborCost(checks._service_labor_cost || orderRes.data.estimated_cost || 0);
        if (activeLoadedParts.length > 0) {
          setIsPureService(false);
          setEstimationCategory("sparepart");
        } else if (checks._is_pure_service === true) {
          setIsPureService(true);
          setEstimationCategory("jasa_murni");
        } else {
          setIsPureService(false);
          setEstimationCategory("");
        }

        // One-time ACC Announcement Popup + Toast trigger
        const shouldShowAccPopup = Boolean(
          (orderRes.data as any).show_acc_popup || checks._show_acc_popup
        );
        if (shouldShowAccPopup) {
          const linkedQuotesArr = Array.isArray(linkedQuotesData) ? linkedQuotesData : [];
          const approvedItem = getTicketApprovedQuotation(orderRes.data, linkedQuotesArr);
          const accQuoteNo =
            checks._acc_popup_quotation_number ||
            approvedItem?.quotation_number ||
            checks._latest_quotation?.quotation_number ||
            "";
          setAccAnnouncementQuoteNo(accQuoteNo);
          setAccAnnouncementOpen(true);
          if (accToastShownRef.current !== orderRes.data.id) {
            accToastShownRef.current = orderRes.data.id;
            toast.success(
              `Tiket #${orderRes.data.ticket_number} telah Disetujui Pelanggan! Silakan lanjutkan ke tahap pengerjaan fisik.`
            );
          }
        }

        const identityIds = [orderRes.data.created_by, orderRes.data.assigned_technician].filter(Boolean);
        const { profileMap: orderProfileMap, roleMap: orderRoleMap } = await fetchStaffIdentities(identityIds);

        const creatorProfile = orderProfileMap[orderRes.data.created_by];
        setCreatorName(
          creatorProfile
            ? `${creatorProfile.full_name}${creatorProfile.username ? ` (@${creatorProfile.username})` : ""}`
            : "Unknown",
        );
        setCreatorUsername(creatorProfile?.username || "Unknown");
        setCreatorRole(orderRoleMap[orderRes.data.created_by] || "unknown");

        if (orderRes.data.assigned_technician) {
          const assigneeProfile = orderProfileMap[orderRes.data.assigned_technician];
          setAssigneeName(
            assigneeProfile
              ? `${assigneeProfile.full_name}${assigneeProfile.username ? ` (@${assigneeProfile.username})` : ""}`
              : "Unknown",
          );
        } else {
          setAssigneeName("Belum ditugaskan");
        }
      } else {
        throw new Error("Tiket tidak ditemukan");
      }

      const rawUpdates = updatesRes.data || [];
      const userIds = [...new Set(rawUpdates.map((u: any) => u.updated_by as string))];
      if (userIds.length > 0) {
        const { profileMap, roleMap } = await fetchStaffIdentities(userIds);

        setEnrichedUpdates(
          rawUpdates.map((u: any) => ({
            ...u,
            _user_name: profileMap[u.updated_by]?.full_name || "Unknown",
            _username: profileMap[u.updated_by]?.username || null,
            _role: roleMap[u.updated_by] || "unknown",
          })),
        );
      } else {
        setEnrichedUpdates(rawUpdates);
      }

      setUpdates(rawUpdates);
      setPhotos(photosRes.data || []);

      // Fetch linked original ticket if this is a warranty ticket
      if ((orderRes.data as any).warranty_linked_ticket_id) {
        const { data: origTicket } = await supabase
          .from("service_orders")
          .select("id, ticket_number, customer_name, customer_phone, customer_email, device_type, device_brand, device_model, service_type, status, created_at, unit_condition, damage_description, unit_accessories, final_cost")
          .eq("id", (orderRes.data as any).warranty_linked_ticket_id)
          .maybeSingle();
        if (fetchRun === fetchRunRef.current) setLinkedOriginalTicket(origTicket || null);
      } else {
        if (fetchRun === fetchRunRef.current) setLinkedOriginalTicket(null);
      }

      // Fetch child warranty tickets that link to this ticket
      const { data: childWarranty } = await supabase
        .from("service_orders")
        .select("id, ticket_number, customer_name, customer_phone, customer_email, device_type, device_brand, device_model, service_type, status, created_at, unit_condition, damage_description, unit_accessories, final_cost")
        .eq("warranty_linked_ticket_id", oid)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });
      if (fetchRun === fetchRunRef.current) setLinkedWarrantyTickets(childWarranty || []);

      setFetchError(null);
    } catch (error) {
      if (fetchRun !== fetchRunRef.current || isAbortLikeError(error)) return;
      console.error("Failed to fetch order detail", error);
      setOrder((prevOrder) => {
        if (!prevOrder) {
          setFetchError(error instanceof Error ? error.message : "Koneksi terputus atau sesi habis");
          toast.error("Gagal memuat detail tiket. Coba muat ulang data.");
        }
        return prevOrder;
      });
    } finally {
      if (fetchRun === fetchRunRef.current) setLoading(false);
    }
  };

  const fetchNotes = async () => {
    if (!resolvedId || !user) return;
    const { data } = await supabase
      .from("internal_notes")
      .select("*")
      .eq("order_id", resolvedId)
      .order("created_at", { ascending: true });

    const notes = data || [];
    setInternalNotes(notes);

    const unread = notes.some((n: any) => {
      const readBy: string[] = n.is_read_by || [];
      return !readBy.includes(user.id);
    });
    setHasUnreadNotes(unread);
  };

  const fetchTechnicians = async () => {
    try {
      const { data: techRoles, error: rolesError } = await supabase
        .from("user_roles")
        .select("user_id, role")
        .eq("role", "technician");
      if (rolesError) throw rolesError;
      if (!techRoles || techRoles.length === 0) {
        setTechnicians([]);
        return;
      }

      const techIds = [...new Set(techRoles.map((r) => r.user_id))];
      if (techIds.length === 0) {
        setTechnicians([]);
        return;
      }

      const { data: profiles, error: profilesError } = await supabase
        .from("profiles")
        .select("id, full_name, username, is_approved")
        .in("id", techIds)
        .eq("is_approved", true);

      if (profilesError) throw profilesError;

      const list = (profiles || []).map((p) => ({
        id: p.id,
        full_name: p.full_name,
        username: p.username,
        role: "technician",
      }));

      list.sort((a, b) => a.full_name.localeCompare(b.full_name));

      setTechnicians(list);
    } catch (err) {
      console.error("Failed to fetch technicians:", err);
    }
  };

  const markNotesAsRead = async () => {
    if (!user || !resolvedId) return;
    const unreadNotes = internalNotes.filter((n: any) => {
      const readBy: string[] = n.is_read_by || [];
      return !readBy.includes(user.id);
    });

    for (const note of unreadNotes) {
      const currentReadBy: string[] = note.is_read_by || [];
      await supabase
        .from("internal_notes")
        .update({ is_read_by: [...currentReadBy, user.id] } as any)
        .eq("id", note.id);
    }
    setHasUnreadNotes(false);
  };

  const submitNote = async () => {
    const content = newNote.trim();
    if (!content || !user || !resolvedId) return;
    const { error } = await supabase.from("internal_notes").insert({
      order_id: resolvedId,
      user_id: user.id,
      content: content,
      is_read_by: [user.id],
    } as any);
    if (!error) {
      setNewNote("");
      toast.success("Catatan ditambahkan");
      fetchNotes();

      if (!content.startsWith("[Diagnosa Internal]") && !content.startsWith("[Alasan Terlambat Update]")) {
        supabase.functions.invoke("notify-staff-update", {
          body: {
            order_id: resolvedId,
            updated_by: user.id,
            action: "note_create",
            note_content: content,
          },
        }).catch((err) => console.error("Failed to send notepad notification", err));


      }
    } else {
      toast.error("Gagal menambahkan catatan");
    }
  };

  const updateNote = async (noteId: string) => {
    const content = editingNoteContent.trim();
    if (!content || !user || !resolvedId) return;
    const { error } = await supabase
      .from("internal_notes")
      .update({ content: content, is_read_by: [user!.id] } as any)
      .eq("id", noteId);
    if (!error) {
      setEditingNoteId(null);
      setEditingNoteContent("");
      toast.success("Catatan diperbarui");
      fetchNotes();

      if (!content.startsWith("[Diagnosa Internal]") && !content.startsWith("[Alasan Terlambat Update]")) {
        supabase.functions.invoke("notify-staff-update", {
          body: {
            order_id: resolvedId,
            updated_by: user!.id,
            action: "note_update",
            note_content: content,
          },
        }).catch((err) => console.error("Failed to send notepad notification", err));
      }
    } else {
      toast.error("Gagal memperbarui catatan");
    }
  };

  const deleteNote = async (noteId: string) => {
    await supabase.from("internal_notes").delete().eq("id", noteId);
    toast.success("Catatan dihapus");
    fetchNotes();
  };

  useEffect(() => {
    fetchData();
    fetchNotes();
    fetchTechnicians();
  }, [ticketId]);

  // ─── Realtime: auto-refresh when other devices make changes ───────────────
  const buildOrderDetailChannel = useCallback(
    () => {
      const channel = supabase.channel(`order-detail-${ticketId}`);
      // Listen to changes on the specific order
      channel.on("postgres_changes", { event: "*", schema: "public", table: "service_orders" }, () => {
        fetchData();
      });
      // Listen to status updates (timeline)
      channel.on("postgres_changes", { event: "*", schema: "public", table: "service_updates" }, () => {
        fetchData();
      });
      // Listen to photo changes
      channel.on("postgres_changes", { event: "*", schema: "public", table: "service_photos" }, () => {
        fetchData();
      });
      // Listen to internal notes changes
      channel.on("postgres_changes", { event: "*", schema: "public", table: "internal_notes" }, () => {
        fetchNotes();
      });
      // Listen to quotation approval/rejection changes from Finance
      channel.on("postgres_changes", { event: "*", schema: "public", table: "finance_quotations" }, () => {
        fetchData();
      });
      // Listen to invoice creation/void changes from Finance
      channel.on("postgres_changes", { event: "*", schema: "public", table: "finance_invoices" }, () => {
        fetchData();
      });
      return channel;
    },
    [ticketId],
  );

  const isCameraActiveRef = useRef(false);

  useReconnectableChannel(!!ticketId, buildOrderDetailChannel, () => {
    if (isCameraActiveRef.current) {
      // Prevent data fetch from resetting UI state right after camera closes
      setTimeout(() => {
        isCameraActiveRef.current = false;
      }, 1000);
      return;
    }
    fetchData();
    fetchNotes();
  });

  useEffect(() => {
    sessionStorage.setItem("draft_statusNote", statusNote);
    sessionStorage.setItem("draft_statusDialogOpen", statusDialogOpen.toString());
    sessionStorage.setItem("draft_internalDiagNote", internalDiagNote);
    sessionStorage.setItem("draft_pendingStatus", pendingStatus);
  }, [statusNote, statusDialogOpen, internalDiagNote, pendingStatus]);

  // Handle Chrome OOM tab recovery file extraction
  useEffect(() => {
    const checkRecoveredFiles = () => {
      const cameraInput = document.getElementById("camera-input") as HTMLInputElement;
      if (cameraInput && cameraInput.files && cameraInput.files.length > 0) {
        setDiagnosisPhotos((prev) => [...prev, cameraInput.files![0]]);
      }
    };
    // Slight delay to allow DOM to settle
    const t = setTimeout(checkRecoveredFiles, 500);
    return () => clearTimeout(t);
  }, []);

  const clearDrafts = () => {
    sessionStorage.removeItem("draft_statusNote");
    sessionStorage.removeItem("draft_statusDialogOpen");
    sessionStorage.removeItem("draft_publicNote");
    sessionStorage.removeItem("draft_internalDiagNote");
    sessionStorage.removeItem("draft_pendingStatus");
    clearPhotosFromDB();
    setDiagnosisPhotos([]);
  };

  // Re-fetch notes when resolvedId becomes available
  useEffect(() => {
    if (resolvedId) fetchNotes();
  }, [resolvedId, user]);

  // Fetch note profiles & roles for display
  const [noteProfiles, setNoteProfiles] = useState<Record<string, any>>({});
  const [noteRoles, setNoteRoles] = useState<Record<string, string>>({});
  useEffect(() => {
    const ids = [...new Set(internalNotes.map((n: any) => n.user_id as string))];
    if (ids.length === 0) return;

    const fetchNoteIdentities = async () => {
      const pMap: Record<string, any> = {};
      const rMap: Record<string, string> = {};

      for (const u of enrichedUpdates) {
        if (u._user_name && u._user_name !== "Unknown") {
          pMap[u.updated_by] = { id: u.updated_by, full_name: u._user_name, username: u._username };
        }
        if (u._role && u._role !== "unknown") {
          rMap[u.updated_by] = u._role;
        }
      }

      const missingIds = ids.filter((id) => !pMap[id] || !rMap[id]);
      if (missingIds.length > 0) {
        const { profileMap, roleMap } = await fetchStaffIdentities(missingIds);
        Object.assign(pMap, profileMap);
        Object.assign(rMap, roleMap);
      }

      setNoteProfiles(pMap);
      setNoteRoles(rMap);
    };
    fetchNoteIdentities();
  }, [internalNotes, enrichedUpdates]);

  if (loading || !order) {
    return (
      <DashboardLayout>
        {fetchError ? (
          <Card className="border-destructive/30 bg-destructive/5">
            <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
              <AlertTriangle className="h-8 w-8 text-destructive" />
              <div>
                <p className="font-medium text-destructive">Koneksi terputus atau sesi habis.</p>
                <p className="text-sm text-muted-foreground">{fetchError}</p>
              </div>
              <Button variant="outline" onClick={() => { setFetchError(null); setLoading(true); fetchData(); }}>
                <RefreshCw className="h-4 w-4 mr-2" /> Muat Ulang Data
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="p-8 text-center text-muted-foreground">Loading...</div>
        )}
      </DashboardLayout>
    );
  }

  const isTechnician =
    hasRole("technician") &&
    !hasRole("admin") &&
    !hasRole("owner") &&
    !hasRole("finance");
  const isMyTicket = isTechnician && order.assigned_technician === user?.id;
  const isWaitingCustomerApproval = order.status === "Menunggu Persetujuan Pelanggan";
  const staleTechnicianStatuses = ["Diagnosa", "Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"];
  const isOrderLate =
    !isWaitingCustomerApproval &&
    staleTechnicianStatuses.includes(order.status) &&
    Date.now() - new Date(order.updated_at).getTime() > 24 * 60 * 60 * 1000;
  const isStaleTechnicianTicket = isMyTicket && isOrderLate;
  const hasDelayReason = Boolean(((order as any).update_delay_reason || delayReason).trim());
  const shouldLockStatusForDelayReason = isStaleTechnicianTicket && !hasDelayReason;

  const isInstallOrder = isInstallServiceType(order.service_type);
  const activeStatusFlow = isInstallOrder ? INSTALL_STATUS_FLOW : STATUS_FLOW;
  const currentIndex = activeStatusFlow.indexOf(order.status);

  // Menentukan pilihan status berikutnya.
  // Untuk tiket non-install, dari Diagnosa dan Menunggu Konfirmasi, teknisi bisa memilih beberapa jalur.
  // "Cancelled" dikecualikan dari pilihan next status karena Cancel dilakukan via tombol Cancel,
  // bukan melalui alur progres normal.
  const getNextStatusOptions = (): string[] => {
    if (isInstallOrder) {
      const idx = INSTALL_STATUS_FLOW.indexOf(order.status);
      if (idx >= 0 && idx < INSTALL_STATUS_FLOW.length - 1) {
        const next = INSTALL_STATUS_FLOW[idx + 1];
        // Skip "Cancelled" — bukan langkah maju dalam alur normal
        if (next === "Cancelled") {
          const afterCancelled = INSTALL_STATUS_FLOW[idx + 2];
          return afterCancelled ? [afterCancelled] : [];
        }
        return [next];
      }
      return [];
    }
    if (order.status === "Diagnosa") return ["Menunggu Persetujuan Pelanggan", "Menunggu Sparepart", "Perbaikan"];
    if (order.status === "Menunggu Persetujuan Pelanggan") return ["Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"];
    if (order.status === "Disetujui Pelanggan") return ["Perbaikan", "Menunggu Sparepart", "Siap diAmbil"];
    if (currentIndex >= 0 && currentIndex < STATUS_FLOW.length - 1) {
      const next = STATUS_FLOW[currentIndex + 1];
      // Skip "Cancelled" — bukan langkah maju dalam alur normal
      if (next === "Cancelled") {
        const afterCancelled = STATUS_FLOW[currentIndex + 2];
        return afterCancelled ? [afterCancelled] : [];
      }
      return [next];
    }
    return [];
  };
  const nextStatusOptions = getNextStatusOptions();
  // nextStatus tetap ada untuk kompatibilitas logika lama (Close, QC, Invoice, dll)
  const nextStatus = nextStatusOptions.length > 0 ? nextStatusOptions[0] : null;

  const IN_REPAIR_STATUSES = [
    "Perbaikan",
    "Sedang Dikerjakan",
    "sedang_dikerjakan",
    "Dalam Pengerjaan",
  ];
  const isInRepairStatus = (status?: string | null) =>
    Boolean(status && IN_REPAIR_STATUSES.includes(status));
  const isReadyForPickupStatus = (status?: string | null) =>
    Boolean(status && ["Siap diAmbil", "Siap Diambil", "siap_diambil"].includes(status));

  const isOwner = hasRole("owner");
  const isFinance = hasRole("finance");
  const isAdminOrOwner = hasRole("admin") || isOwner;
  const isFinanceOrOwner = isFinance || isOwner;
  const isFinanceOrAdmin = isFinance || isAdminOrOwner;
  const isNonTechStaff = !isTechnician && (hasRole("admin") || isFinance || isOwner);
  // STRICT RBAC MATRIX:
  // - Admin, Finance, Owner BOLEH membatalkan (Cancel) tiket baik sudah ada maupun belum ada teknisi (selama belum Close/Cancelled)
  // - Role Teknisi TIDAK memiliki akses Cancel tiket (hanya alur linear teknis)
  const canCancelOrder = isNonTechStaff && !["Close", "Cancelled"].includes(order.status);
  // - Owner memiliki wewenang Full Override ke status mana saja (termasuk Cancel) jika teknisi sudah ditugaskan
  const canOwnerFullOverride = isOwner && Boolean(order.assigned_technician) && order.status !== "Cancelled";
  const canEdit = !isTechnician && order.status !== "Close";
  const isLinkedCustomer = order?.unit_checks?._is_linked_customer === true;
  // STRICT RBAC: HANYA role Teknisi (yang memegang tiket) yang dapat memperbarui progres pengerjaan linear, status teknis, & catatan teknis
  const canEditTechnicalProgress = isTechnician && isMyTicket;
  // STRICT RBAC: Konversi ke Nota & Close tiket hanya boleh Finance & Owner (bukan Admin/Teknisi)
  const canCloseTicket = isFinanceOrOwner;
  const canUpdateStatus = canEditTechnicalProgress;
  // Teknisi hanya bisa update sampai "Siap diAmbil" (tidak bisa Close)
  const techMaxStatus = "Siap diAmbil";
  const isTechStatusBlocked = (targetStatus: string) =>
    isTechnician && activeStatusFlow.indexOf(targetStatus) > activeStatusFlow.indexOf(techMaxStatus);
  const canManageInvoice = true;
  const canReactivate = isOwner && order.status === "Cancelled";
  const unitChecks = (order.unit_checks || {}) as Record<string, boolean>;
  const pendingQuotationLock = getTicketPendingQuotation(order, ticketQuotations);
  const approvedQuotationBadge = getTicketApprovedQuotation(order, ticketQuotations);
  const latestTicketQuotation = (() => {
    const cached = (order.unit_checks as any)?._latest_quotation || null;
    if (Array.isArray(ticketQuotations) && ticketQuotations.length > 0) {
      const preferred =
        ticketQuotations.find((q) => !q.is_invoiced && (q.status === "sent" || q.status === "draft")) ||
        ticketQuotations[0];
      return {
        ...cached,
        ...preferred,
        status:
          preferred.is_converted || preferred.is_invoiced || preferred.status === "invoiced"
            ? "invoiced"
            : preferred.status,
      };
    }
    return cached;
  })();

  const handleDismissAccAnnouncement = async (scrollToStatusActions: boolean) => {
    setAccAnnouncementOpen(false);
    if (!order?.id) return;
    const prevChecks = (order.unit_checks || {}) as Record<string, any>;
    setOrder((prev: any) =>
      prev
        ? {
            ...prev,
            show_acc_popup: false,
            unit_checks: { ...prevChecks, _show_acc_popup: false },
          }
        : prev
    );
    await financeService.dismissTicketAccPopup(order.id, prevChecks);
    if (scrollToStatusActions) {
      setStatusActionsHighlight(true);
      window.setTimeout(() => setStatusActionsHighlight(false), 3200);
      statusActionsRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const openQuotationLockPopup = (quoteNum?: string, quoteId?: string) => {
    setLockedQuoteInfo({
      id: quoteId ?? pendingQuotationLock?.id,
      quotation_number: quoteNum || pendingQuotationLock?.quotation_number || "ZS/OFF-SVC",
    });
    setOwnerSelectValue("");
    setStatusDialogOpen(false);
    setCancelDialogOpen(false);
    setOwnerRollbackOpen(false);
    setQcDialogOpen(false);
    setInvoiceOpen(false);
    setRollbackToPerbaikanOpen(false);
    setQuotationLockModalOpen(true);
  };

  const triggerQuotationLockIfNeeded = (): boolean => {
    if (!pendingQuotationLock) return false;
    openQuotationLockPopup(pendingQuotationLock.quotation_number, pendingQuotationLock.id);
    return true;
  };

  const handleSupabaseStatusError = (err: any, fallbackPrefix = "Gagal update status"): boolean => {
    const lockErr = parseQuotationLockError(err);
    if (lockErr) {
      openQuotationLockPopup(lockErr.quotationNumber, pendingQuotationLock?.id);
      return true;
    }
    toast.error(`${fallbackPrefix}: ${err?.message || "Terjadi kesalahan"}`);
    return false;
  };

  // Owner regressive rollback: valid targets based on the active status flow for this service type.
  // "Cancelled" dikecualikan dari sini karena cancel dilakukan via tombol Cancel tersendiri,
  // bukan melalui dynamic status selector. "Diterima" juga dikecualikan karena sudah ada
  // tombol Reaktivasi khusus untuk kembali ke Diterima dari Cancelled.
  const ownerRollbackTargets =
    isOwner && currentIndex > 0 && order.status !== "Cancelled"
      ? activeStatusFlow.filter((s) => s !== "Diterima" && s !== order.status && s !== "Cancelled")
      : [];

  // Does rollback target require technician reassignment?
  const rollbackNeedsReassign = ownerRollbackTarget === "Diagnosa";

  const handleStartUnitRepair = async () => {
    if (!order || !user) return;
    if (!assertTechnicianProgressAccess()) return;
    if (triggerQuotationLockIfNeeded()) return;

    setStartingRepair(true);
    try {
      const prevChecks = (order.unit_checks || {}) as Record<string, any>;
      const nextChecks = {
        ...prevChecks,
        _show_acc_popup: false,
        _repair_started_at: new Date().toISOString(),
      };

      const exitCustomerApprovalReset =
        order.status === "Menunggu Persetujuan Pelanggan"
          ? { update_delay_reason: null, updated_at: new Date().toISOString() }
          : {};

      const { error: updateErr } = await supabase
        .from("service_orders")
        .update({
          status: "Perbaikan" as any,
          show_acc_popup: false,
          unit_checks: nextChecks as any,
          ...exitCustomerApprovalReset,
        } as any)
        .eq("id", order.id);

      if (updateErr) {
        const { error: fallbackErr } = await supabase
          .from("service_orders")
          .update({
            status: "Perbaikan" as any,
            unit_checks: nextChecks as any,
          })
          .eq("id", order.id);

        if (fallbackErr) {
          handleSupabaseStatusError(fallbackErr);
          return;
        }
      }

      await insertServiceUpdate({
        order_id: order.id,
        status: "Perbaikan" as any,
        description:
          "[MULAI PENGERJAAN] Teknisi mulai mengerjakan fisik unit setelah persetujuan pelanggan (Dalam Pengerjaan).",
        updated_by: user.id,
      });

      setOrder((prev: any) =>
        prev
          ? {
              ...prev,
              status: "Perbaikan",
              show_acc_popup: false,
              unit_checks: nextChecks,
            }
          : prev
      );

      toast.success("Status diperbarui: Unit dalam pengerjaan teknisi.");
      await fetchData();
    } catch (err: any) {
      handleSupabaseStatusError(err);
    } finally {
      setStartingRepair(false);
    }
  };

  const handleCompleteUnitRepair = async () => {
    if (!order || !user) return;
    if (!assertTechnicianProgressAccess()) {
      setCompleteRepairConfirmOpen(false);
      return;
    }
    if (triggerQuotationLockIfNeeded()) {
      setCompleteRepairConfirmOpen(false);
      return;
    }

    setCompletingRepair(true);
    try {
      const currentChecks = (order.unit_checks || {}) as Record<string, any>;
      const existingItems = Array.isArray((order as any).invoice_items)
        ? ((order as any).invoice_items as InvoiceItem[])
        : [];

      let resolvedItems: InvoiceItem[] = existingItems.filter(
        (i) => i?.description && typeof i.amount === "number"
      );

      if (resolvedItems.length === 0) {
        const parts = (currentChecks._used_spareparts || []) as TicketSparepart[];
        const laborCost = Number(currentChecks._service_labor_cost ?? order.estimated_cost ?? 0);
        const actionNote = currentChecks._technician_action_note || "";

        parts
          .filter((p) => p.status !== "cancelled")
          .forEach((p) => {
            resolvedItems.push({
              description: `${p.product_name}${p.quantity > 1 ? ` (x${p.quantity})` : ""}`,
              amount: p.selling_price * p.quantity,
            });
          });

        if (laborCost > 0 || actionNote) {
          resolvedItems.push({
            description: actionNote ? `Jasa: ${actionNote}` : "Biaya Jasa Servis",
            amount: laborCost,
          });
        } else if (resolvedItems.length === 0) {
          resolvedItems.push({
            description: "Biaya Jasa Servis",
            amount: 0,
          });
        }
      }

      const resolvedTotal = resolvedItems.reduce((sum, item) => sum + Number(item.amount || 0), 0);
      const nextChecks = {
        ...currentChecks,
        _ready_at: new Date().toISOString(),
      };

      const { error: updateErr } = await supabase
        .from("service_orders")
        .update({
          status: "Siap diAmbil" as any,
          invoice_items: resolvedItems as any,
          final_cost:
            typeof order.final_cost === "number" && order.final_cost > 0
              ? order.final_cost
              : resolvedTotal,
          unit_checks: nextChecks as any,
        } as any)
        .eq("id", order.id);

      if (updateErr) {
        handleSupabaseStatusError(updateErr, "Gagal memperbarui status");
        return;
      }

      await insertServiceUpdate({
        order_id: order.id,
        status: "Siap diAmbil" as any,
        description:
          "[SELESAI DIKERJAKAN] Unit selesai diperbaiki dan lolos pengecekan. Status diperbarui menjadi Siap Diambil.",
        updated_by: user.id,
      });

      setOrder((prev: any) =>
        prev
          ? {
              ...prev,
              status: "Siap diAmbil",
              invoice_items: resolvedItems,
              final_cost:
                typeof prev.final_cost === "number" && prev.final_cost > 0
                  ? prev.final_cost
                  : resolvedTotal,
              unit_checks: nextChecks,
            }
          : prev
      );

      setCompleteRepairConfirmOpen(false);
      toast.success("Status diperbarui: Unit selesai dikerjakan dan siap diambil.");
      await fetchData();
    } catch (err: any) {
      handleSupabaseStatusError(err, "Gagal memperbarui status");
    } finally {
      setCompletingRepair(false);
    }
  };

  const handleNextStatus = (targetStatus?: string) => {
    const ns = targetStatus || nextStatus;
    if (!ns) return;

    if (ns === "Close") {
      if (!canCloseTicket) {
        toast.error(
          "Akses Ditolak: Hanya role Finance atau Owner yang diizinkan menutup (Close) tiket servis."
        );
        return;
      }
    } else if (!assertTechnicianProgressAccess()) {
      return;
    }

    if (triggerQuotationLockIfNeeded()) return;

    // VALIDATION: Block Admin/Owner from Diterima -> Diagnosa
    if (order.status === "Diterima" && ns === "Diagnosa") {
      if (isAdminOrOwner) {
        const roleName = hasRole("owner") ? "Owner" : "Admin";
        toast.error(`Role ${roleName} tidak dapat melakukan aksi ini.`);
        return;
      }
    }

    if (ns === "Selesai") {
      const initialChecks: Record<string, boolean> = {};
      QC_COMPONENTS.forEach((c) => {
        if (order.unit_checks && `qc_${c}` in order.unit_checks) {
          initialChecks[c] = Boolean((order.unit_checks as any)[`qc_${c}`]);
        } else {
          initialChecks[c] = true;
        }
      });
      setQcChecks(initialChecks);
      setQcNote((order.unit_checks as any)?.qc_note_text || "");
      setQcDialogOpen(true);
      return;
    }
    if (ns === "Siap diAmbil") {
      const currentChecks = (order.unit_checks || {}) as Record<string, any>;
      const parts = (currentChecks._used_spareparts || []) as TicketSparepart[];
      const laborCost = Number(currentChecks._service_labor_cost ?? order.estimated_cost ?? 0);
      const actionNote = currentChecks._technician_action_note || "";

      // Auto-fill invoice items dari sparepart aktif (kecuali yang dibatalkan) & estimasi jasa
      const items: InvoiceItem[] = [];

      parts
        .filter((p) => p.status !== "cancelled")
        .forEach((p) => {
          items.push({
            description: `${p.product_name}${p.quantity > 1 ? ` (x${p.quantity})` : ""}`,
            amount: p.selling_price * p.quantity,
          });
        });

      if (laborCost > 0 || actionNote) {
        items.push({
          description: actionNote ? `Jasa: ${actionNote}` : "Biaya Jasa Servis",
          amount: laborCost,
        });
      } else if (items.length === 0) {
        items.push({
          description: "Biaya Jasa Servis",
          amount: 0,
        });
      }

      setInvoiceItems(items);

      // Pre-fill masa garansi (default 30 hari atau yang sudah ada)
      const prevDur = typeof (order as any).warranty_duration === "number"
        ? (order as any).warranty_duration
        : (currentChecks._warranty_duration ?? 30);

      setWarrantyDuration(prevDur);
      setWarrantyPreset([0, 7, 14, 30, 90].includes(prevDur) ? String(prevDur) : "kustom");
      setWarrantyUnit("hari");
      setWarrantyNotes((order as any).warranty_notes || currentChecks._warranty_notes || "");
      setInvoiceOpen(true);
      return;
    }
    if (order.status === "Siap diAmbil" && ns === "Close") {
      if (isAdminOrOwner) {
        setPendingStatus("Close");
        setWarrantyDuration(null);
        setWarrantyUnit("hari");
        setWarrantyNotes("");
        setStatusNote("");
        setStatusDialogOpen(true);
      } else {
        handleDirectCloseNoWarranty();
      }
      return;
    }
    if (order?.status === "Diagnosa" && TARGET_POST_DIAGNOSIS_STATUSES.includes(ns)) {
      if (!validatePostDiagnosisEstimation(ns)) return;
    }
    if (ns === "Menunggu Persetujuan Pelanggan") {
      if (!validateEstimateForApproval()) return;
      setInternalDiagNote("");
      setPendingStatus(ns);
      setStatusDialogOpen(true);
      return;
    }
    setPendingStatus(ns);
    setStatusDialogOpen(true);
  };

  // Open confirmation modal for "Menunggu Persetujuan Pelanggan" status
  const openConfirmationModal = () => {
    const diagUpdate = [...updates].reverse().find((u) => u.status === "Menunggu Persetujuan Pelanggan" && u.description);
    setConfirmDiagnosisData(diagUpdate?.description || techActionNote || "Tidak ada data diagnosa");
    const activeParts = ticketSpareparts.filter((p) => p.status !== "cancelled");
    if (activeParts.length > 0) {
      setConfirmSpareParts(
        activeParts.map((p) => `${p.product_name} (x${p.quantity})`).join(", ")
      );
    } else if (isPureService) {
      setConfirmSpareParts("Jasa Murni (Tanpa Sparepart)");
    } else {
      setConfirmSpareParts("");
    }
    const partsTotal = activeParts.reduce(
      (sum, p) => sum + p.selling_price * p.quantity,
      0
    );
    setConfirmEstCost(partsTotal + (Number(techLaborCost) || 0));
    setConfirmDuration("");
    setConfirmationOpen(true);
  };

  const submitConfirmation = async () => {
    if (!confirmSpareParts.trim()) {
      toast.error("Rincian spare part wajib diisi!");
      return;
    }
    if (confirmEstCost <= 0) {
      toast.error("Estimasi biaya harus lebih dari 0!");
      return;
    }
    if (!confirmDuration.trim()) {
      toast.error("Durasi pengerjaan wajib diisi!");
      return;
    }

    const confirmDesc = `[KONFIRMASI] Spare Part: ${confirmSpareParts.trim()} | Estimasi Biaya: Rp ${confirmEstCost.toLocaleString("id-ID")} | Durasi: ${confirmDuration.trim()}`;

    // Save estimated cost WITHOUT changing status
    await supabase
      .from("service_orders")
      .update({
        estimated_cost: confirmEstCost,
      })
      .eq("id", order.id);

    // Log confirmation as note on current status (no status change)
    await insertServiceUpdate({
      order_id: order.id,
      status: order.status as any,
      description: confirmDesc,
      updated_by: user!.id,
    });

      const cleanPhone = order.customer_phone.replace(/\D/g, "");
      const waPhone = cleanPhone.startsWith("0") ? "62" + cleanPhone.slice(1) : cleanPhone;
      void waPhone;

      const approvalToken = await financeService.ensureTicketApprovalToken(order);
      setOrder((prev: any) =>
        prev
          ? {
              ...prev,
              approval_token: approvalToken,
              approval_status: "pending",
            }
          : prev
      );

      const rawMsg = financeService.buildCustomerApprovalWhatsAppMessage(
        order,
        approvalToken,
        {
          totalCost: confirmEstCost,
          actionNote:
            techActionNote.trim() ||
            confirmDiagnosisData ||
            `Sparepart: ${confirmSpareParts.trim()} (Estimasi durasi: ${confirmDuration.trim()})`,
        }
      );

      toast.success("Rincian konfirmasi & link token verifikasi disimpan! Membuka WhatsApp.");
      setConfirmationOpen(false);
      fetchData();

      // Open WhatsApp directly (openDirectWhatsApp handles URI encoding)
      openDirectWhatsApp(order.customer_phone, rawMsg);
    };

  const handleSendCustomerApprovalWA = async () => {
    if (!order) return;
    try {
      const token = await financeService.ensureTicketApprovalToken(order);
      setOrder((prev: any) =>
        prev
          ? {
              ...prev,
              approval_token: token,
              approval_status: "pending",
            }
          : prev
      );
      const partsTotal = ticketSpareparts
        .filter((p) => p.status !== "cancelled")
        .reduce((sum, p) => sum + p.selling_price * p.quantity, 0);
      const totalEstimate = partsTotal + (Number(techLaborCost) || 0);
      const msg = financeService.buildCustomerApprovalWhatsAppMessage(order, token, {
        totalCost: totalEstimate > 0 ? totalEstimate : undefined,
        actionNote: techActionNote.trim() || undefined,
      });
      toast.success("Membuka WhatsApp dengan tautan verifikasi pelanggan resmi!");
      openDirectWhatsApp(order.customer_phone, msg);
    } catch (err: any) {
      toast.error(err?.message || "Gagal menyiapkan link konfirmasi WhatsApp");
    }
  };

  const handleCopyApprovalLink = async () => {
    if (!order) return;
    try {
      const token = await financeService.ensureTicketApprovalToken(order);
      setOrder((prev: any) =>
        prev
          ? {
              ...prev,
              approval_token: token,
              approval_status: "pending",
            }
          : prev
      );
      const link = `${window.location.origin}/track/${order.ticket_number}?token=${encodeURIComponent(
        token
      )}`;
      await navigator.clipboard.writeText(link);
      toast.success("Tautan konfirmasi pelanggan berhasil disalin!");
    } catch {
      toast.error("Gagal menyalin tautan konfirmasi");
    }
  };

  const handleDirectCloseNoWarranty = async () => {
    if (!canCloseTicket) {
      toast.error(
        "Akses Ditolak: Hanya role Finance atau Owner yang diizinkan menutup (Close) tiket servis."
      );
      return;
    }
    if (triggerQuotationLockIfNeeded()) return;
    const { error } = await supabase
      .from("service_orders")
      .update({ status: "Close" as any })
      .eq("id", order.id);
    if (error) {
      handleSupabaseStatusError(error, "Gagal menutup tiket");
      return;
    }
    await insertServiceUpdate({
      order_id: order.id,
      status: "Close" as any,
      description: "Unit telah diambil oleh pelanggan",
      updated_by: user!.id,
    });
    toast.success("Status diupdate ke Close");
    fetchData();
  };

  // All roles (except Owner) rollback: Siap diAmbil → Perbaikan (mandatory note)
  const rollbackSiapToPerbaikan = async () => {
    if (!assertTechnicianProgressAccess()) return;
    if (triggerQuotationLockIfNeeded()) return;
    if (!rollbackNote.trim()) {
      toast.error("Catatan alasan perbaikan ulang wajib diisi!");
      return;
    }
    const { error } = await supabase
      .from("service_orders")
      .update({
        status: "Perbaikan" as any,
        unit_checks: {} as any,
        invoice_items: null,
        final_cost: null,
      })
      .eq("id", order.id);
    if (error) {
      handleSupabaseStatusError(error, "Gagal rollback status");
      return;
    }
    await insertServiceUpdate({
      order_id: order.id,
      status: "Perbaikan" as any,
      description: `[ROLLBACK] Dikembalikan ke Perbaikan: ${rollbackNote.trim()}`,
      updated_by: user!.id,
    });
    toast.success("Status dikembalikan ke Perbaikan");
    setRollbackToPerbaikanOpen(false);
    setRollbackNote("");
    fetchData();
  };

  const confirmOwnerRollback = async () => {
    if (!isOwner || !order?.assigned_technician) {
      toast.error(
        "Akses Ditolak: Full status override hanya diizinkan untuk role Owner saat teknisi sudah ditugaskan."
      );
      setOwnerRollbackOpen(false);
      return;
    }
    if (triggerQuotationLockIfNeeded()) return;
    if (!ownerRollbackTarget) return;
    if (
      order.status === "Diagnosa" &&
      TARGET_POST_DIAGNOSIS_STATUSES.includes(ownerRollbackTarget) &&
      !validatePostDiagnosisEstimation(ownerRollbackTarget)
    ) {
      setOwnerRollbackOpen(false);
      setOwnerSelectValue("");
      return;
    }
    if (!ownerRollbackNote.trim()) {
      toast.error(
        ownerRollbackTarget === "Cancelled"
          ? "Alasan pembatalan wajib diisi!"
          : "Catatan perubahan status wajib diisi!"
      );
      return;
    }
    if (rollbackNeedsReassign && !reassignTechId) {
      toast.error("Pilih teknisi untuk penugasan ulang!");
      return;
    }

    if (ownerRollbackTarget === "Cancelled") {
      const { error: cancelErr } = await supabase
        .from("service_orders")
        .update({ status: "Cancelled" as any })
        .eq("id", order.id);

      if (cancelErr) {
        handleSupabaseStatusError(cancelErr, "Gagal membatalkan tiket");
        return;
      }

      try {
        await financeService.restoreCancelledTicketSpareparts(order);
      } catch (err) {
        console.warn("Gagal mengembalikan stok sparepart pembatalan:", err);
      }

      await insertServiceUpdate({
        order_id: order.id,
        status: "Cancelled" as any,
        description: `[OVERRIDE CANCEL oleh Owner] ${ownerRollbackNote.trim()}`,
        cancel_type: "Cancel by Zona Service",
        updated_by: user!.id,
      });

      toast.success("Tiket dibatalkan (Cancel) & stok sparepart (jika ada) telah dikembalikan.");
      setOwnerRollbackOpen(false);
      setOwnerRollbackNote("");
      setOwnerRollbackTarget("");
      setOwnerSelectValue("");
      fetchData();
      return;
    }

    const targetIndex = activeStatusFlow.indexOf(ownerRollbackTarget);
    const isForward = targetIndex > currentIndex;

    const updateData: any = { status: ownerRollbackTarget as any };

    // Only clear downstream QC / invoice fields on backward transitions
    if (!isForward) {
      if (targetIndex < activeStatusFlow.indexOf("Selesai")) {
        const existingChecks = { ...((order.unit_checks as Record<string, any>) || {}) };
        for (const k of Object.keys(existingChecks)) {
          if (k.startsWith("qc_")) delete existingChecks[k];
        }
        updateData.unit_checks = existingChecks as any;
      }
      if (targetIndex < activeStatusFlow.indexOf("Siap diAmbil")) {
        updateData.invoice_items = null;
        updateData.final_cost = null;
      }
    }
    if (rollbackNeedsReassign && reassignTechId) {
      updateData.assigned_technician = reassignTechId;
    }

    const { error: ownerUpdateErr } = await supabase
      .from("service_orders")
      .update(updateData)
      .eq("id", order.id);
    if (ownerUpdateErr) {
      handleSupabaseStatusError(ownerUpdateErr);
      return;
    }
    await insertServiceUpdate({
      order_id: order.id,
      status: ownerRollbackTarget as any,
      description: `[${isForward ? "OVERRIDE" : "ROLLBACK"} oleh Owner] ${
        isForward ? "Diubah" : "Dikembalikan"
      } dari ${order.status} ke ${ownerRollbackTarget}: ${ownerRollbackNote.trim()}${
        reassignTechId && reassignTechId !== order.assigned_technician ? " | Teknisi diubah" : ""
      }`,
      updated_by: user!.id,
    });

    toast.success(`Status diubah ke ${ownerRollbackTarget}`);
    setOwnerRollbackOpen(false);
    setOwnerRollbackNote("");
    setOwnerRollbackTarget("");
    setOwnerSelectValue("");
    setReassignTechId("");
    fetchData();
  };

  const confirmQcAndComplete = async () => {
    if (!assertTechnicianProgressAccess()) return;
    if (triggerQuotationLockIfNeeded()) return;
    if (!qcNote.trim()) {
      toast.error("Keterangan QC wajib diisi!");
      return;
    }
    const newUnitChecks = { ...(order.unit_checks as Record<string, boolean> || {}) };
    for (const [k, v] of Object.entries(qcChecks)) {
      newUnitChecks[`qc_${k}`] = v;
    }
    if (qcNote.trim()) {
      (newUnitChecks as any)["qc_note_text"] = qcNote.trim();
    }

    const { error: qcUpdateErr } = await supabase
      .from("service_orders")
      .update({
        unit_checks: newUnitChecks as any,
        status: "Selesai" as any,
      })
      .eq("id", order.id);
    if (qcUpdateErr) {
      handleSupabaseStatusError(qcUpdateErr);
      return;
    }

    const failedComponents = Object.entries(qcChecks)
      .filter(([, ok]) => !ok)
      .map(([k]) => k);
    const qcSummary =
      failedComponents.length > 0
        ? `[QC] Komponen tidak berfungsi: ${failedComponents.join(", ")}. ${qcNote}`
        : `[QC] Semua komponen berfungsi baik. ${qcNote}`;

    await insertServiceUpdate({
      order_id: order.id,
      status: "Selesai" as any,
      description: qcSummary,
      updated_by: user!.id,
    });

    toast.success("QC selesai, status diupdate ke Selesai");
    setQcDialogOpen(false);
    fetchData();
  };

  const isClosingStatus = pendingStatus === "Close";
  const isDiagnosaToKonfirmasi = order.status === "Diagnosa" && pendingStatus === "Menunggu Persetujuan Pelanggan";

  const confirmStatusUpdate = async () => {
    if (pendingStatus === "Close") {
      if (!canCloseTicket) {
        toast.error(
          "Akses Ditolak: Hanya role Finance atau Owner yang diizinkan menutup (Close) tiket servis."
        );
        setStatusDialogOpen(false);
        return;
      }
    } else if (!assertTechnicianProgressAccess()) {
      setStatusDialogOpen(false);
      return;
    }
    if (triggerQuotationLockIfNeeded()) return;
    if (order.status === "Diterima" && pendingStatus === "Diagnosa") {
      if (isAdminOrOwner) {
        const roleName = hasRole("owner") ? "Owner" : "Admin";
        toast.error(`Role ${roleName} tidak dapat melakukan aksi ini.`);
        setStatusDialogOpen(false);
        return;
      }
    }

    if (
      order.status === "Diagnosa" &&
      pendingStatus &&
      TARGET_POST_DIAGNOSIS_STATUSES.includes(pendingStatus) &&
      !validatePostDiagnosisEstimation(pendingStatus)
    ) {
      setStatusDialogOpen(false);
      return;
    }

    if (pendingStatus === "Menunggu Persetujuan Pelanggan") {
      if (!validateEstimateForApproval()) return;

      const activeParts = ticketSpareparts.filter((p) => p.status !== "cancelled");
      const partsTotal = activeParts.reduce(
        (sum, p) => sum + p.selling_price * p.quantity,
        0
      );
      const laborVal = Number(techLaborCost || 0);
      const totalEstimate = partsTotal + laborVal;
      const partsSummaryText =
        activeParts.length > 0
          ? activeParts
              .map(
                (p) =>
                  `${p.product_name} (${p.quantity}x @ Rp ${p.selling_price.toLocaleString("id-ID")})`
              )
              .join(", ")
          : estimationCategory === "jasa_murni" || isPureService
            ? "Jasa Murni (Tanpa Sparepart)"
            : "Belum dipilih";
      const actionPartText = techActionNote.trim()
        ? ` | Tindakan: ${techActionNote.trim()}`
        : "";
      const autoPublicEstimateDescription = `[ESTIMASI BIAYA] Sparepart: ${partsSummaryText} | Biaya Jasa: Rp ${laborVal.toLocaleString("id-ID")} | Total Estimasi: Rp ${totalEstimate.toLocaleString("id-ID")}${actionPartText}`;

      // Sinkronkan estimasi jasa & flag jasa murni ke database sebelum ubah status
      try {
        const syncedChecks = await financeService.saveTicketServiceAction(
          order,
          techActionNote,
          techLaborCost,
          estimationCategory === "jasa_murni" && activeParts.length === 0
        );
        order.unit_checks = syncedChecks;
      } catch (err: any) {
        toast.error(err.message || "Gagal menyimpan estimasi biaya jasa");
        return;
      }

      // Upload diagnosis photos if any (when transitioning from Diagnosa)
      if (isDiagnosaToKonfirmasi && diagnosisPhotos.length > 0) {
        setUploadingDiagPhotos(true);
        try {
          for (const file of diagnosisPhotos) {
            const ext = file.name.split(".").pop() || "jpg";
            const filePath = `${resolvedId}/diagnosa-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
            const { error: uploadError } = await supabase.storage.from("unit-photos").upload(filePath, file);
            if (uploadError) {
              toast.error(`Gagal upload foto: ${uploadError.message}`);
              continue;
            }
            const { data: urlData } = supabase.storage.from("unit-photos").getPublicUrl(filePath);
            await supabase.from("service_photos").insert({
              order_id: resolvedId!,
              photo_url: urlData.publicUrl,
              label: "Bukti Diagnosa",
            });
          }
        } finally {
          setUploadingDiagPhotos(false);
        }
      }

      const freshToken = financeService.generateApprovalTokenString();
      const nowTokenIso = new Date().toISOString();
      let { error: updateError } = await supabase
        .from("service_orders")
        .update({
          status: pendingStatus as any,
          approval_token: freshToken,
          approval_token_created_at: nowTokenIso,
          approval_status: "pending",
          approval_decided_at: null,
        } as any)
        .eq("id", order.id);

      if (updateError && /approval_token|approval_status/i.test(updateError.message || "")) {
        const retryUpdate = await supabase
          .from("service_orders")
          .update({ status: pendingStatus as any })
          .eq("id", order.id);
        updateError = retryUpdate.error;
      }

      if (updateError) {
        handleSupabaseStatusError(updateError);
        return;
      }

      await insertServiceUpdate({
        order_id: order.id,
        status: pendingStatus as any,
        description: autoPublicEstimateDescription,
        updated_by: user!.id,
      });

      if (internalDiagNote.trim()) {
        await supabase.from("internal_notes").insert({
          order_id: order.id,
          user_id: user!.id,
          content: `[Diagnosa Internal] ${internalDiagNote.trim()}`,
          is_read_by: [user!.id],
        } as any);
      }

      toast.success(`Status diupdate ke ${pendingStatus}`);
      setStatusDialogOpen(false);
      setInternalDiagNote("");
      setDiagnosisPhotos([]);
      clearDrafts();
      fetchData();
      fetchNotes();
      return;
    }

    if (isClosingStatus) {
      if (warrantyDuration === null) {
        toast.error("Durasi garansi wajib diisi (isi 0 jika tidak ada garansi)");
        return;
      }
      const updateData: any = { status: pendingStatus as any };
      const expiryDate = new Date();
      if (warrantyDuration > 0) {
        if (warrantyUnit === "bulan") expiryDate.setMonth(expiryDate.getMonth() + warrantyDuration);
        else expiryDate.setDate(expiryDate.getDate() + warrantyDuration);
      }
      updateData.warranty_duration = warrantyDuration;
      updateData.warranty_unit = warrantyUnit;
      updateData.warranty_notes = warrantyNotes || null;
      updateData.warranty_expiry = expiryDate.toISOString();
      const { error: updateError } = await supabase.from("service_orders").update(updateData).eq("id", order.id);
      if (updateError) {
        handleSupabaseStatusError(updateError, "Gagal update status (Close)");
        return;
      }
      await insertServiceUpdate({
        order_id: order.id,
        status: pendingStatus as any,
        description: statusNote.trim() || "Unit telah diambil oleh pelanggan",
        updated_by: user!.id,
      });
      toast.success(`Status diupdate ke ${pendingStatus}`);
      setStatusDialogOpen(false);
      setStatusNote("");
      setWarrantyDuration(null);
      setWarrantyPreset("manual");
      setWarrantyUnit("hari");
      setWarrantyNotes("");
      clearDrafts();
      fetchData();
      return;
    }

    // Normal status update
    if (!statusNote.trim()) {
      toast.error("Keterangan wajib diisi!");
      return;
    }

    if (
      pendingStatus === "Menunggu Persetujuan Pelanggan" ||
      (order.status === "Diagnosa" &&
        pendingStatus &&
        TARGET_POST_DIAGNOSIS_STATUSES.includes(pendingStatus))
    ) {
      const activePartsCount = ticketSpareparts.filter((p) => p.status !== "cancelled").length;
      try {
        const syncedChecks = await financeService.saveTicketServiceAction(
          order,
          techActionNote,
          techLaborCost,
          estimationCategory === "jasa_murni" && activePartsCount === 0
        );
        order.unit_checks = syncedChecks;
      } catch (err: any) {
        toast.error(err.message || "Gagal menyimpan estimasi biaya jasa");
        return;
      }
    }

    const exitCustomerApprovalReset =
      order.status === "Menunggu Persetujuan Pelanggan"
        ? { update_delay_reason: null, updated_at: new Date().toISOString() }
        : {};

    const { error: updateError } = await supabase
      .from("service_orders")
      .update({ status: pendingStatus as any, ...exitCustomerApprovalReset } as any)
      .eq("id", order.id);

    if (updateError) {
      handleSupabaseStatusError(updateError);
      return;
    }

    await insertServiceUpdate({
      order_id: order.id,
      status: pendingStatus as any,
      description: statusNote.trim(),
      updated_by: user!.id,
    });

    toast.success(`Status diupdate ke ${pendingStatus}`);
    setStatusDialogOpen(false);
    setStatusNote("");
    clearDrafts();
    fetchData();
  };

  const confirmCancel = async () => {
    if (!canCancelOrder) {
      toast.error(
        "Akses Ditolak: Hanya role Admin, Finance, atau Owner yang diizinkan membatalkan tiket servis."
      );
      setCancelDialogOpen(false);
      return;
    }
    if (triggerQuotationLockIfNeeded()) return;
    if (!cancelReason.trim()) {
      toast.error("Alasan pembatalan wajib diisi!");
      return;
    }

    const exitCustomerApprovalReset =
      order.status === "Menunggu Persetujuan Pelanggan"
        ? { update_delay_reason: null, updated_at: new Date().toISOString() }
        : {};

    const { error: cancelErr } = await supabase
      .from("service_orders")
      .update({ status: "Cancelled", ...exitCustomerApprovalReset } as any)
      .eq("id", order.id);

    if (cancelErr) {
      handleSupabaseStatusError(cancelErr, "Gagal membatalkan tiket");
      return;
    }

    // Kembalikan stok sparepart ke inventaris jika sempat terpotong di tiket
    try {
      await financeService.restoreCancelledTicketSpareparts(order);
    } catch (err) {
      console.warn("Gagal mengembalikan stok sparepart pembatalan:", err);
    }

    await insertServiceUpdate({
      order_id: order.id,
      status: "Cancelled" as any,
      description: cancelReason.trim(),
      cancel_type: cancelType,
      updated_by: user!.id,
    });
    toast.success("Pesanan dibatalkan & stok sparepart (jika ada) telah dikembalikan");
    setCancelDialogOpen(false);
    setCancelReason("");
    fetchData();
  };

  const confirmReactivate = async () => {
    if (triggerQuotationLockIfNeeded()) return;
    if (!reactivateReason.trim()) {
      toast.error("Alasan reaktivasi wajib diisi!");
      return;
    }
    const { error: reactErr } = await supabase
      .from("service_orders")
      .update({ status: "Diterima" as any, assigned_technician: null })
      .eq("id", order.id);
    if (reactErr) {
      handleSupabaseStatusError(reactErr, "Gagal mengaktifkan ulang tiket");
      return;
    }
    await insertServiceUpdate({
      order_id: order.id,
      status: "Diterima" as any,
      description: `[REAKTIVASI oleh Owner] ${reactivateReason}`,
      updated_by: user!.id,
    });
    toast.success("Tiket berhasil diaktifkan kembali ke status Diterima");
    setReactivateOpen(false);
    setReactivateReason("");
    fetchData();
  };

  // Close setelah Cancel: Owner menandai bahwa unit dari tiket yang dibatalkan
  // sudah diambil kembali oleh pelanggan → status Close (unit tidak ada lagi di toko)
  const handleCancelledToClose = async () => {
    if (!canCloseTicket) {
      toast.error(
        "Akses Ditolak: Hanya role Finance atau Owner yang diizinkan menutup (Close) tiket servis."
      );
      return;
    }
    if (triggerQuotationLockIfNeeded()) return;
    const { error: closeErr } = await supabase
      .from("service_orders")
      .update({ status: "Close" as any })
      .eq("id", order.id);
    if (closeErr) {
      handleSupabaseStatusError(closeErr, "Gagal menutup tiket");
      return;
    }
    await insertServiceUpdate({
      order_id: order.id,
      status: "Close" as any,
      description: "Unit dari tiket yang dibatalkan telah diambil kembali oleh pelanggan",
      updated_by: user!.id,
    });
    toast.success("Status diupdate ke Close — unit sudah tidak ada di toko");
    fetchData();
  };

  const saveInvoice = async () => {
    if (!assertTechnicianProgressAccess()) return;
    if (triggerQuotationLockIfNeeded()) return;
    const validItems = invoiceItems
      .filter((i) => i.description.trim() && i.amount !== null && Number.isFinite(i.amount) && i.amount >= 0)
      .map((i) => ({ description: i.description.trim(), amount: i.amount as number }));
    if (validItems.length === 0) {
      toast.error("Tambahkan minimal satu item biaya (isi 0 jika gratis)!");
      return;
    }
    const total = validItems.reduce((sum, i) => sum + i.amount, 0);

    const dur = warrantyDuration === null ? 0 : Math.max(0, warrantyDuration);

    const currentChecks = (order.unit_checks || {}) as Record<string, any>;
    const updatedChecks = {
      ...currentChecks,
      _warranty_duration: dur,
      _warranty_unit: "hari",
      _warranty_notes: warrantyNotes.trim() || null,
      _warranty_expiry: null, // PRD: belum mulai dihitung mundur sebelum nota dibuat Finance!
      _warranty_start_date: null,
      _ready_at: new Date().toISOString(),
    };

    const { error: invSaveErr } = await supabase
      .from("service_orders")
      .update({
        invoice_items: validItems as any,
        final_cost: total,
        status: "Siap diAmbil",
        warranty_duration: dur,
        warranty_unit: "hari",
        warranty_notes: warrantyNotes.trim() || null,
        warranty_expiry: null,
        unit_checks: updatedChecks as any,
      })
      .eq("id", order.id);
    if (invSaveErr) {
      handleSupabaseStatusError(invSaveErr, "Gagal menyimpan rincian servis");
      return;
    }

    await insertServiceUpdate({
      order_id: order.id,
      status: "Siap diAmbil" as any,
      description: `Rincian servis disimpan & unit Siap Diambil. Total: Rp ${total.toLocaleString("id-ID")} (Ketentuan Garansi: ${dur > 0 ? `${dur} Hari` : "Tanpa Garansi"}${warrantyNotes ? ` - ${warrantyNotes.trim()}` : ""})`,
      updated_by: user!.id,
    });

    toast.success("Rincian servis & ketentuan garansi disimpan. Status diupdate ke Siap Diambil.");
    setInvoiceOpen(false);
    fetchData();
  };

  const handleEdit = () => {
    setEditForm({
      service_type: order.service_type,
      customer_name: order.customer_name,
      customer_phone: order.customer_phone,
      customer_email: order.customer_email || "",
      device_type: order.device_type,
      device_brand: order.device_brand,
      device_model: order.device_model,
      device_password: order.device_password || "",
    });
    setEditOpen(true);
  };

  const saveEdit = async () => {
    if (order.status === "Close") {
      toast.error("Tiket yang berstatus Close tidak dapat di-edit!");
      return;
    }
    const editedInfo = `Di edit oleh ${profile?.full_name}, waktu ${new Date().toLocaleString("id-ID")}`;
    const updatePayload: any = {
      device_type: editForm.device_type,
      device_brand: editForm.device_brand,
      device_model: editForm.device_model,
      device_password: editForm.device_password || null,
      service_type: editForm.service_type,
      edited_by: editedInfo,
      edited_at: new Date().toISOString(),
    };

    if (!isLinkedCustomer) {
      // Manual customer: allow updating contact info directly on the ticket
      updatePayload.customer_name = editForm.customer_name;
      updatePayload.customer_phone = editForm.customer_phone;
      updatePayload.customer_email = editForm.customer_email || null;
    }

    await supabase
      .from("service_orders")
      .update(updatePayload)
      .eq("id", order.id);

    // Log perubahan data ke service_updates agar memicu notifikasi
    const changes: string[] = [];
    if (!isLinkedCustomer) {
      if (editForm.customer_name !== order.customer_name) changes.push("Nama Pelanggan");
      if (editForm.customer_phone !== order.customer_phone) changes.push("No. Telepon");
      if ((editForm.customer_email || "") !== (order.customer_email || "")) changes.push("Email");
    }
    if (editForm.device_brand !== order.device_brand) changes.push("Merek");
    if (editForm.device_model !== order.device_model) changes.push("Model");
    if (editForm.device_type !== order.device_type) changes.push("Jenis Perangkat");
    if (editForm.service_type !== order.service_type) changes.push("Tipe Servis");

    const changeSummary = changes.length > 0 ? changes.join(", ") : "Data tiket";
    await insertServiceUpdate({
      order_id: order.id,
      status: order.status as any,
      description: `[EDIT DATA] ${changeSummary} diperbarui oleh ${profile?.full_name || "Staff"}`,
      updated_by: user!.id,
    });

    toast.success("Data pesanan berhasil diperbarui");
    setEditOpen(false);
    fetchData();
  };


  const canReassign = isAdminOrOwner && !["Close", "Cancelled"].includes(order.status) && Boolean(order.assigned_technician);
  const canAssign = (isAdminOrOwner || isTechnician) && !["Close", "Cancelled"].includes(order.status) && !order.assigned_technician;

  const handleSelfAssign = async () => {
    if (!user || !order?.id) return;
    if (!isTechnician) {
      toast.error("Akses Ditolak: Hanya role Teknisi yang dapat mengambil pengerjaan tiket.");
      return;
    }
    setAssigningTech(true);
    try {
      const { error } = await supabase
        .from("service_orders")
        .update({ assigned_technician: user.id })
        .eq("id", order.id);
      if (error) throw error;

      await insertServiceUpdate({
        order_id: order.id,
        status: order.status as any,
        description: `[PENUGASAN TEKNISI] Tiket diambil dan dikerjakan oleh ${profile?.full_name || "Teknisi"}`,
        updated_by: user.id,
      });

      toast.success("Tiket berhasil diambil dan ditugaskan kepada Anda!");
      fetchData();
    } catch (err: any) {
      console.error("Failed to self-assign ticket", err);
      toast.error(err?.message || "Gagal mengambil tiket");
    } finally {
      setAssigningTech(false);
    }
  };

  const confirmAssignOrReassign = async () => {
    if (!selectedTechId) {
      toast.error("Pilih teknisi terlebih dahulu!");
      return;
    }
    if (!user || !order?.id) return;

    setAssigningTech(true);
    try {
      const targetTech = technicians.find((t) => t.id === selectedTechId);
      const targetName = targetTech ? `${targetTech.full_name}${targetTech.username ? ` (@${targetTech.username})` : ""}` : "Teknisi";
      const isReassignAction = Boolean(order.assigned_technician);

      const { error } = await supabase
        .from("service_orders")
        .update({ assigned_technician: selectedTechId })
        .eq("id", order.id);
      if (error) throw error;

      await insertServiceUpdate(
        {
          order_id: order.id,
          status: order.status as any,
          description: isReassignAction
            ? `[REASSIGN TEKNISI] Tiket dialihkan kepada ${targetName} oleh ${profile?.full_name || "Staff"}`
            : `[PENUGASAN TEKNISI] Tiket ditugaskan kepada ${targetName} oleh ${profile?.full_name || "Staff"}`,
          updated_by: user.id,
        },
        { skipPush: true }
      );

      // Send single deduplicated push notification for ticket assignment
      supabase.functions.invoke("notify-staff-update", {
        body: {
          order_id: order.id,
          status: order.status,
          action: "ticket_assigned",
          updated_by: user.id,
          assigned_to: selectedTechId,
        },
      }).catch((err) => console.error("Failed to notify assigned technician", err));

      toast.success(`Tiket berhasil ditugaskan kepada ${targetName}!`);
      setAssignDialogOpen(false);
      setSelectedTechId("");
      fetchData();
    } catch (err: any) {
      console.error("Failed to assign technician", err);
      toast.error(err?.message || "Gagal menugaskan teknisi");
    } finally {
      setAssigningTech(false);
    }
  };

  const sendWhatsApp = () => {
    const link = `${window.location.origin}/track/${order.ticket_number}`;
    const date = new Date(order.created_at).toLocaleDateString("id-ID");
    const unitName = [order.device_brand, order.device_model].filter(Boolean).join(" ") || order.device_type || "-";
    const msg = encodeURIComponent(
      `Halo *${order.customer_name}*, terima kasih telah mempercayakan perbaikan unit Anda di *Zona Service*. Berikut adalah rangkuman detail tiket penerimaan servis Anda:\n\n` +
      `🧾 *Nomor Tiket:* ${order.ticket_number}\n\n` +
      `📅 *Tanggal Masuk:* ${date}\n\n` +
      `🔧 *Tipe Servis:* ${order.service_type || "-"}\n\n` +
      `💻 *Unit:* ${unitName}\n\n` +
      `⚠️ *Kondisi Unit:* ${order.unit_condition || "-"}\n\n` +
      `🎒 *Kelengkapan:* ${order.unit_accessories || "-"}\n\n` +
      `📌 *Status Saat Ini:* ${order.status}\n\n` +
      `🔍 *Pantau Status Servis:*\n\n` +
      `Kakak bisa melacak proses pengerjaan secara real-time melalui link berikut:\n\n` +
      `👉 ${link}\n\n` +
      `Kami akan segera menginformasikan jika ada update atau pengecekan lebih lanjut. Terima kasih! 🙏`,
    );
    openDirectWhatsApp(order.customer_phone, msg);
  };

  const openNotepad = () => {
    setNotepadOpen(true);
    markNotesAsRead();
  };

  const saveDelayReason = async () => {
    if (!assertTechnicianProgressAccess()) return;
    if (order?.status === "Menunggu Persetujuan Pelanggan") {
      toast.info("Alasan keterlambatan tidak diperlukan saat status Menunggu Persetujuan Pelanggan.");
      return;
    }
    const reason = delayReason.trim();
    if (!reason) {
      toast.error("Alasan terlambat wajib diisi");
      return;
    }
    setSavingDelayReason(true);
    const { error } = await supabase
      .from("service_orders")
      .update({ update_delay_reason: reason } as any)
      .eq("id", order.id);
    if (!error) {
      await supabase.from("internal_notes").insert({
        order_id: order.id,
        user_id: user!.id,
        content: `[Alasan Terlambat Update] ${reason}`,
        is_read_by: [user!.id],
      } as any);

      await insertServiceUpdate({
        order_id: order.id,
        status: order.status as any,
        description: `[ALASAN TERLAMBAT] ${reason}`,
        updated_by: user!.id,
      });
    }
    setSavingDelayReason(false);
    if (error) {
      toast.error("Gagal menyimpan alasan");
      return;
    }
    toast.success("Alasan keterlambatan disimpan");
    fetchData();
    fetchNotes();
  };

  const getRoleBadgeColor = (role: string) => {
    switch (role) {
      case "owner":
        return "bg-primary text-primary-foreground";
      case "admin":
        return "bg-accent text-accent-foreground";
      case "technician":
        return "bg-muted text-muted-foreground";
      default:
        return "bg-muted text-muted-foreground";
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-3xl mx-auto space-y-4 print:max-w-none print:mx-0 print:p-4 print:mb-0 print:h-auto">
        {/* Print Layout - Only visible when printing */}
        <div className="hidden print:block text-black text-sm font-sans">
          {/* Header & QR Codes */}
          <div className="flex justify-between items-center mb-2">
            <div className="flex flex-col items-center gap-1 w-24">
              <QRCodeSVG value="https://wa.me/6285117081297" size={54} bgColor="#ffffff" fgColor="#000000" level="M" />
              <p className="text-[9px] font-medium mt-1 text-center leading-tight">WhatsApp Kami</p>
            </div>

            <div className="text-center flex-1 px-2">
              <h1 className="text-base font-bold uppercase mb-0.5">Formulir Tanda Terima Servis / Perbaikan</h1>
              <h2 className="text-sm font-bold">Zona Service Balikpapan</h2>
              <p className="text-[9px]">Jalan Karya Mukti II No 28 RT 26 | Telp/WA: +62 851-1708-1297 | Email: zonaservicebalikpapan@gmail.com</p>
            </div>

            <div className="flex flex-col items-center gap-1 w-24">
              <QRCodeSVG value={`${window.location.origin}/track/${order.ticket_number}`} size={54} bgColor="#ffffff" fgColor="#000000" level="M" />
              <p className="text-[9px] font-medium mt-1 text-center leading-tight">Lacak Tiket</p>
            </div>
          </div>

          {/* Informasi Pengguna */}
          <div className="mb-2">
            <h3 className="font-bold text-sm mb-1 border-b border-black pb-1">👤 INFORMASI PENGGUNA</h3>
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
                  <td className="border border-black p-1 font-bold bg-gray-100">Nomor Telepon/Ponsel</td>
                  <td className="border border-black p-1">{order.customer_phone}</td>
                </tr>

                <tr>
                  <td className="border border-black p-1 font-bold bg-gray-100">Email</td>
                  <td className="border border-black p-1">{order.customer_email || "-"}</td>
                </tr>
                <tr>
                  <td className="border border-black p-1 font-bold bg-gray-100">Tanggal Masuk / Waktu</td>
                  <td className="border border-black p-1">{new Date(order.created_at).toLocaleString("id-ID", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Informasi Produk */}
          <div className="mb-2">
            <h3 className="font-bold text-sm mb-1 border-b border-black pb-1">💻 INFORMASI PRODUK</h3>
            <table className="w-full text-[11px] border-collapse border border-black">
              <tbody>
                <tr>
                  <td className="border border-black p-1 font-bold w-1/3 bg-gray-100">Jenis Perangkat</td>
                  <td className="border border-black p-1">{order.device_type} {order.device_type_other ? `(${order.device_type_other})` : ""}</td>
                </tr>
                <tr>
                  <td className="border border-black p-1 font-bold bg-gray-100">Merek & Model</td>
                  <td className="border border-black p-1">{order.device_brand} {order.device_model}</td>
                </tr>
                <tr>
                  <td className="border border-black p-1 font-bold bg-gray-100">Nomor Seri (SN) / IMEI</td>
                  <td className="border border-black p-1">{order.serial_number || "-"}</td>
                </tr>
                <tr>
                  <td className="border border-black p-1 font-bold bg-gray-100">Kelengkapan (Aksesori)</td>
                  <td className="border border-black p-1">{order.unit_accessories || "-"}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Keluhan & Diagnosa Awal */}
          <div className="mb-2">
            <h3 className="font-bold text-sm mb-1 border-b border-black pb-1">🛠️ KELUHAN & DIAGNOSA AWAL</h3>
            <table className="w-full text-[11px] border-collapse border border-black">
              <tbody>
                <tr>
                  <td className="border border-black p-1 font-bold w-1/3 bg-gray-100 align-top">Permasalahan Unit</td>
                  <td className="border border-black p-1">{order.problem_explanation || order.damage_description || "-"}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Syarat dan Ketentuan Layanan */}
          <div className="mb-2 text-[9px] leading-tight">
            <h3 className="font-bold text-sm mb-1 border-b border-black pb-1">📜 SYARAT DAN KETENTUAN LAYANAN</h3>
            <p className="italic mb-0.5">*(Silakan pelanggan membaca S&K di bawah ini sebelum menandatangani)*</p>
            <ol className="list-decimal pl-4 space-y-0.5 mb-1.5">
              <li><strong>Risiko Kehilangan Data:</strong> Kami tidak bertanggung jawab atas kehilangan, kerusakan, atau kebocoran data selama proses pengecekan maupun perbaikan. Pelanggan sangat disarankan untuk melakukan <em>backup</em> data pribadi secara mandiri sebelum menyerahkan unit.</li>
              <li><strong>Batas Waktu Pengambilan Unit:</strong> Unit yang telah selesai diperbaiki atau dibatalkan, namun tidak diambil dalam kurun waktu <strong>3 (tiga) bulan</strong> sejak pelanggan dihubungi, maka segala bentuk kerusakan, kehilangan, atau penyusutan nilai barang sudah berada di luar tanggung jawab kami. Pihak toko berhak mengelola unit tersebut untuk menutupi biaya administrasi dan penyimpanan.</li>
              <li><strong>Risiko Unit Mati Total:</strong> Untuk unit yang diserahkan dalam <strong>Kondisi apa pun</strong>, apabila sebelumnya pelanggan telah diinformasikan oleh teknisi bahwa terdapat risiko unit menjadi Mati Total selama proses pembongkaran, pengecekan, atau perbaikan, maka kami tidak bertanggung jawab jika hal tersebut benar-benar terjadi. Tindakan perbaikan komponen elektronik memiliki risiko teknis bawaan yang terkadang di luar kendali.</li>
              <li><strong>Pengecekan Gratis (<em>Free Diagnostic</em>):</strong> Kami tidak memungut biaya pengecekan atau diagnosa. Apabila setelah dilakukan pengecekan pelanggan memutuskan untuk membatalkan perbaikan (misalnya karena estimasi biaya tidak disetujui), unit akan dirakit kembali dan dikembalikan <strong>tanpa dikenakan biaya apa pun</strong>.</li>
              <li><strong>Garansi Perbaikan:</strong> Garansi servis berlaku selama <strong>30 Hari</strong> terhitung sejak unit selesai diperbaiki atau diambil. Garansi ini <strong>hanya berlaku</strong> untuk jenis keluhan dan pergantian suku cadang yang sama.</li>
              <li><strong>Klaim & Batalnya Garansi (Void):</strong> Garansi otomatis hangus atau tidak berlaku apabila unit kembali dengan keluhan/kerusakan pada komponen yang <strong>berbeda</strong> dari riwayat perbaikan sebelumnya. Garansi juga batal jika ditemukan indikasi kelalaian pemakaian (<em>human error</em>), seperti cacat fisik (jatuh, terbentur, pecah), atau indikasi unit terkena cairan setelah perbaikan selesai.</li>
              <li><strong>Keamanan Unit & Kejadian Tak Terduga:</strong> Kami berkomitmen penuh untuk menjaga keamanan unit Anda selama berada di bengkel kami. Namun, apabila terjadi kejadian luar biasa di luar kendali kami (<em>force majeure</em>) seperti bencana alam, kebakaran, atau musibah tak terduga lainnya, maka segala bentuk penyelesaian akan dibicarakan secara musyawarah dan kekeluargaan demi menemukan solusi terbaik bagi kedua belah pihak.</li>
            </ol>
            <div className="border border-black p-1 bg-gray-50">
              <p className="font-bold mb-0.5 text-[9px]">PERNYATAAN PELANGGAN</p>
              <p>Saya telah membaca, memahami, dan menyetujui seluruh Syarat dan Ketentuan di atas. Saya juga mengonfirmasi bahwa data informasi produk yang diserahkan adalah benar.</p>
            </div>
          </div>

          {/* Signatures */}
          <div className="mt-4">
            <table className="w-full text-center text-[11px]">
              <tbody>
                <tr>
                  <td className="w-1/2 pb-8"><strong>Tanda Tangan Pelanggan</strong></td>
                  <td className="w-1/2 pb-8"><strong>Tanda Tangan Penerima</strong></td>
                </tr>
                <tr>
                  <td>( ................................................. )</td>
                  <td>( ................................................. )</td>
                </tr>
                <tr>
                  <td><strong>Nama: {order.customer_name || "................................................."}</strong></td>
                  <td><strong>Nama: {creatorUsername !== "Unknown" && creatorUsername !== "-" ? creatorUsername : "................................................."}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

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
            {hasUnreadNotes && <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-destructive" />}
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

        {order.edited_by && <div className="text-xs text-warning bg-warning/10 p-2 rounded-lg print:hidden">{order.edited_by}</div>}

        {isWaitingCustomerApproval && (
          <Card className="border-amber-500/30 bg-amber-500/5 print:hidden">
            <CardContent className="p-3.5 text-xs sm:text-sm text-amber-700 dark:text-amber-300 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Menunggu konfirmasi pelanggan — penghitung keterlambatan update (SLA) dan input alasan terlambat dijeda otomatis hingga ada keputusan pelanggan.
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
                Tiket ini belum diperbarui lebih dari 24 jam. Isi alasan keterlambatan sebelum update status.
              </p>
              <Textarea
                value={delayReason}
                onChange={(e) => setDelayReason(e.target.value)}
                placeholder="Tulis alasan keterlambatan update..."
                className="min-h-[80px]"
              />
              <Button size="sm" onClick={saveDelayReason} disabled={savingDelayReason || !delayReason.trim()}>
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
                    <Badge variant="outline" className="text-destructive border-destructive/30 bg-destructive/10 text-xs font-normal">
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
                          onClick={() => {
                            fetchTechnicians();
                            setSelectedTechId("");
                            setAssignDialogOpen(true);
                          }}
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
                          onClick={() => {
                            fetchTechnicians();
                            setSelectedTechId(order.assigned_technician || "");
                            setAssignDialogOpen(true);
                          }}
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
                    onClick={async () => {
                      if (!order?.id || !user?.id) return;
                      setSendingTechReminder(true);
                      try {
                        const { error } = await supabase.functions.invoke("notify-staff-update", {
                          body: {
                            order_id: order.id,
                            action: "stale_reminder",
                            updated_by: user.id,
                          },
                        });
                        if (error) throw error;
                        toast.success(`Pengingat berhasil dikirim ke akun teknisi (${assigneeName})!`);
                      } catch (err: any) {
                        toast.error(err?.message || "Gagal mengirim pengingat");
                      } finally {
                        setSendingTechReminder(false);
                      }
                    }}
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
                    {[linkedOriginalTicket.device_brand, linkedOriginalTicket.device_model].filter(Boolean).join(" ") || linkedOriginalTicket.device_type || "-"}
                    <span className="text-muted-foreground font-normal ml-2">— {linkedOriginalTicket.customer_name} ({linkedOriginalTicket.customer_phone})</span>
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
                      {[wt.device_brand, wt.device_model].filter(Boolean).join(" ") || wt.device_type || "-"}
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

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print:hidden">
          {/* Info Pelanggan */}
          <Card className="h-full">
            <CardContent className="p-4 space-y-1">
              <p className="font-semibold text-sm mb-2">Info Pelanggan</p>
              <p className="text-sm text-muted-foreground">Nama: <span className="text-foreground font-medium">{order.customer_name}</span></p>
              <p className="text-sm text-muted-foreground">Telepon: <span className="text-foreground font-medium">{order.customer_phone}</span></p>
              {order.customer_email && (
                <p className="text-sm text-muted-foreground">Email: <span className="text-foreground font-medium">{order.customer_email}</span></p>
              )}
            </CardContent>
          </Card>

          {/* Info Unit */}
          <Card className="h-full">
            <CardContent className="p-4 space-y-1">
              <p className="font-semibold text-sm mb-2">Info Unit</p>
              <p className="text-sm text-muted-foreground">Perangkat: <span className="text-foreground font-medium">{[order.device_brand, order.device_model].filter(Boolean).join(" ") || order.device_type || "-"}</span></p>
              <p className="text-sm text-muted-foreground">Tipe Servis: <span className="text-foreground font-medium">{order.service_type || "-"}</span></p>
              {order.unit_condition && (
                <p className="text-sm text-muted-foreground">Kondisi: <span className="text-foreground font-medium">{order.unit_condition}</span></p>
              )}
              {order.unit_accessories && (
                <p className="text-sm text-muted-foreground">Kelengkapan: <span className="text-foreground font-medium">{order.unit_accessories}</span></p>
              )}
              {(order as any).damage_description && (
                <p className="text-sm text-muted-foreground">Deskripsi: <span className="text-foreground font-medium">{(order as any).damage_description}</span></p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Unit Checks */}
        {order.unit_checks && (
          <div className="space-y-4 print:hidden">
            {(() => {
              const STANDARD_CHECK_ITEMS = ["Speaker", "Camera", "Touchpad", "Keyboard", "Wifi", "LCD Panel"];
              const QC_COMPONENTS = ["Speaker", "Camera", "Touchpad", "Keyboard", "Wi-Fi", "USB Port", "LCD Panel"];

              const validChecks: Record<string, boolean> = {};
              const qcChecksRead: Record<string, any> = {};

              for (const [k, v] of Object.entries(unitChecks)) {
                if (k.startsWith("_")) continue;
                if (k.startsWith("qc_")) {
                  qcChecksRead[k.replace("qc_", "")] = v;
                } else {
                  validChecks[k] = Boolean(v);
                }
              }

              // Pengecekan Awal
              const uncheckedAwal: string[] = [];
              const checkedAwal: string[] = [];
              const manualComments: string[] = [];

              for (const item of STANDARD_CHECK_ITEMS) {
                const label = item === "Wifi" ? "Wi-Fi" : item;
                if (!validChecks[item]) uncheckedAwal.push(label);
                else checkedAwal.push(label);
              }

              for (const [k, v] of Object.entries(validChecks)) {
                if (!STANDARD_CHECK_ITEMS.includes(k) && k !== "Wi-Fi") {
                  if (v) manualComments.push(k);
                }
              }

              const hasInitialChecks = STANDARD_CHECK_ITEMS.length > 0;
              const hasQcChecks = Object.keys(qcChecksRead).length > 0;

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
                              <p className="text-sm font-semibold text-green-700 dark:text-green-500">Kondisi Baik</p>
                              <div className="flex flex-wrap gap-2">
                                {checkedAwal.map((item) => (
                                  <div key={item} className="flex items-center gap-1.5 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800 rounded-md px-2.5 py-1 text-xs">
                                    <CheckCircle className="h-3.5 w-3.5" />
                                    <span>{item}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {uncheckedAwal.length > 0 && (
                            <div className="space-y-2">
                              <p className="text-sm font-semibold text-amber-600 dark:text-amber-500">Tidak Dapat Diperiksa / Tidak Berfungsi</p>
                              <div className="flex flex-wrap gap-2">
                                {uncheckedAwal.map((item) => (
                                  <div key={item} className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-md px-2.5 py-1 text-xs">
                                    <AlertTriangle className="h-3.5 w-3.5" />
                                    <span>{item}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {manualComments.length > 0 && (
                            <div className="space-y-2 pt-2 border-t border-border mt-2">
                              <p className="text-sm font-semibold text-muted-foreground">Komentar Tambahan</p>
                              <div className="flex flex-col gap-1.5">
                                {manualComments.map((comment, i) => (
                                  <div key={i} className="text-sm flex items-start gap-2">
                                    <StickyNote className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
                                    <span>{comment}</span>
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
                        {(() => {
                          const uncheckedQc: string[] = [];
                          const checkedQc: string[] = [];

                          for (const item of QC_COMPONENTS) {
                            if (qcChecksRead[item] !== undefined) {
                              if (!qcChecksRead[item]) uncheckedQc.push(item);
                              else checkedQc.push(item);
                            }
                          }



                          return (
                            <div className="space-y-4">
                              {checkedQc.length > 0 && (
                                <div className="space-y-2">
                                  <p className="text-sm font-semibold text-green-700 dark:text-green-500">Kondisi Baik</p>
                                  <div className="flex flex-wrap gap-2">
                                    {checkedQc.map((item) => (
                                      <div key={item} className="flex items-center gap-1.5 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800 rounded-md px-2.5 py-1 text-xs">
                                        <CheckCircle className="h-3.5 w-3.5" />
                                        <span>{item}</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {uncheckedQc.length > 0 && (
                                <div className="space-y-2">
                                  <p className="text-sm font-semibold text-amber-600 dark:text-amber-500">Tidak Lolos QC / Perlu Perhatian</p>
                                  <div className="flex flex-wrap gap-2">
                                    {uncheckedQc.map((item) => (
                                      <div key={item} className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-md px-2.5 py-1 text-xs">
                                        <AlertTriangle className="h-3.5 w-3.5" />
                                        <span>{item}</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {qcChecksRead.note_text && (
                                <div className="space-y-2 pt-2 border-t border-border mt-2">
                                  <p className="text-sm font-semibold text-muted-foreground">Komentar Tambahan</p>
                                  <div className="text-sm flex items-start gap-2">
                                    <StickyNote className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
                                    <span>{qcChecksRead.note_text}</span>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })()}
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
                    <span className="font-medium">Rp {item.amount.toLocaleString("id-ID")}</span>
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

        {/* Pemakaian Sparepart & Estimasi Jasa */}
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
                {order.status === "Diagnosa" || order.status === "Menunggu Persetujuan Pelanggan" ? (
                  <Badge
                    variant="outline"
                    className="text-[10px] font-semibold border-amber-500/50 bg-amber-500/10 text-amber-500"
                  >
                    Wajib isi kategori &amp; estimasi sebelum keluar dari Diagnosa
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-[10px] font-normal text-muted-foreground">
                    {estimationCategory === "jasa_murni"
                      ? "Mode: Jasa Murni"
                      : estimationCategory === "sparepart"
                        ? "Mode: Pemakaian Sparepart"
                        : "Estimasi Terpadu"}
                  </Badge>
                )}
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                {order.status === "Diagnosa"
                  ? "Sebelum keluar dari Diagnosa (ke Menunggu Persetujuan Pelanggan, Menunggu Sparepart, atau Perbaikan), wajib pilih salah satu kategori: Pemakaian Sparepart (min. 1 item) atau Jasa Murni (keterangan tindakan + biaya jasa > Rp 0)."
                  : "Tampilan terpadu keterangan tindakan perbaikan, rincian sparepart, dan estimasi total biaya."}
              </p>
            </div>
            {canEditTechnicalProgress && order.status !== "Close" && order.status !== "Cancelled" && (
              <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEstimationCategory("sparepart");
                    setIsPureService(false);
                    handleOpenAddPart();
                  }}
                  className="text-xs h-8 gap-1.5 border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/10"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Pilih dari Stok</span>
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setEstimationCategory("sparepart");
                    setIsPureService(false);
                    setNewPartModalOpen(true);
                  }}
                  className="text-xs h-8 gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>+ Input Barang / Jasa Baru</span>
                </Button>
              </div>
            )}
          </CardHeader>
          <CardContent className="space-y-4 pt-1">
            {/* Segmented Category Selector (Unified Card, Tanpa Tab) */}
            {canEditTechnicalProgress && order.status !== "Close" && order.status !== "Cancelled" ? (
              <div className="space-y-2">
                <Label className="text-xs font-semibold text-foreground block">
                  Pilih Kategori Estimasi Pengerjaan <span className="text-destructive">*</span>
                </Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEstimationCategory("sparepart");
                      setIsPureService(false);
                    }}
                    className={`text-left p-3 rounded-lg border transition-all flex items-start gap-2.5 ${
                      estimationCategory === "sparepart"
                        ? "border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/40"
                        : estimateHighlight && !estimationCategory
                          ? "border-destructive bg-destructive/5"
                          : "border-border bg-background hover:border-emerald-500/40"
                    }`}
                  >
                    <Boxes
                      className={`h-4 w-4 mt-0.5 shrink-0 ${
                        estimationCategory === "sparepart" ? "text-emerald-500" : "text-muted-foreground"
                      }`}
                    />
                    <div className="space-y-0.5 min-w-0">
                      <span className="text-xs font-semibold text-foreground block">
                        1. Pemakaian Sparepart
                      </span>
                      <span className="text-[11px] text-muted-foreground block">
                        Wajib tambah minimal 1 item dari stok atau input manual (+ biaya jasa opsional).
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const hasActiveParts = ticketSpareparts.some((p) => p.status !== "cancelled");
                      if (hasActiveParts) {
                        toast.error(
                          "Hapus atau batalkan item sparepart aktif terlebih dahulu untuk beralih ke kategori Jasa Murni."
                        );
                        return;
                      }
                      setEstimationCategory("jasa_murni");
                      setIsPureService(true);
                    }}
                    className={`text-left p-3 rounded-lg border transition-all flex items-start gap-2.5 ${
                      estimationCategory === "jasa_murni"
                        ? "border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/40"
                        : estimateHighlight && !estimationCategory
                          ? "border-destructive bg-destructive/5"
                          : "border-border bg-background hover:border-indigo-500/40"
                    }`}
                  >
                    <Wrench
                      className={`h-4 w-4 mt-0.5 shrink-0 ${
                        estimationCategory === "jasa_murni" ? "text-indigo-400" : "text-muted-foreground"
                      }`}
                    />
                    <div className="space-y-0.5 min-w-0">
                      <span className="text-xs font-semibold text-foreground block">
                        2. Jasa Murni (Tanpa Sparepart)
                      </span>
                      <span className="text-[11px] text-muted-foreground block">
                        Wajib isi keterangan tindakan perbaikan dan nominal biaya jasa (&gt; Rp 0).
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-2.5 rounded-lg border border-border/80 bg-muted/30 text-xs flex items-center gap-2 flex-wrap">
                <Badge
                  variant="outline"
                  className={
                    estimationCategory === "jasa_murni" || isPureService
                      ? "text-[10px] border-indigo-400/40 text-indigo-400"
                      : "text-[10px] border-emerald-500/40 text-emerald-500"
                  }
                >
                  {estimationCategory === "jasa_murni" || isPureService
                    ? "Jasa Murni (Tanpa Sparepart)"
                    : "Pemakaian Sparepart"}
                </Badge>
                <span className="text-muted-foreground">
                  {estimationCategory === "jasa_murni" || isPureService
                    ? "Perbaikan berupa jasa teknis tanpa penggantian komponen."
                    : "Menggunakan rincian komponen/barang sesuai daftar di bawah."}
                </span>
              </div>
            )}

            {/* Daftar Sparepart (Unified View) */}
            {ticketSpareparts.length === 0 ? (
              estimationCategory !== "jasa_murni" && (
                <div className="p-3 rounded-lg border border-dashed border-border/80 bg-muted/20 text-xs text-muted-foreground text-center">
                  {canEditTechnicalProgress ? (
                    <>
                      Belum ada sparepart dipilih. Jika kategori{" "}
                      <strong>Pemakaian Sparepart</strong> dipilih, klik{" "}
                      <strong>Pilih dari Stok</strong> atau{" "}
                      <strong>+ Input Barang / Jasa Baru</strong> di atas.
                    </>
                  ) : (
                    <span>Belum ada sparepart yang ditambahkan oleh teknisi.</span>
                  )}
                </div>
              )
            ) : (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase text-muted-foreground tracking-wider flex items-center justify-between gap-2 flex-wrap">
                  <span>Daftar Komponen / Jasa Terpakai</span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="secondary" className="text-[10px]">
                      {ticketSpareparts.filter((p) => p.status !== "cancelled").length} Aktif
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
                      canEditTechnicalProgress &&
                      (order.status === "Diagnosa" ||
                        order.status === "Menunggu Persetujuan Pelanggan");
                    return (
                      <div
                        key={p.id}
                        className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs transition-colors ${
                          isCancelled ? "bg-rose-500/5 opacity-75" : ""
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p
                              className={`font-semibold truncate ${
                                isCancelled ? "line-through text-muted-foreground" : "text-foreground"
                              }`}
                            >
                              {p.product_name}
                            </p>
                            {p.is_service && (
                              <Badge variant="outline" className="text-[10px] border-indigo-400/40 text-indigo-400">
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
                            {p.sku && <span className="font-mono">SKU: {p.sku}</span>}
                            <span>
                              Kuantitas: <strong className="text-foreground">{p.quantity} {p.unit || "item"}</strong>
                            </span>
                            <span>Harga: Rp {p.selling_price.toLocaleString("id-ID")}</span>
                            {!isCancelled && p.stock_deducted === false && !p.is_service && (
                              <span className="text-amber-500 font-medium">• Stok gudang 0 (Pre-order)</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                          <span
                            className={`font-bold ${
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
                            {canEditTechnicalProgress && order.status !== "Close" && order.status !== "Cancelled" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleRemoveSparepart(p.id)}
                                className="h-7 w-7 p-0 text-destructive hover:bg-destructive/10"
                                title="Hapus permanen dari tiket & kembalikan stok"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between text-xs px-2 py-1.5 rounded bg-muted/40">
                  <span className="text-muted-foreground font-medium">
                    Subtotal Item Aktif (Tidak termasuk yang dibatalkan):
                  </span>
                  <span className="font-bold text-emerald-500 font-mono">
                    Rp{" "}
                    {ticketSpareparts
                      .filter((p) => p.status !== "cancelled")
                      .reduce((sum, p) => sum + p.selling_price * p.quantity, 0)
                      .toLocaleString("id-ID")}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground italic">
                  * Stok barang yang tersedia otomatis terpotong saat ditambahkan, dan langsung dikembalikan jika item dibatalkan/dihapus. Item baru yang diinput langsung otomatis masuk ke Master Stok Barang.
                </p>
              </div>
            )}

            {/* Tindakan Perbaikan & Estimasi Biaya (Unified Single Card) */}
            {(() => {
              const activePartsSubtotal = ticketSpareparts
                .filter((p) => p.status !== "cancelled")
                .reduce((sum, p) => sum + Number(p.selling_price || 0) * Number(p.quantity || 0), 0);
              const totalEstimate = activePartsSubtotal + Number(techLaborCost || 0);
              const isPureMode = estimationCategory === "jasa_murni";
              return (
                <>
                  {canEditTechnicalProgress && order.status !== "Close" && order.status !== "Cancelled" ? (
                    <div className="p-3.5 rounded-lg bg-muted/40 border space-y-3">
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold">
                          Keterangan Tindakan Perbaikan{" "}
                          {isPureMode ? (
                            <span className="text-destructive">* (Wajib untuk Jasa Murni)</span>
                          ) : (
                            <span className="text-muted-foreground font-normal">(Opsional untuk Sparepart)</span>
                          )}
                        </Label>
                        <Textarea
                          placeholder="Contoh: Reball chipset, perbaikan jalur power 3.3V, atau penggantian SSD & install ulang"
                          value={techActionNote}
                          onChange={(e) => setTechActionNote(e.target.value)}
                          className={`text-xs min-h-[55px] ${
                            estimateHighlight && isPureMode && !techActionNote.trim()
                              ? "border-destructive ring-1 ring-destructive"
                              : ""
                          }`}
                        />
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-1">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Label className="text-xs font-semibold whitespace-nowrap">
                              {isPureMode ? (
                                <>
                                  Nominal Biaya Jasa Murni (Rp){" "}
                                  <span className="text-destructive">*</span>
                                </>
                              ) : (
                                <>Biaya Jasa Pemasangan / Kerja (Rp)</>
                              )}
                            </Label>
                            <Input
                              type="number"
                              min={0}
                              value={techLaborCost || ""}
                              onChange={(e) => setTechLaborCost(Number(e.target.value) || 0)}
                              placeholder={isPureMode ? "Wajib > 0" : "Opsional (0 jika inklusif)"}
                              className={`h-8 text-xs w-44 font-bold ${
                                estimateHighlight && isPureMode && Number(techLaborCost) <= 0
                                  ? "border-destructive ring-1 ring-destructive"
                                  : ""
                              }`}
                            />
                            {techLaborCost > 0 && (
                              <span className="text-xs text-muted-foreground font-mono">
                                = Rp {techLaborCost.toLocaleString("id-ID")}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {isPureMode
                              ? "Wajib diisi (> Rp 0) bersama Keterangan Tindakan Perbaikan sebelum keluar dari status Diagnosa."
                              : "Biaya jasa bersifat opsional jika seluruh biaya sudah termasuk dalam item sparepart di atas."}
                          </p>
                        </div>

                        <Button
                          size="sm"
                          onClick={handleSaveActionNote}
                          disabled={savingActionLoading}
                          className="text-xs h-8 gap-1.5 self-end sm:self-auto gradient-primary"
                        >
                          <CheckCircle className="h-3.5 w-3.5" />
                          <span>{savingActionLoading ? "Menyimpan..." : "Simpan Tindakan & Estimasi"}</span>
                        </Button>
                      </div>

                      <div className="pt-2.5 border-t border-border/60 flex items-center justify-between text-xs">
                        <span className="font-semibold text-muted-foreground">
                          Estimasi Total Biaya (Sparepart + Jasa):
                        </span>
                        <span className="text-sm font-bold font-mono text-emerald-500">
                          Rp {totalEstimate.toLocaleString("id-ID")}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-lg bg-muted/30 border space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-semibold text-foreground">
                          Keterangan Tindakan Perbaikan &amp; Estimasi Biaya (View-Only)
                        </span>
                        {!isTechnician && (
                          <Badge variant="outline" className="text-[10px] font-normal text-muted-foreground">
                            Khusus Role Teknisi
                          </Badge>
                        )}
                      </div>
                      <p className="text-muted-foreground whitespace-pre-wrap">
                        {techActionNote.trim() || "Belum ada catatan tindakan teknis dari teknisi."}
                      </p>
                      <div className="pt-1.5 border-t border-border/60 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">Subtotal Sparepart Aktif:</span>
                          <span className="font-mono text-foreground">
                            Rp {activePartsSubtotal.toLocaleString("id-ID")}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">Biaya Jasa / Estimasi Kerja:</span>
                          <span className="font-mono text-foreground">
                            Rp {Number(techLaborCost || 0).toLocaleString("id-ID")}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-border/60">
                          <span className="font-semibold text-foreground">Estimasi Total Biaya:</span>
                          <span className="font-bold font-mono text-emerald-500">
                            Rp {totalEstimate.toLocaleString("id-ID")}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </CardContent>
        </Card>

        {/* Warranty Info (All Close tickets) */}
        {order.status === "Close" && (() => {
          const wChecks = (order.unit_checks || {}) as Record<string, any>;
          const currentWarrantyDays =
            typeof (order as any).warranty_duration === "number"
              ? (order as any).warranty_duration
              : typeof wChecks._warranty_duration === "number"
              ? wChecks._warranty_duration
              : 0;
          const currentWarrantyUnit = (order as any).warranty_unit || wChecks._warranty_unit || "hari";
          const currentWarrantyExpiry = (order as any).warranty_expiry || wChecks._warranty_expiry || null;
          const currentWarrantyNotes = (order as any).warranty_notes || wChecks._warranty_notes || "";
          const lastWarrantyEditAt = (order as any).warranty_updated_at || wChecks._warranty_updated_at || null;
          const lastWarrantyReason = wChecks._warranty_revision_reason || null;

          const openOwnerEditWarrantyModal = () => {
            if (!hasRole("owner")) return;
            const daysVal = Math.max(0, Number(currentWarrantyDays) || 0);
            setEditWarrantyDays(daysVal);
            setEditWarrantyPreset([0, 7, 14, 30, 90].includes(daysVal) ? String(daysVal) : "kustom");
            setEditWarrantyNotes(currentWarrantyNotes || "");
            setEditWarrantyReason("");
            setEditWarrantyOpen(true);
          };

          return (
            <Card className="border-primary/30 print:hidden">
              <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2 space-y-0">
                <CardTitle className="text-base">🛡️ Garansi Toko</CardTitle>
                {hasRole("owner") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={openOwnerEditWarrantyModal}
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
                      : "-"}
                  </span>
                  {currentWarrantyDays > 0 && currentWarrantyExpiry && (
                    <>
                      {new Date(currentWarrantyExpiry) < new Date() ? (
                        <Badge variant="destructive" className="ml-2 text-[10px]">
                          Expired
                        </Badge>
                      ) : (
                        <Badge className="ml-2 text-[10px] bg-success text-success-foreground">Aktif</Badge>
                      )}
                    </>
                  )}
                  {currentWarrantyDays === 0 && (
                    <Badge variant="secondary" className="ml-2 text-[10px]">
                      Tidak Ada Garansi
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
                  onClick={() => {
                    fetchTechnicians();
                    setSelectedTechId("");
                    setAssignDialogOpen(true);
                  }}
                >
                  <UserCheck className="h-3.5 w-3.5 mr-1.5" />
                  Tugaskan Teknisi
                </Button>
              ) : null}
            </CardContent>
          </Card>
        )}

        {/* Banner Surat Penawaran Resmi (Jika ada) */}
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

        {/* Token Persetujuan Mandiri Pelanggan (Admin / Finance / Owner) */}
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
                    Pelanggan dapat menyetujui atau membatalkan pengerjaan langsung dari halaman tracking jika membuka tautan ber-token ini.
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
                    Pelanggan telah menyetujui estimasi biaya/penawaran. Teknisi dapat langsung memindahkan status ke <strong>Dalam Pengerjaan (Perbaikan)</strong> hingga <strong>Siap diAmbil</strong>.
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
                {(order.unit_checks as any)?._latest_quotation ? "Kelola Penawaran A4" : "Buat Penawaran Resmi (A4)"}
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Non-Technician View-Only Progress Card + Owner Full Override + Admin/Finance/Owner Cancel */}
        {!isTechnician && order.status !== "Cancelled" && (order.status !== "Close" || canOwnerFullOverride) && (
          <Card className="print:hidden border-border/80 bg-muted/20">
            <CardContent className="p-4 flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-muted-foreground">Status Pengerjaan Saat Ini:</span>
                  <StatusBadge status={order.status} />
                </div>
                <span className="text-xs text-muted-foreground">
                  Teknisi: <strong className="text-foreground">{assigneeName}</strong>
                </span>
              </div>

              {!canOwnerFullOverride && (
                <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  <span>
                    {isOwner
                      ? "Mode View-Only — Override status Owner aktif setelah teknisi ditugaskan. Anda tetap dapat membatalkan tiket."
                      : "Mode View-Only — Pembaruan progres pengerjaan unit hanya dapat dilakukan oleh role Teknisi."}
                  </span>
                </div>
              )}

              {/* Owner Full Status Override (Aktif saat teknisi sudah ditugaskan) */}
              {canOwnerFullOverride && (
                <div className="space-y-2 pt-2 border-t border-border/60">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-primary flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" />
                      Override Status Khusus Owner (Teknisi Sudah Ditugaskan)
                    </span>
                    <Badge variant="outline" className="text-[10px] border-primary/40 text-primary">
                      Full Override
                    </Badge>
                  </div>
                  <Select
                    value={ownerSelectValue}
                    onValueChange={(target) => {
                      setOwnerSelectValue(target);
                      if (triggerQuotationLockIfNeeded()) {
                        setOwnerSelectValue("");
                        return;
                      }
                      if (target === "Cancelled") {
                        setOwnerSelectValue("");
                        setCancelDialogOpen(true);
                        return;
                      }
                      if (
                        order.status === "Diagnosa" &&
                        TARGET_POST_DIAGNOSIS_STATUSES.includes(target) &&
                        !validatePostDiagnosisEstimation(target)
                      ) {
                        setOwnerSelectValue("");
                        return;
                      }
                      setOwnerRollbackTarget(target);
                      setOwnerRollbackNote("");
                      setReassignTechId(order.assigned_technician || "");
                      fetchTechnicians();
                      setOwnerRollbackOpen(true);
                    }}
                  >
                    <SelectTrigger className="w-full bg-background">
                      <SelectValue placeholder="Pilih status tujuan (termasuk Cancel)..." />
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
                      <SelectItem value="Cancelled" className="text-destructive font-semibold">
                        ✕ Cancel / Dibatalkan
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Action Buttons: Finance/Owner Close & Billing + Admin/Finance/Owner Cancel */}
              {(isReadyForPickupStatus(order.status) && canCloseTicket) || canCancelOrder ? (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
                  {isReadyForPickupStatus(order.status) && canCloseTicket && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => navigate(`/dashboard/finance/pos?ticketId=${order.id}`)}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                      >
                        <FileText className="h-4 w-4" />
                        <span>Konversi ke Struk / Invoice</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleNextStatus("Close")}
                        className="gap-1.5"
                      >
                        <CheckCircle className="h-4 w-4" />
                        <span>Tutup Tiket (Close)</span>
                      </Button>
                    </>
                  )}
                  {canCancelOrder && (
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        if (triggerQuotationLockIfNeeded()) return;
                        setCancelDialogOpen(true);
                      }}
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

        {/* Technician Exclusive Status Actions */}
        {order.status !== "Close" && order.status !== "Cancelled" && canEditTechnicalProgress && (
          <Card
            ref={statusActionsRef}
            className={`print:hidden transition-all ${
              statusActionsHighlight
                ? "border-emerald-500 ring-2 ring-emerald-500/60 shadow-md"
                : ""
            }`}
          >
            <CardContent className="p-4 flex flex-wrap gap-2">
              {order.status === "Disetujui Pelanggan" ? (
                <div className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <Badge className="w-fit bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 gap-1.5 px-3 py-1.5 text-xs font-semibold">
                    <CheckCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>✓ Penawaran Disetujui Pelanggan</span>
                  </Badge>
                  <Button
                    type="button"
                    onClick={handleStartUnitRepair}
                    disabled={startingRepair || (shouldLockStatusForDelayReason && !pendingQuotationLock)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-2 shadow-sm px-5"
                  >
                    <Wrench className="h-4 w-4 shrink-0" />
                    <span>{startingRepair ? "Memproses..." : "Mulai Pengerjaan Unit"}</span>
                  </Button>
                </div>
              ) : isInRepairStatus(order.status) ? (
                <div className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <Badge className="w-fit bg-blue-600/15 text-blue-700 dark:text-blue-300 border border-blue-500/40 gap-1.5 px-3 py-1.5 text-xs font-semibold">
                    <span>🔧 Sedang Dikerjakan</span>
                  </Badge>
                  <Button
                    type="button"
                    onClick={() => {
                      if (triggerQuotationLockIfNeeded()) return;
                      setCompleteRepairConfirmOpen(true);
                    }}
                    disabled={completingRepair || (shouldLockStatusForDelayReason && !pendingQuotationLock)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-2 shadow-sm px-5"
                  >
                    <span>
                      {completingRepair
                        ? "Memproses..."
                        : "✅ Selesai Dikerjakan (Siap Diambil)"}
                    </span>
                  </Button>
                </div>
              ) : isReadyForPickupStatus(order.status) ? (
                <div className="w-full flex items-center">
                  <Badge className="w-fit bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40 gap-1.5 px-3 py-1.5 text-xs font-semibold">
                    <span>📦 Menunggu Pengambilan & Penyelesaian Nota oleh Finance/Admin</span>
                  </Badge>
                </div>
              ) : (
                <>
                  {/* Next status buttons — supports multiple options for branching flows */}
                  {nextStatusOptions
                    .filter((ns) => !isTechStatusBlocked(ns))
                    .map((ns) => {
                      let label = `→ ${ns}`;
                      if (order.status === "Diagnosa") {
                        if (ns === "Menunggu Persetujuan Pelanggan") label = "→ Menunggu Persetujuan Pelanggan";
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
                          disabled={shouldLockStatusForDelayReason && !pendingQuotationLock}
                          className="gradient-primary"
                        >
                          {label}
                        </Button>
                      );
                    })}
                  {/* Technician sequential status dropdown (hidden on Disetujui Pelanggan & Sedang Dikerjakan/Perbaikan) */}
                  {!isInRepairStatus(order.status) &&
                    ["Menunggu Persetujuan Pelanggan", "Menunggu Sparepart"].includes(order.status) && (
                    <div className="w-full sm:w-64">
                      <Select
                        value={techQuickStatusValue}
                        disabled={shouldLockStatusForDelayReason && !pendingQuotationLock}
                        onValueChange={(target) => {
                          setTechQuickStatusValue("");
                          handleNextStatus(target);
                        }}
                      >
                        <SelectTrigger className="h-10 border-primary/40 bg-background">
                          <SelectValue placeholder="Pilih status pengerjaan..." />
                        </SelectTrigger>
                        <SelectContent>
                          {[
                            { value: "Perbaikan", label: "Dalam Pengerjaan (Perbaikan)" },
                            { value: "Menunggu Sparepart", label: "Menunggu Sparepart" },
                            { value: "Selesai", label: "Selesai (Quality Control)" },
                            { value: "Siap diAmbil", label: "Siap diAmbil" },
                          ]
                            .filter((opt) => opt.value !== order.status && !isTechStatusBlocked(opt.value))
                            .map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>
                                → {opt.label}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </>
              )}
              {shouldLockStatusForDelayReason && (
                <p className="w-full text-xs text-destructive">Update status terkunci sampai alasan terlambat disimpan.</p>
              )}
              {pendingQuotationLock && (
                <p className="w-full text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1.5 pt-1">
                  <Lock className="h-3 w-3 shrink-0" />
                  <span>
                    Status terkunci oleh Penawaran Resmi{" "}
                    <strong className="font-mono">{pendingQuotationLock.quotation_number}</strong>{" "}
                    (Pending). Tombol ubah status tetap aktif namun akan ditolak hingga ada keputusan di Finance.
                  </span>
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {/* Owner/Finance: Reactivate/Close Cancelled ticket */}
        {order.status === "Cancelled" && (isOwner || canCloseTicket) && (
          <Card className="border-primary/30 print:hidden">
            <CardContent className="p-4 space-y-3">
              <p className="text-xs text-muted-foreground">
                Tiket ini telah dibatalkan. {isOwner ? "Sebagai Owner, Anda dapat mengaktifkannya kembali, atau " : ""}
                {canCloseTicket ? "menandai unit sebagai sudah diambil oleh pelanggan (Close)." : ""}
              </p>
              <div className="flex flex-wrap gap-2">
                {canReactivate && (
                  <Button size="sm" className="gradient-primary" onClick={() => setReactivateOpen(true)}>
                    🔄 Reaktivasi Tiket
                  </Button>
                )}
                {canCloseTicket && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleCancelledToClose}
                  >
                    ✅ Unit Sudah Diambil (Close)
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )}


        {/* Timeline */}
        <Card className="print:hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Riwayat Update</CardTitle>
          </CardHeader>
          <CardContent>
            <StatusTimeline updates={updates} currentStatus={order.status} serviceType={order.service_type} />
          </CardContent>
        </Card>

        {/* Log Riwayat Perubahan - Owner only */}
        {isOwner && enrichedUpdates.length > 0 && (
          <Card className="print:hidden">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">📋 Log Riwayat Perubahan</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {enrichedUpdates.map((u: any, i: number) => (
                  <div key={u.id || i} className="border-l-2 border-primary/30 pl-3 py-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">{u._user_name}</span>
                      {u._username && <span className="text-xs text-muted-foreground">@{u._username}</span>}
                      <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                        {u._role}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Status → <span className="font-medium">{u.status}</span>
                      {u.cancel_type && ` (${u.cancel_type})`}
                    </p>
                    {u.description && <p className="text-xs mt-0.5">{u.description}</p>}
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      {new Date(u.created_at).toLocaleString("id-ID")}
                    </p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Status Update Dialog */}
      <Dialog
        open={statusDialogOpen}
        onOpenChange={(open) => {
          setStatusDialogOpen(open);
          if (!open) clearDrafts();
        }}
      >
        <DialogContent
          onInteractOutside={(e) => {
            // Cegah dialog tertutup saat interaksi dengan native file input
            e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            e.preventDefault();
          }}
          onFocusOutside={(e) => {
            e.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>Update Status ke "{pendingStatus}"</DialogTitle>
            <DialogDescription>
              {pendingStatus === "Menunggu Persetujuan Pelanggan"
                ? "Periksa rincian estimasi biaya yang telah diisi sebelumnya. Keterangan internal bersifat opsional."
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
                  {techActionNote.trim() && (
                    <div className="text-muted-foreground">
                      <span>Tindakan / Catatan Teknis: </span>
                      <strong className="text-foreground">{techActionNote.trim()}</strong>
                    </div>
                  )}
                  <div className="space-y-1">
                    <p className="text-muted-foreground font-medium">Rincian Sparepart / Komponen:</p>
                    {ticketSpareparts.filter((p) => p.status !== "cancelled").length > 0 ? (
                      <ul className="space-y-0.5 pl-3 list-disc text-foreground">
                        {ticketSpareparts
                          .filter((p) => p.status !== "cancelled")
                          .map((p) => (
                            <li key={p.id}>
                              <span className="font-medium">{p.product_name}</span> ({p.quantity}x @ Rp{" "}
                              {p.selling_price.toLocaleString("id-ID")}) ={" "}
                              <strong>Rp {(p.selling_price * p.quantity).toLocaleString("id-ID")}</strong>
                            </li>
                          ))}
                      </ul>
                    ) : (
                      <p className="pl-2 font-medium text-foreground">
                        •{" "}
                        {isPureService
                          ? "Jasa Murni (Tanpa Sparepart)"
                          : "Tidak ada sparepart aktif (opsional pada estimasi awal)"}
                      </p>
                    )}
                  </div>
                  <div className="flex justify-between text-muted-foreground pt-1 border-t border-emerald-500/20">
                    <span>Estimasi Biaya Jasa:</span>
                    <strong className="text-foreground">
                      Rp {Number(techLaborCost || 0).toLocaleString("id-ID")}
                    </strong>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-emerald-500 pt-1 border-t border-emerald-500/30">
                    <span>Total Estimasi Biaya:</span>
                    <span>
                      Rp{" "}
                      {(
                        ticketSpareparts
                          .filter((p) => p.status !== "cancelled")
                          .reduce((s, p) => s + p.selling_price * p.quantity, 0) +
                        Number(techLaborCost || 0)
                      ).toLocaleString("id-ID")}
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
                              onClick={() => setDiagnosisPhotos((prev) => prev.filter((_, j) => j !== i))}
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

            {pendingStatus === "Close" && (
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
                      setWarrantyDuration(e.target.value === "" ? null : Math.max(0, Number(e.target.value)));
                    }}
                    placeholder="Contoh: 30"
                  />
                  {warrantyDuration === null && (
                    <p className="text-xs text-destructive">Durasi garansi wajib diisi (isi 0 jika tidak ada garansi)</p>
                  )}
                  {warrantyDuration === 0 && (
                    <p className="text-xs text-muted-foreground">Unit ini tidak akan memiliki masa garansi</p>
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
                {warrantyDuration > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Garansi berlaku hingga:{" "}
                    <span className="font-medium text-foreground">
                      {(() => {
                        const d = new Date();
                        d.setDate(d.getDate() + warrantyDuration);
                        return d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
                      })()}
                    </span>
                  </p>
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
              disabled={uploadingDiagPhotos || (pendingStatus === "Close" && warrantyDuration === null)}
              className="gradient-primary"
            >
              {uploadingDiagPhotos ? "Mengupload..." : "Konfirmasi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation Modal (Menunggu Konfirmasi → Pending with WhatsApp) */}
      <Dialog open={confirmationOpen} onOpenChange={setConfirmationOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>✅ Konfirmasi & Kirim Rincian ke Pelanggan</DialogTitle>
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
                <p className="text-xs text-muted-foreground">= Rp {confirmEstCost.toLocaleString("id-ID")}</p>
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
            <Button onClick={submitConfirmation} className="bg-success text-success-foreground hover:bg-success/90">
              <MessageCircle className="h-4 w-4 mr-1" /> Simpan & Kirim WhatsApp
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
              Status tiket akan diubah dari <strong>{order.status}</strong> ke <strong>{ownerRollbackTarget}</strong>.
              {activeStatusFlow.indexOf(ownerRollbackTarget) < currentIndex && (
                <>
                  {activeStatusFlow.indexOf(ownerRollbackTarget) < activeStatusFlow.indexOf("Selesai") &&
                    " Data QC unit akan dihapus."}
                  {activeStatusFlow.indexOf(ownerRollbackTarget) < activeStatusFlow.indexOf("Siap diAmbil") &&
                    " Data invoice akan dihapus."}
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

      {/* Dialog: Pilih Sparepart dari Stok Inventaris (Dashboard Teknisi & Admin) */}
      <Dialog open={addPartModalOpen} onOpenChange={setAddPartModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wrench className="h-5 w-5 text-emerald-500" />
              <span>Pilih / Tambah Komponen &amp; Jasa Estimasi</span>
            </DialogTitle>
            <DialogDescription>
              Pilih barang/jasa dari Master Stok (termasuk stok 0) atau buat item baru on-the-fly yang langsung tersinkronisasi ke Master Stok.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setAddPartModalOpen(false);
                  setNewPartModalOpen(true);
                }}
                className="h-8 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>+ Input Barang / Jasa Baru (Auto-Sync Master Stok)</span>
              </Button>
            </div>

            {availableProducts.length === 0 ? (
              <div className="p-4 rounded-lg bg-muted text-center text-muted-foreground">
                Belum ada item di Master Stok Barang. Klik tombol biru di atas untuk membuat item baru.
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Pilih Barang / Jasa dari Master Stok</Label>
                  <Select value={selectedProductId} onValueChange={setSelectedProductId}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Pilih barang / jasa..." />
                    </SelectTrigger>
                    <SelectContent>
                      {availableProducts.map((p) => {
                        const isSvc = Boolean(p.is_service || p.category === "Jasa");
                        return (
                          <SelectItem key={p.id} value={p.id} className="text-xs">
                            {p.name}{" "}
                            {isSvc
                              ? "(Layanan Jasa)"
                              : `(Stok: ${p.stock} ${p.unit})`}{" "}
                            — Rp {p.selling_price.toLocaleString("id-ID")}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Jumlah / Kuantitas</Label>
                  <Input
                    type="number"
                    min={1}
                    value={partQty}
                    onChange={(e) => setPartQty(Math.max(1, Number(e.target.value) || 1))}
                    className="h-9 text-xs font-bold w-28"
                  />
                </div>

                {selectedProductId && (
                  <div className="p-3 rounded-lg bg-muted/60 border text-[11px] space-y-1">
                    {(() => {
                      const p = availableProducts.find((item) => item.id === selectedProductId);
                      if (!p) return null;
                      const isSvc = Boolean(p.is_service || p.category === "Jasa");
                      return (
                        <>
                          <p className="font-semibold text-foreground">{p.name}</p>
                          <div className="flex justify-between text-muted-foreground">
                            <span>Kategori: {p.category}</span>
                            <span>
                              {isSvc ? (
                                <strong className="text-indigo-400">Layanan Jasa</strong>
                              ) : (
                                <>
                                  Sisa Stok: <strong className="text-foreground">{p.stock} {p.unit}</strong>
                                </>
                              )}
                            </span>
                          </div>
                          {!isSvc && p.stock === 0 && (
                            <p className="text-amber-500 font-medium">
                              Stok gudang saat ini 0 — tetap dapat ditambahkan ke estimasi tanpa memblokir input.
                            </p>
                          )}
                          <div className="flex justify-between pt-1 border-t border-border/40 font-semibold">
                            <span>Total Harga:</span>
                            <span className="text-emerald-400 font-bold">
                              Rp {(p.selling_price * partQty).toLocaleString("id-ID")}
                            </span>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                )}
              </>
            )}
          </div>

          <DialogFooter className="pt-2">
            <Button variant="outline" size="sm" onClick={() => setAddPartModalOpen(false)}>
              Batal
            </Button>
            <Button
              size="sm"
              onClick={handleAddSparepart}
              disabled={addingPartLoading || availableProducts.length === 0}
              className="gradient-primary"
            >
              {addingPartLoading ? "Menyimpan..." : "Tambahkan ke Estimasi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Unified Modal: Input Barang / Jasa Baru On-The-Fly -> Auto-Sync ke Master Stok & Tambah ke Tiket */}
      <UnifiedInventoryModal
        open={newPartModalOpen}
        onOpenChange={setNewPartModalOpen}
        mode="ticket_estimation"
        defaultQuantity={partQty}
        onSuccess={async (createdProd, qty) => {
          if (!order) return;
          const updated = await financeService.addSparepartToTicket(
            order,
            createdProd,
            qty || 1,
            user?.id
          );
          setTicketSpareparts(updated);
          setIsPureService(false);
          setEstimationCategory("sparepart");
          setOrder((prev: any) => ({
            ...prev,
            unit_checks: {
              ...(prev?.unit_checks || {}),
              _used_spareparts: updated,
              _is_pure_service: false,
            },
          }));
        }}
      />

      {/* Rollback Siap diAmbil → Perbaikan (All roles, mandatory note) */}
      <Dialog open={rollbackToPerbaikanOpen} onOpenChange={setRollbackToPerbaikanOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>↩ Rollback ke Perbaikan</DialogTitle>
            <DialogDescription>Kembalikan status jika ada masalah saat pengecekan unit.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Kembalikan status ke Perbaikan jika pelanggan menemukan masalah saat pengecekan unit di tempat.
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
              Pilih jenis pembatalan dan wajib isi alasan pembatalan. Stok sparepart yang terpakai akan dikembalikan otomatis.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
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
            <DialogDescription>Verifikasi kondisi komponen sebelum menyelesaikan perbaikan.</DialogDescription>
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
                    onCheckedChange={(checked) => setQcChecks((prev) => ({ ...prev, [comp]: !!checked }))}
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

      {/* Konfirmasi Siap Diambil Dialog (Auto-fill Rincian Servis & Masa Garansi) */}
      <Dialog open={invoiceOpen} onOpenChange={setInvoiceOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle className="h-5 w-5 text-emerald-500" />
              <span>Konfirmasi Siap Diambil & Rincian Servis</span>
            </DialogTitle>
            <DialogDescription>
              Periksa rincian biaya servis, komponen yang diganti, dan tentukan masa garansi untuk pelanggan sebelum unit siap diambil.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            {/* Bagian 1: Rincian Biaya Servis & Sparepart */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-foreground">Rincian Komponen & Jasa Servis</Label>
                <span className="text-[11px] text-muted-foreground">Otomatis terisi dari pengerjaan</span>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {invoiceItems.map((item, i) => (
                  <div key={i} className="flex gap-2 items-end p-2 rounded-lg bg-muted/40 border border-border/60">
                    <div className="flex-1 space-y-1">
                      <Label className="text-[10px] text-muted-foreground">Deskripsi Item / Jasa</Label>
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
                  onClick={() => setInvoiceItems([...invoiceItems, { description: "", amount: null }])}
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

            {/* Bagian 2: Ketentuan Masa Garansi */}
            <div className="space-y-2 pt-3 border-t border-border">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-foreground">Ketentuan Masa Garansi Servis</Label>
                <Badge variant="outline" className="text-[10px] text-purple-400 border-purple-500/40">
                  {warrantyDuration && warrantyDuration > 0 ? `${warrantyDuration} Hari` : "Tanpa Garansi"}
                </Badge>
              </div>

              {/* Chips Preset */}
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
                  onClick={() => {
                    setWarrantyPreset("kustom");
                  }}
                  className={`px-2 py-1.5 rounded-md text-[11px] font-medium border transition-all text-center ${
                    warrantyPreset === "kustom"
                      ? "bg-purple-600 text-white font-bold border-purple-600 shadow-sm"
                      : "bg-muted/40 hover:bg-muted border-border text-foreground"
                  }`}
                >
                  Kustom
                </button>
              </div>

              {/* Input Kustom Hari */}
              {warrantyPreset === "kustom" && (
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[11px] text-muted-foreground whitespace-nowrap">Jumlah Hari Garansi:</span>
                  <Input
                    type="number"
                    min={0}
                    value={warrantyDuration ?? ""}
                    onChange={(e) => setWarrantyDuration(Math.max(0, Number(e.target.value) || 0))}
                    className="h-8 text-xs font-bold w-24"
                    placeholder="0"
                  />
                  <span className="text-[11px] text-muted-foreground">hari</span>
                </div>
              )}

              {/* Catatan Garansi Opsional */}
              <div className="space-y-1 pt-1">
                <Label className="text-[11px] text-muted-foreground">Catatan Garansi (Opsional)</Label>
                <Input
                  value={warrantyNotes}
                  onChange={(e) => setWarrantyNotes(e.target.value)}
                  placeholder="Contoh: Garansi berlaku khusus pergantian IC Power & LCD"
                  className="h-8 text-xs"
                />
              </div>

              {/* Notice Garansi Belum Dihitung Mundur */}
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-muted-foreground leading-relaxed">
                ℹ️ <strong>Ketentuan Garansi:</strong> Durasi garansi baru tersimpan sebagai ketentuan tiket dan <strong>belum mulai dihitung mundur</strong>. Hitung mundur garansi akan otomatis aktif saat kasir Finance menerbitkan nota pembayaran.
              </div>
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button variant="outline" size="sm" onClick={() => setInvoiceOpen(false)}>
              Batal
            </Button>
            <Button onClick={saveInvoice} size="sm" className="gradient-primary font-semibold">
              Simpan & Ubah Status ke Siap Diambil
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
                  {["Non Garansi", "Garansi Toko", "Garansi Partner", "Install Software/Hardware"].map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {isLinkedCustomer ? (
              /* Linked customer: name/phone/email are read-only, managed via Kelola Pelanggan */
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
                  <Input value={order.customer_name} disabled readOnly className="bg-muted cursor-not-allowed opacity-70" />
                </div>
                <div className="space-y-2">
                  <Label>No HP / WhatsApp</Label>
                  <Input value={order.customer_phone} disabled readOnly className="bg-muted cursor-not-allowed opacity-70" />
                </div>
                <div className="space-y-2">
                  <Label>Email</Label>
                  <Input value={order.customer_email || ""} disabled readOnly className="bg-muted cursor-not-allowed opacity-70" />
                </div>
              </>
            ) : (
              /* Manual customer: editable */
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

      {/* Reactivate Dialog (Owner only) */}
      <Dialog open={reactivateOpen} onOpenChange={setReactivateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reaktivasi Tiket</DialogTitle>
            <DialogDescription>Aktifkan kembali tiket yang telah dibatalkan.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Tiket ini akan dikembalikan ke status <strong>Diterima</strong> dan masuk kembali ke antrean pengerjaan.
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

      {/* Notepad / Catatan Internal Dialog */}
      <Dialog open={notepadOpen} onOpenChange={setNotepadOpen}>
        <DialogContent className="max-w-md max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>📝 Catatan Internal</DialogTitle>
            <DialogDescription>Catatan hanya dapat dilihat oleh staf internal.</DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto space-y-3 min-h-0">
            {internalNotes.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">Belum ada catatan internal.</p>
            )}
            {internalNotes.map((note: any) => {
              const noteProfile = noteProfiles[note.user_id];
              const noteRole = noteRoles[note.user_id] || "unknown";
              const isMyNote = note.user_id === user?.id;
              return (
                <div
                  key={note.id}
                  className={`border rounded-lg p-3 space-y-1 ${isMyNote ? "border-primary/30 bg-primary/5" : "border-border"}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium">{noteProfile?.full_name || "Unknown"}</span>
                      {noteProfile?.username && (
                        <span className="text-[10px] text-muted-foreground">@{noteProfile.username}</span>
                      )}
                      <Badge className={`text-[9px] px-1 py-0 ${getRoleBadgeColor(noteRole)}`}>{noteRole}</Badge>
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
                <span className="font-medium text-foreground">{[order.device_brand, order.device_model].filter(Boolean).join(" ") || order.device_type || "-"}</span>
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
            <Button variant="outline" onClick={() => setAssignDialogOpen(false)} disabled={assigningTech}>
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
            <img src={lightboxUrl} alt="Preview" className="w-full max-h-[80vh] object-contain rounded-lg" />
          )}
        </DialogContent>
      </Dialog>

      {/* Hidden Global Inputs for Android OOM Tab Recovery (Must be outside Dialog portals) */}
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
              Tipe Servis: <span className="font-semibold text-foreground">{linkedModalTicket?.service_type || "-"}</span>
            </DialogDescription>
          </DialogHeader>

          {linkedModalTicket && (
            <div className="space-y-3 py-2 text-xs">
              <div className="p-3 rounded-lg border border-border bg-muted/40 space-y-1.5">
                <p className="font-semibold text-muted-foreground uppercase text-[10px] tracking-wide">Informasi Pelanggan</p>
                <div className="grid grid-cols-2 gap-1">
                  <div>
                    <span className="text-muted-foreground">Nama:</span>
                    <p className="font-medium text-foreground">{linkedModalTicket.customer_name}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">No HP:</span>
                    <p className="font-medium text-foreground">{linkedModalTicket.customer_phone}</p>
                  </div>
                </div>
                {linkedModalTicket.customer_email && (
                  <div>
                    <span className="text-muted-foreground">Email:</span>
                    <p className="font-medium text-foreground">{linkedModalTicket.customer_email}</p>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg border border-border bg-muted/40 space-y-1.5">
                <p className="font-semibold text-muted-foreground uppercase text-[10px] tracking-wide">Informasi Unit</p>
                <div className="grid grid-cols-2 gap-1">
                  <div>
                    <span className="text-muted-foreground">Perangkat:</span>
                    <p className="font-medium text-foreground">{[linkedModalTicket.device_brand, linkedModalTicket.device_model].filter(Boolean).join(" ") || linkedModalTicket.device_type || "-"}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Tanggal Masuk:</span>
                    <p className="font-medium text-foreground">{new Date(linkedModalTicket.created_at).toLocaleDateString("id-ID")}</p>
                  </div>
                </div>
                {linkedModalTicket.unit_condition && (
                  <div>
                    <span className="text-muted-foreground">Kondisi:</span>
                    <p className="font-medium text-foreground">{linkedModalTicket.unit_condition}</p>
                  </div>
                )}
                {linkedModalTicket.damage_description && (
                  <div>
                    <span className="text-muted-foreground">Deskripsi Kerusakan:</span>
                    <p className="font-medium text-foreground whitespace-pre-line">{linkedModalTicket.damage_description}</p>
                  </div>
                )}
                {linkedModalTicket.unit_accessories && (
                  <div>
                    <span className="text-muted-foreground">Kelengkapan:</span>
                    <p className="font-medium text-foreground">{linkedModalTicket.unit_accessories}</p>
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
      {/* One-Time Pop-up Modal Announcement: Penawaran Disetujui (ACC) */}
      <Dialog
        open={accAnnouncementOpen}
        onOpenChange={(open) => {
          if (!open) {
            handleDismissAccAnnouncement(false);
          }
        }}
      >
        <DialogContent className="max-w-md border-emerald-500/50">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-500">
              <PartyPopper className="h-5 w-5 shrink-0" />
              <span>🎉 Status Berubah ke "Disetujui Pelanggan"!</span>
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
                      <strong>Disetujui Pelanggan</strong> dan siap dilanjutkan ke pengerjaan fisik.
                    </>
                  ) : (
                    <>
                      Pelanggan telah menyetujui estimasi perbaikan melalui tautan resmi. Status tiket kini{" "}
                      <strong>Disetujui Pelanggan</strong> dan siap dilanjutkan ke pengerjaan fisik.
                    </>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Kunci status tiket telah dilepas. Anda dapat memilih status <strong>Dalam Pengerjaan (Perbaikan)</strong> hingga <strong>Siap diAmbil</strong>.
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

      {/* Pop-up Modal Error Peringatan: Absolute Lock Pending Penawaran Resmi */}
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
              <span>🔒 Aksi Ditolak: Tiket Terkunci Mutlak</span>
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 pt-2 text-xs sm:text-sm text-foreground">
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-foreground leading-relaxed">
                  Status tiket servis ini{" "}
                  <strong>tidak dapat diubah ke alur mana pun</strong> (termasuk
                  pembatalan/cancel) karena sedang dalam tahap{" "}
                  <strong>Pending Penawaran Resmi</strong> (
                  <span className="font-mono font-bold text-primary">
                    {lockedQuoteInfo?.quotation_number || "ZS/OFF-SVC"}
                  </span>
                  ).
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Seluruh persetujuan pengerjaan maupun pembatalan tiket{" "}
                  <strong className="text-foreground">
                    hanya dapat diproses melalui Sub-Dashboard Finance
                  </strong>{" "}
                  (atau respon resmi dokumen penawaran oleh pelanggan).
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
                  setOwnerSelectValue("");
                  navigate(
                    `/dashboard/finance/documents?tab=quotations${
                      previewTarget
                        ? `&previewId=${encodeURIComponent(previewTarget)}`
                        : ""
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

      {/* Owner-Only Modal: Edit Masa Garansi Tiket Status "Close" */}
      {hasRole("owner") && order.status === "Close" && (() => {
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
        const currentExpiry = (order as any).warranty_expiry || wChecks._warranty_expiry || null;
        const previewExpiryDate =
          editWarrantyDays > 0
            ? new Date(closedAtDate.getTime() + editWarrantyDays * 24 * 60 * 60 * 1000)
            : null;
        const unitLabel =
          [order.device_brand, order.device_model].filter(Boolean).join(" ") ||
          order.device_type ||
          "-";

        const handleSaveEditedWarranty = async () => {
          if (!hasRole("owner")) {
            toast.error("Hanya role Owner yang dapat mengubah masa garansi tiket Close.");
            return;
          }
          setSavingEditWarranty(true);
          try {
            const res = await financeService.updateClosedTicketWarranty({
              orderId: order.id,
              warrantyDays: editWarrantyDays,
              reason: editWarrantyReason,
              warrantyNotes: editWarrantyNotes,
            });
            setOrder((prev: any) =>
              prev
                ? {
                    ...prev,
                    warranty_duration: res.warranty_duration,
                    warranty_unit: res.warranty_unit,
                    warranty_expiry: res.warranty_expiry,
                    warranty_notes: res.warranty_notes,
                    warranty_updated_by: res.warranty_updated_by,
                    warranty_updated_at: res.warranty_updated_at,
                    unit_checks: res.unit_checks,
                  }
                : prev
            );
            toast.success(
              res.warranty_duration > 0
                ? `Masa garansi diperbarui menjadi ${res.warranty_duration} Hari & tersinkronisasi!`
                : "Masa garansi diubah menjadi Tanpa Garansi (0 Hari)!"
            );
            setEditWarrantyOpen(false);
            await fetchData();
          } catch (err: any) {
            toast.error(err?.message || "Gagal memperbarui masa garansi");
          } finally {
            setSavingEditWarranty(false);
          }
        };

        return (
          <Dialog open={editWarrantyOpen} onOpenChange={setEditWarrantyOpen}>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-primary" />
                  <span>Edit Masa Garansi (Khusus Owner)</span>
                </DialogTitle>
                <DialogDescription>
                  Revisi, tambah, atau hapus masa garansi pada tiket servis yang sudah berstatus Close. Perubahan otomatis tersinkron ke nota &amp; halaman tracking pelanggan.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-1 text-xs">
                {/* Info Referensi Tiket */}
                <div className="p-3 rounded-lg bg-muted/50 border space-y-1">
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">No. Tiket:</span>
                    <span className="font-mono font-bold text-foreground">#{order.ticket_number}</span>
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

                {/* Preset & Input Durasi Hari Baru */}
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
                        setEditWarrantyPreset([0, 7, 14, 30, 90].includes(val) ? String(val) : "kustom");
                      }}
                      className="h-9 w-32 text-xs font-bold"
                    />
                    <span className="text-xs text-muted-foreground font-medium">Hari Kalender (0 = Tanpa Garansi)</span>
                  </div>
                </div>

                {/* Live Preview Tanggal Berakhir Baru */}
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
                  <Label className="text-xs font-semibold">Catatan Ketentuan Garansi (Opsional)</Label>
                  <Input
                    value={editWarrantyNotes}
                    onChange={(e) => setEditWarrantyNotes(e.target.value)}
                    placeholder="Contoh: Garansi penggantian LCD (segel utuh)..."
                    className="h-9 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Alasan Revisi / Catatan Audit (Opsional)</Label>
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
      {/* AlertDialog Konfirmasi Selesai Dikerjakan (Sedang Dikerjakan -> Siap Diambil) */}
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
              Pastikan unit telah selesai diperbaiki dan lolos pengecekan. Ubah status menjadi Siap Diambil?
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
    </DashboardLayout>
  );
}

