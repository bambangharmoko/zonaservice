import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import * as XLSX from "xlsx";
import ExcelJS from "exceljs";
import {
  buildExpenseTemplateBuffer,
  buildInventoryTemplateBuffer,
  normalizeHeaderKey,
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

function sheetJsWorkbookToArrayBuffer(wb: XLSX.WorkBook): ArrayBuffer {
  const arr = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer | Uint8Array;
  return arr instanceof ArrayBuffer
    ? arr
    : arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength);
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
  {
    id: "prod-existing-custom",
    sku: "NET-0001",
    name: "Router WiFi 6",
    category: "Networking",
    purchase_price: 300000,
    selling_price: 450000,
    stock: 3,
    min_stock: 1,
    unit: "Meter",
    is_service: false,
    description: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

describe("Header Normalization & Sheet Filtering", () => {
  it("normalizes headers containing (Wajib), (Opsional), or asterisks accurately", () => {
    expect(normalizeHeaderKey("Kode_SKU (Opsional)")).toBe("kode_sku");
    expect(normalizeHeaderKey("Nama_Barang (Wajib)")).toBe("nama_barang");
    expect(normalizeHeaderKey("Deskripsi_Pengeluaran (Wajib) *")).toBe("deskripsi_pengeluaran");
    expect(normalizeHeaderKey("Tanggal (YYYY-MM-DD)")).toBe("tanggal");
  });
});

describe("Excel Template & Validation — Stok Barang (3-Sheet + Active Dropdowns)", () => {
  it("embeds 3 sheets, Referensi_Opsi dropdown lists for 500+ rows, tooltips, and skips leftover example rows on import", async () => {
    const buffer = await buildInventoryTemplateBuffer(EXISTING_PRODUCTS);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      "Data_Stok",
      "Panduan_Pengisian",
      "Referensi_Opsi",
    ]);

    const wsData = wb.getWorksheet("Data_Stok")!;
    const wsRef = wb.getWorksheet("Referensi_Opsi")!;

    // Verify dynamic DB categories & units are included in Referensi_Opsi
    const refCategories: string[] = [];
    for (let r = 2; r <= wsRef.rowCount; r++) {
      const val = wsRef.getCell(r, 1).value;
      if (val) refCategories.push(String(val));
    }
    expect(refCategories).toContain("Sparepart");
    expect(refCategories).toContain("Jasa");
    expect(refCategories).toContain("Networking");

    // Verify Data Validation list dropdowns exist on rows 2 through 505 (>= 500 rows)
    expect(wsData.getCell(4, 3).dataValidation?.type).toBe("list");
    expect(wsData.getCell(505, 3).dataValidation?.type).toBe("list");
    expect(wsData.getCell(505, 3).dataValidation?.formulae?.[0]).toMatch(/^Referensi_Opsi!\$A\$2:\$A\$\d+$/);

    expect(wsData.getCell(505, 4).dataValidation?.type).toBe("list");
    expect(wsData.getCell(505, 4).dataValidation?.formulae?.[0]).toMatch(/^Referensi_Opsi!\$B\$2:\$B\$\d+$/);

    expect(wsData.getCell(505, 6).dataValidation?.type).toBe("list");
    expect(wsData.getCell(505, 6).dataValidation?.formulae?.[0]).toMatch(/^Referensi_Opsi!\$C\$2:\$C\$\d+$/);

    // Verify numeric validation & input tooltip prompts exist
    expect(wsData.getCell(10, 5).dataValidation?.type).toBe("whole");
    expect(wsData.getCell(10, 8).dataValidation?.type).toBe("decimal");
    expect(wsData.getCell(10, 8).dataValidation?.showInputMessage).toBe(true);

    // Example rows themselves conform to validation rules when explicitly checked
    const checkExamples = parseAndValidateInventoryExcel(buffer, EXISTING_PRODUCTS, {
      includeExampleRows: true,
    });
    expect(checkExamples.validCount).toBe(2);
    expect(checkExamples.errorCount).toBe(0);

    // Simulate user typing 2 real rows below the 2 yellow example rows WITHOUT deleting them
    wsData.getRow(4).values = ["", "SSD NVMe 1TB Samsung", "Sparepart", "Barang", 8, "Pcs", 950000, 1250000, 2, "Original"];
    wsData.getRow(5).values = ["", "Jasa Cleaning & Repasta", "Jasa", "Jasa", 0, "Jasa", 0, 175000, 0, "Full cleaning"];
    const userFilledRaw = await wb.xlsx.writeBuffer();
    const userFilledBytes = new Uint8Array(userFilledRaw as ArrayBuffer);

    const parsed = parseAndValidateInventoryExcel(userFilledBytes, EXISTING_PRODUCTS);
    expect(parsed.skippedExampleCount).toBe(2);
    expect(parsed.totalRows).toBe(2);
    expect(parsed.validCount).toBe(2);
    expect(parsed.errorCount).toBe(0);
    expect(parsed.validItems.map((i) => i.name)).toEqual([
      "SSD NVMe 1TB Samsung",
      "Jasa Cleaning & Repasta",
    ]);
  });

  it("detects duplicate SKU/name, invalid category, formatted currency strings, and negative stock", () => {
    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      [
        "Kode_SKU (Opsional)",
        "Nama_Barang (Wajib)",
        "Kategori (Wajib)",
        "Tipe_Item (Wajib)",
        "Stok_Awal (Wajib)",
        "Satuan (Wajib)",
        "Harga_Beli (Opsional)",
        "Harga_Jual (Wajib)",
        "Stok_Minimum (Opsional)",
        "Keterangan (Opsional)",
      ],
      ["  SRP-0099  ", "  Thermal Paste Arctic MX-4  ", "barang habis pakai", "Produk Penjualan", 15, "pcs", 80000, 125000, 3, "Ready"],
      ["srp-0001", "Barang Baru Unik", "Sparepart", "Barang", 2, "Pcs", 100000, 150000, 1, ""],
      ["SRP-0050", "ram ddr4 8gb crucial", "Sparepart", "Barang", 2, "Pcs", 100000, 150000, 1, ""],
      ["", "Item Salah Format", "Makanan", "Barang", -5, "Pcs", "Rp 50.000", "150.000", 1.5, ""],
      ["SRP-0100", "Thermal Paste Arctic MX-4", "Barang Habis Pakai", "Barang", 4, "Pcs", 80000, 125000, 1, ""],
    ]);
    XLSX.utils.book_append_sheet(wb, sheet, "Data_Stok");

    const result = parseAndValidateInventoryExcel(sheetJsWorkbookToArrayBuffer(wb), EXISTING_PRODUCTS);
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

describe("Excel Template & Validation — Pengeluaran (3-Sheet + Active Dropdowns)", () => {
  it("embeds 3 sheets, Referensi_Opsi dropdown lists for 500+ rows, date/number validation, and skips leftover examples", async () => {
    const buffer = await buildExpenseTemplateBuffer({ referenceDate: new Date(2026, 11, 19) });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      "Data_Pengeluaran",
      "Panduan_Pengisian",
      "Referensi_Opsi",
    ]);

    const wsData = wb.getWorksheet("Data_Pengeluaran")!;
    expect(wsData.getCell(505, 1).numFmt).toBe("yyyy-mm-dd");
    expect(wsData.getCell(505, 1).dataValidation?.type).toBe("date");

    expect(wsData.getCell(505, 2).dataValidation?.type).toBe("list");
    expect(wsData.getCell(505, 2).dataValidation?.formulae?.[0]).toMatch(/^Referensi_Opsi!\$A\$2:\$A\$\d+$/);

    expect(wsData.getCell(505, 4).dataValidation?.type).toBe("decimal");
    expect(wsData.getCell(505, 4).dataValidation?.operator).toBe("greaterThan");

    expect(wsData.getCell(505, 5).dataValidation?.type).toBe("list");
    expect(wsData.getCell(505, 5).dataValidation?.formulae?.[0]).toMatch(/^Referensi_Opsi!\$B\$2:\$B\$\d+$/);

    // Verify example rows themselves are valid
    const checkExamples = parseAndValidateExpenseExcel(buffer, [], { includeExampleRows: true });
    expect(checkExamples.validCount).toBe(2);
    expect(checkExamples.errorCount).toBe(0);
    expect(checkExamples.totalAmount).toBe(925000);
    expect(checkExamples.validItems[0].date).toBe("2026-12-19");

    // Simulate user typing 2 real expense rows below the 2 yellow example rows while leaving examples intact
    wsData.getRow(4).values = ["2026-12-19", "Internet & Telp", "Paket Internet Bisnis", 450000, "QRIS", "INV-ISP-12"];
    wsData.getRow(5).values = ["2026-12-19", "ATK & Perlengkapan Toko", "Kertas Struk Thermal", 85000, "Tunai", ""];
    const filledRaw = await wb.xlsx.writeBuffer();
    const filledBytes = new Uint8Array(filledRaw as ArrayBuffer);

    const parsed = parseAndValidateExpenseExcel(filledBytes);
    expect(parsed.skippedExampleCount).toBe(2);
    expect(parsed.totalRows).toBe(2);
    expect(parsed.validCount).toBe(2);
    expect(parsed.errorCount).toBe(0);
    expect(parsed.totalAmount).toBe(535000);
    expect(parsed.validItems[0].notes).toBe("[QRIS] INV-ISP-12");
  });

  it("rejects invalid dates, unknown categories, zero/negative nominal, and ignores Panduan/Referensi sheets even if reordered", () => {
    const wb = XLSX.utils.book_new();
    const guideSheet = XLSX.utils.aoa_to_sheet([["Panduan"], ["Jangan dibaca"]]);
    XLSX.utils.book_append_sheet(wb, guideSheet, "Panduan_Pengisian");

    const sheet = XLSX.utils.aoa_to_sheet([
      [
        "Tanggal (Wajib)",
        "Kategori_Pengeluaran (Wajib)",
        "Deskripsi_Pengeluaran (Wajib)",
        "Nominal (Wajib)",
        "Metode_Pembayaran (Wajib)",
        "Catatan (Opsional)",
      ],
      ["2026-12-10", "internet & telp", "Tagihan IndiHome", 425000, "transfer", "Ref #991"],
      [46371, "ATK & Perlengkapan Toko", "Kertas A4 2 Rim", 110000, "qris", ""],
      ["15/12/2026", "Kategori Ngawur", "", 0, "Bitcoin", ""],
      ["2026-02-30", "Lain-lain", "Biaya Parkir", "Rp 20.000", "Tunai", ""],
    ]);
    XLSX.utils.book_append_sheet(wb, sheet, "Data_Pengeluaran");

    const result = parseAndValidateExpenseExcel(sheetJsWorkbookToArrayBuffer(wb));
    expect(result.sheetName).toBe("Data_Pengeluaran");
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
