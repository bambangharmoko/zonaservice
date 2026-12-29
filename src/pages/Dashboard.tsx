import { useCallback, useEffect, useRef, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { api } from "@/integrations/api/client";
import { useAuth } from "@/contexts/AuthContext";
import { useReconnectableChannel } from "@/hooks/useReconnectableChannel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/StatusBadge";
import { ClipboardList, Wrench, CheckCircle, AlertTriangle, ChevronLeft, ChevronRight, RefreshCw, XCircle, Bell } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { StaleTicketsAlert } from "@/components/StaleTicketsAlert";
import { OfflineInlineNotice } from "@/components/OfflineBanner";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { runApiQuery, isAbortLikeError } from "@/lib/resilientFetch";

const RECENT_PER_PAGE = 10;
const FETCH_TIMEOUT_MS = 22000;

interface Stats {
  total: number;
  inProgress: number;
  runningTest: number;
  stale: number;
  awaitingPickupStale: number;
  underWarranty: number;
  cancelledNotPickedUp: number;
}

interface RecentOrder {
  id: string;
  ticket_number: string;
  customer_name: string;
  status: string;
  updated_at: string;
  warranty_expiry: string | null;
  is_picked_up: boolean;
  assigned_technician: string | null;
  update_delay_reason?: string | null;
}

export default function DashboardHome() {
  const [stats, setStats] = useState<Stats>({ total: 0, inProgress: 0, runningTest: 0, stale: 0, awaitingPickupStale: 0, underWarranty: 0, cancelledNotPickedUp: 0 });
  const [allOrders, setAllOrders] = useState<RecentOrder[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [delayReasons, setDelayReasons] = useState<Record<string, string>>({});
  const [savingReasonId, setSavingReasonId] = useState<string | null>(null);
  const [sendingAllReminders, setSendingAllReminders] = useState(false);
  const navigate = useNavigate();
  const { user, hasRole } = useAuth();
  const fetchRunRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const announcedApprovedIdsRef = useRef<Set<string>>(new Set());
  const isTechnician =
    hasRole("technician") &&
    !hasRole("admin") &&
    !hasRole("owner") &&
    !hasRole("finance");

  const fetchData = useCallback(async () => {
    if (!user) return;
    const fetchRun = ++fetchRunRef.current;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const orders = await runApiQuery(
        () =>
          api
            .from("service_orders")
            .select("id, ticket_number, customer_name, status, updated_at, warranty_expiry, is_picked_up, assigned_technician, update_delay_reason")
            .is("deleted_at", null)
            .abortSignal(controller.signal)
            .order("updated_at", { ascending: false }),
        { retries: 2, delayMs: 500, signal: controller.signal }
      );

      if (fetchRun !== fetchRunRef.current) return;

      const safeOrders = orders || [];
      const now = new Date();
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const staleStatuses = ["Diterima", "Diagnosa", "Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"];
      const inProgressStatuses = ["Diagnosa", "Menunggu Persetujuan Pelanggan", "Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"];

      setStats({
        total: safeOrders.length,
        inProgress: safeOrders.filter((o) => inProgressStatuses.includes(o.status)).length,
        runningTest: safeOrders.filter((o) => o.status === "Selesai").length,
        stale: safeOrders.filter(
          (o) => staleStatuses.includes(o.status) && new Date(o.updated_at) < oneDayAgo
        ).length,
        awaitingPickupStale: safeOrders.filter(
          (o) => o.status === "Siap diAmbil" && new Date(o.updated_at) < oneDayAgo
        ).length,
        underWarranty: safeOrders.filter(
          (o) => o.status === "Close" && o.warranty_expiry && new Date(o.warranty_expiry) >= now
        ).length,
        cancelledNotPickedUp: safeOrders.filter((o) => o.status === "Cancelled" && !o.is_picked_up).length,
      });
      setAllOrders(safeOrders);
      setFetchError(null);
      hasLoadedRef.current = true;
    } catch (error) {
      if (fetchRun !== fetchRunRef.current || isAbortLikeError(error)) return;
      console.error("Failed to fetch dashboard data", error);
      if (!hasLoadedRef.current) {
        setFetchError(error instanceof Error ? error.message : "Koneksi terputus atau sesi habis");
        toast.error("Gagal memuat data dashboard. Coba muat ulang data.");
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (fetchRun === fetchRunRef.current) setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    fetchData();
  }, [user, fetchData]);

  const buildDashboardChannel = useCallback(
    () => api
      .channel("dashboard-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "service_orders" }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "finance_quotations" }, () => fetchData()),
    [fetchData],
  );

  useReconnectableChannel(!!user, buildDashboardChannel, fetchData);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      fetchData();
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [fetchData]);

  const handleStatClick = (filter: string) => {
    navigate(`/dashboard/orders?filter=${filter}`);
  };

  const totalPages = Math.max(1, Math.ceil(allOrders.length / RECENT_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedOrders = allOrders.slice((safePage - 1) * RECENT_PER_PAGE, safePage * RECENT_PER_PAGE);
  const staleTechOrders = allOrders
    .filter((o) => {
      const staleStatuses = ["Diterima", "Diagnosa", "Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"];
      const thresholdMs = o.status === "Menunggu Sparepart" ? 72 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
      return isTechnician && o.assigned_technician === user?.id && staleStatuses.includes(o.status) && Date.now() - new Date(o.updated_at).getTime() > thresholdMs;
    })
    .sort((a, b) => new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime());

  const newAssignedOrders = allOrders.filter(
    (o) => isTechnician && o.assigned_technician === user?.id && o.status === "Diterima"
  );

  const approvedReadyOrders = allOrders.filter(
    (o) => isTechnician && o.assigned_technician === user?.id && o.status === "Disetujui Pelanggan"
  );

  useEffect(() => {
    if (!isTechnician || approvedReadyOrders.length === 0) return;
    const unannounced = approvedReadyOrders.filter((o) => !announcedApprovedIdsRef.current.has(o.id));
    if (unannounced.length === 0) return;
    unannounced.forEach((o) => announcedApprovedIdsRef.current.add(o.id));
    const first = unannounced[0];
    toast.success(
      unannounced.length === 1
        ? `Tiket ${first.ticket_number} (${first.customer_name}) telah Disetujui Pelanggan! Siap dikerjakan.`
        : `${unannounced.length} tiket Anda telah Disetujui Pelanggan dan siap dikerjakan!`,
      {
        action: {
          label: "Buka Tiket",
          onClick: () => navigate(`/dashboard/orders/${first.ticket_number}`),
        },
      }
    );
  }, [isTechnician, approvedReadyOrders, navigate]);

  const saveDelayReason = async (orderId: string) => {
    if (!isTechnician) {
      toast.error("Akses Ditolak: Hanya role Teknisi yang dapat menyimpan alasan keterlambatan progres.");
      return;
    }
    const targetOrder = allOrders.find((item) => item.id === orderId);
    if (targetOrder?.status === "Menunggu Persetujuan Pelanggan") {
      toast.info("Alasan keterlambatan tidak diperlukan saat status Menunggu Persetujuan Pelanggan.");
      return;
    }
    const reason = delayReasons[orderId]?.trim();
    if (!reason) {
      toast.error("Alasan terlambat wajib diisi");
      return;
    }
    setSavingReasonId(orderId);
    const { error } = await api
      .from("service_orders")
      .update({ update_delay_reason: reason } as any)
      .eq("id", orderId);
    const order = allOrders.find((item) => item.id === orderId);
    if (!error && order && user) {
      await api.from("internal_notes").insert({
        order_id: orderId,
        user_id: user.id,
        content: `[Alasan Terlambat Update] ${reason}`,
        is_read_by: [user.id],
      } as any);

      await api.from("service_updates").insert({
        order_id: orderId,
        status: order.status as any,
        description: `[ALASAN TERLAMBAT] ${reason}`,
        updated_by: user.id,
      });
    }
    setSavingReasonId(null);
    if (error) {
      toast.error("Gagal menyimpan alasan");
      return;
    }
    toast.success("Alasan keterlambatan disimpan");
    fetchData();
  };

  const statCards = [
    { label: "Total Pesanan", value: stats.total, icon: ClipboardList, color: "text-primary", filter: "all" },
    { label: "Dalam Proses", value: stats.inProgress, icon: Wrench, color: "text-warning", filter: "in_progress" },
    { label: "Running Test", value: stats.runningTest, icon: CheckCircle, color: "text-success", filter: "running_test" },
    { label: "Belum Diupdate 24j", value: stats.stale, icon: AlertTriangle, color: "text-destructive", filter: "stale" },
    { label: "Belum Diambil 24j", value: stats.awaitingPickupStale, icon: AlertTriangle, color: "text-destructive", filter: "awaiting_pickup_stale" },
    { label: "Dalam Garansi", value: stats.underWarranty, icon: CheckCircle, color: "text-success", filter: "under_warranty" },
    { label: "Cancel", value: stats.cancelledNotPickedUp, icon: XCircle, color: "text-destructive", filter: "cancel" },
  ];

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">Dashboard</h1>
                {staleTechOrders.length > 0 && (
                  <span className="rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-destructive-foreground">
                    {staleTechOrders.length}
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                Ringkasan status tiket servis dan aktivitas operasional bengkel.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(hasRole("admin") || hasRole("owner")) && (
              <Button
                variant="outline"
                size="sm"
                className="gap-2 border-destructive/20 text-destructive hover:bg-destructive/10"
                onClick={() => window.dispatchEvent(new Event("open-stale-alert"))}
              >
                <AlertTriangle className="h-4 w-4" />
                Cek Tiket Tertunda
              </Button>
            )}
            {!isTechnician && stats.stale > 0 && (
              <Button
                variant="destructive"
                size="sm"
                className="gap-1.5"
                disabled={sendingAllReminders}
                onClick={async () => {
                  setSendingAllReminders(true);
                  try {
                    const { data, error } = await api.functions.invoke("cron-stale-reminder");
                    if (error) throw error;
                    if (data?.stale_tickets > 0) {
                      toast.success(`Pengingat berhasil dikirim ke ${data.technicians_notified} teknisi (${data.stale_tickets} tiket tertunda)!`);
                    } else {
                      toast.info("Tidak ada tiket tertunda yang perlu diingatkan.");
                    }
                  } catch (err: any) {
                    toast.error(err?.message || "Gagal mengirim pengingat ke teknisi.");
                  } finally {
                    setSendingAllReminders(false);
                  }
                }}
              >
                <Bell className="h-3.5 w-3.5" />
                {sendingAllReminders ? "Mengirim..." : `Ingatkan Teknisi (${stats.stale})`}
              </Button>
            )}
            <Button variant="outline" size="icon" className="h-9 w-9" onClick={fetchData} title="Refresh">
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <StaleTicketsAlert />
        {!isOnline && <OfflineInlineNotice message="Data akan disinkronkan saat koneksi kembali." />}
        {fetchError && !loading && (
          <Card className="border-destructive/30 bg-destructive/5">
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2 text-sm text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4" />
                <div>
                  <p className="font-medium">Koneksi terputus atau sesi habis.</p>
                  <p className="text-xs text-muted-foreground">{fetchError}</p>
                </div>
              </div>
              <Button variant="outline" size="sm" onClick={() => { setFetchError(null); setLoading(true); fetchData(); }}>
                <RefreshCw className="h-3 w-3 mr-1" /> Muat Ulang Data
              </Button>
            </CardContent>
          </Card>
        )}

        {isTechnician && approvedReadyOrders.length > 0 && (
          <Card className="border-emerald-500/50 bg-emerald-500/10 shadow-sm">
            <CardContent className="flex flex-col gap-3 p-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-lg bg-emerald-600 text-white">
                    <CheckCircle className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="font-semibold text-sm text-emerald-700 dark:text-emerald-300">
                      🎉 {approvedReadyOrders.length} Tiket Baru Disetujui Pelanggan!
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Pelanggan telah menyetujui estimasi biaya/penawaran. Segera lanjutkan ke tahap Dalam Pengerjaan.
                    </p>
                  </div>
                </div>
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white shrink-0 gap-1.5"
                  onClick={() => navigate(`/dashboard/orders/${approvedReadyOrders[0].ticket_number}`)}
                >
                  <Wrench className="h-3.5 w-3.5" /> Lanjutkan Pengerjaan
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {approvedReadyOrders.slice(0, 4).map((o) => (
                  <Button
                    key={o.id}
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs border-emerald-500/40 bg-background/80 hover:bg-emerald-500/10"
                    onClick={() => navigate(`/dashboard/orders/${o.ticket_number}`)}
                  >
                    {o.ticket_number} · {o.customer_name}
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {isTechnician && newAssignedOrders.length > 0 && (
          <Card className="border-primary/40 bg-primary/5 shadow-sm">
            <CardContent className="flex flex-col sm:flex-row sm:items-center sm:justify-between p-4 gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-lg bg-primary/10 text-primary">
                  <Wrench className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-semibold text-sm">
                    Ada {newAssignedOrders.length} tiket servis baru yang ditugaskan kepada Anda!
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Tiket berstatus Diterima dan siap untuk Anda mulai proses diagnosa/pengerjaan.
                  </p>
                </div>
              </div>
              <Button size="sm" className="gradient-primary shrink-0 gap-1.5" onClick={() => navigate("/dashboard/orders")}>
                <Wrench className="h-3.5 w-3.5" /> Buka Tugas Saya
              </Button>
            </CardContent>
          </Card>
        )}

        {staleTechOrders.length > 0 && (
          <Card className="border-destructive/40 bg-destructive/5 shadow-sm transition-all duration-200">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-destructive">
                <AlertTriangle className="h-4 w-4" /> Peringatan Tiket Terlambat
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {staleTechOrders.slice(0, 4).map((o) => {
                const daysLate = Math.max(1, Math.floor((Date.now() - new Date(o.updated_at).getTime()) / (24 * 60 * 60 * 1000)));
                return (
                  <div key={o.id} className="rounded-lg border border-destructive/20 bg-background p-3 space-y-2">
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-semibold">
                          <span
                            className="cursor-pointer text-primary hover:underline"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/dashboard/orders/${o.ticket_number}`);
                            }}
                          >
                            {o.ticket_number}
                          </span>
                          {" · "}
                          {o.customer_name}
                        </p>
                        <p className="text-xs text-destructive">Belum di-update selama {daysLate} hari</p>
                      </div>
                      <StatusBadge status={o.status} />
                    </div>
                    <Textarea
                      value={delayReasons[o.id] ?? o.update_delay_reason ?? ""}
                      onChange={(e) => setDelayReasons((prev) => ({ ...prev, [o.id]: e.target.value }))}
                      placeholder="Isi alasan keterlambatan update..."
                      className="min-h-[72px]"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => saveDelayReason(o.id)} disabled={savingReasonId === o.id || !(delayReasons[o.id] ?? o.update_delay_reason ?? "").trim()}>
                        {savingReasonId === o.id ? "Menyimpan..." : "Simpan Alasan"}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => navigate(`/dashboard/orders/${o.ticket_number}`)}>
                        Buka Tiket
                      </Button>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-7 gap-4">
          {statCards.map((s, i) => (
            <Card
              key={i}
              className="cursor-pointer hover:shadow-md transition-all duration-200"
              onClick={() => handleStatClick(s.filter)}
            >
              <CardContent className="p-4 flex items-center gap-3">
                <div className={`p-2 rounded-lg bg-muted ${s.color}`}>
                  <s.icon className="h-5 w-5" />
                </div>
                <div>
                  {loading ? <Skeleton className="h-7 w-10" /> : <p className="text-2xl font-bold">{s.value}</p>}
                  <p className="text-xs text-muted-foreground">{s.label}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pesanan Terbaru</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
              </div>
            ) : allOrders.length === 0 ? (
              <p className="text-sm text-muted-foreground">Belum ada pesanan.</p>
            ) : (
              <>
                <p className="text-xs text-muted-foreground mb-2">
                  Menampilkan {paginatedOrders.length} dari {allOrders.length} pesanan
                </p>
                <div className="space-y-2">
                  {paginatedOrders.map((o) => (
                    <div
                      key={o.id}
                      className="flex justify-between items-center p-3 rounded-lg border border-border hover:bg-muted/50 cursor-pointer transition-colors"
                      onClick={() => navigate(`/dashboard/orders/${o.ticket_number}`)}
                    >
                      <div>
                        <p
                          className="font-semibold text-sm text-primary hover:underline transition-colors cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/dashboard/orders/${o.ticket_number}`);
                          }}
                        >
                          {o.ticket_number}
                        </p>
                        <p className="text-xs text-muted-foreground">{o.customer_name}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={o.status} />
                        <span className="text-xs text-muted-foreground">
                          {new Date(o.updated_at).toLocaleDateString("id-ID")}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                {totalPages > 1 && (
                  <div className="flex items-center justify-center gap-1 pt-4">
                    <Button variant="outline" size="sm" disabled={safePage === 1} onClick={() => { setCurrentPage(safePage - 1); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => i + 1).map((p) => (
                      <Button key={p} variant={p === safePage ? "default" : "outline"} size="sm" className="min-w-[36px]" onClick={() => { setCurrentPage(p); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                        {p}
                      </Button>
                    ))}
                    {totalPages > 7 && <span className="px-2 text-muted-foreground">...</span>}
                    <Button variant="outline" size="sm" disabled={safePage === totalPages} onClick={() => { setCurrentPage(safePage + 1); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
