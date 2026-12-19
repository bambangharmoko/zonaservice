import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ExcelJS from "exceljs";
import {
  buildExpenseExportBuffer,
  buildInventoryExportBuffer,
  countActiveExpenseFilters,
  countActiveInventoryFilters,
  DEFAULT_EXPENSE_FILTERS,
  DEFAULT_INVENTORY_FILTERS,
  filterAndSortExpenses,
  filterAndSortInventory,
  resolveDateRangeForPreset,
} from "@/lib/financeFiltersAndExport";
import type { FinanceExpense, FinanceProduct } from "@/services/financeService";
import FinanceInventory from "@/pages/finance/FinanceInventory";
import FinanceExpenses from "@/pages/finance/FinanceExpenses";

let mockProducts: FinanceProduct[] = [];
let mockExpenses: FinanceExpense[] = [];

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

vi.mock("@/services/financeService", async () => {
  const actual = await vi.importActual<typeof import("@/services/financeService")>(
    "@/services/financeService"
  );
  return {
    ...actual,
    financeService: {
      ...actual.financeService,
      getProducts: vi.fn(() => Promise.resolve(mockProducts)),
      getStockLogs: vi.fn(() => Promise.resolve([])),
      getExpenses: vi.fn(() => Promise.resolve(mockExpenses)),
    },
  };
});

const SAMPLE_PRODUCTS: FinanceProduct[] = [
  {
    id: "p1",
    sku: "SRP-0001",
    name: "SSD NVMe 512GB",
    category: "Sparepart",
    purchase_price: 450000,
    selling_price: 650000,
    stock: 10,
    min_stock: 3,
    unit: "Pcs",
    is_service: false,
    description: "Kingston PCIe 4.0",
    created_at: "2026-12-01T08:00:00Z",
    updated_at: "2026-12-05T08:00:00Z",
  },
  {
    id: "p2",
    sku: "AKS-0002",
    name: "Mouse Wireless",
    category: "Aksesoris",
    purchase_price: 60000,
    selling_price: 110000,
    stock: 2,
    min_stock: 2,
    unit: "Pcs",
    is_service: false,
    description: "Silent click",
    created_at: "2026-12-10T08:00:00Z",
    updated_at: "2026-12-12T08:00:00Z",
  },
  {
    id: "p3",
    sku: "SRP-0003",
    name: "Baterai Laptop OEM",
    category: "Sparepart",
    purchase_price: 300000,
    selling_price: 500000,
    stock: 0,
    min_stock: 2,
    unit: "Unit",
    is_service: false,
    description: "Habis stok gudang",
    created_at: "2026-11-15T08:00:00Z",
    updated_at: "2026-12-18T08:00:00Z",
  },
  {
    id: "p4",
    sku: "JSA-0001",
    name: "Jasa Instalasi OS",
    category: "Jasa",
    purchase_price: 0,
    selling_price: 150000,
    stock: 0,
    min_stock: 0,
    unit: "Jasa",
    is_service: true,
    description: "Windows + Driver",
    created_at: "2026-12-02T08:00:00Z",
    updated_at: "2026-12-19T08:00:00Z",
  },
];

const SAMPLE_EXPENSES: FinanceExpense[] = [
  {
    id: "e1",
    date: "2026-11-20",
    title: "Sewa Ruko Tahap 1",
    category: "Sewa Ruko / Tempat",
    amount: 3500000,
    notes: "[Transfer Bank] Mandiri #001",
    created_at: "2026-11-20T09:00:00Z",
    updated_at: "2026-11-20T09:00:00Z",
  },
  {
    id: "e2",
    date: "2026-12-05",
    title: "Tagihan Listrik PLN",
    category: "Utilitas & Listrik",
    amount: 850000,
    notes: "[QRIS] Token Desember",
    created_at: "2026-12-05T10:00:00Z",
    updated_at: "2026-12-05T10:00:00Z",
  },
  {
    id: "e3",
    date: "2026-12-18",
    title: "Air Galon & Kopi Staf",
    category: "Kebersihan & Konsumsi",
    amount: 95000,
    notes: "[Tunai] Warung sebelah",
    created_at: "2026-12-18T11:00:00Z",
    updated_at: "2026-12-18T11:00:00Z",
  },
];

describe("Stok Barang — Advanced Filter, Sort & Export Excel", () => {
  it("filters accurately by search, stockStatus (Menipis/Habis excluding Jasa), date range, price range, and sorts by stock_asc", () => {
    // Stock Habis should only return physical item p3, NOT service item p4
    const outOnly = filterAndSortInventory(SAMPLE_PRODUCTS, {
      ...DEFAULT_INVENTORY_FILTERS,
      stockStatus: "out",
    });
    expect(outOnly.map((p) => p.id)).toEqual(["p3"]);

    // Stock Menipis should only return p2 (stock 2 <= min_stock 2 and > 0)
    const lowOnly = filterAndSortInventory(SAMPLE_PRODUCTS, {
      ...DEFAULT_INVENTORY_FILTERS,
      stockStatus: "low",
    });
    expect(lowOnly.map((p) => p.id)).toEqual(["p2"]);

    // Search multi-column by description ("Kingston")
    const byDesc = filterAndSortInventory(SAMPLE_PRODUCTS, {
      ...DEFAULT_INVENTORY_FILTERS,
      search: "kingston",
    });
    expect(byDesc.map((p) => p.id)).toEqual(["p1"]);

    // Sort by stock_asc puts physical items ascending (0, 2, 10) and Jasa last
    const stockAsc = filterAndSortInventory(SAMPLE_PRODUCTS, {
      ...DEFAULT_INVENTORY_FILTERS,
      sortBy: "stock_asc",
    });
    expect(stockAsc.map((p) => p.id)).toEqual(["p3", "p2", "p1", "p4"]);

    // Date range + selling price filter
    const filteredRange = filterAndSortInventory(SAMPLE_PRODUCTS, {
      ...DEFAULT_INVENTORY_FILTERS,
      dateFrom: "2026-12-01",
      dateTo: "2026-12-15",
      minPrice: "100000",
      maxPrice: "500000",
    });
    expect(filteredRange.map((p) => p.id)).toEqual(["p2"]);
    expect(
      countActiveInventoryFilters({
        ...DEFAULT_INVENTORY_FILTERS,
        search: "ssd",
        stockStatus: "available",
      })
    ).toBe(2);
  });

  it("exports filtered inventory to .xlsx with frozen bold header, numeric cells, and accurate bottom summary row", async () => {
    const buffer = await buildInventoryExportBuffer(SAMPLE_PRODUCTS);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);

    const ws = wb.getWorksheet("Data_Stok")!;
    expect(ws).toBeDefined();
    expect((ws.views[0] as any)?.ySplit).toBe(1);

    // Header check
    expect(ws.getRow(1).getCell(1).value).toBe("Kode_SKU");
    expect(ws.getRow(1).getCell(10).value).toBe("Status_Stok");
    expect(ws.getRow(1).getCell(11).value).toBe("Nilai_Aset_Stok");

    // First item (p1: 10 * 450000 = 4500000)
    expect(ws.getRow(2).getCell(5).value).toBe(10);
    expect(typeof ws.getRow(2).getCell(8).value).toBe("number");
    expect(ws.getRow(2).getCell(11).value).toBe(4500000);

    // Bottom summary row (row 6: 4 items -> physical units = 10 + 2 + 0 = 12, asset = 4500000 + 120000 + 0 = 4620000)
    const summaryRow = ws.getRow(6);
    expect(summaryRow.getCell(1).value).toBe("TOTAL RINGKASAN");
    expect(summaryRow.getCell(2).value).toBe("4 Jenis Item");
    expect(summaryRow.getCell(5).value).toBe(12);
    expect(summaryRow.getCell(11).value).toBe(4620000);
  });
});

describe("Pengeluaran — Advanced Filter, Presets, Sort & Export Excel", () => {
  it("supports Bulan Ini / Bulan Lalu presets, payment method extraction, nominal range, and amount_desc sort", () => {
    const refDec2026 = new Date(2026, 11, 19);
    const lastMonth = resolveDateRangeForPreset("lastMonth", refDec2026);
    expect(lastMonth).toEqual({ dateFrom: "2026-11-01", dateTo: "2026-11-30" });

    const novOnly = filterAndSortExpenses(SAMPLE_EXPENSES, {
      ...DEFAULT_EXPENSE_FILTERS,
      ...lastMonth,
    });
    expect(novOnly.map((e) => e.id)).toEqual(["e1"]);

    const qrisOnly = filterAndSortExpenses(SAMPLE_EXPENSES, {
      ...DEFAULT_EXPENSE_FILTERS,
      paymentMethod: "QRIS",
    });
    expect(qrisOnly.map((e) => e.id)).toEqual(["e2"]);

    const highestFirst = filterAndSortExpenses(SAMPLE_EXPENSES, {
      ...DEFAULT_EXPENSE_FILTERS,
      minAmount: "100000",
      sortBy: "amount_desc",
    });
    expect(highestFirst.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(
      countActiveExpenseFilters({
        ...DEFAULT_EXPENSE_FILTERS,
        paymentMethod: "QRIS",
        minAmount: "50000",
      })
    ).toBe(2);
  });

  it("exports filtered expenses to .xlsx with filter summary header, pure numeric Nominal, and bottom Total Pengeluaran", async () => {
    const activeFilters = {
      ...DEFAULT_EXPENSE_FILTERS,
      dateFrom: "2026-12-01",
      dateTo: "2026-12-31",
    };
    const decExpenses = filterAndSortExpenses(SAMPLE_EXPENSES, activeFilters);
    const buffer = await buildExpenseExportBuffer(decExpenses, activeFilters);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);

    const ws = wb.getWorksheet("Data_Pengeluaran")!;
    expect(ws).toBeDefined();
    expect((ws.views[0] as any)?.ySplit).toBe(4);
    expect(String(ws.getRow(2).getCell(1).value)).toContain("2026-12-01 s/d 2026-12-31");

    // Table header at Row 4
    expect(ws.getRow(4).getCell(1).value).toBe("Tanggal");
    expect(ws.getRow(4).getCell(4).value).toBe("Nominal");
    expect(ws.getRow(4).getCell(5).value).toBe("Metode_Pembayaran");

    // Data rows at Row 5 & Row 6 (newest first: e3=95000 Tunai, e2=850000 QRIS)
    expect(ws.getRow(5).getCell(4).value).toBe(95000);
    expect(ws.getRow(5).getCell(5).value).toBe("Tunai");
    expect(ws.getRow(5).getCell(6).value).toBe("Warung sebelah");

    // Bottom Total Row at Row 7: 95000 + 850000 = 945000
    const totalRow = ws.getRow(7);
    expect(totalRow.getCell(1).value).toBe("TOTAL PENGELUARAN");
    expect(totalRow.getCell(3).value).toBe("2 Transaksi");
    expect(totalRow.getCell(4).value).toBe(945000);
  });
});

describe("UI Export Button & Reset Filter Behavior", () => {
  beforeEach(() => {
    mockProducts = [...SAMPLE_PRODUCTS];
    mockExpenses = [...SAMPLE_EXPENSES];
  });

  it("disables Export Excel when filtered result is empty and re-enables after Reset Filter on FinanceInventory & FinanceExpenses", async () => {
    const { unmount } = render(
      <MemoryRouter>
        <FinanceInventory />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("SSD NVMe 512GB")).toBeInTheDocument();
    });

    const invExportBtn = screen.getByRole("button", { name: /Export Excel/i });
    expect(invExportBtn).not.toBeDisabled();

    const searchInput = screen.getByPlaceholderText(
      /Cari nama barang, kode SKU, kategori, atau keterangan/i
    );
    fireEvent.change(searchInput, { target: { value: "TIDAK_ADA_BARANG_XYZ" } });

    await waitFor(() => {
      expect(invExportBtn).toBeDisabled();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Reset Filter$/i }));
    await waitFor(() => {
      expect(invExportBtn).not.toBeDisabled();
      expect(screen.getByText("SSD NVMe 512GB")).toBeInTheDocument();
    });
    unmount();

    render(
      <MemoryRouter>
        <FinanceExpenses />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Tagihan Listrik PLN")).toBeInTheDocument();
    });
    const expExportBtn = screen.getByRole("button", { name: /Export Excel/i });
    expect(expExportBtn).not.toBeDisabled();

    fireEvent.change(
      screen.getByPlaceholderText(/Cari deskripsi pengeluaran, catatan, kategori/i),
      { target: { value: "TIDAK_ADA_PENGELUARAN_XYZ" } }
    );
    await waitFor(() => {
      expect(expExportBtn).toBeDisabled();
    });
  });
});
