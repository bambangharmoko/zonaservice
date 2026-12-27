import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const { mockFrom, mockGetUser, mockInvoke } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockGetUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-finance-1" } } }),
  mockInvoke: vi.fn().mockResolvedValue({ data: null, error: null }),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-finance-1", email: "finance@zonaservice.local" },
    profile: { full_name: "Finance Test", username: "finance", is_approved: true },
    hasRole: (role: string) => role === "finance",
    signOut: vi.fn(),
    loading: false,
    isAuthInitialized: true,
    isApproved: true,
  }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: mockFrom,
    auth: { getUser: mockGetUser },
    functions: { invoke: mockInvoke },
  },
}));

vi.mock("@/lib/resilientFetch", () => ({
  runSupabaseQuery: async (fn: () => Promise<{ data: any; error: any }>) => {
    const res = await fn();
    if (res.error) throw res.error;
    return res.data;
  },
  withRetry: async (fn: () => Promise<any>) => fn(),
}));

import ExcelJS from "exceljs";
import { inventoryService } from "@/services/finance/inventoryService";
import { invoiceService } from "@/services/finance/invoiceService";
import { OrderEstimationSection } from "@/components/orders/OrderEstimationSection";
import { PrintInvoiceA4 } from "@/components/finance/print/PrintInvoiceA4";
import { PrintStrukA6 } from "@/components/finance/print/PrintStrukA6";
import {
  DEFAULT_FINANCE_SETTINGS,
  STORAGE_KEYS,
  generateNextSkuForCategory,
  getCategorySkuPrefix,
  type FinanceInvoice,
} from "@/services/finance/shared";
import { buildInventoryTemplateBuffer } from "@/lib/excelImport";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("Inventory Cloud Sync & Warranty Lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const mem = createMemoryStorage();
    Object.defineProperty(window, "localStorage", {
      value: mem,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "localStorage", {
      value: mem,
      configurable: true,
      writable: true,
    });
  });

  it("persists new barang/jasa directly to cloud finance_products without fake localStorage fallback on RLS failure", async () => {
    const stockLogInserts: any[] = [];
    const productInserts: any[] = [];

    mockFrom.mockImplementation((table: string) => {
      if (table === "finance_products") {
        return {
          select: () => ({
            order: () => Promise.resolve({ data: [], error: null }),
          }),
          insert: (rows: any[]) => {
            productInserts.push(...rows);
            return {
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: {
                      id: "11111111-2222-4333-8444-555555555555",
                      ...rows[0],
                      created_at: "2026-12-26T10:00:00.000Z",
                    },
                    error: null,
                  }),
              }),
            };
          },
        };
      }
      if (table === "finance_stock_logs") {
        return {
          insert: (rows: any[]) => {
            stockLogInserts.push(...rows);
            return {
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: { id: "log-uuid-1", created_at: "2026-12-26T10:00:00.000Z" },
                    error: null,
                  }),
              }),
            };
          },
        };
      }
      return {
        select: () => Promise.resolve({ data: [], error: null }),
      };
    });

    const created = await inventoryService.createProduct({
      sku: "",
      name: "Baterai Asus VivoBook A412",
      category: "Sparepart",
      purchase_price: 350000,
      selling_price: 550000,
      stock: 3,
      min_stock: 1,
      unit: "Pcs",
      is_service: false,
      description: "Baterai OEM",
    });

    expect(created.id).toBe("11111111-2222-4333-8444-555555555555");
    expect(productInserts).toHaveLength(1);
    expect(productInserts[0].category).toBe("Sparepart");
    expect(productInserts[0].is_service).toBe(false);
    expect(stockLogInserts).toHaveLength(1);
    // Must only send valid DB columns (no custom `id` or `product_name`)
    expect(stockLogInserts[0]).not.toHaveProperty("id");
    expect(stockLogInserts[0]).not.toHaveProperty("product_name");
    expect(stockLogInserts[0].product_id).toBe("11111111-2222-4333-8444-555555555555");

    // Simulate RLS error (42501) -> MUST throw explicitly and NOT fake prod-... in localStorage
    mockFrom.mockImplementation((table: string) => {
      if (table === "finance_products") {
        return {
          select: () => ({
            order: () => Promise.resolve({ data: [], error: null }),
          }),
          insert: () => ({
            select: () => ({
              single: () =>
                Promise.resolve({
                  data: null,
                  error: { code: "42501", message: "new row violates row-level security policy" },
                }),
            }),
          }),
        };
      }
      return { select: () => Promise.resolve({ data: [], error: null }) };
    });

    window.localStorage.clear();

    await expect(
      inventoryService.createProduct({
        sku: "SVC-TEST",
        name: "Instalasi OS Windows",
        category: "Jasa",
        purchase_price: 0,
        selling_price: 150000,
        stock: 0,
        min_stock: 0,
        unit: "Jasa",
        is_service: true,
      })
    ).rejects.toThrow(/Akses ditolak \(RLS\)/i);

    const storedProducts = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.PRODUCTS) || "[]"
    );
    expect(storedProducts).toEqual([]);
  });

  it("activates warranty dates in finance_invoices INSERT and syncs Close status back to service_orders", async () => {
    const invoiceInserts: any[] = [];
    const orderUpdates: any[] = [];

    mockFrom.mockImplementation((table: string) => {
      if (table === "finance_invoices") {
        return {
          select: () => ({
            order: () => Promise.resolve({ data: [], error: null }),
          }),
          insert: (rows: any[]) => {
            invoiceInserts.push(...rows);
            return {
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: { id: "inv-db-uuid-1", ...rows[0] },
                    error: null,
                  }),
              }),
            };
          },
        };
      }
      if (table === "finance_invoice_items" || table === "service_updates") {
        return {
          insert: () => Promise.resolve({ data: null, error: null }),
          select: () => Promise.resolve({ data: [], error: null }),
        };
      }
      if (table === "service_orders") {
        return {
          select: () => ({
            eq: () => ({
              single: () =>
                Promise.resolve({
                  data: {
                    id: "order-uuid-1",
                    ticket_number: "ZS-001",
                    status: "Siap diAmbil",
                    warranty_duration: 30,
                    warranty_notes: "Input awal teknisi",
                    unit_checks: { _warranty_duration: 30, _warranty_expiry: null },
                    created_by: "tech-1",
                  },
                  error: null,
                }),
            }),
          }),
          update: (payload: any) => {
            orderUpdates.push(payload);
            return {
              eq: () => Promise.resolve({ data: null, error: null }),
            };
          },
        };
      }
      return {
        select: () => Promise.resolve({ data: [], error: null }),
      };
    });

    const created = await invoiceService.createInvoice({
      customer_name: "Budi Santoso",
      customer_phone: "081234567890",
      document_category: "invoice",
      document_format: "invoice_a4",
      invoice_type: "jasa",
      ticket_id: "order-uuid-1",
      ticket_number: "ZS-001",
      warranty_duration: 14, // Finance revises technician's 30 days -> 14 days
      warranty_notes: "Garansi sparepart & jasa 14 hari",
      items: [
        {
          product_name: "Ganti Thermal Paste + Cleaning",
          purchase_price: 0,
          selling_price: 200000,
          quantity: 1,
          is_from_ticket: true,
        },
      ],
      discount_type: "fixed",
      discount_value: 0,
      payment_method: "Transfer",
      amount_paid: 200000,
    });

    expect(invoiceInserts).toHaveLength(1);
    expect(invoiceInserts[0].warranty_duration).toBe(14);
    expect(invoiceInserts[0].warranty_notes).toBe("Garansi sparepart & jasa 14 hari");
    expect(invoiceInserts[0].warranty_start_date).toBeTruthy();
    expect(invoiceInserts[0].warranty_end_date).toBeTruthy();

    const startMs = new Date(invoiceInserts[0].warranty_start_date).getTime();
    const endMs = new Date(invoiceInserts[0].warranty_end_date).getTime();
    expect(Math.round((endMs - startMs) / (24 * 60 * 60 * 1000))).toBe(14);

    expect(orderUpdates).toHaveLength(1);
    expect(orderUpdates[0].status).toBe("Close");
    expect(orderUpdates[0].warranty_duration).toBe(14);
    expect(orderUpdates[0].warranty_expiry).toBe(invoiceInserts[0].warranty_end_date);
    expect(created.warranty_end_date).toBe(invoiceInserts[0].warranty_end_date);

    // Case 2: Tanpa Garansi (0 hari) leaves warranty_start_date/warranty_end_date/warranty_expiry as null
    invoiceInserts.length = 0;
    orderUpdates.length = 0;
    const noWarrantyInv = await invoiceService.createInvoice({
      customer_name: "Budi Santoso",
      document_category: "struk",
      document_format: "struk_a6",
      invoice_type: "jasa",
      ticket_id: "order-uuid-1",
      ticket_number: "ZS-001",
      warranty_duration: 0,
      items: [
        {
          product_name: "Pengecekan Unit",
          purchase_price: 0,
          selling_price: 50000,
          quantity: 1,
          is_from_ticket: true,
        },
      ],
      discount_type: "fixed",
      discount_value: 0,
      payment_method: "Tunai",
      amount_paid: 50000,
    });

    expect(invoiceInserts[0].warranty_duration).toBe(0);
    expect(invoiceInserts[0].warranty_start_date).toBeNull();
    expect(invoiceInserts[0].warranty_end_date).toBeNull();
    expect(orderUpdates[0].warranty_expiry).toBeNull();
    expect(noWarrantyInv.warranty_end_date).toBeNull();
  });

  it("displays 'Belum Aktif' in OrderEstimationSection for Siap diAmbil tickets and prints active/Tanpa Garansi on Struk & Invoice", () => {
    const detailMock: any = {
      order: {
        id: "ord-1",
        status: "Siap diAmbil",
        warranty_duration: 30,
        warranty_unit: "hari",
        warranty_expiry: null,
        warranty_notes: "Khusus IC Power",
        unit_checks: {
          _warranty_duration: 30,
          _warranty_expiry: null,
          _used_spareparts: [],
        },
        invoice_items: [{ description: "Perbaikan Motherboard", amount: 500000 }],
        estimated_cost: 500000,
        final_cost: 500000,
      },
      hasRole: () => false,
      canEditTechnicalProgress: false,
      canFinanceManageApprovedParts: false,
      isQuotationLocked: false,
      ticketSpareparts: [],
      invoiceItems: [{ description: "Perbaikan Motherboard", amount: 500000 }],
      actionNotes: "",
      setActionNotes: vi.fn(),
      addingPartLoading: false,
      triggerQuotationLockIfNeeded: () => false,
      handleOpenAddPart: vi.fn(),
      setNewPartModalOpen: vi.fn(),
      handleUpdateSparepartQty: vi.fn(),
      handleToggleSparepartStatus: vi.fn(),
      handleSaveEstimationDetails: vi.fn(),
      setEditingInvoice: vi.fn(),
      openOwnerEditWarrantyModal: vi.fn(),
    };

    const { unmount } = render(<OrderEstimationSection detail={detailMock} />);
    expect(
      screen.getByText(/Belum Aktif — mulai berjalan saat Struk\/Invoice terbit/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Belum Aktif")).toBeInTheDocument();
    unmount();

    const activeInvoice: FinanceInvoice = {
      id: "inv-1",
      invoice_number: "ZS/INV-SVC/26122026/0001",
      document_category: "invoice",
      document_format: "invoice_a4",
      invoice_type: "jasa",
      date: "2026-12-26T10:00:00.000Z",
      customer_name: "Andi",
      subtotal: 500000,
      discount_type: "fixed",
      discount_value: 0,
      total_discount: 0,
      total_hpp: 0,
      grand_total: 500000,
      payment_method: "Transfer",
      amount_paid: 500000,
      change_amount: 0,
      status: "paid",
      warranty_duration: 14,
      warranty_start_date: "2026-12-26T10:00:00.000Z",
      warranty_end_date: "2027-01-09T10:00:00.000Z",
      warranty_notes: "Segel utuh",
      created_at: "2026-12-26T10:00:00.000Z",
      updated_at: "2026-12-26T10:00:00.000Z",
      items: [
        {
          id: "it-1",
          invoice_id: "inv-1",
          product_name: "Perbaikan Motherboard",
          purchase_price: 0,
          selling_price: 500000,
          quantity: 1,
          subtotal: 500000,
          created_at: "2026-12-26T10:00:00.000Z",
        },
      ],
    };

    const { rerender } = render(
      <PrintInvoiceA4 invoice={activeInvoice} settings={DEFAULT_FINANCE_SETTINGS} />
    );
    expect(screen.getByText(/14 Hari \(Berlaku s\/d 09\/01\/2027\)/i)).toBeInTheDocument();

    rerender(
      <PrintInvoiceA4
        invoice={{ ...activeInvoice, warranty_duration: 0, warranty_end_date: null, warranty_notes: null }}
        settings={DEFAULT_FINANCE_SETTINGS}
      />
    );
    expect(screen.getByText(/Tanpa Garansi/i)).toBeInTheDocument();

    render(<PrintStrukA6 invoice={activeInvoice} />);
    expect(screen.getByText(/14 Hari Kalender/i)).toBeInTheDocument();
    expect(screen.getByText(/09\/01\/2027/i)).toBeInTheDocument();
  });

  it("includes RLS staff INSERT/SELECT policies and warranty columns in SQL migration", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261226140000_fix_inventory_rls_and_warranty_sync.sql"
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    expect(sql).toMatch(/Staff can insert finance_products/i);
    expect(sql).toMatch(/public\.is_staff\(auth\.uid\(\)\)/i);
    expect(sql).toMatch(/Staff can insert finance_stock_logs/i);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS warranty_start_date/i);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS warranty_end_date/i);
  });

  it("generates standardized 4-digit sequential SKUs starting at 0001 across all categories and safely rolls over past 9999", () => {
    expect(getCategorySkuPrefix("Sparepart")).toBe("SRP");
    expect(getCategorySkuPrefix("Aksesoris")).toBe("AKS");
    expect(getCategorySkuPrefix("Jasa")).toBe("JSA");
    expect(getCategorySkuPrefix("Produk")).toBe("PRD");
    expect(getCategorySkuPrefix("Konsumabel")).toBe("KSM");
    expect(getCategorySkuPrefix("")).toBe("BRG");

    expect(generateNextSkuForCategory("Sparepart", [])).toBe("SRP-0001");
    expect(generateNextSkuForCategory("Aksesoris", [])).toBe("AKS-0001");
    expect(generateNextSkuForCategory("Jasa", [])).toBe("JSA-0001");
    expect(generateNextSkuForCategory("Produk", [])).toBe("PRD-0001");

    expect(
      generateNextSkuForCategory("Aksesoris", [
        { sku: "AKS-0001", category: "Aksesoris" },
        { sku: "AKS-0002", category: "Aksesoris" },
      ])
    ).toBe("AKS-0003");

    expect(
      generateNextSkuForCategory("Sparepart", [
        { sku: "SRP-9999", category: "Sparepart" },
      ])
    ).toBe("SRP-10000");
  });

  it("retries with incremented sequential SKU on concurrent 23505 collision and assigns relay SKUs in bulkImportProducts", async () => {
    const existingRows = [
      { id: "p-1", sku: "SRP-0001", category: "Sparepart", name: "RAM 8GB" },
    ];
    let insertAttempt = 0;

    mockFrom.mockImplementation((table: string) => {
      if (table === "finance_products") {
        return {
          select: () => ({
            order: () => Promise.resolve({ data: existingRows, error: null }),
          }),
          insert: (rows: any[]) => {
            insertAttempt += 1;
            const row = rows[0];
            if (insertAttempt === 1 && row.sku === "SRP-0002") {
              // Simulate another user winning the race for SRP-0002
              existingRows.push({
                id: "p-race",
                sku: "SRP-0002",
                category: "Sparepart",
                name: "SSD Race Winner",
              });
              return {
                select: () => ({
                  single: () =>
                    Promise.resolve({
                      data: null,
                      error: { code: "23505", message: "duplicate key value violates unique constraint" },
                    }),
                }),
              };
            }
            return {
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: {
                      id: "22222222-3333-4444-8555-666666666666",
                      ...row,
                      created_at: "2026-12-27T01:00:00.000Z",
                    },
                    error: null,
                  }),
              }),
            };
          },
        };
      }
      if (table === "finance_stock_logs") {
        return {
          insert: () => ({
            select: () => ({
              single: () => Promise.resolve({ data: { id: "log-1" }, error: null }),
            }),
          }),
        };
      }
      return { select: () => Promise.resolve({ data: [], error: null }) };
    });

    const createdAfterRetry = await inventoryService.createProduct({
      sku: "",
      name: "Keyboard ThinkPad T480",
      category: "Sparepart",
      purchase_price: 200000,
      selling_price: 350000,
      stock: 0,
      min_stock: 1,
      unit: "Pcs",
      is_service: false,
    });

    expect(insertAttempt).toBe(2);
    expect(createdAfterRetry.sku).toBe("SRP-0003");

    // Verify bulkImportProducts generates relay SKUs for rows with empty SKUs
    const importedChunks: any[] = [];
    mockFrom.mockImplementation((table: string) => {
      if (table === "finance_products") {
        return {
          select: () => ({
            order: () => Promise.resolve({ data: existingRows, error: null }),
          }),
          insert: (rows: any[]) => {
            importedChunks.push(...rows);
            return {
              select: () =>
                Promise.resolve({
                  data: rows.map((r, i) => ({
                    id: `imp-${i}`,
                    ...r,
                    created_at: "2026-12-27T01:05:00.000Z",
                  })),
                  error: null,
                }),
            };
          },
        };
      }
      return { select: () => Promise.resolve({ data: [], error: null }) };
    });

    const imported = await inventoryService.bulkImportProducts([
      {
        sku: null,
        name: "Baterai Lenovo",
        category: "Sparepart",
        purchase_price: 300000,
        selling_price: 450000,
        stock: 0,
        min_stock: 1,
        unit: "Pcs",
        is_service: false,
      },
      {
        sku: null,
        name: "RJ45 Cat6",
        category: "Aksesoris",
        purchase_price: 50000,
        selling_price: 90000,
        stock: 0,
        min_stock: 2,
        unit: "Box",
        is_service: false,
      },
      {
        sku: null,
        name: "Installasi OS",
        category: "Jasa",
        purchase_price: 0,
        selling_price: 150000,
        stock: 0,
        min_stock: 0,
        unit: "Jasa",
        is_service: true,
      },
    ]);

    expect(imported.map((i) => i.sku)).toEqual(["SRP-0003", "AKS-0001", "JSA-0001"]);
  });

  it("embeds official sequential SKU format examples (SRP-0001 / JSA-0001) in Inventory Excel template", async () => {
    const buffer = await buildInventoryTemplateBuffer([]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const wsData = wb.getWorksheet("Data_Stok")!;
    expect(String(wsData.getCell(2, 1).value)).toBe("SRP-0001");
    expect(String(wsData.getCell(3, 1).value)).toBe("JSA-0001");
    const wsGuide = wb.getWorksheet("Panduan_Pengisian")!;
    expect(String(wsGuide.getCell(3, 3).value)).toMatch(/SRP-0001.*AKS-0001.*JSA-0001/i);
  });
});
