import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { OrderStatusActionBar } from "@/components/orders/OrderStatusActionBar";
import FinancePOS from "@/pages/finance/FinancePOS";
import {
  isInRepairStatus,
  isReadyForPickupStatus,
  STATUS_FLOW,
} from "@/lib/ticketRules";

const { mockTicketRow } = vi.hoisted(() => ({
  mockTicketRow: {
    id: "ord-siap-1",
    ticket_number: "G26055",
    customer_name: "Andi Saputra",
    customer_phone: "081299887766",
    device_type: "Laptop",
    device_brand: "ASUS",
    device_model: "VivoBook A412",
    service_type: "Non Garansi",
    status: "Siap diAmbil",
    warranty_duration: 30,
    warranty_notes: "Garansi IC Power",
    estimated_cost: 450000,
    final_cost: 450000,
    unit_checks: {
      _customer_company: "PT Kalimantan Tech",
      _customer_address: "Jl. MT Haryono No. 10",
      _warranty_duration: 30,
      _warranty_notes: "Garansi IC Power",
      _used_spareparts: [
        {
          id: "sp-1",
          product_id: "prod-1",
          product_name: "IC Power ASUS",
          sku: "SRP-0001",
          purchase_price: 150000,
          selling_price: 250000,
          quantity: 1,
          category: "Sparepart",
          is_service: false,
        },
        {
          id: "sp-2",
          product_id: "prod-2",
          product_name: "Jasa Solder & Rework",
          sku: "JSA-0001",
          purchase_price: 0,
          selling_price: 200000,
          quantity: 1,
          category: "Jasa",
          is_service: true,
        },
      ],
    },
  },
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-fin-1", email: "finance@zonaservice.local" },
    profile: {
      full_name: "Finance Kasir",
      username: "kasir_fin",
      email: "finance@zonaservice.local",
      is_approved: true,
    },
    hasRole: (role: string) => role === "finance",
    signOut: vi.fn(),
    loading: false,
    isAuthInitialized: true,
    isApproved: true,
  }),
}));

vi.mock("@/contexts/RealtimeProvider", () => ({
  useRealtimeSync: () => {},
  useRealtime: () => ({
    connectionStatus: "connected",
    lastEventAt: null,
    lastEventLabel: "",
  }),
}));

vi.mock("@/components/DashboardLayout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/finance/ReceiptPreviewDialog", () => ({
  ReceiptPreviewDialog: () => null,
}));

vi.mock("@/components/finance/QuotationPreviewDialog", () => ({
  QuotationPreviewDialog: () => null,
}));

vi.mock("@/components/finance/SignaturePadDialog", () => ({
  SignaturePadDialog: () => null,
}));

vi.mock("@/components/finance/QuotationFormWorkspace", () => ({
  QuotationFormWorkspace: () => <div data-testid="quotation-workspace" />,
}));

vi.mock("@/components/finance/SuratJalanFormWorkspace", () => ({
  SuratJalanFormWorkspace: () => <div data-testid="surat-jalan-workspace" />,
}));

vi.mock("@/components/finance/CustomerAutocompleteInput", () => ({
  CustomerAutocompleteInput: ({ value, onChange }: any) => (
    <input
      data-testid="customer-autocomplete"
      value={value || ""}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: mockTicketRow, error: null }),
          single: () => Promise.resolve({ data: mockTicketRow, error: null }),
        }),
        order: () => ({
          limit: () => Promise.resolve({ data: [], error: null }),
        }),
      }),
    }),
  },
}));

vi.mock("@/services/financeService", async () => {
  const actual = await vi.importActual<typeof import("@/services/financeService")>(
    "@/services/financeService"
  );
  return {
    ...actual,
    financeService: {
      ...actual.financeService,
      getProducts: vi.fn().mockResolvedValue([]),
      getUnbilledServiceOrders: vi.fn().mockResolvedValue([mockTicketRow]),
      getQuotations: vi.fn().mockResolvedValue([]),
      getInvoices: vi.fn().mockResolvedValue([]),
      getSavedCustomers: vi.fn().mockResolvedValue([]),
      getSettings: vi.fn().mockResolvedValue({
        id: "default",
        digital_signature_url: null,
        signer_name: "Bambang Harmoko",
        signer_title: "Finance",
        bank_name: "Bank Mandiri",
        bank_account_number: "1490013639838",
        bank_account_holder: "BAMBANG HARMOKO",
      }),
    },
  };
});

function createActionDetailMock(overrides: Record<string, any> = {}) {
  const noop = vi.fn();
  return {
    navigate: noop,
    order: {
      id: "ord-siap-1",
      ticket_number: "G26055",
      customer_name: "Andi Saputra",
      status: "Siap diAmbil",
      service_type: "Non Garansi",
      assigned_technician: "tech-1",
      unit_checks: {},
    },
    isTechnician: false,
    isAdminOrOwner: false,
    isFinance: true,
    isOwner: false,
    isFinanceOrAdmin: true,
    canEditTechnicalProgress: false,
    canCloseTicket: true,
    canCancelOrder: false,
    canOwnerFullOverride: false,
    canReactivate: false,
    assigneeName: "Teknisi Andi",
    activeStatusFlow: STATUS_FLOW,
    currentIndex: STATUS_FLOW.indexOf("Siap diAmbil"),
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
    nextStatusOptions: [],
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

describe("Direct Cetak Struk & Cetak Invoice Buttons + FinancePOS Auto-Prefill", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("removes 'Konversi ke Struk / Invoice' and restricts separate 'Cetak Struk' & 'Cetak Invoice' exclusively to Finance & Owner on Siap diAmbil", () => {
    const navigateMock = vi.fn();

    // 1. Finance on Siap diAmbil -> both buttons visible & navigate to direct destinations
    const { rerender } = render(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createActionDetailMock({
            navigate: navigateMock,
            isFinance: true,
            canCloseTicket: true,
          })}
        />
      </MemoryRouter>
    );

    expect(screen.queryByRole("button", { name: /Konversi ke Struk \/ Invoice/i })).toBeNull();
    const strukBtn = screen.getByRole("button", { name: /Cetak Struk/i });
    const invoiceBtn = screen.getByRole("button", { name: /Cetak Invoice/i });

    fireEvent.click(strukBtn);
    expect(navigateMock).toHaveBeenCalledWith(
      "/dashboard/finance/pos?tab=struk&orderId=ord-siap-1"
    );

    fireEvent.click(invoiceBtn);
    expect(navigateMock).toHaveBeenCalledWith(
      "/dashboard/finance/pos?tab=invoice&orderId=ord-siap-1"
    );

    // 2. Owner on Siap diAmbil -> both buttons visible
    rerender(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createActionDetailMock({
            isFinance: false,
            isOwner: true,
            isAdminOrOwner: true,
            canCloseTicket: true,
            canOwnerFullOverride: true,
          })}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: /Cetak Struk/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cetak Invoice/i })).toBeInTheDocument();

    // 3. Finance/Owner on non-Siap diAmbil statuses -> hidden
    for (const status of ["Selesai", "Perbaikan", "Close"]) {
      rerender(
        <MemoryRouter>
          <OrderStatusActionBar
            detail={createActionDetailMock({
              order: {
                id: "ord-siap-1",
                ticket_number: "G26055",
                status,
                assigned_technician: "tech-1",
                unit_checks: {},
              },
              isFinance: true,
              canCloseTicket: true,
            })}
          />
        </MemoryRouter>
      );
      expect(screen.queryByRole("button", { name: /Cetak Struk/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /Cetak Invoice/i })).toBeNull();
    }

    // 4. Admin on Siap diAmbil -> hidden
    rerender(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createActionDetailMock({
            isFinance: false,
            isOwner: false,
            isAdminOrOwner: true,
            canCloseTicket: false,
          })}
        />
      </MemoryRouter>
    );
    expect(screen.queryByRole("button", { name: /Cetak Struk/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Cetak Invoice/i })).toBeNull();

    // 5. Teknisi on Siap diAmbil -> hidden
    rerender(
      <MemoryRouter>
        <OrderStatusActionBar
          detail={createActionDetailMock({
            isTechnician: true,
            isFinance: false,
            isFinanceOrAdmin: false,
            canEditTechnicalProgress: true,
            canCloseTicket: false,
          })}
        />
      </MemoryRouter>
    );
    expect(screen.queryByRole("button", { name: /Cetak Struk/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Cetak Invoice/i })).toBeNull();
  });

  it("auto-activates Pembuatan Struk tab and prefills ticket items, customer, and warranty on ?tab=struk&orderId=...", async () => {
    render(
      <MemoryRouter initialEntries={["/dashboard/finance/pos?tab=struk&orderId=ord-siap-1"]}>
        <FinancePOS />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("#G26055")).toBeInTheDocument();
    });
    expect(screen.getByText("Pembuatan Struk Nota")).toBeInTheDocument();
    expect(screen.getByText(/Terbitkan & Cetak Struk \(A6\)/i)).toBeInTheDocument();
    expect(screen.getByText("IC Power ASUS")).toBeInTheDocument();
    expect(screen.getByText("Jasa Solder & Rework")).toBeInTheDocument();
    expect(screen.getByText(/Input teknisi:\s*30 hari/i)).toBeInTheDocument();
    expect((screen.getByTestId("customer-autocomplete") as HTMLInputElement).value).toBe(
      "Andi Saputra"
    );
  });

  it("auto-activates Pembuatan Invoice tab and prefills ticket items, customer, and warranty on ?tab=invoice&orderId=...", async () => {
    render(
      <MemoryRouter initialEntries={["/dashboard/finance/pos?tab=invoice&orderId=ord-siap-1"]}>
        <FinancePOS />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("#G26055")).toBeInTheDocument();
    });
    expect(screen.getByText("Pembuatan Invoice Resmi (A4)")).toBeInTheDocument();
    expect(screen.getByText(/Terbitkan & Cetak Invoice \(A4\)/i)).toBeInTheDocument();
    expect(screen.getByText("IC Power ASUS")).toBeInTheDocument();
    expect(screen.getByText(/Input teknisi:\s*30 hari/i)).toBeInTheDocument();
  });
});
