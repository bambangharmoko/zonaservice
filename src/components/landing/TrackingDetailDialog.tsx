import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Calendar, Clock, ExternalLink, ImageIcon, Loader2, RefreshCw, SearchX, Share2, Wrench } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/integrations/api/client";
import { getPublicUrl } from "@/lib/appUrls";
import { useIsMobile } from "@/hooks/use-mobile";
import { StatusBadge } from "@/components/StatusBadge";
import { StatusTimeline } from "@/components/StatusTimeline";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import type { OrderResult } from "./landingData";

interface PublicUpdate {
  status: string;
  description: string | null;
  created_at: string;
  cancel_type?: string | null;
}

interface PublicPhoto {
  photo_url: string;
  label: string;
}

export interface PublicOrderDetail {
  id: string;
  ticket_number: string;
  customer_name: string;
  device_type: string;
  device_brand: string;
  device_model: string;
  service_type: string;
  unit_condition?: string | null;
  status: string;
  notes?: string | null;
  unit_checks?: Record<string, unknown> | null;
  created_at: string;
  invoice_items?: Array<{ description: string; amount: number }> | null;
  final_cost?: number | null;
  warranty_duration?: number | null;
  warranty_unit?: string | null;
  warranty_expiry?: string | null;
  warranty_notes?: string | null;
}

interface TrackingDetailDialogProps {
  open: boolean;
  ticketNumber: string | null;
  summary?: OrderResult | null;
  onOpenChange: (open: boolean) => void;
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function DetailBody({
  loading,
  error,
  order,
  summary,
  updates,
  photos,
  onRetry,
}: {
  loading: boolean;
  error: string | null;
  order: PublicOrderDetail | null;
  summary?: OrderResult | null;
  updates: PublicUpdate[];
  photos: PublicPhoto[];
  onRetry: () => void;
}) {
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-14 text-neutral-500">
        <Loader2 className="h-6 w-6 animate-spin text-[#EE543D]" />
        <span className="text-xs sm:text-sm">Memuat detail progres servis...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-center">
        <SearchX className="mx-auto h-8 w-8 text-rose-400" />
        <p className="mt-2 text-sm font-semibold text-neutral-900">{error}</p>
        <Button type="button" variant="outline" size="sm" onClick={onRetry} className="mt-3 rounded-xl">
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Coba Lagi
        </Button>
      </div>
    );
  }

  if (!order) return null;

  const deviceLabel = [order.device_brand, order.device_model].filter(Boolean).join(" ") || "-";
  const invoiceItems = Array.isArray(order.invoice_items) ? order.invoice_items : [];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-neutral-200 bg-[#FAFAFA] p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#EE543D]">
              Tiket Servis
            </p>
            <h3 className="mt-1 font-mono text-lg font-bold tracking-wide text-[#111111]">
              {order.ticket_number || summary?.ticket_number}
            </h3>
            <p className="mt-0.5 truncate text-sm font-medium text-neutral-800">{order.customer_name}</p>
          </div>
          <StatusBadge status={order.status} />
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-neutral-200 pt-3 text-xs">
          <div className="min-w-0">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
              Perangkat
            </span>
            <p className="mt-0.5 truncate font-medium text-neutral-900">
              {order.device_type} — {deviceLabel}
            </p>
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
              Tipe Servis
            </span>
            <p className="mt-0.5 truncate font-medium text-neutral-900">{order.service_type}</p>
          </div>
          <div className="min-w-0">
            <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
              <Calendar className="h-3 w-3" /> Tanggal Masuk
            </span>
            <p className="mt-0.5 font-medium text-neutral-900">{formatDateTime(order.created_at)}</p>
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
              Kondisi Unit
            </span>
            <p className="mt-0.5 truncate font-medium text-neutral-900">{order.unit_condition || "-"}</p>
          </div>
        </div>

        {order.notes && (
          <div className="mt-3 rounded-xl border border-neutral-200 bg-white p-3 text-xs">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
              Catatan
            </span>
            <p className="mt-1 whitespace-pre-line text-neutral-700">{order.notes}</p>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-neutral-200 bg-white p-4">
        <div className="mb-4 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#EE543D]/10 text-[#EE543D]">
            <Clock className="h-3.5 w-3.5" />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-[#111111]">Riwayat Perjalanan Servis</h3>
            <p className="text-[11px] text-neutral-500">Tahapan pengerjaan unit Anda dari waktu ke waktu.</p>
          </div>
        </div>
        {updates.length > 0 ? (
          <StatusTimeline
            updates={updates}
            currentStatus={order.status}
            serviceType={order.service_type}
          />
        ) : (
          <p className="rounded-xl border border-dashed border-neutral-200 bg-[#FAFAFA] p-5 text-center text-xs text-neutral-500">
            Belum ada riwayat pembaruan untuk tiket ini.
          </p>
        )}
      </div>

      {invoiceItems.length > 0 && (
        <div className="rounded-2xl border border-neutral-200 bg-white p-4">
          <div className="mb-3 flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#EE543D]/10 text-[#EE543D]">
              <Wrench className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-sm font-semibold text-[#111111]">Rincian Biaya Servis</h3>
          </div>
          <div className="space-y-2 text-xs">
            {invoiceItems.map((item, index) => (
              <div key={`${item.description}-${index}`} className="flex items-start justify-between gap-3">
                <span className="text-neutral-600">{item.description}</span>
                <span className="shrink-0 font-medium text-neutral-900">
                  Rp {Number(item.amount || 0).toLocaleString("id-ID")}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between border-t border-neutral-200 pt-2 text-sm font-bold text-neutral-900">
              <span>Total Biaya</span>
              <span>Rp {Number(order.final_cost || 0).toLocaleString("id-ID")}</span>
            </div>
          </div>
        </div>
      )}

      {photos.length > 0 && (
        <div className="rounded-2xl border border-neutral-200 bg-white p-4">
          <div className="mb-3 flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#EE543D]/10 text-[#EE543D]">
              <ImageIcon className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-sm font-semibold text-[#111111]">Foto Unit</h3>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {photos.map((photo, index) => (
              <div key={`${photo.photo_url}-${index}`} className="space-y-1">
                <img
                  src={photo.photo_url}
                  alt={photo.label || "Foto unit"}
                  loading="lazy"
                  className="aspect-square w-full rounded-xl border border-neutral-200 object-cover"
                />
                <p className="truncate text-center text-[10px] text-neutral-500">{photo.label}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function TrackingDetailDialog({
  open,
  ticketNumber,
  summary,
  onOpenChange,
}: TrackingDetailDialogProps) {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [order, setOrder] = useState<PublicOrderDetail | null>(null);
  const [updates, setUpdates] = useState<PublicUpdate[]>([]);
  const [photos, setPhotos] = useState<PublicPhoto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!open || !ticketNumber) return;
    let cancelled = false;
    const ticket = ticketNumber.toUpperCase();

    const load = async () => {
      setLoading(true);
      setError(null);
      setOrder(null);
      setUpdates([]);
      setPhotos([]);
      try {
        const [orderRes, updatesRes, photosRes] = await Promise.all([
          api.rpc("get_public_order_by_ticket", { _ticket: ticket }),
          api.rpc("get_public_updates_by_ticket", { _ticket: ticket }),
          api.rpc("get_public_photos_by_ticket", { _ticket: ticket }),
        ]);
        if (cancelled) return;
        if (orderRes.error) throw new Error(orderRes.error.message || "Gagal memuat detail tiket");
        const rawOrder = orderRes.data as PublicOrderDetail[] | PublicOrderDetail | null;
        const found = Array.isArray(rawOrder) ? rawOrder[0] : rawOrder;
        if (!found) throw new Error("Tiket tidak ditemukan");
        setOrder(found);
        setUpdates(
          !updatesRes.error && Array.isArray(updatesRes.data)
            ? (updatesRes.data as PublicUpdate[])
            : []
        );
        const rawPhotos =
          !photosRes.error && Array.isArray(photosRes.data)
            ? (photosRes.data as PublicPhoto[])
            : [];
        setPhotos(rawPhotos.filter((photo) => photo.label !== "Bukti Diagnosa"));
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Gagal memuat detail progres servis");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [open, ticketNumber, reloadKey, summary?.status]);

  const retry = useCallback(() => setReloadKey((value) => value + 1), []);
  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setOrder(null);
        setUpdates([]);
        setPhotos([]);
        setError(null);
        setLoading(false);
      }
      onOpenChange(nextOpen);
    },
    [onOpenChange]
  );
  const showLoading = loading || (open && Boolean(ticketNumber) && !order && !error);
  const description = ticketNumber ? `Tiket ${ticketNumber.toUpperCase()}` : "Rincian progres servis";

  const actionTicket = order?.ticket_number || ticketNumber || "";
  const showActions = Boolean(order && !showLoading && !error && actionTicket);

  const handleShareProgress = async () => {
    if (!actionTicket) return;
    const normalizedTicket = actionTicket.toUpperCase();
    const url = getPublicUrl(`/track/${encodeURIComponent(normalizedTicket)}`);
    const title = `Progres Servis ${normalizedTicket}`;
    const text = `Pantau progres servis ${normalizedTicket} di Zona Service Balikpapan.`;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ title, text, url });
        return;
      }
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        toast.success("Tautan progres servis berhasil disalin.");
        return;
      }
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      toast.error("Gagal membagikan tautan progres servis.");
    }
  };

  const handleOpenDetail = () => {
    if (!actionTicket) return;
    const normalizedTicket = actionTicket.toUpperCase();
    handleOpenChange(false);
    navigate(`/track/${encodeURIComponent(normalizedTicket)}`);
  };

  const body = (
    <DetailBody
      loading={showLoading}
      error={error}
      order={order}
      summary={summary}
      updates={updates}
      photos={photos}
      onRetry={retry}
    />
  );

  const actions = showActions ? (
    <div className="flex flex-col-reverse gap-2 border-t border-neutral-100 bg-white px-5 py-4 sm:flex-row sm:px-6">
      <Button
        type="button"
        variant="outline"
        onClick={() => void handleShareProgress()}
        className="h-10 flex-1 rounded-xl border-neutral-200 text-[#111111] hover:bg-neutral-50"
      >
        <Share2 className="mr-1.5 h-4 w-4" />
        Bagikan Progres
      </Button>
      <Button
        type="button"
        onClick={handleOpenDetail}
        className="h-10 flex-1 rounded-xl bg-[#EE543D] text-white hover:bg-[#D9442E]"
      >
        <ExternalLink className="mr-1.5 h-4 w-4" />
        Lihat Detail
      </Button>
    </div>
  ) : null;

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={handleOpenChange}>
        <DrawerContent className="max-h-[90vh] rounded-t-2xl bg-white">
          <DrawerHeader className="border-b border-neutral-100 px-5 pb-4 pt-2 text-left">
            <DrawerTitle className="text-base font-semibold text-[#111111]">
              Detail Progres Servis
            </DrawerTitle>
            <DrawerDescription className="text-xs text-neutral-500">{description}</DrawerDescription>
          </DrawerHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-4">{body}</div>
          {actions}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
        <DialogHeader className="border-b border-neutral-100 bg-[#FAFAFA] px-6 py-5 pr-12 text-left">
          <DialogTitle className="text-base font-semibold text-[#111111]">
            Detail Progres Servis
          </DialogTitle>
          <DialogDescription className="text-xs text-neutral-500">{description}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{body}</div>
        {actions}
      </DialogContent>
    </Dialog>
  );
}
