import { CheckCircle2, Circle, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

// Alur status normal berakhir di Siap Diambil (tahap akhir)
const STATUS_ORDER = [
  { status: "Diterima", label: "Diterima" },
  { status: "Diagnosa", label: "Diagnosa" },
  { status: "Menunggu Persetujuan Pelanggan", label: "Menunggu Persetujuan Pelanggan" },
  { status: "Disetujui Pelanggan", label: "Disetujui Pelanggan" },
  { status: "Menunggu Sparepart", label: "Menunggu Sparepart" },
  { status: "Perbaikan", label: "Perbaikan" },
  { status: "Selesai", label: "Selesai" },
  { status: "Siap diAmbil", label: "Siap Diambil" },
  { status: "Cancelled", label: "Cancelled" },
];

const isInstallServiceType = (serviceType?: string) => {
  if (!serviceType) return false;
  return serviceType.includes("Install Software") || serviceType.includes("Install Hardware");
};

const INSTALL_STATUS_ORDER = [
  { status: "Diterima", label: "Diterima" },
  { status: "Perbaikan", label: "Sedang Dikerjakan" },
  { status: "Menunggu Sparepart", label: "Menunggu Sparepart", optional: true },
  { status: "Selesai", label: "Selesai" },
  { status: "Siap diAmbil", label: "Siap Diambil" },
  { status: "Cancelled", label: "Cancelled", optional: true },
];

const LEGACY_CLOSED_STATUSES = new Set(["Close", "Closed", "Diambil"]);

interface Update {
  status: string;
  description: string | null;
  created_at: string;
  cancel_type?: string | null;
}

export function StatusTimeline({
  updates,
  currentStatus,
  serviceType,
}: {
  updates: Update[];
  currentStatus: string;
  serviceType?: string;
}) {
  const isCancelled = currentStatus === "Cancelled";
  const latestUpdateByStatus = updates.reduce<Record<string, Update>>((acc, update) => {
    acc[update.status] = update;
    return acc;
  }, {});
  const isInstallService = isInstallServiceType(serviceType);

  // Bangun daftar step timeline:
  // - Untuk tiket install: saring step Pending & Cancelled yang tidak relevan
  // - Untuk tiket normal: tampilkan semua step, tapi sembunyikan "Cancelled"
  //   jika tiket tidak pernah di-cancel (tidak ada update Cancelled)
  const baseSteps = isInstallService
    ? INSTALL_STATUS_ORDER.filter((step) => {
        if (step.status === "Menunggu Sparepart") {
          return latestUpdateByStatus[step.status] || currentStatus === "Menunggu Sparepart";
        }
        if (step.status === "Cancelled") return isCancelled || !!latestUpdateByStatus["Cancelled"];
        return true;
      })
    : STATUS_ORDER.filter((step) => {
        if (step.status === "Cancelled") return isCancelled || !!latestUpdateByStatus["Cancelled"];
        return true;
      });

  // Kompatibilitas tiket lama yang tersimpan dengan status Close / Closed / Diambil
  const hasLegacyClosed =
    LEGACY_CLOSED_STATUSES.has(currentStatus) || Boolean(latestUpdateByStatus["Close"]);
  const timelineSteps = hasLegacyClosed
    ? [
        ...baseSteps,
        {
          status: LEGACY_CLOSED_STATUSES.has(currentStatus) ? currentStatus : "Close",
          label: currentStatus === "Diambil" ? "Diambil" : "Close",
        },
      ]
    : baseSteps;

  const normalizedCurrentStatus =
    currentStatus === "Siap Diambil" ? "Siap diAmbil" : currentStatus;
  const currentIndex = timelineSteps.findIndex((step) => step.status === normalizedCurrentStatus);

  return (
    <div className="space-y-0">
      {timelineSteps.map((step, index) => {
        const update = latestUpdateByStatus[step.status];
        const isCurrent = step.status === normalizedCurrentStatus;
        // Any step before the active status counts as passed, even if a status was
        // skipped/overridden and has no service_updates row (e.g. Diagnosa skipped).
        const isCompleted = !isCurrent && currentIndex >= 0 && index < currentIndex;
        const showDetails = isCurrent || isCompleted;
        const isCancelStep = step.status === "Cancelled";

        return (
          <div
            key={step.status}
            className="flex gap-3"
            data-status={step.status}
            data-state={isCurrent ? "current" : isCompleted ? "completed" : "pending"}
          >
            <div className="flex flex-col items-center">
              {isCurrent && isCancelStep ? (
                // Step aktif Cancel: gunakan ikon X merah
                <XCircle className="h-5 w-5 text-destructive shrink-0" />
              ) : isCurrent ? (
                <Circle className="h-5 w-5 text-primary shrink-0 fill-primary" />
              ) : isCompleted && isCancelStep ? (
                // Step Cancel yang sudah selesai (misalnya unit sudah diambil setelah cancel)
                <XCircle className="h-5 w-5 text-destructive/60 shrink-0" />
              ) : isCompleted ? (
                <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
              ) : (
                <Circle className="h-5 w-5 text-muted-foreground/40 shrink-0" />
              )}
              {index < timelineSteps.length - 1 && (
                <div className={cn(
                  "w-0.5 h-8",
                  index < currentIndex ? (isCancelStep ? "bg-destructive/40" : "bg-success") : "bg-border"
                )} />
              )}
            </div>
            <div className="min-w-0 flex-1 pb-6 -mt-0.5">
              <p className={cn(
                "break-words text-sm font-medium",
                isCurrent && isCancelStep
                  ? "text-destructive"
                  : showDetails
                    ? "text-foreground"
                    : "text-muted-foreground"
              )}>
                {step.label}
              </p>
              {showDetails && update && (
                <>
                  {isCancelStep && update.cancel_type && (
                    <p className="text-xs text-destructive/80 mt-0.5">{update.cancel_type}</p>
                  )}
                  {update.description && (
                    <p className="break-words text-xs text-muted-foreground mt-0.5">{update.description}</p>
                  )}
                  <p className="text-xs text-muted-foreground/60 mt-0.5">
                    {new Date(update.created_at).toLocaleString("id-ID")}
                  </p>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
