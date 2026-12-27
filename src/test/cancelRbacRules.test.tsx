import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  canCancelTicketForRole,
  isInRepairStatus,
  isReadyForPickupStatus,
  STATUS_FLOW,
} from "@/lib/ticketRules";
import { OrderStatusActionBar } from "@/components/orders/OrderStatusActionBar";
import { buildServiceWhatsAppMessage } from "@/lib/whatsapp";

function createDetailMock(overrides: Record<string, any> = {}) {
  const noop = vi.fn();
  return {
    navigate: noop,
    order: {
      id: "ord-1",
      ticket_number: "L26009",
      customer_name: "Budi",
      customer_phone: "081234567890",
      status: "Perbaikan",
      service_type: "Non Garansi",
      assigned_technician: "tech-1",
      unit_checks: {},
      created_at: "2026-12-27T00:00:00Z",
      updated_at: "2026-12-27T00:00:00Z",
    },
    isTechnician: true,
    isAdminOrOwner: false,
    isFinance: false,
    isOwner: false,
    isFinanceOrAdmin: false,
    canEditTechnicalProgress: true,
    canCloseTicket: false,
    canCancelOrder: true,
    canOwnerFullOverride: false,
    canReactivate: false,
    assigneeName: "Teknisi Andi",
    activeStatusFlow: STATUS_FLOW,
    currentIndex: STATUS_FLOW.indexOf("Perbaikan"),
    pendingQuotationLock: null,
    shouldLockStatusForDelayReason: false,
    startingRepair: false,
    completingRepair: false,
    triggerQuotationLockIfNeeded: () => false,
    isInRepairStatus,
    isReadyForPickupStatus,
    handleStartServiceClick: noop,
    handleNextStatus: noop,
    isTechStatusBlocked: () => false,
    nextStatusOptions: ["Selesai"],
    statusActionsRef: { current: null },
    statusActionsHighlight: false,
    ownerSelectValue: "",
    openOwnerRollbackForTarget: noop,
    ownerRollbackOpen: false,
    setOwnerRollbackOpen: noop,
    ownerRollbackTarget: "",
    ownerRollbackNote: "",
    setOwnerRollbackNote: noop,
    rollbackNeedsReassign: false,
    reassignTechId: "",
    setReassignTechId: noop,
    technicians: [],
    confirmOwnerRollback: noop,
    rollbackToPerbaikanOpen: false,
    setRollbackToPerbaikanOpen: noop,
    rollbackNote: "",
    setRollbackNote: noop,
    rollbackSiapToPerbaikan: noop,
    cancelDialogOpen: false,
    setCancelDialogOpen: noop,
    cancelType: "Cancel by Customer",
    setCancelType: noop,
    cancelReason: "",
    setCancelReason: noop,
    confirmCancel: noop,
    qcDialogOpen: false,
    setQcDialogOpen: noop,
    qcChecks: {},
    setQcChecks: noop,
    qcNote: "",
    setQcNote: noop,
    confirmQcAndComplete: noop,
    invoiceOpen: false,
    setInvoiceOpen: noop,
    invoiceItems: [],
    setInvoiceItems: noop,
    saveInvoice: noop,
    reactivateOpen: false,
    setReactivateOpen: noop,
    reactivateReason: "",
    setReactivateReason: noop,
    confirmReactivate: noop,
    handleCancelledToClose: noop,
    handleSendCustomerApprovalWA: noop,
    startWorkModalOpen: false,
    setStartWorkModalOpen: noop,
    isStartWorkModalOpen: false,
    setIsStartWorkModalOpen: noop,
    handleConfirmStartWorkTarget: noop,
    confirmStartWork: noop,
    completeRepairConfirmOpen: false,
    setCompleteRepairConfirmOpen: noop,
    handleCompleteUnitRepair: noop,
    readyForPickupDialogOpen: false,
    setReadyForPickupDialogOpen: noop,
    readyNotes: "",
    setReadyNotes: noop,
    confirmReadyForPickup: noop,
    warrantyDuration: null,
    setWarrantyDuration: noop,
    warrantyPreset: "30",
    setWarrantyPreset: noop,
    warrantyUnit: "hari",
    setWarrantyUnit: noop,
    warrantyNotes: "",
    setWarrantyNotes: noop,
    statusDialogOpen: false,
    setStatusDialogOpen: noop,
    pendingStatus: "",
    statusNote: "",
    setStatusNote: noop,
    internalDiagNote: "",
    setInternalDiagNote: noop,
    diagnosisPhotos: [],
    setDiagnosisPhotos: noop,
    uploadingDiagPhotos: false,
    isClosingStatus: false,
    isDiagnosaToKonfirmasi: false,
    ticketSpareparts: [],
    totalEstimate: 0,
    handleConfirmStatusUpdate: noop,
    confirmStatusUpdate: noop,
    clearDrafts: noop,
    ...overrides,
  } as any;
}

describe("Cancel RBAC Rules (Teknisi, Admin, Finance, Owner)", () => {
  const techAllowed = [
    "Diterima",
    "Diagnosa",
    "Menunggu Persetujuan Pelanggan",
    "Disetujui Pelanggan",
    "Menunggu Sparepart",
    "Perbaikan",
    "Selesai",
  ];

  it("enforces exact Cancel visibility matrix per role & status via canCancelTicketForRole", () => {
    for (const status of techAllowed) {
      expect(
        canCancelTicketForRole({
          status,
          isTechnician: true,
          assignedTechnicianId: status === "Diterima" ? null : "tech-1",
          currentUserId: "tech-1",
        })
      ).toBe(true);

      expect(canCancelTicketForRole({ status, isAdmin: true })).toBe(true);
      expect(canCancelTicketForRole({ status, isFinance: true })).toBe(true);
      expect(canCancelTicketForRole({ status, isOwner: true })).toBe(true);
    }

    // Siap diAmbil: blocked for Teknisi, Admin, Finance — ALLOWED for Owner
    for (const readyStatus of ["Siap diAmbil", "Siap Diambil"]) {
      expect(
        canCancelTicketForRole({
          status: readyStatus,
          isTechnician: true,
          assignedTechnicianId: "tech-1",
          currentUserId: "tech-1",
        })
      ).toBe(false);
      expect(canCancelTicketForRole({ status: readyStatus, isAdmin: true })).toBe(false);
      expect(canCancelTicketForRole({ status: readyStatus, isFinance: true })).toBe(false);
      expect(canCancelTicketForRole({ status: readyStatus, isOwner: true })).toBe(true);
    }

    // Close / Cancelled: blocked for ALL roles including Owner
    for (const terminal of ["Close", "Closed", "Diambil", "Cancelled"]) {
      expect(canCancelTicketForRole({ status: terminal, isOwner: true })).toBe(false);
      expect(
        canCancelTicketForRole({
          status: terminal,
          isTechnician: true,
          assignedTechnicianId: "tech-1",
          currentUserId: "tech-1",
        })
      ).toBe(false);
    }

    // Technician cannot cancel another technician's ticket
    expect(
      canCancelTicketForRole({
        status: "Perbaikan",
        isTechnician: true,
        assignedTechnicianId: "tech-2",
        currentUserId: "tech-1",
      })
    ).toBe(false);
  });

  it("shows Cancel button for Teknisi on Diterima..Selesai and hides it on Siap diAmbil & Close", () => {
    const { rerender } = render(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createDetailMock({
            order: {
              id: "ord-1",
              ticket_number: "L26009",
              status: "Selesai",
              assigned_technician: "tech-1",
              unit_checks: {},
            },
            isTechnician: true,
            canEditTechnicalProgress: true,
            canCancelOrder: true,
          })}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: /Batalkan Tiket \(Cancel\)/i })).toBeInTheDocument();

    // Unassigned Diterima ticket for Teknisi still renders Cancel button
    rerender(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createDetailMock({
            order: {
              id: "ord-1",
              ticket_number: "L26009",
              status: "Diterima",
              assigned_technician: null,
              unit_checks: {},
            },
            isTechnician: true,
            canEditTechnicalProgress: false,
            canCancelOrder: true,
          })}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: /Batalkan Tiket \(Cancel\)/i })).toBeInTheDocument();

    // Siap diAmbil for Teknisi hides Cancel button
    rerender(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createDetailMock({
            order: {
              id: "ord-1",
              ticket_number: "L26009",
              status: "Siap diAmbil",
              assigned_technician: "tech-1",
              unit_checks: {},
            },
            isTechnician: true,
            canEditTechnicalProgress: true,
            canCancelOrder: false,
          })}
        />
      </MemoryRouter>
    );
    expect(screen.queryByRole("button", { name: /Batalkan Tiket \(Cancel\)/i })).toBeNull();
  });

  it("allows Owner Cancel button on Siap diAmbil while hiding it on Close", () => {
    const { rerender } = render(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createDetailMock({
            order: {
              id: "ord-1",
              ticket_number: "L26009",
              status: "Siap diAmbil",
              assigned_technician: "tech-1",
              unit_checks: {},
            },
            isTechnician: false,
            isAdminOrOwner: true,
            isOwner: true,
            canEditTechnicalProgress: false,
            canCloseTicket: true,
            canCancelOrder: true,
            canOwnerFullOverride: true,
          })}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: /Batalkan Tiket \(Cancel\)/i })).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createDetailMock({
            order: {
              id: "ord-1",
              ticket_number: "L26009",
              status: "Close",
              assigned_technician: "tech-1",
              unit_checks: {},
            },
            isTechnician: false,
            isAdminOrOwner: true,
            isOwner: true,
            canEditTechnicalProgress: false,
            canCloseTicket: true,
            canCancelOrder: false,
            canOwnerFullOverride: true,
          })}
        />
      </MemoryRouter>
    );
    expect(screen.queryByRole("button", { name: /Batalkan Tiket \(Cancel\)/i })).toBeNull();
  });

  it("formats WhatsApp Cancel template with cancellation reason and verifies SQL migration triggers", () => {
    const msg = buildServiceWhatsAppMessage({
      ticket_number: "L26009",
      customer_name: "Budi",
      device_brand: "Asus",
      device_type: "Laptop",
      status: "Cancelled",
      unit_checks: { _cancellation_reason: "Pelanggan membatalkan karena biaya" },
    });
    expect(msg).toMatch(/Dibatalkan/i);
    expect(msg).toMatch(/Pelanggan membatalkan karena biaya/i);

    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261227100000_rbac_cancel_technician_and_owner_override.sql"
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    expect(sql).toMatch(/Role Teknisi tidak diizinkan membatalkan tiket pada status Siap Diambil atau Close/i);
    expect(sql).toMatch(/Hanya role Owner yang diizinkan membatalkan tiket pada status Siap Diambil/i);
    expect(sql).toMatch(/v_is_admin OR v_is_finance OR v_is_owner.*NEW\.status = 'Cancelled'/i);
  });
});
