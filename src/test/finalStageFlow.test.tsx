import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  INSTALL_STATUS_FLOW,
  isFinalTicketStatus,
  isInRepairStatus,
  isReadyForPickupStatus,
  STATUS_FLOW,
} from "@/lib/ticketRules";
import { StatusTimeline } from "@/components/StatusTimeline";
import { OrderStatusActionBar } from "@/components/orders/OrderStatusActionBar";
import { buildServiceWhatsAppMessage } from "@/lib/whatsapp";

function createBaseDetailMock(overrides: Record<string, any> = {}) {
  const noop = vi.fn();
  return {
    navigate: noop,
    order: {
      id: "ord-1",
      ticket_number: "L26001",
      customer_name: "Budi",
      customer_phone: "081234567890",
      status: "Perbaikan",
      service_type: "Non Garansi",
      assigned_technician: "tech-1",
      unit_checks: {},
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T00:00:00Z",
    },
    isTechnician: true,
    isAdminOrOwner: false,
    isFinance: false,
    isOwner: false,
    isFinanceOrAdmin: false,
    canEditTechnicalProgress: true,
    canCloseTicket: false,
    canCancelOrder: false,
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
    accAnnouncementOpen: false,
    accAnnouncementQuoteNo: "",
    handleDismissAccAnnouncement: noop,
    quotationLockModalOpen: false,
    setQuotationLockModalOpen: noop,
    lockedQuoteInfo: null,
    isStartWorkModalOpen: false,
    setIsStartWorkModalOpen: noop,
    handleConfirmStartWorkTarget: noop,
    completeRepairConfirmOpen: false,
    setCompleteRepairConfirmOpen: noop,
    handleCompleteUnitRepair: noop,
    statusDialogOpen: false,
    setStatusDialogOpen: noop,
    pendingStatus: "",
    statusNote: "",
    setStatusNote: noop,
    isClosingStatus: false,
    isDiagnosaToKonfirmasi: false,
    ticketSpareparts: [],
    internalDiagNote: "",
    setInternalDiagNote: noop,
    diagnosisPhotos: [],
    setDiagnosisPhotos: noop,
    uploadingDiagPhotos: false,
    warrantyPreset: "manual",
    setWarrantyPreset: noop,
    warrantyDuration: null,
    setWarrantyDuration: noop,
    warrantyUnit: "hari",
    setWarrantyUnit: noop,
    warrantyNotes: "",
    setWarrantyNotes: noop,
    confirmStatusUpdate: noop,
    clearDrafts: noop,
    confirmationOpen: false,
    setConfirmationOpen: noop,
    confirmDiagnosisData: "",
    confirmSpareParts: "",
    setConfirmSpareParts: noop,
    confirmEstCost: 0,
    setConfirmEstCost: noop,
    confirmDuration: "",
    setConfirmDuration: noop,
    submitConfirmation: noop,
    handleSendCustomerApprovalWA: noop,
    handleCancelledToClose: noop,
    isCameraActiveRef: { current: false },
    ...overrides,
  };
}

describe("Final Stage Ticket Flow (Perbaikan -> Selesai [QC] -> Siap Diambil)", () => {
  it("ends STATUS_FLOW and INSTALL_STATUS_FLOW at Siap diAmbil with no Close forward step", () => {
    expect(STATUS_FLOW.slice(-3)).toEqual(["Selesai", "Siap diAmbil", "Cancelled"]);
    expect(INSTALL_STATUS_FLOW.slice(-3)).toEqual(["Selesai", "Siap diAmbil", "Cancelled"]);
    expect(isFinalTicketStatus("Siap diAmbil")).toBe(true);
    expect(isFinalTicketStatus("Close")).toBe(true);
    expect(isFinalTicketStatus("Selesai")).toBe(false);
  });

  it("requires Perbaikan -> Selesai (QC) before Siap diAmbil, and treats Siap diAmbil as terminal", () => {
    const onNextFromPerbaikan = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createBaseDetailMock({
            handleNextStatus: onNextFromPerbaikan,
          }) as any}
        />
      </MemoryRouter>
    );

    const qcBtn = screen.getByRole("button", {
      name: /Selesai Dikerjakan \(Quality Control \/ QC\)/i,
    });
    expect(qcBtn).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Siap Diambil/i })).toBeNull();
    fireEvent.click(qcBtn);
    expect(onNextFromPerbaikan).toHaveBeenCalledWith("Selesai");

    // Step 2a: Selesai -> Siap diAmbil CTA button (dialog not yet open)
    const onNextFromSelesai = vi.fn();
    rerender(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createBaseDetailMock({
            order: {
              id: "ord-1",
              ticket_number: "L26001",
              status: "Selesai",
              service_type: "Non Garansi",
              assigned_technician: "tech-1",
              unit_checks: {},
            },
            currentIndex: STATUS_FLOW.indexOf("Selesai"),
            nextStatusOptions: ["Siap diAmbil"],
            handleNextStatus: onNextFromSelesai,
          }) as any}
        />
      </MemoryRouter>
    );

    const pickupBtn = screen.getByRole("button", { name: /Siap Diambil \(Tahap Akhir\)/i });
    fireEvent.click(pickupBtn);
    expect(onNextFromSelesai).toHaveBeenCalledWith("Siap diAmbil");

    // Step 2b: Eks-Close Warranty modal opens for pendingStatus="Siap diAmbil"
    rerender(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createBaseDetailMock({
            order: {
              id: "ord-1",
              ticket_number: "L26001",
              status: "Selesai",
              service_type: "Non Garansi",
              assigned_technician: "tech-1",
              unit_checks: {},
            },
            currentIndex: STATUS_FLOW.indexOf("Selesai"),
            nextStatusOptions: ["Siap diAmbil"],
            statusDialogOpen: true,
            pendingStatus: "Siap diAmbil",
            isClosingStatus: true,
            warrantyDuration: null,
          }) as any}
        />
      </MemoryRouter>
    );

    // Eks-Close Warranty modal content renders when statusDialogOpen & isClosingStatus for Siap diAmbil
    expect(screen.getByText("🛡️ Garansi Pascaservis")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Simpan & Tetapkan Siap Diambil/i })
    ).toBeDisabled();

    // Step 3: Siap diAmbil for Finance/Owner has NO "Tutup Tiket (Close)" transition button
    rerender(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createBaseDetailMock({
            order: {
              id: "ord-1",
              ticket_number: "L26001",
              status: "Siap diAmbil",
              service_type: "Non Garansi",
              assigned_technician: "tech-1",
              unit_checks: {},
            },
            isTechnician: false,
            isFinance: true,
            canEditTechnicalProgress: false,
            canCloseTicket: true,
            currentIndex: STATUS_FLOW.indexOf("Siap diAmbil"),
            nextStatusOptions: [],
          }) as any}
        />
      </MemoryRouter>
    );
    expect(screen.queryByRole("button", { name: /Tutup Tiket \(Close\)/i })).toBeNull();
    expect(screen.getByRole("button", { name: /Cetak Struk/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cetak Invoice/i })).toBeInTheDocument();
  });

  it("renders StatusTimeline ending at Siap Diambil and stays compatible with legacy Close tickets", () => {
    const { rerender } = render(
      <StatusTimeline
        currentStatus="Siap diAmbil"
        updates={[
          { status: "Perbaikan", description: "Kerja", created_at: "2026-12-20T01:00:00Z" },
          { status: "Selesai", description: "QC ok", created_at: "2026-12-20T02:00:00Z" },
          { status: "Siap diAmbil", description: "Siap", created_at: "2026-12-20T03:00:00Z" },
        ]}
      />
    );
    expect(screen.getByText("Siap Diambil")).toBeInTheDocument();
    expect(screen.queryByText("Close")).toBeNull();

    // Legacy Close ticket remains safely displayed
    rerender(
      <StatusTimeline
        currentStatus="Close"
        updates={[
          { status: "Close", description: "Unit diambil", created_at: "2026-11-20T03:00:00Z" },
        ]}
      />
    );
    expect(screen.getByText("Close")).toBeInTheDocument();
  });

  it("marks skipped earlier statuses as completed when the ticket has advanced past them", () => {
    const { container } = render(
      <StatusTimeline
        currentStatus="Disetujui Pelanggan"
        updates={[
          { status: "Diterima", description: "Unit diterima", created_at: "2026-12-29T13:57:06Z" },
          { status: "Menunggu Persetujuan Pelanggan", description: "Rollback Owner", created_at: "2026-12-29T13:59:50Z" },
          { status: "Disetujui Pelanggan", description: "Disetujui mandiri", created_at: "2026-12-29T15:09:14Z" },
        ]}
      />
    );
    expect(container.querySelector('[data-status="Diagnosa"]')?.getAttribute("data-state")).toBe("completed");
    expect(container.querySelector('[data-status="Menunggu Persetujuan Pelanggan"]')?.getAttribute("data-state")).toBe("completed");
    expect(container.querySelector('[data-status="Disetujui Pelanggan"]')?.getAttribute("data-state")).toBe("current");
    expect(container.querySelector('[data-status="Menunggu Sparepart"]')?.getAttribute("data-state")).toBe("pending");
  });

  it("separates WhatsApp messages cleanly between Selesai (QC passed) and Siap Diambil (final + warranty)", () => {
    const selesaiMsg = buildServiceWhatsAppMessage({
      ticket_number: "L26001",
      customer_name: "Budi",
      status: "Selesai",
      device_brand: "Asus",
      device_model: "ROG Strix",
    });
    expect(selesaiMsg).toContain("Quality Control (QC)");

    const readyMsg = buildServiceWhatsAppMessage({
      ticket_number: "L26001",
      customer_name: "Budi",
      status: "Siap diAmbil",
      device_brand: "Asus",
      device_model: "ROG Strix",
      final_cost: 450000,
      warranty_duration: 30,
      warranty_unit: "hari",
    });
    expect(readyMsg).toContain("tahap akhir *Siap Diambil*");
    expect(readyMsg).toContain("450.000");
    expect(readyMsg).toContain("30 hari");
  });
});
