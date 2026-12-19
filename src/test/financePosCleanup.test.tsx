import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import FinancePOS from "@/pages/finance/FinancePOS";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1", email: "finance@zonaservice.local" },
    profile: { full_name: "Finance Test", email: "finance@zonaservice.local", is_approved: true },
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
  CustomerAutocompleteInput: () => <input data-testid="customer-autocomplete" />,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          single: () => Promise.resolve({ data: null, error: null }),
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
      getUnbilledServiceOrders: vi.fn().mockResolvedValue([]),
      getQuotations: vi.fn().mockResolvedValue([
        {
          id: "q-1",
          quotation_number: "ZS/OFF-SVC/19122026/0001",
          status: "approved",
          is_invoiced: false,
          invoice_id: null,
          customer_name: "PT Contoh",
          grand_total: 500000,
          items: [],
        },
      ]),
      getInvoices: vi.fn().mockResolvedValue([]),
      getFinanceSettings: vi.fn().mockResolvedValue({
        id: "default",
        signer_name: "Bambang Harmoko",
        signer_title: "Finance",
        bank_name: "Bank Mandiri",
        bank_account_number: "1490013639838",
        bank_account_holder: "BAMBANG HARMOKO",
      }),
      getSavedCustomers: vi.fn().mockResolvedValue([]),
    },
  };
});

describe("FinancePOS UI Cleanup (Pembuatan Struk & Pembuatan Invoice)", () => {
  it("removes redundant buttons/subtitles and renders Tarik dari Tiket Servis & Penawaran Disetujui solely inside Sumber Data box", async () => {
    render(
      <MemoryRouter initialEntries={["/dashboard/finance/pos"]}>
        <FinancePOS />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Buat Dokumen & Transaksi/i)).toBeInTheDocument();
    });

    // 1. Removed redundant subtitles, badges, and (A6) suffix on right panel title
    expect(screen.queryByText(/4 Modul Resmi:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Eksklusif Struk Nota/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Menerbitkan Struk A6 hanya disimpan/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Pembuatan Struk Nota (A6)")).not.toBeInTheDocument();
    expect(screen.getByText("Pembuatan Struk Nota")).toBeInTheDocument();

    // 2. Preserved header buttons
    expect(screen.getByRole("button", { name: /TTD Digital & Rekening/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Kelola Dokumen/i })).toBeInTheDocument();

    // 3. Exactly ONE instance of each pull-data button (inside SUMBER DATA box) on Struk tab
    expect(screen.getByText("SUMBER DATA / TARIK DATA OTOMATIS:")).toBeInTheDocument();
    const ticketBtnsStruk = screen.getAllByRole("button", { name: /Tarik dari Tiket Servis/i });
    const quoteBtnsStruk = screen.getAllByRole("button", {
      name: /Tarik dari Penawaran Disetujui/i,
    });
    expect(ticketBtnsStruk).toHaveLength(1);
    expect(quoteBtnsStruk).toHaveLength(1);

    // 4. Switch to Pembuatan Invoice tab and verify same clean single-source layout
    fireEvent.click(screen.getByRole("button", { name: /Pembuatan Invoice \(A4\)/i }));

    await waitFor(() => {
      expect(screen.getByText("Pembuatan Invoice Resmi (A4)")).toBeInTheDocument();
    });
    expect(screen.queryByText(/Eksklusif Invoice Resmi/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Menerbitkan Invoice A4 hanya disimpan/i)).not.toBeInTheDocument();

    const ticketBtnsInv = screen.getAllByRole("button", { name: /Tarik dari Tiket Servis/i });
    const quoteBtnsInv = screen.getAllByRole("button", {
      name: /Tarik dari Penawaran Disetujui/i,
    });
    expect(ticketBtnsInv).toHaveLength(1);
    expect(quoteBtnsInv).toHaveLength(1);

    // 5. Clicking Tarik dari Penawaran Disetujui still opens the modal normally
    fireEvent.click(quoteBtnsInv[0]);
    await waitFor(() => {
      expect(screen.getByText("ZS/OFF-SVC/19122026/0001")).toBeInTheDocument();
    });
  }, 15000);
});
