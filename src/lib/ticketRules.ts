export const STATUS_FLOW = [
  "Diterima",
  "Diagnosa",
  "Menunggu Persetujuan Pelanggan",
  "Disetujui Pelanggan",
  "Menunggu Sparepart",
  "Perbaikan",
  "Selesai",
  "Siap diAmbil",
  "Cancelled",
] as const;

export const INSTALL_STATUS_FLOW = [
  "Diterima",
  "Perbaikan",
  "Selesai",
  "Siap diAmbil",
  "Cancelled",
] as const;

export const POST_DIAGNOSIS_TARGET_STATUSES = [
  "Menunggu Persetujuan Pelanggan",
  "Menunggu Sparepart",
  "Perbaikan",
] as const;

export const STALE_TECHNICIAN_STATUSES = [
  "Diagnosa",
  "Disetujui Pelanggan",
  "Menunggu Sparepart",
  "Perbaikan",
] as const;

export const IN_REPAIR_STATUSES = [
  "Perbaikan",
  "Sedang Dikerjakan",
  "sedang_dikerjakan",
  "Dalam Pengerjaan",
] as const;

export const READY_FOR_PICKUP_STATUSES = [
  "Siap diAmbil",
  "Siap Diambil",
  "siap_diambil",
] as const;

export const NON_CANCELABLE_FOR_TECH = [
  "Siap diAmbil",
  "Siap Diambil",
  "siap_diambil",
  "Close",
  "Closed",
  "Diambil",
  "Cancelled",
  "Cancel",
  "Dibatalkan",
] as const;

export const CLOSED_OR_CANCELLED_STATUSES = [
  "Close",
  "Closed",
  "Diambil",
  "Cancelled",
  "Cancel",
  "Dibatalkan",
] as const;

export function isClosedOrCancelledStatus(status?: string | null): boolean {
  const norm = (status || "").trim().toLowerCase();
  return (CLOSED_OR_CANCELLED_STATUSES as readonly string[]).some(
    (s) => s.toLowerCase() === norm
  );
}

export function canCancelTicketForRole(params: {
  status?: string | null;
  isOwner?: boolean;
  isAdmin?: boolean;
  isFinance?: boolean;
  isTechnician?: boolean;
  assignedTechnicianId?: string | null;
  currentUserId?: string | null;
}): boolean {
  const {
    status,
    isOwner = false,
    isAdmin = false,
    isFinance = false,
    isTechnician = false,
    assignedTechnicianId = null,
    currentUserId = null,
  } = params;

  if (!status || isClosedOrCancelledStatus(status)) {
    return false;
  }

  // Owner boleh Cancel di seluruh status (termasuk Siap diAmbil), kecuali Close & Cancelled
  if (isOwner) {
    return true;
  }

  // Admin, Finance, dan Teknisi diblokir saat status Siap diAmbil
  if (isReadyForPickupStatus(status)) {
    return false;
  }

  if (isAdmin || isFinance) {
    return true;
  }

  // Teknisi boleh Cancel pada tiket yang belum diambil (Diterima) atau miliknya sendiri (Diterima..Selesai)
  if (isTechnician) {
    if (!assignedTechnicianId) return true;
    return Boolean(currentUserId && assignedTechnicianId === currentUserId);
  }

  return false;
}

export const FINAL_COMPLETED_STATUSES = [
  "Siap diAmbil",
  "Siap Diambil",
  "siap_diambil",
  "Close",
  "Closed",
  "Diambil",
] as const;

export const ESTIMATION_LOCKED_FOR_TECH_STATUSES = [
  "Selesai",
  ...FINAL_COMPLETED_STATUSES,
] as const;

export function isEstimationLockedForTechnician(
  isTechnician: boolean,
  status?: string | null
): boolean {
  if (!isTechnician || !status) return false;
  const norm = status.trim().toLowerCase();
  return (ESTIMATION_LOCKED_FOR_TECH_STATUSES as readonly string[]).some(
    (s) => s.toLowerCase() === norm
  );
}

export function canEditTicketEstimation(params: {
  status?: string | null;
  isOwner?: boolean;
  isTechnician?: boolean;
  isMyTicket?: boolean;
}): boolean {
  const { status, isOwner = false, isTechnician = false, isMyTicket = false } = params;
  if (!status || isClosedOrCancelledStatus(status)) return false;
  if (isOwner) return true;
  if (isTechnician) {
    return isMyTicket && !isEstimationLockedForTechnician(true, status);
  }
  return false;
}

export function isInstallServiceType(serviceType?: string | null): boolean {
  if (!serviceType) return false;
  return (
    serviceType.includes("Install Software") ||
    serviceType.includes("Install Hardware")
  );
}

export function isInRepairStatus(status?: string | null): boolean {
  return Boolean(status && (IN_REPAIR_STATUSES as readonly string[]).includes(status));
}

export function isReadyForPickupStatus(status?: string | null): boolean {
  return Boolean(
    status && (READY_FOR_PICKUP_STATUSES as readonly string[]).includes(status)
  );
}

export function isFinalTicketStatus(status?: string | null): boolean {
  return Boolean(
    status && (FINAL_COMPLETED_STATUSES as readonly string[]).includes(status)
  );
}

export interface DiagnosisEstimationItem {
  name?: string | null;
  qty?: number | null;
  price?: number | null;
  status?: string | null;
}

export function validateDiagnosisItems(
  currentStatus: string,
  nextStatus: string,
  estimationItems: DiagnosisEstimationItem[]
): { valid: boolean; message?: string } {
  const isLeavingDiagnosis =
    currentStatus === "Diagnosa" &&
    (POST_DIAGNOSIS_TARGET_STATUSES as readonly string[]).includes(nextStatus);

  if (!isLeavingDiagnosis) {
    return { valid: true };
  }

  const validItems = estimationItems.filter(
    (item) =>
      item.status !== "cancelled" &&
      Boolean(item.name && item.name.trim().length > 0) &&
      Number(item.qty) > 0 &&
      Number(item.price) >= 0
  );

  if (validItems.length === 0) {
    return {
      valid: false,
      message:
        'Wajib mengisi minimal 1 item melalui "Pilih dari Stok" atau "+ Input Barang / Jasa Baru" sebelum keluar dari status Diagnosa.',
    };
  }

  return { valid: true };
}

export const SLA_HOURS_NORMAL = 24;
export const SLA_HOURS_WAITING_SPAREPART = 72;

export function getTicketSlaThresholdMs(status?: string | null): number {
  if (status === "Menunggu Sparepart") {
    return SLA_HOURS_WAITING_SPAREPART * 60 * 60 * 1000;
  }
  return SLA_HOURS_NORMAL * 60 * 60 * 1000;
}

export function isWaitingCustomerApprovalStatus(status?: string | null): boolean {
  return status === "Menunggu Persetujuan Pelanggan";
}

export function isTicketOverdue(
  ticket: { status?: string | null; updated_at?: string | null },
  nowMs: number = Date.now()
): boolean {
  if (!ticket.status || !ticket.updated_at) return false;
  if (isWaitingCustomerApprovalStatus(ticket.status)) return false;
  if (!(STALE_TECHNICIAN_STATUSES as readonly string[]).includes(ticket.status)) {
    return false;
  }
  const updatedMs = new Date(ticket.updated_at).getTime();
  if (Number.isNaN(updatedMs)) return false;
  return nowMs - updatedMs > getTicketSlaThresholdMs(ticket.status);
}

export function canRoleOverrideTicketStatusDropdown(params: {
  isOwner: boolean;
  ticketStatus?: string | null;
  hasActivePendingQuotation: boolean;
}): boolean {
  if (!params.isOwner) return false;
  if (params.ticketStatus === "Cancelled") return false;
  if (params.hasActivePendingQuotation) return false;
  return true;
}
