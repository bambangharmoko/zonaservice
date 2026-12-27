import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useReconnectableChannel } from "@/hooks/useReconnectableChannel";
import { useAuth } from "@/contexts/AuthContext";
import {
  financeService,
  FinanceProduct,
  FinanceQuotation,
  TicketSparepart,
  getTicketPendingQuotation,
  getTicketApprovedQuotation,
  parseQuotationLockError,
} from "@/services/financeService";
import { buildServiceWhatsAppMessage, openDirectWhatsApp } from "@/lib/whatsapp";
import { runSupabaseQuery, isAbortLikeError } from "@/lib/resilientFetch";
import {
  STATUS_FLOW,
  INSTALL_STATUS_FLOW,
  POST_DIAGNOSIS_TARGET_STATUSES,
  isInstallServiceType,
  canCancelTicketForRole,
  canEditTicketEstimation,
  isEstimationLockedForTechnician,
  isInRepairStatus,
  isReadyForPickupStatus,
  validateDiagnosisItems,
  isTicketOverdue,
  isWaitingCustomerApprovalStatus,
} from "@/lib/ticketRules";

export interface InvoiceItem {
  description: string;
  amount: number | null;
}

export const QC_COMPONENTS = [
  "Speaker",
  "Camera",
  "Touchpad",
  "Keyboard",
  "Wi-Fi",
  "USB Port",
  "LCD Panel",
];

// IndexedDB for persisting photo File objects across page reloads (OOM Recovery)
const DB_NAME = "super_komputer_order_detail";
const STORE_NAME = "diagnosis_photos";

const openDB = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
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
        resolve(data.map((item: any) => item.file));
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

export const getRoleBadgeColor = (role: string) => {
  switch (role) {
    case "owner":
      return "bg-primary text-primary-foreground";
    case "admin":
      return "bg-accent text-accent-foreground";
    default:
      return "bg-muted text-muted-foreground";
  }
};

export function useOrderDetail() {
  const { ticketId } = useParams();
  const navigate = useNavigate();
  const { user, profile, hasRole } = useAuth();

  const [order, setOrder] = useState<any>(null);
  const [updates, setUpdates] = useState<any[]>([]);
  const [photos, setPhotos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const fetchRunRef = useRef(0);

  const resolvedId = order?.id as string | undefined;

  const [creatorName, setCreatorName] = useState<string>("-");
  const [creatorUsername, setCreatorUsername] = useState<string>("-");
  const [creatorRole, setCreatorRole] = useState<string>("-");
  const [assigneeName, setAssigneeName] = useState<string>("-");

  const [statusNote, setStatusNote] = useState(() => sessionStorage.getItem("draft_statusNote") || "");
  const [statusDialogOpen, setStatusDialogOpen] = useState(
    () => sessionStorage.getItem("draft_statusDialogOpen") === "true"
  );
  const [internalDiagNote, setInternalDiagNote] = useState(
    () => sessionStorage.getItem("draft_internalDiagNote") || ""
  );

  const [rollbackToPerbaikanOpen, setRollbackToPerbaikanOpen] = useState(false);
  const [rollbackNote, setRollbackNote] = useState("");

  const [warrantyDuration, setWarrantyDuration] = useState<number | null>(null);
  const [warrantyPreset, setWarrantyPreset] = useState<string>("manual");
  const [warrantyUnit, setWarrantyUnit] = useState<string>("hari");
  const [warrantyNotes, setWarrantyNotes] = useState("");
  const [pendingStatus, setPendingStatus] = useState(
    () => sessionStorage.getItem("draft_pendingStatus") || ""
  );

  const [editWarrantyOpen, setEditWarrantyOpen] = useState(false);
  const [editWarrantyDays, setEditWarrantyDays] = useState<number>(0);
  const [editWarrantyPreset, setEditWarrantyPreset] = useState<string>("0");
  const [editWarrantyNotes, setEditWarrantyNotes] = useState("");
  const [editWarrantyReason, setEditWarrantyReason] = useState("");
  const [savingEditWarranty, setSavingEditWarranty] = useState(false);

  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelType, setCancelType] = useState("Cancel by Customer");
  const [cancelReason, setCancelReason] = useState("");

  const [reactivateOpen, setReactivateOpen] = useState(false);
  const [reactivateReason, setReactivateReason] = useState("");

  const [qcDialogOpen, setQcDialogOpen] = useState(false);
  const [qcChecks, setQcChecks] = useState<Record<string, boolean>>({});
  const [qcNote, setQcNote] = useState("");

  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [invoiceItems, setInvoiceItems] = useState<InvoiceItem[]>([
    { description: "", amount: null },
  ]);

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

  const [enrichedUpdates, setEnrichedUpdates] = useState<any[]>([]);

  const [notepadOpen, setNotepadOpen] = useState(false);
  const [internalNotes, setInternalNotes] = useState<any[]>([]);
  const [newNote, setNewNote] = useState("");
  const [delayReason, setDelayReason] = useState("");
  const [savingDelayReason, setSavingDelayReason] = useState(false);
  const [sendingTechReminder, setSendingTechReminder] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteContent, setEditingNoteContent] = useState("");
  const [hasUnreadNotes, setHasUnreadNotes] = useState(false);

  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [confirmSpareParts, setConfirmSpareParts] = useState("");
  const [confirmEstCost, setConfirmEstCost] = useState<number>(0);
  const [confirmDuration, setConfirmDuration] = useState("");
  const [confirmDiagnosisData, setConfirmDiagnosisData] = useState("");

  const [ownerRollbackOpen, setOwnerRollbackOpen] = useState(false);
  const [ownerRollbackTarget, setOwnerRollbackTarget] = useState("");
  const [ownerRollbackNote, setOwnerRollbackNote] = useState("");
  const [reassignTechId, setReassignTechId] = useState<string>("");
  const [ownerSelectValue, setOwnerSelectValue] = useState<string>("");
  const [technicians, setTechnicians] = useState<any[]>([]);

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
  const [startingRepair, setStartingRepair] = useState(false);
  const [isStartWorkModalOpen, setIsStartWorkModalOpen] = useState(false);
  const [completeRepairConfirmOpen, setCompleteRepairConfirmOpen] = useState(false);
  const [completingRepair, setCompletingRepair] = useState(false);
  const [statusActionsHighlight, setStatusActionsHighlight] = useState(false);
  const statusActionsRef = useRef<HTMLDivElement>(null);
  const [availableProducts, setAvailableProducts] = useState<FinanceProduct[]>([]);
  const [addPartModalOpen, setAddPartModalOpen] = useState(false);
  const [newPartModalOpen, setNewPartModalOpen] = useState(false);
  const [stockSearchQuery, setStockSearchQuery] = useState("");
  const stockSearchInputRef = useRef<HTMLInputElement>(null);
  const [addingPartLoading, setAddingPartLoading] = useState(false);
  const [togglingPartId, setTogglingPartId] = useState<string | null>(null);
  const [estimateHighlight, setEstimateHighlight] = useState<boolean>(false);
  const estimateCardRef = useRef<HTMLDivElement>(null);

  const [linkedOriginalTicket, setLinkedOriginalTicket] = useState<any | null>(null);
  const [linkedWarrantyTickets, setLinkedWarrantyTickets] = useState<any[]>([]);
  const [linkedModalTicket, setLinkedModalTicket] = useState<any | null>(null);

  const [diagnosisPhotos, setDiagnosisPhotos] = useState<File[]>([]);
  const [uploadingDiagPhotos, setUploadingDiagPhotos] = useState(false);
  const photosRef = useRef<File[]>(diagnosisPhotos);

  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [selectedTechId, setSelectedTechId] = useState("");
  const [assigningTech, setAssigningTech] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const isCameraActiveRef = useRef(false);

  const [noteProfiles, setNoteProfiles] = useState<Record<string, any>>({});
  const [noteRoles, setNoteRoles] = useState<Record<string, string>>({});

  // Derived RBAC & Status Flags
  const isTechnician =
    hasRole("technician") &&
    !hasRole("admin") &&
    !hasRole("owner") &&
    !hasRole("finance");
  const isMyTicket = Boolean(order && isTechnician && order.assigned_technician === user?.id);
  const isWaitingCustomerApproval = isWaitingCustomerApprovalStatus(order?.status);
  const isOrderLate = order ? isTicketOverdue(order) : false;
  const isStaleTechnicianTicket = isMyTicket && isOrderLate;
  const hasDelayReason = Boolean(((order as any)?.update_delay_reason || delayReason).trim());
  const shouldLockStatusForDelayReason = isStaleTechnicianTicket && !hasDelayReason;

  const isInstallOrder = isInstallServiceType(order?.service_type);
  const activeStatusFlow: readonly string[] = isInstallOrder
    ? INSTALL_STATUS_FLOW
    : STATUS_FLOW;
  const currentIndex = order ? activeStatusFlow.indexOf(order.status) : -1;

  const isOwner = hasRole("owner");
  const isFinance = hasRole("finance");
  const isAdminOrOwner = hasRole("admin") || isOwner;
  const isFinanceOrOwner = isFinance || isOwner;
  const isFinanceOrAdmin = isFinance || isAdminOrOwner;
  const canCancelOrder = canCancelTicketForRole({
    status: order?.status,
    isOwner,
    isAdmin: hasRole("admin"),
    isFinance,
    isTechnician,
    assignedTechnicianId: order?.assigned_technician,
    currentUserId: user?.id,
  });
  const canOwnerFullOverride = Boolean(order && isOwner && order.status !== "Cancelled");
  const rollbackNeedsReassign = ownerRollbackTarget === "Diagnosa";
  const canEdit = Boolean(order && !isTechnician && order.status !== "Close");
  const isLinkedCustomer = order?.unit_checks?._is_linked_customer === true;
  const canEditTechnicalProgress = isTechnician && isMyTicket;
  const canCloseTicket = isFinanceOrOwner;
  const techMaxStatus = "Siap diAmbil";
  const isTechStatusBlocked = (targetStatus: string) =>
    isTechnician &&
    activeStatusFlow.indexOf(targetStatus) > activeStatusFlow.indexOf(techMaxStatus);
  const canReactivate = Boolean(order && isOwner && order.status === "Cancelled");
  const unitChecks = (order?.unit_checks || {}) as Record<string, boolean>;
  const pendingQuotationLock = order
    ? getTicketPendingQuotation(order, ticketQuotations)
    : null;
  const approvedQuotationBadge = order
    ? getTicketApprovedQuotation(order, ticketQuotations)
    : null;
  const canReassign = Boolean(
    order &&
      isAdminOrOwner &&
      !["Close", "Cancelled"].includes(order.status) &&
      order.assigned_technician
  );
  const isClosingStatus =
    pendingStatus === "Siap diAmbil" || pendingStatus === "Close";
  const isDiagnosaToKonfirmasi =
    order?.status === "Diagnosa" &&
    pendingStatus === "Menunggu Persetujuan Pelanggan";

  const latestTicketQuotation = useMemo(() => {
    if (!order) return null;
    const cached = (order.unit_checks as any)?._latest_quotation || null;
    if (Array.isArray(ticketQuotations) && ticketQuotations.length > 0) {
      const preferred =
        ticketQuotations.find(
          (q) => !q.is_invoiced && (q.status === "sent" || q.status === "draft")
        ) || ticketQuotations[0];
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
  }, [order, ticketQuotations]);

  const getNextStatusOptions = (): string[] => {
    if (!order) return [];
    if (isInstallOrder) {
      const idx = INSTALL_STATUS_FLOW.indexOf(order.status);
      if (idx >= 0 && idx < INSTALL_STATUS_FLOW.length - 1) {
        const next = INSTALL_STATUS_FLOW[idx + 1];
        if (next === "Cancelled") {
          const afterCancelled = INSTALL_STATUS_FLOW[idx + 2];
          return afterCancelled ? [afterCancelled] : [];
        }
        return [next];
      }
      return [];
    }
    if (order.status === "Diagnosa") {
      return ["Menunggu Persetujuan Pelanggan", "Menunggu Sparepart", "Perbaikan"];
    }
    if (order.status === "Menunggu Persetujuan Pelanggan") {
      return ["Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"];
    }
    if (order.status === "Disetujui Pelanggan") {
      return ["Perbaikan", "Menunggu Sparepart"];
    }
    if (order.status === "Perbaikan") {
      return ["Selesai"];
    }
    if (order.status === "Selesai") {
      return ["Siap diAmbil"];
    }
    if (["Siap diAmbil", "Siap Diambil", "Close", "Closed", "Diambil"].includes(order.status)) {
      return [];
    }
    if (currentIndex >= 0 && currentIndex < STATUS_FLOW.length - 1) {
      const next = STATUS_FLOW[currentIndex + 1];
      if (next === "Cancelled") {
        const afterCancelled = STATUS_FLOW[currentIndex + 2];
        return afterCancelled ? [afterCancelled] : [];
      }
      return [next];
    }
    return [];
  };

  const nextStatusOptions = getNextStatusOptions();
  const nextStatus = nextStatusOptions.length > 0 ? nextStatusOptions[0] : null;

  const filteredInventoryItems = useMemo(() => {
    const keyword = stockSearchQuery.trim().toLowerCase();
    if (!keyword) return availableProducts;
    return availableProducts.filter((item) => {
      const matchName = item.name?.toLowerCase().includes(keyword);
      const matchSku = item.sku?.toLowerCase().includes(keyword);
      const matchCategory = item.category?.toLowerCase().includes(keyword);
      const matchBrand = (item as any).brand?.toLowerCase?.().includes(keyword);
      return Boolean(matchName || matchSku || matchCategory || matchBrand);
    });
  }, [availableProducts, stockSearchQuery]);

  const isTechEstimationLocked = isEstimationLockedForTechnician(
    isTechnician,
    order?.status
  );
  const canEditEstimation = canEditTicketEstimation({
    status: order?.status,
    isOwner,
    isTechnician,
    isMyTicket,
  });

  const assertTechnicianProgressAccess = (): boolean => {
    if (!canEditTechnicalProgress) {
      toast.error(
        "Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui progres pengerjaan tiket servis."
      );
      return false;
    }
    return true;
  };

  const assertTechnicianEstimationMutable = (): boolean => {
    if (isOwner) {
      if (!canEditEstimation) {
        toast.error(
          "Akses Ditolak: Data tindakan & estimasi sudah dikunci pada status final tiket."
        );
        return false;
      }
      return true;
    }
    if (!assertTechnicianProgressAccess()) return false;
    if (isTechEstimationLocked) {
      toast.error(
        `Data tindakan & estimasi sudah dikunci pada status ${
          order?.status === "Siap diAmbil" ? "Siap Diambil" : order?.status
        } dan tidak dapat diubah lagi oleh Teknisi.`
      );
      return false;
    }
    return true;
  };

  const highlightEstimationCard = (msg: string): false => {
    toast.error(msg);
    setEstimateHighlight(true);
    window.setTimeout(() => setEstimateHighlight(false), 3500);
    estimateCardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    return false;
  };

  const getActiveEstimationItems = () =>
    ticketSpareparts
      .filter((p) => p.status !== "cancelled")
      .map((p) => ({
        name: p.product_name,
        qty: Number(p.quantity || 0),
        price: Number(p.selling_price || 0),
      }));

  const validatePostDiagnosisEstimation = (targetStatus?: string): boolean => {
    const check = validateDiagnosisItems(
      order?.status || "",
      targetStatus || "",
      getActiveEstimationItems()
    );
    if (!check.valid) {
      return highlightEstimationCard(
        check.message ||
          'Wajib mengisi minimal 1 item melalui "Pilih dari Stok" atau "+ Input Barang / Jasa Baru" sebelum keluar dari status Diagnosa.'
      );
    }
    if (
      targetStatus === "Menunggu Persetujuan Pelanggan" &&
      getActiveEstimationItems().length === 0
    ) {
      return highlightEstimationCard(
        'Wajib menambahkan minimal 1 item melalui "Pilih dari Stok" atau "+ Input Barang / Jasa Baru" sebelum meminta persetujuan pelanggan.'
      );
    }
    return true;
  };

  const validateEstimateForApproval = (): boolean =>
    validatePostDiagnosisEstimation("Menunggu Persetujuan Pelanggan");

  const fetchStaffIdentities = async (userIds: string[]) => {
    const uniqueIds = [...new Set(userIds.filter(Boolean))];
    if (uniqueIds.length === 0) {
      return {
        profileMap: {} as Record<string, any>,
        roleMap: {} as Record<string, string>,
      };
    }
    const { data, error } = await supabase.rpc("get_staff_identities", {
      _user_ids: uniqueIds,
    });
    if (error) {
      console.error("Failed to fetch staff identities", error);
      return {
        profileMap: {} as Record<string, any>,
        roleMap: {} as Record<string, string>,
      };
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
    const { data, error } = await supabase
      .from("service_updates")
      .insert(payload)
      .select("id")
      .single();
    if (error) throw error;

    if (!options?.skipPush) {
      let actionType = "status_update";
      const desc = payload.description || "";
      if (desc.startsWith("[ALASAN TERLAMBAT]")) actionType = "delay_reason";
      else if (desc.startsWith("[EDIT DATA]")) actionType = "edit_data";

      supabase.functions
        .invoke("notify-staff-update", {
          body: {
            update_id: data.id,
            order_id: payload.order_id,
            status: payload.status,
            updated_by: payload.updated_by,
            action: actionType,
            note_content: desc,
          },
        })
        .catch(console.error);
    }
    return { data, error };
  };

  const fetchData = async () => {
    if (!ticketId) return;
    const fetchRun = ++fetchRunRef.current;
    try {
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
          () => supabase.from("service_photos").select("*").eq("order_id", oid),
          { retries: 2, delayMs: 450 }
        ),
        financeService
          .getQuotationsByTicketId(oid, orderData.ticket_number || ticketId)
          .catch(() => [] as FinanceQuotation[]),
      ]);
      if (fetchRun !== fetchRunRef.current) return;

      setTicketQuotations(Array.isArray(linkedQuotesData) ? linkedQuotesData : []);
      if (orderData) {
        setOrder(orderData);
        setDelayReason((orderData as any).update_delay_reason || "");

        const checks = (orderData.unit_checks || {}) as Record<string, any>;
        setTicketSpareparts(financeService.getTicketSpareparts(orderData));

        const shouldShowAccPopup = Boolean(
          (orderData as any).show_acc_popup || checks._show_acc_popup
        );
        if (shouldShowAccPopup) {
          const linkedQuotesArr = Array.isArray(linkedQuotesData)
            ? linkedQuotesData
            : [];
          const approvedItem = getTicketApprovedQuotation(orderData, linkedQuotesArr);
          const accQuoteNo =
            checks._acc_popup_quotation_number ||
            approvedItem?.quotation_number ||
            checks._latest_quotation?.quotation_number ||
            "";
          setAccAnnouncementQuoteNo(accQuoteNo);
          setAccAnnouncementOpen(true);
          if (accToastShownRef.current !== orderData.id) {
            accToastShownRef.current = orderData.id;
            toast.success(
              `Tiket #${orderData.ticket_number} telah Disetujui Pelanggan! Silakan lanjutkan ke tahap pengerjaan fisik.`
            );
          }
        }

        const identityIds = [
          orderData.created_by,
          orderData.assigned_technician,
        ].filter(Boolean) as string[];
        const { profileMap: orderProfileMap, roleMap: orderRoleMap } =
          await fetchStaffIdentities(identityIds);

        const creatorProfile = orderProfileMap[orderData.created_by];
        setCreatorName(
          creatorProfile
            ? `${creatorProfile.full_name}${creatorProfile.username ? ` (@${creatorProfile.username})` : ""}`
            : "Unknown"
        );
        setCreatorUsername(creatorProfile?.username || "Unknown");
        setCreatorRole(orderRoleMap[orderData.created_by] || "unknown");

        if (orderData.assigned_technician) {
          const assigneeProfile = orderProfileMap[orderData.assigned_technician];
          setAssigneeName(
            assigneeProfile
              ? `${assigneeProfile.full_name}${assigneeProfile.username ? ` (@${assigneeProfile.username})` : ""}`
              : "Unknown"
          );
        } else {
          setAssigneeName("Belum ditugaskan");
        }
      } else {
        throw new Error("Tiket tidak ditemukan");
      }

      const rawUpdates = updatesData || [];
      const userIds = [...new Set(rawUpdates.map((u: any) => u.updated_by as string))];
      if (userIds.length > 0) {
        const { profileMap, roleMap } = await fetchStaffIdentities(userIds);
        setEnrichedUpdates(
          rawUpdates.map((u: any) => ({
            ...u,
            _user_name: profileMap[u.updated_by]?.full_name || "Unknown",
            _username: profileMap[u.updated_by]?.username || null,
            _role: roleMap[u.updated_by] || "unknown",
          }))
        );
      } else {
        setEnrichedUpdates(rawUpdates);
      }

      setUpdates(rawUpdates);
      setPhotos(photosData || []);

      if ((orderData as any).warranty_linked_ticket_id) {
        const { data: origTicket } = await supabase
          .from("service_orders")
          .select(
            "id, ticket_number, customer_name, customer_phone, customer_email, device_type, device_brand, device_model, service_type, status, created_at, unit_condition, damage_description, unit_accessories, final_cost"
          )
          .eq("id", (orderData as any).warranty_linked_ticket_id)
          .maybeSingle();
        if (fetchRun === fetchRunRef.current) setLinkedOriginalTicket(origTicket || null);
      } else {
        if (fetchRun === fetchRunRef.current) setLinkedOriginalTicket(null);
      }

      const { data: childWarranty } = await supabase
        .from("service_orders")
        .select(
          "id, ticket_number, customer_name, customer_phone, customer_email, device_type, device_brand, device_model, service_type, status, created_at, unit_condition, damage_description, unit_accessories, final_cost"
        )
        .eq("warranty_linked_ticket_id", oid)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });
      if (fetchRun === fetchRunRef.current) setLinkedWarrantyTickets(childWarranty || []);

      setFetchError(null);
    } catch (error) {
      if (fetchRun !== fetchRunRef.current || isAbortLikeError(error)) return;
      console.error("Failed to fetch order detail", error);
      setOrder((prevOrder: any) => {
        if (!prevOrder) {
          setFetchError(
            error instanceof Error ? error.message : "Koneksi terputus atau sesi habis"
          );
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
      content,
      is_read_by: [user.id],
    } as any);
    if (!error) {
      setNewNote("");
      toast.success("Catatan ditambahkan");
      fetchNotes();
      if (
        !content.startsWith("[Diagnosa Internal]") &&
        !content.startsWith("[Alasan Terlambat Update]")
      ) {
        supabase.functions
          .invoke("notify-staff-update", {
            body: {
              order_id: resolvedId,
              updated_by: user.id,
              action: "note_create",
              note_content: content,
            },
          })
          .catch((err) => console.error("Failed to send notepad notification", err));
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
      .update({ content, is_read_by: [user.id] } as any)
      .eq("id", noteId);
    if (!error) {
      setEditingNoteId(null);
      setEditingNoteContent("");
      toast.success("Catatan diperbarui");
      fetchNotes();
      if (
        !content.startsWith("[Diagnosa Internal]") &&
        !content.startsWith("[Alasan Terlambat Update]")
      ) {
        supabase.functions
          .invoke("notify-staff-update", {
            body: {
              order_id: resolvedId,
              updated_by: user.id,
              action: "note_update",
              note_content: content,
            },
          })
          .catch((err) => console.error("Failed to send notepad notification", err));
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

  // Lifecycle Effects
  useEffect(() => {
    photosRef.current = diagnosisPhotos;
    if (diagnosisPhotos.length > 0) savePhotosToDB(diagnosisPhotos);
    else clearPhotosFromDB();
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
    loadPhotosFromDB().then((restored) => {
      if (restored.length > 0) setDiagnosisPhotos(restored);
    });
  }, []);

  useEffect(() => {
    fetchData();
    fetchNotes();
    fetchTechnicians();
  }, [ticketId]);

  const buildOrderDetailChannel = useCallback(() => {
    const channel = supabase.channel(`order-detail-${ticketId}`);
    channel.on("postgres_changes", { event: "*", schema: "public", table: "service_orders" }, () => {
      fetchData();
    });
    channel.on("postgres_changes", { event: "*", schema: "public", table: "service_updates" }, () => {
      fetchData();
    });
    channel.on("postgres_changes", { event: "*", schema: "public", table: "service_photos" }, () => {
      fetchData();
    });
    channel.on("postgres_changes", { event: "*", schema: "public", table: "internal_notes" }, () => {
      fetchNotes();
    });
    channel.on("postgres_changes", { event: "*", schema: "public", table: "finance_quotations" }, () => {
      fetchData();
    });
    channel.on("postgres_changes", { event: "*", schema: "public", table: "finance_invoices" }, () => {
      fetchData();
    });
    return channel;
  }, [ticketId]);

  useReconnectableChannel(!!ticketId, buildOrderDetailChannel, () => {
    if (isCameraActiveRef.current) {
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

  useEffect(() => {
    const checkRecoveredFiles = () => {
      const cameraInput = document.getElementById("camera-input") as HTMLInputElement;
      if (cameraInput && cameraInput.files && cameraInput.files.length > 0) {
        setDiagnosisPhotos((prev) => [...prev, cameraInput.files![0]]);
      }
    };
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

  useEffect(() => {
    if (resolvedId) fetchNotes();
  }, [resolvedId, user]);

  useEffect(() => {
    const ids = [...new Set(internalNotes.map((n: any) => n.user_id as string))];
    if (ids.length === 0) return;

    const fetchNoteIdentities = async () => {
      const pMap: Record<string, any> = {};
      const rMap: Record<string, string> = {};
      for (const u of enrichedUpdates) {
        if (u._user_name && u._user_name !== "Unknown") {
          pMap[u.updated_by] = {
            id: u.updated_by,
            full_name: u._user_name,
            username: u._username,
          };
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

  // Spareparts & Inventory Handlers
  const handleOpenAddPart = async () => {
    if (!assertTechnicianEstimationMutable()) return;
    try {
      const prods = await financeService.getProducts();
      setAvailableProducts(prods);
      setStockSearchQuery("");
      setAddPartModalOpen(true);
      window.setTimeout(() => stockSearchInputRef.current?.focus(), 60);
    } catch {
      toast.error("Gagal memuat daftar stok barang");
    }
  };

  const handlePickStockProduct = async (prod: FinanceProduct) => {
    if (!assertTechnicianEstimationMutable()) return;
    if (!order || addingPartLoading) return;
    const isServiceItem = Boolean(prod.is_service || prod.category === "Jasa");
    const stockAvailable = Math.max(0, Number(prod.stock) || 0);
    if (!isServiceItem && stockAvailable <= 0) {
      toast.error(
        `Stok "${prod.name}" habis (0). Gunakan '+ Input Barang / Jasa Baru' untuk input manual.`
      );
      return;
    }

    setAddingPartLoading(true);
    try {
      const updated = await financeService.addSparepartToTicket(order, prod, 1, user?.id);
      setTicketSpareparts(updated);
      setOrder((prev: any) => ({
        ...prev,
        unit_checks: { ...(prev?.unit_checks || {}), _used_spareparts: updated },
      }));
      toast.success(
        isServiceItem
          ? `Layanan "${prod.name}" berhasil ditambahkan ke estimasi`
          : `Item "${prod.name}" ditambahkan ke estimasi (stok tersisa: ${Math.max(0, stockAvailable - 1)})`
      );
      setStockSearchQuery("");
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
    if (!assertTechnicianEstimationMutable()) return;
    if (!order) return;
    setTogglingPartId(sparepartId);
    try {
      const { updatedParts, estimatedCost } =
        await financeService.toggleTicketSparepartStatus(order, sparepartId, nextStatus);
      setTicketSpareparts(updatedParts);
      setOrder((prev: any) => ({
        ...prev,
        estimated_cost: estimatedCost,
        unit_checks: { ...(prev?.unit_checks || {}), _used_spareparts: updatedParts },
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
    if (!assertTechnicianEstimationMutable()) return;
    if (!order) return;
    try {
      const updated = await financeService.removeSparepartFromTicket(order, sparepartId);
      setTicketSpareparts(updated);
      setOrder((prev: any) => ({
        ...prev,
        unit_checks: { ...(prev?.unit_checks || {}), _used_spareparts: updated },
      }));
      toast.success("Sparepart dihapus dan stok barang dikembalikan");
    } catch (err: any) {
      toast.error(err.message || "Gagal menghapus sparepart");
    }
  };

  const handleAddNewCreatedProductToTicket = async (
    createdProd: FinanceProduct,
    qty: number
  ) => {
    setAvailableProducts((prev) => [
      createdProd,
      ...prev.filter((p) => p.id !== createdProd.id),
    ]);
    if (!order || !assertTechnicianEstimationMutable()) return;
    const updated = await financeService.addSparepartToTicket(
      order,
      createdProd,
      qty || 1,
      user?.id
    );
    setTicketSpareparts(updated);
    setOrder((prev: any) => ({
      ...prev,
      unit_checks: { ...(prev?.unit_checks || {}), _used_spareparts: updated },
    }));
  };

  const handleUpdateSparepartItem = async (
    sparepartId: string,
    updates: { quantity: number; selling_price: number }
  ) => {
    if (!assertTechnicianEstimationMutable()) return;
    if (!order) return;
    try {
      const updated = await financeService.updateTicketSparepartItem(
        order,
        sparepartId,
        updates
      );
      const nextTotal =
        updated
          .filter((p) => p.status !== "cancelled")
          .reduce(
            (sum, p) => sum + Number(p.selling_price || 0) * Number(p.quantity || 1),
            0
          ) + Number((order.unit_checks as any)?._service_labor_cost || 0);
      setTicketSpareparts(updated);
      setOrder((prev: any) => ({
        ...prev,
        estimated_cost: nextTotal,
        unit_checks: { ...(prev?.unit_checks || {}), _used_spareparts: updated },
      }));
      toast.success("Item estimasi berhasil diperbarui");
    } catch (err: any) {
      toast.error(err?.message || "Gagal memperbarui item estimasi");
      throw err;
    }
  };

  const handleSaveTicketActionNote = async (actionNote: string) => {
    if (!assertTechnicianEstimationMutable()) return;
    if (!order) return;
    try {
      const updatedChecks = await financeService.saveTicketActionNote(
        order,
        actionNote
      );
      setOrder((prev: any) => ({
        ...prev,
        unit_checks: updatedChecks,
      }));
      toast.success("Keterangan tindakan perbaikan berhasil disimpan");
    } catch (err: any) {
      toast.error(err?.message || "Gagal menyimpan keterangan tindakan perbaikan");
      throw err;
    }
  };

  // Locks & Error Handling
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
      quotation_number:
        quoteNum || pendingQuotationLock?.quotation_number || "ZS/OFF-SVC",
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

  const handleSupabaseStatusError = (
    err: any,
    fallbackPrefix = "Gagal update status"
  ): boolean => {
    const lockErr = parseQuotationLockError(err);
    if (lockErr) {
      openQuotationLockPopup(lockErr.quotationNumber, pendingQuotationLock?.id);
      return true;
    }
    toast.error(`${fallbackPrefix}: ${err?.message || "Terjadi kesalahan"}`);
    return false;
  };

  // Status Transition Handlers
  const handleConfirmStartWorkTarget = async (
    targetStatus: "Menunggu Sparepart" | "Perbaikan"
  ) => {
    if (!order || !user) return;
    if (!assertTechnicianProgressAccess()) return;
    if (triggerQuotationLockIfNeeded()) return;

    setIsStartWorkModalOpen(false);
    setStartingRepair(true);
    try {
      const nowIso = new Date().toISOString();
      const prevChecks = (order.unit_checks || {}) as Record<string, any>;
      const nextChecks = {
        ...prevChecks,
        _show_acc_popup: false,
        ...(targetStatus === "Perbaikan"
          ? { _repair_started_at: nowIso }
          : { _waiting_sparepart_started_at: nowIso }),
      };

      const { error: updateErr } = await supabase
        .from("service_orders")
        .update({
          status: targetStatus as any,
          show_acc_popup: false,
          update_delay_reason: null,
          updated_at: nowIso,
          unit_checks: nextChecks as any,
        } as any)
        .eq("id", order.id);

      if (updateErr) {
        const { error: fallbackErr } = await supabase
          .from("service_orders")
          .update({
            status: targetStatus as any,
            updated_at: nowIso,
            unit_checks: nextChecks as any,
          })
          .eq("id", order.id);

        if (fallbackErr) {
          handleSupabaseStatusError(fallbackErr);
          return;
        }
      }

      const logDesc =
        targetStatus === "Menunggu Sparepart"
          ? "[MENUNGGU SPAREPART] Pelanggan menyetujui estimasi. Teknisi menandai unit menunggu pengadaan/kedatangan sparepart (SLA normal 3 hari)."
          : "[MULAI PENGERJAAN] Teknisi mulai mengerjakan fisik unit setelah persetujuan pelanggan (Dalam Pengerjaan).";

      await insertServiceUpdate({
        order_id: order.id,
        status: targetStatus as any,
        description: logDesc,
        updated_by: user.id,
      });

      setOrder((prev: any) =>
        prev
          ? {
              ...prev,
              status: targetStatus,
              show_acc_popup: false,
              update_delay_reason: null,
              updated_at: nowIso,
              unit_checks: nextChecks,
            }
          : prev
      );

      toast.success(
        targetStatus === "Menunggu Sparepart"
          ? "Status diperbarui: Menunggu Sparepart (SLA normal 3 hari)."
          : "Status diperbarui: Unit dalam pengerjaan teknisi."
      );
      await fetchData();
    } catch (err: any) {
      handleSupabaseStatusError(err);
    } finally {
      setStartingRepair(false);
    }
  };

  const handleStartServiceClick = () => {
    if (!order || !user) return;
    if (!assertTechnicianProgressAccess()) return;
    if (triggerQuotationLockIfNeeded()) return;
    if (order.status === "Disetujui Pelanggan") {
      setIsStartWorkModalOpen(true);
      return;
    }
    void handleConfirmStartWorkTarget("Perbaikan");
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
        const explicitLegacyLabor = Number(currentChecks._service_labor_cost || 0);
        const actionNote = String(currentChecks._technician_action_note || "").trim();

        parts
          .filter((p) => p.status !== "cancelled")
          .forEach((p) => {
            resolvedItems.push({
              description: `${p.product_name}${p.quantity > 1 ? ` (x${p.quantity})` : ""}`,
              amount: p.selling_price * p.quantity,
            });
          });

        if (explicitLegacyLabor > 0 || (resolvedItems.length === 0 && actionNote)) {
          resolvedItems.push({
            description: actionNote ? `Jasa: ${actionNote}` : "Biaya Jasa Servis",
            amount: explicitLegacyLabor,
          });
        } else if (resolvedItems.length === 0) {
          resolvedItems.push({ description: "Biaya Jasa Servis", amount: 0 });
        }
      }

      const resolvedTotal = resolvedItems.reduce(
        (sum, item) => sum + Number(item.amount || 0),
        0
      );
      const nextChecks = { ...currentChecks, _ready_at: new Date().toISOString() };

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
      // Gunakan pop-up eks-Close (keterangan + ketentuan garansi pascaservis) untuk tahap akhir Siap Diambil
      const currentChecks = (order.unit_checks || {}) as Record<string, any>;
      const prevDur =
        typeof (order as any).warranty_duration === "number"
          ? (order as any).warranty_duration
          : typeof currentChecks._warranty_duration === "number"
            ? currentChecks._warranty_duration
            : null;
      setPendingStatus("Siap diAmbil");
      setWarrantyDuration(prevDur);
      setWarrantyPreset(
        prevDur === null
          ? "manual"
          : [7, 14, 30].includes(prevDur)
            ? String(prevDur)
            : "manual"
      );
      setWarrantyUnit("hari");
      setWarrantyNotes((order as any).warranty_notes || currentChecks._warranty_notes || "");
      setStatusNote("");
      setStatusDialogOpen(true);
      return;
    }

    if (order.status === "Siap diAmbil" && ns === "Close") {
      return;
    }

    if (
      order?.status === "Diagnosa" &&
      (POST_DIAGNOSIS_TARGET_STATUSES as readonly string[]).includes(ns)
    ) {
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
    await supabase
      .from("service_orders")
      .update({ estimated_cost: confirmEstCost })
      .eq("id", order.id);

    await insertServiceUpdate({
      order_id: order.id,
      status: order.status as any,
      description: confirmDesc,
      updated_by: user!.id,
    });

    const approvalToken = await financeService.ensureTicketApprovalToken(order);
    setOrder((prev: any) =>
      prev
        ? { ...prev, approval_token: approvalToken, approval_status: "pending" }
        : prev
    );

    const rawMsg = financeService.buildCustomerApprovalWhatsAppMessage(
      order,
      approvalToken,
      {
        totalCost: confirmEstCost,
        actionNote:
          confirmDiagnosisData ||
          `Item Estimasi: ${confirmSpareParts.trim()} (Estimasi durasi: ${confirmDuration.trim()})`,
      }
    );

    toast.success(
      "Rincian konfirmasi & link token verifikasi disimpan! Membuka WhatsApp."
    );
    setConfirmationOpen(false);
    fetchData();
    openDirectWhatsApp(order.customer_phone, rawMsg);
  };

  const handleSendCustomerApprovalWA = async () => {
    if (!order) return;
    try {
      const token = await financeService.ensureTicketApprovalToken(order);
      setOrder((prev: any) =>
        prev ? { ...prev, approval_token: token, approval_status: "pending" } : prev
      );
      const activeParts = ticketSpareparts.filter((p) => p.status !== "cancelled");
      const partsTotal = activeParts.reduce(
        (sum, p) => sum + p.selling_price * p.quantity,
        0
      );
      const legacyLabor = Number((order.unit_checks as any)?._service_labor_cost || 0);
      const totalEstimate = partsTotal + (activeParts.length === 0 ? legacyLabor : 0);
      const actionSummary =
        activeParts.length > 0
          ? activeParts.map((p) => `${p.product_name} (${p.quantity}x)`).join(", ")
          : undefined;
      const msg = financeService.buildCustomerApprovalWhatsAppMessage(order, token, {
        totalCost: totalEstimate > 0 ? totalEstimate : undefined,
        actionNote: actionSummary,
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
        prev ? { ...prev, approval_token: token, approval_status: "pending" } : prev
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
    if (!isOwner) {
      toast.error("Akses Ditolak: Perubahan status bebas hanya diizinkan untuk role Owner.");
      setOwnerRollbackOpen(false);
      return;
    }
    if (ownerRollbackTarget !== "Cancelled" && triggerQuotationLockIfNeeded()) return;
    if (!ownerRollbackTarget) return;
    if (
      order.status === "Diagnosa" &&
      (POST_DIAGNOSIS_TARGET_STATUSES as readonly string[]).includes(
        ownerRollbackTarget
      ) &&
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
      if (!canCancelOrder) {
        toast.error(
          "Akses Ditolak: Tiket yang sudah berstatus Close tidak dapat dibatalkan."
        );
        setOwnerRollbackOpen(false);
        return;
      }
      const nowIso = new Date().toISOString();
      const prevChecks = (order.unit_checks || {}) as Record<string, any>;
      const hasLatestQuote =
        prevChecks._latest_quotation && typeof prevChecks._latest_quotation === "object";
      const cancelChecks: Record<string, any> = {
        ...prevChecks,
        _used_spareparts: [],
        _is_quotation_locked: false,
        _show_acc_popup: false,
        _cancellation_reason: ownerRollbackNote.trim(),
        _warranty_duration: 0,
        _warranty_start_date: null,
        _warranty_expiry: null,
        _warranty_notes: null,
        ...(hasLatestQuote
          ? {
              _latest_quotation: {
                ...prevChecks._latest_quotation,
                status: "rejected",
                approval_source: "ticket_cancel",
                rejected_at: nowIso,
              },
            }
          : {}),
      };

      const { error: cancelErr } = await supabase
        .from("service_orders")
        .update({
          status: "Cancelled" as any,
          is_locked: false,
          show_acc_popup: false,
          warranty_duration: 0,
          warranty_expiry: null,
          warranty_notes: null,
          invoice_items: null,
          unit_checks: cancelChecks as any,
        } as any)
        .eq("id", order.id);

      if (cancelErr) {
        handleSupabaseStatusError(cancelErr, "Gagal membatalkan tiket");
        return;
      }

      try {
        await financeService.restoreCancelledTicketSpareparts(order, {
          skipOrderUpdate: true,
        });
      } catch (err) {
        console.warn("Gagal mengembalikan stok sparepart pembatalan:", err);
      }

      await financeService.rejectQuotationsOnTicketCancel(
        order.id,
        order.ticket_number,
        ownerRollbackNote.trim()
      );

      await insertServiceUpdate({
        order_id: order.id,
        status: "Cancelled" as any,
        description: `[OVERRIDE CANCEL oleh Owner] ${ownerRollbackNote.trim()}`,
        cancel_type: "Cancel by Zona Service",
        updated_by: user!.id,
      });

      toast.success(
        "Tiket dibatalkan (Cancel) & penawaran terkait (jika ada) otomatis Ditolak."
      );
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

    if (!isForward) {
      if (targetIndex < activeStatusFlow.indexOf("Selesai")) {
        const existingChecks = {
          ...((order.unit_checks as Record<string, any>) || {}),
        };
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
        reassignTechId && reassignTechId !== order.assigned_technician
          ? " | Teknisi diubah"
          : ""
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
    const newUnitChecks = { ...((order.unit_checks as Record<string, boolean>) || {}) };
    for (const [k, v] of Object.entries(qcChecks)) {
      newUnitChecks[`qc_${k}`] = v;
    }
    if (qcNote.trim()) {
      (newUnitChecks as any)["qc_note_text"] = qcNote.trim();
    }

    const { error: qcUpdateErr } = await supabase
      .from("service_orders")
      .update({ unit_checks: newUnitChecks as any, status: "Selesai" as any })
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
    if (order.status === "Diterima" && pendingStatus === "Diagnosa" && isAdminOrOwner) {
      const roleName = hasRole("owner") ? "Owner" : "Admin";
      toast.error(`Role ${roleName} tidak dapat melakukan aksi ini.`);
      setStatusDialogOpen(false);
      return;
    }

    if (
      order.status === "Diagnosa" &&
      pendingStatus &&
      (POST_DIAGNOSIS_TARGET_STATUSES as readonly string[]).includes(pendingStatus) &&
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
      const partsSummaryText = activeParts
        .map(
          (p) =>
            `${p.product_name} (${p.quantity}x @ Rp ${p.selling_price.toLocaleString("id-ID")})`
        )
        .join(", ");
      const autoPublicEstimateDescription = `[ESTIMASI BIAYA] Rincian Item & Jasa: ${partsSummaryText} | Total Estimasi: Rp ${partsTotal.toLocaleString("id-ID")}`;

      const currentChecksForCost = (order.unit_checks || {}) as Record<string, any>;
      const { error: syncCostErr } = await supabase
        .from("service_orders")
        .update({
          estimated_cost: partsTotal,
          unit_checks: {
            ...currentChecksForCost,
            _service_labor_cost: 0,
            _is_pure_service: false,
          } as any,
        })
        .eq("id", order.id);
      if (syncCostErr) {
        toast.error(syncCostErr.message || "Gagal menyinkronkan total estimasi");
        return;
      }

      if (isDiagnosaToKonfirmasi && diagnosisPhotos.length > 0) {
        setUploadingDiagPhotos(true);
        try {
          for (const file of diagnosisPhotos) {
            const ext = file.name.split(".").pop() || "jpg";
            const filePath = `${resolvedId}/diagnosa-${Date.now()}-${Math.random()
              .toString(36)
              .slice(2)}.${ext}`;
            const { error: uploadError } = await supabase.storage
              .from("unit-photos")
              .upload(filePath, file);
            if (uploadError) {
              toast.error(`Gagal upload foto: ${uploadError.message}`);
              continue;
            }
            const { data: urlData } = supabase.storage
              .from("unit-photos")
              .getPublicUrl(filePath);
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

      if (
        updateError &&
        /approval_token|approval_status/i.test(updateError.message || "")
      ) {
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
      const dur = Math.max(0, warrantyDuration);
      const targetFinalStatus = pendingStatus || "Siap diAmbil";
      const isPendingActivation = targetFinalStatus === "Siap diAmbil";
      const nowIso = new Date().toISOString();
      const expiryDate = new Date();
      if (dur > 0 && !isPendingActivation) {
        if (warrantyUnit === "bulan")
          expiryDate.setMonth(expiryDate.getMonth() + dur);
        else expiryDate.setDate(expiryDate.getDate() + dur);
      }
      const expiryIso = dur > 0 && !isPendingActivation ? expiryDate.toISOString() : null;
      const startIso = dur > 0 && !isPendingActivation ? nowIso : null;

      const currentChecks = (order.unit_checks || {}) as Record<string, any>;
      const existingItems = Array.isArray((order as any).invoice_items)
        ? ((order as any).invoice_items as InvoiceItem[])
        : [];
      let resolvedItems: InvoiceItem[] = existingItems.filter(
        (i) => i?.description && typeof i.amount === "number"
      );

      if (resolvedItems.length === 0) {
        const parts = (currentChecks._used_spareparts || []) as TicketSparepart[];
        const explicitLegacyLabor = Number(currentChecks._service_labor_cost || 0);
        const actionNote = String(currentChecks._technician_action_note || "").trim();

        parts
          .filter((p) => p.status !== "cancelled")
          .forEach((p) => {
            resolvedItems.push({
              description: `${p.product_name}${p.quantity > 1 ? ` (x${p.quantity})` : ""}`,
              amount: p.selling_price * p.quantity,
            });
          });

        if (explicitLegacyLabor > 0 || (resolvedItems.length === 0 && actionNote)) {
          resolvedItems.push({
            description: actionNote ? `Jasa: ${actionNote}` : "Biaya Jasa Servis",
            amount: explicitLegacyLabor,
          });
        } else if (resolvedItems.length === 0) {
          resolvedItems.push({ description: "Biaya Jasa Servis", amount: 0 });
        }
      }

      const resolvedTotal = resolvedItems.reduce(
        (sum, item) => sum + Number(item.amount || 0),
        0
      );

      const updatedChecks = {
        ...currentChecks,
        _warranty_duration: dur,
        _warranty_unit: warrantyUnit,
        _warranty_notes: warrantyNotes.trim() || null,
        _warranty_start_date: startIso,
        _warranty_expiry: expiryIso,
        _ready_at: currentChecks._ready_at || nowIso,
      };

      const updateData: any = {
        status: targetFinalStatus as any,
        warranty_duration: dur,
        warranty_unit: warrantyUnit,
        warranty_notes: warrantyNotes.trim() || null,
        warranty_expiry: expiryIso,
        unit_checks: updatedChecks as any,
        invoice_items: resolvedItems as any,
        final_cost:
          typeof order.final_cost === "number" && order.final_cost > 0
            ? order.final_cost
            : resolvedTotal,
      };

      const { error: updateError } = await supabase
        .from("service_orders")
        .update(updateData)
        .eq("id", order.id);
      if (updateError) {
        handleSupabaseStatusError(updateError, "Gagal menyimpan status akhir tiket");
        return;
      }

      const warrantyLabel =
        dur > 0 ? `Garansi: ${dur} ${warrantyUnit}` : "Tanpa Garansi";
      const defaultDesc =
        targetFinalStatus === "Siap diAmbil"
          ? `Unit selesai diperbaiki dan siap diambil oleh pelanggan (${warrantyLabel}${warrantyNotes.trim() ? ` - ${warrantyNotes.trim()}` : ""})`
          : "Unit telah diambil oleh pelanggan";

      await insertServiceUpdate({
        order_id: order.id,
        status: targetFinalStatus as any,
        description: statusNote.trim() || defaultDesc,
        updated_by: user!.id,
      });
      toast.success(
        targetFinalStatus === "Siap diAmbil"
          ? "Status diperbarui ke Siap Diambil (Tahap Akhir)."
          : `Status diupdate ke ${targetFinalStatus}`
      );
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

    if (!statusNote.trim()) {
      toast.error("Keterangan wajib diisi!");
      return;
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
        "Akses Ditolak: Anda tidak memiliki izin untuk membatalkan tiket pada status ini."
      );
      setCancelDialogOpen(false);
      return;
    }
    if (!cancelReason.trim()) {
      toast.error("Alasan pembatalan wajib diisi!");
      return;
    }

    const nowIso = new Date().toISOString();
    const prevChecks = (order.unit_checks || {}) as Record<string, any>;
    const hasLatestQuote =
      prevChecks._latest_quotation && typeof prevChecks._latest_quotation === "object";
    const cancelChecks: Record<string, any> = {
      ...prevChecks,
      _used_spareparts: [],
      _is_quotation_locked: false,
      _show_acc_popup: false,
      _cancellation_reason: cancelReason.trim(),
      _warranty_duration: 0,
      _warranty_start_date: null,
      _warranty_expiry: null,
      _warranty_notes: null,
      ...(hasLatestQuote
        ? {
            _latest_quotation: {
              ...prevChecks._latest_quotation,
              status: "rejected",
              approval_source: "ticket_cancel",
              rejected_at: nowIso,
            },
          }
        : {}),
    };

    const exitCustomerApprovalReset =
      order.status === "Menunggu Persetujuan Pelanggan"
        ? { update_delay_reason: null, updated_at: nowIso }
        : { updated_at: nowIso };

    let { error: cancelErr } = await supabase
      .from("service_orders")
      .update({
        status: "Cancelled",
        is_locked: false,
        show_acc_popup: false,
        warranty_duration: 0,
        warranty_expiry: null,
        warranty_notes: null,
        invoice_items: null,
        unit_checks: cancelChecks as any,
        ...exitCustomerApprovalReset,
      } as any)
      .eq("id", order.id);

    if (
      cancelErr &&
      /is_locked|show_acc_popup|update_delay_reason/i.test(cancelErr.message || "")
    ) {
      const retry = await supabase
        .from("service_orders")
        .update({
          status: "Cancelled",
          warranty_duration: 0,
          warranty_expiry: null,
          warranty_notes: null,
          unit_checks: cancelChecks as any,
        } as any)
        .eq("id", order.id);
      cancelErr = retry.error;
    }

    if (cancelErr) {
      handleSupabaseStatusError(cancelErr, "Gagal membatalkan tiket");
      return;
    }

    try {
      await financeService.restoreCancelledTicketSpareparts(order, {
        skipOrderUpdate: true,
      });
    } catch (err) {
      console.warn("Gagal mengembalikan stok sparepart pembatalan:", err);
    }

    const rejectedCount = await financeService.rejectQuotationsOnTicketCancel(
      order.id,
      order.ticket_number,
      cancelReason.trim()
    );

    const quoteCancelDesc =
      pendingQuotationLock?.quotation_number || rejectedCount > 0
        ? ` | Penawaran ${pendingQuotationLock?.quotation_number || ""} otomatis berstatus Ditolak.`
        : "";

    await insertServiceUpdate({
      order_id: order.id,
      status: "Cancelled" as any,
      description: `${cancelReason.trim()}${quoteCancelDesc}`,
      cancel_type: cancelType,
      updated_by: user!.id,
    });
    toast.success(
      pendingQuotationLock || rejectedCount > 0
        ? "Tiket dibatalkan & Surat Penawaran terkait otomatis diubah menjadi Ditolak"
        : "Pesanan dibatalkan & stok sparepart (jika ada) telah dikembalikan"
    );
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
      .filter(
        (i) =>
          i.description.trim() &&
          i.amount !== null &&
          Number.isFinite(i.amount) &&
          i.amount >= 0
      )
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
      _warranty_expiry: null,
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
      description: `Rincian servis disimpan & unit Siap Diambil. Total: Rp ${total.toLocaleString(
        "id-ID"
      )} (Ketentuan Garansi: ${dur > 0 ? `${dur} Hari` : "Tanpa Garansi"}${
        warrantyNotes ? ` - ${warrantyNotes.trim()}` : ""
      })`,
      updated_by: user!.id,
    });

    toast.success(
      "Rincian servis & ketentuan garansi disimpan. Status diupdate ke Siap Diambil."
    );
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
      updatePayload.customer_name = editForm.customer_name;
      updatePayload.customer_phone = editForm.customer_phone;
      updatePayload.customer_email = editForm.customer_email || null;
    }

    await supabase.from("service_orders").update(updatePayload).eq("id", order.id);

    const changes: string[] = [];
    if (!isLinkedCustomer) {
      if (editForm.customer_name !== order.customer_name) changes.push("Nama Pelanggan");
      if (editForm.customer_phone !== order.customer_phone) changes.push("No. Telepon");
      if ((editForm.customer_email || "") !== (order.customer_email || ""))
        changes.push("Email");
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
        description: `[PENUGASAN TEKNISI] Tiket diambil dan dikerjakan oleh ${
          profile?.full_name || "Teknisi"
        }`,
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
      const targetName = targetTech
        ? `${targetTech.full_name}${targetTech.username ? ` (@${targetTech.username})` : ""}`
        : "Teknisi";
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
            ? `[REASSIGN TEKNISI] Tiket dialihkan kepada ${targetName} oleh ${
                profile?.full_name || "Staff"
              }`
            : `[PENUGASAN TEKNISI] Tiket ditugaskan kepada ${targetName} oleh ${
                profile?.full_name || "Staff"
              }`,
          updated_by: user.id,
        },
        { skipPush: true }
      );

      supabase.functions
        .invoke("notify-staff-update", {
          body: {
            order_id: order.id,
            status: order.status,
            action: "ticket_assigned",
            updated_by: user.id,
            assigned_to: selectedTechId,
          },
        })
        .catch((err) => console.error("Failed to notify assigned technician", err));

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
    if (!order) return;
    const msg = buildServiceWhatsAppMessage(order, {
      ticketSpareparts,
    });
    openDirectWhatsApp(order.customer_phone, msg);
  };

  const openNotepad = () => {
    setNotepadOpen(true);
    markNotesAsRead();
  };

  const saveDelayReason = async () => {
    if (!assertTechnicianProgressAccess()) return;
    if (order?.status === "Menunggu Persetujuan Pelanggan") {
      toast.info(
        "Alasan keterlambatan tidak diperlukan saat status Menunggu Persetujuan Pelanggan."
      );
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

  const sendTechReminder = async () => {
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
  };

  const openOwnerEditWarrantyModal = (
    currentWarrantyDays: number,
    currentWarrantyNotes: string
  ) => {
    if (!hasRole("owner")) return;
    const daysVal = Math.max(0, Number(currentWarrantyDays) || 0);
    setEditWarrantyDays(daysVal);
    setEditWarrantyPreset(
      [0, 7, 14, 30, 90].includes(daysVal) ? String(daysVal) : "kustom"
    );
    setEditWarrantyNotes(currentWarrantyNotes || "");
    setEditWarrantyReason("");
    setEditWarrantyOpen(true);
  };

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

  const openAssignDialog = (initialTechId = "") => {
    fetchTechnicians();
    setSelectedTechId(initialTechId);
    setAssignDialogOpen(true);
  };

  const openOwnerRollbackForTarget = (target: string) => {
    setOwnerSelectValue(target);
    if (target !== "Cancelled" && triggerQuotationLockIfNeeded()) {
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
      (POST_DIAGNOSIS_TARGET_STATUSES as readonly string[]).includes(target) &&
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
  };

  return {
    navigate,
    user,
    hasRole,
    order,
    updates,
    photos,
    loading,
    fetchError,
    setFetchError,
    setLoading,
    fetchData,
    creatorName,
    creatorUsername,
    creatorRole,
    assigneeName,
    statusNote,
    setStatusNote,
    statusDialogOpen,
    setStatusDialogOpen,
    internalDiagNote,
    setInternalDiagNote,
    rollbackToPerbaikanOpen,
    setRollbackToPerbaikanOpen,
    rollbackNote,
    setRollbackNote,
    warrantyDuration,
    setWarrantyDuration,
    warrantyPreset,
    setWarrantyPreset,
    warrantyUnit,
    setWarrantyUnit,
    warrantyNotes,
    setWarrantyNotes,
    pendingStatus,
    setPendingStatus,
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
    openOwnerEditWarrantyModal,
    handleSaveEditedWarranty,
    cancelDialogOpen,
    setCancelDialogOpen,
    cancelType,
    setCancelType,
    cancelReason,
    setCancelReason,
    reactivateOpen,
    setReactivateOpen,
    reactivateReason,
    setReactivateReason,
    qcDialogOpen,
    setQcDialogOpen,
    qcChecks,
    setQcChecks,
    qcNote,
    setQcNote,
    invoiceOpen,
    setInvoiceOpen,
    invoiceItems,
    setInvoiceItems,
    editOpen,
    setEditOpen,
    editForm,
    setEditForm,
    enrichedUpdates,
    notepadOpen,
    setNotepadOpen,
    internalNotes,
    newNote,
    setNewNote,
    delayReason,
    setDelayReason,
    savingDelayReason,
    sendingTechReminder,
    sendTechReminder,
    editingNoteId,
    setEditingNoteId,
    editingNoteContent,
    setEditingNoteContent,
    hasUnreadNotes,
    confirmationOpen,
    setConfirmationOpen,
    confirmSpareParts,
    setConfirmSpareParts,
    confirmEstCost,
    setConfirmEstCost,
    confirmDuration,
    setConfirmDuration,
    confirmDiagnosisData,
    ownerRollbackOpen,
    setOwnerRollbackOpen,
    ownerRollbackTarget,
    setOwnerRollbackTarget,
    ownerRollbackNote,
    setOwnerRollbackNote,
    reassignTechId,
    setReassignTechId,
    ownerSelectValue,
    setOwnerSelectValue,
    technicians,
    ticketSpareparts,
    quotationLockModalOpen,
    setQuotationLockModalOpen,
    lockedQuoteInfo,
    accAnnouncementOpen,
    accAnnouncementQuoteNo,
    startingRepair,
    isStartWorkModalOpen,
    setIsStartWorkModalOpen,
    completeRepairConfirmOpen,
    setCompleteRepairConfirmOpen,
    completingRepair,
    statusActionsHighlight,
    statusActionsRef,
    addPartModalOpen,
    setAddPartModalOpen,
    newPartModalOpen,
    setNewPartModalOpen: (open: boolean) => {
      if (open && !assertTechnicianEstimationMutable()) return;
      setNewPartModalOpen(open);
    },
    isTechEstimationLocked,
    stockSearchQuery,
    setStockSearchQuery,
    stockSearchInputRef,
    addingPartLoading,
    togglingPartId,
    estimateHighlight,
    estimateCardRef,
    filteredInventoryItems,
    linkedOriginalTicket,
    linkedWarrantyTickets,
    linkedModalTicket,
    setLinkedModalTicket,
    diagnosisPhotos,
    setDiagnosisPhotos,
    uploadingDiagPhotos,
    assignDialogOpen,
    setAssignDialogOpen,
    selectedTechId,
    setSelectedTechId,
    assigningTech,
    lightboxUrl,
    setLightboxUrl,
    isCameraActiveRef,
    noteProfiles,
    noteRoles,
    isTechnician,
    isMyTicket,
    isWaitingCustomerApproval,
    isOrderLate,
    isStaleTechnicianTicket,
    shouldLockStatusForDelayReason,
    activeStatusFlow,
    currentIndex,
    isOwner,
    isFinance,
    isAdminOrOwner,
    isFinanceOrAdmin,
    canCancelOrder,
    canOwnerFullOverride,
    rollbackNeedsReassign,
    canEdit,
    isLinkedCustomer,
    canEditTechnicalProgress,
    canEditEstimation,
    canCloseTicket,
    isTechStatusBlocked,
    canReactivate,
    unitChecks,
    pendingQuotationLock,
    approvedQuotationBadge,
    latestTicketQuotation,
    canReassign,
    isClosingStatus,
    isDiagnosaToKonfirmasi,
    nextStatusOptions,
    isInRepairStatus,
    isReadyForPickupStatus,
    handleOpenAddPart,
    handlePickStockProduct,
    handleToggleSparepartStatus,
    handleRemoveSparepart,
    handleAddNewCreatedProductToTicket,
    handleUpdateSparepartItem,
    handleSaveTicketActionNote,
    handleDismissAccAnnouncement,
    triggerQuotationLockIfNeeded,
    handleStartServiceClick,
    handleConfirmStartWorkTarget,
    handleCompleteUnitRepair,
    handleNextStatus,
    submitConfirmation,
    handleSendCustomerApprovalWA,
    handleCopyApprovalLink,
    rollbackSiapToPerbaikan,
    confirmOwnerRollback,
    confirmQcAndComplete,
    confirmStatusUpdate,
    confirmCancel,
    confirmReactivate,
    handleCancelledToClose,
    saveInvoice,
    handleEdit,
    saveEdit,
    handleSelfAssign,
    confirmAssignOrReassign,
    openAssignDialog,
    openOwnerRollbackForTarget,
    sendWhatsApp,
    openNotepad,
    saveDelayReason,
    submitNote,
    updateNote,
    deleteNote,
    clearDrafts,
    fetchTechnicians,
    openConfirmationModal: () => {
      const diagUpdate = [...updates]
        .reverse()
        .find((u) => u.status === "Menunggu Persetujuan Pelanggan" && u.description);
      const activeParts = ticketSpareparts.filter((p) => p.status !== "cancelled");
      const itemsSummary = activeParts
        .map((p) => `${p.product_name} (x${p.quantity})`)
        .join(", ");
      setConfirmDiagnosisData(diagUpdate?.description || itemsSummary || "Tidak ada data diagnosa");
      setConfirmSpareParts(itemsSummary);
      const partsTotal = activeParts.reduce(
        (sum, p) => sum + p.selling_price * p.quantity,
        0
      );
      const legacyLabor = Number((order?.unit_checks as any)?._service_labor_cost || 0);
      setConfirmEstCost(partsTotal + (activeParts.length === 0 ? legacyLabor : 0));
      setConfirmDuration("");
      setConfirmationOpen(true);
    },
  };
}

export type OrderDetailContextValue = ReturnType<typeof useOrderDetail>;
