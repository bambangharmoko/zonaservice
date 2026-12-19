import type ExcelJSType from "exceljs";
import {
  endOfMonth,
  format,
  isValid,
  parseISO,
  startOfMonth,
  startOfYear,
  subDays,
  subMonths,
} from "date-fns";
import type { FinanceExpense, FinanceProduct } from "@/services/financeService";

async function loadExcelJS(): Promise<typeof ExcelJSType> {
  const mod = await import("exceljs");
  const resolved = (mod as unknown as { default?: typeof ExcelJSType }).default;
  return resolved && resolved.Workbook ? resolved : (mod as unknown as typeof ExcelJSType);
}

function toArrayBuffer(raw: ExcelJSType.Buffer): ArrayBuffer {
  if (raw instanceof ArrayBuffer) return raw;
  const view = raw as unknown as Uint8Array;
  const copy = new Uint8Array(view.byteLength);
  copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return copy.buffer;
}

function triggerBufferDownload(buffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function toIsoDateOnly(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  try {
    const parsed = parseISO(trimmed);
    if (isValid(parsed)) {
      return format(parsed, "yyyy-MM-dd");
    }
  } catch {
    // fallback slice below
  }
  const prefix = trimmed.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(prefix) ? prefix : "";
}

function toTimestampMs(raw?: string | null): number {
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function autoFitWorksheetColumns(
  ws: ExcelJSType.Worksheet,
  startRow = 1,
  minWidth = 12,
  maxWidth = 44
): void {
  const colCount = ws.columnCount;
  for (let c = 1; c <= colCount; c++) {
    let longest = minWidth;
    for (let r = startRow; r <= ws.rowCount; r++) {
      const val = ws.getCell(r, c).value;
      if (val === null || val === undefined) continue;
      const text =
        typeof val === "number"
          ? val.toLocaleString("id-ID")
          : val instanceof Date
          ? format(val, "yyyy-MM-dd")
          : String(val);
      if (text.length + 3 > longest) {
        longest = text.length + 3;
      }
    }
    ws.getColumn(c).width = Math.min(maxWidth, Math.max(minWidth, longest));
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// DATE PRESET HELPERS
// ─────────────────────────────────────────────────────────────────────────────

export type InventoryDatePreset = "all" | "today" | "last7days" | "thisMonth" | "custom";
export type ExpenseDatePreset =
  | "all"
  | "today"
  | "last7days"
  | "thisMonth"
  | "lastMonth"
  | "thisYear"
  | "custom";

export function resolveDateRangeForPreset(
  preset: InventoryDatePreset | ExpenseDatePreset,
  referenceDate = new Date()
): { dateFrom: string; dateTo: string } {
  const todayStr = format(referenceDate, "yyyy-MM-dd");
  switch (preset) {
    case "all":
      return { dateFrom: "", dateTo: "" };
    case "today":
      return { dateFrom: todayStr, dateTo: todayStr };
    case "last7days":
      return {
        dateFrom: format(subDays(referenceDate, 6), "yyyy-MM-dd"),
        dateTo: todayStr,
      };
    case "thisMonth":
      return {
        dateFrom: format(startOfMonth(referenceDate), "yyyy-MM-dd"),
        dateTo: format(endOfMonth(referenceDate), "yyyy-MM-dd"),
      };
    case "lastMonth": {
      const prev = subMonths(referenceDate, 1);
      return {
        dateFrom: format(startOfMonth(prev), "yyyy-MM-dd"),
        dateTo: format(endOfMonth(prev), "yyyy-MM-dd"),
      };
    }
    case "thisYear":
      return {
        dateFrom: format(startOfYear(referenceDate), "yyyy-MM-dd"),
        dateTo: todayStr,
      };
    default:
      return { dateFrom: "", dateTo: "" };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// STOK BARANG — FILTER, SORT, & EXPORT
// ─────────────────────────────────────────────────────────────────────────────

export type InventoryItemTypeFilter = "all" | "physical" | "sparepart" | "retail" | "service";
export type InventoryStockStatusFilter = "all" | "available" | "low" | "out";
export type InventoryPriceBasis = "selling_price" | "purchase_price";
export type InventorySortOption =
  | "newest"
  | "oldest"
  | "stock_asc"
  | "stock_desc"
  | "price_desc"
  | "price_asc"
  | "name_asc"
  | "name_desc";

export interface InventoryFilterState {
  search: string;
  category: string;
  itemType: InventoryItemTypeFilter;
  stockStatus: InventoryStockStatusFilter;
  datePreset: InventoryDatePreset;
  dateFrom: string;
  dateTo: string;
  priceBasis: InventoryPriceBasis;
  minPrice: string;
  maxPrice: string;
  sortBy: InventorySortOption;
}

export const DEFAULT_INVENTORY_FILTERS: InventoryFilterState = {
  search: "",
  category: "Semua",
  itemType: "all",
  stockStatus: "all",
  datePreset: "all",
  dateFrom: "",
  dateTo: "",
  priceBasis: "selling_price",
  minPrice: "",
  maxPrice: "",
  sortBy: "newest",
};

export function isServiceProduct(product: Pick<FinanceProduct, "is_service" | "category">): boolean {
  return Boolean(
    product.is_service || (product.category || "").trim().toLowerCase() === "jasa"
  );
}

export function getInventoryItemTypeLabel(
  product: Pick<FinanceProduct, "is_service" | "category">
): "Jasa" | "Sparepart" | "Produk Penjualan" {
  if (isServiceProduct(product)) return "Jasa";
  if ((product.category || "").trim().toLowerCase() === "sparepart") return "Sparepart";
  return "Produk Penjualan";
}

export function getInventoryStockStatusLabel(
  product: Pick<FinanceProduct, "is_service" | "category" | "stock" | "min_stock">
): "Layanan Jasa" | "Habis" | "Menipis" | "Tersedia" {
  if (isServiceProduct(product)) return "Layanan Jasa";
  if ((product.stock ?? 0) <= 0) return "Habis";
  if ((product.stock ?? 0) <= (product.min_stock ?? 0)) return "Menipis";
  return "Tersedia";
}

export function countActiveInventoryFilters(filters: InventoryFilterState): number {
  let count = 0;
  if (filters.search.trim() !== "") count += 1;
  if (filters.category !== "Semua") count += 1;
  if (filters.itemType !== "all") count += 1;
  if (filters.stockStatus !== "all") count += 1;
  if (filters.dateFrom !== "" || filters.dateTo !== "") count += 1;
  if (filters.minPrice.trim() !== "" || filters.maxPrice.trim() !== "") count += 1;
  return count;
}

export function filterAndSortInventory(
  products: FinanceProduct[],
  filters: InventoryFilterState
): FinanceProduct[] {
  const q = filters.search.trim().toLowerCase();
  const minPriceVal = filters.minPrice.trim() !== "" ? Number(filters.minPrice) : null;
  const maxPriceVal = filters.maxPrice.trim() !== "" ? Number(filters.maxPrice) : null;

  const filtered = products.filter((p) => {
    const isSvc = isServiceProduct(p);

    if (filters.category !== "Semua" && p.category !== filters.category) {
      return false;
    }

    if (filters.itemType !== "all") {
      const typeLabel = getInventoryItemTypeLabel(p);
      if (filters.itemType === "service" && !isSvc) return false;
      if (filters.itemType === "physical" && isSvc) return false;
      if (filters.itemType === "sparepart" && typeLabel !== "Sparepart") return false;
      if (filters.itemType === "retail" && typeLabel !== "Produk Penjualan") return false;
    }

    if (filters.stockStatus !== "all") {
      if (isSvc) return false;
      const statusLabel = getInventoryStockStatusLabel(p);
      if (filters.stockStatus === "available" && statusLabel !== "Tersedia") return false;
      if (filters.stockStatus === "low" && statusLabel !== "Menipis") return false;
      if (filters.stockStatus === "out" && statusLabel !== "Habis") return false;
    }

    if (filters.dateFrom || filters.dateTo) {
      const itemDate = toIsoDateOnly(p.updated_at || p.created_at);
      if (!itemDate) return false;
      if (filters.dateFrom && itemDate < filters.dateFrom) return false;
      if (filters.dateTo && itemDate > filters.dateTo) return false;
    }

    const targetPrice =
      filters.priceBasis === "purchase_price" ? p.purchase_price ?? 0 : p.selling_price ?? 0;
    if (minPriceVal !== null && !Number.isNaN(minPriceVal) && targetPrice < minPriceVal) {
      return false;
    }
    if (maxPriceVal !== null && !Number.isNaN(maxPriceVal) && targetPrice > maxPriceVal) {
      return false;
    }

    if (q) {
      const haystack = [p.name, p.sku, p.category, p.description]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (filters.sortBy) {
      case "newest":
        return (
          toTimestampMs(b.updated_at || b.created_at) -
          toTimestampMs(a.updated_at || a.created_at)
        );
      case "oldest":
        return (
          toTimestampMs(a.updated_at || a.created_at) -
          toTimestampMs(b.updated_at || b.created_at)
        );
      case "stock_asc": {
        const aSvc = isServiceProduct(a) ? 1 : 0;
        const bSvc = isServiceProduct(b) ? 1 : 0;
        if (aSvc !== bSvc) return aSvc - bSvc;
        return (a.stock ?? 0) - (b.stock ?? 0);
      }
      case "stock_desc": {
        const aSvc = isServiceProduct(a) ? 1 : 0;
        const bSvc = isServiceProduct(b) ? 1 : 0;
        if (aSvc !== bSvc) return aSvc - bSvc;
        return (b.stock ?? 0) - (a.stock ?? 0);
      }
      case "price_desc": {
        const pa =
          filters.priceBasis === "purchase_price" ? a.purchase_price ?? 0 : a.selling_price ?? 0;
        const pb =
          filters.priceBasis === "purchase_price" ? b.purchase_price ?? 0 : b.selling_price ?? 0;
        return pb - pa;
      }
      case "price_asc": {
        const pa =
          filters.priceBasis === "purchase_price" ? a.purchase_price ?? 0 : a.selling_price ?? 0;
        const pb =
          filters.priceBasis === "purchase_price" ? b.purchase_price ?? 0 : b.selling_price ?? 0;
        return pa - pb;
      }
      case "name_asc":
        return (a.name || "").localeCompare(b.name || "", "id");
      case "name_desc":
        return (b.name || "").localeCompare(a.name || "", "id");
      default:
        return 0;
    }
  });

  return sorted;
}

export async function buildInventoryExportBuffer(products: FinanceProduct[]): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ZONTRA Finance";
  wb.created = new Date();

  const ws = wb.addWorksheet("Data_Stok", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  const headers = [
    "Kode_SKU",
    "Nama_Barang",
    "Kategori",
    "Tipe_Item",
    "Stok",
    "Satuan",
    "Harga_Beli",
    "Harga_Jual",
    "Stok_Minimum",
    "Status_Stok",
    "Nilai_Aset_Stok",
    "Keterangan",
  ];

  const headerRow = ws.addRow(headers);
  headerRow.height = 25;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF047857" },
    };
    cell.alignment = { vertical: "middle", horizontal: "left" };
    cell.border = {
      top: { style: "thin", color: { argb: "FF065F46" } },
      left: { style: "thin", color: { argb: "FF065F46" } },
      bottom: { style: "medium", color: { argb: "FF064E3B" } },
      right: { style: "thin", color: { argb: "FF065F46" } },
    };
  });

  let totalPhysicalUnits = 0;
  let totalAssetValue = 0;

  for (const p of products) {
    const isSvc = isServiceProduct(p);
    const stockVal = isSvc ? 0 : Math.trunc(Number(p.stock) || 0);
    const buyVal = isSvc ? 0 : Number(p.purchase_price) || 0;
    const sellVal = Number(p.selling_price) || 0;
    const minVal = isSvc ? 0 : Math.trunc(Number(p.min_stock) || 0);
    const assetVal = isSvc ? 0 : stockVal * buyVal;

    if (!isSvc) {
      totalPhysicalUnits += stockVal;
      totalAssetValue += assetVal;
    }

    const row = ws.addRow([
      p.sku || "-",
      p.name,
      p.category,
      getInventoryItemTypeLabel(p),
      stockVal,
      isSvc ? "Jasa" : p.unit || "Pcs",
      buyVal,
      sellVal,
      minVal,
      getInventoryStockStatusLabel(p),
      assetVal,
      p.description || "",
    ]);

    [5, 7, 8, 9, 11].forEach((colIdx) => {
      const c = row.getCell(colIdx);
      c.numFmt = "#,##0";
      c.alignment = { horizontal: "right" };
    });
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { size: 10 };
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
    });
  }

  // Baris Ringkasan Total di bagian bawah
  const summaryRow = ws.addRow([
    "TOTAL RINGKASAN",
    `${products.length} Jenis Item`,
    "",
    "",
    totalPhysicalUnits,
    "Unit Fisik",
    "",
    "",
    "",
    "Total Aset HPP:",
    totalAssetValue,
    "",
  ]);
  summaryRow.height = 24;
  summaryRow.getCell(5).numFmt = "#,##0";
  summaryRow.getCell(5).alignment = { horizontal: "right" };
  summaryRow.getCell(11).numFmt = "#,##0";
  summaryRow.getCell(11).alignment = { horizontal: "right" };
  summaryRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { bold: true, size: 10, color: { argb: "FF064E3B" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFD1FAE5" },
    };
    cell.border = {
      top: { style: "medium", color: { argb: "FF059669" } },
      left: { style: "thin", color: { argb: "FFA7F3D0" } },
      bottom: { style: "medium", color: { argb: "FF059669" } },
      right: { style: "thin", color: { argb: "FFA7F3D0" } },
    };
  });

  autoFitWorksheetColumns(ws, 1);

  const rawBuffer = await wb.xlsx.writeBuffer();
  return toArrayBuffer(rawBuffer);
}

export async function exportInventoryToExcel(
  products: FinanceProduct[],
  exportDate = new Date()
): Promise<string> {
  const buffer = await buildInventoryExportBuffer(products);
  const dateSuffix = format(exportDate, "yyyy-MM-dd");
  const filename = `Export_Stok_Barang_ZONTRA_${dateSuffix}.xlsx`;
  triggerBufferDownload(buffer, filename);
  return filename;
}

// ─────────────────────────────────────────────────────────────────────────────
// PENGELUARAN — FILTER, SORT, & EXPORT
// ─────────────────────────────────────────────────────────────────────────────

export type ExpenseSortOption = "newest" | "oldest" | "amount_desc" | "amount_asc";

export interface ExpenseFilterState {
  search: string;
  category: string;
  paymentMethod: string;
  datePreset: ExpenseDatePreset;
  dateFrom: string;
  dateTo: string;
  minAmount: string;
  maxAmount: string;
  sortBy: ExpenseSortOption;
}

export const DEFAULT_EXPENSE_FILTERS: ExpenseFilterState = {
  search: "",
  category: "Semua",
  paymentMethod: "Semua",
  datePreset: "all",
  dateFrom: "",
  dateTo: "",
  minAmount: "",
  maxAmount: "",
  sortBy: "newest",
};

export function extractExpensePaymentMethod(
  expense: Pick<FinanceExpense, "notes">
): "Tunai" | "Transfer Bank" | "QRIS" | "-" {
  const raw = (expense.notes || "").trim();
  if (!raw) return "-";

  const bracketMatch = /^\[([^\]]+)\]/i.exec(raw);
  if (bracketMatch) {
    const tag = bracketMatch[1].trim().toLowerCase();
    if (tag === "tunai" || tag === "cash") return "Tunai";
    if (tag.includes("transfer")) return "Transfer Bank";
    if (tag === "qris") return "QRIS";
  }

  const lower = raw.toLowerCase();
  if (/\bqris\b/i.test(lower)) return "QRIS";
  if (/\btransfer(\s+bank)?\b/i.test(lower)) return "Transfer Bank";
  if (/\btunai\b/i.test(lower)) return "Tunai";

  return "-";
}

export function stripExpensePaymentMethodTag(notes?: string | null): string {
  if (!notes) return "";
  return notes.replace(/^\[(?:tunai|cash|transfer(?:\s+bank)?|qris)\]\s*/i, "").trim();
}

export function countActiveExpenseFilters(filters: ExpenseFilterState): number {
  let count = 0;
  if (filters.search.trim() !== "") count += 1;
  if (filters.category !== "Semua") count += 1;
  if (filters.paymentMethod !== "Semua") count += 1;
  if (filters.dateFrom !== "" || filters.dateTo !== "") count += 1;
  if (filters.minAmount.trim() !== "" || filters.maxAmount.trim() !== "") count += 1;
  return count;
}

export function describeExpenseFilters(filters: ExpenseFilterState): string {
  const parts: string[] = [];
  if (filters.dateFrom && filters.dateTo) {
    parts.push(`Periode: ${filters.dateFrom} s/d ${filters.dateTo}`);
  } else if (filters.dateFrom) {
    parts.push(`Periode: Mulai ${filters.dateFrom}`);
  } else if (filters.dateTo) {
    parts.push(`Periode: Sampai ${filters.dateTo}`);
  } else {
    parts.push("Periode: Semua Waktu");
  }

  parts.push(`Kategori: ${filters.category}`);
  parts.push(`Metode: ${filters.paymentMethod}`);

  if (filters.minAmount.trim() || filters.maxAmount.trim()) {
    parts.push(
      `Nominal: ${filters.minAmount.trim() || "0"} - ${filters.maxAmount.trim() || "Tak Terbatas"}`
    );
  }
  if (filters.search.trim()) {
    parts.push(`Pencarian: "${filters.search.trim()}"`);
  }

  const sortLabels: Record<ExpenseSortOption, string> = {
    newest: "Terbaru",
    oldest: "Terlama",
    amount_desc: "Nominal Tertinggi",
    amount_asc: "Nominal Terendah",
  };
  parts.push(`Urutan: ${sortLabels[filters.sortBy]}`);
  return parts.join(" | ");
}

export function filterAndSortExpenses(
  expenses: FinanceExpense[],
  filters: ExpenseFilterState
): FinanceExpense[] {
  const q = filters.search.trim().toLowerCase();
  const minVal = filters.minAmount.trim() !== "" ? Number(filters.minAmount) : null;
  const maxVal = filters.maxAmount.trim() !== "" ? Number(filters.maxAmount) : null;

  const filtered = expenses.filter((exp) => {
    if (filters.category !== "Semua" && exp.category !== filters.category) {
      return false;
    }

    const method = extractExpensePaymentMethod(exp);
    if (filters.paymentMethod !== "Semua") {
      if (filters.paymentMethod === "Belum Ditentukan") {
        if (method !== "-") return false;
      } else if (method !== filters.paymentMethod) {
        return false;
      }
    }

    if (filters.dateFrom || filters.dateTo) {
      const txDate = toIsoDateOnly(exp.date || exp.created_at);
      if (!txDate) return false;
      if (filters.dateFrom && txDate < filters.dateFrom) return false;
      if (filters.dateTo && txDate > filters.dateTo) return false;
    }

    const amt = Number(exp.amount) || 0;
    if (minVal !== null && !Number.isNaN(minVal) && amt < minVal) return false;
    if (maxVal !== null && !Number.isNaN(maxVal) && amt > maxVal) return false;

    if (q) {
      const haystack = [exp.title, exp.notes, exp.category, method !== "-" ? method : ""]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (filters.sortBy) {
      case "newest": {
        const da = toIsoDateOnly(a.date || a.created_at);
        const db = toIsoDateOnly(b.date || b.created_at);
        if (da !== db) return db.localeCompare(da);
        return toTimestampMs(b.created_at) - toTimestampMs(a.created_at);
      }
      case "oldest": {
        const da = toIsoDateOnly(a.date || a.created_at);
        const db = toIsoDateOnly(b.date || b.created_at);
        if (da !== db) return da.localeCompare(db);
        return toTimestampMs(a.created_at) - toTimestampMs(b.created_at);
      }
      case "amount_desc":
        return (Number(b.amount) || 0) - (Number(a.amount) || 0);
      case "amount_asc":
        return (Number(a.amount) || 0) - (Number(b.amount) || 0);
      default:
        return 0;
    }
  });

  return sorted;
}

export async function buildExpenseExportBuffer(
  expenses: FinanceExpense[],
  filters: ExpenseFilterState = DEFAULT_EXPENSE_FILTERS
): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ZONTRA Finance";
  wb.created = new Date();

  const ws = wb.addWorksheet("Data_Pengeluaran", {
    views: [{ state: "frozen", ySplit: 4 }],
  });

  // Baris informasi periode/filter di bagian atas sheet
  const titleRow = ws.addRow(["LAPORAN PENGELUARAN OPERASIONAL — ZONTRA (ZONA SERVICE BALIKPAPAN)"]);
  titleRow.font = { bold: true, size: 12, color: { argb: "FF064E3B" } };

  const filterInfoRow = ws.addRow([describeExpenseFilters(filters)]);
  filterInfoRow.font = { italic: true, size: 10, color: { argb: "FF475569" } };

  ws.addRow([]);

  const headers = [
    "Tanggal",
    "Kategori_Pengeluaran",
    "Deskripsi_Pengeluaran",
    "Nominal",
    "Metode_Pembayaran",
    "Catatan",
  ];

  const headerRow = ws.addRow(headers);
  headerRow.height = 25;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF047857" },
    };
    cell.alignment = { vertical: "middle", horizontal: "left" };
    cell.border = {
      top: { style: "thin", color: { argb: "FF065F46" } },
      left: { style: "thin", color: { argb: "FF065F46" } },
      bottom: { style: "medium", color: { argb: "FF064E3B" } },
      right: { style: "thin", color: { argb: "FF065F46" } },
    };
  });

  let totalAmount = 0;

  for (const exp of expenses) {
    const isoDate = toIsoDateOnly(exp.date || exp.created_at) || "-";
    const amountVal = Number(exp.amount) || 0;
    totalAmount += amountVal;

    const method = extractExpensePaymentMethod(exp);
    const cleanNotes = stripExpensePaymentMethodTag(exp.notes);

    const row = ws.addRow([
      isoDate,
      exp.category,
      exp.title,
      amountVal,
      method,
      cleanNotes,
    ]);

    const amtCell = row.getCell(4);
    amtCell.numFmt = "#,##0";
    amtCell.alignment = { horizontal: "right" };

    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { size: 10 };
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
    });
  }

  // Baris Total Pengeluaran di paling bawah
  const totalRow = ws.addRow([
    "TOTAL PENGELUARAN",
    "",
    `${expenses.length} Transaksi`,
    totalAmount,
    "",
    "",
  ]);
  totalRow.height = 24;
  totalRow.getCell(4).numFmt = "#,##0";
  totalRow.getCell(4).alignment = { horizontal: "right" };
  totalRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { bold: true, size: 10, color: { argb: "FF881337" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFFE4E6" },
    };
    cell.border = {
      top: { style: "medium", color: { argb: "FFE11D48" } },
      left: { style: "thin", color: { argb: "FFFECDD3" } },
      bottom: { style: "medium", color: { argb: "FFE11D48" } },
      right: { style: "thin", color: { argb: "FFFECDD3" } },
    };
  });

  autoFitWorksheetColumns(ws, 4);

  const rawBuffer = await wb.xlsx.writeBuffer();
  return toArrayBuffer(rawBuffer);
}

export async function exportExpensesToExcel(
  expenses: FinanceExpense[],
  filters: ExpenseFilterState = DEFAULT_EXPENSE_FILTERS,
  exportDate = new Date()
): Promise<string> {
  const buffer = await buildExpenseExportBuffer(expenses, filters);
  const dateSuffix = format(exportDate, "yyyy-MM-dd");
  const filename = `Export_Pengeluaran_ZONTRA_${dateSuffix}.xlsx`;
  triggerBufferDownload(buffer, filename);
  return filename;
}
