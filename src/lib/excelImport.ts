import * as XLSX from "xlsx";
import type ExcelJSType from "exceljs";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_METHODS,
  FinanceExpense,
  FinanceProduct,
  INVENTORY_ITEM_TYPES,
  STANDARD_INVENTORY_CATEGORIES,
  STANDARD_UNIT_OPTIONS,
  generateNextSkuForCategory,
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
  skippedExampleCount: number;
  rows: ExcelValidationRow<T>[];
  validItems: T[];
  totalAmount?: number;
}

export type InventoryImportPayload = Omit<FinanceProduct, "id" | "created_at" | "updated_at">;
export type ExpenseImportPayload = Omit<FinanceExpense, "id" | "created_at" | "updated_at">;

const TEMPLATE_VALIDATION_MAX_ROW = 505; // >= 500 baris input aktif di bawah header & contoh
const IGNORED_SHEET_NAMES = new Set(["panduan_pengisian", "referensi_opsi"]);

const INVENTORY_HEADERS = [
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
] as const;

const EXPENSE_HEADERS = [
  "Tanggal (Wajib)",
  "Kategori_Pengeluaran (Wajib)",
  "Deskripsi_Pengeluaran (Wajib)",
  "Nominal (Wajib)",
  "Metode_Pembayaran (Wajib)",
  "Catatan (Opsional)",
] as const;

const PHYSICAL_ITEM_TYPES = new Set([
  "barang",
  "produk",
  "produk penjualan",
  "sparepart",
  "fisik",
]);

const SERVICE_ITEM_TYPES = new Set(["jasa", "layanan", "service"]);

export async function loadExcelJS(): Promise<typeof ExcelJSType> {
  const mod = await import("exceljs");
  const resolved = (mod as unknown as { default?: typeof ExcelJSType }).default;
  return resolved && resolved.Workbook ? resolved : (mod as unknown as typeof ExcelJSType);
}

/**
 * Menoleransi label tambahan pada header seperti "(Wajib)", "(Opsional)", "(YYYY-MM-DD)", atau tanda "*".
 */
export function normalizeHeaderKey(header: unknown): string {
  return String(header ?? "")
    .trim()
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/\*/g, "")
    .trim()
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/^_+|_+$/g, "");
}

export function cellToTrimmedString(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function isRowEmpty(values: unknown[]): boolean {
  return values.every((v) => v === null || v === undefined || String(v).trim() === "");
}

export function isTemplateExampleMarker(...fields: string[]): boolean {
  return fields.some((val) => {
    const clean = val.trim();
    if (!clean) return false;
    return (
      /^\[contoh\]/i.test(clean) ||
      /^contoh[-_\s]?\d+/i.test(clean) ||
      /contoh baris\s*-\s*hapus/i.test(clean)
    );
  });
}

function mergeUniqueCaseInsensitive(baseList: readonly string[], extras: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...baseList, ...extras]) {
    const trimmed = (item || "").trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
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
    const yyyy = raw.getUTCFullYear();
    const mm = String(raw.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(raw.getUTCDate()).padStart(2, "0");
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

export function readSheetRows(
  buffer: ArrayBuffer | Uint8Array,
  preferredSheetNames: string[]
): { sheetName: string; headerMap: Map<string, number>; dataRows: Array<{ rowNumber: number; cells: unknown[] }> } {
  const bytes =
    buffer instanceof Uint8Array
      ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
      : new Uint8Array(buffer);
  const workbook = XLSX.read(bytes, { type: "array" });
  if (!workbook.SheetNames.length) {
    throw new Error("File Excel tidak memiliki sheet yang dapat dibaca.");
  }

  const targetSheetName =
    workbook.SheetNames.find((name) =>
      preferredSheetNames.some((pref) => name.trim().toLowerCase() === pref.toLowerCase())
    ) ||
    workbook.SheetNames.find(
      (name) => !IGNORED_SHEET_NAMES.has(normalizeHeaderKey(name))
    );

  if (!targetSheetName) {
    throw new Error(
      `Sheet utama tidak ditemukan. Pastikan data berada pada sheet "${preferredSheetNames[0]}".`
    );
  }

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

export function pickCell(cells: unknown[], headerMap: Map<string, number>, aliases: string[]): unknown {
  for (const alias of aliases) {
    const idx = headerMap.get(alias);
    if (idx !== undefined) {
      return cells[idx];
    }
  }
  return "";
}

export function triggerBufferDownload(buffer: ArrayBuffer, filename: string): void {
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

export function styleHeaderRow(row: ExcelJSType.Row, notesByCol: Record<number, string>): void {
  row.height = 26;
  row.eachCell((cell, colNumber) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF047857" }, // Emerald-700 ZONTRA
    };
    cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FF065F46" } },
      left: { style: "thin", color: { argb: "FF065F46" } },
      bottom: { style: "medium", color: { argb: "FF064E3B" } },
      right: { style: "thin", color: { argb: "FF065F46" } },
    };
    if (notesByCol[colNumber]) {
      cell.note = notesByCol[colNumber];
    }
  });
}

export function styleExampleRow(row: ExcelJSType.Row): void {
  row.height = 21;
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFEF9C3" }, // Soft yellow highlight for example rows
    };
    cell.font = { italic: true, color: { argb: "FF713F12" }, size: 10 };
    cell.border = {
      top: { style: "thin", color: { argb: "FFFDE047" } },
      left: { style: "thin", color: { argb: "FFFDE047" } },
      bottom: { style: "thin", color: { argb: "FFFDE047" } },
      right: { style: "thin", color: { argb: "FFFDE047" } },
    };
  });
}

function styleSimpleTableSheet(ws: ExcelJSType.Worksheet, headerBgArgb = "FF1E293B"): void {
  const header = ws.getRow(1);
  header.height = 24;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: headerBgArgb },
    };
    cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
  });

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    row.alignment = { vertical: "top", wrapText: true };
    row.eachCell((cell) => {
      cell.font = { size: 10 };
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
    });
  }
}

function toArrayBuffer(raw: ExcelJSType.Buffer): ArrayBuffer {
  if (raw instanceof ArrayBuffer) return raw;
  const view = raw as unknown as Uint8Array;
  const copy = new Uint8Array(view.byteLength);
  copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return copy.buffer;
}

// ─────────────────────────────────────────────────────────────────────────────
// STOK BARANG (INVENTORY)
// ─────────────────────────────────────────────────────────────────────────────

export async function buildInventoryTemplateBuffer(
  existingProducts: FinanceProduct[] = []
): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ZONTRA Finance";
  wb.created = new Date();

  const baseCategories = STANDARD_INVENTORY_CATEGORIES.filter((c) => c !== "Lainnya");
  const categoryOptions = mergeUniqueCaseInsensitive(
    baseCategories,
    existingProducts.map((p) => p.category)
  );
  const itemTypeOptions = [...INVENTORY_ITEM_TYPES];
  const unitOptions = mergeUniqueCaseInsensitive(
    [...STANDARD_UNIT_OPTIONS, "Jasa"],
    existingProducts.map((p) => p.unit)
  );

  // 1. Sheet Utama: Data_Stok
  const wsData = wb.addWorksheet("Data_Stok", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  wsData.columns = [
    { width: 20 }, // A: Kode_SKU
    { width: 36 }, // B: Nama_Barang
    { width: 24 }, // C: Kategori
    { width: 22 }, // D: Tipe_Item
    { width: 16 }, // E: Stok_Awal
    { width: 16 }, // F: Satuan
    { width: 20 }, // G: Harga_Beli
    { width: 20 }, // H: Harga_Jual
    { width: 20 }, // I: Stok_Minimum
    { width: 38 }, // J: Keterangan
  ];

  const headerRow = wsData.addRow([...INVENTORY_HEADERS]);
  styleHeaderRow(headerRow, {
    1: "Opsional & unik. Kosongkan agar sistem membuat kode SKU berurutan otomatis mulai 0001 sesuai kategori (SRP-0001, AKS-0001, JSA-0001).",
    2: "Wajib diisi. Nama barang atau layanan jasa harus unik.",
    3: "Wajib dipilih dari dropdown Kategori resmi sistem.",
    4: "Wajib dipilih dari dropdown Tipe_Item (Barang, Produk Penjualan, Sparepart, atau Jasa).",
    5: "Wajib bilangan bulat >= 0. Isi 0 untuk layanan Jasa.",
    6: "Wajib dipilih dari dropdown Satuan (Pcs, Unit, Box, Lisensi, Set, Pack, Jasa).",
    7: "Opsional. Isi angka murni >= 0 tanpa titik ribuan atau huruf Rp.",
    8: "Wajib diisi. Isi angka murni >= 0 tanpa titik ribuan atau huruf Rp.",
    9: "Opsional. Batas pengingat stok menipis (bilangan bulat >= 0, default 2).",
    10: "Opsional. Catatan atau spesifikasi singkat item.",
  });

  const sampleCat1 = categoryOptions[0] || "Sparepart";
  const sampleSku1 = generateNextSkuForCategory(sampleCat1, existingProducts);
  const sampleSku2 = generateNextSkuForCategory("Jasa", [
    ...existingProducts,
    { sku: sampleSku1, category: sampleCat1 },
  ]);

  const exRow1 = wsData.addRow([
    sampleSku1,
    "[CONTOH] SSD NVMe 512GB Kingston",
    sampleCat1,
    "Barang",
    10,
    "Pcs",
    450000,
    650000,
    2,
    "CONTOH BARIS - Hapus baris kuning ini (otomatis diabaikan saat import)",
  ]);
  styleExampleRow(exRow1);

  const exRow2 = wsData.addRow([
    sampleSku2,
    "[CONTOH] Jasa Instalasi Windows & Driver",
    "Jasa",
    "Jasa",
    0,
    "Jasa",
    0,
    150000,
    0,
    "CONTOH BARIS - Hapus baris kuning ini (otomatis diabaikan saat import)",
  ]);
  styleExampleRow(exRow2);

  // 2. Sheet Kedua: Panduan_Pengisian
  const wsGuide = wb.addWorksheet("Panduan_Pengisian");
  wsGuide.columns = [
    { width: 26 },
    { width: 18 },
    { width: 78 },
    { width: 28 },
  ];
  wsGuide.addRow(["Kolom", "Status", "Panduan & Aturan Validasi Sistem ZONTRA", "Contoh Pengisian"]);
  wsGuide.addRows([
    [
      "Baris Contoh (Kuning)",
      "Info Penting",
      "Baris 2 dan 3 berwarna kuning adalah contoh pengisian. Sebaiknya dihapus sebelum simpan, namun sistem juga otomatis mengabaikan baris berlabel [CONTOH] agar tidak masuk ke stok nyata.",
      "Hapus baris 2–3",
    ],
    [
      "Kode_SKU (Opsional)",
      "Opsional",
      "Kosongkan agar ZONTRA mengisi kode SKU berurutan otomatis mulai 0001 sesuai prefix kategori (SRP-0001, AKS-0001, JSA-0001, LCS-0001, BHP-0001, BRG-0001). Jika diisi manual, wajib unik dan belum terdaftar di Master Stok.",
      "SRP-0001 / AKS-0001 / JSA-0001 (atau kosongkan)",
    ],
    [
      "Nama_Barang (Wajib)",
      "Wajib",
      "Nama barang/sparepart/jasa. Tidak boleh kosong dan tidak boleh duplikat dengan barang yang sudah terdaftar di Master Stok.",
      "SSD NVMe 512GB Kingston",
    ],
    [
      "Kategori (Wajib)",
      "Wajib (Dropdown)",
      `Klik panah dropdown di sel Excel untuk memilih kategori resmi: ${categoryOptions.join(", ")}.`,
      "Sparepart",
    ],
    [
      "Tipe_Item (Wajib)",
      "Wajib (Dropdown)",
      `Klik panah dropdown di sel Excel: ${itemTypeOptions.join(", ")}. Jika Kategori = Jasa maka Tipe_Item wajib Jasa.`,
      "Barang",
    ],
    [
      "Stok_Awal (Wajib)",
      "Wajib",
      "Bilangan bulat >= 0 tanpa huruf. Untuk item Jasa wajib diisi 0.",
      "10",
    ],
    [
      "Satuan (Wajib)",
      "Wajib (Dropdown)",
      `Klik panah dropdown di sel Excel: ${unitOptions.join(", ")}.`,
      "Pcs",
    ],
    [
      "Harga_Beli (Opsional)",
      "Opsional",
      "Harga modal/HPP berupa angka murni >= 0 TANPA menulis 'Rp' atau tanda titik manual (contoh ketik: 450000). Untuk Jasa isi 0.",
      "450000",
    ],
    [
      "Harga_Jual (Wajib)",
      "Wajib",
      "Harga jual / tarif jasa berupa angka murni >= 0 TANPA menulis 'Rp' atau tanda titik manual (contoh ketik: 650000).",
      "650000",
    ],
    [
      "Stok_Minimum (Opsional)",
      "Opsional",
      "Batas minimum peringatan stok menipis (bilangan bulat >= 0). Jika dikosongkan otomatis diset 2 (atau 0 untuk Jasa).",
      "2",
    ],
    [
      "Keterangan (Opsional)",
      "Opsional",
      "Deskripsi atau catatan tambahan item.",
      "Garansi resmi 1 tahun",
    ],
  ]);
  styleSimpleTableSheet(wsGuide);

  // 3. Sheet Ketiga: Referensi_Opsi (Sumber Dropdown Terkunci)
  const wsRef = wb.addWorksheet("Referensi_Opsi");
  wsRef.columns = [{ width: 28 }, { width: 24 }, { width: 20 }];
  wsRef.addRow(["Daftar_Kategori", "Daftar_Tipe_Item", "Daftar_Satuan"]);
  const maxRefRows = Math.max(categoryOptions.length, itemTypeOptions.length, unitOptions.length);
  for (let i = 0; i < maxRefRows; i++) {
    wsRef.addRow([
      categoryOptions[i] ?? null,
      itemTypeOptions[i] ?? null,
      unitOptions[i] ?? null,
    ]);
  }
  styleSimpleTableSheet(wsRef, "FF334155");
  await wsRef.protect("zontra-ref-lock", {
    selectLockedCells: true,
    selectUnlockedCells: true,
  });

  // Pasang Data Validation Dropdown, Format Angka, & Input Tooltip untuk baris 2..505
  const catFormula = `Referensi_Opsi!$A$2:$A$${Math.max(2, categoryOptions.length + 1)}`;
  const typeFormula = `Referensi_Opsi!$B$2:$B$${Math.max(2, itemTypeOptions.length + 1)}`;
  const unitFormula = `Referensi_Opsi!$C$2:$C$${Math.max(2, unitOptions.length + 1)}`;

  for (let r = 2; r <= TEMPLATE_VALIDATION_MAX_ROW; r++) {
    // A: Kode_SKU
    wsData.getCell(r, 1).dataValidation = {
      type: "textLength",
      operator: "lessThanOrEqual",
      allowBlank: true,
      formulae: [64],
      showInputMessage: true,
      promptTitle: "Kode SKU (Opsional)",
      prompt: "Kosongkan untuk SKU otomatis, atau isi kode unik yang belum ada di Master Stok.",
    };

    // B: Nama_Barang
    wsData.getCell(r, 2).dataValidation = {
      type: "textLength",
      operator: "greaterThanOrEqual",
      allowBlank: true,
      formulae: [1],
      showInputMessage: true,
      promptTitle: "Nama Barang (Wajib)",
      prompt: "Isi nama barang atau jasa secara spesifik dan unik.",
    };

    // C: Kategori (Dropdown)
    wsData.getCell(r, 3).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [catFormula],
      showInputMessage: true,
      promptTitle: "Pilih Kategori (Wajib)",
      prompt: "Klik panah dropdown untuk memilih kategori resmi sistem.",
      showErrorMessage: true,
      errorStyle: "stop",
      errorTitle: "Kategori Tidak Valid",
      error: "Pilih kategori langsung dari daftar dropdown yang tersedia.",
    };

    // D: Tipe_Item (Dropdown)
    wsData.getCell(r, 4).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [typeFormula],
      showInputMessage: true,
      promptTitle: "Pilih Tipe Item (Wajib)",
      prompt: "Pilih Barang / Produk Penjualan / Sparepart untuk item fisik, atau Jasa untuk layanan.",
      showErrorMessage: true,
      errorStyle: "stop",
      errorTitle: "Tipe Item Tidak Valid",
      error: "Pilih Tipe_Item dari daftar dropdown yang tersedia.",
    };

    // E: Stok_Awal (Whole >= 0)
    const stockCell = wsData.getCell(r, 5);
    stockCell.numFmt = "#,##0";
    stockCell.dataValidation = {
      type: "whole",
      operator: "greaterThanOrEqual",
      allowBlank: true,
      formulae: [0],
      showInputMessage: true,
      promptTitle: "Stok Awal (Angka Bulat >= 0)",
      prompt: "Ketik angka bulat saja (>= 0). Isi 0 jika item bertipe Jasa.",
      showErrorMessage: true,
      errorStyle: "stop",
      errorTitle: "Stok Awal Tidak Valid",
      error: "Stok Awal harus berupa bilangan bulat lebih besar atau sama dengan 0.",
    };

    // F: Satuan (Dropdown)
    wsData.getCell(r, 6).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [unitFormula],
      showInputMessage: true,
      promptTitle: "Pilih Satuan (Wajib)",
      prompt: "Klik panah dropdown untuk memilih satuan (Pcs, Unit, Box, Lisensi, Set, Pack, Jasa).",
      showErrorMessage: true,
      errorStyle: "stop",
      errorTitle: "Satuan Tidak Valid",
      error: "Pilih Satuan dari daftar dropdown yang tersedia.",
    };

    // G: Harga_Beli (Decimal >= 0)
    const buyCell = wsData.getCell(r, 7);
    buyCell.numFmt = "#,##0";
    buyCell.dataValidation = {
      type: "decimal",
      operator: "greaterThanOrEqual",
      allowBlank: true,
      formulae: [0],
      showInputMessage: true,
      promptTitle: "Harga Beli / HPP",
      prompt: "Isi angka saja (>= 0) TANPA menulis huruf Rp atau titik manual.",
      showErrorMessage: true,
      errorStyle: "stop",
      errorTitle: "Harga Beli Tidak Valid",
      error: "Masukkan angka murni >= 0 tanpa simbol Rp.",
    };

    // H: Harga_Jual (Decimal >= 0)
    const sellCell = wsData.getCell(r, 8);
    sellCell.numFmt = "#,##0";
    sellCell.dataValidation = {
      type: "decimal",
      operator: "greaterThanOrEqual",
      allowBlank: true,
      formulae: [0],
      showInputMessage: true,
      promptTitle: "Harga Jual / Tarif Jasa (Wajib)",
      prompt: "Isi angka saja (>= 0) TANPA menulis huruf Rp atau titik manual.",
      showErrorMessage: true,
      errorStyle: "stop",
      errorTitle: "Harga Jual Tidak Valid",
      error: "Masukkan angka murni >= 0 tanpa simbol Rp.",
    };

    // I: Stok_Minimum (Whole >= 0)
    const minStockCell = wsData.getCell(r, 9);
    minStockCell.numFmt = "#,##0";
    minStockCell.dataValidation = {
      type: "whole",
      operator: "greaterThanOrEqual",
      allowBlank: true,
      formulae: [0],
      showInputMessage: true,
      promptTitle: "Stok Minimum (Opsional)",
      prompt: "Batas pengingat stok menipis (bilangan bulat >= 0, default 2).",
      showErrorMessage: true,
      errorStyle: "stop",
      errorTitle: "Stok Minimum Tidak Valid",
      error: "Stok Minimum harus berupa bilangan bulat >= 0.",
    };

    // J: Keterangan
    wsData.getCell(r, 10).dataValidation = {
      type: "textLength",
      operator: "lessThanOrEqual",
      allowBlank: true,
      formulae: [500],
      showInputMessage: true,
      promptTitle: "Keterangan (Opsional)",
      prompt: "Tambahkan deskripsi atau catatan item bila diperlukan.",
    };
  }

  const rawBuffer = await wb.xlsx.writeBuffer();
  return toArrayBuffer(rawBuffer);
}

export async function downloadInventoryExcelTemplate(
  existingProducts: FinanceProduct[] = []
): Promise<void> {
  const buffer = await buildInventoryTemplateBuffer(existingProducts);
  triggerBufferDownload(buffer, "Template_Import_Stok_Barang_ZONTRA.xlsx");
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
  buffer: ArrayBuffer | Uint8Array,
  existingProducts: FinanceProduct[],
  options: { includeExampleRows?: boolean } = {}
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
  const previewWorkingList: Array<{ sku?: string | null; category?: string | null }> =
    existingProducts.map((p) => ({ sku: p.sku, category: p.category }));

  const rows: ExcelValidationRow<InventoryImportPayload>[] = [];
  const validItems: InventoryImportPayload[] = [];
  let skippedExampleCount = 0;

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

    if (!options.includeExampleRows && isTemplateExampleMarker(rawSku, rawName, rawNotes)) {
      skippedExampleCount += 1;
      continue;
    }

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
        errors.push(`Tipe_Item "${rawType}" tidak valid (gunakan: Barang, Produk Penjualan, Sparepart, atau Jasa)`);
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

    let previewAutoSku = "(Auto)";
    if (!rawSku && canonicalCategory) {
      const nextPreviewSku = generateNextSkuForCategory(canonicalCategory, previewWorkingList);
      previewAutoSku = `${nextPreviewSku} (Auto)`;
      if (parsed) {
        previewWorkingList.push({ sku: nextPreviewSku, category: canonicalCategory });
      }
    } else if (rawSku && parsed) {
      previewWorkingList.push({ sku: rawSku, category: canonicalCategory || "" });
    }

    if (parsed) {
      validItems.push(parsed);
    }

    rows.push({
      rowNumber,
      rawPreview: {
        sku: rawSku || previewAutoSku,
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
    skippedExampleCount,
    rows,
    validItems,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// PENGELUARAN (EXPENSES)
// ─────────────────────────────────────────────────────────────────────────────

export async function buildExpenseTemplateBuffer(
  options: { referenceDate?: Date; existingExpenses?: FinanceExpense[] } = {}
): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ZONTRA Finance";
  wb.created = new Date();

  const refDate = options.referenceDate ?? new Date();
  const yyyy = refDate.getFullYear();
  const mm = String(refDate.getMonth() + 1).padStart(2, "0");
  const dd = String(refDate.getDate()).padStart(2, "0");
  const todayIso = `${yyyy}-${mm}-${dd}`;
  const excelUtcDate = new Date(Date.UTC(yyyy, refDate.getMonth(), refDate.getDate()));

  const categoryOptions = mergeUniqueCaseInsensitive(
    EXPENSE_CATEGORIES,
    (options.existingExpenses || []).map((e) => e.category)
  );
  const paymentMethodOptions = [...EXPENSE_PAYMENT_METHODS];

  // 1. Sheet Utama: Data_Pengeluaran
  const wsData = wb.addWorksheet("Data_Pengeluaran", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  wsData.columns = [
    { width: 20 }, // A: Tanggal
    { width: 28 }, // B: Kategori_Pengeluaran
    { width: 40 }, // C: Deskripsi_Pengeluaran
    { width: 20 }, // D: Nominal
    { width: 26 }, // E: Metode_Pembayaran
    { width: 38 }, // F: Catatan
  ];

  const headerRow = wsData.addRow([...EXPENSE_HEADERS]);
  styleHeaderRow(headerRow, {
    1: `Wajib diisi dengan format tanggal YYYY-MM-DD (contoh: ${todayIso}).`,
    2: "Wajib dipilih dari dropdown Kategori_Pengeluaran resmi sistem.",
    3: "Wajib diisi. Tuliskan nama atau deskripsi biaya pengeluaran.",
    4: "Wajib diisi angka > 0 TANPA menulis simbol Rp atau titik pemisah ribuan manual.",
    5: "Pilih metode pembayaran langsung dari dropdown (Tunai, Transfer Bank, QRIS).",
    6: "Opsional. Nomor resi, referensi bukti transfer, atau nama penerima.",
  });

  const exRow1 = wsData.addRow([
    excelUtcDate,
    "Utilitas & Listrik",
    "[CONTOH] Tagihan Listrik PLN Toko Bulan Ini",
    850000,
    "Transfer Bank",
    "CONTOH BARIS - Hapus baris kuning ini (otomatis diabaikan saat import)",
  ]);
  styleExampleRow(exRow1);

  const exRow2 = wsData.addRow([
    excelUtcDate,
    "Kebersihan & Konsumsi",
    "[CONTOH] Air Galon & Perlengkapan Kebersihan",
    75000,
    "Tunai",
    "CONTOH BARIS - Hapus baris kuning ini (otomatis diabaikan saat import)",
  ]);
  styleExampleRow(exRow2);

  // 2. Sheet Kedua: Panduan_Pengisian
  const wsGuide = wb.addWorksheet("Panduan_Pengisian");
  wsGuide.columns = [
    { width: 30 },
    { width: 18 },
    { width: 78 },
    { width: 24 },
  ];
  wsGuide.addRow(["Kolom", "Status", "Panduan & Aturan Validasi Sistem ZONTRA", "Contoh Pengisian"]);
  wsGuide.addRows([
    [
      "Baris Contoh (Kuning)",
      "Info Penting",
      "Baris 2 dan 3 berwarna kuning adalah contoh pengisian. Sebaiknya dihapus sebelum simpan, namun sistem otomatis mengabaikan baris berlabel [CONTOH] agar tidak masuk menjadi transaksi nyata.",
      "Hapus baris 2–3",
    ],
    [
      "Tanggal (Wajib)",
      "Wajib",
      "Gunakan format tanggal YYYY-MM-DD (Tahun-Bulan-Hari) atau sel bertipe Date Excel agar urutan hari & bulan tidak tertukar.",
      todayIso,
    ],
    [
      "Kategori_Pengeluaran (Wajib)",
      "Wajib (Dropdown)",
      `Klik panah dropdown di sel Excel untuk memilih kategori pengeluaran resmi: ${categoryOptions.join(", ")}.`,
      "Utilitas & Listrik",
    ],
    [
      "Deskripsi_Pengeluaran (Wajib)",
      "Wajib",
      "Nama atau uraian singkat pengeluaran operasional.",
      "Tagihan Listrik PLN",
    ],
    [
      "Nominal (Wajib)",
      "Wajib",
      "Nominal pengeluaran berupa angka murni lebih dari 0 (> 0) TANPA huruf 'Rp', titik ribuan, atau koma (contoh ketik: 850000).",
      "850000",
    ],
    [
      "Metode_Pembayaran (Wajib)",
      "Dropdown",
      `Klik panah dropdown di sel Excel untuk memilih metode pembayaran: ${paymentMethodOptions.join(", ")}. Dicatat otomatis pada ringkasan catatan pengeluaran.`,
      "Transfer Bank",
    ],
    [
      "Catatan (Opsional)",
      "Opsional",
      "Informasi tambahan seperti nomor referensi transfer, resi, atau keterangan vendor.",
      "No. Ref TRF-202612",
    ],
  ]);
  styleSimpleTableSheet(wsGuide);

  // 3. Sheet Ketiga: Referensi_Opsi (Sumber Dropdown Terkunci)
  const wsRef = wb.addWorksheet("Referensi_Opsi");
  wsRef.columns = [{ width: 32 }, { width: 24 }];
  wsRef.addRow(["Daftar_Kategori_Pengeluaran", "Daftar_Metode_Pembayaran"]);
  const maxRefRows = Math.max(categoryOptions.length, paymentMethodOptions.length);
  for (let i = 0; i < maxRefRows; i++) {
    wsRef.addRow([categoryOptions[i] ?? null, paymentMethodOptions[i] ?? null]);
  }
  styleSimpleTableSheet(wsRef, "FF334155");
  await wsRef.protect("zontra-ref-lock", {
    selectLockedCells: true,
    selectUnlockedCells: true,
  });

  const catFormula = `Referensi_Opsi!$A$2:$A$${Math.max(2, categoryOptions.length + 1)}`;
  const methodFormula = `Referensi_Opsi!$B$2:$B$${Math.max(2, paymentMethodOptions.length + 1)}`;

  for (let r = 2; r <= TEMPLATE_VALIDATION_MAX_ROW; r++) {
    // A: Tanggal (YYYY-MM-DD)
    const dateCell = wsData.getCell(r, 1);
    dateCell.numFmt = "yyyy-mm-dd";
    dateCell.dataValidation = {
      type: "date",
      operator: "greaterThanOrEqual",
      allowBlank: true,
      formulae: [new Date(Date.UTC(2000, 0, 1))],
      showInputMessage: true,
      promptTitle: "Format Tanggal: YYYY-MM-DD",
      prompt: `Ketik tanggal dengan urutan Tahun-Bulan-Hari, contoh: ${todayIso}.`,
      showErrorMessage: true,
      errorStyle: "warning",
      errorTitle: "Periksa Format Tanggal",
      error: `Gunakan tanggal yang valid dengan format YYYY-MM-DD (contoh: ${todayIso}).`,
    };

    // B: Kategori_Pengeluaran (Dropdown)
    wsData.getCell(r, 2).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [catFormula],
      showInputMessage: true,
      promptTitle: "Pilih Kategori Pengeluaran (Wajib)",
      prompt: "Klik panah dropdown untuk memilih kategori pengeluaran resmi.",
      showErrorMessage: true,
      errorStyle: "stop",
      errorTitle: "Kategori Tidak Valid",
      error: "Pilih kategori pengeluaran langsung dari daftar dropdown.",
    };

    // C: Deskripsi_Pengeluaran
    wsData.getCell(r, 3).dataValidation = {
      type: "textLength",
      operator: "greaterThanOrEqual",
      allowBlank: true,
      formulae: [1],
      showInputMessage: true,
      promptTitle: "Deskripsi Pengeluaran (Wajib)",
      prompt: "Tuliskan nama atau deskripsi biaya pengeluaran operasional.",
    };

    // D: Nominal (> 0)
    const amountCell = wsData.getCell(r, 4);
    amountCell.numFmt = "#,##0";
    amountCell.dataValidation = {
      type: "decimal",
      operator: "greaterThan",
      allowBlank: true,
      formulae: [0],
      showInputMessage: true,
      promptTitle: "Nominal Pengeluaran (> 0)",
      prompt: "Ketik angka murni lebih dari 0 TANPA simbol Rp atau titik manual.",
      showErrorMessage: true,
      errorStyle: "stop",
      errorTitle: "Nominal Tidak Valid",
      error: "Nominal harus berupa angka lebih besar dari 0 tanpa huruf Rp.",
    };

    // E: Metode_Pembayaran (Dropdown)
    wsData.getCell(r, 5).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [methodFormula],
      showInputMessage: true,
      promptTitle: "Pilih Metode Pembayaran",
      prompt: "Klik panah dropdown untuk memilih metode pembayaran (Tunai, Transfer Bank, QRIS).",
      showErrorMessage: true,
      errorStyle: "stop",
      errorTitle: "Metode Pembayaran Tidak Valid",
      error: "Pilih Metode_Pembayaran dari daftar dropdown yang tersedia.",
    };

    // F: Catatan (Opsional)
    wsData.getCell(r, 6).dataValidation = {
      type: "textLength",
      operator: "lessThanOrEqual",
      allowBlank: true,
      formulae: [500],
      showInputMessage: true,
      promptTitle: "Catatan (Opsional)",
      prompt: "Tambahkan nomor referensi transfer, resi, atau keterangan penerima.",
    };
  }

  const rawBuffer = await wb.xlsx.writeBuffer();
  return toArrayBuffer(rawBuffer);
}

export async function downloadExpenseExcelTemplate(
  existingExpenses: FinanceExpense[] = []
): Promise<void> {
  const buffer = await buildExpenseTemplateBuffer({ existingExpenses });
  triggerBufferDownload(buffer, "Template_Import_Pengeluaran_ZONTRA.xlsx");
}

function resolveCanonicalExpenseCategory(
  raw: string,
  existingExpenses: FinanceExpense[] = []
): string | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  const match = EXPENSE_CATEGORIES.find((cat) => cat.toLowerCase() === lower);
  if (match) return match;

  const existingCustom = existingExpenses.find(
    (e) => (e.category || "").trim().toLowerCase() === lower
  );
  if (existingCustom) return existingCustom.category.trim();

  return null;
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

export function parseAndValidateExpenseExcel(
  buffer: ArrayBuffer | Uint8Array,
  existingExpenses: FinanceExpense[] = [],
  options: { includeExampleRows?: boolean } = {}
): ExcelParseResult<ExpenseImportPayload> {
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
  let skippedExampleCount = 0;

  for (const { rowNumber, cells } of dataRows) {
    const rawDate = pickCell(cells, headerMap, ["tanggal"]);
    const rawCategory = cellToTrimmedString(pickCell(cells, headerMap, ["kategori_pengeluaran", "kategori"]));
    const rawDesc = cellToTrimmedString(
      pickCell(cells, headerMap, ["deskripsi_pengeluaran", "deskripsi", "nama_pengeluaran"])
    );
    const rawNominal = pickCell(cells, headerMap, ["nominal", "jumlah"]);
    const rawMethod = cellToTrimmedString(pickCell(cells, headerMap, ["metode_pembayaran", "metode"]));
    const rawNotes = cellToTrimmedString(pickCell(cells, headerMap, ["catatan", "keterangan"]));

    if (!options.includeExampleRows && isTemplateExampleMarker(rawDesc, rawNotes)) {
      skippedExampleCount += 1;
      continue;
    }

    const errors: string[] = [];

    const dateRes = parseStrictIsoDate(rawDate);
    if (dateRes.error) errors.push(dateRes.error);

    const canonicalCat = resolveCanonicalExpenseCategory(rawCategory, existingExpenses);
    if (!rawCategory) {
      errors.push("Kategori_Pengeluaran wajib diisi");
    } else if (!canonicalCat) {
      errors.push(`Kategori "${rawCategory}" tidak dikenali sistem`);
    }

    // Anti-duplication guard against payroll_sync
    if (canonicalCat && dateRes.value) {
      const catLower = canonicalCat.toLowerCase();
      const rowMonth = dateRes.value.slice(0, 7);
      const hasSyncedPayroll = existingExpenses.some(
        (exp) =>
          (exp.source_type === "payroll_sync" ||
            String(exp.source_ref_key || "").startsWith("payroll-")) &&
          String(exp.date || "").slice(0, 7) === rowMonth
      );
      if (
        hasSyncedPayroll &&
        (catLower === "gaji karyawan" || catLower === "gaji & uang makan staf")
      ) {
        errors.push(
          `Periode ${rowMonth} sudah memiliki data Gaji Karyawan tersinkron otomatis. Kelola gaji melalui menu "Kelola Gaji & Karyawan" untuk mencegah duplikasi.`
        );
      }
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
    skippedExampleCount,
    rows,
    validItems,
    totalAmount,
  };
}
