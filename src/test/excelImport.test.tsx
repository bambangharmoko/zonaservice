import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import * as XLSX from "xlsx";
import {
  buildExpenseTemplateWorkbook,
  buildInventoryTemplateWorkbook,
  parseAndValidateExpenseExcel,
  parseAndValidateInventoryExcel,
} from "@/lib/excelImport";
import type { FinanceProduct } from "@/services/financeService";
import FinanceInventory from "@/pages/finance/FinanceInventory";

let mockUserRoles: string[] = ["finance"];

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1", email: "finance@zonaservice.local" },
    profile: { full_name: "Finance Test", email: "finance@zonaservice.local", is_approved: true },
    hasRole: (role: string) => mockUserRoles.includes(role),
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
      getProducts: vi.fn().mockResolvedValue([]),
      getStockLogs: vi.fn().mockResolvedValue([]),
      bulkImportProducts: vi.fn().mockResolvedValue([]),
    },
  };
});

function workbookToArrayBuffer(wb: XLSX.WorkBook): ArrayBuffer {
  const arr = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer | Uint8Array;
  return arr instanceof ArrayBuffer ? arr : arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength);
}

const EXISTING_PRODUCTS: FinanceProduct[] = [
  {
    id: "prod-existing-1",
    sku: "SRP-0001",
    name: "RAM DDR4 8GB Crucial",
    category: "Sparepart",
    purchase_price: 250000,
    selling_price: 380000,
    stock: 5,
    min_stock: 2,
    unit: "Pcs",
    is_service: false,
    description: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

describe("Excel Template & Validation — Stok Barang", () => {
  it("generates official 2-sheet inventory template and round-trips valid example rows cleanly", () => {
    const wb = buildInventoryTemplateWorkbook();
    expect(wb.SheetNames).toEqual(["Data_Stok", "Panduan_Pengisian"]);

    const result = parseAndValidateInventoryExcel(workbookToArrayBuffer(wb), EXISTING_PRODUCTS);
    expect(result.sheetName).toBe("Data_Stok");
    expect(result.totalRows).toBe(2);
    expect(result.validCount).toBe(2);
    expect(result.errorCount).toBe(0);
    expect(result.validItems[0]).toMatchObject({
      name: "SSD NVMe 512GB Kingston",
      category: "Sparepart",
      is_service: false,
      stock: 10,
      purchase_price: 450000,
      selling_price: 650000,
    });
    expect(result.validItems[1]).toMatchObject({
      name: "Jasa Instalasi Windows & Driver",
      category: "Jasa",
      is_service: true,
      stock: 0,
      unit: "Jasa",
      selling_price: 150000,
    });
  });

  it("detects duplicate SKU/name, invalid category, formatted currency strings, and negative stock", () => {
    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ["Kode_SKU", "Nama_Barang", "Kategori", "Tipe_Item", "Stok_Awal", "Satuan", "Harga_Beli", "Harga_Jual", "Stok_Minimum", "Keterangan"],
      // Valid row (case-insensitive category)
      ["  SRP-0099  ", "  Thermal Paste Arctic MX-4  ", "barang habis pakai", "Produk Penjualan", 15, "pcs", 80000, 125000, 3, "Ready"],
      // Duplicate SKU against existing DB
      ["srp-0001", "Barang Baru Unik", "Sparepart", "Barang", 2, "Pcs", 100000, 150000, 1, ""],
      // Duplicate Name against existing DB
      ["SRP-0050", "ram ddr4 8gb crucial", "Sparepart", "Barang", 2, "Pcs", 100000, 150000, 1, ""],
      // Invalid category + currency text + negative stock
      ["", "Item Salah Format", "Makanan", "Barang", -5, "Pcs", "Rp 50.000", "150.000", 1.5, ""],
      // Duplicate Name within same Excel file
      ["SRP-0100", "Thermal Paste Arctic MX-4", "Barang Habis Pakai", "Barang", 4, "Pcs", 80000, 125000, 1, ""],
    ]);
    XLSX.utils.book_append_sheet(wb, sheet, "Data_Stok");

    const result = parseAndValidateInventoryExcel(workbookToArrayBuffer(wb), EXISTING_PRODUCTS);
    expect(result.totalRows).toBe(5);
    expect(result.validCount).toBe(1);
    expect(result.errorCount).toBe(4);
    expect(result.validItems[0].sku).toBe("SRP-0099");
    expect(result.validItems[0].category).toBe("Barang Habis Pakai");

    expect(result.rows[1].isValid).toBe(false);
    expect(result.rows[1].errors.some((e) => /Kode_SKU/i.test(e))).toBe(true);

    expect(result.rows[2].isValid).toBe(false);
    expect(result.rows[2].errors.some((e) => /sudah terdaftar/i.test(e))).toBe(true);

    expect(result.rows[3].isValid).toBe(false);
    expect(result.rows[3].errors.some((e) => /Kategori/i.test(e))).toBe(true);
    expect(result.rows[3].errors.some((e) => /negatif/i.test(e))).toBe(true);
    expect(result.rows[3].errors.some((e) => /angka murni/i.test(e))).toBe(true);

    expect(result.rows[4].isValid).toBe(false);
    expect(result.rows[4].errors.some((e) => /duplikat/i.test(e))).toBe(true);
  });
});

describe("Excel Template & Validation — Pengeluaran", () => {
  it("generates official 2-sheet expense template and calculates valid totalAmount cleanly", () => {
    const wb = buildExpenseTemplateWorkbook(new Date(2026, 11, 15));
    expect(wb.SheetNames).toEqual(["Data_Pengeluaran", "Panduan_Pengisian"]);

    const result = parseAndValidateExpenseExcel(workbookToArrayBuffer(wb));
    expect(result.sheetName).toBe("Data_Pengeluaran");
    expect(result.totalRows).toBe(2);
    expect(result.validCount).toBe(2);
    expect(result.errorCount).toBe(0);
    expect(result.totalAmount).toBe(925000);
    expect(result.validItems[0]).toMatchObject({
      date: "2026-12-15",
      category: "Utilitas & Listrik",
      amount: 850000,
    });
  });

  it("rejects invalid dates, unknown categories, zero/negative nominal, and keeps valid rows only", () => {
    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ["Tanggal", "Kategori_Pengeluaran", "Deskripsi_Pengeluaran", "Nominal", "Metode_Pembayaran", "Catatan"],
      // Valid case-insensitive category + "transfer" alias
      ["2026-12-10", "internet & telp", "Tagihan IndiHome", 425000, "transfer", "Ref #991"],
      // Valid Excel serial date
      [46371, "ATK & Perlengkapan Toko", "Kertas A4 2 Rim", 110000, "qris", ""],
      // Invalid date format (DD/MM/YYYY) + invalid category + nominal 0
      ["15/12/2026", "Kategori Ngawur", "", 0, "Bitcoin", ""],
      // Invalid calendar date
      ["2026-02-30", "Lain-lain", "Biaya Parkir", "Rp 20.000", "Tunai", ""],
    ]);
    XLSX.utils.book_append_sheet(wb, sheet, "Data_Pengeluaran");

    const result = parseAndValidateExpenseExcel(workbookToArrayBuffer(wb));
    expect(result.totalRows).toBe(4);
    expect(result.validCount).toBe(2);
    expect(result.errorCount).toBe(2);
    expect(result.totalAmount).toBe(535000);
    expect(result.validItems[0]).toMatchObject({
      category: "Internet & Telp",
      notes: "[Transfer Bank] Ref #991",
    });

    expect(result.rows[2].isValid).toBe(false);
    expect(result.rows[2].errors.some((e) => /YYYY-MM-DD/i.test(e))).toBe(true);
    expect(result.rows[2].errors.some((e) => /Kategori/i.test(e))).toBe(true);
    expect(result.rows[2].errors.some((e) => /Deskripsi_Pengeluaran/i.test(e))).toBe(true);
    expect(result.rows[2].errors.some((e) => /lebih dari 0/i.test(e))).toBe(true);
    expect(result.rows[2].errors.some((e) => /Metode_Pembayaran/i.test(e))).toBe(true);

    expect(result.rows[3].isValid).toBe(false);
    expect(result.rows[3].errors.some((e) => /kalender/i.test(e))).toBe(true);
    expect(result.rows[3].errors.some((e) => /angka murni/i.test(e))).toBe(true);
  });
});

describe("RBAC Toolbar Visibility on FinanceInventory", () => {
  beforeEach(() => {
    mockUserRoles = ["finance"];
  });

  it("shows Template Excel and Import Excel buttons for finance/owner and hides them for non-finance roles", async () => {
    const { unmount } = render(
      <MemoryRouter>
        <FinanceInventory />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Template Excel/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Import Excel/i })).toBeInTheDocument();
    });
    unmount();

    mockUserRoles = ["technician"];
    render(
      <MemoryRouter>
        <FinanceInventory />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Manajemen Stok Barang/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /Template Excel/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Import Excel/i })).not.toBeInTheDocument();
  });
});
