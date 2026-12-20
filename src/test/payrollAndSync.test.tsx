import { describe, it, expect, beforeEach, vi } from "vitest";
import ExcelJS from "exceljs";
import fs from "node:fs";
import path from "node:path";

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

const memStorage = createMemoryStorage();
Object.defineProperty(globalThis, "localStorage", {
  value: memStorage,
  configurable: true,
  writable: true,
});
if (typeof window !== "undefined") {
  Object.defineProperty(window, "localStorage", {
    value: memStorage,
    configurable: true,
    writable: true,
  });
}

// In-memory Supabase Cloud DB mock (simulates authoritative cloud persistence & error injection)
const cloudTables: Record<string, any[]> = {
  finance_employees: [],
  finance_payroll_entries: [],
  finance_expenses: [],
  profiles: [],
  user_roles: [],
};
let injectedError: { table?: string; error: any } | null = null;

function applyFilters(rows: any[], eqFilters: Array<[string, any]>, inFilters: Array<[string, any[]]>) {
  return rows.filter((row) => {
    for (const [k, v] of eqFilters) {
      if (row[k] !== v) return false;
    }
    for (const [k, vals] of inFilters) {
      if (!vals.includes(row[k])) return false;
    }
    return true;
  });
}

vi.mock("@/integrations/supabase/client", () => {
  const createBuilder = (table: string) => {
    let op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
    let payloadRows: any[] = [];
    let updatePatch: Record<string, any> = {};
    let conflictKey = "";
    const eqFilters: Array<[string, any]> = [];
    const inFilters: Array<[string, any[]]> = [];
    let wantSingle = false;

    const execute = async () => {
      if (injectedError && (!injectedError.table || injectedError.table === table)) {
        return { data: null, error: injectedError.error };
      }
      const store = (cloudTables[table] = cloudTables[table] || []);
      const now = new Date().toISOString();

      if (op === "select") {
        const matched = applyFilters(store, eqFilters, inFilters).map((r) => ({ ...r }));
        return { data: wantSingle ? matched[0] || null : matched, error: null };
      }

      if (op === "insert") {
        const created = payloadRows.map((row, idx) => ({
          ...row,
          id: row.id || `uuid-${table}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          created_at: row.created_at || now,
          updated_at: row.updated_at || now,
        }));
        store.unshift(...created);
        return { data: wantSingle ? created[0] : created, error: null };
      }

      if (op === "upsert") {
        const keys = conflictKey.split(",").map((k) => k.trim()).filter(Boolean);
        const out: any[] = [];
        for (let idx = 0; idx < payloadRows.length; idx++) {
          const row = payloadRows[idx];
          const existingIdx = keys.length
            ? store.findIndex((r) => keys.every((k) => r[k] === row[k]))
            : -1;
          if (existingIdx >= 0) {
            store[existingIdx] = { ...store[existingIdx], ...row, updated_at: now };
            out.push({ ...store[existingIdx] });
          } else {
            const newRow = {
              ...row,
              id: row.id || `uuid-${table}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
              created_at: row.created_at || now,
              updated_at: now,
            };
            store.push(newRow);
            out.push({ ...newRow });
          }
        }
        return { data: wantSingle ? out[0] : out, error: null };
      }

      if (op === "update") {
        const updatedRows: any[] = [];
        for (let i = 0; i < store.length; i++) {
          if (applyFilters([store[i]], eqFilters, inFilters).length > 0) {
            store[i] = { ...store[i], ...updatePatch, updated_at: now };
            updatedRows.push({ ...store[i] });
          }
        }
        return { data: wantSingle ? updatedRows[0] || null : updatedRows, error: null };
      }

      if (op === "delete") {
        const remaining = store.filter((r) => applyFilters([r], eqFilters, inFilters).length === 0);
        cloudTables[table] = remaining;
        return { data: null, error: null };
      }

      return { data: null, error: null };
    };

    const builder: any = {
      select: () => builder,
      insert: (rows: any | any[]) => {
        op = "insert";
        payloadRows = Array.isArray(rows) ? rows : [rows];
        return builder;
      },
      upsert: (rows: any | any[], opts?: { onConflict?: string }) => {
        op = "upsert";
        payloadRows = Array.isArray(rows) ? rows : [rows];
        conflictKey = opts?.onConflict || "";
        return builder;
      },
      update: (patch: Record<string, any>) => {
        op = "update";
        updatePatch = patch;
        return builder;
      },
      delete: () => {
        op = "delete";
        return builder;
      },
      eq: (col: string, val: any) => {
        eqFilters.push([col, val]);
        return builder;
      },
      in: (col: string, vals: any[]) => {
        inFilters.push([col, vals]);
        return builder;
      },
      order: () => builder,
      single: () => {
        wantSingle = true;
        return execute();
      },
      then: (resolve: any, reject: any) => execute().then(resolve, reject),
    };
    return builder;
  };

  return {
    supabase: {
      from: (table: string) => createBuilder(table),
      rpc: (fnName: string) => {
        if (fnName === "sync_and_list_finance_employees") {
          return Promise.resolve({
            data: null,
            error: { code: "PGRST202", message: "function does not exist in mock" },
          });
        }
        return Promise.resolve({ data: null, error: null });
      },
      auth: {
        getUser: () => Promise.resolve({ data: { user: null } }),
        getSession: () => Promise.resolve({ data: { session: null } }),
      },
    },
  };
});
import {
  buildRawPayrollTemplateBuffer,
  buildRevenueImportTemplateBuffer,
  buildSummaryPayrollTemplateBuffer,
  parseAndValidateRawPayrollExcel,
  parseAndValidateRevenueExcel,
  parseAndValidateSummaryPayrollExcel,
} from "@/lib/payrollExcel";
import { parseAndValidateExpenseExcel } from "@/lib/excelImport";
import {
  buildFinanceOverviewExportBuffer,
  computeFinanceOverviewAnalytics,
  createDefaultOverviewFilters,
} from "@/lib/financeOverviewAnalytics";
import {
  buildMultiMonthEmployeeSummaries,
  filterPayslipsForRange,
} from "@/components/finance/PayslipPrintSection";
import {
  expenseService,
  isEmployeeSalaryConfigured,
  payrollService,
  STORAGE_KEYS,
  type FinanceEmployee,
  type FinanceExpense,
  type FinanceInvoice,
  type FinancePayrollEntry,
} from "@/services/financeService";
import {
  computePayrollEntryAmounts,
  mergeStaffAccountsWithEmployees,
} from "@/services/finance/payrollService";

const SAMPLE_EMPLOYEES: FinanceEmployee[] = [
  {
    id: "emp-1",
    kode_karyawan: "EMP-001",
    nama: "Budi Teknisi",
    posisi: "Teknisi",
    gaji_pokok: 3000000,
    tarif_lembur_per_jam: 25000,
    potongan_izin_per_hari: 100000,
    potongan_mangkir_per_hari: 150000,
    metode_pembayaran: "Transfer Bank",
    info_rekening: "Mandiri 111222333",
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "emp-2",
    kode_karyawan: "EMP-002",
    nama: "Sari Finance",
    posisi: "Finance",
    gaji_pokok: 3500000,
    tarif_lembur_per_jam: 30000,
    potongan_izin_per_hari: 120000,
    potongan_mangkir_per_hari: 180000,
    metode_pembayaran: "Transfer Bank",
    info_rekening: "Mandiri 444555666",
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

describe("Payroll Dual-Scenario, Anti-Duplication & Cross-Module Sync", () => {
  beforeEach(() => {
    memStorage.clear();
    injectedError = null;
    cloudTables.finance_employees = SAMPLE_EMPLOYEES.map((e) => ({ ...e }));
    cloudTables.finance_payroll_entries = [];
    cloudTables.finance_expenses = [];
    cloudTables.profiles = [];
    cloudTables.user_roles = [];
  });

  it("Scenario 1 (Data Mentah): generates 3-sheet dropdown template & auto-calculates from Master Karyawan", async () => {
    const buf = await buildRawPayrollTemplateBuffer(SAMPLE_EMPLOYEES, {
      referenceDate: new Date("2026-12-10T00:00:00Z"),
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);

    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Data_Gaji_Mentah",
      "Panduan_Pengisian",
      "Referensi_Opsi",
    ]);
    const ws = wb.getWorksheet("Data_Gaji_Mentah")!;
    expect(ws.getCell("B2").dataValidation?.type).toBe("list");

    // Append real data row under yellow example row
    ws.addRow(["2026-12", "EMP-001 - Budi Teknisi", 4, 1, 1, 200000, 50000, "Lembur akhir tahun"]);
    const outBuf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;

    const parsed = parseAndValidateRawPayrollExcel(outBuf, SAMPLE_EMPLOYEES, []);
    expect(parsed.skippedExampleCount).toBe(1);
    expect(parsed.validCount).toBe(1);
    expect(parsed.errorCount).toBe(0);

    const item = parsed.validItems[0];
    // 3,000,000 + (4*25,000=100,000) + 200,000 = 3,300,000
    // Deductions: 1*100,000 + 1*150,000 + 50,000 = 300,000
    // Net: 3,000,000
    expect(item.total_lembur).toBe(100000);
    expect(item.total_potongan_izin).toBe(100000);
    expect(item.total_potongan_mangkir).toBe(150000);
    expect(item.total_penerimaan).toBe(3300000);
    expect(item.total_potongan).toBe(300000);
    expect(item.total_gaji_bersih).toBe(3000000);
  });

  it("Scenario 2 (Rekap Jadi): validates sum consistency & flags discrepancy", async () => {
    const buf = await buildSummaryPayrollTemplateBuffer(SAMPLE_EMPLOYEES, {
      referenceDate: new Date("2026-12-10T00:00:00Z"),
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.getWorksheet("Data_Gaji_Rekap")!;
    // Expected = 3,000,000 + 100,000 + 0 - 0 - 0 - 50,000 = 3,050,000, but Excel says 2,950,000
    ws.addRow([
      "2026-12",
      "EMP-001",
      3000000,
      100000,
      0,
      0,
      0,
      50000,
      2950000,
      "2026-12-28",
      "Cek selisih",
    ]);
    const outBuf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;

    const parsed = parseAndValidateSummaryPayrollExcel(outBuf, SAMPLE_EMPLOYEES, []);
    expect(parsed.validCount).toBe(1);
    expect(parsed.discrepancyCount).toBe(1);
    expect(parsed.validItems[0].has_discrepancy).toBe(true);
    expect(parsed.validItems[0].discrepancy_note).toContain("Selisih");
  });

  it("Anti-duplication: skip vs overwrite same (employee, period) & syncs single payroll_sync expense row", async () => {
    const calc1 = computePayrollEntryAmounts({
      gaji_pokok: 3000000,
      jam_lembur: 2,
      tarif_lembur_per_jam: 25000,
      tunjangan_bonus: 0,
      hari_izin: 0,
      tarif_potongan_izin: 100000,
      hari_mangkir: 0,
      tarif_potongan_mangkir: 150000,
      potongan_lainnya: 0,
    });

    await payrollService.upsertPayrollEntries([
      {
        employee_id: "emp-1",
        kode_karyawan: "EMP-001",
        nama_karyawan: "Budi Teknisi",
        posisi: "Teknisi",
        periode_bulan: "2026-12",
        gaji_pokok: 3000000,
        jam_lembur: 2,
        tarif_lembur_per_jam: 25000,
        ...calc1,
        tunjangan_bonus: 0,
        hari_izin: 0,
        tarif_potongan_izin: 100000,
        hari_mangkir: 0,
        tarif_potongan_mangkir: 150000,
        potongan_lainnya: 0,
        metode_pembayaran: "Transfer Bank",
        info_rekening: "Mandiri 111222333",
        status: "Dibayar",
        tanggal_bayar: "2026-12-25",
        import_scenario: "manual",
        catatan: null,
        has_discrepancy: false,
        discrepancy_note: null,
      },
    ]);

    let expenses = await expenseService.getExpenses();
    expect(expenses.filter((e) => e.source_type === "payroll_sync")).toHaveLength(1);
    expect(expenses[0].category).toBe("Gaji Karyawan");
    expect(expenses[0].amount).toBe(3050000);
    expect(expenses[0].source_ref_key).toBe("payroll-2026-12");

    // Re-import / overwrite with updated overtime + second employee -> still ONLY 1 synced expense row!
    await payrollService.upsertPayrollEntries(
      [
        {
          employee_id: "emp-1",
          kode_karyawan: "EMP-001",
          nama_karyawan: "Budi Teknisi",
          posisi: "Teknisi",
          periode_bulan: "2026-12",
          gaji_pokok: 3000000,
          jam_lembur: 4,
          tarif_lembur_per_jam: 25000,
          total_lembur: 100000,
          tunjangan_bonus: 0,
          hari_izin: 0,
          tarif_potongan_izin: 100000,
          total_potongan_izin: 0,
          hari_mangkir: 0,
          tarif_potongan_mangkir: 150000,
          total_potongan_mangkir: 0,
          potongan_lainnya: 0,
          total_penerimaan: 3100000,
          total_potongan: 0,
          total_gaji_bersih: 3100000,
          metode_pembayaran: "Transfer Bank",
          info_rekening: "Mandiri 111222333",
          status: "Dibayar",
          tanggal_bayar: "2026-12-25",
          import_scenario: "data_mentah",
          catatan: null,
          has_discrepancy: false,
          discrepancy_note: null,
        },
        {
          employee_id: "emp-2",
          kode_karyawan: "EMP-002",
          nama_karyawan: "Sari Finance",
          posisi: "Finance",
          periode_bulan: "2026-12",
          gaji_pokok: 3500000,
          jam_lembur: 0,
          tarif_lembur_per_jam: 30000,
          total_lembur: 0,
          tunjangan_bonus: 0,
          hari_izin: 0,
          tarif_potongan_izin: 120000,
          total_potongan_izin: 0,
          hari_mangkir: 0,
          tarif_potongan_mangkir: 180000,
          total_potongan_mangkir: 0,
          potongan_lainnya: 0,
          total_penerimaan: 3500000,
          total_potongan: 0,
          total_gaji_bersih: 3500000,
          metode_pembayaran: "Transfer Bank",
          info_rekening: "Mandiri 444555666",
          status: "Final",
          tanggal_bayar: null,
          import_scenario: "manual",
          catatan: null,
          has_discrepancy: false,
          discrepancy_note: null,
        },
      ],
      "overwrite"
    );

    const payrolls = await payrollService.getPayrollEntries("2026-12");
    expect(payrolls).toHaveLength(2);

    expenses = await expenseService.getExpenses();
    const synced = expenses.filter((e) => e.source_ref_key === "payroll-2026-12");
    expect(synced).toHaveLength(1);
    expect(synced[0].amount).toBe(6600000);

    // Skip mode on duplicate leaves existing intact
    const skipRes = await payrollService.upsertPayrollEntries([payrolls[0]], "skip");
    expect(skipRes.skippedCount).toBe(1);
  });

  it("Blocks importing Gaji Karyawan via Expense Excel when payroll_sync exists for that month", async () => {
    const syncedExp: FinanceExpense = {
      id: "exp-sync-1",
      date: "2026-12-28",
      title: "Gaji Karyawan Periode 2026-12 (1 Staf)",
      category: "Gaji Karyawan",
      amount: 3100000,
      notes: "Sinkron otomatis",
      source_type: "payroll_sync",
      source_ref_key: "payroll-2026-12",
      created_at: "2026-12-28T00:00:00Z",
      updated_at: "2026-12-28T00:00:00Z",
    };

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Data_Pengeluaran");
    ws.addRow([
      "Tanggal (Wajib)",
      "Kategori_Pengeluaran (Wajib)",
      "Deskripsi_Pengeluaran (Wajib)",
      "Nominal (Wajib)",
      "Metode_Pembayaran (Wajib)",
      "Catatan (Opsional)",
    ]);
    ws.addRow(["2026-12-28", "Gaji Karyawan", "Gaji Desember", 3100000, "Transfer Bank", "Dobel"]);
    const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;

    const parsed = parseAndValidateExpenseExcel(buf, [syncedExp]);
    expect(parsed.validCount).toBe(0);
    expect(parsed.errorCount).toBe(1);
    expect(parsed.rows[0].errors[0]).toContain("Kelola Gaji & Karyawan");
  });

  it("Revenue & HPP Excel import builds dropdown template and rejects duplicate Nomor_Nota_Unik", async () => {
    const buf = await buildRevenueImportTemplateBuffer({
      referenceDate: new Date("2026-12-10T00:00:00Z"),
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.getWorksheet("Data_Omzet_HPP")!;
    ws.addRow([
      "2026-12-10",
      "ZS/STR-BRG/10122026/0099",
      "Struk A6",
      "Pak Hendra",
      "Penjualan Barang",
      "SSD NVMe 512GB",
      2,
      500000,
      350000,
      "QRIS",
      "Ok",
    ]);
    ws.addRow([
      "2026-12-10",
      "ZS/STR-BRG/10122026/0001",
      "Struk A6",
      "Budi",
      "Penjualan Barang",
      "RAM 8GB",
      1,
      300000,
      200000,
      "Tunai",
      "Duplikat POS",
    ]);
    const outBuf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;

    const existingInvoice: FinanceInvoice = {
      id: "inv-existing",
      invoice_number: "ZS/STR-BRG/10122026/0001",
      document_category: "struk",
      document_format: "struk_a6",
      invoice_type: "penjualan",
      date: "2026-12-10",
      customer_name: "Budi",
      subtotal: 300000,
      discount_type: "fixed",
      discount_value: 0,
      total_discount: 0,
      total_hpp: 200000,
      grand_total: 300000,
      payment_method: "Tunai",
      amount_paid: 300000,
      change_amount: 0,
      status: "paid",
      created_at: "2026-12-10T08:00:00Z",
      updated_at: "2026-12-10T08:00:00Z",
      items: [],
    };

    const parsed = parseAndValidateRevenueExcel(outBuf, [existingInvoice]);
    expect(parsed.validDocumentCount).toBe(1);
    expect(parsed.duplicateDocumentCount).toBe(1);
    expect(parsed.totalRevenue).toBe(1000000);
    expect(parsed.totalHpp).toBe(700000);
  });

  it("Multi-month payslip selector filters ranges and aggregates employee totals", () => {
    const entries: FinancePayrollEntry[] = [
      {
        id: "p1",
        employee_id: "emp-1",
        kode_karyawan: "EMP-001",
        nama_karyawan: "Budi Teknisi",
        posisi: "Teknisi",
        periode_bulan: "2026-10",
        gaji_pokok: 3000000,
        jam_lembur: 0,
        tarif_lembur_per_jam: 25000,
        total_lembur: 0,
        tunjangan_bonus: 0,
        hari_izin: 0,
        tarif_potongan_izin: 100000,
        total_potongan_izin: 0,
        hari_mangkir: 0,
        tarif_potongan_mangkir: 150000,
        total_potongan_mangkir: 0,
        potongan_lainnya: 0,
        total_penerimaan: 3000000,
        total_potongan: 0,
        total_gaji_bersih: 3000000,
        metode_pembayaran: "Transfer Bank",
        status: "Dibayar",
        created_at: "2026-10-28T00:00:00Z",
        updated_at: "2026-10-28T00:00:00Z",
      },
      {
        id: "p2",
        employee_id: "emp-1",
        kode_karyawan: "EMP-001",
        nama_karyawan: "Budi Teknisi",
        posisi: "Teknisi",
        periode_bulan: "2026-11",
        gaji_pokok: 3000000,
        jam_lembur: 2,
        tarif_lembur_per_jam: 25000,
        total_lembur: 50000,
        tunjangan_bonus: 0,
        hari_izin: 0,
        tarif_potongan_izin: 100000,
        total_potongan_izin: 0,
        hari_mangkir: 0,
        tarif_potongan_mangkir: 150000,
        total_potongan_mangkir: 0,
        potongan_lainnya: 0,
        total_penerimaan: 3050000,
        total_potongan: 0,
        total_gaji_bersih: 3050000,
        metode_pembayaran: "Transfer Bank",
        status: "Final",
        created_at: "2026-11-28T00:00:00Z",
        updated_at: "2026-11-28T00:00:00Z",
      },
      {
        id: "p3",
        employee_id: "emp-2",
        kode_karyawan: "EMP-002",
        nama_karyawan: "Sari Finance",
        posisi: "Finance",
        periode_bulan: "2026-11",
        gaji_pokok: 3500000,
        jam_lembur: 0,
        tarif_lembur_per_jam: 30000,
        total_lembur: 0,
        tunjangan_bonus: 0,
        hari_izin: 0,
        tarif_potongan_izin: 120000,
        total_potongan_izin: 0,
        hari_mangkir: 0,
        tarif_potongan_mangkir: 180000,
        total_potongan_mangkir: 0,
        potongan_lainnya: 0,
        total_penerimaan: 3500000,
        total_potongan: 0,
        total_gaji_bersih: 3500000,
        metode_pembayaran: "Transfer Bank",
        status: "Draft",
        created_at: "2026-11-28T00:00:00Z",
        updated_at: "2026-11-28T00:00:00Z",
      },
    ];

    const slips = filterPayslipsForRange(entries, {
      fromMonth: "2026-10",
      toMonth: "2026-11",
      selectedEmployeeIds: ["emp-1", "emp-2"],
      includeDraft: false,
    });
    expect(slips).toHaveLength(2);
    const summaries = buildMultiMonthEmployeeSummaries(slips);
    expect(summaries).toHaveLength(1);
    expect(summaries[0].monthCount).toBe(2);
    expect(summaries[0].totalGajiBersih).toBe(6050000);
  });

  it("Overview analytics separates Gaji Karyawan vs Biaya Operasional Lainnya & computes cashflow", async () => {
    const refDate = new Date("2026-12-15T10:00:00Z");
    const filters = createDefaultOverviewFilters(refDate);

    const inv: FinanceInvoice = {
      id: "inv-1",
      invoice_number: "ZS/STR-SVC/10122026/0001",
      document_category: "struk",
      document_format: "struk_a6",
      invoice_type: "jasa",
      date: "2026-12-10",
      customer_name: "Andi",
      subtotal: 1000000,
      discount_type: "fixed",
      discount_value: 0,
      total_discount: 0,
      total_hpp: 200000,
      grand_total: 1000000,
      payment_method: "QRIS",
      amount_paid: 1000000,
      change_amount: 0,
      status: "paid",
      created_at: "2026-12-10T10:00:00Z",
      updated_at: "2026-12-10T10:00:00Z",
      items: [
        {
          id: "it-1",
          invoice_id: "inv-1",
          product_id: null,
          product_name: "SSD 256GB",
          purchase_price: 200000,
          selling_price: 1000000,
          quantity: 1,
          subtotal: 1000000,
          unit: "pcs",
        },
      ],
    };

    const expList: FinanceExpense[] = [
      {
        id: "e1",
        date: "2026-12-12",
        title: "Gaji Karyawan Periode 2026-12 (1 Staf)",
        category: "Gaji Karyawan",
        amount: 300000,
        source_type: "payroll_sync",
        source_ref_key: "payroll-2026-12",
        created_at: "2026-12-12T00:00:00Z",
        updated_at: "2026-12-12T00:00:00Z",
      },
      {
        id: "e2",
        date: "2026-12-12",
        title: "Listrik PLN",
        category: "Utilitas & Listrik",
        amount: 100000,
        created_at: "2026-12-12T00:00:00Z",
        updated_at: "2026-12-12T00:00:00Z",
      },
    ];

    const analytics = computeFinanceOverviewAnalytics({
      invoices: [inv],
      expenses: expList,
      quotations: [],
      products: [],
      filters,
      referenceDate: refDate,
    });

    expect(analytics.payrollExpenses).toBe(300000);
    expect(analytics.otherOperationalExpenses).toBe(100000);
    expect(analytics.operationalExpenses).toBe(400000);
    expect(analytics.cashflowSummary.cashInTotal).toBe(1000000);
    expect(analytics.cashflowSummary.cashOutTotal).toBe(600000); // HPP 200k + Ops 400k
    expect(analytics.cashflowSummary.netCashFlow).toBe(400000);

    const exportBuf = await buildFinanceOverviewExportBuffer(analytics, filters);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(exportBuf);
    const wsSummary = wb.getWorksheet("Ringkasan_Laba_Bersih")!;
    const texts: string[] = [];
    wsSummary.eachRow((r) => texts.push(String(r.getCell(1).value || "")));
    expect(texts.some((t) => t.includes("Gaji Karyawan"))).toBe(true);
    expect(texts.some((t) => t.includes("Biaya Operasional Lainnya"))).toBe(true);
  });

  it("Enforces RBAC in route, sidebar, and SQL migration for Kelola Gaji & Karyawan", () => {
    const layoutSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/DashboardLayout.tsx"),
      "utf8"
    );
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf8");
    const sqlSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261220100000_add_payroll_and_import_dedup.sql"
      ),
      "utf8"
    );

    expect(layoutSrc).toContain("Kelola Gaji & Karyawan");
    expect(layoutSrc).toContain("/dashboard/finance/payroll");
    expect(appSrc).toContain('/dashboard/finance/payroll');
    expect(appSrc).toContain("<FinanceRoute><FinancePayroll /></FinanceRoute>");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.finance_employees");
    expect(sqlSrc).toContain("CREATE TABLE IF NOT EXISTS public.finance_payroll_entries");
    expect(sqlSrc).toContain("ur.role IN ('owner'::app_role, 'finance'::app_role)");

    const integSql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261220110000_integrate_payroll_with_staff_accounts.sql"
      ),
      "utf8"
    );
    expect(integSql).toContain("ADD COLUMN IF NOT EXISTS user_id UUID");
    expect(integSql).toContain("ADD COLUMN IF NOT EXISTS ikut_penggajian BOOLEAN");
    expect(integSql).toContain("sync_staff_account_to_payroll");
    expect(integSql).toContain("trg_profiles_sync_payroll");
    expect(integSql).toContain("trg_user_roles_sync_payroll");
  });

  it("Auto-integrates approved staff accounts, preserves custom salary rates, and excludes ikut_penggajian=false from Excel dropdowns", async () => {
    const accounts = [
      { id: "uid-owner", full_name: "Pak Bos", email: "owner@zona.id", role: "owner", is_approved: true },
      { id: "uid-tech1", full_name: "Andi Teknisi", email: "andi@zona.id", role: "technician", is_approved: true },
      { id: "uid-pend", full_name: "Calon User", email: "pending@zona.id", role: "pending", is_approved: false },
    ];

    const step1 = mergeStaffAccountsWithEmployees(accounts, []);
    expect(step1.merged).toHaveLength(2);
    const techRow = step1.merged.find((e) => e.user_id === "uid-tech1")!;
    expect(techRow.posisi).toBe("Teknisi");
    expect(isEmployeeSalaryConfigured(techRow)).toBe(false);
    expect(techRow.ikut_penggajian).toBe(true);

    // Finance configures salary for tech1 and excludes Owner from monthly payroll
    const ownerRow = step1.merged.find((e) => e.user_id === "uid-owner")!;
    ownerRow.ikut_penggajian = false;
    ownerRow.salary_configured = true;
    techRow.gaji_pokok = 3200000;
    techRow.salary_configured = true;

    // Staff account updated in UserManagement + new finance account added
    const updatedAccounts = [
      { id: "uid-owner", full_name: "Pak Bos", email: "owner@zona.id", role: "owner", is_approved: true },
      { id: "uid-tech1", full_name: "Andi Senior", email: "andi.new@zona.id", role: "admin", is_approved: true },
      { id: "uid-fin", full_name: "Rina Finance", email: "rina@zona.id", role: "finance", is_approved: true },
    ];

    const step2 = mergeStaffAccountsWithEmployees(updatedAccounts, [ownerRow, techRow]);
    expect(step2.merged).toHaveLength(3);
    const updatedTech = step2.merged.find((e) => e.user_id === "uid-tech1")!;
    expect(updatedTech.nama).toBe("Andi Senior");
    expect(updatedTech.posisi).toBe("Admin");
    expect(updatedTech.gaji_pokok).toBe(3200000); // preserved!
    const keptOwner = step2.merged.find((e) => e.user_id === "uid-owner")!;
    expect(keptOwner.ikut_penggajian).toBe(false); // preserved!

    // Excel template dropdown must exclude Owner (ikut_penggajian = false)
    const tplBuf = await buildRawPayrollTemplateBuffer(step2.merged, {
      referenceDate: new Date("2026-12-10T00:00:00Z"),
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(tplBuf);
    const refWs = wb.getWorksheet("Referensi_Opsi")!;
    const dropdownChoices: string[] = [];
    refWs.getColumn("B").eachCell((cell, rowNum) => {
      if (rowNum > 1 && cell.value) dropdownChoices.push(String(cell.value));
    });
    expect(dropdownChoices.some((c) => c.includes("Pak Bos"))).toBe(false);
    expect(dropdownChoices.some((c) => c.includes("Andi Senior"))).toBe(true);
    expect(dropdownChoices.some((c) => c.includes("Rina Finance"))).toBe(true);
  });

  it("Persists employee & payroll updates strictly in Supabase cloud (zero silent localStorage fallback) & rejects explicitly on RLS error", async () => {
    // 1. Update employee salary and verify another device fetch sees the updated cloud values (NOT localStorage)
    const updatedEmp = await payrollService.updateEmployee("emp-1", {
      gaji_pokok: 4250000,
      tarif_lembur_per_jam: 35000,
    });
    expect(updatedEmp.gaji_pokok).toBe(4250000);
    expect(memStorage.getItem(STORAGE_KEYS.EMPLOYEES)).toBeNull();

    const refetchedFromCloud = await payrollService.getEmployees();
    const emp1OnOtherDevice = refetchedFromCloud.find((e) => e.id === "emp-1")!;
    expect(emp1OnOtherDevice.gaji_pokok).toBe(4250000);
    expect(emp1OnOtherDevice.tarif_lembur_per_jam).toBe(35000);

    // 2. Inject RLS error -> updateEmployee & upsertPayrollEntries MUST reject loudly instead of saving locally
    injectedError = {
      table: "finance_employees",
      error: { code: "42501", message: "permission denied by row-level security policy" },
    };
    await expect(
      payrollService.updateEmployee("emp-1", { gaji_pokok: 9999999 })
    ).rejects.toThrow(/Akses ditolak/i);

    injectedError = null;
    const afterFailedUpdate = await payrollService.getEmployees();
    expect(afterFailedUpdate.find((e) => e.id === "emp-1")!.gaji_pokok).toBe(4250000);

    // 3. Verify cloud-sync SQL migration grants, RPC & Realtime publication
    const cloudSyncSql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261220120000_payroll_cloud_sync_and_rpc.sql"
      ),
      "utf8"
    );
    expect(cloudSyncSql).toContain("sync_and_list_finance_employees");
    expect(cloudSyncSql).toContain("is_finance_or_owner");
    expect(cloudSyncSql).toContain("ALTER PUBLICATION supabase_realtime ADD TABLE");
  });
});
