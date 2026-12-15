import * as XLSX from "xlsx";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_METHODS,
  FinanceExpense,
  FinanceProduct,
  STANDARD_INVENTORY_CATEGORIES,
  STANDARD_UNIT_OPTIONS,
} from "@/services/financeService";

export interface ExcelValidationRow<T> {
  rowNumber: number;
  rawPreview: Record<string, string | number>;
  parsed: T | null;
  errors: string[];
  isValid: boolean;
}

export interface ExcelParseResult<T> {
  sheetName: string;
  totalRows: number;
  validCount: number;
  errorCount: number;
  rows: ExcelValidationRow<T>[];
  validItems: T[];
  totalAmount?: number;
}

export type InventoryImportPayload = Omit<FinanceProduct, "id" | "created_at" | "updated_at">;
export type ExpenseImportPayload = Omit<FinanceExpense, "id" | "created_at" | "updated_at">;

const INVENTORY_HEADERS = [
  "Kode_SKU",
  "Nama_Barang",
  "Kategori",
  "Tipe_Item",
  "Stok_Awal",
  "Satuan",
  "Harga_Beli",
  "Harga_Jual",
  "Stok_Minimum",
  "Keterangan",
] as const;

const EXPENSE_HEADERS = [
  "Tanggal",
  "Kategori_Pengeluaran",
  "Deskripsi_Pengeluaran",
  "Nominal",
  "Metode_Pembayaran",
  "Catatan",
] as const;

const PHYSICAL_ITEM_TYPES = new Set([
  "barang",
  "produk",
  "produk penjualan",
  "sparepart",
  "fisik",
]);

const SERVICE_ITEM_TYPES = new Set(["jasa", "layanan", "service"]);

function normalizeHeaderKey(header: unknown): string {
  return String(header ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
}

function cellToTrimmedString(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function isRowEmpty(values: unknown[]): boolean {
  return values.every((v) => v === null || v === undefined || String(v).trim() === "");
}

/**
 * Memastikan input angka bersih (tanpa 'Rp', pemisah ribuan titik/koma, atau negatif)
 * sehingga format salah langsung tertolak pada pratinjau tanpa salah konversi nilai.
 */
export function parseStrictNonNegativeNumber(
  raw: unknown,
  label: string,
  options: { integerOnly?: boolean; allowEmptyDefault?: number; strictlyPositive?: boolean } = {}
): { value: number | null; error: string | null } {
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    if (options.allowEmptyDefault !== undefined) {
      return { value: options.allowEmptyDefault, error: null };
    }
    return { value: null, error: `${label} wajib diisi` };
  }

  let parsedNum: number;

  if (typeof raw === "number") {
    parsedNum = raw;
  } else {
    const str = String(raw).trim();
    if (/rp|idr|[a-z]/i.test(str) || /[,]/g.test(str) || /^\d{1,3}(\.\d{3})+$/.test(str)) {
      return {
        value: null,
        error: `${label} harus angka murni tanpa 'Rp', titik ribuan, koma, atau huruf`,
      };
    }
    if (!/^-?\d+(\.\d+)?$/.test(str)) {
      return { value: null, error: `${label} harus berupa angka valid` };
    }
    parsedNum = Number(str);
  }

  if (!Number.isFinite(parsedNum)) {
    return { value: null, error: `${label} bukan angka valid` };
  }
  if (parsedNum < 0) {
    return { value: null, error: `${label} tidak boleh bernilai negatif` };
  }
  if (options.strictlyPositive && parsedNum <= 0) {
    return { value: null, error: `${label} harus lebih dari 0` };
  }
  if (options.integerOnly && !Number.isInteger(parsedNum)) {
    return { value: null, error: `${label} harus berupa bilangan bulat` };
  }

  return { value: parsedNum, error: null };
}

/**
 * Mem-parse tanggal dari Excel serial number, JS Date, atau string strict YYYY-MM-DD.
 */
export function parseStrictIsoDate(raw: unknown): { value: string | null; error: string | null } {
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return { value: null, error: "Tanggal wajib diisi (format YYYY-MM-DD)" };
  }

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      return { value: null, error: "Tanggal tidak valid" };
    }
    const yyyy = raw.getFullYear();
    const mm = String(raw.getMonth() + 1).padStart(2, "0");
    const dd = String(raw.getDate()).padStart(2, "0");
    return { value: `${yyyy}-${mm}-${dd}`, error: null };
  }

  if (typeof raw === "number") {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (!parsed || !parsed.y || !parsed.m || !parsed.d) {
      return { value: null, error: "Format tanggal Excel tidak valid" };
    }
    const yyyy = String(parsed.y).padStart(4, "0");
    const mm = String(parsed.m).padStart(2, "0");
    const dd = String(parsed.d).padStart(2, "0");
    return { value: `${yyyy}-${mm}-${dd}`, error: null };
  }

  const str = String(raw).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!match) {
    return { value: null, error: `Format tanggal "${str}" keliru (wajib YYYY-MM-DD)` };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() + 1 !== month ||
    candidate.getUTCDate() !== day
  ) {
    return { value: null, error: `Tanggal kalender "${str}" tidak valid` };
  }

  return { value: str, error: null };
}

function readSheetRows(
  buffer: ArrayBuffer,
  preferredSheetNames: string[]
): { sheetName: string; headerMap: Map<string, number>; dataRows: Array<{ rowNumber: number; cells: unknown[] }> } {
  const workbook = XLSX.read(buffer, { type: "array" });
  if (!workbook.SheetNames.length) {
    throw new Error("File Excel tidak memiliki sheet yang dapat dibaca.");
  }

  const targetSheetName =
    workbook.SheetNames.find((name) =>
      preferredSheetNames.some((pref) => name.trim().toLowerCase() === pref.toLowerCase())
    ) || workbook.SheetNames[0];

  const sheet = workbook.Sheets[targetSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: "",
  });

  if (!matrix.length) {
    throw new Error(`Sheet "${targetSheetName}" kosong.`);
  }

  const headerRow = matrix[0] || [];
  const headerMap = new Map<string, number>();
  headerRow.forEach((cell, idx) => {
    const key = normalizeHeaderKey(cell);
    if (key && !headerMap.has(key)) {
      headerMap.set(key, idx);
    }
  });

  const dataRows: Array<{ rowNumber: number; cells: unknown[] }> = [];
  for (let i = 1; i < matrix.length; i++) {
    const rowCells = matrix[i] || [];
    if (isRowEmpty(rowCells)) continue;
    dataRows.push({
      rowNumber: i + 1,
      cells: rowCells,
    });
  }

  return { sheetName: targetSheetName, headerMap, dataRows };
}

function pickCell(cells: unknown[], headerMap: Map<string, number>, aliases: string[]): unknown {
  for (const alias of aliases) {
    const idx = headerMap.get(alias);
    if (idx !== undefined) {
      return cells[idx];
    }
  }
  return "";
}

function triggerWorkbookDownload(workbook: XLSX.WorkBook, filename: string): void {
  const wbout = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  const blob = new Blob([wbout], {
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

// ─────────────────────────────────────────────────────────────────────────────
// STOK BARANG (INVENTORY)
// ─────────────────────────────────────────────────────────────────────────────

export function buildInventoryTemplateWorkbook(): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const dataRows = [
    [...INVENTORY_HEADERS],
    ["", "SSD NVMe 512GB Kingston", "Sparepart", "Barang", 10, "Pcs", 450000, 650000, 2, "Garansi distributor 1 tahun"],
    ["", "Jasa Instalasi Windows & Driver", "Jasa", "Jasa", 0, "Jasa", 0, 150000, 0, "Sudah termasuk optimasi dasar"],
  ];

  const wsData = XLSX.utils.aoa_to_sheet(dataRows);
  wsData["!cols"] = [
    { wch: 15 },
    { wch: 32 },
    { wch: 20 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 15 },
    { wch: 15 },
    { wch: 14 },
    { wch: 34 },
  ];
  XLSX.utils.book_append_sheet(wb, wsData, "Data_Stok");

  const guideRows = [
    ["Kolom", "Wajib / Opsional", "Aturan Pengisian & Nilai Sah di Database", "Contoh Valid"],
    ["Kode_SKU", "Opsional", "Kosongkan agar sistem generate otomatis sesuai prefix kategori (SRP-xxxx, JSA-xxxx, LCS-xxxx, AKS-xxxx, BHP-xxxx). Jika diisi manual, harus unik.", "SRP-0099"],
    ["Nama_Barang", "Wajib", "Nama barang atau layanan jasa yang unik (tidak boleh sama dengan barang yang sudah ada).", "SSD NVMe 512GB Kingston"],
    ["Kategori", "Wajib", "Nilai standar: Sparepart | Jasa | Licensi | Aksesoris | Barang Habis Pakai (case-insensitive). Kategori kustom yang sudah terdaftar di Master Stok juga diterima.", "Sparepart"],
    ["Tipe_Item", "Opsional / Direkomendasikan", "Nilai sah: Barang | Produk | Produk Penjualan | Jasa. Jika kosong, otomatis dianggap Jasa bila Kategori = Jasa, selainnya Barang.", "Barang"],
    ["Stok_Awal", "Wajib (Barang)", "Bilangan bulat >= 0. Untuk Tipe_Item = Jasa wajib 0 / kosong.", "10"],
    ["Satuan", "Opsional", "Nilai standar: Pcs | Unit | Box | Lisensi | Set | Pack | Jasa. Default: Pcs (atau Lisensi/Jasa).", "Pcs"],
    ["Harga_Beli", "Opsional (Barang)", "Angka murni >= 0 TANPA titik ribuan, koma, atau huruf 'Rp'. Untuk Jasa diisi 0.", "450000"],
    ["Harga_Jual", "Wajib", "Angka murni >= 0 TANPA titik ribuan, koma, atau huruf 'Rp'. (Menjadi Tarif Jasa untuk item Jasa).", "650000"],
    ["Stok_Minimum", "Opsional (Barang)", "Bilangan bulat >= 0 sebagai batas peringatan stok menipis. Default: 2 (untuk Jasa diisi 0).", "2"],
    ["Keterangan", "Opsional", "Catatan tambahan produk atau layanan.", "Garansi 1 tahun"],
  ];

  const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
  wsGuide["!cols"] = [{ wch: 18 }, { wch: 22 }, { wch: 76 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, "Panduan_Pengisian");

  return wb;
}

export function downloadInventoryExcelTemplate(): void {
  const wb = buildInventoryTemplateWorkbook();
  triggerWorkbookDownload(wb, "Template_Import_Stok_Barang_ZONTRA.xlsx");
}

function resolveCanonicalInventoryCategory(
  rawCategory: string,
  existingProducts: FinanceProduct[]
): string | null {
  const lower = rawCategory.trim().toLowerCase();
  if (!lower) return null;
  if (lower === "lisensi" || lower === "licensi") return "Licensi";

  const standardMatch = STANDARD_INVENTORY_CATEGORIES.filter((c) => c !== "Lainnya").find(
    (c) => c.toLowerCase() === lower
  );
  if (standardMatch) return standardMatch;

  const existingCustom = existingProducts.find(
    (p) => (p.category || "").trim().toLowerCase() === lower
  );
  if (existingCustom) return existingCustom.category.trim();

  return null;
}

export function parseAndValidateInventoryExcel(
  buffer: ArrayBuffer,
  existingProducts: FinanceProduct[]
): ExcelParseResult<InventoryImportPayload> {
  const { sheetName, headerMap, dataRows } = readSheetRows(buffer, ["Data_Stok"]);

  const hasNameCol = headerMap.has("nama_barang") || headerMap.has("nama");
  const hasCatCol = headerMap.has("kategori");
  const hasSellCol = headerMap.has("harga_jual");
  if (!hasNameCol || !hasCatCol || !hasSellCol) {
    throw new Error(
      "Format header Excel Stok Barang tidak sesuai template resmi. Pastikan terdapat kolom Nama_Barang, Kategori, dan Harga_Jual."
    );
  }

  const existingSkus = new Set(
    existingProducts.map((p) => (p.sku || "").trim().toLowerCase()).filter(Boolean)
  );
  const existingNames = new Set(
    existingProducts.map((p) => (p.name || "").trim().toLowerCase()).filter(Boolean)
  );

  const fileSkus = new Map<string, number>();
  const fileNames = new Map<string, number>();

  const rows: ExcelValidationRow<InventoryImportPayload>[] = [];
  const validItems: InventoryImportPayload[] = [];

  for (const { rowNumber, cells } of dataRows) {
    const rawSku = cellToTrimmedString(pickCell(cells, headerMap, ["kode_sku", "sku", "kode"]));
    const rawName = cellToTrimmedString(pickCell(cells, headerMap, ["nama_barang", "nama"]));
    const rawCategory = cellToTrimmedString(pickCell(cells, headerMap, ["kategori"]));
    const rawType = cellToTrimmedString(pickCell(cells, headerMap, ["tipe_item", "tipe"]));
    const rawStock = pickCell(cells, headerMap, ["stok_awal", "stok"]);
    const rawUnit = cellToTrimmedString(pickCell(cells, headerMap, ["satuan"]));
    const rawPurchasePrice = pickCell(cells, headerMap, ["harga_beli", "hpp", "harga_modal"]);
    const rawSellingPrice = pickCell(cells, headerMap, ["harga_jual", "tarif"]);
    const rawMinStock = pickCell(cells, headerMap, ["stok_minimum", "min_stock", "stok_min"]);
    const rawNotes = cellToTrimmedString(pickCell(cells, headerMap, ["keterangan", "deskripsi"]));

    const errors: string[] = [];

    if (!rawName) {
      errors.push("Nama_Barang wajib diisi");
    } else {
      const normName = rawName.toLowerCase();
      if (existingNames.has(normName)) {
        errors.push(`Nama barang "${rawName}" sudah terdaftar di Master Stok`);
      } else if (fileNames.has(normName)) {
        errors.push(`Nama barang duplikat dengan baris ${fileNames.get(normName)}`);
      }
    }

    if (rawSku) {
      const normSku = rawSku.toLowerCase();
      if (existingSkus.has(normSku)) {
        errors.push(`Kode_SKU "${rawSku}" sudah terdaftar di database`);
      } else if (fileSkus.has(normSku)) {
        errors.push(`Kode_SKU "${rawSku}" duplikat dengan baris ${fileSkus.get(normSku)}`);
      }
    }

    const canonicalCategory = resolveCanonicalInventoryCategory(rawCategory, existingProducts);
    if (!rawCategory) {
      errors.push("Kategori wajib diisi");
    } else if (!canonicalCategory) {
      errors.push(
        `Kategori "${rawCategory}" tidak sesuai (gunakan: Sparepart, Jasa, Licensi, Aksesoris, Barang Habis Pakai)`
      );
    }

    const lowerType = rawType.toLowerCase();
    let isService = canonicalCategory === "Jasa";
    if (rawType) {
      if (SERVICE_ITEM_TYPES.has(lowerType)) {
        isService = true;
        if (canonicalCategory && canonicalCategory !== "Jasa") {
          errors.push(`Tipe_Item "Jasa" harus menggunakan Kategori "Jasa"`);
        }
      } else if (PHYSICAL_ITEM_TYPES.has(lowerType)) {
        isService = false;
        if (canonicalCategory === "Jasa") {
          errors.push(`Kategori "Jasa" tidak boleh bertipe "${rawType}"`);
        }
      } else {
        errors.push(`Tipe_Item "${rawType}" tidak valid (gunakan: Barang, Produk Penjualan, atau Jasa)`);
      }
    }

    const sellRes = parseStrictNonNegativeNumber(rawSellingPrice, "Harga_Jual");
    if (sellRes.error) errors.push(sellRes.error);

    const buyRes = parseStrictNonNegativeNumber(rawPurchasePrice, "Harga_Beli", {
      allowEmptyDefault: 0,
    });
    if (buyRes.error) errors.push(buyRes.error);

    const stockRes = parseStrictNonNegativeNumber(rawStock, "Stok_Awal", {
      integerOnly: true,
      allowEmptyDefault: 0,
    });
    if (stockRes.error) errors.push(stockRes.error);
    if (isService && (stockRes.value ?? 0) > 0) {
      errors.push("Item bertipe Jasa tidak memiliki stok fisik (Stok_Awal harus 0)");
    }

    const minStockRes = parseStrictNonNegativeNumber(rawMinStock, "Stok_Minimum", {
      integerOnly: true,
      allowEmptyDefault: isService ? 0 : 2,
    });
    if (minStockRes.error) errors.push(minStockRes.error);

    let resolvedUnit = isService ? "Jasa" : rawUnit || (canonicalCategory === "Licensi" ? "Lisensi" : "Pcs");
    if (!isService && rawUnit) {
      const matchedUnit = STANDARD_UNIT_OPTIONS.find(
        (u) => u.toLowerCase() === rawUnit.toLowerCase()
      );
      if (matchedUnit) resolvedUnit = matchedUnit;
    }

    const isValid = errors.length === 0 && canonicalCategory !== null && sellRes.value !== null;
    const parsed: InventoryImportPayload | null = isValid
      ? {
          sku: rawSku || null,
          name: rawName,
          category: canonicalCategory!,
          purchase_price: isService ? 0 : buyRes.value ?? 0,
          selling_price: sellRes.value!,
          stock: isService ? 0 : stockRes.value ?? 0,
          min_stock: isService ? 0 : minStockRes.value ?? 2,
          unit: resolvedUnit,
          is_service: isService,
          description: rawNotes || null,
        }
      : null;

    if (rawName && !fileNames.has(rawName.toLowerCase())) {
      fileNames.set(rawName.toLowerCase(), rowNumber);
    }
    if (rawSku && !fileSkus.has(rawSku.toLowerCase())) {
      fileSkus.set(rawSku.toLowerCase(), rowNumber);
    }

    if (parsed) {
      validItems.push(parsed);
    }

    rows.push({
      rowNumber,
      rawPreview: {
        sku: rawSku || "(Auto)",
        name: rawName || "-",
        category: canonicalCategory || rawCategory || "-",
        type: isService ? "Jasa" : rawType || "Barang",
        stock: stockRes.value ?? cellToTrimmedString(rawStock),
        unit: resolvedUnit,
        purchase_price: buyRes.value ?? cellToTrimmedString(rawPurchasePrice),
        selling_price: sellRes.value ?? cellToTrimmedString(rawSellingPrice),
      },
      parsed,
      errors,
      isValid,
    });
  }

  return {
    sheetName,
    totalRows: rows.length,
    validCount: validItems.length,
    errorCount: rows.length - validItems.length,
    rows,
    validItems,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// PENGELUARAN (EXPENSES)
// ─────────────────────────────────────────────────────────────────────────────

export function buildExpenseTemplateWorkbook(referenceDate = new Date()): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const yyyy = referenceDate.getFullYear();
  const mm = String(referenceDate.getMonth() + 1).padStart(2, "0");
  const dd = String(referenceDate.getDate()).padStart(2, "0");
  const todayIso = `${yyyy}-${mm}-${dd}`;

  const dataRows = [
    [...EXPENSE_HEADERS],
    [todayIso, "Utilitas & Listrik", "Tagihan Listrik PLN Toko Bulan Ini", 850000, "Transfer Bank", "No. Ref TRF-202612"],
    [todayIso, "Kebersihan & Konsumsi", "Air Galon & Perlengkapan Kebersihan", 75000, "Tunai", "Kasir depan"],
  ];

  const wsData = XLSX.utils.aoa_to_sheet(dataRows);
  wsData["!cols"] = [
    { wch: 14 },
    { wch: 26 },
    { wch: 38 },
    { wch: 16 },
    { wch: 20 },
    { wch: 32 },
  ];
  XLSX.utils.book_append_sheet(wb, wsData, "Data_Pengeluaran");

  const guideRows = [
    ["Kolom", "Wajib / Opsional", "Aturan Pengisian & Nilai Sah di Database", "Contoh Valid"],
    ["Tanggal", "Wajib", "Format wajib YYYY-MM-DD (atau tipe Date di Excel).", todayIso],
    [
      "Kategori_Pengeluaran",
      "Wajib",
      `Cocokkan dengan daftar kategori sistem (case-insensitive): ${EXPENSE_CATEGORIES.join(" | ")}`,
      "Utilitas & Listrik",
    ],
    ["Deskripsi_Pengeluaran", "Wajib", "Nama / deskripsi singkat biaya pengeluaran.", "Tagihan Listrik PLN"],
    ["Nominal", "Wajib", "Angka murni > 0 TANPA titik ribuan, koma, atau huruf 'Rp'.", "850000"],
    [
      "Metode_Pembayaran",
      "Opsional",
      `Nilai sah (case-insensitive): ${EXPENSE_PAYMENT_METHODS.join(" | ")} | Transfer. Jika diisi, dicatat di ringkasan Catatan sistem.`,
      "Transfer Bank",
    ],
    ["Catatan", "Opsional", "Nomor resi, referensi transfer, atau nama penerima.", "No. Ref TRF-202612"],
  ];

  const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
  wsGuide["!cols"] = [{ wch: 22 }, { wch: 18 }, { wch: 80 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, "Panduan_Pengisian");

  return wb;
}

export function downloadExpenseExcelTemplate(): void {
  const wb = buildExpenseTemplateWorkbook();
  triggerWorkbookDownload(wb, "Template_Import_Pengeluaran_ZONTRA.xlsx");
}

function resolveCanonicalExpenseCategory(raw: string): string | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  const match = EXPENSE_CATEGORIES.find((cat) => cat.toLowerCase() === lower);
  return match || null;
}

function resolveCanonicalPaymentMethod(raw: string): string | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if (lower === "transfer" || lower === "transfer bank" || lower === "bank transfer") {
    return "Transfer Bank";
  }
  const match = EXPENSE_PAYMENT_METHODS.find((m) => m.toLowerCase() === lower);
  return match || null;
}

export function parseAndValidateExpenseExcel(buffer: ArrayBuffer): ExcelParseResult<ExpenseImportPayload> {
  const { sheetName, headerMap, dataRows } = readSheetRows(buffer, ["Data_Pengeluaran"]);

  const hasDateCol = headerMap.has("tanggal");
  const hasCatCol = headerMap.has("kategori_pengeluaran") || headerMap.has("kategori");
  const hasDescCol =
    headerMap.has("deskripsi_pengeluaran") ||
    headerMap.has("deskripsi") ||
    headerMap.has("nama_pengeluaran");
  const hasAmountCol = headerMap.has("nominal") || headerMap.has("jumlah");

  if (!hasDateCol || !hasCatCol || !hasDescCol || !hasAmountCol) {
    throw new Error(
      "Format header Excel Pengeluaran tidak sesuai template resmi. Pastikan terdapat kolom Tanggal, Kategori_Pengeluaran, Deskripsi_Pengeluaran, dan Nominal."
    );
  }

  const rows: ExcelValidationRow<ExpenseImportPayload>[] = [];
  const validItems: ExpenseImportPayload[] = [];
  let totalAmount = 0;

  for (const { rowNumber, cells } of dataRows) {
    const rawDate = pickCell(cells, headerMap, ["tanggal"]);
    const rawCategory = cellToTrimmedString(pickCell(cells, headerMap, ["kategori_pengeluaran", "kategori"]));
    const rawDesc = cellToTrimmedString(
      pickCell(cells, headerMap, ["deskripsi_pengeluaran", "deskripsi", "nama_pengeluaran"])
    );
    const rawNominal = pickCell(cells, headerMap, ["nominal", "jumlah"]);
    const rawMethod = cellToTrimmedString(pickCell(cells, headerMap, ["metode_pembayaran", "metode"]));
    const rawNotes = cellToTrimmedString(pickCell(cells, headerMap, ["catatan", "keterangan"]));

    const errors: string[] = [];

    const dateRes = parseStrictIsoDate(rawDate);
    if (dateRes.error) errors.push(dateRes.error);

    const canonicalCat = resolveCanonicalExpenseCategory(rawCategory);
    if (!rawCategory) {
      errors.push("Kategori_Pengeluaran wajib diisi");
    } else if (!canonicalCat) {
      errors.push(`Kategori "${rawCategory}" tidak dikenali sistem`);
    }

    if (!rawDesc) {
      errors.push("Deskripsi_Pengeluaran wajib diisi");
    }

    const nominalRes = parseStrictNonNegativeNumber(rawNominal, "Nominal", {
      strictlyPositive: true,
    });
    if (nominalRes.error) errors.push(nominalRes.error);

    let canonicalMethod: string | null = null;
    if (rawMethod) {
      canonicalMethod = resolveCanonicalPaymentMethod(rawMethod);
      if (!canonicalMethod) {
        errors.push(`Metode_Pembayaran "${rawMethod}" tidak valid (gunakan: Tunai, Transfer Bank, QRIS)`);
      }
    }

    const composedNotes = (() => {
      if (canonicalMethod && rawNotes) {
        return rawNotes.toLowerCase().includes(canonicalMethod.toLowerCase())
          ? rawNotes
          : `[${canonicalMethod}] ${rawNotes}`;
      }
      if (canonicalMethod) return `[${canonicalMethod}]`;
      return rawNotes || null;
    })();

    const isValid =
      errors.length === 0 &&
      dateRes.value !== null &&
      canonicalCat !== null &&
      Boolean(rawDesc) &&
      nominalRes.value !== null;

    const parsed: ExpenseImportPayload | null = isValid
      ? {
          date: dateRes.value!,
          title: rawDesc,
          category: canonicalCat!,
          amount: nominalRes.value!,
          notes: composedNotes,
        }
      : null;

    if (parsed) {
      validItems.push(parsed);
      totalAmount += parsed.amount;
    }

    rows.push({
      rowNumber,
      rawPreview: {
        date: dateRes.value || cellToTrimmedString(rawDate) || "-",
        category: canonicalCat || rawCategory || "-",
        title: rawDesc || "-",
        amount: nominalRes.value ?? cellToTrimmedString(rawNominal),
        payment_method: canonicalMethod || rawMethod || "-",
        notes: composedNotes || "-",
      },
      parsed,
      errors,
      isValid,
    });
  }

  return {
    sheetName,
    totalRows: rows.length,
    validCount: validItems.length,
    errorCount: rows.length - validItems.length,
    rows,
    validItems,
    totalAmount,
  };
}
