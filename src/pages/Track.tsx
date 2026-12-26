import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, Link, useNavigate, useSearchParams } from "react-router-dom";
import { isRunningAsPWA, openInPWA } from "@/utils/pwa-redirect";
import { supabase } from "@/integrations/supabase/client";
import { useReconnectableChannel } from "@/hooks/useReconnectableChannel";
import { StatusTimeline } from "@/components/StatusTimeline";
import { StatusBadge } from "@/components/StatusBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertTriangle,
  ArrowLeft,
  Phone,
  Mail,
  Monitor,
  RefreshCw,
  Printer,
  CheckCircle,
  StickyNote,
  Shield,
  ShieldCheck,
  ShieldAlert,
  ShieldX,
  Clock,
  Calendar,
  Lock,
  XCircle,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { format, parseISO } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { QRCodeSVG } from "qrcode.react";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NotificationSubscribeButton } from "@/components/NotificationSubscribeButton";

interface Order {
  id: string;
  ticket_number: string;
  customer_name: string;
  customer_phone?: string;
  device_type: string;
  device_brand: string;
  device_model: string;
  service_type: string;
  unit_condition: string;
  status: string;
  notes: string | null;
  unit_checks: Record<string, boolean> | null;
  created_at: string;
  invoice_items: any[] | null;
  final_cost: number | null;
  warranty_duration?: number | null;
  warranty_unit?: string | null;
  warranty_expiry?: string | null;
  warranty_notes?: string | null;
  customer_email?: string;
  device_type_other?: string;
  serial_number?: string;
  unit_accessories?: string;
  problem_explanation?: string;
  damage_description?: string;
}

interface Update {
  status: string;
  description: string | null;
  created_at: string;
  cancel_type: string | null;
}

interface Photo {
  photo_url: string;
  label: string;
}


export default function TrackPage() {
  const { ticketId } = useParams();
  const [searchParams] = useSearchParams();
  const approvalToken = (searchParams.get("token") || "").trim();
  const navigate = useNavigate();

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session && ticketId) {
        if (!isRunningAsPWA()) {
          const hasFired = sessionStorage.getItem(`pwa_intent_fired_${ticketId}`);

          if (!hasFired) {
            sessionStorage.setItem(`pwa_intent_fired_${ticketId}`, "true");
            // Jika belum di dalam aplikasi PWA (masih di browser), paksa buka PWA
            openInPWA();
            // Fallback navigasi internal jika popup diblokir atau gagal
            setTimeout(() => {
              navigate(`/dashboard/orders/${ticketId.toUpperCase()}`, { replace: true });
            }, 500);
          } else {
            // Jika sudah pernah dipanggil (berarti fallback), langsung navigasi
            navigate(`/dashboard/orders/${ticketId.toUpperCase()}`, { replace: true });
          }
        } else {
          // Jika sudah di dalam PWA, langsung pindah ke dashboard internal
          navigate(`/dashboard/orders/${ticketId.toUpperCase()}`, { replace: true });
        }
      }
    });
  }, [ticketId, navigate]);

  const [order, setOrder] = useState<Order | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [updates, setUpdates] = useState<Update[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [verifyingToken, setVerifyingToken] = useState(false);
  const [tokenCheck, setTokenCheck] = useState<{
    valid: boolean;
    reason_code?: string;
    message?: string;
    action_note?: string;
    spareparts?: any[];
    labor_cost?: number;
    total_estimate?: number;
    quotation_id?: string | null;
    quotation_number?: string | null;
    quotation_status?: string | null;
  } | null>(null);
  const [decisionModalType, setDecisionModalType] = useState<"approved" | "cancelled" | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [submittingDecision, setSubmittingDecision] = useState(false);
  const [decisionResultMsg, setDecisionResultMsg] = useState<{
    type: "approved" | "cancelled";
    message: string;
    quotationNumber?: string | null;
    quotationStatus?: string | null;
  } | null>(null);

  // Use a ref so the channel builder can always call the latest fetchData
  // without needing fetchData in its dependency array (which would cause
  // the channel to rebuild on every render).
  const fetchDataRef = useRef<() => Promise<void>>(() => Promise.resolve());

  const fetchData = useCallback(async () => {
    if (!ticketId) return;
    try {
      const ticket = ticketId.toUpperCase();
      const { data: orderRows, error } = await supabase.rpc(
        "get_public_order_by_ticket",
        { _ticket: ticket },
      );

      const orderData = Array.isArray(orderRows) ? orderRows[0] : orderRows;
      if (error || !orderData) {
        setNotFound(true);
        setFetchError(null);
        return;
      }
      setOrder(orderData as Order);
      // Store the resolved UUID so realtime can subscribe with a row-level filter.
      setOrderId((orderData as Order).id);
      setNotFound(false);

      const [updatesRes, photosRes] = await Promise.all([
        supabase.rpc("get_public_updates_by_ticket", { _ticket: ticket }),
        supabase.rpc("get_public_photos_by_ticket", { _ticket: ticket }),
      ]);
      if (updatesRes.error) throw updatesRes.error;
      if (photosRes.error) throw photosRes.error;

      setUpdates(((updatesRes.data as Update[]) || []) as Update[]);
      const allPhotos = (photosRes.data as Photo[]) || [];
      const publicPhotos = allPhotos.filter((p) => p.label !== "Bukti Diagnosa");
      setPhotos(publicPhotos);
      setFetchError(null);

      if (approvalToken) {
        setVerifyingToken(true);
        try {
          const { data: verifyRes, error: verifyErr } = await supabase.rpc(
            "verify_customer_approval_token",
            { _ticket: ticket, _token: approvalToken }
          );
          if (verifyErr) {
            setTokenCheck({
              valid: false,
              reason_code: "rpc_error",
              message: "Gagal memverifikasi tautan konfirmasi. Silakan hubungi admin Zona Service.",
            });
          } else {
            setTokenCheck((verifyRes as any) || { valid: false });
          }
        } catch {
          setTokenCheck({
            valid: false,
            reason_code: "rpc_error",
            message: "Terjadi kesalahan saat memverifikasi token.",
          });
        } finally {
          setVerifyingToken(false);
        }
      } else {
        setTokenCheck(null);
      }
    } catch (error) {
      console.error("Failed to fetch tracking data", error);
      setFetchError(error instanceof Error ? error.message : "Koneksi terputus");
    } finally {
      setLoading(false);
    }
  }, [ticketId, approvalToken]);

  // Keep the ref always pointing to the latest fetchData.
  useEffect(() => {
    fetchDataRef.current = fetchData;
  }, [fetchData]);

  useEffect(() => {
    setLoading(true);
    // Reset orderId when ticketId changes so the old channel is torn down first.
    setOrderId(null);
    fetchData();
  }, [ticketId, fetchData]);

  // ─── Realtime: auto-refresh when order status changes ─────────────────────
  // The channel is keyed by the resolved order UUID (not ticketId string) so
  // Supabase can apply row-level filters. This also means the channel only
  // activates after the first fetch resolves — preventing a race where we
  // subscribe before we know which row to watch.
  const buildTrackChannel = useCallback(
    () => {
      // Use a stable callback via ref so channel builders never capture stale
      // fetchData closures and don't need fetchData in their dependency array.
      const onData = () => fetchDataRef.current();

      const channel = supabase.channel(`track-order-${orderId}`);
      // Use the proxy table that is not blocked by RLS for public users
      // This will trigger a refetch whenever the order status is updated
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table: "public_service_updates", filter: `order_id=eq.${orderId}` },
        onData,
      );
      return channel;
    },
    // Re-build the channel only when the resolved order UUID changes.
    // fetchData is intentionally omitted — accessed via fetchDataRef instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orderId],
  );

  // Activate realtime only after the order UUID is known (i.e. after first fetch).
  useReconnectableChannel(!!orderId, buildTrackChannel, fetchData);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      fetchData();
    };
    const handleFocus = () => fetchData();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") fetchData();
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [fetchData]);

  if (fetchError && !loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="max-w-sm w-full text-center border-destructive/30 bg-destructive/5">
          <CardContent className="p-8 space-y-4">
            <AlertTriangle className="h-12 w-12 mx-auto text-destructive" />
            <div>
              <h2 className="text-lg font-bold text-destructive">Koneksi terputus</h2>
              <p className="text-sm text-muted-foreground">{fetchError}</p>
            </div>
            <Button variant="outline" onClick={() => { setFetchError(null); setLoading(true); fetchData(); }}>
              <RefreshCw className="h-4 w-4 mr-2" /> Muat Ulang Data
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-background p-4 max-w-2xl mx-auto space-y-4">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-60 w-full" />
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="max-w-sm w-full text-center">
          <CardContent className="p-8">
            <Monitor className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <h2 className="text-lg font-bold mb-2">Tiket Tidak Ditemukan</h2>
            <p className="text-sm text-muted-foreground mb-4">
              Nomor tiket "{ticketId}" tidak ditemukan dalam sistem.
            </p>
            <Link to="/" className="text-primary hover:underline text-sm">
              ← Kembali ke Beranda
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!order) return null;

  const unitChecks = (order.unit_checks || {}) as Record<string, boolean>;
  const displayStatus = order.status;
  const invoiceItems = (order.invoice_items || []) as { description: string; amount: number }[];

  const handleSubmitCustomerDecision = async () => {
    if (!order || !approvalToken || !decisionModalType) return;
    setSubmittingDecision(true);
    try {
      const { data: res, error } = await supabase.rpc(
        "submit_customer_ticket_decision",
        {
          _ticket: order.ticket_number,
          _token: approvalToken,
          _decision: decisionModalType,
          _reason:
            decisionModalType === "cancelled" ? cancelReason.trim() || null : null,
        }
      );

      if (error) {
        toast.error(error.message || "Gagal menyimpan konfirmasi Anda");
        return;
      }

      const parsed = res as any;
      if (!parsed?.success) {
        toast.error(parsed?.message || "Tautan verifikasi tidak valid atau sudah digunakan.");
        await fetchData();
        setDecisionModalType(null);
        return;
      }

      toast.success(parsed.message || "Konfirmasi berhasil disimpan!");
      setDecisionResultMsg({
        type: decisionModalType,
        message: parsed.message,
        quotationNumber: parsed.quotation_number || tokenCheck?.quotation_number || null,
        quotationStatus:
          parsed.quotation_status ||
          (parsed.quotation_number || tokenCheck?.quotation_number
            ? decisionModalType === "approved"
              ? "approved"
              : "rejected"
            : null),
      });
      // Notify assigned technician, admin, finance, & owner via Web Push (verified via approval_token)
      supabase.functions
        .invoke("notify-staff-update", {
          body: {
            order_id: order.id,
            ticket_number: order.ticket_number,
            approval_token: approvalToken,
            action: "customer_decision",
            decision: decisionModalType,
            status: parsed.new_status || (decisionModalType === "approved" ? "Disetujui Pelanggan" : "Cancelled"),
            reason: decisionModalType === "cancelled" ? cancelReason.trim() || null : null,
            quotation_number: parsed.quotation_number || tokenCheck?.quotation_number || null,
          },
        })
        .catch((err) => console.warn("Failed to notify staff of customer decision:", err));

      setDecisionModalType(null);
      setCancelReason("");
      await fetchData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal menghubungi server");
    } finally {
      setSubmittingDecision(false);
    }
  };

  return (
    <div className="min-h-screen bg-background print:bg-transparent print:min-h-0">
      {/* Print Layout - Only visible when printing */}
      <div className="hidden print:block text-black text-sm font-sans max-w-3xl mx-auto p-4">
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
                <td className="border border-black p-1">{order.customer_phone || "-"}</td>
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
            <li><strong>Garansi Perbaikan:</strong> Garansi servis berlaku selama <strong>{order.warranty_duration !== undefined && order.warranty_duration !== null ? (order.warranty_duration > 0 ? `${order.warranty_duration} Hari` : "Tanpa Garansi") : "30 Hari"}</strong> terhitung sejak unit selesai diperbaiki atau diambil. Garansi ini <strong>hanya berlaku</strong> untuk jenis keluhan dan pergantian suku cadang yang sama.</li>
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
                <td><strong>Nama: Zona Service</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <header className="sticky top-0 z-20 gradient-hero text-primary-foreground p-4 print:hidden">
        <div className="max-w-lg mx-auto">
          <Link to="/" className="flex items-center gap-2 text-sm text-primary-foreground/70 mb-3 hover:text-primary-foreground">
            <ArrowLeft className="h-4 w-4" /> Kembali
          </Link>
          <div className="flex justify-between items-start gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold">{order.ticket_number}</h1>
              <p className="text-primary-foreground/70 text-sm truncate">{order.customer_name}</p>
            </div>
            <StatusBadge status={displayStatus} />
          </div>
          <div className="mt-3 flex justify-between items-center">
            <NotificationSubscribeButton ticketNumber={order.ticket_number} />
            <Button variant="outline" size="sm" onClick={() => window.print()} className="bg-transparent border-primary-foreground/30 text-primary-foreground hover:bg-primary-foreground/10">
              <Printer className="h-4 w-4 mr-2" /> Cetak Tanda Terima
            </Button>
          </div>
        </div>
      </header>

      <div className="max-w-2xl mx-auto p-4 space-y-4 print:hidden">
        {!isOnline && <div className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">Mode offline. Status akan diperbarui saat koneksi kembali.</div>}

        {/* Customer Self-Approval Flow via Unique Verification Token */}
        {decisionResultMsg ? (
          <Card
            className={
              decisionResultMsg.type === "approved"
                ? "border-emerald-500/50 bg-emerald-500/10"
                : "border-rose-500/50 bg-rose-500/10"
            }
          >
            <CardContent className="p-4 flex items-start gap-3">
              {decisionResultMsg.type === "approved" ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="h-5 w-5 text-rose-500 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1.5 text-xs sm:text-sm">
                {decisionResultMsg.type === "approved" && (
                  <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white border-0 text-[11px] font-semibold">
                    Persetujuan Diterima — Siap Dikaitkan ke Pengerjaan Teknisi
                  </Badge>
                )}
                <p className="font-bold text-foreground">
                  {decisionResultMsg.type === "approved"
                    ? "Persetujuan Diterima — Siap Dikaitkan ke Pengerjaan Teknisi"
                    : "Pembatalan Servis Dikonfirmasi"}
                </p>
                <p className="text-muted-foreground leading-relaxed">
                  {decisionResultMsg.message}
                </p>
                {decisionResultMsg.quotationNumber && (
                  <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="text-muted-foreground">Surat Penawaran:</span>
                    <span className="font-mono font-semibold text-foreground">
                      {decisionResultMsg.quotationNumber}
                    </span>
                    <Badge
                      variant="outline"
                      className={
                        decisionResultMsg.quotationStatus === "approved" || decisionResultMsg.type === "approved"
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px]"
                          : "border-rose-500/40 bg-rose-500/10 text-rose-500 text-[10px]"
                      }
                    >
                      {decisionResultMsg.quotationStatus === "approved" || decisionResultMsg.type === "approved"
                        ? "Disetujui Pelanggan"
                        : "Dibatalkan Pelanggan"}
                    </Badge>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        ) : order.status === "Disetujui Pelanggan" ? (
          <Card className="border-emerald-500/50 bg-emerald-500/10">
            <CardContent className="p-4 flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
              <div className="space-y-1.5 text-xs sm:text-sm">
                <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white border-0 text-[11px] font-semibold">
                  Persetujuan Diterima — Siap Dikaitkan ke Pengerjaan Teknisi
                </Badge>
                <p className="text-muted-foreground leading-relaxed">
                  Estimasi biaya perbaikan unit Anda telah disetujui dan tiket siap dilanjutkan ke proses pengerjaan oleh teknisi kami.
                </p>
                {(tokenCheck?.quotation_number || (order.unit_checks as any)?._latest_quotation?.quotation_number) && (
                  <div className="pt-0.5 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="text-muted-foreground">Ref. Surat Penawaran:</span>
                    <span className="font-mono font-semibold text-foreground">
                      {tokenCheck?.quotation_number || (order.unit_checks as any)?._latest_quotation?.quotation_number}
                    </span>
                    <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px]">
                      Disetujui Pelanggan
                    </Badge>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        ) : order.status === "Menunggu Persetujuan Pelanggan" ? (
          !approvalToken ? (
            <Card className="border-amber-500/40 bg-amber-500/5">
              <CardContent className="p-4 flex items-start gap-3 text-xs sm:text-sm">
                <Lock className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold text-foreground">
                    Menunggu Konfirmasi Persetujuan Pelanggan
                  </p>
                  <p className="text-muted-foreground leading-relaxed">
                    Untuk menyetujui atau membatalkan perbaikan secara mandiri, silakan klik{" "}
                    <strong className="text-foreground">tautan verifikasi resmi</strong>{" "}
                    yang dikirimkan oleh Admin / Finance melalui WhatsApp.
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : verifyingToken ? (
            <Card className="border-border">
              <CardContent className="p-5 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <span>Memverifikasi token persetujuan...</span>
              </CardContent>
            </Card>
          ) : tokenCheck?.valid ? (
            <Card className="border-emerald-500/50 bg-emerald-500/5 shadow-md">
              <CardHeader className="p-4 pb-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <CardTitle className="text-sm sm:text-base font-bold flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="h-5 w-5 shrink-0" />
                    <span>Konfirmasi Persetujuan Perbaikan</span>
                  </CardTitle>
                  <Badge className="bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[10px]">
                    Tautan Resmi Terverifikasi
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="p-4 pt-2 space-y-3 text-xs">
                <div className="p-3 rounded-lg bg-background/80 border border-border/70 space-y-2">
                  {tokenCheck.action_note && (
                    <div>
                      <span className="text-muted-foreground block">
                        Info Kerusakan &amp; Tindakan Perbaikan:
                      </span>
                      <p className="font-semibold text-foreground mt-0.5">
                        {tokenCheck.action_note}
                      </p>
                    </div>
                  )}
                  {Array.isArray(tokenCheck.spareparts) &&
                    tokenCheck.spareparts.length > 0 && (
                      <div className={tokenCheck.action_note ? "pt-1 border-t border-border/50" : ""}>
                        <span className="text-muted-foreground block mb-1">
                          Rincian Item Barang / Jasa Perbaikan:
                        </span>
                        <ul className="space-y-0.5 pl-3 list-disc text-foreground">
                          {tokenCheck.spareparts.map((sp: any, idx: number) => {
                            const isCancelled = sp.status === "cancelled";
                            return (
                              <li
                                key={idx}
                                className={
                                  isCancelled ? "line-through text-muted-foreground opacity-70" : ""
                                }
                              >
                                {sp.product_name} ({sp.quantity || 1}x @ Rp{" "}
                                {Number(sp.selling_price || 0).toLocaleString("id-ID")})
                                {isCancelled && (
                                  <span className="ml-1.5 inline-block text-[10px] font-semibold text-rose-500 no-underline">
                                    [Dibatalkan]
                                  </span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  <div className="pt-2 border-t border-border flex items-center justify-between">
                    <span className="text-muted-foreground font-medium">
                      Estimasi Total Biaya:
                    </span>
                    <span className="text-base font-extrabold text-emerald-600 dark:text-emerald-400 font-mono">
                      Rp {Number(tokenCheck.total_estimate || 0).toLocaleString("id-ID")}
                    </span>
                  </div>
                  {tokenCheck.quotation_number && (
                    <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] pt-1">
                      <span className="text-muted-foreground">
                        Ref. Penawaran Resmi:{" "}
                        <span className="font-mono font-semibold text-foreground">
                          {tokenCheck.quotation_number}
                        </span>
                      </span>
                      <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px]">
                        Menunggu Persetujuan Anda
                      </Badge>
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Silakan pilih keputusan Anda di bawah ini. Keputusan yang telah dikirim akan langsung diproses oleh tim teknisi kami.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <Button
                    type="button"
                    onClick={() => setDecisionModalType("approved")}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5 h-10"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Setujui &amp; Lanjutkan Pengerjaan</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setCancelReason("");
                      setDecisionModalType("cancelled");
                    }}
                    className="border-rose-500/40 text-rose-500 hover:bg-rose-500/10 hover:text-rose-400 font-semibold gap-1.5 h-10"
                  >
                    <XCircle className="h-4 w-4" />
                    <span>Batalkan Servis (Cancel)</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="border-rose-500/40 bg-rose-500/5">
              <CardContent className="p-4 flex items-start gap-3 text-xs sm:text-sm">
                <ShieldX className="h-5 w-5 text-rose-500 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold text-rose-500">
                    Token Verifikasi Tidak Valid / Sudah Digunakan
                  </p>
                  <p className="text-muted-foreground leading-relaxed">
                    {tokenCheck?.message ||
                      "Tautan verifikasi tidak valid atau tidak cocok dengan tiket ini. Hubungi Admin Zona Service untuk tautan terbaru."}
                  </p>
                </div>
              </CardContent>
            </Card>
          )
        ) : approvalToken && tokenCheck && !tokenCheck.valid ? (
          <Card className="border-border bg-muted/30">
            <CardContent className="p-3.5 flex items-start gap-2.5 text-xs">
              <AlertTriangle className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-muted-foreground">
                  {tokenCheck.message ||
                    `Tautan persetujuan sudah tidak aktif (Status tiket: ${order.status}).`}
                </p>
                {tokenCheck.quotation_number && (
                  <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 flex-wrap">
                    <span>Surat Penawaran:</span>
                    <span className="font-mono font-semibold text-foreground">
                      {tokenCheck.quotation_number}
                    </span>
                    {tokenCheck.quotation_status && (
                      <Badge variant="outline" className="text-[10px]">
                        {tokenCheck.quotation_status === "approved" || tokenCheck.quotation_status === "invoiced"
                          ? "Disetujui"
                          : tokenCheck.quotation_status === "rejected"
                            ? "Dibatalkan / Ditolak"
                            : tokenCheck.quotation_status}
                      </Badge>
                    )}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        ) : null}

        {/* Kartu Status Masa Garansi (Transparan & Real-Time) */}
        {(() => {
          const uChecks = (order.unit_checks || {}) as Record<string, any>;
          const rawDuration = typeof order.warranty_duration === "number"
            ? order.warranty_duration
            : (typeof uChecks._warranty_duration === "number" ? uChecks._warranty_duration : null);
          const rawExpiry = order.warranty_expiry || uChecks._warranty_expiry || null;
          const rawStartDate = uChecks._warranty_start_date || null;
          const rawNotes = order.warranty_notes || uChecks._warranty_notes || null;

          // 1. Tiket dibatalkan
          if (order.status === "Cancelled" || order.status === "Cancel by Customer" || order.status === "Cancel by Zona Service") {
            return (
              <Card className="border-border">
                <CardContent className="p-3.5 flex items-center gap-3 text-xs">
                  <ShieldAlert className="h-5 w-5 text-muted-foreground shrink-0" />
                  <div>
                    <p className="font-semibold text-foreground">Status Garansi: Tidak Berlaku</p>
                    <p className="text-muted-foreground">
                      Pengerjaan unit pada tiket servis ini dibatalkan, sehingga tidak ada ketentuan garansi yang berlaku.
                    </p>
                  </div>
                </CardContent>
              </Card>
            );
          }

          // 2. Tiket sudah pada tahap akhir (Siap diAmbil dengan garansi aktif, atau tiket lama Close/Closed/Diambil)
          const isFinalCompletedTicket =
            order.status === "Close" ||
            order.status === "Closed" ||
            order.status === "Diambil" ||
            ((order.status === "Siap diAmbil" || order.status === "Siap Diambil") &&
              (Boolean(rawExpiry) || rawDuration === 0));
          if (isFinalCompletedTicket) {
            if (rawDuration === 0) {
              return (
                <Card className="border-border/60">
                  <CardContent className="p-3.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5">
                      <ShieldAlert className="h-5 w-5 text-muted-foreground shrink-0" />
                      <div>
                        <p className="font-semibold text-foreground">Layanan Tanpa Garansi</p>
                        <p className="text-muted-foreground">
                          Layanan atau perbaikan pada tiket ini diselesaikan tanpa masa garansi.
                        </p>
                      </div>
                    </div>
                    <Badge variant="outline" className="text-muted-foreground border-border text-[10px]">
                      0 Hari
                    </Badge>
                  </CardContent>
                </Card>
              );
            }

            if (rawDuration && rawDuration > 0) {
              const now = new Date();
              const expiryDate = rawExpiry ? new Date(rawExpiry) : null;
              const diffTime = expiryDate ? expiryDate.getTime() - now.getTime() : 0;
              const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
              const isExpired = !expiryDate || diffDays <= 0;

              if (!isExpired) {
                return (
                  <Card className="border-emerald-500/40 bg-emerald-500/5 shadow-sm">
                    <CardHeader className="p-3.5 pb-2 flex flex-row items-center justify-between">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-5 w-5 text-emerald-500" />
                        <CardTitle className="text-sm sm:text-base text-emerald-600 dark:text-emerald-400 font-bold">
                          Garansi Servis Aktif
                        </CardTitle>
                      </div>
                      <Badge className="bg-emerald-600 text-white font-bold text-xs px-2.5 py-0.5">
                        Sisa {diffDays} Hari
                      </Badge>
                    </CardHeader>
                    <CardContent className="p-3.5 pt-1 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-emerald-500/20">
                        <span className="text-muted-foreground">
                          Masa Garansi: <strong className="text-foreground">{rawDuration} Hari</strong>
                        </span>
                        {expiryDate && (
                          <span className="text-foreground font-medium flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5 text-emerald-500" />
                            Berlaku s/d: <strong>{format(expiryDate, "dd MMMM yyyy", { locale: idLocale })}</strong>
                          </span>
                        )}
                      </div>
                      {rawStartDate && (
                        <p className="text-[11px] text-muted-foreground">
                          Mulai aktif sejak nota diterbitkan pada{" "}
                          {format(new Date(rawStartDate), "dd MMM yyyy, HH:mm", { locale: idLocale })}
                        </p>
                      )}
                      {rawNotes && (
                        <p className="text-[11px] text-foreground bg-muted/60 p-2 rounded border border-border/40">
                          <strong>Ketentuan:</strong> {rawNotes}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                );
              } else {
                return (
                  <Card className="border-rose-500/40 bg-rose-500/5">
                    <CardHeader className="p-3.5 pb-2 flex flex-row items-center justify-between">
                      <div className="flex items-center gap-2">
                        <ShieldX className="h-5 w-5 text-rose-500" />
                        <CardTitle className="text-sm sm:text-base text-rose-600 dark:text-rose-400 font-bold">
                          Masa Garansi Telah Berakhir
                        </CardTitle>
                      </div>
                      <Badge variant="outline" className="text-rose-500 border-rose-500/40 text-[10px]">
                        Kadaluarsa
                      </Badge>
                    </CardHeader>
                    <CardContent className="p-3.5 pt-1 space-y-1 text-xs">
                      <p className="text-muted-foreground">
                        Masa garansi servis selama <strong>{rawDuration} Hari</strong> telah selesai pada{" "}
                        {expiryDate ? format(expiryDate, "dd MMMM yyyy", { locale: idLocale }) : "-"}.
                      </p>
                      {rawNotes && (
                        <p className="text-[11px] text-muted-foreground italic">
                          Ketentuan sebelumnya: {rawNotes}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                );
              }
            }
          }

          // 3. Sebelum nota dibuat (status masih pengerjaan atau baru "Siap diAmbil")
          if (rawDuration !== null && rawDuration !== undefined) {
            if (rawDuration > 0) {
              return (
                <Card className="border-amber-500/40 bg-amber-500/5">
                  <CardHeader className="p-3.5 pb-2 flex flex-row items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Shield className="h-5 w-5 text-amber-500" />
                      <CardTitle className="text-sm sm:text-base text-amber-600 dark:text-amber-400 font-bold">
                        Garansi Servis: {rawDuration} Hari (Belum Aktif)
                      </CardTitle>
                    </div>
                    <Badge variant="outline" className="text-amber-500 border-amber-500/40 text-[10px]">
                      Belum Aktif
                    </Badge>
                  </CardHeader>
                  <CardContent className="p-3.5 pt-1 space-y-1.5 text-xs">
                    <p className="text-foreground leading-relaxed">
                      ⏳ <strong>Status Garansi:</strong>{" "}
                      <strong>{rawDuration} Hari (Belum Aktif — mulai berjalan saat Struk/Invoice terbit)</strong>. Hitung mundur masa garansi belum dimulai dan akan aktif otomatis saat nota pembayaran diterbitkan di kasir.
                    </p>
                    {rawNotes && (
                      <p className="text-[11px] text-muted-foreground">
                        Ketentuan: {rawNotes}
                      </p>
                    )}
                  </CardContent>
                </Card>
              );
            } else {
              return (
                <Card className="border-border">
                  <CardContent className="p-3.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5">
                      <ShieldAlert className="h-5 w-5 text-muted-foreground shrink-0" />
                      <div>
                        <p className="font-semibold text-foreground">Layanan Tanpa Garansi</p>
                        <p className="text-muted-foreground">
                          Layanan pada tiket ini tidak memiliki masa garansi perbaikan.
                        </p>
                      </div>
                    </div>
                    <Badge variant="outline" className="text-muted-foreground border-border text-[10px]">
                      0 Hari
                    </Badge>
                  </CardContent>
                </Card>
              );
            }
          }

          return null;
        })()}

        {/* Detail Unit */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Detail Unit</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-muted-foreground">Perangkat</span>
                <p className="font-medium">{order.device_type}</p>
              </div>
              <div>
                <span className="text-muted-foreground">Merk</span>
                <p className="font-medium">{order.device_brand}</p>
              </div>
              <div>
                <span className="text-muted-foreground">Model</span>
                <p className="font-medium">{order.device_model}</p>
              </div>
              <div>
                <span className="text-muted-foreground">Tipe Servis</span>
                <p className="font-medium">{order.service_type}</p>
              </div>
              <div>
                <span className="text-muted-foreground">Kondisi</span>
                <p className="font-medium">{order.unit_condition}</p>
              </div>
              <div>
                <span className="text-muted-foreground">Tanggal Masuk</span>
                <p className="font-medium">{new Date(order.created_at).toLocaleDateString("id-ID")}</p>
              </div>
              {(() => {
                const uChecks = (order.unit_checks || {}) as Record<string, any>;
                const rawDuration = typeof order.warranty_duration === "number"
                  ? order.warranty_duration
                  : (typeof uChecks._warranty_duration === "number" ? uChecks._warranty_duration : null);
                const rawExpiry = order.warranty_expiry || uChecks._warranty_expiry || null;

                if (rawDuration === null && !rawExpiry) return null;

                return (
                  <div>
                    <span className="text-muted-foreground">Masa Garansi</span>
                    <p className="font-medium">
                      {(() => {
                        if (rawDuration === 0) return "Tanpa Garansi";
                        if (order.status === "Close" && rawExpiry) {
                          const now = new Date();
                          const expiryDate = new Date(rawExpiry);
                          const diffDays = Math.ceil((expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
                          if (diffDays > 0) {
                            return `Aktif — Sisa ${diffDays} Hari`;
                          }
                          return <span className="text-destructive font-semibold">Telah Berakhir</span>;
                        }
                        if (rawDuration && rawDuration > 0) {
                          return `${rawDuration} Hari (Belum Aktif — mulai berjalan saat Struk/Invoice terbit)`;
                        }
                        return "Tanpa Garansi";
                      })()}
                    </p>
                  </div>
                );
              })()}
            </div>
            {order.notes && (
              <div>
                <span className="text-muted-foreground">Catatan</span>
                <p className="font-medium">{order.notes}</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Unit Checks */}
        {/* Unit Checks */}
        {order.unit_checks && (
          <div className="space-y-4 print:hidden">
            {(() => {
              const STANDARD_CHECK_ITEMS = ["Speaker", "Camera", "Touchpad", "Keyboard", "Wifi", "LCD Panel"];
              const QC_COMPONENTS = ["Speaker", "Camera", "Touchpad", "Keyboard", "Wi-Fi", "USB Port", "LCD Panel"];

              const validChecks: Record<string, boolean> = {};
              const qcChecks: Record<string, any> = {};

              const isManualInitialCheckOnly = Boolean(
                (unitChecks as any)._manual_initial_check_only
              );

              for (const [k, v] of Object.entries(unitChecks)) {
                if (k.startsWith("_")) continue;
                if (k.startsWith("qc_")) {
                  qcChecks[k.replace("qc_", "")] = v;
                } else {
                  validChecks[k] = Boolean(v);
                }
              }

              // Pengecekan Awal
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
                if (!STANDARD_CHECK_ITEMS.includes(k) && k !== "Wi-Fi") {
                  if (v) manualComments.push(k);
                }
              }

              const hasInitialChecks =
                checkedAwal.length > 0 || uncheckedAwal.length > 0 || manualComments.length > 0;
              const hasQcChecks = Object.keys(qcChecks).length > 0;

              return (
                <>
                  {hasInitialChecks && (
                    <Card>
                      <CardHeader className="pb-3">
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
                      <CardHeader className="pb-3">
                        <CardTitle className="text-base">Hasil Quality Control Unit</CardTitle>
                      </CardHeader>
                      <CardContent>
                        {(() => {
                          const uncheckedQc: string[] = [];
                          const checkedQc: string[] = [];

                          for (const item of QC_COMPONENTS) {
                            if (qcChecks[item] !== undefined) {
                              if (!qcChecks[item]) uncheckedQc.push(item);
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

                              {qcChecks.note_text && (
                                <div className="space-y-2 pt-2 border-t border-border mt-2">
                                  <p className="text-sm font-semibold text-muted-foreground">Komentar Tambahan</p>
                                  <div className="text-sm flex items-start gap-2">
                                    <StickyNote className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
                                    <span>{qcChecks.note_text}</span>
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

        {/* Invoice / Rincian Biaya */}
        {invoiceItems.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">💰 Rincian Biaya Servis</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2 text-sm">
                <div className="grid grid-cols-[1fr_auto] gap-2 text-muted-foreground text-xs border-b border-border pb-1">
                  <span>Komponen / Jasa</span>
                  <span className="text-right">Harga</span>
                </div>
                {invoiceItems.map((item, i) => (
                  <div key={i} className="grid grid-cols-[1fr_auto] gap-2">
                    <span>{item.description}</span>
                    <span className="font-medium text-right">Rp {item.amount.toLocaleString("id-ID")}</span>
                  </div>
                ))}
                <div className="grid grid-cols-[1fr_auto] gap-2 pt-2 border-t border-border font-bold">
                  <span>Total Biaya</span>
                  <span className="text-right">Rp {(order.final_cost || 0).toLocaleString("id-ID")}</span>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Photos */}
        {photos.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Foto Unit</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-2">
                {photos.map((p, i) => (
                  <div key={i} className="space-y-1 cursor-pointer" onClick={() => setLightboxUrl(p.photo_url)}>
                    <img
                      src={p.photo_url}
                      alt={p.label}
                      className="rounded-lg w-full aspect-square object-cover hover:opacity-80 transition-opacity"
                    />
                    <p className="text-xs text-center text-muted-foreground">{p.label}</p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Timeline */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Progress Perbaikan</CardTitle>
          </CardHeader>
          <CardContent>
            <StatusTimeline updates={updates} currentStatus={displayStatus} serviceType={order.service_type} />
          </CardContent>
        </Card>

        {/* Help */}
        <Card>
          <CardContent className="p-4 text-center space-y-2">
            <p className="text-sm font-medium">Butuh Bantuan?</p>
            <div className="flex justify-center gap-4 text-sm flex-wrap">
              <a
                href="https://wa.me/6285117081297"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-primary hover:underline"
              >
                <Phone className="h-3 w-3" /> +62 851-1708-1297
              </a>
              <a href="mailto:zonaservicebalikpapan@gmail.com" className="flex items-center gap-1 text-primary hover:underline">
                <Mail className="h-3 w-3" /> zonaservicebalikpapan@gmail.com
              </a>
            </div>
          </CardContent>
        </Card>
      </div>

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

      {/* Customer Self-Approval Confirmation Dialog */}
      <Dialog
        open={!!decisionModalType}
        onOpenChange={(open) => {
          if (!open && !submittingDecision) setDecisionModalType(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle
              className={`flex items-center gap-2 ${decisionModalType === "approved" ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"
                }`}
            >
              {decisionModalType === "approved" ? (
                <>
                  <CheckCircle2 className="h-5 w-5" />
                  <span>Konfirmasi Persetujuan Perbaikan</span>
                </>
              ) : (
                <>
                  <XCircle className="h-5 w-5" />
                  <span>Konfirmasi Pembatalan Servis</span>
                </>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs pt-1">
              {decisionModalType === "approved"
                ? `Dengan menekan konfirmasi, Anda menyetujui estimasi biaya sebesar Rp ${Number(
                  tokenCheck?.total_estimate || 0
                ).toLocaleString("id-ID")} dan teknisi akan segera melanjutkan perbaikan unit.`
                : "Dengan membatalkan servis, unit tidak akan dikerjakan dan Anda dapat mengambil unit kembali di toko (Free Diagnostic)."}
            </DialogDescription>
          </DialogHeader>

          {decisionModalType === "cancelled" && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground block">
                Alasan Pembatalan (Opsional)
              </label>
              <Textarea
                rows={2}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Contoh: Biaya melebihi budget / ingin dipertimbangkan dulu..."
                className="text-xs"
              />
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              disabled={submittingDecision}
              onClick={() => setDecisionModalType(null)}
            >
              Kembali
            </Button>
            <Button
              type="button"
              disabled={submittingDecision}
              onClick={handleSubmitCustomerDecision}
              className={
                decisionModalType === "approved"
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : "bg-rose-600 hover:bg-rose-700 text-white"
              }
            >
              {submittingDecision
                ? "Memproses..."
                : decisionModalType === "approved"
                  ? "Ya, Setujui & Lanjutkan"
                  : "Ya, Batalkan Servis"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
