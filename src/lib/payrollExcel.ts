import type {
  FinanceEmployee,
  FinanceInvoice,
  FinancePayrollEntry,
  InvoiceDocumentCategory,
  InvoiceTransactionType,
} from "@/services/financeService";
import { computePayrollEntryAmounts } from "@/services/finance/payrollService";
import {
  cellToTrimmedString,
  isTemplateExampleMarker,
  loadExcelJS,
  parseStrictIsoDate,
  parseStrictNonNegativeNumber,
  pickCell,
  readSheetRows,
  styleExampleRow,
  styleHeaderRow,
  triggerBufferDownload,
  type ExcelParseResult,
  type ExcelValidationRow,
} from "./excelImport";

const TEMPLATE_VALIDATION_MAX_ROW = 505;

export interface PayrollParsedRowItem {
  employee: FinanceEmployee;
  periode_bulan: string;
  gaji_pokok: number;
  jam_lembur: number;
  tarif_lembur_per_jam: number;
  total_lembur: number;
  tunjangan_bonus: number;
  hari_izin: number;
  tarif_potongan_izin: number;
  total_potongan_izin: number;
  hari_mangkir: number;
  tarif_potongan_mangkir: number;
  total_potongan_mangkir: number;
  potongan_lainnya: number;
  total_penerimaan: number;
  total_potongan: number;
  total_gaji_bersih: number;
  metode_pembayaran: string;
  info_rekening: string | null;
  tanggal_bayar: string | null;
  import_scenario: "data_mentah" | "rekap_jadi";
  catatan: string | null;
  has_discrepancy: boolean;
  discrepancy_note: string | null;
  isDuplicateExisting: boolean;
  existingEntryId?: string;
}

export interface PayrollExcelParseResult extends ExcelParseResult<PayrollParsedRowItem> {
  duplicateCount: number;
  discrepancyCount: number;
  totalBudget: number;
}

export interface RevenueInvoiceImportPayload {
  date: string;
  invoice_number: string;
  document_category: InvoiceDocumentCategory;
  invoice_type: InvoiceTransactionType;
  customer_name: string;
  payment_method: "Tunai" | "Transfer" | "QRIS";
  source_ref_key: string;
  notes: string | null;
  subtotal: number;
  total_hpp: number;
  grand_total: number;
  isDuplicateExisting: boolean;
  duplicateReason?: string;
  items: Array<{
    product_name: string;
    quantity: number;
    selling_price: number;
    purchase_price: number;
    kategori_transaksi: string;
  }>;
}

export interface RevenueExcelParseResult {
  sheetName: string;
  totalLineRows: number;
  totalDocuments: number;
  validDocumentCount: number;
  duplicateDocumentCount: number;
  errorCount: number;
  skippedExampleCount: number;
  rows: ExcelValidationRow<RevenueInvoiceImportPayload>[];
  validDocuments: RevenueInvoiceImportPayload[];
  totalRevenue: number;
  totalHpp: number;
}

function buildRecentPeriodOptions(refDate: Date): string[] {
  const out: string[] = [];
  for (let offset = -3; offset <= 3; offset++) {
    const d = new Date(Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth() + offset, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export function parseStrictPeriodMonth(raw: unknown): { value: string | null; error: string | null } {
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return { value: null, error: "Periode (YYYY-MM) wajib diisi" };
  }
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return { value: null, error: "Format Periode tidak valid" };
    return {
      value: `${raw.getUTCFullYear()}-${String(raw.getUTCMonth() + 1).padStart(2, "0")}`,
      error: null,
    };
  }
  const str = String(raw).trim();
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(str);
  if (!match) {
    return { value: null, error: `Periode "${str}" keliru (wajib YYYY-MM, contoh: 2026-12)` };
  }
  return { value: str, error: null };
}

function matchEmployeeFromInput(
  rawIdentifier: string,
  employees: FinanceEmployee[]
): { employee: FinanceEmployee | null; error: string | null } {
  const clean = rawIdentifier.trim();
  if (!clean) {
    return { employee: null, error: "Kode_atau_Nama_Karyawan wajib diisi" };
  }

  // Dropdown uses "EMP-001 - Budi Santoso"
  const codePart = clean.includes(" - ") ? clean.split(" - ")[0].trim() : clean;
  const lowerClean = clean.toLowerCase();
  const lowerCodePart = codePart.toLowerCase();

  const byCode = employees.find(
    (e) => e.kode_karyawan.trim().toLowerCase() === lowerCodePart || e.kode_karyawan.trim().toLowerCase() === lowerClean
  );
  if (byCode) return { employee: byCode, error: null };

  const byName = employees.filter((e) => e.nama.trim().toLowerCase() === lowerClean);
  if (byName.length === 1) return { employee: byName[0], error: null };
  if (byName.length > 1) {
    return {
      employee: null,
      error: `Nama "${clean}" dimiliki >1 karyawan. Gunakan Kode_Karyawan unik.`,
    };
  }

  return {
    employee: null,
    error: `Karyawan "${clean}" tidak ditemukan di Master Data Karyawan`,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Export Master Karyawan
// ─────────────────────────────────────────────────────────────────────────────
export async function exportEmployeesToExcel(
  employees: FinanceEmployee[],
  filename = `Master_Karyawan_ZONTRA_${new Date().toISOString().slice(0, 10)}.xlsx`
): Promise<void> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ZONTRA Finance";

  const ws = wb.addWorksheet("Master_Karyawan", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { width: 16 },
    { width: 28 },
    { width: 28 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 20 },
    { width: 20 },
    { width: 20 },
    { width: 18 },
    { width: 28 },
    { width: 16 },
    { width: 14 },
  ];

  const header = ws.addRow([
    "Kode_Karyawan",
    "Nama_Lengkap",
    "Email_Kontak",
    "Sumber_Data",
    "Posisi",
    "Gaji_Pokok",
    "Tarif_Lembur_Per_Jam",
    "Potongan_Izin_Per_Hari",
    "Potongan_Mangkir_Per_Hari",
    "Metode_Pembayaran",
    "Info_Rekening",
    "Ikut_Penggajian",
    "Status_Aktif",
  ]);
  styleHeaderRow(header, {});

  for (const emp of employees) {
    const r = ws.addRow([
      emp.kode_karyawan,
      emp.nama,
      emp.email || "-",
      emp.user_id ? "Terhubung Akun" : "Non-Akun",
      emp.posisi,
      emp.gaji_pokok,
      emp.tarif_lembur_per_jam,
      emp.potongan_izin_per_hari,
      emp.potongan_mangkir_per_hari,
      emp.metode_pembayaran,
      emp.info_rekening || "-",
      emp.ikut_penggajian !== false ? "Ya" : "Dikecualikan",
      emp.is_active ? "Aktif" : "Nonaktif",
    ]);
    [6, 7, 8, 9].forEach((idx) => {
      r.getCell(idx).numFmt = "#,##0";
    });
  }

  const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  triggerBufferDownload(buffer, filename);
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Skenario 1: Template & Parser Data Mentah (Auto-Hitung dari Master)
// ─────────────────────────────────────────────────────────────────────────────
const RAW_PAYROLL_HEADERS = [
  "Periode (YYYY-MM) (Wajib)",
  "Kode_atau_Nama_Karyawan (Wajib)",
  "Jam_Lembur (Wajib)",
  "Jumlah_Hari_Izin (Wajib)",
  "Jumlah_Hari_Mangkir (Wajib)",
  "Tunjangan_atau_Bonus (Opsional)",
  "Potongan_Lainnya (Opsional)",
  "Catatan (Opsional)",
] as const;

export async function buildRawPayrollTemplateBuffer(
  employees: FinanceEmployee[],
  options: { referenceDate?: Date } = {}
): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ZONTRA Finance Payroll";

  const refDate = options.referenceDate ?? new Date();
  const currentPeriod = `${refDate.getUTCFullYear()}-${String(refDate.getUTCMonth() + 1).padStart(2, "0")}`;
  const periodOptions = buildRecentPeriodOptions(refDate);
  const eligibleEmployees = employees.filter(
    (e) => e.is_active && e.ikut_penggajian !== false
  );
  const empChoices = (eligibleEmployees.length > 0 ? eligibleEmployees : employees).map(
    (e) => `${e.kode_karyawan} - ${e.nama}`
  );
  const sampleEmp = empChoices[0] || "EMP-001 - Contoh Teknisi";

  const wsData = wb.addWorksheet("Data_Gaji_Mentah", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  wsData.columns = [
    { width: 22 }, // A: Periode
    { width: 34 }, // B: Karyawan
    { width: 18 }, // C: Jam Lembur
    { width: 20 }, // D: Hari Izin
    { width: 22 }, // E: Hari Mangkir
    { width: 26 }, // F: Tunjangan / Bonus
    { width: 24 }, // G: Potongan Lainnya
    { width: 40 }, // H: Catatan
  ];

  const headerRow = wsData.addRow([...RAW_PAYROLL_HEADERS]);
  styleHeaderRow(headerRow, {
    1: `Format YYYY-MM (contoh: ${currentPeriod}). Pilih dari dropdown atau ketik YYYY-MM.`,
    2: "Pilih dari dropdown karyawan aktif Master Data Karyawan, atau ketik Kode/Nama persis.",
    3: "Total jam lembur bulan tersebut (angka >= 0, boleh desimal misal 2.5).",
    4: "Total hari izin (angka >= 0). Otomatis dikali Tarif Potongan Izin di Master.",
    5: "Total hari mangkir/alpha (angka >= 0). Otomatis dikali Tarif Potongan Mangkir di Master.",
    6: "Opsional. Tambahan tunjangan/komisi/bonus bersih (angka >= 0 tanpa Rp).",
    7: "Opsional. Kasbon atau potongan tambahan lainnya (angka >= 0 tanpa Rp).",
    8: "Opsional. Keterangan slip gaji.",
  });

  const exRow = wsData.addRow([
    currentPeriod,
    sampleEmp,
    6,
    1,
    0,
    250000,
    0,
    "[CONTOH] Hapus baris kuning ini sebelum upload (otomatis diabaikan sistem)",
  ]);
  styleExampleRow(exRow);

  const wsGuide = wb.addWorksheet("Panduan_Pengisian");
  wsGuide.columns = [{ width: 30 }, { width: 18 }, { width: 82 }, { width: 28 }];
  wsGuide.addRow(["Kolom", "Status", "Aturan Validasi Sistem ZONTRA (Skenario 1 - Data Mentah)", "Contoh"]);
  wsGuide.addRows([
    [
      "Baris Contoh (Kuning)",
      "Info",
      "Baris bertanda [CONTOH] otomatis dilewati agar tidak ikut tersimpan.",
      "[CONTOH] ...",
    ],
    [
      "Periode (YYYY-MM)",
      "Wajib",
      "Gunakan format YYYY-MM, misal 2026-12. Tersedia dropdown di kolom A.",
      currentPeriod,
    ],
    [
      "Kode_atau_Nama_Karyawan",
      "Wajib",
      "Pilih dari dropdown Karyawan Aktif pada sheet ini agar pencocokan 100% akurat.",
      sampleEmp,
    ],
    [
      "Perhitungan Otomatis",
      "Info",
      "Gaji Pokok, Tarif Lembur/Jam, Potongan Izin/Hari, dan Potongan Mangkir/Hari otomatis diambil dari Master Data Karyawan.",
      "Auto-calculated",
    ],
  ]);

  const wsRef = wb.addWorksheet("Referensi_Opsi", { state: "veryHidden" });
  wsRef.getCell("A1").value = "PERIODE";
  wsRef.getCell("B1").value = "KARYAWAN_AKTIF";
  periodOptions.forEach((p, idx) => {
    wsRef.getCell(`A${idx + 2}`).value = p;
  });
  (empChoices.length ? empChoices : ["EMP-001 - Contoh"]).forEach((emp, idx) => {
    wsRef.getCell(`B${idx + 2}`).value = emp;
  });
  await wsRef.protect("zontra-ref-lock", { selectLockedCells: true });

  const periodEnd = periodOptions.length + 1;
  const empEnd = Math.max(empChoices.length, 1) + 1;

  for (let r = 2; r <= TEMPLATE_VALIDATION_MAX_ROW; r++) {
    wsData.getCell(`A${r}`).dataValidation = {
      type: "list",
      allowBlank: false,
      formulae: [`=Referensi_Opsi!$A$2:$A$${periodEnd}`],
      showErrorMessage: true,
      errorTitle: "Periode Tidak Valid",
      error: "Gunakan format YYYY-MM (contoh: 2026-12).",
    };
    wsData.getCell(`B${r}`).dataValidation = {
      type: "list",
      allowBlank: false,
      formulae: [`=Referensi_Opsi!$B$2:$B$${empEnd}`],
      showErrorMessage: true,
      errorTitle: "Karyawan Tidak Terdaftar",
      error: "Pilih karyawan dari daftar dropdown Master Karyawan.",
    };
    wsData.getCell(`A${r}`).numFmt = "@";
    ["F", "G"].forEach((col) => {
      wsData.getCell(`${col}${r}`).numFmt = "#,##0";
    });
  }

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function downloadRawPayrollTemplate(employees: FinanceEmployee[]): Promise<void> {
  const buf = await buildRawPayrollTemplateBuffer(employees);
  triggerBufferDownload(buf, "Template_Gaji_Data_Mentah_ZONTRA.xlsx");
}

export function parseAndValidateRawPayrollExcel(
  buffer: ArrayBuffer | Uint8Array,
  employees: FinanceEmployee[],
  existingEntries: FinancePayrollEntry[],
  options: { includeExampleRows?: boolean } = {}
): PayrollExcelParseResult {
  const { sheetName, headerMap, dataRows } = readSheetRows(buffer, ["Data_Gaji_Mentah"]);

  const hasPeriodCol = headerMap.has("periode") || headerMap.has("periode_yyyymm");
  const hasEmpCol =
    headerMap.has("kode_atau_nama_karyawan") ||
    headerMap.has("karyawan") ||
    headerMap.has("kode_karyawan");

  if (!hasPeriodCol || !hasEmpCol) {
    throw new Error(
      "Header template Data Mentah tidak valid. Pastikan terdapat kolom Periode (YYYY-MM) dan Kode_atau_Nama_Karyawan."
    );
  }

  const existingByKey = new Map<string, FinancePayrollEntry>();
  for (const e of existingEntries) {
    existingByKey.set(`${e.employee_id}::${e.periode_bulan}`, e);
  }

  const seenInFile = new Set<string>();
  const rows: ExcelValidationRow<PayrollParsedRowItem>[] = [];
  const validItems: PayrollParsedRowItem[] = [];
  let skippedExampleCount = 0;
  let duplicateCount = 0;
  let totalBudget = 0;

  for (const { rowNumber, cells } of dataRows) {
    const rawPeriod = pickCell(cells, headerMap, ["periode", "periode_yyyymm"]);
    const rawEmp = cellToTrimmedString(
      pickCell(cells, headerMap, ["kode_atau_nama_karyawan", "karyawan", "kode_karyawan"])
    );
    const rawLembur = pickCell(cells, headerMap, ["jam_lembur"]);
    const rawIzin = pickCell(cells, headerMap, ["jumlah_hari_izin", "hari_izin"]);
    const rawMangkir = pickCell(cells, headerMap, ["jumlah_hari_mangkir", "hari_mangkir"]);
    const rawBonus = pickCell(cells, headerMap, ["tunjangan_atau_bonus", "tunjangan_bonus", "bonus"]);
    const rawPotLain = pickCell(cells, headerMap, ["potongan_lainnya", "potongan_lain"]);
    const rawNotes = cellToTrimmedString(pickCell(cells, headerMap, ["catatan", "keterangan"]));

    if (!options.includeExampleRows && isTemplateExampleMarker(rawEmp, rawNotes)) {
      skippedExampleCount += 1;
      continue;
    }

    const errors: string[] = [];
    const periodRes = parseStrictPeriodMonth(rawPeriod);
    if (periodRes.error) errors.push(periodRes.error);

    const empRes = matchEmployeeFromInput(rawEmp, employees);
    if (empRes.error) errors.push(empRes.error);

    const lemburRes = parseStrictNonNegativeNumber(rawLembur, "Jam_Lembur", { allowEmptyDefault: 0 });
    if (lemburRes.error) errors.push(lemburRes.error);

    const izinRes = parseStrictNonNegativeNumber(rawIzin, "Jumlah_Hari_Izin", { allowEmptyDefault: 0 });
    if (izinRes.error) errors.push(izinRes.error);

    const mangkirRes = parseStrictNonNegativeNumber(rawMangkir, "Jumlah_Hari_Mangkir", {
      allowEmptyDefault: 0,
    });
    if (mangkirRes.error) errors.push(mangkirRes.error);

    const bonusRes = parseStrictNonNegativeNumber(rawBonus, "Tunjangan_atau_Bonus", {
      allowEmptyDefault: 0,
    });
    if (bonusRes.error) errors.push(bonusRes.error);

    const potLainRes = parseStrictNonNegativeNumber(rawPotLain, "Potongan_Lainnya", {
      allowEmptyDefault: 0,
    });
    if (potLainRes.error) errors.push(potLainRes.error);

    let duplicateKey = "";
    let existingMatch: FinancePayrollEntry | undefined;
    if (empRes.employee && periodRes.value) {
      duplicateKey = `${empRes.employee.id}::${periodRes.value}`;
      if (seenInFile.has(duplicateKey)) {
        errors.push(`Duplikat karyawan ${empRes.employee.kode_karyawan} di periode ${periodRes.value} dalam file Excel.`);
      }
      seenInFile.add(duplicateKey);
      existingMatch = existingByKey.get(duplicateKey);
    }

    const isValid =
      errors.length === 0 &&
      periodRes.value !== null &&
      empRes.employee !== null &&
      lemburRes.value !== null &&
      izinRes.value !== null &&
      mangkirRes.value !== null &&
      bonusRes.value !== null &&
      potLainRes.value !== null;

    let parsed: PayrollParsedRowItem | null = null;
    if (isValid && empRes.employee && periodRes.value) {
      const emp = empRes.employee;
      const calc = computePayrollEntryAmounts({
        gaji_pokok: emp.gaji_pokok,
        jam_lembur: lemburRes.value!,
        tarif_lembur_per_jam: emp.tarif_lembur_per_jam,
        tunjangan_bonus: bonusRes.value!,
        hari_izin: izinRes.value!,
        tarif_potongan_izin: emp.potongan_izin_per_hari,
        hari_mangkir: mangkirRes.value!,
        tarif_potongan_mangkir: emp.potongan_mangkir_per_hari,
        potongan_lainnya: potLainRes.value!,
      });

      const isDup = Boolean(existingMatch);
      if (isDup) duplicateCount += 1;
      totalBudget += calc.total_gaji_bersih;

      parsed = {
        employee: emp,
        periode_bulan: periodRes.value,
        gaji_pokok: emp.gaji_pokok,
        jam_lembur: lemburRes.value!,
        tarif_lembur_per_jam: emp.tarif_lembur_per_jam,
        total_lembur: calc.total_lembur,
        tunjangan_bonus: bonusRes.value!,
        hari_izin: izinRes.value!,
        tarif_potongan_izin: emp.potongan_izin_per_hari,
        total_potongan_izin: calc.total_potongan_izin,
        hari_mangkir: mangkirRes.value!,
        tarif_potongan_mangkir: emp.potongan_mangkir_per_hari,
        total_potongan_mangkir: calc.total_potongan_mangkir,
        potongan_lainnya: potLainRes.value!,
        total_penerimaan: calc.total_penerimaan,
        total_potongan: calc.total_potongan,
        total_gaji_bersih: calc.total_gaji_bersih,
        metode_pembayaran: emp.metode_pembayaran,
        info_rekening: emp.info_rekening || null,
        tanggal_bayar: null,
        import_scenario: "data_mentah",
        catatan: rawNotes || null,
        has_discrepancy: false,
        discrepancy_note: null,
        isDuplicateExisting: isDup,
        existingEntryId: existingMatch?.id,
      };
      validItems.push(parsed);
    }

    rows.push({
      rowNumber,
      rawPreview: {
        periode: periodRes.value || cellToTrimmedString(rawPeriod) || "-",
        karyawan: empRes.employee
          ? `${empRes.employee.kode_karyawan} - ${empRes.employee.nama}`
          : rawEmp || "-",
        gaji_bersih: parsed ? parsed.total_gaji_bersih : 0,
        status_duplikat: parsed?.isDuplicateExisting ? "Duplikat Periode" : "Baru",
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
    duplicateCount,
    discrepancyCount: 0,
    totalBudget,
    totalAmount: totalBudget,
    rows,
    validItems,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Skenario 2: Template & Parser Rekap Jadi
// ─────────────────────────────────────────────────────────────────────────────
const SUMMARY_PAYROLL_HEADERS = [
  "Periode (YYYY-MM) (Wajib)",
  "Kode_atau_Nama_Karyawan (Wajib)",
  "Gaji_Pokok (Wajib)",
  "Total_Lembur (Opsional)",
  "Total_Tunjangan_Bonus (Opsional)",
  "Total_Potongan_Izin (Opsional)",
  "Total_Potongan_Mangkir (Opsional)",
  "Potongan_Lainnya (Opsional)",
  "Total_Gaji_Bersih (Wajib)",
  "Tanggal_Bayar (YYYY-MM-DD) (Opsional)",
  "Catatan (Opsional)",
] as const;

export async function buildSummaryPayrollTemplateBuffer(
  employees: FinanceEmployee[],
  options: { referenceDate?: Date } = {}
): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ZONTRA Finance Payroll";

  const refDate = options.referenceDate ?? new Date();
  const currentPeriod = `${refDate.getUTCFullYear()}-${String(refDate.getUTCMonth() + 1).padStart(2, "0")}`;
  const todayIso = `${refDate.getUTCFullYear()}-${String(refDate.getUTCMonth() + 1).padStart(2, "0")}-${String(refDate.getUTCDate()).padStart(2, "0")}`;
  const periodOptions = buildRecentPeriodOptions(refDate);
  const eligibleEmployees = employees.filter(
    (e) => e.is_active && e.ikut_penggajian !== false
  );
  const empChoices = (eligibleEmployees.length > 0 ? eligibleEmployees : employees).map(
    (e) => `${e.kode_karyawan} - ${e.nama}`
  );
  const sampleEmp = empChoices[0] || "EMP-001 - Contoh Teknisi";

  const wsData = wb.addWorksheet("Data_Gaji_Rekap", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  wsData.columns = [
    { width: 22 },
    { width: 32 },
    { width: 18 },
    { width: 18 },
    { width: 22 },
    { width: 20 },
    { width: 22 },
    { width: 18 },
    { width: 22 },
    { width: 24 },
    { width: 36 },
  ];

  const headerRow = wsData.addRow([...SUMMARY_PAYROLL_HEADERS]);
  styleHeaderRow(headerRow, {
    1: `Wajib format YYYY-MM (contoh: ${currentPeriod}).`,
    2: "Pilih karyawan dari dropdown Master Karyawan.",
    3: "Nominal Gaji Pokok (angka >= 0 tanpa Rp).",
    4: "Total uang lembur bulan tersebut.",
    5: "Total tunjangan/bonus/insentif.",
    6: "Total nominal potongan izin.",
    7: "Total nominal potongan mangkir.",
    8: "Total potongan lainnya (kasbon/denda).",
    9: "Nominal Take Home Pay akhir. Sistem akan memvalidasi penjumlahan rincian vs kolom ini.",
    10: `Opsional YYYY-MM-DD (contoh: ${todayIso}). Jika terisi, bisa langsung berstatus Dibayar.`,
    11: "Opsional. Catatan tambahan.",
  });

  const exRow = wsData.addRow([
    currentPeriod,
    sampleEmp,
    3000000,
    300000,
    200000,
    100000,
    0,
    0,
    3400000,
    todayIso,
    "[CONTOH] Hapus baris kuning ini sebelum upload (otomatis diabaikan)",
  ]);
  styleExampleRow(exRow);

  const wsGuide = wb.addWorksheet("Panduan_Pengisian");
  wsGuide.columns = [{ width: 30 }, { width: 18 }, { width: 82 }, { width: 28 }];
  wsGuide.addRow(["Kolom", "Status", "Aturan Validasi Sistem ZONTRA (Skenario 2 - Rekap Jadi)", "Contoh"]);
  wsGuide.addRows([
    [
      "Validasi Konsistensi",
      "Wajib Cek",
      "Sistem membandingkan (Gaji_Pokok + Total_Lembur + Total_Tunjangan_Bonus - Semua Potongan) dengan Total_Gaji_Bersih dan memberi peringatan jika selisih.",
      "3.400.000",
    ],
    [
      "Tanggal_Bayar",
      "Opsional",
      "Isi format YYYY-MM-DD apabila gaji sudah dibayarkan.",
      todayIso,
    ],
  ]);

  const wsRef = wb.addWorksheet("Referensi_Opsi", { state: "veryHidden" });
  wsRef.getCell("A1").value = "PERIODE";
  wsRef.getCell("B1").value = "KARYAWAN_AKTIF";
  periodOptions.forEach((p, idx) => {
    wsRef.getCell(`A${idx + 2}`).value = p;
  });
  (empChoices.length ? empChoices : ["EMP-001 - Contoh"]).forEach((emp, idx) => {
    wsRef.getCell(`B${idx + 2}`).value = emp;
  });
  await wsRef.protect("zontra-ref-lock", { selectLockedCells: true });

  const periodEnd = periodOptions.length + 1;
  const empEnd = Math.max(empChoices.length, 1) + 1;

  for (let r = 2; r <= TEMPLATE_VALIDATION_MAX_ROW; r++) {
    wsData.getCell(`A${r}`).dataValidation = {
      type: "list",
      allowBlank: false,
      formulae: [`=Referensi_Opsi!$A$2:$A$${periodEnd}`],
      showErrorMessage: true,
      errorTitle: "Periode Tidak Valid",
      error: "Gunakan format YYYY-MM (contoh: 2026-12).",
    };
    wsData.getCell(`B${r}`).dataValidation = {
      type: "list",
      allowBlank: false,
      formulae: [`=Referensi_Opsi!$B$2:$B$${empEnd}`],
      showErrorMessage: true,
      errorTitle: "Karyawan Tidak Terdaftar",
      error: "Pilih karyawan dari daftar dropdown.",
    };
    wsData.getCell(`A${r}`).numFmt = "@";
    ["C", "D", "E", "F", "G", "H", "I"].forEach((col) => {
      wsData.getCell(`${col}${r}`).numFmt = "#,##0";
    });
  }

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function downloadSummaryPayrollTemplate(employees: FinanceEmployee[]): Promise<void> {
  const buf = await buildSummaryPayrollTemplateBuffer(employees);
  triggerBufferDownload(buf, "Template_Gaji_Rekap_Jadi_ZONTRA.xlsx");
}

export function parseAndValidateSummaryPayrollExcel(
  buffer: ArrayBuffer | Uint8Array,
  employees: FinanceEmployee[],
  existingEntries: FinancePayrollEntry[],
  options: { includeExampleRows?: boolean } = {}
): PayrollExcelParseResult {
  const { sheetName, headerMap, dataRows } = readSheetRows(buffer, ["Data_Gaji_Rekap"]);

  const hasPeriodCol = headerMap.has("periode") || headerMap.has("periode_yyyymm");
  const hasEmpCol =
    headerMap.has("kode_atau_nama_karyawan") ||
    headerMap.has("karyawan") ||
    headerMap.has("kode_karyawan");
  const hasNetCol = headerMap.has("total_gaji_bersih") || headerMap.has("gaji_bersih");

  if (!hasPeriodCol || !hasEmpCol || !hasNetCol) {
    throw new Error(
      "Header template Rekap Jadi tidak valid. Pastikan terdapat kolom Periode (YYYY-MM), Kode_atau_Nama_Karyawan, dan Total_Gaji_Bersih."
    );
  }

  const existingByKey = new Map<string, FinancePayrollEntry>();
  for (const e of existingEntries) {
    existingByKey.set(`${e.employee_id}::${e.periode_bulan}`, e);
  }

  const seenInFile = new Set<string>();
  const rows: ExcelValidationRow<PayrollParsedRowItem>[] = [];
  const validItems: PayrollParsedRowItem[] = [];
  let skippedExampleCount = 0;
  let duplicateCount = 0;
  let discrepancyCount = 0;
  let totalBudget = 0;

  for (const { rowNumber, cells } of dataRows) {
    const rawPeriod = pickCell(cells, headerMap, ["periode", "periode_yyyymm"]);
    const rawEmp = cellToTrimmedString(
      pickCell(cells, headerMap, ["kode_atau_nama_karyawan", "karyawan", "kode_karyawan"])
    );
    const rawGapok = pickCell(cells, headerMap, ["gaji_pokok"]);
    const rawLembur = pickCell(cells, headerMap, ["total_lembur"]);
    const rawBonus = pickCell(cells, headerMap, ["total_tunjangan_bonus", "tunjangan_bonus", "bonus"]);
    const rawPotIzin = pickCell(cells, headerMap, ["total_potongan_izin", "potongan_izin"]);
    const rawPotMangkir = pickCell(cells, headerMap, ["total_potongan_mangkir", "potongan_mangkir"]);
    const rawPotLain = pickCell(cells, headerMap, ["potongan_lainnya"]);
    const rawNet = pickCell(cells, headerMap, ["total_gaji_bersih", "gaji_bersih"]);
    const rawPayDate = pickCell(cells, headerMap, ["tanggal_bayar"]);
    const rawNotes = cellToTrimmedString(pickCell(cells, headerMap, ["catatan", "keterangan"]));

    if (!options.includeExampleRows && isTemplateExampleMarker(rawEmp, rawNotes)) {
      skippedExampleCount += 1;
      continue;
    }

    const errors: string[] = [];
    const periodRes = parseStrictPeriodMonth(rawPeriod);
    if (periodRes.error) errors.push(periodRes.error);

    const empRes = matchEmployeeFromInput(rawEmp, employees);
    if (empRes.error) errors.push(empRes.error);

    const gapokRes = parseStrictNonNegativeNumber(rawGapok, "Gaji_Pokok");
    if (gapokRes.error) errors.push(gapokRes.error);

    const lemburRes = parseStrictNonNegativeNumber(rawLembur, "Total_Lembur", { allowEmptyDefault: 0 });
    if (lemburRes.error) errors.push(lemburRes.error);

    const bonusRes = parseStrictNonNegativeNumber(rawBonus, "Total_Tunjangan_Bonus", { allowEmptyDefault: 0 });
    if (bonusRes.error) errors.push(bonusRes.error);

    const potIzinRes = parseStrictNonNegativeNumber(rawPotIzin, "Total_Potongan_Izin", {
      allowEmptyDefault: 0,
    });
    if (potIzinRes.error) errors.push(potIzinRes.error);

    const potMangkirRes = parseStrictNonNegativeNumber(rawPotMangkir, "Total_Potongan_Mangkir", {
      allowEmptyDefault: 0,
    });
    if (potMangkirRes.error) errors.push(potMangkirRes.error);

    const potLainRes = parseStrictNonNegativeNumber(rawPotLain, "Potongan_Lainnya", {
      allowEmptyDefault: 0,
    });
    if (potLainRes.error) errors.push(potLainRes.error);

    const netRes = parseStrictNonNegativeNumber(rawNet, "Total_Gaji_Bersih");
    if (netRes.error) errors.push(netRes.error);

    let payDateIso: string | null = null;
    if (cellToTrimmedString(rawPayDate) !== "" || rawPayDate instanceof Date || typeof rawPayDate === "number") {
      const dateRes = parseStrictIsoDate(rawPayDate);
      if (dateRes.error) errors.push(`Tanggal_Bayar: ${dateRes.error}`);
      else payDateIso = dateRes.value;
    }

    let existingMatch: FinancePayrollEntry | undefined;
    if (empRes.employee && periodRes.value) {
      const key = `${empRes.employee.id}::${periodRes.value}`;
      if (seenInFile.has(key)) {
        errors.push(`Duplikat karyawan ${empRes.employee.kode_karyawan} di periode ${periodRes.value} dalam file Excel.`);
      }
      seenInFile.add(key);
      existingMatch = existingByKey.get(key);
    }

    const isValid =
      errors.length === 0 &&
      periodRes.value !== null &&
      empRes.employee !== null &&
      gapokRes.value !== null &&
      netRes.value !== null;

    let parsed: PayrollParsedRowItem | null = null;
    if (isValid && empRes.employee && periodRes.value) {
      const emp = empRes.employee;
      const totalPenerimaan = Math.round(
        gapokRes.value! + (lemburRes.value || 0) + (bonusRes.value || 0)
      );
      const totalPotongan = Math.round(
        (potIzinRes.value || 0) + (potMangkirRes.value || 0) + (potLainRes.value || 0)
      );
      const expectedNet = Math.max(0, totalPenerimaan - totalPotongan);
      const actualNet = Math.round(netRes.value!);
      const diff = actualNet - expectedNet;
      const hasDiscrepancy = Math.abs(diff) > 1;
      const discrepancyNote = hasDiscrepancy
        ? `Selisih hitung: Rincian=${expectedNet.toLocaleString("id-ID")}, Rekap Excel=${actualNet.toLocaleString("id-ID")} (Selisih Rp ${diff.toLocaleString("id-ID")})`
        : null;

      if (hasDiscrepancy) discrepancyCount += 1;
      const isDup = Boolean(existingMatch);
      if (isDup) duplicateCount += 1;
      totalBudget += actualNet;

      parsed = {
        employee: emp,
        periode_bulan: periodRes.value,
        gaji_pokok: gapokRes.value!,
        jam_lembur: 0,
        tarif_lembur_per_jam: emp.tarif_lembur_per_jam,
        total_lembur: lemburRes.value || 0,
        tunjangan_bonus: bonusRes.value || 0,
        hari_izin: 0,
        tarif_potongan_izin: emp.potongan_izin_per_hari,
        total_potongan_izin: potIzinRes.value || 0,
        hari_mangkir: 0,
        tarif_potongan_mangkir: emp.potongan_mangkir_per_hari,
        total_potongan_mangkir: potMangkirRes.value || 0,
        potongan_lainnya: potLainRes.value || 0,
        total_penerimaan: totalPenerimaan,
        total_potongan: totalPotongan,
        total_gaji_bersih: actualNet,
        metode_pembayaran: emp.metode_pembayaran,
        info_rekening: emp.info_rekening || null,
        tanggal_bayar: payDateIso,
        import_scenario: "rekap_jadi",
        catatan: rawNotes || null,
        has_discrepancy: hasDiscrepancy,
        discrepancy_note: discrepancyNote,
        isDuplicateExisting: isDup,
        existingEntryId: existingMatch?.id,
      };
      validItems.push(parsed);
    }

    rows.push({
      rowNumber,
      rawPreview: {
        periode: periodRes.value || cellToTrimmedString(rawPeriod) || "-",
        karyawan: empRes.employee
          ? `${empRes.employee.kode_karyawan} - ${empRes.employee.nama}`
          : rawEmp || "-",
        gaji_bersih: parsed ? parsed.total_gaji_bersih : 0,
        selisih: parsed?.has_discrepancy ? parsed.discrepancy_note || "Selisih" : "Sesuai",
        status_duplikat: parsed?.isDuplicateExisting ? "Duplikat Periode" : "Baru",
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
    duplicateCount,
    discrepancyCount,
    totalBudget,
    totalAmount: totalBudget,
    rows,
    validItems,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Import Rincian Omzet & Modal (HPP) untuk Arus Kas Terpadu
// ─────────────────────────────────────────────────────────────────────────────
const REVENUE_HEADERS = [
  "Tanggal (Wajib)",
  "Nomor_Nota_Unik (Wajib)",
  "Jenis_Dokumen (Opsional)",
  "Nama_Pelanggan (Wajib)",
  "Kategori_Transaksi (Wajib)",
  "Nama_Item_atau_Jasa (Wajib)",
  "Qty (Wajib)",
  "Harga_Jual_Satuan (Wajib)",
  "Harga_Modal_HPP_Satuan (Wajib)",
  "Metode_Pembayaran (Wajib)",
  "Catatan (Opsional)",
] as const;

const REVENUE_DOC_TYPE_OPTIONS = ["Struk A6", "Invoice A4"] as const;
const REVENUE_CATEGORY_OPTIONS = ["Jasa Servis", "Penjualan Barang"] as const;
const REVENUE_PAYMENT_OPTIONS = ["Tunai", "Transfer Bank", "QRIS"] as const;

export async function buildRevenueImportTemplateBuffer(
  options: { referenceDate?: Date } = {}
): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ZONTRA Finance";

  const refDate = options.referenceDate ?? new Date();
  const yyyy = refDate.getUTCFullYear();
  const mm = String(refDate.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(refDate.getUTCDate()).padStart(2, "0");
  const todayIso = `${yyyy}-${mm}-${dd}`;
  const excelUtcDate = new Date(Date.UTC(yyyy, refDate.getUTCMonth(), refDate.getUTCDate()));

  const wsData = wb.addWorksheet("Data_Omzet_HPP", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  wsData.columns = [
    { width: 18 },
    { width: 26 },
    { width: 18 },
    { width: 26 },
    { width: 22 },
    { width: 34 },
    { width: 12 },
    { width: 22 },
    { width: 24 },
    { width: 22 },
    { width: 34 },
  ];

  const headerRow = wsData.addRow([...REVENUE_HEADERS]);
  styleHeaderRow(headerRow, {
    1: `Wajib format YYYY-MM-DD (contoh: ${todayIso}).`,
    2: "Nomor Struk/Invoice unik (baris dengan Nomor_Nota_Unik sama akan digabung dalam 1 nota).",
    3: "Pilih dari dropdown: Struk A6 atau Invoice A4.",
    4: "Nama pelanggan / perusahaan.",
    5: "Pilih dari dropdown: Jasa Servis atau Penjualan Barang.",
    6: "Nama sparepart/barang atau deskripsi jasa servis.",
    7: "Jumlah unit (>= 1).",
    8: "Harga jual per satuan (angka >= 0 tanpa Rp).",
    9: "Harga modal/HPP per satuan (isi 0 untuk jasa murni).",
    10: "Pilih dari dropdown: Tunai, Transfer Bank, atau QRIS.",
    11: "Opsional.",
  });

  const ex1 = wsData.addRow([
    excelUtcDate,
    `IMP-SVC-${yyyy}${mm}01`,
    "Struk A6",
    "Budi Santoso",
    "Jasa Servis",
    "[CONTOH] Jasa Ganti LCD & Cleaning Laptop",
    1,
    350000,
    180000,
    "QRIS",
    "[CONTOH] Hapus baris kuning ini sebelum upload",
  ]);
  styleExampleRow(ex1);

  const wsGuide = wb.addWorksheet("Panduan_Pengisian");
  wsGuide.columns = [{ width: 30 }, { width: 18 }, { width: 82 }, { width: 28 }];
  wsGuide.addRow(["Kolom", "Status", "Aturan Validasi Import Omzet & Modal (HPP) ZONTRA", "Contoh"]);
  wsGuide.addRows([
    [
      "Nomor_Nota_Unik",
      "Wajib",
      "Anti-duplikasi: Jika nomor nota sudah pernah dibuat lewat POS atau pernah diimpor sebelumnya, nota otomatis ditolak/dilewati agar omzet & HPP tidak dobel.",
      "IMP-SVC-20261201",
    ],
    [
      "Harga_Modal_HPP_Satuan",
      "Wajib",
      "Digunakan menghitung Beban Modal (HPP) dan Laba Kotor secara akurat di Ringkasan Keuangan.",
      "180000",
    ],
  ]);

  const wsRef = wb.addWorksheet("Referensi_Opsi", { state: "veryHidden" });
  wsRef.getCell("A1").value = "JENIS_DOKUMEN";
  wsRef.getCell("B1").value = "KATEGORI_TRANSAKSI";
  wsRef.getCell("C1").value = "METODE_PEMBAYARAN";
  REVENUE_DOC_TYPE_OPTIONS.forEach((v, i) => {
    wsRef.getCell(`A${i + 2}`).value = v;
  });
  REVENUE_CATEGORY_OPTIONS.forEach((v, i) => {
    wsRef.getCell(`B${i + 2}`).value = v;
  });
  REVENUE_PAYMENT_OPTIONS.forEach((v, i) => {
    wsRef.getCell(`C${i + 2}`).value = v;
  });
  await wsRef.protect("zontra-ref-lock", { selectLockedCells: true });

  for (let r = 2; r <= TEMPLATE_VALIDATION_MAX_ROW; r++) {
    wsData.getCell(`C${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`=Referensi_Opsi!$A$2:$A$${REVENUE_DOC_TYPE_OPTIONS.length + 1}`],
    };
    wsData.getCell(`E${r}`).dataValidation = {
      type: "list",
      allowBlank: false,
      formulae: [`=Referensi_Opsi!$B$2:$B$${REVENUE_CATEGORY_OPTIONS.length + 1}`],
    };
    wsData.getCell(`J${r}`).dataValidation = {
      type: "list",
      allowBlank: false,
      formulae: [`=Referensi_Opsi!$C$2:$C$${REVENUE_PAYMENT_OPTIONS.length + 1}`],
    };
    wsData.getCell(`A${r}`).numFmt = "yyyy-mm-dd";
    ["H", "I"].forEach((col) => {
      wsData.getCell(`${col}${r}`).numFmt = "#,##0";
    });
  }

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function downloadRevenueImportTemplate(): Promise<void> {
  const buf = await buildRevenueImportTemplateBuffer();
  triggerBufferDownload(buf, "Template_Import_Omzet_HPP_ZONTRA.xlsx");
}

function normalizeRevenuePaymentMethod(raw: string): "Tunai" | "Transfer" | "QRIS" | null {
  const low = raw.trim().toLowerCase();
  if (!low) return null;
  if (low === "tunai" || low === "cash") return "Tunai";
  if (low === "transfer" || low === "transfer bank" || low === "bca" || low === "mandiri") {
    return "Transfer";
  }
  if (low === "qris") return "QRIS";
  return null;
}

function normalizeRevenueCategory(raw: string): { label: string; invoiceType: InvoiceTransactionType } | null {
  const low = raw.trim().toLowerCase();
  if (!low) return null;
  if (low.includes("jasa") || low.includes("servis") || low.includes("service")) {
    return { label: "Jasa Servis", invoiceType: "jasa" };
  }
  if (low.includes("barang") || low.includes("penjualan") || low.includes("produk")) {
    return { label: "Penjualan Barang", invoiceType: "penjualan" };
  }
  return null;
}

export function parseAndValidateRevenueExcel(
  buffer: ArrayBuffer | Uint8Array,
  existingInvoices: FinanceInvoice[],
  options: { includeExampleRows?: boolean } = {}
): RevenueExcelParseResult {
  const { sheetName, headerMap, dataRows } = readSheetRows(buffer, ["Data_Omzet_HPP"]);

  const hasDate = headerMap.has("tanggal");
  const hasNota = headerMap.has("nomor_nota_unik") || headerMap.has("nomor_nota");
  const hasItem = headerMap.has("nama_item_atau_jasa") || headerMap.has("nama_item");
  const hasSell = headerMap.has("harga_jual_satuan") || headerMap.has("harga_jual");

  if (!hasDate || !hasNota || !hasItem || !hasSell) {
    throw new Error(
      "Header template Import Omzet & HPP tidak sesuai. Pastikan kolom Tanggal, Nomor_Nota_Unik, Nama_Item_atau_Jasa, dan Harga_Jual_Satuan tersedia."
    );
  }

  const existingNumbers = new Set(
    existingInvoices.map((i) => String(i.invoice_number || "").trim().toLowerCase())
  );
  const existingRefs = new Set(
    existingInvoices
      .map((i) => String(i.source_ref_key || "").trim().toLowerCase())
      .filter(Boolean)
  );
  const existingSigs = new Set(
    existingInvoices
      .filter((i) => i.status !== "void")
      .map(
        (i) =>
          `${String(i.date || "").slice(0, 10)}|${String(i.customer_name || "").trim().toLowerCase()}|${Math.round(Number(i.grand_total) || 0)}`
      )
  );

  interface GroupedAcc {
    firstRowNumber: number;
    date: string;
    invoice_number: string;
    document_category: InvoiceDocumentCategory;
    customer_name: string;
    payment_method: "Tunai" | "Transfer" | "QRIS";
    notes: string | null;
    items: RevenueInvoiceImportPayload["items"];
    errors: string[];
  }

  const grouped = new Map<string, GroupedAcc>();
  let skippedExampleCount = 0;
  let totalLineRows = 0;

  for (const { rowNumber, cells } of dataRows) {
    const rawDate = pickCell(cells, headerMap, ["tanggal"]);
    const rawNota = cellToTrimmedString(pickCell(cells, headerMap, ["nomor_nota_unik", "nomor_nota"]));
    const rawDocType = cellToTrimmedString(pickCell(cells, headerMap, ["jenis_dokumen"]));
    const rawCustomer = cellToTrimmedString(pickCell(cells, headerMap, ["nama_pelanggan", "pelanggan"]));
    const rawCategory = cellToTrimmedString(pickCell(cells, headerMap, ["kategori_transaksi", "kategori"]));
    const rawItem = cellToTrimmedString(pickCell(cells, headerMap, ["nama_item_atau_jasa", "nama_item"]));
    const rawQty = pickCell(cells, headerMap, ["qty", "jumlah"]);
    const rawSell = pickCell(cells, headerMap, ["harga_jual_satuan", "harga_jual"]);
    const rawHpp = pickCell(cells, headerMap, ["harga_modal_hpp_satuan", "harga_modal_hpp", "hpp"]);
    const rawMethod = cellToTrimmedString(pickCell(cells, headerMap, ["metode_pembayaran", "metode"]));
    const rawNotes = cellToTrimmedString(pickCell(cells, headerMap, ["catatan", "keterangan"]));

    if (!options.includeExampleRows && isTemplateExampleMarker(rawItem, rawNotes)) {
      skippedExampleCount += 1;
      continue;
    }

    totalLineRows += 1;
    const rowErrors: string[] = [];

    const dateRes = parseStrictIsoDate(rawDate);
    if (dateRes.error) rowErrors.push(dateRes.error);
    if (!rawNota) rowErrors.push("Nomor_Nota_Unik wajib diisi");
    if (!rawCustomer) rowErrors.push("Nama_Pelanggan wajib diisi");
    if (!rawItem) rowErrors.push("Nama_Item_atau_Jasa wajib diisi");

    const catRes = normalizeRevenueCategory(rawCategory);
    if (!catRes) {
      rowErrors.push(`Kategori_Transaksi "${rawCategory}" tidak valid (gunakan: Jasa Servis atau Penjualan Barang)`);
    }

    const qtyRes = parseStrictNonNegativeNumber(rawQty, "Qty", { strictlyPositive: true });
    if (qtyRes.error) rowErrors.push(qtyRes.error);

    const sellRes = parseStrictNonNegativeNumber(rawSell, "Harga_Jual_Satuan");
    if (sellRes.error) rowErrors.push(sellRes.error);

    const hppRes = parseStrictNonNegativeNumber(rawHpp, "Harga_Modal_HPP_Satuan", {
      allowEmptyDefault: 0,
    });
    if (hppRes.error) rowErrors.push(hppRes.error);

    const methodRes = normalizeRevenuePaymentMethod(rawMethod);
    if (!methodRes) {
      rowErrors.push(`Metode_Pembayaran "${rawMethod}" tidak valid (gunakan: Tunai, Transfer Bank, QRIS)`);
    }

    const docCat: InvoiceDocumentCategory =
      rawDocType.toLowerCase().includes("invoice") ? "invoice" : "struk";

    const groupKey = (rawNota || `ROW-${rowNumber}`).trim().toLowerCase();
    const existingGroup = grouped.get(groupKey);
    if (!existingGroup) {
      grouped.set(groupKey, {
        firstRowNumber: rowNumber,
        date: dateRes.value || cellToTrimmedString(rawDate) || "-",
        invoice_number: rawNota || `ROW-${rowNumber}`,
        document_category: docCat,
        customer_name: rawCustomer || "-",
        payment_method: methodRes || "Tunai",
        notes: rawNotes || null,
        items:
          catRes && qtyRes.value !== null && sellRes.value !== null && hppRes.value !== null
            ? [
                {
                  product_name: rawItem,
                  quantity: qtyRes.value,
                  selling_price: sellRes.value,
                  purchase_price: hppRes.value,
                  kategori_transaksi: catRes.label,
                },
              ]
            : [],
        errors: [...rowErrors],
      });
    } else {
      if (dateRes.value && existingGroup.date !== dateRes.value) {
        rowErrors.push(`Baris ${rowNumber}: Tanggal berbeda dalam Nomor_Nota_Unik yang sama`);
      }
      if (rowErrors.length > 0) {
        existingGroup.errors.push(...rowErrors);
      } else if (catRes && qtyRes.value !== null && sellRes.value !== null && hppRes.value !== null) {
        existingGroup.items.push({
          product_name: rawItem,
          quantity: qtyRes.value,
          selling_price: sellRes.value,
          purchase_price: hppRes.value,
          kategori_transaksi: catRes.label,
        });
      }
    }
  }

  const rows: ExcelValidationRow<RevenueInvoiceImportPayload>[] = [];
  const validDocuments: RevenueInvoiceImportPayload[] = [];
  let duplicateDocumentCount = 0;
  let totalRevenue = 0;
  let totalHpp = 0;

  for (const grp of grouped.values()) {
    const subtotal = grp.items.reduce(
      (sum, it) => sum + Math.round(it.quantity * it.selling_price),
      0
    );
    const grpHpp = grp.items.reduce(
      (sum, it) => sum + Math.round(it.quantity * it.purchase_price),
      0
    );
    const hasGoods = grp.items.some((it) => it.kategori_transaksi === "Penjualan Barang");
    const invoiceType: InvoiceTransactionType = hasGoods ? "penjualan" : "jasa";
    const sourceRefKey = `excel-rev-${grp.invoice_number.trim().toLowerCase()}`;
    const sig = `${String(grp.date).slice(0, 10)}|${grp.customer_name.trim().toLowerCase()}|${Math.round(subtotal)}`;

    let dupReason: string | undefined;
    if (
      existingNumbers.has(grp.invoice_number.trim().toLowerCase()) ||
      existingRefs.has(sourceRefKey)
    ) {
      dupReason = `Nomor nota "${grp.invoice_number}" sudah terdaftar di sistem (POS / Import sebelumnya).`;
    } else if (grp.errors.length === 0 && existingSigs.has(sig)) {
      dupReason = `Transaksi pada ${grp.date} atas nama "${grp.customer_name}" dengan nominal Rp ${subtotal.toLocaleString("id-ID")} sudah tercatat.`;
    }

    const errors = [...grp.errors];
    if (dupReason) {
      duplicateDocumentCount += 1;
      errors.push(dupReason);
    }

    const isValid = errors.length === 0 && grp.items.length > 0;
    const payload: RevenueInvoiceImportPayload | null = isValid
      ? {
          date: grp.date,
          invoice_number: grp.invoice_number,
          document_category: grp.document_category,
          invoice_type: invoiceType,
          customer_name: grp.customer_name,
          payment_method: grp.payment_method,
          source_ref_key: sourceRefKey,
          notes: grp.notes,
          subtotal,
          total_hpp: grpHpp,
          grand_total: subtotal,
          isDuplicateExisting: false,
          items: grp.items,
        }
      : null;

    if (payload) {
      validDocuments.push(payload);
      totalRevenue += payload.grand_total;
      totalHpp += payload.total_hpp;
    }

    rows.push({
      rowNumber: grp.firstRowNumber,
      rawPreview: {
        date: grp.date,
        invoice_number: grp.invoice_number,
        customer_name: grp.customer_name,
        item_count: `${grp.items.length} item`,
        grand_total: subtotal,
        total_hpp: grpHpp,
        payment_method: grp.payment_method,
      },
      parsed: payload,
      errors,
      isValid,
    });
  }

  return {
    sheetName,
    totalLineRows,
    totalDocuments: rows.length,
    validDocumentCount: validDocuments.length,
    duplicateDocumentCount,
    errorCount: rows.length - validDocuments.length,
    skippedExampleCount,
    rows,
    validDocuments,
    totalRevenue,
    totalHpp,
  };
}
