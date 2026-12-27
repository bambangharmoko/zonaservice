import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  isEstimationLockedForTechnician,
  isInRepairStatus,
  isReadyForPickupStatus,
  STATUS_FLOW,
} from "@/lib/ticketRules";
import { OrderEstimationSection } from "@/components/orders/OrderEstimationSection";
import { OrderStatusActionBar } from "@/components/orders/OrderStatusActionBar";

function createEstimationDetailMock(overrides: Record<string, any> = {}) {
  const noop = vi.fn();
  return {
    navigate: noop,
    order: {
      id: "ord-1",
      ticket_number: "L26088",
      customer_name: "Budi",
      status: "Perbaikan",
      service_type: "Non Garansi",
      assigned_technician: "tech-1",
      warranty_duration: 30,
      warranty_unit: "hari",
      warranty_expiry: null,
      unit_checks: { _warranty_duration: 30, _used_spareparts: [] },
    },
    hasRole: () => false,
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
    nextStatusOptions: ["Siap diAmbil"],
    statusActionsRef: { current: null },
    statusActionsHighlight: false,
    estimateCardRef: { current: null },
    estimateHighlight: false,
    ticketSpareparts: [
      {
        id: "part-1",
        product_id: "prod-1",
        product_name: "SSD NVMe 512GB",
        sku: "SRP-0001",
        purchase_price: 450000,
        selling_price: 650000,
        quantity: 1,
        unit: "Pcs",
        is_service: false,
      },
    ],
    togglingPartId: null,
    handleOpenAddPart: noop,
    setNewPartModalOpen: noop,
    handleToggleSparepartStatus: noop,
    handleRemoveSparepart: noop,
    openOwnerEditWarrantyModal: noop,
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
    totalEstimate: 650000,
    handleConfirmStatusUpdate: noop,
    confirmStatusUpdate: noop,
    clearDrafts: noop,
    ...overrides,
  } as any;
}

describe("Technician Estimation Section Lock (Selesai, Siap Diambil, Close)", () => {
  it("evaluates isEstimationLockedForTechnician accurately across roles and statuses", () => {
    for (const lockedStatus of [
      "Selesai",
      "Siap diAmbil",
      "Siap Diambil",
      "Close",
      "Closed",
      "Diambil",
    ]) {
      expect(isEstimationLockedForTechnician(true, lockedStatus)).toBe(true);
      expect(isEstimationLockedForTechnician(false, lockedStatus)).toBe(false);
    }

    for (const editableStatus of [
      "Diterima",
      "Diagnosa",
      "Menunggu Persetujuan Pelanggan",
      "Disetujui Pelanggan",
      "Menunggu Sparepart",
      "Perbaikan",
    ]) {
      expect(isEstimationLockedForTechnician(true, editableStatus)).toBe(false);
    }
  });

  it("locks estimation controls & renders Terkunci badge for Teknisi on Selesai, Siap diAmbil, and Close while keeping items readable", () => {
    for (const status of ["Selesai", "Siap diAmbil", "Close"]) {
      const { unmount } = render(
        <OrderEstimationSection
          detail={createEstimationDetailMock({
            order: {
              id: "ord-1",
              status,
              assigned_technician: "tech-1",
              unit_checks: { _used_spareparts: [] },
            },
            isTechnician: true,
            canEditTechnicalProgress: true,
          })}
        />
      );

      expect(screen.getByText("Terkunci")).toBeInTheDocument();
      expect(screen.getByText("SSD NVMe 512GB")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Pilih dari Stok/i })).toBeNull();
      expect(
        screen.queryByRole("button", { name: /\+ Input Barang \/ Jasa Baru/i })
      ).toBeNull();
      expect(
        screen.queryByTitle("Hapus permanen dari tiket & kembalikan stok")
      ).toBeNull();
      unmount();
    }
  });

  it("keeps estimation editable for Teknisi on Diagnosa & Perbaikan and allows Selesai -> Siap Diambil transition", () => {
    const { rerender } = render(
      <MemoryRouter>
        <OrderEstimationSection
          detail={createEstimationDetailMock({
            order: { id: "ord-1", status: "Diagnosa", unit_checks: {} },
            isTechnician: true,
            canEditTechnicalProgress: true,
          })}
        />
      </MemoryRouter>
    );

    expect(screen.queryByText("Terkunci")).toBeNull();
    expect(screen.getByRole("button", { name: /Pilih dari Stok/i })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /\+ Input Barang \/ Jasa Baru/i })
    ).toBeInTheDocument();
    expect(
      screen.getByTitle("Hapus permanen dari tiket & kembalikan stok")
    ).toBeInTheDocument();

    // Verify Selesai -> Siap Diambil and Cancel still available to Teknisi when Selesai estimation is locked
    rerender(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createEstimationDetailMock({
            order: { id: "ord-1", status: "Selesai", assigned_technician: "tech-1", unit_checks: {} },
            isTechnician: true,
            canEditTechnicalProgress: true,
            canCancelOrder: true,
          })}
        />
      </MemoryRouter>
    );

    expect(
      screen.getByRole("button", { name: /Siap Diambil \(Tahap Akhir\)/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Batalkan Tiket \(Cancel\)/i })
    ).toBeInTheDocument();
  });

  it("leaves non-technician roles (Owner/Admin/Finance) unchanged on Selesai, Siap diAmbil, and Close", () => {
    for (const status of ["Selesai", "Siap diAmbil", "Close"]) {
      const { unmount } = render(
        <OrderEstimationSection
          detail={createEstimationDetailMock({
            order: { id: "ord-1", status, unit_checks: {} },
            isTechnician: false,
            isOwner: true,
            hasRole: (r: string) => r === "owner",
            canEditTechnicalProgress: false,
          })}
        />
      );
      expect(screen.queryByText("Terkunci")).toBeNull();
      expect(screen.getByText("SSD NVMe 512GB")).toBeInTheDocument();
      unmount();
    }
  });
});
