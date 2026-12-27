import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import { supabase } from "@/integrations/supabase/client";
import type { Enums } from "@/integrations/supabase/types";
import { useAuth } from "@/contexts/AuthContext";
import { useReconnectableChannel } from "@/hooks/useReconnectableChannel";
import { useSessionStorageState } from "@/hooks/useSessionStorageState";
import { useUpdateEffect } from "@/hooks/useUpdateEffect";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/StatusBadge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BarcodeScanner } from "@/components/BarcodeScanner";
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogFooter, AlertDialogAction, AlertDialogCancel, AlertDialogDescription,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Search, Plus, MessageCircle, Eye, Hand, X, XCircle, ChevronLeft, ChevronRight, RefreshCw, ClipboardList, PackageCheck, AlertTriangle, QrCode, Wrench, Lock, CheckCircle, ArrowUpDown } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { buildServiceWhatsAppMessage, openDirectWhatsApp } from "@/lib/whatsapp";
import { runSupabaseQuery, isAbortLikeError } from "@/lib/resilientFetch";
import { canCancelTicketForRole } from "@/lib/ticketRules";
import { financeService } from "@/services/financeService";

interface Order {
  id: string;
  ticket_number: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  device_type: string | null;
  device_brand: string | null;
  device_model: string | null;
  service_type: string | null;
  unit_condition: unknown;
  unit_accessories: string | null;
  unit_checks?: Record<string, unknown> | null;
  status: string;
  created_at: string | null;
  updated_at: string | null;
  warranty_expiry: string | null;
  assigned_technician: string | null;
  is_picked_up: boolean;
  update_delay_reason?: string | null;
}

type ServiceStatus = Enums<"service_status">;

function safeFormatText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value.map((item) => safeFormatText(item)).filter(Boolean).join(", ");
  }
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => (typeof v === "boolean" ? k : `${k}: ${String(v)}`))
      .join(", ");
  }
  return String(value);
}

function safeTimeMs(value: unknown): number {
  if (!value) return 0;
  const ms = new Date(String(value)).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function safeDateLabel(value: unknown): string {
  const ms = safeTimeMs(value);
  return ms > 0 ? new Date(ms).toLocaleDateString("id-ID") : "-";
}

const FILTER_LABELS: Record<string, string> = {
  all: "Semua Pesanan",
  in_progress: "Dalam Proses",
  completed: "Running Test",
  running_test: "Running Test",
  stale: "Belum Diupdate 24j",
  awaiting_pickup_stale: "Belum Diambil 24j",
  under_warranty: "Dalam Garansi",
  cancel: "Cancel",
};

const ITEMS_PER_PAGE = 6;
const FETCH_TIMEOUT_MS = 8000;

const isInstallServiceType = (serviceType?: string) => {
  if (!serviceType) return false;
  return serviceType.includes("Install Software") || serviceType.includes("Install Hardware");
};

function PaginationControls({ currentPage, totalPages, onPageChange }: { currentPage: number; totalPages: number; onPageChange: (p: number) => void }) {
  if (totalPages <= 1) return null;

  const pages: (number | "...")[] = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (currentPage > 3) pages.push("...");
    for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) pages.push(i);
    if (currentPage < totalPages - 2) pages.push("...");
    pages.push(totalPages);
  }

  return (
    <div className="flex items-center justify-center gap-1 pt-4">
      <Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => onPageChange(currentPage - 1)}>
        <ChevronLeft className="h-4 w-4" />
      </Button>
      {pages.map((p, i) =>
        p === "..." ? (
          <span key={`e${i}`} className="px-2 text-muted-foreground">...</span>
        ) : (
          <Button key={p} variant={p === currentPage ? "default" : "outline"} size="sm" className="min-w-[36px]" onClick={() => onPageChange(p)}>
            {p}
          </Button>
        )
      )}
      <Button variant="outline" size="sm" disabled={currentPage === totalPages} onClick={() => onPageChange(currentPage + 1)}>
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [search, setSearch] = useSessionStorageState("orders_search", "");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [currentPage, setCurrentPage] = useSessionStorageState("orders_page", 1);
  const fetchRunRef = useRef(0);
  const { user, hasRole, loading: authLoading, isApproved } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const isTechnician =
    hasRole("technician") &&
    !hasRole("admin") &&
    !hasRole("owner") &&
    !hasRole("finance");
  const [activeTab, setActiveTab] = useSessionStorageState("orders_tab", isTechnician ? "mine" : "open");
  const [staffTab, setStaffTab] = useSessionStorageState<"active" | "closed">("orders_staff_tab", "active");
  const [sortOrder, setSortOrder] = useSessionStorageState<"newest" | "oldest">("orders_sort_order", "newest");
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [claimConfirmOpen, setClaimConfirmOpen] = useState(false);
  const [cancelTargetOrder, setCancelTargetOrder] = useState<Order | null>(null);
  const [cancelType, setCancelType] = useState("Cancel by Customer");
  const [cancelReason, setCancelReason] = useState("");
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const activeFilter = searchParams.get("filter") || "";
  const hasLoadedRef = useRef(false);
  const fetchOrders = useCallback(async () => {
    if (authLoading || !user || !isApproved) return;

    const fetchRun = ++fetchRunRef.current;
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, FETCH_TIMEOUT_MS);

    try {
      const data = await runSupabaseQuery(
        () => {
          let query = supabase
            .from("service_orders")
            .select("id, ticket_number, customer_name, customer_phone, device_type, device_brand, device_model, service_type, unit_condition, unit_accessories, status, created_at, updated_at, warranty_expiry, assigned_technician, is_picked_up, update_delay_reason")
            .is("deleted_at", null)
            .abortSignal(controller.signal);

          if (activeFilter === "cancel") {
            query = query.eq("status", "Cancelled").eq("is_picked_up", false);
          }

          if (!isTechnician) {
            return query.order("created_at", { ascending: sortOrder === "oldest" });
          }

          return query.order(activeFilter === "in_progress" ? "updated_at" : "created_at", { ascending: activeFilter === "in_progress" });
        },
        { retries: 1, delayMs: 400, timeoutMs: FETCH_TIMEOUT_MS, signal: controller.signal }
      );
      if (fetchRun !== fetchRunRef.current) return;
      setOrders(Array.isArray(data) ? (data as unknown as Order[]) : []);
      setFetchError(null);
      hasLoadedRef.current = true;
    } catch (error) {
      if (fetchRun !== fetchRunRef.current) return;
      if (isAbortLikeError(error) && !timedOut) return;
      console.error("Failed to fetch orders", error);
      if (!hasLoadedRef.current) {
        const message = timedOut
          ? "Waktu tunggu memuat pesanan habis (timeout). Periksa koneksi internet Anda."
          : error instanceof Error
            ? error.message
            : "Koneksi terputus atau sesi habis";
        setFetchError(message);
        toast.error("Gagal memuat daftar pesanan. Periksa koneksi internet, lalu coba refresh.");
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (fetchRun === fetchRunRef.current) setLoadingOrders(false);
    }
  }, [activeFilter, authLoading, isApproved, isTechnician, sortOrder, user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !isApproved) {
      setLoadingOrders(false);
      return;
    }

    setLoadingOrders(true);
    fetchOrders();
  }, [activeFilter, authLoading, isApproved, user, fetchOrders]);

  const buildOrdersChannel = useCallback(
    () => supabase
      .channel(`orders-realtime-${activeFilter || "all"}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "service_orders" }, () => fetchOrders())
      .on("postgres_changes", { event: "*", schema: "public", table: "finance_quotations" }, () => fetchOrders()),
    [activeFilter, fetchOrders],
  );

  useReconnectableChannel(!authLoading && !!user && isApproved, buildOrdersChannel, fetchOrders);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      fetchOrders();
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [fetchOrders]);

  // Reset page when search, filter, sortOrder, or staff tab changes
  useUpdateEffect(() => { setCurrentPage(1); }, [search, activeFilter, sortOrder, staffTab]);

  // Auto-switch to Tiket Selesai tab when navigating via ?filter=under_warranty (Close-only filter)
  useEffect(() => {
    if (!isTechnician && activeFilter === "under_warranty") {
      setStaffTab("closed");
    }
  }, [activeFilter, isTechnician, setStaffTab]);

  const clearFilter = () => {
    searchParams.delete("filter");
    setSearchParams(searchParams);
  };

  const applyDashboardFilter = (list: Order[]) => {
    if (!activeFilter || activeFilter === "all") return list;
    const nowMs = Date.now();
    const oneDayAgoMs = nowMs - 24 * 60 * 60 * 1000;
    const staleStatuses = ["Diterima", "Diagnosa", "Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"];
    const inProgressStatuses = ["Diagnosa", "Menunggu Persetujuan Pelanggan", "Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"];

    switch (activeFilter) {
      case "in_progress":
        return list.filter((o) => inProgressStatuses.includes(safeFormatText(o.status)));
      case "running_test":
      case "completed":
        return list.filter((o) => o.status === "Selesai");
      case "stale":
        return list.filter((o) => {
          const updatedMs = safeTimeMs(o.updated_at);
          return staleStatuses.includes(safeFormatText(o.status)) && updatedMs > 0 && updatedMs < oneDayAgoMs;
        });
      case "awaiting_pickup_stale":
        return list.filter((o) => {
          const updatedMs = safeTimeMs(o.updated_at);
          return o.status === "Siap diAmbil" && updatedMs > 0 && updatedMs < oneDayAgoMs;
        });
      case "under_warranty":
        return list.filter((o) => {
          const expiryMs = safeTimeMs(o.warranty_expiry);
          return (
            ["Siap diAmbil", "Siap Diambil", "Close", "Closed", "Diambil"].includes(
              safeFormatText(o.status)
            ) &&
            expiryMs > 0 &&
            expiryMs >= nowMs
          );
        });
      case "cancel":
        return list.filter((o) => o.status === "Cancelled" && !o.is_picked_up);
      default:
        return list;
    }
  };

  const getWarrantyDaysLeft = (expiry?: string | null) => {
    const expiryMs = safeTimeMs(expiry);
    if (!expiryMs) return null;
    return Math.max(0, Math.ceil((expiryMs - Date.now()) / (24 * 60 * 60 * 1000)));
  };

  const getUpdateAgeLabel = (updatedAt?: string | null) => {
    const updatedMs = safeTimeMs(updatedAt);
    if (!updatedMs) return "Waktu update tidak tersedia";
    const hours = Math.max(0, Math.floor((Date.now() - updatedMs) / (60 * 60 * 1000)));
    if (hours < 24) return `Belum di-update selama ${hours} jam`;
    return `Belum di-update selama ${Math.floor(hours / 24)} hari`;
  };

  const safeSearchQuery = safeFormatText(search).toLowerCase();
  const safeOrders = Array.isArray(orders) ? orders : [];

  const filtered = applyDashboardFilter(
    safeOrders.filter((o) => {
      if (!o || typeof o !== "object") return false;
      return (
        safeFormatText(o.ticket_number).toLowerCase().includes(safeSearchQuery) ||
        safeFormatText(o.customer_name).toLowerCase().includes(safeSearchQuery) ||
        safeFormatText(o.customer_phone).toLowerCase().includes(safeSearchQuery)
      );
    })
  );

  // Technician views
  const openPool = filtered
    .filter((o) => o.status === "Diterima" && !o.assigned_technician)
    .sort((a, b) => safeTimeMs(a.created_at) - safeTimeMs(b.created_at));
  const activeWorkStatuses = ["Diterima", "Diagnosa", "Menunggu Persetujuan Pelanggan", "Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"];
  const finishedWorkStatuses = [
    "Selesai",
    "Siap diAmbil",
    "Siap Diambil",
    "Close",
    "Closed",
    "Diambil",
  ];
  const staffTerminalStatuses = [
    "Siap diAmbil",
    "Siap Diambil",
    "Close",
    "Closed",
    "Diambil",
  ];
  const threeMonthsAgo = new Date();
  threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
  const myTickets = filtered
    .filter((o) => o.assigned_technician === user?.id && activeWorkStatuses.includes(safeFormatText(o.status)))
    .sort((a, b) => {
      // Prioritaskan tiket Disetujui Pelanggan & Diterima di urutan teratas agar teknisi segera melihat tugas siap dikerjakan
      const priority = (st: string) => (st === "Disetujui Pelanggan" ? 0 : st === "Diterima" ? 1 : 2);
      const pa = priority(safeFormatText(a.status));
      const pb = priority(safeFormatText(b.status));
      if (pa !== pb) return pa - pb;
      return safeTimeMs(a.updated_at) - safeTimeMs(b.updated_at);
    });
  const completedTickets = filtered
    .filter(
      (o) =>
        o.assigned_technician === user?.id &&
        finishedWorkStatuses.includes(safeFormatText(o.status)) &&
        (o.status !== "Close" || safeTimeMs(o.updated_at) >= threeMonthsAgo.getTime())
    )
    .sort((a, b) => safeTimeMs(b.updated_at) - safeTimeMs(a.updated_at));

  // Admin / Finance / Owner views (separated active orders vs Close tickets + time sorting)
  const sortByCreatedAt = (list: Order[]) =>
    [...list].sort((a, b) => {
      const diff = safeTimeMs(a.created_at) - safeTimeMs(b.created_at);
      return sortOrder === "oldest" ? diff : -diff;
    });

  const staffActiveOrders = sortByCreatedAt(
    filtered.filter((o) => !staffTerminalStatuses.includes(safeFormatText(o.status)))
  );
  const staffClosedOrders = sortByCreatedAt(
    filtered.filter((o) => staffTerminalStatuses.includes(safeFormatText(o.status)))
  );

  // Paginate helper
  const paginate = (list: Order[]) => {
    const totalPages = Math.max(1, Math.ceil(list.length / ITEMS_PER_PAGE));
    const parsedPage = Number(currentPage);
    const safePage = Math.max(
      1,
      Math.min(Number.isFinite(parsedPage) ? Math.floor(parsedPage) : 1, totalPages)
    );
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return { items: list.slice(start, start + ITEMS_PER_PAGE), totalPages, total: list.length };
  };

  const sendWhatsApp = (order: Order) => {
    const msg = buildServiceWhatsAppMessage(order as any);
    openDirectWhatsApp(safeFormatText(order.customer_phone), msg);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const claimTickets = async () => {
    if (!isTechnician) {
      toast.error("Akses Ditolak: Hanya role Teknisi yang dapat mengambil pengerjaan tiket.");
      return;
    }
    if (!user || selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    const selectedOrders = orders.filter((order) => selectedIds.has(order.id));
    const installIds = selectedOrders.filter((order) => isInstallServiceType(order.service_type)).map((order) => order.id);
    const regularIds = selectedOrders.filter((order) => !isInstallServiceType(order.service_type)).map((order) => order.id);

    const updateResults = await Promise.all([
      regularIds.length
        ? supabase
          .from("service_orders")
          .update({ assigned_technician: user.id, status: "Diagnosa" as ServiceStatus })
          .in("id", regularIds)
          .is("assigned_technician", null)
        : Promise.resolve({ error: null }),
      installIds.length
        ? supabase
          .from("service_orders")
          .update({ assigned_technician: user.id, status: "Perbaikan" as ServiceStatus })
          .in("id", installIds)
          .is("assigned_technician", null)
        : Promise.resolve({ error: null }),
    ]);

    const error = updateResults.find((result) => result.error)?.error;

    if (error) {
      toast.error("Gagal mengambil tiket: " + error.message);
      return;
    }

    for (const order of selectedOrders) {
      const isInstallService = isInstallServiceType(order.service_type);
      await supabase.from("service_updates").insert({
        order_id: order.id,
        status: (isInstallService ? "Perbaikan" : "Diagnosa") as ServiceStatus,
        description: isInstallService ? "Tiket diambil oleh teknisi dan langsung dikerjakan" : "Tiket diambil oleh teknisi",
        updated_by: user.id,
      });
    }

    toast.success(`${ids.length} tiket berhasil diambil!`);
    setSelectedIds(new Set());
    setClaimConfirmOpen(false);
    fetchOrders();
  };

  const markCancelledOrderPickedUp = async (orderId: string) => {
    const { error } = await supabase
      .from("service_orders")
      .update({ is_picked_up: true })
      .eq("id", orderId)
      .eq("status", "Cancelled");

    if (error) {
      toast.error("Gagal mengonfirmasi pengambilan: " + error.message);
      return;
    }

    toast.success("Unit dibatalkan ditandai sudah diambil.");
    fetchOrders();
  };

  const confirmQuickCancel = async () => {
    if (!cancelTargetOrder || !user) return;
    const allowed = canCancelTicketForRole({
      status: safeFormatText(cancelTargetOrder.status),
      isOwner: hasRole("owner"),
      isAdmin: hasRole("admin"),
      isFinance: hasRole("finance"),
      isTechnician,
      assignedTechnicianId: cancelTargetOrder.assigned_technician,
      currentUserId: user.id,
    });
    if (!allowed) {
      toast.error("Akses Ditolak: Anda tidak memiliki izin membatalkan tiket pada status ini.");
      setCancelTargetOrder(null);
      return;
    }
    if (!cancelReason.trim()) {
      toast.error("Alasan pembatalan wajib diisi!");
      return;
    }

    setCancellingOrder(true);
    try {
      const { data: fullOrder, error: fetchFullErr } = await supabase
        .from("service_orders")
        .select("*")
        .eq("id", cancelTargetOrder.id)
        .single();
      if (fetchFullErr || !fullOrder) {
        toast.error(fetchFullErr?.message || "Gagal memuat detail tiket sebelum pembatalan.");
        return;
      }

      const nowIso = new Date().toISOString();
      const prevChecks =
        fullOrder.unit_checks && typeof fullOrder.unit_checks === "object"
          ? (fullOrder.unit_checks as Record<string, any>)
          : {};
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
        fullOrder.status === "Menunggu Persetujuan Pelanggan"
          ? { update_delay_reason: null, updated_at: nowIso }
          : { updated_at: nowIso };

      let { error: cancelErr } = await supabase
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
          ...exitCustomerApprovalReset,
        } as any)
        .eq("id", fullOrder.id);

      if (
        cancelErr &&
        /is_locked|show_acc_popup|update_delay_reason/i.test(cancelErr.message || "")
      ) {
        const retry = await supabase
          .from("service_orders")
          .update({
            status: "Cancelled" as any,
            warranty_duration: 0,
            warranty_expiry: null,
            warranty_notes: null,
            unit_checks: cancelChecks as any,
          } as any)
          .eq("id", fullOrder.id);
        cancelErr = retry.error;
      }

      if (cancelErr) {
        toast.error("Gagal membatalkan tiket: " + cancelErr.message);
        return;
      }

      try {
        await financeService.restoreCancelledTicketSpareparts(fullOrder, {
          skipOrderUpdate: true,
        });
      } catch (err) {
        console.warn("Gagal mengembalikan stok sparepart pembatalan:", err);
      }

      const rejectedCount = await financeService.rejectQuotationsOnTicketCancel(
        fullOrder.id,
        fullOrder.ticket_number,
        cancelReason.trim()
      );

      const quoteCancelDesc =
        rejectedCount > 0 ? " | Penawaran terkait otomatis berstatus Ditolak." : "";

      await supabase.from("service_updates").insert({
        order_id: fullOrder.id,
        status: "Cancelled" as any,
        description: `${cancelReason.trim()}${quoteCancelDesc}`,
        cancel_type: cancelType,
        updated_by: user.id,
      } as any);

      toast.success(
        rejectedCount > 0
          ? "Tiket dibatalkan & Surat Penawaran terkait otomatis Ditolak"
          : "Tiket dibatalkan & stok sparepart (jika ada) dikembalikan"
      );
      setCancelTargetOrder(null);
      setCancelReason("");
      fetchOrders();
    } finally {
      setCancellingOrder(false);
    }
  };

  const renderOrderCard = (o: Order, showCheckbox = false) => {
    const safeStatus = safeFormatText(o.status);
    const safeTicketNo = safeFormatText(o.ticket_number) || "-";
    const warrantyDaysLeft = activeFilter === "under_warranty" ? getWarrantyDaysLeft(o.warranty_expiry) : null;
    const showCancelPickupAction = activeFilter === "cancel" && safeStatus === "Cancelled" && !o.is_picked_up;
    const showQuickCancel = canCancelTicketForRole({
      status: safeStatus,
      isOwner: hasRole("owner"),
      isAdmin: hasRole("admin"),
      isFinance: hasRole("finance"),
      isTechnician,
      assignedTechnicianId: o.assigned_technician,
      currentUserId: user?.id,
    });
    const isWaitingCustomerApproval = safeStatus === "Menunggu Persetujuan Pelanggan";
    const showUpdateAge = isTechnician && o.assigned_technician === user?.id && ["Diagnosa", "Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"].includes(safeStatus);
    const slaLimitMs = safeStatus === "Menunggu Sparepart" ? 72 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
    const updatedMs = safeTimeMs(o.updated_at);
    const isLateUpdate = showUpdateAge && updatedMs > 0 && Date.now() - updatedMs > slaLimitMs;
    const unitChecksObj =
      o.unit_checks && typeof o.unit_checks === "object" && !Array.isArray(o.unit_checks)
        ? (o.unit_checks as Record<string, any>)
        : null;
    const latestQuotationStatus = safeFormatText(unitChecksObj?._latest_quotation?.status);

    return (
      <Card key={o.id} className="hover:shadow-md transition-all duration-200">
        <CardContent className="p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between mb-2">
            <div className="flex min-w-0 items-center gap-2">
              {showCheckbox && (
                <Checkbox
                  checked={selectedIds.has(o.id)}
                  onCheckedChange={() => toggleSelect(o.id)}
                />
              )}
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-bold text-sm">{safeTicketNo}</p>
                  <StatusBadge status={safeStatus} />
                  {(latestQuotationStatus === "sent" || latestQuotationStatus === "draft") ? (
                    <Badge
                      variant="outline"
                      className="text-[10px] font-semibold border-amber-500/50 bg-amber-500/15 text-amber-600 dark:text-amber-400 gap-1"
                      title="Terkunci selama Penawaran Resmi berstatus Pending"
                    >
                      <Lock className="h-2.5 w-2.5 shrink-0" /> Terkunci Penawaran
                    </Badge>
                  ) : (latestQuotationStatus === "approved" || latestQuotationStatus === "invoiced") ? (
                    <Badge
                      variant="outline"
                      className="text-[10px] font-semibold border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 gap-1"
                      title="Penawaran telah disetujui pelanggan"
                    >
                      <CheckCircle className="h-2.5 w-2.5 shrink-0" /> Penawaran Disetujui
                    </Badge>
                  ) : null}
                  {isTechnician && safeStatus === "Diterima" && o.assigned_technician === user?.id && (
                    <Badge variant="secondary" className="bg-primary/10 text-primary border-primary/20 text-[11px] font-semibold">
                      Baru Ditugaskan
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1">{safeFormatText(o.service_type) || "-"}</p>
              </div>
            </div>
            <span className="text-xs text-muted-foreground sm:text-right">
              {safeDateLabel(o.created_at)}
            </span>
          </div>
          <div className="text-sm mb-3">
            <p className="font-medium">{safeFormatText(o.customer_name) || "-"}</p>
            <p className="text-muted-foreground text-xs">
              {safeFormatText(o.customer_phone) || "-"} • {safeFormatText(o.device_brand)} {safeFormatText(o.device_type)}
            </p>
            {warrantyDaysLeft !== null && (
              <p className={`text-xs font-medium mt-1 ${warrantyDaysLeft <= 2 ? "text-destructive" : "text-success"}`}>
                Sisa Garansi: {warrantyDaysLeft} Hari lagi
              </p>
            )}
            {isWaitingCustomerApproval && (
              <p className="text-xs text-muted-foreground mt-1">
                Menunggu konfirmasi pelanggan (pengingat keterlambatan dijeda)
              </p>
            )}
            {showUpdateAge && (
              <p className={`text-xs font-medium mt-1 ${isLateUpdate ? "text-destructive" : "text-muted-foreground"}`}>
                {getUpdateAgeLabel(o.updated_at)}
              </p>
            )}
            {isLateUpdate && !safeFormatText(o.update_delay_reason) && (
              <Badge variant="destructive" className="mt-2">Alasan terlambat belum diisi</Badge>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {isTechnician && safeStatus === "Diterima" && o.assigned_technician === user?.id ? (
              <Button size="sm" className="gradient-primary" onClick={() => navigate(`/dashboard/orders/${safeTicketNo}`)}>
                <Wrench className="h-3 w-3 mr-1" /> Mulai Diagnosa
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => navigate(`/dashboard/orders/${safeTicketNo}`)}>
                <Eye className="h-3 w-3 mr-1" /> Detail
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => sendWhatsApp(o)}>
              <MessageCircle className="h-3 w-3" />
            </Button>
            {showQuickCancel && (
              <Button
                variant="outline"
                size="sm"
                className="text-destructive border-destructive/40 hover:bg-destructive/10"
                onClick={() => {
                  setCancelTargetOrder(o);
                  setCancelType("Cancel by Customer");
                  setCancelReason("");
                }}
              >
                <XCircle className="h-3 w-3 mr-1" /> Cancel
              </Button>
            )}
            {showCancelPickupAction && (
              <Button variant="secondary" size="sm" onClick={() => markCancelledOrderPickedUp(o.id)}>
                <PackageCheck className="h-3 w-3 mr-1" /> Sudah Diambil
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    );
  };

  const handlePageChange = (p: number) => {
    setCurrentPage(p);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const renderPaginatedList = (list: Order[], showCheckbox = false) => {
    const { items, totalPages, total } = paginate(list);
    return (
      <>
        <p className="text-xs text-muted-foreground">
          Menampilkan {items.length} dari {total} tiket
        </p>
        {loadingOrders ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Card key={i}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex justify-between">
                    <div className="space-y-2">
                      <Skeleton className="h-4 w-24" />
                      <Skeleton className="h-3 w-16" />
                    </div>
                    <Skeleton className="h-4 w-20" />
                  </div>
                  <Skeleton className="h-3 w-48" />
                  <div className="flex gap-2">
                    <Skeleton className="h-8 w-20" />
                    <Skeleton className="h-8 w-8" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-12 space-y-3">
            <ClipboardList className="h-12 w-12 mx-auto text-muted-foreground/50" />
            <p className="text-muted-foreground font-medium">Tidak ada pesanan ditemukan</p>
            <p className="text-sm text-muted-foreground/70">
              {search ? "Coba kata kunci lain atau hapus filter pencarian." : "Belum ada pesanan yang dibuat."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {items.map((o) => renderOrderCard(o, showCheckbox))}
          </div>
        )}
        <PaginationControls
          currentPage={Math.max(1, Math.min(Number.isFinite(Number(currentPage)) ? Math.floor(Number(currentPage)) : 1, totalPages))}
          totalPages={totalPages}
          onPageChange={handlePageChange}
        />
      </>
    );
  };

  return (
    <DashboardLayout>
      <div className="space-y-4">
        {!isOnline && <div className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">Mode offline. Data akan dimuat ulang saat koneksi kembali.</div>}
        {fetchError && !loadingOrders && (
          <Card className="border-destructive/30 bg-destructive/5">
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2 text-sm text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4" />
                <div>
                  <p className="font-medium">Koneksi terputus atau sesi habis.</p>
                  <p className="text-xs text-muted-foreground">{fetchError}</p>
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => { setFetchError(null); setLoadingOrders(true); fetchOrders(); }}>
                <RefreshCw className="h-3 w-3 mr-1" /> Muat Ulang Data
              </Button>
            </CardContent>
          </Card>
        )}

        <div className="sticky top-0 z-20 -mx-4 flex flex-col gap-3 bg-background/95 px-4 py-2 backdrop-blur sm:flex-row sm:items-center sm:justify-between lg:-mx-6 lg:px-6">
          <h1 className="text-2xl font-bold">Daftar Pesanan</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="icon" onClick={() => { setLoadingOrders(true); fetchOrders(); }} title="Refresh">
              <RefreshCw className="h-4 w-4" />
            </Button>
            {(hasRole("admin") || hasRole("owner")) && (
              <Button onClick={() => navigate("/dashboard/orders/create")} className="gradient-primary">
                <Plus className="h-4 w-4 mr-2" /> Buat Pesanan
              </Button>
            )}
          </div>
        </div>

        {activeFilter && (
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="gap-1">
              {FILTER_LABELS[activeFilter] || activeFilter}
              <button onClick={clearFilter}>
                <X className="h-3 w-3" />
              </button>
            </Badge>
            <span className="text-sm text-muted-foreground">{filtered.length} pesanan</span>
          </div>
        )}

        <div className="relative flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex flex-1 items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Cari tiket, nama, atau no HP..."
                className="pl-9"
                value={safeFormatText(search)}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Button variant="outline" size="icon" onClick={() => setScannerOpen(true)} title="Scan Barcode/QR Code">
              <QrCode className="h-4 w-4" />
            </Button>
          </div>

          {!isTechnician && (
            <div className="flex items-center gap-2 shrink-0">
              <ArrowUpDown className="h-4 w-4 text-muted-foreground hidden sm:block" />
              <Select
                value={sortOrder}
                onValueChange={(val) => setSortOrder(val as "newest" | "oldest")}
              >
                <SelectTrigger className="w-full sm:w-[175px] h-10 text-xs font-medium" aria-label="Urutkan berdasarkan waktu">
                  <SelectValue placeholder="Urutkan Waktu" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Paling Terbaru</SelectItem>
                  <SelectItem value="oldest">Paling Lama</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        <Dialog open={scannerOpen} onOpenChange={setScannerOpen}>
          <DialogContent className="p-0 border border-border bg-card shadow-2xl max-w-sm overflow-hidden rounded-xl [&>button.absolute]:hidden">
            <DialogHeader className="sr-only">
              <DialogTitle>Scan Barcode / QR Code</DialogTitle>
            </DialogHeader>
            <BarcodeScanner
              onDetected={(val) => {
                let finalVal = val.trim();
                try {
                  if (finalVal.startsWith("http")) {
                    const url = new URL(finalVal);
                    const segments = url.pathname.split("/").filter(Boolean);
                    if (segments.length > 0) {
                      finalVal = segments[segments.length - 1];
                    }
                  }
                } catch (e) {
                  // Keep raw value if parsing fails
                }
                setSearch(finalVal);
                setScannerOpen(false);
              }}
              onClose={() => setScannerOpen(false)}
            />
          </DialogContent>
        </Dialog>

        {isTechnician ? (
          <Tabs value={activeTab} className="space-y-4" onValueChange={(v) => { setActiveTab(v); setCurrentPage(1); }}>
            <div className="sticky top-16 z-10 -mx-4 overflow-x-auto bg-background/95 px-4 py-2 backdrop-blur lg:-mx-6 lg:px-6">
              <TabsList className="w-max min-w-full">
                <TabsTrigger value="open" className="min-w-32 flex-1">
                  Tiket Terbuka ({openPool.length})
                </TabsTrigger>
                <TabsTrigger value="mine" className="min-w-44 flex-1">
                  Tugas Saya ({myTickets.length})
                  {myTickets.filter((o) => o.status === "Disetujui Pelanggan").length > 0 && (
                    <span className="ml-1.5 rounded-full bg-emerald-600 text-white px-1.5 py-0.5 text-[10px] font-semibold">
                      {myTickets.filter((o) => o.status === "Disetujui Pelanggan").length} ACC
                    </span>
                  )}
                  {myTickets.filter((o) => o.status === "Diterima").length > 0 && (
                    <span className="ml-1.5 rounded-full bg-primary text-primary-foreground px-1.5 py-0.5 text-[10px] font-semibold">
                      {myTickets.filter((o) => o.status === "Diterima").length} baru
                    </span>
                  )}
                  {myTickets.filter((o) => {
                    const st = safeFormatText(o.status);
                    const updatedMs = safeTimeMs(o.updated_at);
                    return (
                      ["Diagnosa", "Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"].includes(st) &&
                      updatedMs > 0 &&
                      Date.now() - updatedMs > (st === "Menunggu Sparepart" ? 72 : 24) * 60 * 60 * 1000
                    );
                  }).length > 0 && (
                    <span className="ml-1.5 rounded-full bg-destructive px-1.5 text-[10px] text-destructive-foreground">
                      {myTickets.filter((o) => {
                        const st = safeFormatText(o.status);
                        const updatedMs = safeTimeMs(o.updated_at);
                        return (
                          ["Diagnosa", "Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"].includes(st) &&
                          updatedMs > 0 &&
                          Date.now() - updatedMs > (st === "Menunggu Sparepart" ? 72 : 24) * 60 * 60 * 1000
                        );
                      }).length}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="done" className="min-w-36 flex-1">
                  Sudah Selesai ({completedTickets.length})
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="open" className="space-y-2">
              {selectedIds.size > 0 && (
                <div className="flex items-center justify-between p-3 bg-primary/10 rounded-lg">
                  <span className="text-sm font-medium">{selectedIds.size} tiket dipilih</span>
                  <Button size="sm" onClick={() => setClaimConfirmOpen(true)} className="gradient-primary">
                    <Hand className="h-3 w-3 mr-1" /> Ambil Tiket
                  </Button>
                </div>
              )}
              {renderPaginatedList(openPool, true)}
            </TabsContent>

            <TabsContent value="mine" className="space-y-2">
              {renderPaginatedList(myTickets)}
            </TabsContent>

            <TabsContent value="done" className="space-y-2">
              {renderPaginatedList(completedTickets)}
            </TabsContent>
          </Tabs>
        ) : (
          <Tabs
            value={staffTab}
            className="space-y-4"
            onValueChange={(v) => {
              setStaffTab(v as "active" | "closed");
              setCurrentPage(1);
            }}
          >
            <div className="sticky top-16 z-10 -mx-4 overflow-x-auto bg-background/95 px-4 py-2 backdrop-blur lg:-mx-6 lg:px-6">
              <TabsList className="w-max min-w-full">
                <TabsTrigger value="active" className="min-w-40 flex-1">
                  Tiket Aktif ({staffActiveOrders.length})
                </TabsTrigger>
                <TabsTrigger value="closed" className="min-w-40 flex-1 gap-1.5">
                  <CheckCircle className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Tiket Selesai ({staffClosedOrders.length})</span>
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="active" className="space-y-2">
              {renderPaginatedList(staffActiveOrders)}
            </TabsContent>

            <TabsContent value="closed" className="space-y-2">
              {renderPaginatedList(staffClosedOrders)}
            </TabsContent>
          </Tabs>
        )}
      </div>

      {/* Claim Confirmation Dialog */}
      <AlertDialog open={claimConfirmOpen} onOpenChange={setClaimConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ambil {selectedIds.size} Tiket?</AlertDialogTitle>
            <AlertDialogDescription>
              Tiket Install Software/Hardware akan langsung masuk Sedang Dikerjakan, tiket lainnya masuk Diagnosa. Lanjutkan?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={claimTickets}>Ya, Ambil Tiket</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Quick Cancel Confirmation Dialog */}
      <Dialog
        open={Boolean(cancelTargetOrder)}
        onOpenChange={(open) => {
          if (!open && !cancellingOrder) {
            setCancelTargetOrder(null);
            setCancelReason("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Batalkan Tiket #{safeFormatText(cancelTargetOrder?.ticket_number) || "-"}
            </DialogTitle>
            <DialogDescription>
              Pilih jenis pembatalan dan wajib isi alasan pembatalan. Stok sparepart yang terpakai
              akan dikembalikan otomatis dan garansi (jika ada) dibatalkan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <RadioGroup value={cancelType} onValueChange={setCancelType}>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="Cancel by Customer" id="orders-cc" />
                <Label htmlFor="orders-cc">Cancel by Customer</Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="Cancel by Zona Service" id="orders-cs" />
                <Label htmlFor="orders-cs">Cancel by Zona Service</Label>
              </div>
            </RadioGroup>
            <div className="space-y-2">
              <Label>Alasan Pembatalan *</Label>
              <Textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Masukkan alasan pembatalan..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={cancellingOrder}
              onClick={() => setCancelTargetOrder(null)}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              disabled={!cancelReason.trim() || cancellingOrder}
              onClick={confirmQuickCancel}
            >
              {cancellingOrder ? "Memproses..." : "Konfirmasi Cancel"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
