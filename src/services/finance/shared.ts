import { supabase } from "@/integrations/supabase/client";
import { runSupabaseQuery, withRetry } from "@/lib/resilientFetch";

export async function assertCurrentUserIsTechnician(): Promise<void> {
  const { data: authData } = await supabase.auth.getUser();
  const uid = authData?.user?.id;
  if (!uid) {
    throw new Error(
      "Akses Ditolak: Sesi tidak valid. Hanya role Teknisi yang diizinkan memperbarui progres pengerjaan tiket servis."
    );
  }
  const { data: roleRows, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", uid);
  if (error) {
    throw new Error(
      "Akses Ditolak: Gagal memverifikasi role akun Anda."
    );
  }
  const userRoles = (roleRows || []).map((r: any) => String(r.role || "").toLowerCase());
  const isStrictTech =
    userRoles.includes("technician") &&
    !userRoles.includes("admin") &&
    !userRoles.includes("owner") &&
    !userRoles.includes("finance");
  if (!isStrictTech) {
    throw new Error(
      "Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui progres pengerjaan tiket servis."
    );
  }
}

export async function assertCurrentUserCanEditTicketEstimation(): Promise<{
  isOwner: boolean;
  isTechnician: boolean;
}> {
  const { data: authData } = await supabase.auth.getUser();
  const uid = authData?.user?.id;
  if (!uid) {
    throw new Error(
      "Akses Ditolak: Sesi tidak valid. Silakan login kembali."
    );
  }
  const { data: roleRows, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", uid);
  if (error) {
    throw new Error("Akses Ditolak: Gagal memverifikasi role akun Anda.");
  }
  const userRoles = (roleRows || []).map((r: any) =>
    String(r.role || "").toLowerCase()
  );
  if (userRoles.includes("owner")) {
    return { isOwner: true, isTechnician: false };
  }
  const isStrictTech =
    userRoles.includes("technician") &&
    !userRoles.includes("admin") &&
    !userRoles.includes("owner") &&
    !userRoles.includes("finance");
  if (isStrictTech) {
    return { isOwner: false, isTechnician: true };
  }
  throw new Error(
    "Akses Ditolak: Hanya role Teknisi atau Owner yang diizinkan mengubah tindakan perbaikan & estimasi tiket servis."
  );
}

export const STANDARD_INVENTORY_CATEGORIES = [
  "Sparepart",
  "Jasa",
  "Licensi",
  "Aksesoris",
  "Barang Habis Pakai",
  "Lainnya",
] as const;

export const CATEGORY_SKU_PREFIX_MAP: Record<string, string> = {
  sparepart: "SRP",
  jasa: "JSA",
  licensi: "LCS",
  lisensi: "LCS",
  aksesoris: "AKS",
  "barang habis pakai": "BHP",
  konsumabel: "KSM",
  produk: "PRD",
  unit: "PRD",
};

export function getCategorySkuPrefix(category?: string | null): string {
  const raw = (category || "").trim();
  const lower = raw.toLowerCase();
  if (!lower) return "BRG";
  if (CATEGORY_SKU_PREFIX_MAP[lower]) return CATEGORY_SKU_PREFIX_MAP[lower];

  const words = raw
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  let code = "";
  if (words.length >= 3) {
    code = `${words[0][0]}${words[1][0]}${words[2][0]}`;
  } else if (words.length === 2) {
    code =
      words[0].length >= 2
        ? `${words[0].slice(0, 2)}${words[1][0]}`
        : `${words[0][0]}${words[1].slice(0, 2)}`;
  } else if (words.length === 1) {
    code = words[0].slice(0, 3);
  }
  code = code.padEnd(3, "X").slice(0, 3);

  const reserved = new Set(Object.values(CATEGORY_SKU_PREFIX_MAP));
  if (reserved.has(code)) {
    code = `K${code.slice(0, 2)}`;
  }
  return code;
}

export function generateNextSkuForCategory(
  category: string,
  existingProducts: Array<{ sku?: string | null; category?: string | null }> = []
): string {
  const basePrefix = getCategorySkuPrefix(category);
  const normCategory = (category || "").trim().toLowerCase();

  // Guarantee the selected prefix is NOT already owned by another category
  let prefix = basePrefix;
  let suffixAttempt = 1;
  while (
    existingProducts.some((p) => {
      const pCat = (p.category || "").trim().toLowerCase();
      const pSku = (p.sku || "").trim().toUpperCase();
      return (
        pCat &&
        normCategory &&
        pCat !== normCategory &&
        pSku.startsWith(`${prefix}-`)
      );
    })
  ) {
    suffixAttempt += 1;
    prefix = `${basePrefix.slice(0, 2)}${suffixAttempt}`;
    if (suffixAttempt > 99) break;
  }

  const regex = new RegExp(`^${prefix}-(\\d+)$`, "i");
  let maxSeq = 0;
  for (const p of existingProducts) {
    const match = (p.sku || "").trim().match(regex);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!Number.isNaN(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }
  let nextSeq = maxSeq + 1;
  const usedSkus = new Set(
    existingProducts.map((p) => (p.sku || "").trim().toUpperCase()).filter(Boolean)
  );
  let candidate = `${prefix}-${String(nextSeq).padStart(4, "0")}`;
  while (usedSkus.has(candidate.toUpperCase())) {
    nextSeq += 1;
    candidate = `${prefix}-${String(nextSeq).padStart(4, "0")}`;
  }
  return candidate;
}

export const STANDARD_UNIT_OPTIONS = [
  "Pcs",
  "Unit",
  "Box",
  "Lisensi",
  "Set",
  "Pack",
] as const;

export const INVENTORY_ITEM_TYPES = [
  "Barang",
  "Produk Penjualan",
  "Sparepart",
  "Jasa",
] as const;

export const EXPENSE_CATEGORIES = [
  "Utilitas & Listrik",
  "Internet & Telp",
  "Gaji Karyawan",
  "Gaji & Uang Makan Staf",
  "Sewa Ruko / Tempat",
  "ATK & Perlengkapan Toko",
  "Kebersihan & Konsumsi",
  "Transport & Ekspedisi",
  "Maintenance & Servis Alat",
  "Lain-lain",
] as const;

export const PAYROLL_POSITIONS = [
  "Owner",
  "Teknisi",
  "Admin",
  "Finance",
  "CS / Kasir",
  "Helper / Magang",
  "Supervisor",
  "Staf",
] as const;

export type PayrollStatus = "Draft" | "Final" | "Dibayar";
export type PayrollImportScenario = "manual" | "data_mentah" | "rekap_jadi";

export interface FinanceEmployee {
  id: string;
  user_id?: string | null;
  kode_karyawan: string;
  nama: string;
  email?: string | null;
  posisi: string;
  gaji_pokok: number;
  tarif_lembur_per_jam: number;
  potongan_izin_per_hari: number;
  potongan_mangkir_per_hari: number;
  metode_pembayaran: string;
  info_rekening?: string | null;
  ikut_penggajian?: boolean;
  salary_configured?: boolean;
  is_active: boolean;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export function mapStaffRoleToPosition(role?: string | null): string {
  switch (String(role || "").trim().toLowerCase()) {
    case "owner":
      return "Owner";
    case "finance":
      return "Finance";
    case "admin":
      return "Admin";
    case "technician":
      return "Teknisi";
    default:
      return "Staf";
  }
}

export function isEmployeeSalaryConfigured(emp: FinanceEmployee): boolean {
  if (emp.salary_configured) return true;
  return (
    Number(emp.gaji_pokok || 0) > 0 ||
    Number(emp.tarif_lembur_per_jam || 0) > 0 ||
    Number(emp.potongan_izin_per_hari || 0) > 0 ||
    Number(emp.potongan_mangkir_per_hari || 0) > 0
  );
}

export interface FinancePayrollEntry {
  id: string;
  employee_id: string;
  kode_karyawan: string;
  nama_karyawan: string;
  posisi: string;
  periode_bulan: string; // YYYY-MM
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
  info_rekening?: string | null;
  status: PayrollStatus;
  tanggal_bayar?: string | null;
  import_scenario?: PayrollImportScenario | null;
  expense_id?: string | null;
  catatan?: string | null;
  has_discrepancy?: boolean;
  discrepancy_note?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export const EXPENSE_PAYMENT_METHODS = [
  "Tunai",
  "Transfer Bank",
  "QRIS",
] as const;

export interface FinanceProduct {
  id: string;
  sku: string | null;
  name: string;
  category: string;
  purchase_price: number;
  selling_price: number;
  stock: number;
  min_stock: number;
  unit: string;
  is_service?: boolean;
  description?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FinanceStockLog {
  id: string;
  product_id: string;
  product_name?: string;
  type: "in" | "out" | "adjustment" | "sale" | "void_return";
  quantity: number;
  current_stock: number;
  notes?: string | null;
  reference_id?: string | null;
  created_at: string;
}

export interface TicketSparepart {
  id: string;
  product_id: string;
  product_name: string;
  sku?: string | null;
  unit?: string | null;
  category?: string | null;
  is_service?: boolean;
  purchase_price: number;
  selling_price: number;
  quantity: number;
  status?: "approved" | "cancelled";
  stock_deducted?: boolean;
  stock_deducted_qty?: number;
  added_at: string;
  added_by?: string;
}

export interface FinanceInvoiceItem {
  id: string;
  invoice_id: string;
  product_id?: string | null;
  sku?: string | null;
  product_name: string;
  unit?: string | null;
  serial_number?: string | null;
  purchase_price: number;
  selling_price: number;
  quantity: number;
  subtotal: number;
  is_from_ticket?: boolean;
  created_at?: string;
}

export interface FinanceDeliveryOrderItem {
  sku?: string | null;
  description: string;
  quantity: number;
  unit?: string;
  serial_number?: string | null;
  notes?: string | null;
}

export type DeliveryOrderSourceType = "struk" | "invoice" | "quotation";

export interface FinanceDeliveryOrder {
  id: string;
  delivery_number: string;
  delivery_category?: InvoiceTransactionType | null;
  source_type?: DeliveryOrderSourceType;
  invoice_id?: string | null;
  invoice_number?: string | null;
  quotation_id?: string | null;
  quotation_number?: string | null;
  source_number?: string | null;
  delivery_date: string;
  recipient_name: string;
  recipient_company?: string | null;
  delivery_address?: string | null;
  contact_person?: string | null;
  contact_phone?: string | null;
  courier_name?: string | null;
  notes?: string | null;
  items: FinanceDeliveryOrderItem[];
  created_by?: string | null;
  author_name?: string | null;
  created_at: string;
  updated_at: string;
}

export type InvoiceDocumentCategory = "struk" | "invoice";
export type InvoiceDocumentFormat = "struk_a6" | "invoice_a4";
export type DocumentCategoryCode = "SVC" | "BRG";

export interface FinanceInvoice {
  id: string;
  invoice_number: string;
  document_category?: InvoiceDocumentCategory | null;
  document_format?: InvoiceDocumentFormat | null;
  invoice_type?: "jasa" | "penjualan" | null;
  quotation_id?: string | null;
  quotation_number?: string | null;
  ticket_id?: string | null;
  ticket_number?: string | null;
  device_info?: string | null;
  date: string;
  customer_id?: string | null;
  customer_name: string;
  customer_company?: string | null;
  customer_phone?: string | null;
  customer_address?: string | null;
  warranty_duration?: number | null;
  warranty_start_date?: string | null;
  warranty_end_date?: string | null;
  warranty_notes?: string | null;
  subtotal: number;
  discount_type: "fixed" | "percent";
  discount_value: number;
  total_discount: number;
  is_tax_active?: boolean;
  tax_type?: string | null;
  tax_rate?: number | null;
  tax_amount?: number | null;
  tax_operation?: "add" | "deduct" | null;
  total_hpp: number;
  grand_total: number;
  payment_method: "Tunai" | "Transfer" | "QRIS";
  amount_paid: number;
  change_amount: number;
  status: "paid" | "void";
  void_reason?: string | null;
  void_at?: string | null;
  void_by?: string | null;
  edited_at?: string | null;
  edited_by?: string | null;
  notes?: string | null;
  source_type?: "pos" | "excel_import" | "manual" | null;
  source_ref_key?: string | null;
  created_by?: string | null;
  author_name?: string | null;
  created_at: string;
  updated_at: string;
  items?: FinanceInvoiceItem[];
}

export interface FinanceExpense {
  id: string;
  date: string;
  title: string;
  category: string;
  amount: number;
  notes?: string | null;
  source_type?: "manual" | "excel_import" | "payroll_sync" | null;
  source_ref_key?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FinanceQuotationItem {
  id: string;
  quotation_id?: string;
  product_id?: string | null;
  description: string;
  quantity: number;
  unit?: string;
  unit_price: number;
  item_discount?: number;
  subtotal: number;
  is_sparepart?: boolean;
  status?: "approved" | "cancelled";
  stock_deducted?: boolean;
  created_at?: string;
}

export interface FinanceQuotation {
  id: string;
  quotation_number: string;
  quotation_type?: "service" | "goods";
  ticket_id?: string | null;
  ticket_number?: string | null;
  date: string;
  valid_until: string;
  customer_id?: string | null;
  customer_name: string;
  customer_company?: string | null;
  customer_phone: string;
  customer_email?: string | null;
  device_info?: string | null;
  serial_number?: string | null;
  accessories?: string | null;
  damage_description?: string | null;
  technician_diagnosis?: string | null;
  digital_signature_url?: string | null;
  signer_name?: string | null;
  signer_role?: string | null;
  items: FinanceQuotationItem[];
  subtotal: number;
  discount_type: "fixed" | "percent";
  discount_value: number;
  total_discount: number;
  is_tax_active?: boolean;
  tax_type?: string | null;
  tax_rate?: number | null;
  tax_amount?: number | null;
  tax_operation?: "add" | "deduct" | null;
  grand_total: number;
  status: "draft" | "sent" | "approved" | "rejected" | "expired" | "invoiced";
  is_converted?: boolean;
  is_invoiced?: boolean;
  invoice_id?: string | null;
  invoice_number?: string | null;
  invoiced_at?: string | null;
  approved_at?: string | null;
  rejected_at?: string | null;
  approval_source?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FinanceSavedCustomer {
  id: string;
  customer_name: string;
  customer_phone: string;
  customer_email?: string | null;
  nama_perusahaan?: string | null;
  customer_address?: string | null;
  created_at?: string;
}

export function normalizePhoneForMatch(phone?: string | null): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("62") && digits.length > 2) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

export function isWalkInCustomer(
  name?: string | null,
  phone?: string | null,
  company?: string | null
): boolean {
  const cleanPhone = normalizePhoneForMatch(phone);
  if (!cleanPhone || cleanPhone.length < 4) return true;
  const cleanName = String(name || "").trim().toLowerCase();
  const cleanCompany = String(company || "").trim();
  const anonymousNames = new Set([
    "",
    "umum",
    "pelanggan umum",
    "pelanggan tunai",
    "walk-in",
    "cash",
  ]);
  return anonymousNames.has(cleanName) && !cleanCompany;
}

export interface FinanceSettings {
  id: string;
  digital_signature_url?: string | null;
  signer_name: string;
  signer_title: string;
  bank_name: string;
  bank_account_number: string;
  bank_account_holder: string;
  updated_at?: string;
}

// ─────────────────────────────────────────────────────────────
// Fallback Local Storage Keys & Default Seed Data
// ─────────────────────────────────────────────────────────────
const STORAGE_PREFIX = "zs_finance_";
export const STORAGE_KEYS = {
  PRODUCTS: `${STORAGE_PREFIX}products`,
  INVOICES: `${STORAGE_PREFIX}invoices`,
  INVOICE_ITEMS: `${STORAGE_PREFIX}invoice_items`,
  STOCK_LOGS: `${STORAGE_PREFIX}stock_logs`,
  EXPENSES: `${STORAGE_PREFIX}expenses`,
  EMPLOYEES: `${STORAGE_PREFIX}employees`,
  PAYROLL_ENTRIES: `${STORAGE_PREFIX}payroll_entries`,
  QUOTATIONS: `${STORAGE_PREFIX}quotations`,
  DELIVERY_ORDERS: `${STORAGE_PREFIX}delivery_orders`,
  SETTINGS: `${STORAGE_PREFIX}settings`,
  SAVED_CUSTOMERS: `${STORAGE_PREFIX}saved_customers`,
  SERVICE_ORDERS: `${STORAGE_PREFIX}service_orders_quotation`,
  UNBILLED_ORDERS: `${STORAGE_PREFIX}unbilled_orders`,
};

export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  id: "default",
  digital_signature_url: null,
  signer_name: "Bambang Harmoko",
  signer_title: "Finance",
  bank_name: "Bank Mandiri",
  bank_account_number: "1490013639838",
  bank_account_holder: "BAMBANG HARMOKO",
};

export function normalizeLegacyBankSettings(s: FinanceSettings): FinanceSettings {
  const num = (s.bank_account_number || "").replace(/\s|-/g, "");
  const name = (s.bank_name || "").trim().toLowerCase();
  if (num === "7815626567" || (name === "bca" && (!num || num === "7815626567"))) {
    return {
      ...s,
      bank_name: "Bank Mandiri",
      bank_account_number: "1490013639838",
      bank_account_holder: "BAMBANG HARMOKO",
    };
  }
  return s;
}

export function formatDateDDMMYYYY(date = new Date()): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}${month}${year}`;
}

export type InvoicePaymentFilter = "all" | "cash" | "transfer" | "qris";
export type InvoiceTransactionType = "jasa" | "penjualan";
export type InvoiceTransactionTypeFilter = "all" | InvoiceTransactionType;

export interface InvoiceQueryFilters {
  search_customer_name?: string;
  search_query?: string;
  document_category?: "all" | InvoiceDocumentCategory;
  payment_method?: InvoicePaymentFilter;
  transaction_type?: InvoiceTransactionTypeFilter;
  status?: "all" | "paid" | "void";
  start_date?: string;
  end_date?: string;
}

export function getInvoiceTicketNumber(
  inv: Pick<FinanceInvoice, "ticket_number" | "notes">
): string | null {
  if (inv.ticket_number && inv.ticket_number.trim()) {
    return inv.ticket_number.trim();
  }
  const match = (inv.notes || "").match(/Tiket Servis\s+#([A-Za-z0-9-]+)/i);
  return match?.[1] || null;
}

export function getInvoiceQuotationNumber(
  inv: Pick<FinanceInvoice, "quotation_number" | "notes">
): string | null {
  if (inv.quotation_number && inv.quotation_number.trim()) {
    return inv.quotation_number.trim();
  }
  const match = (inv.notes || "").match(
    /Ref\.?\s*Penawaran\s*:?\s*(ZS\/OFF-(?:SVC|BRG)\/[0-9]+\/[0-9]+)/i
  );
  return match?.[1] || null;
}

export function getDocumentCategoryCode(
  docNumber?: string | null,
  fallbackType?: "jasa" | "penjualan" | "service" | "goods" | null
): DocumentCategoryCode {
  const code = String(docNumber || "").trim().toUpperCase();
  if (/^ZS\/(?:STR|INV|SJ|OFF)-SVC(?:\/|$)/.test(code)) return "SVC";
  if (/^ZS\/(?:STR|INV|SJ|OFF)-BRG(?:\/|$)/.test(code)) return "BRG";
  if (fallbackType === "jasa" || fallbackType === "service") return "SVC";
  return "BRG";
}

export function getDeliveryOrderTransactionType(
  sj: Pick<
    FinanceDeliveryOrder,
    | "delivery_category"
    | "delivery_number"
    | "source_number"
    | "invoice_number"
    | "quotation_number"
    | "items"
  >
): InvoiceTransactionType {
  const explicit = String(sj.delivery_category || "").toLowerCase().trim();
  if (explicit === "jasa") return "jasa";
  if (explicit === "penjualan") return "penjualan";

  for (const num of [
    sj.delivery_number,
    sj.source_number,
    sj.invoice_number,
    sj.quotation_number,
  ]) {
    const code = String(num || "").toUpperCase();
    if (/^ZS\/(?:STR|INV|SJ|OFF)-SVC(?:\/|$)/.test(code)) return "jasa";
    if (/^ZS\/(?:STR|INV|SJ|OFF)-BRG(?:\/|$)/.test(code)) return "penjualan";
  }

  if (
    (sj.items || []).some(
      (it) =>
        String(it.sku || "").toUpperCase() === "SVC" ||
        /^Jasa\s+(Servis|Perbaikan)/i.test(it.description || "")
    )
  ) {
    return "jasa";
  }

  return "penjualan";
}

export function getInvoiceTransactionType(
  inv: Pick<
    FinanceInvoice,
    | "invoice_number"
    | "invoice_type"
    | "quotation_number"
    | "ticket_id"
    | "ticket_number"
    | "device_info"
    | "notes"
    | "items"
  >
): InvoiceTransactionType {
  const num = String(inv.invoice_number || "").toUpperCase();
  if (/^ZS\/(?:STR|INV)-SVC(?:\/|$)/.test(num)) return "jasa";
  if (/^ZS\/(?:STR|INV)-BRG(?:\/|$)/.test(num)) return "penjualan";

  const explicit = String(inv.invoice_type || "").toLowerCase().trim();
  if (explicit === "jasa" || explicit === "service") return "jasa";
  if (explicit === "penjualan" || explicit === "retail") return "penjualan";

  const quoteRef = getInvoiceQuotationNumber(inv);
  if (quoteRef) {
    if (/^ZS\/OFF-SVC/i.test(quoteRef)) return "jasa";
    if (/^ZS\/OFF-BRG/i.test(quoteRef)) return "penjualan";
  }

  const ticketRef = getInvoiceTicketNumber(inv);
  if (inv.ticket_id || ticketRef || inv.device_info) return "jasa";
  if (
    (inv.items || []).some(
      (it) =>
        it.is_from_ticket ||
        /^Jasa\s+(Perbaikan|Servis)/i.test(it.product_name || "")
    )
  ) {
    return "jasa";
  }
  return "penjualan";
}

export function resolveInvoiceDocumentCategory(
  inv: Pick<
    FinanceInvoice,
    | "document_category"
    | "document_format"
    | "invoice_number"
    | "customer_company"
    | "customer_address"
    | "quotation_number"
    | "is_tax_active"
  >
): InvoiceDocumentCategory {
  if (inv.document_category === "struk") return "struk";
  if (inv.document_category === "invoice") return "invoice";

  const num = String(inv.invoice_number || "").toUpperCase();
  if (/^ZS\/STR(?:-|\/)/.test(num)) return "struk";
  if (/^ZS\/INV-(?:SVC|BRG)(?:\/|$)/.test(num)) return "invoice";

  if (inv.document_format === "invoice_a4") return "invoice";
  if (inv.document_format === "struk_a6") return "struk";

  if (
    inv.customer_company?.trim() ||
    inv.customer_address?.trim() ||
    inv.quotation_number?.trim() ||
    inv.is_tax_active
  ) {
    return "invoice";
  }
  return "struk";
}

export function resolveInvoiceDocumentFormat(
  inv: Pick<
    FinanceInvoice,
    | "document_category"
    | "document_format"
    | "invoice_number"
    | "customer_company"
    | "customer_address"
    | "quotation_number"
    | "is_tax_active"
  >
): InvoiceDocumentFormat {
  return resolveInvoiceDocumentCategory(inv) === "invoice"
    ? "invoice_a4"
    : "struk_a6";
}

export function buildDocumentPrefix(
  docType: "STR" | "INV" | "SJ" | "OFF",
  categoryCode: DocumentCategoryCode,
  date = new Date()
): string {
  return `ZS/${docType}-${categoryCode}/${formatDateDDMMYYYY(date)}/`;
}

export function previewNextInvoiceNumber(
  documentCategory: InvoiceDocumentCategory,
  transactionType: InvoiceTransactionType,
  existingInvoices: FinanceInvoice[] = [],
  date = new Date()
): string {
  const docType = documentCategory === "invoice" ? "INV" : "STR";
  const catCode: DocumentCategoryCode =
    transactionType === "jasa" ? "SVC" : "BRG";
  const prefix = buildDocumentPrefix(docType, catCode, date);
  const local = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
  const codes = [
    ...existingInvoices.map((i) => i.invoice_number),
    ...local.map((i) => i.invoice_number),
  ];
  return `${prefix}${getNextSequenceForPrefix(codes, prefix)}`;
}

export function normalizePaymentMethodFilter(
  method?: string | null
): InvoicePaymentFilter {
  const m = (method || "").toLowerCase().trim();
  if (m === "tunai" || m === "cash") return "cash";
  if (m.includes("transfer")) return "transfer";
  if (m === "qris") return "qris";
  return "all";
}

export function filterInvoicesByParams(
  list: FinanceInvoice[],
  params: InvoiceQueryFilters
): FinanceInvoice[] {
  const custQ = (params.search_customer_name || "").trim().toLowerCase();
  const globalQ = (params.search_query || "").trim().toLowerCase();
  const docCatFilter = params.document_category || "all";
  const paymentFilter = params.payment_method || "all";
  const txFilter = params.transaction_type || "all";
  const statusFilter = params.status || "all";
  const startDate = params.start_date || "";
  const endDate = params.end_date || "";

  return list.filter((inv) => {
    const ticketRef = getInvoiceTicketNumber(inv);
    const quoteRef = getInvoiceQuotationNumber(inv);
    const txType = getInvoiceTransactionType(inv);
    const docCat = resolveInvoiceDocumentCategory(inv);
    const normPayment = normalizePaymentMethodFilter(inv.payment_method);

    const matchDocCat = docCatFilter === "all" || docCat === docCatFilter;

    const matchCustomer =
      !custQ ||
      inv.customer_name.toLowerCase().includes(custQ) ||
      (inv.customer_company || "").toLowerCase().includes(custQ) ||
      (inv.customer_phone || "").toLowerCase().includes(custQ);

    const matchGlobal =
      !globalQ ||
      inv.invoice_number.toLowerCase().includes(globalQ) ||
      inv.customer_name.toLowerCase().includes(globalQ) ||
      (inv.customer_company || "").toLowerCase().includes(globalQ) ||
      (inv.customer_phone || "").toLowerCase().includes(globalQ) ||
      (ticketRef || "").toLowerCase().includes(globalQ) ||
      (quoteRef || "").toLowerCase().includes(globalQ) ||
      (inv.device_info || "").toLowerCase().includes(globalQ) ||
      (inv.items || []).some((it) =>
        it.product_name.toLowerCase().includes(globalQ)
      );

    const matchPayment =
      paymentFilter === "all" || normPayment === paymentFilter;

    const matchTxType = txFilter === "all" || txType === txFilter;

    const matchStatus = statusFilter === "all" || inv.status === statusFilter;

    const dateStr = (inv.date || inv.created_at || "").slice(0, 10);
    const matchStart = !startDate || (dateStr && dateStr >= startDate);
    const matchEnd = !endDate || (dateStr && dateStr <= endDate);

    return (
      matchDocCat &&
      matchCustomer &&
      matchGlobal &&
      matchPayment &&
      matchTxType &&
      matchStatus &&
      matchStart &&
      matchEnd
    );
  });
}

export function formatRoleLabel(role?: string | null): string {
  const r = (role || "").toLowerCase().trim();
  if (r === "owner") return "Owner";
  if (r === "finance") return "Finance";
  if (r === "admin") return "Admin";
  if (r === "technician") return "Teknisi";
  return r ? r.charAt(0).toUpperCase() + r.slice(1) : "Staff";
}

export function resolvePrimaryRole(roles?: string[] | null, fallbackRole?: string | null): string {
  const list = roles || [];
  if (list.includes("owner")) return "Owner";
  if (list.includes("finance")) return "Finance";
  if (list.includes("admin")) return "Admin";
  if (list.includes("technician")) return "Teknisi";
  return formatRoleLabel(list[0] || fallbackRole);
}

export async function resolveActorIdentities(
  userIds: Array<string | null | undefined>
): Promise<Record<string, { username: string; full_name: string; role: string }>> {
  const uniqueIds = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  const map: Record<string, { username: string; full_name: string; role: string }> = {};
  if (uniqueIds.length === 0) return map;

  try {
    const [profilesRes, rolesRes] = await Promise.allSettled([
      supabase.from("profiles").select("id, full_name, username, requested_role").in("id", uniqueIds),
      supabase.from("user_roles").select("user_id, role").in("user_id", uniqueIds),
    ]);

    const roleByUser: Record<string, string[]> = {};
    if (rolesRes.status === "fulfilled" && Array.isArray(rolesRes.value.data)) {
      rolesRes.value.data.forEach((r: any) => {
        if (!roleByUser[r.user_id]) roleByUser[r.user_id] = [];
        roleByUser[r.user_id].push(r.role);
      });
    }

    if (profilesRes.status === "fulfilled" && Array.isArray(profilesRes.value.data)) {
      profilesRes.value.data.forEach((p: any) => {
        const uName = (p.username || "").trim();
        const fName = (p.full_name || "").trim();
        map[p.id] = {
          username: uName || fName || "Petugas",
          full_name: fName || uName || "Petugas",
          role: resolvePrimaryRole(roleByUser[p.id], p.requested_role),
        };
      });
    }
  } catch {
    // Abaikan jika gagal resolve identitas akun tambahan
  }

  return map;
}

export function getNextSequenceForPrefix(codes: Array<string | null | undefined>, prefix: string): string {
  let maxSeq = 0;
  for (const code of codes) {
    if (!code || !code.startsWith(prefix)) continue;
    const tail = code.slice(prefix.length);
    const num = parseInt(tail, 10);
    if (!Number.isNaN(num) && num > maxSeq) {
      maxSeq = num;
    }
  }
  return String(maxSeq + 1).padStart(4, "0");
}

export function isQuotationExpired(q: Pick<FinanceQuotation, "status" | "valid_until">): boolean {
  if (q.status === "expired") return true;
  if (q.status === "rejected" || q.status === "approved" || q.status === "invoiced") return false;
  if (!q.valid_until) return false;
  const todayStr = new Date().toISOString().split("T")[0];
  return q.valid_until < todayStr;
}

export function isQuotationActive(q: Pick<FinanceQuotation, "status" | "valid_until">): boolean {
  const st = String(q.status || "").toLowerCase();
  if (st !== "sent" && st !== "draft" && st !== "pending") return false;
  return !isQuotationExpired(q);
}

export interface PendingTicketQuotationLock {
  id?: string;
  quotation_number: string;
  status: string;
  valid_until?: string;
}

export function getTicketPendingQuotation(
  order: { unit_checks?: any } | null | undefined,
  ticketQuotations?: FinanceQuotation[] | null
): PendingTicketQuotationLock | null {
  const latest = (order?.unit_checks as any)?._latest_quotation;

  if (Array.isArray(ticketQuotations) && ticketQuotations.length > 0) {
    const activeFromList = ticketQuotations.find(
      (q) => !q.is_invoiced && isQuotationActive(q)
    );
    if (activeFromList) {
      return {
        id: activeFromList.id,
        quotation_number: activeFromList.quotation_number,
        status: activeFromList.status,
        valid_until: activeFromList.valid_until,
      };
    }

    // If unit_checks explicitly marks quotation resolved/unlocked
    if (
      (order?.unit_checks as any)?._is_quotation_locked === false &&
      (latest?.status === "approved" ||
        latest?.status === "rejected" ||
        latest?.status === "invoiced" ||
        latest?.status === "expired")
    ) {
      return null;
    }

    // If the latest quotation on ticket is resolved in authoritative table, do not lock from stale unit_checks
    if (latest?.id || latest?.quotation_number) {
      const resolvedMatch = ticketQuotations.find(
        (q) =>
          (latest.id && q.id === latest.id) ||
          (latest.quotation_number && q.quotation_number === latest.quotation_number)
      );
      if (resolvedMatch) return null;
    }

    // If ticketQuotations already contains at least one resolved quotation for this ticket and NO active ones, unlock cleanly
    if (
      ticketQuotations.some(
        (q) =>
          q.status === "approved" ||
          q.status === "rejected" ||
          q.status === "invoiced" ||
          Boolean(q.is_invoiced) ||
          Boolean(q.is_converted)
      )
    ) {
      return null;
    }
  }

  if (
    latest &&
    (latest.status === "sent" || latest.status === "draft" || latest.status === "pending") &&
    latest.status !== "expired"
  ) {
    const todayStr = new Date().toISOString().split("T")[0];
    if (!latest.valid_until || latest.valid_until >= todayStr) {
      return {
        id: latest.id,
        quotation_number: latest.quotation_number || "ZS/OFF-SVC",
        status: latest.status,
        valid_until: latest.valid_until,
      };
    }
  }

  return null;
}

export function parseQuotationLockError(
  err: any
): { quotationNumber: string; message: string } | null {
  const raw = String(err?.message || err?.details || err?.hint || err || "");
  const match = raw.match(/\[QUOTATION_LOCK:([^\]]+)\]/i);
  if (match) {
    return { quotationNumber: match[1].trim(), message: raw };
  }
  if (/QUOTATION_LOCK/i.test(raw) || /Pending Penawaran Resmi/i.test(raw)) {
    const numMatch = raw.match(/(ZS\/OFF-(?:SVC|BRG)\/[0-9]+\/[0-9]+)/i);
    return {
      quotationNumber: numMatch?.[1] || "ZS/OFF-SVC",
      message: raw,
    };
  }
  return null;
}

export function getTicketApprovedQuotation(
  order: { unit_checks?: any } | null | undefined,
  ticketQuotations?: FinanceQuotation[] | null
): { id?: string; quotation_number: string; status: string; grand_total?: number } | null {
  if (Array.isArray(ticketQuotations) && ticketQuotations.length > 0) {
    const approvedFromList = ticketQuotations.find(
      (q) => q.status === "approved" || q.status === "invoiced" || Boolean(q.is_invoiced)
    );
    if (approvedFromList) {
      return {
        id: approvedFromList.id,
        quotation_number: approvedFromList.quotation_number,
        status: approvedFromList.status,
        grand_total: approvedFromList.grand_total,
      };
    }
  }

  const latest = (order?.unit_checks as any)?._latest_quotation;
  if (latest && (latest.status === "approved" || latest.status === "invoiced")) {
    return {
      id: latest.id,
      quotation_number: latest.quotation_number || "ZS/OFF-SVC",
      status: latest.status,
      grand_total: latest.grand_total,
    };
  }

  return null;
}

export const DEFAULT_PRODUCTS: FinanceProduct[] = [
  {
    id: "prod-1",
    sku: "SRP-0001",
    name: "SSD NVMe 256GB PCIe Gen3",
    category: "Sparepart",
    purchase_price: 240000,
    selling_price: 360000,
    stock: 12,
    min_stock: 5,
    unit: "pcs",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "prod-2",
    sku: "SRP-0002",
    name: "RAM DDR4 8GB 3200MHz SODIMM",
    category: "Sparepart",
    purchase_price: 260000,
    selling_price: 395000,
    stock: 8,
    min_stock: 3,
    unit: "pcs",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "prod-3",
    sku: "AKS-0001",
    name: "Thermal Paste Arctic MX-4 4g",
    category: "Aksesoris",
    purchase_price: 65000,
    selling_price: 95000,
    stock: 15,
    min_stock: 5,
    unit: "pcs",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "prod-4",
    sku: "AKS-0002",
    name: "Adaptor Laptop ASUS Original 19V 3.42A 65W",
    category: "Aksesoris",
    purchase_price: 135000,
    selling_price: 210000,
    stock: 6,
    min_stock: 2,
    unit: "pcs",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "prod-5",
    sku: "JSA-0001",
    name: "Jasa Deep Cleaning & Repaste Cooling",
    category: "Jasa",
    purchase_price: 0,
    selling_price: 150000,
    stock: 0,
    min_stock: 0,
    unit: "Jasa",
    is_service: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

export function getLocal<T>(key: string, defaultValue: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return defaultValue;
    return JSON.parse(raw);
  } catch {
    return defaultValue;
  }
}

export function setLocal<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error("Failed to write to localStorage:", err);
  }
}

