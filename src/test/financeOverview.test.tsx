import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ExcelJS from "exceljs";
import {
  buildFinanceOverviewExportBuffer,
  computeFinanceOverviewAnalytics,
  createDefaultOverviewFilters,
} from "@/lib/financeOverviewAnalytics";
import type {
  FinanceExpense,
  FinanceInvoice,
  FinanceProduct,
  FinanceQuotation,
} from "@/services/financeService";
import FinanceOverview from "@/pages/finance/FinanceOverview";
import FinanceReports from "@/pages/finance/FinanceReports";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1", email: "owner@zonaservice.local" },
    profile: { full_name: "Owner Test", email: "owner@zonaservice.local", is_approved: true },
    hasRole: (role: string) => role === "owner" || role === "finance",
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

vi.mock("@/hooks/useStaffRealtimeNotifications", () => ({
  useStaffRealtimeNotifications: () => {},
}));

vi.mock("@/components/NotificationBell", () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock("@/components/ProfileDialog", () => ({
  ProfileDialog: () => <div data-testid="profile-dialog" />,
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: any) => <div data-testid="recharts-container">{children}</div>,
  AreaChart: ({ children }: any) => <svg data-testid="area-chart">{children}</svg>,
  Area: ({ name, dataKey }: any) => <text data-testid={`chart-series-${dataKey}`}>{name}</text>,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
}));

const PRODUCTS: FinanceProduct[] = [
  {
    id: "prod-svc-1",
    sku: "JSA-0001",
    name: "Jasa Service Mainboard",
    category: "Jasa",
    purchase_price: 50000, // Even if misconfigured, Jasa must force Modal = Rp 0
    selling_price: 350000,
    stock: 0,
    min_stock: 0,
    unit: "Jasa",
    is_service: true,
    description: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  },
  {
    id: "prod-kbd-1",
    sku: "SRP-0010",
    name: "Ganti Keyboard",
    category: "Sparepart",
    purchase_price: 200000,
    selling_price: 400000,
    stock: 5,
    min_stock: 2,
    unit: "Pcs",
    is_service: false,
    description: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  },
  {
    id: "prod-anomaly-1",
    sku: "AKS-0009",
    name: "Kabel HDMI Tanpa HPP",
    category: "Aksesoris",
    purchase_price: 0,
    selling_price: 75000,
    stock: 10,
    min_stock: 2,
    unit: "Pcs",
    is_service: false,
    description: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  },
];

const INVOICES: FinanceInvoice[] = [
  {
    id: "inv-mixed-1",
    invoice_number: "ZS/STR-SVC/19122026/0001",
    document_category: "struk",
    document_format: "struk_a6",
    invoice_type: "jasa",
    ticket_number: "K26088",
    date: "2026-12-19T10:00:00Z",
    customer_name: "Budi Santoso",
    subtotal: 750000,
    discount_type: "fixed",
    discount_value: 0,
    total_discount: 0,
    total_hpp: 200000,
    grand_total: 750000,
    payment_method: "QRIS",
    amount_paid: 750000,
    change_amount: 0,
    status: "paid",
    created_at: "2026-12-19T10:00:00Z",
    updated_at: "2026-12-19T10:00:00Z",
    items: [
      {
        id: "it-1",
        invoice_id: "inv-mixed-1",
        product_id: "prod-svc-1",
        sku: "JSA-0001",
        product_name: "Jasa Service Mainboard",
        unit: "Jasa",
        purchase_price: 50000,
        selling_price: 350000,
        quantity: 1,
        subtotal: 350000,
      },
      {
        id: "it-2",
        invoice_id: "inv-mixed-1",
        product_id: "prod-kbd-1",
        sku: "SRP-0010",
        product_name: "Ganti Keyboard",
        unit: "Pcs",
        purchase_price: 200000,
        selling_price: 400000,
        quantity: 1,
        subtotal: 400000,
      },
    ],
  },
  {
    id: "inv-anomaly-2",
    invoice_number: "ZS/INV-BRG/19122026/0002",
    document_category: "invoice",
    document_format: "invoice_a4",
    invoice_type: "penjualan",
    date: "2026-12-19T12:00:00Z",
    customer_name: "CV Mitra Jaya",
    subtotal: 75000,
    discount_type: "fixed",
    discount_value: 0,
    total_discount: 0,
    total_hpp: 0,
    grand_total: 75000,
    payment_method: "Transfer",
    amount_paid: 75000,
    change_amount: 0,
    status: "paid",
    created_at: "2026-12-19T12:00:00Z",
    updated_at: "2026-12-19T12:00:00Z",
    items: [
      {
        id: "it-3",
        invoice_id: "inv-anomaly-2",
        product_id: "prod-anomaly-1",
        sku: "AKS-0009",
        product_name: "Kabel HDMI Tanpa HPP",
        unit: "Pcs",
        purchase_price: 0,
        selling_price: 75000,
        quantity: 1,
        subtotal: 75000,
      },
    ],
  },
  {
    id: "inv-dp-3",
    invoice_number: "ZS/INV-SVC/19122026/0003",
    document_category: "invoice",
    document_format: "invoice_a4",
    invoice_type: "jasa",
    date: "2026-12-19T13:00:00Z",
    customer_name: "PT Belum Lunas",
    subtotal: 1500000,
    discount_type: "fixed",
    discount_value: 0,
    total_discount: 0,
    total_hpp: 800000,
    grand_total: 1500000,
    payment_method: "Transfer",
    amount_paid: 300000, // Paid 20% DP -> remaining 1,200,000 piutang!
    change_amount: 0,
    status: "paid",
    created_at: "2026-12-19T13:00:00Z",
    updated_at: "2026-12-19T13:00:00Z",
    items: [],
  },
];

const EXPENSES: FinanceExpense[] = [
  {
    id: "exp-1",
    date: "2026-12-19",
    title: "Tagihan Listrik Toko",
    category: "Utilitas & Listrik",
    amount: 125000,
    notes: "[QRIS] PLN Desember",
    created_at: "2026-12-19T14:00:00Z",
    updated_at: "2026-12-19T14:00:00Z",
  },
];

const QUOTATIONS: FinanceQuotation[] = [
  {
    id: "q-unbilled-1",
    quotation_number: "ZS/OFF-BRG/19122026/0009",
    quotation_type: "goods",
    date: "2026-12-19",
    valid_until: "2026-12-26",
    customer_name: "Instansi Pemkot",
    customer_phone: "081234567890",
    subtotal: 2000000,
    discount_type: "fixed",
    discount_value: 0,
    total_discount: 0,
    tax_amount: 0,
    grand_total: 2000000,
    status: "approved",
    is_invoiced: false,
    invoice_id: null,
    items: [],
    created_at: "2026-12-19T09:00:00Z",
    updated_at: "2026-12-19T09:00:00Z",
  },
];

vi.mock("@/services/financeService", async () => {
  const actual = await vi.importActual<typeof import("@/services/financeService")>(
    "@/services/financeService"
  );
  return {
    ...actual,
    financeService: {
      ...actual.financeService,
      getInvoices: vi.fn(() => Promise.resolve(INVOICES)),
      getExpenses: vi.fn(() => Promise.resolve(EXPENSES)),
      getProducts: vi.fn(() => Promise.resolve(PRODUCTS)),
      getQuotations: vi.fn(() => Promise.resolve(QUOTATIONS)),
    },
  };
});

describe("Finance Overview Analytics & Multi-Sheet Export Engine", () => {
  it("computes Jasa = Rp 0 modal (100% margin), Sparepart HPP (50% margin), separates DP receivables, flags zero-cost anomalies, and exports 3 sheets", async () => {
    const refDate = new Date(2026, 11, 19);
    const filters = createDefaultOverviewFilters(refDate);

    const res = computeFinanceOverviewAnalytics({
      invoices: INVOICES,
      expenses: EXPENSES,
      quotations: QUOTATIONS,
      products: PRODUCTS,
      filters,
      referenceDate: refDate,
    });

    // Paid invoices only: inv-mixed-1 (750k) + inv-anomaly-2 (75k) = 825,000 (DP invoice excluded from Omzet Lunas!)
    expect(res.filteredTickets).toHaveLength(2);
    expect(res.omzet).toBe(825000);
    // HPP: Jasa Service Mainboard forced to 0 + Ganti Keyboard 200,000 + Kabel HDMI 0 = 200,000
    expect(res.hpp).toBe(200000);
    expect(res.grossProfit).toBe(625000);
    expect(res.operationalExpenses).toBe(125000);
    expect(res.netProfit).toBe(500000);

    // Per-item verification on mixed ticket #K26088
    const mixedTicket = res.filteredTickets.find((t) => t.invoiceId === "inv-mixed-1")!;
    expect(mixedTicket.mixKind).toBe("Campuran");
    expect(mixedTicket.items[0]).toMatchObject({
      productName: "Jasa Service Mainboard",
      isService: true,
      hppSubtotal: 0,
      grossProfit: 350000,
      marginPct: 100,
    });
    expect(mixedTicket.items[1]).toMatchObject({
      productName: "Ganti Keyboard",
      isService: false,
      hppSubtotal: 200000,
      grossProfit: 200000,
      marginPct: 50,
    });

    // Anomaly detection flags Kabel HDMI Tanpa HPP (non-service with cost 0), NOT Jasa Service Mainboard
    expect(res.anomalies.zeroCostItems).toHaveLength(1);
    expect(res.anomalies.zeroCostItems[0].productName).toBe("Kabel HDMI Tanpa HPP");

    // Receivables strictly separate DP invoice remaining (1,500,000 - 300,000 = 1,200,000) & approved quotation (2,000,000)
    expect(res.receivables.unpaidInvoices).toHaveLength(1);
    expect(res.receivables.unpaidInvoiceRemainingTotal).toBe(1200000);
    expect(res.receivables.approvedQuotationTotal).toBe(2000000);

    // 4-Series Chart includes Pengeluaran
    expect(res.chartData).toHaveLength(1);
    expect(res.chartData[0]).toMatchObject({
      omzet: 825000,
      hpp: 200000,
      pengeluaran: 125000,
      labaBersih: 500000,
    });

    // 3-Sheet Excel Export check
    const buffer = await buildFinanceOverviewExportBuffer(res, filters);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Ringkasan_Laba_Bersih",
      "Profit_Per_Tiket_Item",
      "Arus_Kas_Kronologis",
    ]);
  });
});

describe("FinanceOverview UI, Metric Modals, Ticket Expansion & Sidebar Cleanup", () => {
  beforeEach(() => {
    window.innerWidth = 1024;
  });

  it("removes legacy shortcuts & Laporan Ringkas sidebar menu, opens all 5 metric detail modals, and expands per-item ticket breakdown", async () => {
    render(
      <MemoryRouter initialEntries={["/dashboard/finance"]}>
        <FinanceOverview />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("#K26088")).toBeInTheDocument();
    });

    // 1. Legacy shortcut buttons/cards & sidebar "Laporan Ringkas" are completely gone
    expect(screen.queryByText(/Transaksi & Penawaran Baru/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Buat Struk A6, Invoice A4, Surat Jalan A4 & Penawaran A4/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Laporan Ringkas$/i })).not.toBeInTheDocument();

    // 2. Snapshot Hari Ini, merged Laporan Ringkas, Chart "Pengeluaran" series & Anomaly banner
    expect(screen.getByText(/Snapshot Hari Ini/i)).toBeInTheDocument();
    expect(screen.getByText(/Laporan Ringkas & Rekapitulasi Arus Kas/i)).toBeInTheDocument();
    expect(screen.getByTestId("chart-series-pengeluaran")).toHaveTextContent("Pengeluaran");
    expect(screen.getByTestId("anomaly-warning-banner")).toBeInTheDocument();

    // 3. Click all 5 primary metric cards to open their detail overview dialogs
    const modalChecks: Array<[string, RegExp]> = [
      ["metric-card-omzet", /Rincian Omzet \(Pendapatan Kotor\)/i],
      ["metric-card-hpp", /Rincian Modal \(HPP Barang & Sparepart\)/i],
      ["metric-card-gross-profit", /Rincian Laba Kotor/i],
      ["metric-card-expenses", /Rincian Biaya Operasional/i],
      ["metric-card-net-profit", /Alur Perhitungan Laba Bersih/i],
    ];

    for (const [testId, headingRegex] of modalChecks) {
      fireEvent.click(screen.getByTestId(testId));
      await waitFor(() => {
        expect(screen.getByText(headingRegex)).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole("button", { name: /Tutup Rincian/i }));
    }

    // 4. Expand mixed ticket row #K26088 and verify per-item Jasa (100%) + Keyboard (50%) breakdown
    fireEvent.click(screen.getByTestId("profit-ticket-row-inv-mixed-1"));
    await waitFor(() => {
      expect(screen.getByText(/SUBTOTAL TIKET \/ NOTA/i)).toBeInTheDocument();
    });
    expect(screen.getAllByText(/Jasa Service Mainboard/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/\(100%\)/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/\(50%\)/).length).toBeGreaterThanOrEqual(1);

    // 5. Filter Lanjutan controls unified view (filter Document Type = Invoice hides Struk #K26088, Reset restores it)
    fireEvent.change(screen.getByLabelText("Filter Jenis Dokumen"), {
      target: { value: "invoice" },
    });
    await waitFor(() => {
      expect(screen.queryByText("#K26088")).not.toBeInTheDocument();
      expect(screen.getAllByText("ZS/INV-BRG/19122026/0002").length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole("button", { name: /Reset Filter/i }));
    await waitFor(() => {
      expect(screen.getAllByText("#K26088").length).toBeGreaterThanOrEqual(1);
    });
  }, 15000);

  it("redirects legacy /dashboard/finance/reports route automatically to /dashboard/finance", async () => {
    render(
      <MemoryRouter initialEntries={["/dashboard/finance/reports"]}>
        <Routes>
          <Route path="/dashboard/finance" element={<div>Halaman Ringkasan Keuangan Tujuan</div>} />
          <Route path="/dashboard/finance/reports" element={<FinanceReports />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Halaman Ringkasan Keuangan Tujuan")).toBeInTheDocument();
    });
  });
});
