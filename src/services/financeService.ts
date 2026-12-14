import { supabase } from "@/integrations/supabase/client";
import { runSupabaseQuery, withRetry } from "@/lib/resilientFetch";

async function assertCurrentUserIsTechnician(): Promise<void> {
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
};

export function getCategorySkuPrefix(category?: string | null): string {
  const raw = (category || "").trim();
  const lower = raw.toLowerCase();
  if (!lower) return "ITM";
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
const STORAGE_KEYS = {
  PRODUCTS: `${STORAGE_PREFIX}products`,
  INVOICES: `${STORAGE_PREFIX}invoices`,
  INVOICE_ITEMS: `${STORAGE_PREFIX}invoice_items`,
  STOCK_LOGS: `${STORAGE_PREFIX}stock_logs`,
  EXPENSES: `${STORAGE_PREFIX}expenses`,
  QUOTATIONS: `${STORAGE_PREFIX}quotations`,
  DELIVERY_ORDERS: `${STORAGE_PREFIX}delivery_orders`,
  SETTINGS: `${STORAGE_PREFIX}settings`,
  SAVED_CUSTOMERS: `${STORAGE_PREFIX}saved_customers`,
  SERVICE_ORDERS: `${STORAGE_PREFIX}service_orders_quotation`,
  UNBILLED_ORDERS: `${STORAGE_PREFIX}unbilled_orders`,
};

const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  id: "default",
  digital_signature_url: null,
  signer_name: "Bambang Harmoko",
  signer_title: "Finance",
  bank_name: "Bank Mandiri",
  bank_account_number: "1490013639838",
  bank_account_holder: "BAMBANG HARMOKO",
};

function normalizeLegacyBankSettings(s: FinanceSettings): FinanceSettings {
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

function formatDateDDMMYYYY(date = new Date()): string {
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

async function resolveActorIdentities(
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

function getNextSequenceForPrefix(codes: Array<string | null | undefined>, prefix: string): string {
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

const DEFAULT_PRODUCTS: FinanceProduct[] = [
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

function getLocal<T>(key: string, defaultValue: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return defaultValue;
    return JSON.parse(raw);
  } catch {
    return defaultValue;
  }
}

function setLocal<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error("Failed to write to localStorage:", err);
  }
}

// ─────────────────────────────────────────────────────────────
// Service Layer Implementation
// ─────────────────────────────────────────────────────────────
export const financeService = {
  // ─── Products ───
  async getProducts(): Promise<FinanceProduct[]> {
    try {
      const data = await runSupabaseQuery(async () =>
        supabase
          .from("finance_products" as any)
          .select("*")
          .order("name", { ascending: true })
      );

      if (data && data.length > 0) {
        const localCached = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, []);
        const cachedById = new Map(localCached.map((p) => [p.id, p]));
        const list = (data as unknown as FinanceProduct[]).map((p) => ({
          ...p,
          is_service: Boolean(
            p.is_service ?? cachedById.get(p.id)?.is_service ?? p.category === "Jasa"
          ),
        }));
        setLocal(STORAGE_KEYS.PRODUCTS, list);
        return list;
      }

      const local = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, []);
      if (local.length > 0) return local;

      setLocal(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
      return DEFAULT_PRODUCTS;
    } catch {
      return getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
    }
  },

  async createProduct(payload: Omit<FinanceProduct, "id" | "created_at" | "updated_at">): Promise<FinanceProduct> {
    const now = new Date().toISOString();
    const isService = Boolean(payload.is_service || payload.category === "Jasa");
    const existingProducts = await this.getProducts().catch(() => [] as FinanceProduct[]);

    const manualSku = payload.sku?.trim() || "";
    if (manualSku) {
      const duplicate = existingProducts.find(
        (p) => (p.sku || "").trim().toLowerCase() === manualSku.toLowerCase()
      );
      if (duplicate) {
        throw new Error(
          `Kode / SKU "${manualSku}" sudah dipakai oleh "${duplicate.name}" (Kategori: ${duplicate.category}). Gunakan kode yang berbeda.`
        );
      }
    }

    const generatedSku =
      manualSku || generateNextSkuForCategory(payload.category || "Sparepart", existingProducts);

    const normalizedPayload: Omit<FinanceProduct, "id" | "created_at" | "updated_at"> = {
      ...payload,
      sku: generatedSku,
      purchase_price: isService ? 0 : Math.max(0, Number(payload.purchase_price) || 0),
      selling_price: Math.max(0, Number(payload.selling_price) || 0),
      stock: isService ? 0 : Math.max(0, Number(payload.stock) || 0),
      min_stock: isService ? 0 : Math.max(0, Number(payload.min_stock) || 0),
      unit: isService ? "Jasa" : payload.unit?.trim() || "Pcs",
      is_service: isService,
    };

    try {
      const insertRow: any = { ...normalizedPayload, updated_at: now };
      let { data, error } = await supabase
        .from("finance_products" as any)
        .insert([insertRow])
        .select()
        .single();

      if (error && /is_service/i.test(error.message || "")) {
        delete insertRow.is_service;
        const retry = await supabase
          .from("finance_products" as any)
          .insert([insertRow])
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) throw error;
      const created: FinanceProduct = {
        ...(data as unknown as FinanceProduct),
        is_service: isService,
      };

      // Also mirror to local
      const local = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
      setLocal(STORAGE_KEYS.PRODUCTS, [created, ...local]);

      // Create initial stock log if physical and stock > 0
      if (!isService && normalizedPayload.stock > 0) {
        await this.logStockMovement({
          product_id: created.id,
          product_name: created.name,
          type: "in",
          quantity: normalizedPayload.stock,
          current_stock: normalizedPayload.stock,
          notes: "Stok awal produk baru",
        });
      }

      return created;
    } catch {
      const id = `prod-${Date.now()}`;
      const newProduct: FinanceProduct = {
        id,
        ...normalizedPayload,
        created_at: now,
        updated_at: now,
      };
      const local = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
      setLocal(STORAGE_KEYS.PRODUCTS, [newProduct, ...local]);

      if (!isService && normalizedPayload.stock > 0) {
        await this.logStockMovement({
          product_id: newProduct.id,
          product_name: newProduct.name,
          type: "in",
          quantity: normalizedPayload.stock,
          current_stock: normalizedPayload.stock,
          notes: "Stok awal produk baru (local)",
        });
      }

      return newProduct;
    }
  },

  async updateProduct(id: string, updates: Partial<FinanceProduct>): Promise<FinanceProduct> {
    const now = new Date().toISOString();
    const isService =
      updates.is_service !== undefined
        ? Boolean(updates.is_service)
        : updates.category !== undefined
        ? updates.category === "Jasa"
        : undefined;

    const existingProducts = await this.getProducts().catch(() => [] as FinanceProduct[]);
    const currentItem = existingProducts.find((p) => p.id === id);
    const nextCategory = updates.category ?? currentItem?.category ?? "Sparepart";

    let resolvedSku = updates.sku !== undefined ? updates.sku?.trim() || null : undefined;
    if (resolvedSku) {
      const duplicate = existingProducts.find(
        (p) => p.id !== id && (p.sku || "").trim().toLowerCase() === resolvedSku!.toLowerCase()
      );
      if (duplicate) {
        throw new Error(
          `Kode / SKU "${resolvedSku}" sudah dipakai oleh "${duplicate.name}" (Kategori: ${duplicate.category}).`
        );
      }
    } else if (
      updates.sku === null ||
      (updates.category &&
        currentItem?.category &&
        updates.category.toLowerCase() !== currentItem.category.toLowerCase() &&
        updates.sku === undefined)
    ) {
      resolvedSku = generateNextSkuForCategory(
        nextCategory,
        existingProducts.filter((p) => p.id !== id)
      );
    }

    const normalizedUpdates: Partial<FinanceProduct> = {
      ...updates,
      ...(resolvedSku !== undefined ? { sku: resolvedSku } : {}),
      ...(typeof isService === "boolean" ? { is_service: isService } : {}),
    };
    try {
      const updateRow: any = { ...normalizedUpdates, updated_at: now };
      let { data, error } = await supabase
        .from("finance_products" as any)
        .update(updateRow)
        .eq("id", id)
        .select()
        .single();

      if (error && /is_service/i.test(error.message || "")) {
        delete updateRow.is_service;
        const retry = await supabase
          .from("finance_products" as any)
          .update(updateRow)
          .eq("id", id)
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) throw error;
      const updated: FinanceProduct = {
        ...(data as unknown as FinanceProduct),
        is_service:
          typeof isService === "boolean"
            ? isService
            : Boolean((data as any)?.is_service ?? (data as any)?.category === "Jasa"),
      };

      const local = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
      setLocal(STORAGE_KEYS.PRODUCTS, local.map((p) => (p.id === id ? updated : p)));
      return updated;
    } catch {
      const local = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
      const existing = local.find((p) => p.id === id);
      if (!existing) throw new Error("Produk tidak ditemukan");
      const updated: FinanceProduct = { ...existing, ...normalizedUpdates, updated_at: now };
      setLocal(STORAGE_KEYS.PRODUCTS, local.map((p) => (p.id === id ? updated : p)));
      return updated;
    }
  },

  async deleteProduct(id: string): Promise<void> {
    try {
      await supabase.from("finance_products" as any).delete().eq("id", id);
    } catch {
      // ignore
    }
    const local = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
    setLocal(STORAGE_KEYS.PRODUCTS, local.filter((p) => p.id !== id));
  },

  async adjustStock(
    productId: string,
    delta: number,
    type: "in" | "out" | "adjustment",
    notes?: string
  ): Promise<FinanceProduct> {
    const products = await this.getProducts();
    const product = products.find((p) => p.id === productId);
    if (!product) throw new Error("Produk tidak ditemukan");

    if (product.is_service || product.category === "Jasa" || delta === 0) {
      return product;
    }

    const newStock = Math.max(0, product.stock + delta);
    const updated = await this.updateProduct(productId, { stock: newStock });

    await this.logStockMovement({
      product_id: productId,
      product_name: product.name,
      type,
      quantity: Math.abs(delta),
      current_stock: newStock,
      notes: notes || (delta > 0 ? "Penambahan stok / kulakan" : "Pengurangan / penyesuaian stok"),
    });

    return updated;
  },

  // ─── Stock Logs ───
  async getStockLogs(productId?: string): Promise<FinanceStockLog[]> {
    try {
      const data = await runSupabaseQuery(async () => {
        let query = supabase
          .from("finance_stock_logs" as any)
          .select("*")
          .order("created_at", { ascending: false });
        if (productId) query = query.eq("product_id", productId);
        return query;
      });

      if (data && data.length > 0) {
        const logs = data as unknown as FinanceStockLog[];
        if (!productId) setLocal(STORAGE_KEYS.STOCK_LOGS, logs);
        return logs;
      }

      const local = getLocal<FinanceStockLog[]>(STORAGE_KEYS.STOCK_LOGS, []);
      return productId ? local.filter((l) => l.product_id === productId) : local;
    } catch {
      const local = getLocal<FinanceStockLog[]>(STORAGE_KEYS.STOCK_LOGS, []);
      return productId ? local.filter((l) => l.product_id === productId) : local;
    }
  },

  async logStockMovement(entry: Omit<FinanceStockLog, "id" | "created_at">): Promise<void> {
    const id = `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const now = new Date().toISOString();
    const fullLog: FinanceStockLog = {
      id,
      ...entry,
      created_at: now,
    };

    try {
      await supabase.from("finance_stock_logs" as any).insert([fullLog]);
    } catch {
      // ignore
    }

    const localLogs = getLocal<FinanceStockLog[]>(STORAGE_KEYS.STOCK_LOGS, []);
    setLocal(STORAGE_KEYS.STOCK_LOGS, [fullLog, ...localLogs]);
  },

  // ─── Invoices (POS) ───
  async getInvoices(): Promise<FinanceInvoice[]> {
    try {
      const invoices = await runSupabaseQuery(async () =>
        supabase
          .from("finance_invoices" as any)
          .select("*")
          .order("created_at", { ascending: false })
      );

      if (invoices && invoices.length > 0) {
        const items = await runSupabaseQuery(async () =>
          supabase.from("finance_invoice_items" as any).select("*")
        ).catch(() => [] as any[]);

        const itemsMap = (items || []).reduce((acc: any, it: any) => {
          if (!acc[it.invoice_id]) acc[it.invoice_id] = [];
          acc[it.invoice_id].push(it);
          return acc;
        }, {});

        const localCached = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
        const localById = new Map(localCached.map((l) => [l.id, l]));
        const actorMap = await resolveActorIdentities(
          (invoices as any[]).map((inv) => inv.created_by)
        );

        const mapped: FinanceInvoice[] = (invoices as unknown as FinanceInvoice[]).map((inv): FinanceInvoice => {
          const cached = localById.get(inv.id);
          const actor = inv.created_by ? actorMap[inv.created_by] : undefined;
          const resolvedTicketNo =
            inv.ticket_number ||
            cached?.ticket_number ||
            getInvoiceTicketNumber(inv);
          const resolvedQuotationNo =
            inv.quotation_number ||
            cached?.quotation_number ||
            getInvoiceQuotationNumber(inv);
          const resolvedItems =
            itemsMap[inv.id] || inv.items || cached?.items || [];
          const resolvedDocCat = resolveInvoiceDocumentCategory({
            ...inv,
            document_category:
              inv.document_category || cached?.document_category || null,
            document_format:
              inv.document_format || cached?.document_format || null,
            customer_company:
              inv.customer_company || cached?.customer_company || null,
            customer_address:
              inv.customer_address || cached?.customer_address || null,
            quotation_number: resolvedQuotationNo,
            is_tax_active: Boolean(inv.is_tax_active ?? cached?.is_tax_active),
          });
          const resolvedDocFormat: InvoiceDocumentFormat =
            resolvedDocCat === "invoice" ? "invoice_a4" : "struk_a6";
          const resolvedInvoiceType = getInvoiceTransactionType({
            ...inv,
            invoice_type: inv.invoice_type || cached?.invoice_type || null,
            ticket_id: inv.ticket_id || cached?.ticket_id || null,
            ticket_number: resolvedTicketNo,
            quotation_number: resolvedQuotationNo,
            device_info: inv.device_info || cached?.device_info || null,
            items: resolvedItems,
          });
          return {
            ...inv,
            document_category: resolvedDocCat,
            document_format: resolvedDocFormat,
            invoice_type: resolvedInvoiceType,
            quotation_id: inv.quotation_id || cached?.quotation_id || null,
            quotation_number: resolvedQuotationNo,
            ticket_id: inv.ticket_id || cached?.ticket_id || null,
            ticket_number: resolvedTicketNo,
            device_info: inv.device_info || cached?.device_info || null,
            customer_company:
              inv.customer_company || cached?.customer_company || null,
            customer_address:
              inv.customer_address || cached?.customer_address || null,
            is_tax_active: Boolean(inv.is_tax_active ?? cached?.is_tax_active),
            tax_type: inv.tax_type || cached?.tax_type || null,
            tax_rate: inv.tax_rate ?? cached?.tax_rate ?? null,
            tax_amount: inv.tax_amount ?? cached?.tax_amount ?? null,
            tax_operation: inv.tax_operation || cached?.tax_operation || null,
            warranty_duration:
              inv.warranty_duration ?? cached?.warranty_duration ?? null,
            warranty_start_date:
              inv.warranty_start_date || cached?.warranty_start_date || null,
            warranty_end_date:
              inv.warranty_end_date || cached?.warranty_end_date || null,
            warranty_notes: inv.warranty_notes || cached?.warranty_notes || null,
            author_name:
              inv.author_name ||
              actor?.username ||
              cached?.author_name ||
              null,
            items: resolvedItems,
          };
        });
        setLocal(STORAGE_KEYS.INVOICES, mapped);
        return mapped;
      }

      return getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
    } catch {
      return getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
    }
  },

  async queryInvoices(
    params: InvoiceQueryFilters = {}
  ): Promise<FinanceInvoice[]> {
    const all = await this.getInvoices();
    return filterInvoicesByParams(all, params);
  },

  async generateInvoiceNumber(options?: {
    documentCategory?: InvoiceDocumentCategory;
    transactionType?: InvoiceTransactionType;
    date?: Date;
  }): Promise<string> {
    const docCategory: InvoiceDocumentCategory =
      options?.documentCategory === "invoice" ? "invoice" : "struk";
    const txType: InvoiceTransactionType =
      options?.transactionType === "jasa" ? "jasa" : "penjualan";
    const docType = docCategory === "invoice" ? "INV" : "STR";
    const catCode: DocumentCategoryCode = txType === "jasa" ? "SVC" : "BRG";
    const prefix = buildDocumentPrefix(docType, catCode, options?.date || new Date());
    const codes: Array<string | null | undefined> = [];

    try {
      const { data } = await supabase
        .from("finance_invoices" as any)
        .select("invoice_number")
        .ilike("invoice_number", `${prefix}%`);
      if (Array.isArray(data)) {
        data.forEach((row: any) => codes.push(row?.invoice_number));
      }
    } catch {
      // ignore and rely on local fallback
    }

    const local = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
    local.forEach((inv) => codes.push(inv.invoice_number));

    const seq = getNextSequenceForPrefix(codes, prefix);
    return `${prefix}${seq}`;
  },

  async createInvoice(payload: {
    customer_id?: string | null;
    save_customer?: boolean;
    customer_name: string;
    customer_company?: string | null;
    customer_phone?: string;
    customer_address?: string | null;
    document_category?: InvoiceDocumentCategory | null;
    document_format?: InvoiceDocumentFormat | null;
    invoice_type?: InvoiceTransactionType | null;
    quotation_id?: string | null;
    quotation_number?: string | null;
    ticket_id?: string | null;
    ticket_number?: string | null;
    device_info?: string | null;
    warranty_duration?: number | null;
    warranty_notes?: string | null;
    items: {
      product_id?: string | null;
      sku?: string | null;
      product_name: string;
      unit?: string | null;
      serial_number?: string | null;
      purchase_price: number;
      selling_price: number;
      quantity: number;
      is_from_ticket?: boolean;
    }[];
    discount_type: "fixed" | "percent";
    discount_value: number;
    is_tax_active?: boolean;
    tax_type?: string | null;
    tax_rate?: number | null;
    tax_amount?: number | null;
    tax_operation?: "add" | "deduct" | null;
    payment_method: "Tunai" | "Transfer" | "QRIS";
    amount_paid: number;
    notes?: string;
    created_by?: string | null;
    author_name?: string | null;
  }): Promise<FinanceInvoice> {
    // Guard anti-double-invoice for quotation conversions
    if (payload.quotation_id) {
      const existingQuote = await this.getQuotationById(payload.quotation_id);
      if (
        existingQuote &&
        (existingQuote.is_converted ||
          existingQuote.is_invoiced ||
          existingQuote.status === "invoiced") &&
        existingQuote.invoice_id
      ) {
        throw new Error(
          `Penawaran ${existingQuote.quotation_number} sudah diterbitkan nota sebelumnya (${
            existingQuote.invoice_number || existingQuote.invoice_id
          }).`
        );
      }
    }

    // 1. Calculate totals
    const subtotal = payload.items.reduce((sum, item) => sum + item.selling_price * item.quantity, 0);
    const total_hpp = payload.items.reduce((sum, item) => sum + item.purchase_price * item.quantity, 0);

    let total_discount = 0;
    if (payload.discount_type === "percent") {
      total_discount = Math.round((subtotal * (payload.discount_value || 0)) / 100);
    } else {
      total_discount = Math.min(subtotal, payload.discount_value || 0);
    }

    const netAfterDiscount = Math.max(0, subtotal - total_discount);
    const is_tax_active = Boolean(payload.is_tax_active);
    const tax_type = is_tax_active ? (payload.tax_type?.trim() || "PPN") : null;
    const tax_rate = is_tax_active ? Math.max(0, Number(payload.tax_rate) || 0) : 0;
    const tax_operation: "add" | "deduct" =
      payload.tax_operation === "deduct" ? "deduct" : "add";
    const tax_amount = is_tax_active
      ? Math.max(
          0,
          payload.tax_amount !== undefined && payload.tax_amount !== null
            ? Math.round(Number(payload.tax_amount) || 0)
            : Math.round((netAfterDiscount * tax_rate) / 100)
        )
      : 0;

    const grand_total = is_tax_active
      ? tax_operation === "deduct"
        ? Math.max(0, netAfterDiscount - tax_amount)
        : netAfterDiscount + tax_amount
      : netAfterDiscount;

    const amount_paid = payload.payment_method === "Tunai" ? payload.amount_paid : grand_total;
    const change_amount = Math.max(0, amount_paid - grand_total);

    let resolvedCreatorId = payload.created_by || null;
    if (!resolvedCreatorId) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        resolvedCreatorId = authData?.user?.id || null;
      } catch {}
    }

    // 1b. Smart Customer Upsert (unless walk-in / save_customer explicitly disabled)
    let resolvedCustomerId: string | null = payload.customer_id || null;
    if (payload.save_customer !== false) {
      try {
        const syncedCustomer = await this.upsertCustomerFromTransaction({
          customer_id: payload.customer_id || null,
          customer_name: payload.customer_name,
          customer_company: payload.customer_company || null,
          customer_phone: payload.customer_phone || null,
          customer_address: payload.customer_address || null,
          created_by: resolvedCreatorId,
        });
        if (syncedCustomer?.id) {
          resolvedCustomerId = syncedCustomer.id;
        }
      } catch (custErr) {
        console.warn("Customer upsert warning on createInvoice:", custErr);
      }
    }

    let resolvedNotes = payload.notes?.trim() || "";
    if (
      payload.quotation_number &&
      !resolvedNotes.includes(payload.quotation_number)
    ) {
      resolvedNotes = resolvedNotes
        ? `${resolvedNotes} | Ref. Penawaran: ${payload.quotation_number}`
        : `Ref. Penawaran: ${payload.quotation_number}`;
    }

    const resolvedInvoiceType: InvoiceTransactionType = (() => {
      const explicit = String(payload.invoice_type || "").toLowerCase().trim();
      if (explicit === "jasa") return "jasa";
      if (explicit === "penjualan") return "penjualan";
      if (payload.quotation_number) {
        if (/^ZS\/OFF-SVC/i.test(payload.quotation_number)) return "jasa";
        if (/^ZS\/OFF-BRG/i.test(payload.quotation_number)) return "penjualan";
      }
      if (payload.ticket_id || payload.ticket_number || payload.device_info) {
        return "jasa";
      }
      if (
        payload.items.some(
          (it) =>
            it.is_from_ticket ||
            /^Jasa\s+(Perbaikan|Servis)/i.test(it.product_name || "")
        )
      ) {
        return "jasa";
      }
      return "penjualan";
    })();

    const resolvedCategory: InvoiceDocumentCategory =
      payload.document_category === "invoice" ||
      payload.document_format === "invoice_a4"
        ? "invoice"
        : "struk";
    const resolvedDocFormat: InvoiceDocumentFormat =
      resolvedCategory === "invoice" ? "invoice_a4" : "struk_a6";

    // 2. Generate unique exclusive document number:
    //    Struk (A6): ZS/STR-SVC/DDMMYYYY/XXXX | ZS/STR-BRG/DDMMYYYY/XXXX
    //    Invoice (A4): ZS/INV-SVC/DDMMYYYY/XXXX | ZS/INV-BRG/DDMMYYYY/XXXX
    const now = new Date();
    const invoice_number = await this.generateInvoiceNumber({
      documentCategory: resolvedCategory,
      transactionType: resolvedInvoiceType,
      date: now,
    });

    const invoiceId = `inv-${Date.now()}`;

    const invoiceRecord: FinanceInvoice = {
      id: invoiceId,
      invoice_number,
      document_category: resolvedCategory,
      document_format: resolvedDocFormat,
      invoice_type: resolvedInvoiceType,
      quotation_id: payload.quotation_id || null,
      quotation_number: payload.quotation_number || null,
      ticket_id: payload.ticket_id || null,
      ticket_number: payload.ticket_number || null,
      device_info: payload.device_info || null,
      warranty_duration: payload.warranty_duration ?? null,
      warranty_notes: payload.warranty_notes || null,
      date: now.toISOString(),
      customer_id: resolvedCustomerId,
      customer_name: payload.customer_name?.trim() || "Umum",
      customer_company: payload.customer_company?.trim() || null,
      customer_phone: payload.customer_phone?.trim() || null,
      customer_address: payload.customer_address?.trim() || null,
      subtotal,
      discount_type: payload.discount_type,
      discount_value: payload.discount_value,
      total_discount,
      is_tax_active,
      tax_type,
      tax_rate,
      tax_amount,
      tax_operation: is_tax_active ? tax_operation : null,
      total_hpp,
      grand_total,
      payment_method: payload.payment_method,
      amount_paid,
      change_amount,
      status: "paid",
      notes: resolvedNotes || null,
      created_by: resolvedCreatorId,
      author_name: payload.author_name?.trim() || null,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    };

    const invoiceItems: FinanceInvoiceItem[] = payload.items.map((item, idx) => ({
      id: `item-${invoiceId}-${idx}`,
      invoice_id: invoiceId,
      product_id: item.product_id || null,
      sku: item.sku || null,
      product_name: item.product_name,
      unit: item.unit || null,
      serial_number: item.serial_number || null,
      purchase_price: item.purchase_price,
      selling_price: item.selling_price,
      quantity: item.quantity,
      subtotal: item.selling_price * item.quantity,
      is_from_ticket: !!item.is_from_ticket,
      created_at: now.toISOString(),
    }));

    invoiceRecord.items = invoiceItems;

    // 3. Persist to Supabase if available
    try {
      const insertInvoicePayload: Record<string, any> = {
        invoice_number,
        document_category: invoiceRecord.document_category,
        document_format: invoiceRecord.document_format,
        invoice_type: invoiceRecord.invoice_type,
        quotation_id: invoiceRecord.quotation_id,
        quotation_number: invoiceRecord.quotation_number,
        ticket_id: invoiceRecord.ticket_id,
        ticket_number: invoiceRecord.ticket_number,
        device_info: invoiceRecord.device_info,
        customer_id:
          resolvedCustomerId && !String(resolvedCustomerId).startsWith("cust-")
            ? resolvedCustomerId
            : null,
        customer_name: invoiceRecord.customer_name,
        customer_company: invoiceRecord.customer_company,
        customer_phone: invoiceRecord.customer_phone,
        customer_address: invoiceRecord.customer_address,
        subtotal,
        discount_type: invoiceRecord.discount_type,
        discount_value: invoiceRecord.discount_value,
        total_discount,
        is_tax_active,
        tax_type,
        tax_rate,
        tax_amount,
        tax_operation: is_tax_active ? tax_operation : null,
        total_hpp,
        grand_total,
        payment_method: invoiceRecord.payment_method,
        amount_paid,
        change_amount,
        status: "paid",
        notes: invoiceRecord.notes,
        created_by: resolvedCreatorId,
        author_name: invoiceRecord.author_name,
      };

      let { data: dbInv, error: invErr } = await supabase
        .from("finance_invoices" as any)
        .insert([insertInvoicePayload])
        .select()
        .single();

      // Retry without newly migrated optional columns if migrations aren't applied yet
      if (invErr && /document_category|customer_id/i.test(invErr.message || "")) {
        const fallbackPayload = { ...insertInvoicePayload };
        if (/document_category/i.test(invErr.message || "")) {
          delete fallbackPayload.document_category;
        }
        if (/customer_id/i.test(invErr.message || "")) {
          delete fallbackPayload.customer_id;
        }
        const retryCat = await supabase
          .from("finance_invoices" as any)
          .insert([fallbackPayload])
          .select()
          .single();
        dbInv = retryCat.data;
        invErr = retryCat.error;
      }

      // Fallback if extended columns haven't been migrated in DB yet
      if (invErr) {
        const legacyPayload = {
          invoice_number,
          customer_name: invoiceRecord.customer_name,
          customer_phone: invoiceRecord.customer_phone,
          subtotal,
          discount_type: invoiceRecord.discount_type,
          discount_value: invoiceRecord.discount_value,
          total_discount,
          total_hpp,
          grand_total,
          payment_method: invoiceRecord.payment_method,
          amount_paid,
          change_amount,
          status: "paid",
          notes: invoiceRecord.notes,
          created_by: resolvedCreatorId,
        };
        const retry = await supabase
          .from("finance_invoices" as any)
          .insert([legacyPayload])
          .select()
          .single();
        dbInv = retry.data;
        invErr = retry.error;
      }

      if (!invErr && dbInv) {
        const dbId = (dbInv as any).id;
        invoiceRecord.id = dbId;
        const fullItemsToInsert = invoiceItems.map((it) => ({
          invoice_id: dbId,
          product_id: it.product_id,
          sku: it.sku,
          product_name: it.product_name,
          unit: it.unit,
          serial_number: it.serial_number,
          purchase_price: it.purchase_price,
          selling_price: it.selling_price,
          quantity: it.quantity,
          subtotal: it.subtotal,
        }));
        const { error: itemInsertErr } = await supabase
          .from("finance_invoice_items" as any)
          .insert(fullItemsToInsert);
        if (itemInsertErr) {
          const legacyItems = invoiceItems.map((it) => ({
            invoice_id: dbId,
            product_id: it.product_id,
            product_name: it.product_name,
            purchase_price: it.purchase_price,
            selling_price: it.selling_price,
            quantity: it.quantity,
            subtotal: it.subtotal,
          }));
          await supabase.from("finance_invoice_items" as any).insert(legacyItems);
        }
      }
    } catch {
      // Local fallback continues smoothly
    }

    // 4. Anti-Double Deduction:
    // Only deduct stock for items that are NOT from service ticket (spareparts from ticket already deducted by technician!)
    for (const item of payload.items) {
      if (item.product_id && !item.is_from_ticket) {
        try {
          await this.adjustStock(
            item.product_id,
            -item.quantity,
            "sale",
            `Penjualan kasir: ${invoice_number} (${item.quantity} ${item.product_name})`
          );
        } catch (err) {
          console.warn(`Failed to deduct stock for ${item.product_id}:`, err);
        }
      }
    }

    // 5. Anti-Double Billing, Warranty Activation & Auto-Close:
    // If invoice created from service ticket, activate warranty countdown, auto-close ticket to 'Close', and update log
    if (payload.ticket_id) {
      try {
        const { data: orderData } = await supabase
          .from("service_orders")
          .select("id, ticket_number, status, unit_checks, warranty_duration, warranty_notes, created_by")
          .eq("id", payload.ticket_id)
          .single();

        const currentChecks = (orderData?.unit_checks || {}) as Record<string, any>;
        const warrantyDuration = payload.warranty_duration !== undefined && payload.warranty_duration !== null
          ? payload.warranty_duration
          : (orderData?.warranty_duration ?? currentChecks._warranty_duration ?? 0);
        const warrantyNotes = payload.warranty_notes !== undefined && payload.warranty_notes !== null
          ? payload.warranty_notes
          : (orderData?.warranty_notes ?? currentChecks._warranty_notes ?? null);

        let warrantyExpiry: string | null = null;
        let warrantyStartDate: string | null = null;

        if (warrantyDuration && warrantyDuration > 0) {
          warrantyStartDate = now.toISOString();
          const exp = new Date(now.getTime() + warrantyDuration * 24 * 60 * 60 * 1000);
          warrantyExpiry = exp.toISOString();
        }

        invoiceRecord.warranty_duration = warrantyDuration;
        invoiceRecord.warranty_start_date = warrantyStartDate;
        invoiceRecord.warranty_end_date = warrantyExpiry;
        invoiceRecord.warranty_notes = warrantyNotes;

        const updatedChecks = {
          ...currentChecks,
          _invoice_status: "invoiced",
          _invoice_id: invoiceRecord.id,
          _invoice_number: invoiceRecord.invoice_number,
          _invoiced_at: now.toISOString(),
          _warranty_duration: warrantyDuration || 0,
          _warranty_unit: "hari",
          _warranty_start_date: warrantyStartDate,
          _warranty_expiry: warrantyExpiry,
          _warranty_notes: warrantyNotes,
        };

        // Otomatis ubah status tiket ke "Close" dan simpan masa garansi
        await supabase
          .from("service_orders")
          .update({
            status: "Close" as any,
            unit_checks: updatedChecks as any,
            final_cost: grand_total,
            warranty_duration: warrantyDuration || 0,
            warranty_unit: "hari",
            warranty_notes: warrantyNotes,
            warranty_expiry: warrantyExpiry,
          })
          .eq("id", payload.ticket_id);

        // Catat riwayat status di service_updates
        const { data: authData } = await supabase.auth.getUser();
        const actorId = authData?.user?.id || orderData?.created_by;
        const expiryFormatted = warrantyExpiry ? new Date(warrantyExpiry).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "";
        if (actorId) {
          await supabase.from("service_updates").insert({
            order_id: payload.ticket_id,
            status: "Close" as any,
            description: `Nota lunas diterbitkan oleh Finance (No. Nota: ${invoiceRecord.invoice_number}). Unit telah diambil & status ditutup. ${
              warrantyDuration > 0
                ? `Masa garansi ${warrantyDuration} hari aktif mulai sekarang s/d ${expiryFormatted}.`
                : "Layanan ini Tanpa Garansi."
            }`,
            updated_by: actorId,
          });
        }
      } catch (err) {
        console.warn("Failed to mark service order as invoiced & Close in Supabase:", err);
      }

      // Also mark local ticket cache
      const localTicketsKey = "zs_unbilled_tickets_cache";
      try {
        const localCached = JSON.parse(localStorage.getItem(localTicketsKey) || "{}");
        localCached[payload.ticket_id] = {
          status: "invoiced",
          invoice_number,
          invoiced_at: now.toISOString(),
        };
        localStorage.setItem(localTicketsKey, JSON.stringify(localCached));
      } catch {
        // ignore
      }
    }

    // 6. If converted from an Approved Quotation, link invoice <-> quotation and mark 'invoiced' + is_converted = true
    if (payload.quotation_id) {
      const invoicedAt = now.toISOString();
      try {
        const { error: qErr } = await supabase
          .from("finance_quotations" as any)
          .update({
            status: "invoiced",
            is_converted: true,
            is_invoiced: true,
            invoice_id: invoiceRecord.id,
            invoice_number: invoiceRecord.invoice_number,
            invoiced_at: invoicedAt,
            updated_at: invoicedAt,
          })
          .eq("id", payload.quotation_id);

        if (qErr && /is_converted|is_invoiced|invoice_id|invoice_number|invoiced_at/i.test(qErr.message || "")) {
          const { error: qErrFallback } = await supabase
            .from("finance_quotations" as any)
            .update({
              status: "invoiced",
              is_invoiced: true,
              invoice_id: invoiceRecord.id,
              invoice_number: invoiceRecord.invoice_number,
              invoiced_at: invoicedAt,
              updated_at: invoicedAt,
            })
            .eq("id", payload.quotation_id);
          if (qErrFallback) {
            await supabase
              .from("finance_quotations" as any)
              .update({
                status: "invoiced",
                updated_at: invoicedAt,
              })
              .eq("id", payload.quotation_id);
          }
        }
      } catch (err) {
        console.warn("Failed to mark quotation as invoiced in Supabase:", err);
      }

      const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
      setLocal(
        STORAGE_KEYS.QUOTATIONS,
        localQuotes.map((q): FinanceQuotation =>
          q.id === payload.quotation_id
            ? {
                ...q,
                status: "invoiced" as const,
                is_converted: true,
                is_invoiced: true,
                invoice_id: invoiceRecord.id,
                invoice_number: invoiceRecord.invoice_number,
                invoiced_at: invoicedAt,
                updated_at: invoicedAt,
              }
            : q
        )
      );
    }

    // 7. Save to local storage
    const localInvoices = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
    setLocal(STORAGE_KEYS.INVOICES, [invoiceRecord, ...localInvoices]);

    // 8. Broadcast push notification for Struk / Invoice issuance
    void supabase.functions
      .invoke("notify-staff-update", {
        body: {
          action: "finance_event",
          order_id: payload.ticket_id || null,
          ticket_number: payload.ticket_number || null,
          updated_by: resolvedCreatorId || null,
          finance_event: {
            event_type: "invoice_created",
            document_id: invoiceRecord.id,
            document_number: invoiceRecord.invoice_number,
            document_category: resolvedCategory,
            customer_name: payload.customer_company?.trim()
              ? `${payload.customer_company.trim()} (${payload.customer_name})`
              : payload.customer_name,
            grand_total: invoiceRecord.grand_total,
            finance_url: `/dashboard/finance/documents?tab=${resolvedCategory}&invoiceId=${encodeURIComponent(
              invoiceRecord.id || invoiceRecord.invoice_number
            )}`,
          },
        },
      })
      .catch((err) => console.warn("Push notification on invoice_created failed:", err));

    return invoiceRecord;
  },

  async voidInvoice(id: string, reason: string, userId?: string): Promise<void> {
    const cleanReason = (reason || "").trim();
    if (!cleanReason) {
      throw new Error("Alasan pembatalan (Void) wajib diisi.");
    }

    const invoices = await this.getInvoices();
    const invoice = invoices.find((inv) => inv.id === id);
    if (!invoice) throw new Error("Nota tidak ditemukan");
    if (invoice.status === "void") throw new Error("Nota ini sudah dibatalkan sebelumnya");

    const now = new Date().toISOString();
    let actorId: string | null = userId || null;
    if (!actorId) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        actorId = authData?.user?.id || null;
      } catch {
        actorId = null;
      }
    }

    // 1. Restore Stock ONLY for items that were retail (not from ticket, since ticket parts are managed on the ticket)
    if (invoice.items && invoice.items.length > 0) {
      for (const item of invoice.items) {
        if (item.product_id && !item.is_from_ticket) {
          try {
            await this.adjustStock(
              item.product_id,
              item.quantity,
              "void_return",
              `Pengembalian stok pembatalan nota: ${invoice.invoice_number} (${item.quantity} ${item.product_name})`
            );
          } catch (err) {
            console.warn(`Failed to restore stock for ${item.product_id}:`, err);
          }
        }
      }
    }

    // 2. If invoice was from a ticket, restore ticket status back to "Siap diAmbil" and reset warranty countdown
    if (invoice.ticket_id) {
      try {
        const { data: orderData } = await supabase
          .from("service_orders")
          .select("id, unit_checks, created_by")
          .eq("id", invoice.ticket_id)
          .single();

        const currentChecks = (orderData?.unit_checks || {}) as Record<string, any>;
        const updatedChecks = {
          ...currentChecks,
          _invoice_status: "unbilled",
          _invoice_id: null,
          _invoice_number: null,
          _voided_at: now,
          _warranty_start_date: null,
          _warranty_expiry: null,
        };

        await supabase
          .from("service_orders")
          .update({
            status: "Siap diAmbil" as any,
            unit_checks: updatedChecks as any,
            warranty_expiry: null,
          })
          .eq("id", invoice.ticket_id);

        const { data: authData } = await supabase.auth.getUser();
        const actorId = authData?.user?.id || orderData?.created_by;
        if (actorId) {
          await supabase.from("service_updates").insert({
            order_id: invoice.ticket_id,
            status: "Siap diAmbil" as any,
            description: `Nota pembayaran ${invoice.invoice_number} dibatalkan (Void) oleh Finance. Status tiket dikembalikan ke Siap diAmbil dan hitung mundur garansi di-reset.`,
            updated_by: actorId,
          });
        }
      } catch (err) {
        console.warn("Failed to unmark ticket invoice status in Supabase:", err);
      }

      // Also revert local ticket cache
      const localTicketsKey = "zs_unbilled_tickets_cache";
      try {
        const localCached = JSON.parse(localStorage.getItem(localTicketsKey) || "{}");
        delete localCached[invoice.ticket_id];
        localStorage.setItem(localTicketsKey, JSON.stringify(localCached));
      } catch {
        // ignore
      }
    }

    // 2b. If invoice was converted from a Quotation, revert quotation back to 'approved' & unlinked
    if (invoice.quotation_id || invoice.quotation_number) {
      const targetQuoteId = invoice.quotation_id;
      const targetQuoteNo = invoice.quotation_number;
      try {
        const matchField = targetQuoteId ? "id" : "quotation_number";
        const matchVal = targetQuoteId || targetQuoteNo;
        if (matchVal) {
          const { error: revErr } = await supabase
            .from("finance_quotations" as any)
            .update({
              status: "approved",
              is_converted: false,
              is_invoiced: false,
              invoice_id: null,
              invoice_number: null,
              invoiced_at: null,
              updated_at: now,
            })
            .eq(matchField, matchVal);

          if (revErr && /is_converted|is_invoiced|invoice_id|invoice_number|invoiced_at/i.test(revErr.message || "")) {
            await supabase
              .from("finance_quotations" as any)
              .update({ status: "approved", updated_at: now })
              .eq(matchField, matchVal);
          }
        }
      } catch (err) {
        console.warn("Failed to revert quotation invoiced status on void:", err);
      }

      const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
      setLocal(
        STORAGE_KEYS.QUOTATIONS,
        localQuotes.map((q) =>
          (targetQuoteId && q.id === targetQuoteId) ||
          (targetQuoteNo && q.quotation_number === targetQuoteNo)
            ? {
                ...q,
                status: "approved",
                is_converted: false,
                is_invoiced: false,
                invoice_id: null,
                invoice_number: null,
                invoiced_at: null,
                updated_at: now,
              }
            : q
        )
      );
    }

    // 3. Update status in Supabase
    try {
      await supabase
        .from("finance_invoices" as any)
        .update({
          status: "void",
          void_reason: cleanReason,
          void_at: now,
          void_by: actorId,
          updated_at: now,
        })
        .eq("id", id);
    } catch {
      // local fallback
    }

    // 4. Update local storage
    const updatedInvoices = invoices.map((inv) =>
      inv.id === id
        ? {
            ...inv,
            status: "void" as const,
            void_reason: cleanReason,
            void_at: now,
            void_by: actorId,
            updated_at: now,
          }
        : inv
    );
    setLocal(STORAGE_KEYS.INVOICES, updatedInvoices);

    // 5. Notify staff & technician about voided invoice/struk
    void supabase.functions
      .invoke("notify-staff-update", {
        body: {
          action: "finance_event",
          order_id: invoice.ticket_id || null,
          ticket_number: invoice.ticket_number || null,
          updated_by: actorId || null,
          finance_event: {
            event_type: "invoice_voided",
            document_id: invoice.id,
            document_number: invoice.invoice_number,
            document_category: invoice.document_category || "struk",
            customer_name: invoice.customer_company || invoice.customer_name,
            grand_total: invoice.grand_total,
            reason: cleanReason,
            finance_url: `/dashboard/finance/documents?tab=${
              invoice.document_category === "invoice" ? "invoice" : "struk"
            }&invoiceId=${encodeURIComponent(invoice.id || invoice.invoice_number)}`,
          },
        },
      })
      .catch((err) => console.warn("Push notification on invoice_voided failed:", err));
  },

  async updateInvoice(
    id: string,
    payload: {
      customer_name: string;
      customer_phone?: string;
      payment_method: "Tunai" | "Transfer" | "QRIS";
      discount_type: "fixed" | "percent";
      discount_value: number;
      amount_paid: number;
      notes?: string | null;
      items: {
        id?: string;
        product_id?: string | null;
        product_name: string;
        purchase_price: number;
        selling_price: number;
        quantity: number;
        is_from_ticket?: boolean;
      }[];
    },
    userId?: string
  ): Promise<FinanceInvoice> {
    const invoices = await this.getInvoices();
    const existing = invoices.find((inv) => inv.id === id);
    if (!existing) throw new Error("Struk / Nota tidak ditemukan");

    const now = new Date().toISOString();
    let actorId: string | null = userId || null;
    if (!actorId) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        actorId = authData?.user?.id || null;
      } catch {
        actorId = null;
      }
    }

    const updatedItems: FinanceInvoiceItem[] = payload.items.map((it, idx) => {
      const qty = Math.max(1, Number(it.quantity) || 1);
      const sell = Math.max(0, Number(it.selling_price) || 0);
      const buy = Math.max(0, Number(it.purchase_price) || 0);
      return {
        id: it.id || `item-${Date.now()}-${idx}`,
        invoice_id: id,
        product_id: it.product_id || null,
        product_name: it.product_name.trim() || "Item",
        purchase_price: buy,
        selling_price: sell,
        quantity: qty,
        subtotal: qty * sell,
        is_from_ticket: Boolean(it.is_from_ticket),
        created_at: now,
      };
    });

    const subtotal = updatedItems.reduce((sum, item) => sum + item.subtotal, 0);
    const total_hpp = updatedItems.reduce(
      (sum, item) => sum + item.purchase_price * item.quantity,
      0
    );

    let total_discount = 0;
    if (payload.discount_type === "percent") {
      total_discount = Math.round((subtotal * (payload.discount_value || 0)) / 100);
    } else {
      total_discount = Math.min(subtotal, Math.max(0, payload.discount_value || 0));
    }

    const grand_total = Math.max(0, subtotal - total_discount);
    const amount_paid = Math.max(0, Number(payload.amount_paid) || 0);
    const change_amount = Math.max(0, amount_paid - grand_total);

    const updatedRecord: FinanceInvoice = {
      ...existing,
      customer_name: payload.customer_name.trim() || "Pelanggan Umum",
      customer_phone: payload.customer_phone?.trim() || null,
      payment_method: payload.payment_method,
      discount_type: payload.discount_type,
      discount_value: Math.max(0, payload.discount_value || 0),
      total_discount,
      subtotal,
      total_hpp,
      grand_total,
      amount_paid,
      change_amount,
      notes: payload.notes ?? existing.notes ?? null,
      edited_at: now,
      edited_by: actorId,
      updated_at: now,
      items: updatedItems,
    };

    try {
      await supabase
        .from("finance_invoices" as any)
        .update({
          customer_name: updatedRecord.customer_name,
          customer_phone: updatedRecord.customer_phone,
          subtotal,
          discount_type: updatedRecord.discount_type,
          discount_value: updatedRecord.discount_value,
          total_discount,
          total_hpp,
          grand_total,
          payment_method: updatedRecord.payment_method,
          amount_paid,
          change_amount,
          notes: updatedRecord.notes,
          updated_at: now,
        })
        .eq("id", id);

      await supabase.from("finance_invoice_items" as any).delete().eq("invoice_id", id);
      if (updatedItems.length > 0) {
        await supabase.from("finance_invoice_items" as any).insert(
          updatedItems.map((it) => ({
            invoice_id: id,
            product_id: it.product_id,
            product_name: it.product_name,
            purchase_price: it.purchase_price,
            selling_price: it.selling_price,
            quantity: it.quantity,
            subtotal: it.subtotal,
          }))
        );
      }

      if (existing.ticket_id && existing.status === "paid") {
        await supabase
          .from("service_orders")
          .update({ final_cost: grand_total })
          .eq("id", existing.ticket_id);
      }
    } catch (err) {
      console.warn("Supabase updateInvoice failed, saving to localStorage:", err);
    }

    setLocal(
      STORAGE_KEYS.INVOICES,
      invoices.map((inv) => (inv.id === id ? updatedRecord : inv))
    );

    return updatedRecord;
  },

  // ─── Ticket Sparepart Management (Dashboard Teknisi & Service Billing) ───
  getTicketSpareparts(order: any): TicketSparepart[] {
    if (!order) return [];
    const checks = (order.unit_checks || {}) as Record<string, any>;
    return (checks._used_spareparts || []) as TicketSparepart[];
  },

  async addSparepartToTicket(
    order: { id: string; ticket_number: string; unit_checks?: any; estimated_cost?: number | null },
    product: FinanceProduct,
    quantity: number,
    userId?: string
  ): Promise<TicketSparepart[]> {
    await assertCurrentUserIsTechnician();
    if (quantity <= 0) throw new Error("Jumlah kuantitas harus minimal 1");

    const isServiceItem = Boolean(product.is_service || product.category === "Jasa");
    const availableStock = Math.max(0, Number(product.stock) || 0);
    // Deduct stock ONLY up to what is actually available in inventory (bypass stock check for empty/new/service items)
    const deductQty = isServiceItem ? 0 : Math.min(availableStock, quantity);

    if (deductQty > 0) {
      await this.adjustStock(
        product.id,
        -deductQty,
        "out",
        `Terpakai di Estimasi/Tiket Servis #${order.ticket_number} (${deductQty} ${product.name})`
      );
    }

    const newPart: TicketSparepart = {
      id: `tsp-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      product_id: product.id,
      product_name: product.name,
      sku: product.sku || null,
      unit: product.unit || (isServiceItem ? "Jasa" : "Pcs"),
      category: product.category,
      is_service: isServiceItem,
      purchase_price: isServiceItem ? 0 : Number(product.purchase_price) || 0,
      selling_price: Number(product.selling_price) || 0,
      quantity,
      status: "approved",
      stock_deducted: deductQty > 0,
      stock_deducted_qty: deductQty,
      added_at: new Date().toISOString(),
      added_by: userId,
    };

    const currentChecks = (order.unit_checks || {}) as Record<string, any>;
    const currentParts = (currentChecks._used_spareparts || []) as TicketSparepart[];
    const existingIndex = currentParts.findIndex(
      (p) => p.product_id === product.id && p.status !== "cancelled"
    );

    const updatedParts =
      existingIndex >= 0
        ? currentParts.map((p, idx) =>
            idx === existingIndex
              ? {
                  ...p,
                  quantity: Number(p.quantity || 0) + quantity,
                  stock_deducted: Boolean(p.stock_deducted) || deductQty > 0,
                  stock_deducted_qty: Number(p.stock_deducted_qty || 0) + deductQty,
                }
              : p
          )
        : [...currentParts, newPart];
    const approvedPartsTotal = updatedParts
      .filter((p) => p.status !== "cancelled")
      .reduce((sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1), 0);
    const laborCost = Number(currentChecks._service_labor_cost ?? 0);

    const updatedChecks = {
      ...currentChecks,
      _used_spareparts: updatedParts,
    };

    try {
      await supabase
        .from("service_orders")
        .update({
          unit_checks: updatedChecks as any,
          estimated_cost: approvedPartsTotal + laborCost,
        })
        .eq("id", order.id);
    } catch (err) {
      console.warn("Failed to persist sparepart to service_orders in Supabase:", err);
    }

    return updatedParts;
  },

  async removeSparepartFromTicket(
    order: { id: string; ticket_number: string; unit_checks?: any },
    sparepartId: string
  ): Promise<TicketSparepart[]> {
    await assertCurrentUserIsTechnician();
    const currentChecks = (order.unit_checks || {}) as Record<string, any>;
    const currentParts = (currentChecks._used_spareparts || []) as TicketSparepart[];
    const partToRemove = currentParts.find((p) => p.id === sparepartId);

    if (!partToRemove) return currentParts;

    const restoreQty =
      partToRemove.status === "cancelled"
        ? 0
        : partToRemove.stock_deducted_qty !== undefined
        ? Number(partToRemove.stock_deducted_qty) || 0
        : partToRemove.stock_deducted === false || partToRemove.is_service
        ? 0
        : Number(partToRemove.quantity) || 0;

    if (restoreQty > 0 && partToRemove.product_id) {
      await this.adjustStock(
        partToRemove.product_id,
        restoreQty,
        "in",
        `Dihapus dari Tiket Servis #${order.ticket_number} (${restoreQty} ${partToRemove.product_name})`
      );
    }

    const updatedParts = currentParts.filter((p) => p.id !== sparepartId);
    const approvedPartsTotal = updatedParts
      .filter((p) => p.status !== "cancelled")
      .reduce((sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1), 0);
    const laborCost = Number(currentChecks._service_labor_cost ?? 0);
    const updatedChecks = {
      ...currentChecks,
      _used_spareparts: updatedParts,
    };

    try {
      await supabase
        .from("service_orders")
        .update({
          unit_checks: updatedChecks as any,
          estimated_cost: approvedPartsTotal + laborCost,
        })
        .eq("id", order.id);
    } catch (err) {
      console.warn("Failed to update spareparts on service_orders:", err);
    }

    return updatedParts;
  },

  async toggleTicketSparepartStatus(
    order: { id: string; ticket_number: string; unit_checks?: any },
    sparepartId: string,
    nextStatus: "approved" | "cancelled",
    options?: { fromFinanceQuotation?: boolean }
  ): Promise<{ updatedParts: TicketSparepart[]; estimatedCost: number }> {
    if (!options?.fromFinanceQuotation) {
      await assertCurrentUserIsTechnician();
    }
    const currentChecks = (order.unit_checks || {}) as Record<string, any>;
    const currentParts = (currentChecks._used_spareparts || []) as TicketSparepart[];
    const target = currentParts.find((p) => p.id === sparepartId);
    if (!target) {
      const existingTotal = currentParts
        .filter((p) => p.status !== "cancelled")
        .reduce((sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1), 0);
      return {
        updatedParts: currentParts,
        estimatedCost: existingTotal + Number(currentChecks._service_labor_cost ?? 0),
      };
    }

    const prevStatus = target.status === "cancelled" ? "cancelled" : "approved";
    if (prevStatus === nextStatus) {
      const existingTotal = currentParts
        .filter((p) => p.status !== "cancelled")
        .reduce((sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1), 0);
      return {
        updatedParts: currentParts,
        estimatedCost: existingTotal + Number(currentChecks._service_labor_cost ?? 0),
      };
    }

    let nextDeducted = Boolean(target.stock_deducted);
    let nextDeductedQty =
      target.stock_deducted_qty !== undefined
        ? Number(target.stock_deducted_qty) || 0
        : target.stock_deducted === false || target.is_service
        ? 0
        : Number(target.quantity) || 0;

    if (nextStatus === "cancelled") {
      if (nextDeductedQty > 0 && target.product_id) {
        try {
          await this.adjustStock(
            target.product_id,
            nextDeductedQty,
            "in",
            `Pengembalian stok pembatalan parsial Tiket #${order.ticket_number} (${nextDeductedQty} ${target.product_name})`
          );
        } catch (err) {
          console.warn("Failed to restore partial cancelled stock:", err);
        }
      }
      nextDeducted = false;
      nextDeductedQty = 0;
    } else if (!target.is_service && target.product_id) {
      try {
        const products = await this.getProducts();
        const prod = products.find((p) => p.id === target.product_id);
        const avail = Math.max(0, Number(prod?.stock) || 0);
        const deduct = Math.min(avail, Number(target.quantity) || 1);
        if (deduct > 0) {
          await this.adjustStock(
            target.product_id,
            -deduct,
            "out",
            `Pengaktifan ulang item Tiket #${order.ticket_number} (${deduct} ${target.product_name})`
          );
          nextDeducted = true;
          nextDeductedQty = deduct;
        }
      } catch (err) {
        console.warn("Failed to re-deduct stock on item restore:", err);
      }
    }

    const updatedParts: TicketSparepart[] = currentParts.map((p) =>
      p.id === sparepartId
        ? {
            ...p,
            status: nextStatus,
            stock_deducted: nextDeducted,
            stock_deducted_qty: nextDeductedQty,
          }
        : p
    );

    const approvedPartsTotal = updatedParts
      .filter((p) => p.status !== "cancelled")
      .reduce((sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1), 0);
    const laborCost = Number(currentChecks._service_labor_cost ?? 0);
    const estimatedCost = approvedPartsTotal + laborCost;

    const updatedChecks: Record<string, any> = {
      ...currentChecks,
      _used_spareparts: updatedParts,
    };

    try {
      await supabase
        .from("service_orders")
        .update({
          unit_checks: updatedChecks as any,
          estimated_cost: estimatedCost,
        })
        .eq("id", order.id);
    } catch (err) {
      console.warn("Failed to persist partial cancellation on service_orders:", err);
    }

    return { updatedParts, estimatedCost };
  },

  async saveTicketServiceAction(
    order: { id: string; unit_checks?: any },
    actionNote: string,
    laborCost: number,
    isPureService?: boolean
  ): Promise<Record<string, any>> {
    await assertCurrentUserIsTechnician();
    const currentChecks = (order.unit_checks || {}) as Record<string, any>;
    const updatedChecks = {
      ...currentChecks,
      _technician_action_note: actionNote.trim(),
      _service_labor_cost: laborCost >= 0 ? laborCost : 0,
      ...(typeof isPureService === "boolean"
        ? { _is_pure_service: isPureService }
        : {}),
    };

    const { error } = await supabase
      .from("service_orders")
      .update({
        unit_checks: updatedChecks as any,
        estimated_cost: laborCost >= 0 ? laborCost : 0,
      })
      .eq("id", order.id);

    if (error) {
      throw new Error(error.message || "Gagal menyimpan estimasi jasa ke database");
    }

    return updatedChecks;
  },

  async restoreCancelledTicketSpareparts(order: any): Promise<void> {
    if (!order) return;
    const checks = (order.unit_checks || {}) as Record<string, any>;
    const parts = (checks._used_spareparts || []) as TicketSparepart[];
    if (!parts || parts.length === 0) return;

    for (const part of parts) {
      const restoreQty =
        part.status === "cancelled"
          ? 0
          : part.stock_deducted_qty !== undefined
          ? Number(part.stock_deducted_qty) || 0
          : part.stock_deducted === false || part.is_service
          ? 0
          : Number(part.quantity) || 0;
      if (part.product_id && restoreQty > 0) {
        try {
          await this.adjustStock(
            part.product_id,
            restoreQty,
            "in",
            `Pengembalian stok pembatalan tiket servis #${order.ticket_number} (${restoreQty} ${part.product_name})`
          );
        } catch (err) {
          console.warn(`Failed to return stock for cancelled ticket item ${part.product_id}:`, err);
        }
      }
    }

    const updatedChecks = {
      ...checks,
      _used_spareparts: [],
    };

    try {
      await supabase
        .from("service_orders")
        .update({ unit_checks: updatedChecks as any })
        .eq("id", order.id);
    } catch {
      // ignore
    }
  },

  generateApprovalTokenString(): string {
    const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    let rand = "";
    try {
      const bytes = new Uint8Array(10);
      crypto.getRandomValues(bytes);
      for (let i = 0; i < bytes.length; i++) {
        rand += chars[bytes[i] % chars.length];
      }
    } catch {
      rand = Math.random().toString(36).slice(2, 12).padEnd(10, "0");
    }
    return `tok_srv_${rand}`;
  },

  async ensureTicketApprovalToken(order: any): Promise<string> {
    if (!order?.id) throw new Error("Data tiket tidak valid");
    const checks = (order.unit_checks || {}) as Record<string, any>;
    const existingColToken =
      typeof order.approval_token === "string" ? order.approval_token.trim() : "";
    const existingCheckToken =
      typeof checks._approval_token === "string" ? checks._approval_token.trim() : "";

    if (
      existingColToken &&
      (!order.approval_status || order.approval_status === "pending")
    ) {
      return existingColToken;
    }

    const token = existingColToken || existingCheckToken || this.generateApprovalTokenString();
    const nowIso = new Date().toISOString();
    const nextChecks = {
      ...checks,
      _approval_token: token,
      _approval_token_created_at: nowIso,
      _approval_status: "pending",
    };

    try {
      const { error } = await supabase
        .from("service_orders")
        .update({
          approval_token: token,
          approval_token_created_at: nowIso,
          approval_status: "pending",
          unit_checks: nextChecks as any,
        } as any)
        .eq("id", order.id);

      if (error && /approval_token|approval_status/i.test(error.message || "")) {
        await supabase
          .from("service_orders")
          .update({ unit_checks: nextChecks as any })
          .eq("id", order.id);
      }
    } catch (err) {
      console.warn("Failed to persist approval_token on service_orders:", err);
    }

    return token;
  },

  buildCustomerApprovalWhatsAppMessage(
    order: any,
    approvalToken: string,
    overrides?: { totalCost?: number; actionNote?: string }
  ): string {
    const checks = (order?.unit_checks || {}) as Record<string, any>;
    const parts = ((checks._used_spareparts || []) as TicketSparepart[]).filter(
      (p) => p.status !== "cancelled"
    );
    const partsTotal = parts.reduce(
      (sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1),
      0
    );
    const explicitLegacyLabor = Number(checks._service_labor_cost || 0);
    const totalCost =
      overrides?.totalCost !== undefined
        ? Number(overrides.totalCost)
        : parts.length > 0
          ? partsTotal + explicitLegacyLabor
          : Number(order?.estimated_cost ?? explicitLegacyLabor ?? 0);

    const unitBase = [order?.device_type, order?.device_brand, order?.device_model]
      .filter(Boolean)
      .join(" ");
    const unitDisplay = unitBase
      ? order?.serial_number
        ? `${unitBase} / SN: ${order.serial_number}`
        : unitBase
      : order?.serial_number || "Perangkat Elektronik";

    const itemsSummary = parts
      .map((p) => `${p.product_name} (${p.quantity}x)`)
      .join(", ");

    const actionDisplay =
      overrides?.actionNote?.trim() ||
      checks._technician_action_note ||
      itemsSummary ||
      order?.damage_description ||
      order?.problem_explanation ||
      "Perbaikan unit sesuai hasil diagnosa teknisi";

    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const approvalUrl = `${origin}/track/${order?.ticket_number}?token=${encodeURIComponent(
      approvalToken
    )}`;

    return (
      `Halo Kak ${order?.customer_name || "Pelanggan"},\n\n` +
      `Berikut adalah hasil diagnosis & estimasi biaya perbaikan untuk unit Anda di Zona Service Balikpapan:\n\n` +
      `📋 No. Tiket: ${order?.ticket_number || "-"}\n` +
      `💻 Unit: ${unitDisplay}\n` +
      `🔍 Info Kerusakan & Perbaikan: ${actionDisplay}\n` +
      `💰 Estimasi Biaya: Rp ${Math.max(0, totalCost).toLocaleString("id-ID")}\n\n` +
      `Mohon konfirmasi persetujuan Anda untuk melanjutkan pengerjaan atau pembatalan melalui link resmi berikut:\n` +
      `🔗 ${approvalUrl}\n\n` +
      `(Link ini bersifat rahasia dan aman khusus untuk tiket Anda. Berlaku hingga konfirmasi dibuat).\n\n` +
      `Terima kasih,\n` +
      `Zona Service Balikpapan`
    );
  },

  async getUnbilledServiceOrders(): Promise<any[]> {
    try {
      const data = await runSupabaseQuery(async () =>
        supabase
          .from("service_orders")
          .select("*")
          .in("status", ["Siap diAmbil", "Selesai"])
          .is("deleted_at", null)
          .order("updated_at", { ascending: false })
      );

      if (!data) return getLocal<any[]>(STORAGE_KEYS.UNBILLED_ORDERS, []);

      const unbilled = data.filter((order) => {
        const checks = (order.unit_checks || {}) as Record<string, any>;
        return checks._invoice_status !== "invoiced";
      });
      setLocal(STORAGE_KEYS.UNBILLED_ORDERS, unbilled);
      return unbilled;
    } catch (err) {
      console.warn("Failed to fetch unbilled service orders from Supabase, using cache:", err);
      return getLocal<any[]>(STORAGE_KEYS.UNBILLED_ORDERS, []);
    }
  },

  // ─── Expenses ───
  async getExpenses(): Promise<FinanceExpense[]> {
    try {
      const data = await runSupabaseQuery(async () =>
        supabase
          .from("finance_expenses" as any)
          .select("*")
          .order("date", { ascending: false })
      );

      if (data && data.length > 0) {
        const list = data as unknown as FinanceExpense[];
        setLocal(STORAGE_KEYS.EXPENSES, list);
        return list;
      }

      return getLocal<FinanceExpense[]>(STORAGE_KEYS.EXPENSES, []);
    } catch {
      return getLocal<FinanceExpense[]>(STORAGE_KEYS.EXPENSES, []);
    }
  },

  async createExpense(payload: Omit<FinanceExpense, "id" | "created_at" | "updated_at">): Promise<FinanceExpense> {
    const now = new Date().toISOString();
    try {
      const { data, error } = await supabase
        .from("finance_expenses" as any)
        .insert([{ ...payload, updated_at: now }])
        .select()
        .single();

      if (error) throw error;
      const created = data as unknown as FinanceExpense;

      const local = getLocal<FinanceExpense[]>(STORAGE_KEYS.EXPENSES, []);
      setLocal(STORAGE_KEYS.EXPENSES, [created, ...local]);
      return created;
    } catch {
      const id = `exp-${Date.now()}`;
      const newExpense: FinanceExpense = {
        id,
        ...payload,
        created_at: now,
        updated_at: now,
      };
      const local = getLocal<FinanceExpense[]>(STORAGE_KEYS.EXPENSES, []);
      setLocal(STORAGE_KEYS.EXPENSES, [newExpense, ...local]);
      return newExpense;
    }
  },

  async updateExpense(id: string, updates: Partial<FinanceExpense>): Promise<FinanceExpense> {
    const now = new Date().toISOString();
    try {
      const { data, error } = await supabase
        .from("finance_expenses" as any)
        .update({ ...updates, updated_at: now })
        .eq("id", id)
        .select()
        .single();

      if (error) throw error;
      const updated = data as unknown as FinanceExpense;

      const local = getLocal<FinanceExpense[]>(STORAGE_KEYS.EXPENSES, []);
      setLocal(STORAGE_KEYS.EXPENSES, local.map((e) => (e.id === id ? updated : e)));
      return updated;
    } catch {
      const local = getLocal<FinanceExpense[]>(STORAGE_KEYS.EXPENSES, []);
      const existing = local.find((e) => e.id === id);
      if (!existing) throw new Error("Pengeluaran tidak ditemukan");
      const updated: FinanceExpense = { ...existing, ...updates, updated_at: now };
      setLocal(STORAGE_KEYS.EXPENSES, local.map((e) => (e.id === id ? updated : e)));
      return updated;
    }
  },

  async deleteExpense(id: string): Promise<void> {
    try {
      await supabase.from("finance_expenses" as any).delete().eq("id", id);
    } catch {
      // ignore
    }
    const local = getLocal<FinanceExpense[]>(STORAGE_KEYS.EXPENSES, []);
    setLocal(STORAGE_KEYS.EXPENSES, local.filter((e) => e.id !== id));
  },

  // ─── Customers & Finance Settings (Digital Signature + Bank) ───
  async getSavedCustomers(): Promise<FinanceSavedCustomer[]> {
    try {
      const data = await runSupabaseQuery(async () =>
        supabase
          .from("saved_customers")
          .select("*")
          .order("created_at", { ascending: false })
      );
      const list = (data || []) as unknown as FinanceSavedCustomer[];
      setLocal(STORAGE_KEYS.SAVED_CUSTOMERS, list);
      return list;
    } catch (err) {
      console.warn("Failed to fetch saved_customers, using cache:", err);
      return getLocal<FinanceSavedCustomer[]>(STORAGE_KEYS.SAVED_CUSTOMERS, []);
    }
  },

  async searchCustomers(
    query: string,
    limit = 12
  ): Promise<FinanceSavedCustomer[]> {
    const cleanQ = (query || "").trim();
    if (cleanQ.length < 2) return [];

    const lowerQ = cleanQ.toLowerCase();
    const normDigits = normalizePhoneForMatch(cleanQ);
    const localPool = getLocal<FinanceSavedCustomer[]>(
      STORAGE_KEYS.SAVED_CUSTOMERS,
      []
    );

    const filterList = (list: FinanceSavedCustomer[]) =>
      list
        .filter((c) => {
          const nameMatch = (c.customer_name || "").toLowerCase().includes(lowerQ);
          const compMatch = (c.nama_perusahaan || "").toLowerCase().includes(lowerQ);
          const phoneRawMatch = (c.customer_phone || "").toLowerCase().includes(lowerQ);
          const phoneNormMatch =
            normDigits.length >= 2 &&
            normalizePhoneForMatch(c.customer_phone).includes(normDigits);
          return nameMatch || compMatch || phoneRawMatch || phoneNormMatch;
        })
        .slice(0, limit);

    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc(
        "search_customers" as any,
        { p_query: cleanQ, p_limit: limit }
      );
      if (!rpcErr && Array.isArray(rpcData)) {
        return rpcData as unknown as FinanceSavedCustomer[];
      }

      const escaped = cleanQ.replace(/[,%()]/g, " ").trim();
      const orParts = [
        `customer_name.ilike.%${escaped}%`,
        `nama_perusahaan.ilike.%${escaped}%`,
        `customer_phone.ilike.%${escaped}%`,
      ];
      if (normDigits.length >= 3 && normDigits !== escaped) {
        orParts.push(`customer_phone.ilike.%${normDigits}%`);
      }

      const { data, error } = await supabase
        .from("saved_customers")
        .select("*")
        .or(orParts.join(","))
        .order("created_at", { ascending: false })
        .limit(limit);

      if (!error && Array.isArray(data)) {
        return data as unknown as FinanceSavedCustomer[];
      }
    } catch {
      // Fallback to cached local customers
    }

    return filterList(localPool);
  },

  async upsertCustomerFromTransaction(payload: {
    customer_id?: string | null;
    customer_name: string;
    customer_company?: string | null;
    customer_phone?: string | null;
    customer_address?: string | null;
    customer_email?: string | null;
    created_by?: string | null;
  }): Promise<FinanceSavedCustomer | null> {
    if (
      isWalkInCustomer(
        payload.customer_name,
        payload.customer_phone,
        payload.customer_company
      )
    ) {
      return null;
    }

    const cleanName = (payload.customer_name || "").trim();
    const cleanCompany = (payload.customer_company || "").trim() || null;
    const cleanPhone = (payload.customer_phone || "").trim();
    const cleanAddress = (payload.customer_address || "").trim() || null;
    const cleanEmail = (payload.customer_email || "").trim() || null;
    const normTargetPhone = normalizePhoneForMatch(cleanPhone);

    let actorId = payload.created_by || null;
    if (!actorId) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        actorId = authData?.user?.id || null;
      } catch {
        actorId = null;
      }
    }

    const syncLocalCache = (cust: FinanceSavedCustomer) => {
      const local = getLocal<FinanceSavedCustomer[]>(
        STORAGE_KEYS.SAVED_CUSTOMERS,
        []
      );
      const existsIdx = local.findIndex(
        (c) =>
          c.id === cust.id ||
          (normTargetPhone &&
            normalizePhoneForMatch(c.customer_phone) === normTargetPhone)
      );
      const next =
        existsIdx >= 0
          ? local.map((c, idx) => (idx === existsIdx ? cust : c))
          : [cust, ...local];
      setLocal(STORAGE_KEYS.SAVED_CUSTOMERS, next);
    };

    try {
      // Check existing by customer_id or normalized phone first
      const pool = await this.getSavedCustomers();
      const matched =
        (payload.customer_id
          ? pool.find((c) => c.id === payload.customer_id)
          : undefined) ||
        pool.find(
          (c) =>
            normTargetPhone &&
            normalizePhoneForMatch(c.customer_phone) === normTargetPhone
        );

      if (matched) {
        const updates: Record<string, any> = {};
        if (!matched.customer_address?.trim() && cleanAddress) {
          updates.customer_address = cleanAddress;
        }
        if (!matched.nama_perusahaan?.trim() && cleanCompany) {
          updates.nama_perusahaan = cleanCompany;
        }
        if (!matched.customer_email?.trim() && cleanEmail) {
          updates.customer_email = cleanEmail;
        }

        if (Object.keys(updates).length > 0 && !matched.id.startsWith("cust-")) {
          const { data: updData, error: updErr } = await supabase
            .from("saved_customers")
            .update(updates as any)
            .eq("id", matched.id)
            .select()
            .single();

          if (!updErr && updData) {
            const updatedRec = updData as unknown as FinanceSavedCustomer;
            syncLocalCache(updatedRec);
            return updatedRec;
          }
        }

        const mergedLocal: FinanceSavedCustomer = {
          ...matched,
          ...updates,
        };
        syncLocalCache(mergedLocal);
        return mergedLocal;
      }

      // Not found in pool -> try RPC upsert_saved_customer first
      const { data: rpcRow, error: rpcErr } = await supabase.rpc(
        "upsert_saved_customer" as any,
        {
          p_customer_name: cleanName || cleanCompany || "Pelanggan",
          p_customer_phone: cleanPhone,
          p_nama_perusahaan: cleanCompany,
          p_customer_address: cleanAddress,
          p_customer_email: cleanEmail,
          p_created_by: actorId,
        }
      );

      if (!rpcErr && rpcRow) {
        const created = rpcRow as unknown as FinanceSavedCustomer;
        syncLocalCache(created);
        return created;
      }

      // Direct insert fallback if RPC isn't migrated yet
      if (actorId) {
        const created = await this.createSavedCustomer({
          customer_name: cleanName || cleanCompany || "Pelanggan",
          customer_phone: cleanPhone,
          customer_company: cleanCompany,
          customer_address: cleanAddress,
          customer_email: cleanEmail,
          created_by: actorId,
        });
        if (created) {
          syncLocalCache(created);
          return created;
        }
      }
    } catch (err) {
      console.warn("upsertCustomerFromTransaction warning:", err);
    }

    return null;
  },

  async createSavedCustomer(payload: {
    customer_name: string;
    customer_phone: string;
    customer_email?: string | null;
    nama_perusahaan?: string | null;
    customer_company?: string | null;
    customer_address?: string | null;
    created_by: string;
  }): Promise<FinanceSavedCustomer | null> {
    try {
      const insertObj: any = {
        customer_name: payload.customer_name.trim(),
        customer_phone: payload.customer_phone.trim(),
        customer_email: payload.customer_email?.trim() || null,
        nama_perusahaan:
          (payload.nama_perusahaan ?? payload.customer_company)?.trim() || null,
        customer_address: payload.customer_address?.trim() || null,
        created_by: payload.created_by,
      };
      let { data, error } = await supabase
        .from("saved_customers")
        .insert(insertObj)
        .select()
        .single();

      if (
        error &&
        /nama_perusahaan|customer_address/i.test(error.message || "")
      ) {
        if (/nama_perusahaan/i.test(error.message || "")) {
          delete insertObj.nama_perusahaan;
        }
        if (/customer_address/i.test(error.message || "")) {
          delete insertObj.customer_address;
        }
        const retry = await supabase
          .from("saved_customers")
          .insert(insertObj)
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) throw error;
      const created = data as unknown as FinanceSavedCustomer;
      const local = getLocal<FinanceSavedCustomer[]>(
        STORAGE_KEYS.SAVED_CUSTOMERS,
        []
      );
      setLocal(STORAGE_KEYS.SAVED_CUSTOMERS, [
        created,
        ...local.filter((c) => c.id !== created.id),
      ]);
      return created;
    } catch (err) {
      console.warn("Failed to create saved customer:", err);
      return null;
    }
  },

  async getFinanceSettings(): Promise<FinanceSettings> {
    const local = normalizeLegacyBankSettings(
      getLocal<FinanceSettings>(STORAGE_KEYS.SETTINGS, DEFAULT_FINANCE_SETTINGS)
    );
    try {
      const { data, error } = await supabase
        .from("finance_settings" as any)
        .select("*")
        .eq("id", "default")
        .maybeSingle();

      if (!error && data) {
        const merged = normalizeLegacyBankSettings({
          ...DEFAULT_FINANCE_SETTINGS,
          ...(data as any),
        });
        setLocal(STORAGE_KEYS.SETTINGS, merged);
        return merged;
      }
      setLocal(STORAGE_KEYS.SETTINGS, local);
      return local;
    } catch {
      return local;
    }
  },

  async saveFinanceSettings(
    payload: Partial<FinanceSettings> & { updated_by?: string | null }
  ): Promise<FinanceSettings> {
    const current = await this.getFinanceSettings();
    const updated: FinanceSettings = {
      ...current,
      ...payload,
      id: "default",
      updated_at: new Date().toISOString(),
    };
    setLocal(STORAGE_KEYS.SETTINGS, updated);

    try {
      await supabase.from("finance_settings" as any).upsert({
        id: "default",
        digital_signature_url: updated.digital_signature_url || null,
        signer_name: updated.signer_name || "Bambang Harmoko",
        signer_title: updated.signer_title || "Finance",
        bank_name: updated.bank_name || "Bank Mandiri",
        bank_account_number: updated.bank_account_number || "1490013639838",
        bank_account_holder: updated.bank_account_holder || "BAMBANG HARMOKO",
        updated_at: updated.updated_at,
        updated_by: payload.updated_by || null,
      });
    } catch (err) {
      console.warn("Supabase finance_settings upsert failed, saved locally:", err);
    }

    return updated;
  },

  // ─── Quotations (Penawaran Resmi Corporate / Instansi) ───
  async getQuotations(): Promise<FinanceQuotation[]> {
    try {
      const quotes = await runSupabaseQuery(async () =>
        supabase
          .from("finance_quotations" as any)
          .select("*")
          .order("created_at", { ascending: false })
      );

      if (Array.isArray(quotes)) {
        if (quotes.length === 0) {
          setLocal(STORAGE_KEYS.QUOTATIONS, []);
          return [];
        }
        const items = await runSupabaseQuery(async () =>
          supabase.from("finance_quotation_items" as any).select("*")
        ).catch(() => [] as any[]);

        const itemsMap = (items || []).reduce((acc: any, it: any) => {
          if (!acc[it.quotation_id]) acc[it.quotation_id] = [];
          acc[it.quotation_id].push(it);
          return acc;
        }, {});

        const localCached = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
        const localById = new Map(localCached.map((l) => [l.id, l]));
        const localInvoices = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
        const activeInvByQuoteId = new Map<string, FinanceInvoice>();
        localInvoices.forEach((inv) => {
          if (inv.status !== "void" && inv.quotation_id && !activeInvByQuoteId.has(inv.quotation_id)) {
            activeInvByQuoteId.set(inv.quotation_id, inv);
          }
        });
        const actorMap = await resolveActorIdentities(
          (quotes as any[]).map((q) => q.created_by)
        );

        const dbList: FinanceQuotation[] = (quotes as unknown as FinanceQuotation[]).map((q): FinanceQuotation => {
          const cached = localById.get(q.id);
          const linkedInv = activeInvByQuoteId.get(q.id);
          const actor = q.created_by ? actorMap[q.created_by] : undefined;
          const isConverted = Boolean(
            q.is_converted ||
              q.is_invoiced ||
              q.status === "invoiced" ||
              cached?.is_converted ||
              cached?.is_invoiced ||
              cached?.status === "invoiced" ||
              linkedInv
          );
          const resolvedStatus: FinanceQuotation["status"] = isConverted
            ? "invoiced"
            : q.status;

          return {
            ...q,
            status: resolvedStatus,
            is_converted: isConverted,
            is_invoiced: isConverted,
            invoice_id: q.invoice_id || cached?.invoice_id || linkedInv?.id || null,
            invoice_number:
              q.invoice_number ||
              cached?.invoice_number ||
              linkedInv?.invoice_number ||
              null,
            invoiced_at:
              q.invoiced_at || cached?.invoiced_at || linkedInv?.created_at || null,
            tax_operation: q.tax_operation || cached?.tax_operation || null,
            signer_name: q.signer_name || actor?.full_name || cached?.signer_name || null,
            signer_role: q.signer_role || cached?.signer_role || actor?.role || null,
            quotation_type: q.quotation_type || (q.ticket_id || q.ticket_number ? "service" : "goods"),
            items: (itemsMap[q.id] || q.items || cached?.items || []).map((it: any) => {
              const cachedItem = (cached?.items || []).find(
                (ci) => ci.id === it.id || (ci.description === it.description && ci.quantity === it.quantity)
              );
              return {
                ...it,
                status: it.status || cachedItem?.status || "approved",
              };
            }),
          };
        });
        setLocal(STORAGE_KEYS.QUOTATIONS, dbList);
        return dbList;
      }

      return getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    } catch {
      return getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    }
  },

  async getQuotationById(id: string): Promise<FinanceQuotation | null> {
    const list = await this.getQuotations();
    return list.find((q) => q.id === id) || null;
  },

  async getQuotationsByTicketId(
    ticketId: string,
    ticketNumber?: string
  ): Promise<FinanceQuotation[]> {
    const list = await this.getQuotations();
    const normTicketId = String(ticketId || "").trim();
    const normTicketNo = String(ticketNumber || "").trim().toUpperCase();
    return list.filter(
      (q) =>
        (normTicketId && (q.ticket_id === normTicketId || q.ticket_number === normTicketId)) ||
        (normTicketNo && String(q.ticket_number || "").trim().toUpperCase() === normTicketNo)
    );
  },

  async generateQuotationNumber(type: "service" | "goods" = "service"): Promise<string> {
    const ddmmyyyy = formatDateDDMMYYYY(new Date());
    const typeCode = type === "goods" ? "OFF-BRG" : "OFF-SVC";
    const prefix = `ZS/${typeCode}/${ddmmyyyy}/`;
    const codes: Array<string | null | undefined> = [];

    try {
      const { data } = await supabase
        .from("finance_quotations" as any)
        .select("quotation_number")
        .ilike("quotation_number", `${prefix}%`);
      if (Array.isArray(data)) {
        data.forEach((row: any) => codes.push(row?.quotation_number));
      }
    } catch {
      // ignore and rely on local fallback
    }

    const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    localQuotes.forEach((q) => codes.push(q.quotation_number));

    const seq = getNextSequenceForPrefix(codes, prefix);
    return `${prefix}${seq}`; // Contoh: ZS/OFF-SVC/01122026/0001 atau ZS/OFF-BRG/01122026/0001
  },

  async getActiveQuotationMap(): Promise<Record<string, FinanceQuotation>> {
    const map: Record<string, FinanceQuotation> = {};
    const quotes = await this.getQuotations();
    for (const q of quotes) {
      if (!isQuotationActive(q)) continue;
      if (q.ticket_id && !map[q.ticket_id]) map[q.ticket_id] = q;
      if (q.ticket_number && !map[q.ticket_number]) map[q.ticket_number] = q;
    }
    return map;
  },

  async getServiceOrdersForQuotation(): Promise<any[]> {
    try {
      const [ordersData, activeMap] = await Promise.all([
        runSupabaseQuery(async () =>
          supabase
            .from("service_orders")
            .select("*")
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
        ),
        this.getActiveQuotationMap(),
      ]);

      const mapped = (ordersData || []).map((order: any) => {
        const activeQuote =
          activeMap[order.id] ||
          (order.ticket_number ? activeMap[order.ticket_number] : undefined) ||
          null;
        return {
          ...order,
          active_quotation: activeQuote,
          has_active_quotation: Boolean(activeQuote),
        };
      });
      setLocal(STORAGE_KEYS.SERVICE_ORDERS, mapped);
      return mapped;
    } catch (err) {
      console.warn("Failed to fetch service orders for quotation, using cache:", err);
      return getLocal<any[]>(STORAGE_KEYS.SERVICE_ORDERS, []);
    }
  },

  async createQuotation(payload: {
    quotation_type?: "service" | "goods";
    ticket_id?: string | null;
    ticket_number?: string | null;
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
    items: {
      product_id?: string | null;
      description: string;
      quantity: number;
      unit?: string;
      unit_price: number;
      item_discount?: number;
      is_sparepart?: boolean;
    }[];
    discount_type: "fixed" | "percent";
    discount_value: number;
    is_tax_active?: boolean;
    tax_type?: string | null;
    tax_rate?: number | null;
    tax_amount?: number | null;
    tax_operation?: "add" | "deduct";
    notes?: string | null;
    created_by?: string | null;
    author_name?: string | null;
  }): Promise<FinanceQuotation> {
    const now = new Date();
    const quotation_type: "service" | "goods" = payload.quotation_type || "service";

    // Backend validation: Single Active Quotation per Service Ticket
    if (quotation_type === "service" && (payload.ticket_id || payload.ticket_number)) {
      const activeMap = await this.getActiveQuotationMap();
      const existingActive =
        (payload.ticket_id ? activeMap[payload.ticket_id] : undefined) ||
        (payload.ticket_number ? activeMap[payload.ticket_number] : undefined);
      if (existingActive) {
        throw new Error(
          `Tiket servis #${payload.ticket_number || ""} masih dalam proses penawaran aktif (${existingActive.quotation_number}). Batalkan/tolak penawaran aktif terlebih dahulu sebelum membuat penawaran baru.`
        );
      }
    }

    const quotation_number = await this.generateQuotationNumber(quotation_type);
    const validUntilDate = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const valid_until = validUntilDate.toISOString().split("T")[0];
    const dateStr = now.toISOString().split("T")[0];
    const isoNow = now.toISOString();
    const settings = await this.getFinanceSettings();

    const newQuotationId = `quot-${Date.now()}`;
    const quotationItems: FinanceQuotationItem[] = payload.items.map((it: any, idx) => {
      const qty = Math.max(1, Number(it.quantity) || 1);
      const price = Math.max(0, Number(it.unit_price) || 0);
      const lineGross = qty * price;
      const itemDiscount = Math.min(lineGross, Math.max(0, Number(it.item_discount) || 0));
      return {
        id: `qitem-${Date.now()}-${idx}`,
        quotation_id: newQuotationId,
        product_id: it.product_id || null,
        description: it.description,
        quantity: qty,
        unit: it.unit || (quotation_type === "service" && !it.is_sparepart ? "Jasa" : "Pcs"),
        unit_price: price,
        item_discount: itemDiscount,
        subtotal: Math.max(0, lineGross - itemDiscount),
        is_sparepart: Boolean(it.is_sparepart),
        status: it.status === "cancelled" ? "cancelled" : "approved",
        created_at: isoNow,
      };
    });

    const subtotal = quotationItems
      .filter((item) => item.status !== "cancelled")
      .reduce((sum, item) => sum + item.subtotal, 0);
    let total_discount = 0;
    if (payload.discount_type === "percent") {
      total_discount = Math.round((subtotal * (payload.discount_value || 0)) / 100);
    } else {
      total_discount = Math.min(subtotal, payload.discount_value || 0);
    }
    const netAfterDiscount = Math.max(0, subtotal - total_discount);

    const is_tax_active = Boolean(payload.is_tax_active);
    const tax_type = is_tax_active ? (payload.tax_type?.trim() || "PPN") : null;
    const tax_rate = is_tax_active ? Math.max(0, Number(payload.tax_rate) || 0) : 0;
    const rawTaxAmount = is_tax_active
      ? Math.max(0, Math.round(Number(payload.tax_amount) ?? (netAfterDiscount * tax_rate) / 100))
      : 0;
    const isDeductTax =
      is_tax_active &&
      (payload.tax_operation === "deduct" ||
        (!payload.tax_operation && /pph/i.test(tax_type || "")));
    const tax_amount = rawTaxAmount;
    const grand_total = is_tax_active
      ? isDeductTax
        ? Math.max(0, netAfterDiscount - tax_amount)
        : netAfterDiscount + tax_amount
      : netAfterDiscount;

    const quotationRecord: FinanceQuotation = {
      id: newQuotationId,
      quotation_number,
      quotation_type,
      ticket_id: payload.ticket_id || null,
      ticket_number: payload.ticket_number || null,
      date: dateStr,
      valid_until,
      customer_id: payload.customer_id || null,
      customer_name: payload.customer_name,
      customer_company: payload.customer_company || null,
      customer_phone: payload.customer_phone,
      customer_email: payload.customer_email || null,
      device_info: payload.device_info || (quotation_type === "goods" ? "Pengadaan Barang & Komponen" : null),
      serial_number: payload.serial_number || null,
      accessories: payload.accessories || null,
      damage_description: payload.damage_description || null,
      technician_diagnosis: payload.technician_diagnosis || null,
      digital_signature_url: payload.digital_signature_url ?? settings.digital_signature_url ?? null,
      signer_name: payload.signer_name || settings.signer_name || "Petugas",
      signer_role: payload.signer_role || settings.signer_title || "Staff",
      items: quotationItems,
      subtotal,
      discount_type: payload.discount_type,
      discount_value: payload.discount_value,
      total_discount,
      is_tax_active,
      tax_type,
      tax_rate,
      tax_amount,
      tax_operation: is_tax_active ? (isDeductTax ? "deduct" : "add") : null,
      grand_total,
      status: "sent",
      notes: payload.notes || null,
      created_by: payload.created_by || null,
      created_at: isoNow,
      updated_at: isoNow,
    };

    // Attempt Supabase insert
    try {
      const insertHeader: any = {
        quotation_number,
        quotation_type,
        ticket_id: payload.ticket_id || null,
        ticket_number: payload.ticket_number || null,
        date: dateStr,
        valid_until,
        customer_id:
          payload.customer_id && !String(payload.customer_id).startsWith("cust-")
            ? payload.customer_id
            : null,
        customer_name: payload.customer_name,
        customer_company: payload.customer_company || null,
        customer_phone: payload.customer_phone,
        customer_email: payload.customer_email || null,
        device_info: quotationRecord.device_info,
        serial_number: payload.serial_number || null,
        accessories: payload.accessories || null,
        damage_description: payload.damage_description || null,
        technician_diagnosis: payload.technician_diagnosis || null,
        digital_signature_url: quotationRecord.digital_signature_url,
        signer_name: quotationRecord.signer_name,
        subtotal,
        discount_type: payload.discount_type,
        discount_value: payload.discount_value,
        total_discount,
        is_tax_active,
        tax_type,
        tax_rate,
        tax_amount,
        tax_operation: is_tax_active ? (isDeductTax ? "deduct" : "add") : null,
        grand_total,
        status: "sent",
        notes: payload.notes || null,
        created_by: payload.created_by || null,
      };

      let { data, error } = await supabase
        .from("finance_quotations" as any)
        .insert([insertHeader])
        .select()
        .single();

      // Fallback if newer columns haven't been migrated in DB yet or ticket_number is still NOT NULL
      if (
        error &&
        /quotation_type|digital_signature_url|signer_name|is_tax_active|tax_type|tax_rate|tax_amount|tax_operation|customer_id|not-null|null value/i.test(
          error.message || ""
        )
      ) {
        delete insertHeader.quotation_type;
        delete insertHeader.digital_signature_url;
        delete insertHeader.signer_name;
        delete insertHeader.is_tax_active;
        delete insertHeader.tax_type;
        delete insertHeader.tax_rate;
        delete insertHeader.tax_amount;
        delete insertHeader.tax_operation;
        delete insertHeader.customer_id;
        if (insertHeader.ticket_number == null) insertHeader.ticket_number = "";
        if (insertHeader.device_info == null) insertHeader.device_info = "Pengadaan Barang & Komponen";
        const retry = await supabase
          .from("finance_quotations" as any)
          .insert([insertHeader])
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (!error && data) {
        const createdQuote = data as unknown as FinanceQuotation;
        quotationRecord.id = createdQuote.id;

        const dbItems = quotationItems.map((it) => ({
          quotation_id: createdQuote.id,
          product_id: it.product_id || null,
          description: it.description,
          quantity: it.quantity,
          unit: it.unit || "Pcs",
          unit_price: it.unit_price,
          item_discount: it.item_discount || 0,
          subtotal: it.subtotal,
          is_sparepart: it.is_sparepart,
          status: it.status || "approved",
        }));

        const { error: itemErr } = await supabase
          .from("finance_quotation_items" as any)
          .insert(dbItems);

        if (itemErr && /unit|item_discount|product_id|status/i.test(itemErr.message || "")) {
          await supabase.from("finance_quotation_items" as any).insert(
            quotationItems.map((it) => ({
              quotation_id: createdQuote.id,
              description: it.description,
              quantity: it.quantity,
              unit_price: it.unit_price,
              subtotal: it.subtotal,
              is_sparepart: it.is_sparepart,
            }))
          );
        }
      }
    } catch (dbErr) {
      console.warn("Supabase quotation insert failed, using local storage:", dbErr);
    }

    // Always update local storage
    const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    setLocal(STORAGE_KEYS.QUOTATIONS, [quotationRecord, ...localQuotes]);

    // Insert service update & internal note to ticket ONLY for service quotations
    if (quotation_type === "service" && payload.ticket_id) {
      try {
        const author = payload.author_name || "Finance";
        await supabase.from("service_updates").insert({
          order_id: payload.ticket_id,
          status: "Menunggu Persetujuan Pelanggan" as any,
          description: `[SURAT PENAWARAN RESMI] Diterbitkan No. ${quotation_number} sebesar Rp ${grand_total.toLocaleString("id-ID")} oleh ${author}. Berlaku s/d ${valid_until}.`,
          updated_by: payload.created_by || undefined,
        });

        // Store quotation summary in ticket's unit_checks
        const { data: ticketData } = await supabase
          .from("service_orders")
          .select("unit_checks")
          .eq("id", payload.ticket_id)
          .single();

        const currentChecks = (ticketData?.unit_checks || {}) as Record<string, any>;
        const nextChecks = {
          ...currentChecks,
          _is_quotation_locked: true,
          _show_acc_popup: false,
          _latest_quotation: {
            id: quotationRecord.id,
            quotation_number,
            grand_total,
            date: dateStr,
            valid_until,
            status: "sent",
          },
        };
        const { error: lockSyncErr } = await supabase
          .from("service_orders")
          .update({
            is_locked: true,
            show_acc_popup: false,
            unit_checks: nextChecks as any,
          } as any)
          .eq("id", payload.ticket_id);

        if (lockSyncErr) {
          await supabase
            .from("service_orders")
            .update({ unit_checks: nextChecks as any })
            .eq("id", payload.ticket_id);
        }
      } catch (err) {
        console.warn("Failed to attach quotation update to ticket:", err);
      }
    }

    // Notify Technician (if service ticket), Admin, Owner, & other Finance staff
    void supabase.functions
      .invoke("notify-staff-update", {
        body: {
          action: "finance_event",
          order_id: quotationRecord.ticket_id || null,
          ticket_number: quotationRecord.ticket_number || null,
          updated_by: payload.created_by || null,
          finance_event: {
            event_type: "quotation_created",
            document_id: quotationRecord.id,
            document_number: quotationRecord.quotation_number,
            customer_name: quotationRecord.customer_company || quotationRecord.customer_name,
            grand_total: quotationRecord.grand_total,
            finance_url: `/dashboard/finance/documents?tab=quotations&previewId=${encodeURIComponent(
              quotationRecord.id
            )}`,
          },
        },
      })
      .catch((err) => console.warn("Push notification on quotation_created failed:", err));

    return quotationRecord;
  },

  async updateQuotationStatus(
    id: string,
    newStatus: "draft" | "sent" | "approved" | "rejected" | "expired",
    options?: {
      authorName?: string;
      userId?: string;
      nextTicketStatus?: string;
    }
  ): Promise<FinanceQuotation> {
    const now = new Date().toISOString();
    let updatedQuote: FinanceQuotation | null = null;

    try {
      const updatePayload: any = {
        status: newStatus,
        updated_at: now,
      };
      if (newStatus === "approved") {
        updatePayload.approved_at = now;
      }
      if (newStatus === "sent") {
        const nextValid = new Date();
        nextValid.setDate(nextValid.getDate() + 14);
        updatePayload.valid_until = nextValid.toISOString().split("T")[0];
      }

      const { data, error } = await supabase
        .from("finance_quotations" as any)
        .update(updatePayload)
        .eq("id", id)
        .select()
        .single();

      if (!error && data) {
        updatedQuote = data as unknown as FinanceQuotation;
      }
    } catch {
      // local fallback below
    }

    const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    const existing = localQuotes.find((q) => q.id === id);
    if (existing) {
      updatedQuote = {
        ...existing,
        status: newStatus,
        approved_at: newStatus === "approved" ? now : existing.approved_at,
        valid_until:
          newStatus === "sent"
            ? new Date(Date.now() + 14 * 86400000).toISOString().split("T")[0]
            : existing.valid_until,
        updated_at: now,
      };
      setLocal(
        STORAGE_KEYS.QUOTATIONS,
        localQuotes.map((q) => (q.id === id ? updatedQuote! : q))
      );
    }

    if (!updatedQuote) throw new Error("Penawaran tidak ditemukan");

    // If approved or rejected, update ticket status and log
    if (updatedQuote.ticket_id) {
      try {
        const author = options?.authorName || "Finance";
        if (newStatus === "approved") {
          const nextStatus = options?.nextTicketStatus || "Disetujui Pelanggan";

          const { data: ticketData } = await supabase
            .from("service_orders")
            .select("unit_checks")
            .eq("id", updatedQuote.ticket_id)
            .single();
          const currentChecks = (ticketData?.unit_checks || {}) as Record<string, any>;
          const nextChecks = {
            ...currentChecks,
            _is_quotation_locked: false,
            _show_acc_popup: true,
            _acc_popup_quotation_number: updatedQuote.quotation_number,
            _acc_popup_quotation_id: updatedQuote.id,
            _latest_quotation: {
              ...(currentChecks._latest_quotation || {}),
              id: updatedQuote.id,
              quotation_number: updatedQuote.quotation_number,
              grand_total: updatedQuote.grand_total,
              status: "approved",
            },
          };

          const { error: accErr } = await supabase
            .from("service_orders")
            .update({
              status: nextStatus as any,
              is_locked: false,
              show_acc_popup: true,
              update_delay_reason: null,
              updated_at: new Date().toISOString(),
              unit_checks: nextChecks as any,
            } as any)
            .eq("id", updatedQuote.ticket_id);

          if (accErr) {
            await supabase
              .from("service_orders")
              .update({
                status: nextStatus as any,
                update_delay_reason: null,
                updated_at: new Date().toISOString(),
                unit_checks: nextChecks as any,
              })
              .eq("id", updatedQuote.ticket_id);
          }

          await supabase.from("service_updates").insert({
            order_id: updatedQuote.ticket_id,
            status: nextStatus as any,
            description: `[PENAWARAN DISETUJUI] Pelanggan menyetujui Surat Penawaran ${updatedQuote.quotation_number} (Rp ${updatedQuote.grand_total.toLocaleString("id-ID")}). Dikonfirmasi oleh ${author}.`,
            updated_by: options?.userId,
          });
        } else if (newStatus === "rejected") {
          const { data: ticketData } = await supabase
            .from("service_orders")
            .select("*")
            .eq("id", updatedQuote.ticket_id)
            .single();

          if (ticketData) {
            try {
              await financeService.restoreCancelledTicketSpareparts(ticketData);
            } catch (err) {
              console.warn("Failed to restore spareparts on quotation rejection:", err);
            }

            const currentChecks = (ticketData.unit_checks || {}) as Record<string, any>;
            const nextChecks = {
              ...currentChecks,
              _is_quotation_locked: false,
              _show_acc_popup: false,
              _latest_quotation: {
                ...(currentChecks._latest_quotation || {}),
                id: updatedQuote.id,
                quotation_number: updatedQuote.quotation_number,
                grand_total: updatedQuote.grand_total,
                status: "rejected",
              },
            };
            const { error: rejErr } = await supabase
              .from("service_orders")
              .update({
                status: "Cancelled" as any,
                is_locked: false,
                show_acc_popup: false,
                unit_checks: nextChecks as any,
              } as any)
              .eq("id", updatedQuote.ticket_id);

            if (rejErr) {
              await supabase
                .from("service_orders")
                .update({
                  status: "Cancelled" as any,
                  unit_checks: nextChecks as any,
                })
                .eq("id", updatedQuote.ticket_id);
            }
          } else {
            await supabase
              .from("service_orders")
              .update({ status: "Cancelled" as any })
              .eq("id", updatedQuote.ticket_id);
          }

          await supabase.from("service_updates").insert({
            order_id: updatedQuote.ticket_id,
            status: "Cancelled" as any,
            cancel_type: "Cancel by Customer",
            description: `[PENAWARAN DITOLAK] Pelanggan menolak Surat Penawaran ${updatedQuote.quotation_number} (Rp ${updatedQuote.grand_total.toLocaleString("id-ID")}). Status tiket otomatis diubah menjadi Cancel by Customer oleh ${author}.`,
            updated_by: options?.userId,
          });
        } else if (newStatus === "sent" || newStatus === "expired") {
          const { data: ticketData } = await supabase
            .from("service_orders")
            .select("unit_checks")
            .eq("id", updatedQuote.ticket_id)
            .single();
          const currentChecks = (ticketData?.unit_checks || {}) as Record<string, any>;
          const isSent = newStatus === "sent";
          const nextChecks = {
            ...currentChecks,
            _is_quotation_locked: isSent,
            _show_acc_popup: false,
            _latest_quotation: {
              ...(currentChecks._latest_quotation || {}),
              id: updatedQuote.id,
              quotation_number: updatedQuote.quotation_number,
              grand_total: updatedQuote.grand_total,
              status: newStatus,
            },
          };
          const { error: syncErr } = await supabase
            .from("service_orders")
            .update({
              is_locked: isSent,
              show_acc_popup: false,
              unit_checks: nextChecks as any,
            } as any)
            .eq("id", updatedQuote.ticket_id);

          if (syncErr) {
            await supabase
              .from("service_orders")
              .update({ unit_checks: nextChecks as any })
              .eq("id", updatedQuote.ticket_id);
          }
        }
      } catch (err) {
        console.warn("Failed to sync quotation status to service ticket:", err);
      }
    }

    if (newStatus === "approved" || newStatus === "rejected" || newStatus === "expired") {
      const evtType =
        newStatus === "approved"
          ? "quotation_approved"
          : newStatus === "rejected"
          ? "quotation_rejected"
          : "quotation_expired";
      void supabase.functions
        .invoke("notify-staff-update", {
          body: {
            action: "finance_event",
            order_id: updatedQuote.ticket_id || null,
            ticket_number: updatedQuote.ticket_number || null,
            updated_by: options?.userId || null,
            finance_event: {
              event_type: evtType,
              document_id: updatedQuote.id,
              document_number: updatedQuote.quotation_number,
              customer_name: updatedQuote.customer_company || updatedQuote.customer_name,
              grand_total: updatedQuote.grand_total,
              finance_url: `/dashboard/finance/documents?tab=quotations&previewId=${encodeURIComponent(
                updatedQuote.id
              )}`,
            },
          },
        })
        .catch((err) => console.warn("Push notification on quotation status change failed:", err));
    }

    return updatedQuote;
  },

  async updateQuotation(
    id: string,
    payload: {
      customer_name: string;
      customer_company?: string | null;
      customer_phone: string;
      customer_email?: string | null;
      device_info?: string | null;
      serial_number?: string | null;
      accessories?: string | null;
      damage_description?: string | null;
      technician_diagnosis?: string | null;
      items: {
        product_id?: string | null;
        description: string;
        quantity: number;
        unit?: string;
        unit_price: number;
        item_discount?: number;
        is_sparepart?: boolean;
        status?: "approved" | "cancelled";
      }[];
      discount_type: "fixed" | "percent";
      discount_value: number;
      is_tax_active?: boolean;
      tax_type?: string | null;
      tax_rate?: number | null;
      tax_amount?: number | null;
      tax_operation?: "add" | "deduct";
      notes?: string | null;
    }
  ): Promise<FinanceQuotation> {
    const existing = await this.getQuotationById(id);
    if (!existing) throw new Error("Penawaran tidak ditemukan");

    const isoNow = new Date().toISOString();
    const quotation_type = existing.quotation_type || (existing.ticket_id ? "service" : "goods");

    const updatedItems: FinanceQuotationItem[] = payload.items.map((it, idx) => {
      const qty = Math.max(1, Number(it.quantity) || 1);
      const price = Math.max(0, Number(it.unit_price) || 0);
      const lineGross = qty * price;
      const itemDiscount = Math.min(lineGross, Math.max(0, Number(it.item_discount) || 0));
      return {
        id: `qitem-${Date.now()}-${idx}`,
        quotation_id: id,
        product_id: it.product_id || null,
        description: it.description,
        quantity: qty,
        unit: it.unit || (quotation_type === "service" && !it.is_sparepart ? "Jasa" : "Pcs"),
        unit_price: price,
        item_discount: itemDiscount,
        subtotal: Math.max(0, lineGross - itemDiscount),
        is_sparepart: Boolean(it.is_sparepart),
        status: it.status === "cancelled" ? "cancelled" : "approved",
        created_at: isoNow,
      };
    });

    const subtotal = updatedItems
      .filter((item) => item.status !== "cancelled")
      .reduce((sum, item) => sum + item.subtotal, 0);
    let total_discount = 0;
    if (payload.discount_type === "percent") {
      total_discount = Math.round((subtotal * (payload.discount_value || 0)) / 100);
    } else {
      total_discount = Math.min(subtotal, payload.discount_value || 0);
    }
    const netAfterDiscount = Math.max(0, subtotal - total_discount);

    const is_tax_active = Boolean(payload.is_tax_active);
    const tax_type = is_tax_active ? (payload.tax_type?.trim() || "PPN") : null;
    const tax_rate = is_tax_active ? Math.max(0, Number(payload.tax_rate) || 0) : 0;
    const tax_amount = is_tax_active
      ? Math.max(0, Math.round(Number(payload.tax_amount) ?? (netAfterDiscount * tax_rate) / 100))
      : 0;
    const isDeductTax =
      is_tax_active &&
      (payload.tax_operation === "deduct" ||
        (!payload.tax_operation && /pph/i.test(tax_type || "")));
    const grand_total = is_tax_active
      ? isDeductTax
        ? Math.max(0, netAfterDiscount - tax_amount)
        : netAfterDiscount + tax_amount
      : netAfterDiscount;

    const updatedRecord: FinanceQuotation = {
      ...existing,
      customer_name: payload.customer_name,
      customer_company: payload.customer_company || null,
      customer_phone: payload.customer_phone,
      customer_email: payload.customer_email || null,
      device_info: payload.device_info ?? existing.device_info,
      serial_number: payload.serial_number ?? existing.serial_number,
      accessories: payload.accessories ?? existing.accessories,
      damage_description: payload.damage_description ?? existing.damage_description,
      technician_diagnosis: payload.technician_diagnosis ?? existing.technician_diagnosis,
      items: updatedItems,
      subtotal,
      discount_type: payload.discount_type,
      discount_value: payload.discount_value,
      total_discount,
      is_tax_active,
      tax_type,
      tax_rate,
      tax_amount,
      tax_operation: is_tax_active ? (isDeductTax ? "deduct" : "add") : null,
      grand_total,
      notes: payload.notes || null,
      updated_at: isoNow,
    };

    try {
      const updateHeader: any = {
        customer_name: updatedRecord.customer_name,
        customer_company: updatedRecord.customer_company,
        customer_phone: updatedRecord.customer_phone,
        customer_email: updatedRecord.customer_email,
        device_info: updatedRecord.device_info,
        serial_number: updatedRecord.serial_number,
        accessories: updatedRecord.accessories,
        damage_description: updatedRecord.damage_description,
        technician_diagnosis: updatedRecord.technician_diagnosis,
        subtotal,
        discount_type: payload.discount_type,
        discount_value: payload.discount_value,
        total_discount,
        is_tax_active,
        tax_type,
        tax_rate,
        tax_amount,
        grand_total,
        notes: updatedRecord.notes,
        updated_at: isoNow,
      };

      let { error } = await supabase
        .from("finance_quotations" as any)
        .update(updateHeader)
        .eq("id", id);

      if (error && /is_tax_active|tax_type|tax_rate|tax_amount/i.test(error.message || "")) {
        delete updateHeader.is_tax_active;
        delete updateHeader.tax_type;
        delete updateHeader.tax_rate;
        delete updateHeader.tax_amount;
        await supabase
          .from("finance_quotations" as any)
          .update(updateHeader)
          .eq("id", id);
      }

      // Replace items in DB
      await supabase
        .from("finance_quotation_items" as any)
        .delete()
        .eq("quotation_id", id);

      const dbItems = updatedItems.map((it) => ({
        quotation_id: id,
        product_id: it.product_id || null,
        description: it.description,
        quantity: it.quantity,
        unit: it.unit || "Pcs",
        unit_price: it.unit_price,
        item_discount: it.item_discount || 0,
        subtotal: it.subtotal,
        is_sparepart: it.is_sparepart,
        status: it.status || "approved",
      }));
      const { error: itemErr } = await supabase
        .from("finance_quotation_items" as any)
        .insert(dbItems);
      if (itemErr && /unit|item_discount|product_id|status/i.test(itemErr.message || "")) {
        await supabase.from("finance_quotation_items" as any).insert(
          updatedItems.map((it) => ({
            quotation_id: id,
            description: it.description,
            quantity: it.quantity,
            unit_price: it.unit_price,
            subtotal: it.subtotal,
            is_sparepart: it.is_sparepart,
          }))
        );
      }
    } catch (err) {
      console.warn("Supabase updateQuotation failed, updating localStorage:", err);
    }

    const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    setLocal(
      STORAGE_KEYS.QUOTATIONS,
      localQuotes.map((q) => (q.id === id ? updatedRecord : q))
    );

    return updatedRecord;
  },

  async toggleQuotationItemStatus(
    quotationId: string,
    itemId: string,
    nextStatus: "approved" | "cancelled"
  ): Promise<FinanceQuotation> {
    const existing = await this.getQuotationById(quotationId);
    if (!existing) throw new Error("Penawaran tidak ditemukan");

    const isoNow = new Date().toISOString();
    const targetItem = (existing.items || []).find((it) => it.id === itemId);
    const updatedItems: FinanceQuotationItem[] = (existing.items || []).map((it) =>
      it.id === itemId ? { ...it, status: nextStatus } : it
    );

    const subtotal = updatedItems
      .filter((it) => it.status !== "cancelled")
      .reduce((sum, it) => sum + (Number(it.subtotal) || 0), 0);

    let total_discount = 0;
    if (existing.discount_type === "percent") {
      total_discount = Math.round((subtotal * (existing.discount_value || 0)) / 100);
    } else {
      total_discount = Math.min(subtotal, existing.discount_value || 0);
    }
    const netAfterDiscount = Math.max(0, subtotal - total_discount);

    const is_tax_active = Boolean(existing.is_tax_active);
    const tax_rate = is_tax_active ? Math.max(0, Number(existing.tax_rate) || 0) : 0;
    const tax_amount = is_tax_active ? Math.max(0, Math.round((netAfterDiscount * tax_rate) / 100)) : 0;
    const isDeductTax =
      is_tax_active &&
      (existing.tax_operation === "deduct" ||
        (!existing.tax_operation && /pph/i.test(existing.tax_type || "")));
    const grand_total = is_tax_active
      ? isDeductTax
        ? Math.max(0, netAfterDiscount - tax_amount)
        : netAfterDiscount + tax_amount
      : netAfterDiscount;

    const updatedQuote: FinanceQuotation = {
      ...existing,
      items: updatedItems,
      subtotal,
      total_discount,
      tax_amount,
      grand_total,
      updated_at: isoNow,
    };

    try {
      await supabase
        .from("finance_quotation_items" as any)
        .update({ status: nextStatus })
        .eq("id", itemId);
    } catch {
      // ignore if DB column not yet present; localStorage tracks status
    }

    try {
      await supabase
        .from("finance_quotations" as any)
        .update({
          subtotal,
          total_discount,
          tax_amount,
          grand_total,
          updated_at: isoNow,
        })
        .eq("id", quotationId);
    } catch (err) {
      console.warn("Failed to update quotation totals in Supabase:", err);
    }

    const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    setLocal(
      STORAGE_KEYS.QUOTATIONS,
      localQuotes.map((q) => (q.id === quotationId ? updatedQuote : q))
    );

    // If linked to a service ticket, also sync matching sparepart status & stock
    if (existing.ticket_id && targetItem) {
      try {
        const { data: ticketData } = await supabase
          .from("service_orders")
          .select("id, ticket_number, unit_checks")
          .eq("id", existing.ticket_id)
          .maybeSingle();

        if (ticketData) {
          const checks = (ticketData.unit_checks || {}) as Record<string, any>;
          const usedParts = (checks._used_spareparts || []) as TicketSparepart[];
          const matchingPart = usedParts.find(
            (p) =>
              (targetItem.product_id && p.product_id === targetItem.product_id) ||
              p.product_name.toLowerCase() === targetItem.description.toLowerCase()
          );

          if (matchingPart) {
            await this.toggleTicketSparepartStatus(ticketData as any, matchingPart.id, nextStatus, {
              fromFinanceQuotation: true,
            });
          }

          const refreshedTicket = await supabase
            .from("service_orders")
            .select("unit_checks")
            .eq("id", existing.ticket_id)
            .maybeSingle();
          const refreshedChecks = (refreshedTicket.data?.unit_checks || checks) as Record<string, any>;

          await supabase
            .from("service_orders")
            .update({
              unit_checks: {
                ...refreshedChecks,
                _latest_quotation: {
                  ...(refreshedChecks._latest_quotation || {}),
                  id: quotationId,
                  quotation_number: existing.quotation_number,
                  grand_total,
                },
              } as any,
            })
            .eq("id", existing.ticket_id);
        }
      } catch (err) {
        console.warn("Failed to sync partial quotation item toggle to ticket:", err);
      }
    }

    return updatedQuote;
  },

  async rejectQuotationsOnTicketCancel(
    ticketId: string,
    ticketNumber?: string,
    reason?: string
  ): Promise<number> {
    const now = new Date().toISOString();
    const noteSuffix = reason
      ? `[Ditolak otomatis karena tiket servis dibatalkan (Cancel): ${reason}]`
      : "[Ditolak otomatis karena tiket servis dibatalkan (Cancel)]";
    const normTicketNo = String(ticketNumber || "").trim().toUpperCase();
    let updatedCount = 0;

    try {
      const allQuotes = await this.getQuotations();
      const targets = allQuotes.filter((q) => {
        const matchesTicket =
          (ticketId && q.ticket_id === ticketId) ||
          (normTicketNo && String(q.ticket_number || "").trim().toUpperCase() === normTicketNo);
        const isFinal =
          q.status === "rejected" ||
          q.status === "invoiced" ||
          q.status === "expired" ||
          Boolean(q.is_invoiced) ||
          Boolean(q.is_converted);
        return matchesTicket && !isFinal;
      });

      for (const q of targets) {
        const nextNotes = q.notes
          ? q.notes.includes("Ditolak otomatis karena tiket servis dibatalkan")
            ? q.notes
            : `${q.notes} | ${noteSuffix}`
          : noteSuffix;

        const { error } = await supabase
          .from("finance_quotations" as any)
          .update({
            status: "rejected",
            rejected_at: now,
            approval_source: q.approval_source || "ticket_cancel",
            ticket_id: q.ticket_id || ticketId,
            notes: nextNotes,
            updated_at: now,
          })
          .eq("id", q.id);

        if (error && /rejected_at|approval_source/i.test(error.message || "")) {
          await supabase
            .from("finance_quotations" as any)
            .update({
              status: "rejected",
              notes: nextNotes,
              updated_at: now,
            })
            .eq("id", q.id);
        }
        updatedCount += 1;
      }

      const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
      if (localQuotes.length > 0) {
        const nextLocal = localQuotes.map((q) => {
          const matchesTicket =
            (ticketId && q.ticket_id === ticketId) ||
            (normTicketNo && String(q.ticket_number || "").trim().toUpperCase() === normTicketNo);
          const isFinal =
            q.status === "rejected" ||
            q.status === "invoiced" ||
            q.status === "expired" ||
            Boolean(q.is_invoiced) ||
            Boolean(q.is_converted);
          if (!matchesTicket || isFinal) return q;
          return {
            ...q,
            status: "rejected" as const,
            rejected_at: now,
            approval_source: q.approval_source || "ticket_cancel",
            updated_at: now,
          };
        });
        setLocal(STORAGE_KEYS.QUOTATIONS, nextLocal);
      }
    } catch (err) {
      console.warn("Failed to reject linked quotations on ticket cancel:", err);
    }

    return updatedCount;
  },

  async dismissTicketAccPopup(
    orderId: string,
    currentChecks?: Record<string, any> | null
  ): Promise<Record<string, any>> {
    const nextChecks = {
      ...(currentChecks || {}),
      _show_acc_popup: false,
    };
    try {
      const { error } = await supabase
        .from("service_orders")
        .update({
          show_acc_popup: false,
          unit_checks: nextChecks as any,
        } as any)
        .eq("id", orderId);

      if (error) {
        await supabase
          .from("service_orders")
          .update({ unit_checks: nextChecks as any })
          .eq("id", orderId);
      }
    } catch (err) {
      console.warn("Failed to dismiss ticket ACC popup flag:", err);
    }
    return nextChecks;
  },

  async deleteQuotation(id: string): Promise<void> {
    const existing = await this.getQuotationById(id);

    try {
      await supabase.from("finance_quotation_items" as any).delete().eq("quotation_id", id);
      await supabase.from("finance_quotations" as any).delete().eq("id", id);

      if (existing?.ticket_id) {
        const { data: ticketData } = await supabase
          .from("service_orders")
          .select("id, unit_checks")
          .eq("id", existing.ticket_id)
          .single();

        if (ticketData) {
          const currentChecks = ((ticketData as any).unit_checks || {}) as Record<string, any>;
          if (currentChecks._latest_quotation?.id === id) {
            const nextChecks = { ...currentChecks };
            delete nextChecks._latest_quotation;
            nextChecks._is_quotation_locked = false;
            nextChecks._show_acc_popup = false;
            const { error: delSyncErr } = await supabase
              .from("service_orders")
              .update({
                is_locked: false,
                show_acc_popup: false,
                unit_checks: nextChecks as any,
              } as any)
              .eq("id", existing.ticket_id);
            if (delSyncErr) {
              await supabase
                .from("service_orders")
                .update({ unit_checks: nextChecks as any })
                .eq("id", existing.ticket_id);
            }
          }
        }
      }
    } catch (err) {
      console.warn("Supabase deleteQuotation failed, deleting local cache:", err);
    }

    const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    setLocal(
      STORAGE_KEYS.QUOTATIONS,
      localQuotes.filter((q) => q.id !== id)
    );
  },

  // ─── Surat Jalan / Delivery Orders (A4) ───
  async generateDeliveryOrderNumber(options?: {
    transactionType?: InvoiceTransactionType | null;
    sourceNumber?: string | null;
    date?: Date;
  }): Promise<string> {
    const catCode = getDocumentCategoryCode(
      options?.sourceNumber,
      options?.transactionType || "penjualan"
    );
    const prefix = buildDocumentPrefix("SJ", catCode, options?.date || new Date());
    const codes: Array<string | null | undefined> = [];

    try {
      const { data } = await supabase
        .from("finance_delivery_orders" as any)
        .select("delivery_number")
        .ilike("delivery_number", `${prefix}%`);
      if (Array.isArray(data)) {
        data.forEach((row: any) => codes.push(row?.delivery_number));
      }
    } catch {
      // ignore and rely on local fallback
    }

    const local = getLocal<FinanceDeliveryOrder[]>(STORAGE_KEYS.DELIVERY_ORDERS, []);
    local.forEach((d) => codes.push(d.delivery_number));

    const seq = getNextSequenceForPrefix(codes, prefix);
    return `${prefix}${seq}`;
  },

  async getDeliveryOrders(): Promise<FinanceDeliveryOrder[]> {
    try {
      const rows = await runSupabaseQuery(async () =>
        supabase
          .from("finance_delivery_orders" as any)
          .select("*")
          .order("created_at", { ascending: false })
      );

      if (rows && Array.isArray(rows) && rows.length > 0) {
        const mapped: FinanceDeliveryOrder[] = (rows as unknown as FinanceDeliveryOrder[]).map((r): FinanceDeliveryOrder => {
          const items = Array.isArray(r.items) ? r.items : [];
          return {
            ...r,
            items,
            delivery_category: getDeliveryOrderTransactionType({ ...r, items }),
          };
        });
        setLocal(STORAGE_KEYS.DELIVERY_ORDERS, mapped);
        return mapped;
      }
      return getLocal<FinanceDeliveryOrder[]>(STORAGE_KEYS.DELIVERY_ORDERS, []);
    } catch {
      return getLocal<FinanceDeliveryOrder[]>(STORAGE_KEYS.DELIVERY_ORDERS, []);
    }
  },

  async getDeliveryOrderByInvoice(
    invoiceIdOrNumber: { invoiceId?: string | null; invoiceNumber?: string | null }
  ): Promise<FinanceDeliveryOrder | null> {
    const { invoiceId, invoiceNumber } = invoiceIdOrNumber;
    if (!invoiceId && !invoiceNumber) return null;
    const all = await this.getDeliveryOrders();
    return (
      all.find(
        (d) =>
          (invoiceId && d.invoice_id === invoiceId) ||
          (invoiceNumber && (d.invoice_number === invoiceNumber || d.source_number === invoiceNumber))
      ) || null
    );
  },

  async getDeliveryOrderBySource(source: {
    invoiceId?: string | null;
    quotationId?: string | null;
    sourceNumber?: string | null;
  }): Promise<FinanceDeliveryOrder | null> {
    const { invoiceId, quotationId, sourceNumber } = source;
    if (!invoiceId && !quotationId && !sourceNumber) return null;
    const all = await this.getDeliveryOrders();
    return (
      all.find(
        (d) =>
          (invoiceId && d.invoice_id === invoiceId) ||
          (quotationId && d.quotation_id === quotationId) ||
          (sourceNumber &&
            (d.source_number === sourceNumber ||
              d.invoice_number === sourceNumber ||
              d.quotation_number === sourceNumber))
      ) || null
    );
  },

  buildDefaultDeliveryItemsFromInvoice(
    invoice: FinanceInvoice,
    productsPool: FinanceProduct[] = []
  ): FinanceDeliveryOrderItem[] {
    const prodById = new Map(productsPool.map((p) => [p.id, p]));
    const prodByName = new Map(
      productsPool.map((p) => [p.name.toLowerCase().trim(), p])
    );

    return (invoice.items || []).map((item) => {
      const matchedProd =
        (item.product_id && prodById.get(item.product_id)) ||
        prodByName.get((item.product_name || "").toLowerCase().trim());

      const isServiceLine = /^Jasa\s+(Servis|Perbaikan)/i.test(item.product_name || "");
      return {
        sku: item.sku || matchedProd?.sku || (isServiceLine ? "SVC" : "-"),
        description: item.product_name,
        quantity: Math.max(1, Number(item.quantity) || 1),
        unit: item.unit || matchedProd?.unit || (isServiceLine ? "Jasa" : "Pcs"),
        serial_number: item.serial_number || (isServiceLine && invoice.device_info ? invoice.device_info : ""),
        notes: item.is_from_ticket
          ? "Sparepart Terpasang (Servis)"
          : isServiceLine && invoice.ticket_number
          ? `Tiket #${invoice.ticket_number}`
          : "",
      };
    });
  },

  buildDefaultDeliveryItemsFromQuotation(
    quote: FinanceQuotation,
    productsPool: FinanceProduct[] = []
  ): FinanceDeliveryOrderItem[] {
    const prodById = new Map(productsPool.map((p) => [p.id, p]));
    const prodByName = new Map(
      productsPool.map((p) => [p.name.toLowerCase().trim(), p])
    );

    return (quote.items || []).map((item) => {
      const matchedProd =
        (item.product_id && prodById.get(item.product_id)) ||
        prodByName.get((item.description || "").toLowerCase().trim());

      const isServiceLine = Boolean(
        !item.is_sparepart &&
          (quote.quotation_type === "service" || /^Jasa\s+(Servis|Perbaikan)/i.test(item.description || ""))
      );
      return {
        sku: matchedProd?.sku || (isServiceLine ? "SVC" : "-"),
        description: item.description,
        quantity: Math.max(1, Number(item.quantity) || 1),
        unit: item.unit || matchedProd?.unit || (isServiceLine ? "Jasa" : "Pcs"),
        serial_number: isServiceLine && quote.serial_number ? quote.serial_number : "",
        notes: quote.ticket_number
          ? `Tiket #${quote.ticket_number}`
          : isServiceLine && quote.device_info
          ? quote.device_info
          : "",
      };
    });
  },

  async saveDeliveryOrder(payload: {
    id?: string;
    delivery_category?: InvoiceTransactionType | null;
    source_type?: DeliveryOrderSourceType;
    invoice_id?: string | null;
    invoice_number?: string | null;
    quotation_id?: string | null;
    quotation_number?: string | null;
    source_number?: string | null;
    delivery_date?: string;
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
  }): Promise<FinanceDeliveryOrder> {
    const now = new Date().toISOString();
    const resolvedSourceNum =
      payload.source_number?.trim() ||
      payload.invoice_number?.trim() ||
      payload.quotation_number?.trim() ||
      "-";
    const resolvedSourceType: DeliveryOrderSourceType =
      payload.source_type ||
      (payload.quotation_id || payload.quotation_number ? "quotation" : "invoice");

    const existing = payload.id
      ? (await this.getDeliveryOrders()).find((d) => d.id === payload.id) || null
      : await this.getDeliveryOrderBySource({
          invoiceId: payload.invoice_id,
          quotationId: payload.quotation_id,
          sourceNumber: resolvedSourceNum,
        });

    const resolvedDeliveryCategory: InvoiceTransactionType =
      payload.delivery_category === "jasa"
        ? "jasa"
        : payload.delivery_category === "penjualan"
        ? "penjualan"
        : getDeliveryOrderTransactionType({
            delivery_category: existing?.delivery_category || null,
            delivery_number: existing?.delivery_number || "",
            source_number: resolvedSourceNum,
            invoice_number: payload.invoice_number,
            quotation_number: payload.quotation_number,
            items: payload.items || [],
          });

    const delivery_number =
      existing?.delivery_number ||
      (await this.generateDeliveryOrderNumber({
        transactionType: resolvedDeliveryCategory,
        sourceNumber: resolvedSourceNum,
      }));

    const record: FinanceDeliveryOrder = {
      id: existing?.id || `sj-${Date.now()}`,
      delivery_number,
      delivery_category: resolvedDeliveryCategory,
      source_type: resolvedSourceType,
      invoice_id: payload.invoice_id ?? existing?.invoice_id ?? null,
      invoice_number: payload.invoice_number ?? existing?.invoice_number ?? null,
      quotation_id: payload.quotation_id ?? existing?.quotation_id ?? null,
      quotation_number: payload.quotation_number ?? existing?.quotation_number ?? null,
      source_number: resolvedSourceNum,
      delivery_date: payload.delivery_date || existing?.delivery_date || now,
      recipient_name: payload.recipient_name.trim() || "Pelanggan",
      recipient_company: payload.recipient_company?.trim() || null,
      delivery_address: payload.delivery_address?.trim() || null,
      contact_person: payload.contact_person?.trim() || payload.recipient_name.trim() || null,
      contact_phone: payload.contact_phone?.trim() || null,
      courier_name: payload.courier_name?.trim() || null,
      notes: payload.notes?.trim() || null,
      items: payload.items || [],
      created_by: payload.created_by ?? existing?.created_by ?? null,
      author_name: payload.author_name?.trim() || existing?.author_name || null,
      created_at: existing?.created_at || now,
      updated_at: now,
    };

    try {
      const dbPayload: Record<string, any> = {
        delivery_number: record.delivery_number,
        delivery_category: record.delivery_category,
        source_type: record.source_type,
        invoice_id:
          record.invoice_id && !record.invoice_id.startsWith("inv-")
            ? record.invoice_id
            : null,
        invoice_number: record.invoice_number,
        quotation_id:
          record.quotation_id && !record.quotation_id.startsWith("quote-")
            ? record.quotation_id
            : null,
        quotation_number: record.quotation_number,
        source_number: record.source_number,
        delivery_date: record.delivery_date,
        recipient_name: record.recipient_name,
        recipient_company: record.recipient_company,
        delivery_address: record.delivery_address,
        contact_person: record.contact_person,
        contact_phone: record.contact_phone,
        courier_name: record.courier_name,
        notes: record.notes,
        items: record.items as any,
        created_by: record.created_by,
        author_name: record.author_name,
        updated_at: now,
      };

      if (existing && !existing.id.startsWith("sj-")) {
        let { data: updated, error } = await supabase
          .from("finance_delivery_orders" as any)
          .update(dbPayload)
          .eq("id", existing.id)
          .select()
          .single();
        if (error && /delivery_category/i.test(error.message || "")) {
          const fallbackPayload = { ...dbPayload };
          delete fallbackPayload.delivery_category;
          const retry = await supabase
            .from("finance_delivery_orders" as any)
            .update(fallbackPayload)
            .eq("id", existing.id)
            .select()
            .single();
          updated = retry.data;
          error = retry.error;
        }
        if (!error && updated) {
          record.id = (updated as any).id;
        }
      } else {
        let { data: inserted, error } = await supabase
          .from("finance_delivery_orders" as any)
          .insert([dbPayload])
          .select()
          .single();
        if (error && /delivery_category/i.test(error.message || "")) {
          const fallbackPayload = { ...dbPayload };
          delete fallbackPayload.delivery_category;
          const retry = await supabase
            .from("finance_delivery_orders" as any)
            .insert([fallbackPayload])
            .select()
            .single();
          inserted = retry.data;
          error = retry.error;
        }
        if (!error && inserted) {
          record.id = (inserted as any).id;
        }
      }
    } catch (err) {
      console.warn("Supabase saveDeliveryOrder fallback to localStorage:", err);
    }

    const local = getLocal<FinanceDeliveryOrder[]>(STORAGE_KEYS.DELIVERY_ORDERS, []);
    const existsIdx = local.findIndex(
      (d) => d.id === record.id || d.delivery_number === record.delivery_number
    );
    const updatedLocal =
      existsIdx >= 0
        ? local.map((d, i) => (i === existsIdx ? record : d))
        : [record, ...local];
    setLocal(STORAGE_KEYS.DELIVERY_ORDERS, updatedLocal);

    if (!existing) {
      let linkedTicketNumber: string | null = null;
      let linkedTicketId: string | null = null;
      if (record.invoice_id) {
        const matchedInv = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []).find(
          (inv) => inv.id === record.invoice_id || inv.invoice_number === record.invoice_number
        );
        linkedTicketId = matchedInv?.ticket_id || null;
        linkedTicketNumber = matchedInv?.ticket_number || null;
      } else if (record.quotation_id) {
        const matchedQuote = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []).find(
          (q) => q.id === record.quotation_id || q.quotation_number === record.quotation_number
        );
        linkedTicketId = matchedQuote?.ticket_id || null;
        linkedTicketNumber = matchedQuote?.ticket_number || null;
      }
      void supabase.functions
        .invoke("notify-staff-update", {
          body: {
            action: "finance_event",
            order_id: linkedTicketId,
            ticket_number: linkedTicketNumber,
            updated_by: record.created_by || null,
            finance_event: {
              event_type: "delivery_order_created",
              document_id: record.id,
              document_number: record.delivery_number,
              customer_name: record.recipient_company || record.recipient_name,
              grand_total: 0,
              finance_url: `/dashboard/finance/documents?tab=surat_jalan&sjId=${encodeURIComponent(
                record.id
              )}`,
            },
          },
        })
        .catch((err) => console.warn("Push notification on delivery_order_created failed:", err));
    }

    return record;
  },

  /**
   * Owner-only: Edit Warranty duration on a 'Close' ticket, recalculate expiry from closed_at,
   * sync linked Struk/Invoice, record audit log, and broadcast real-time updates.
   */
  async updateClosedTicketWarranty(payload: {
    orderId: string;
    warrantyDays: number;
    reason?: string | null;
    warrantyNotes?: string | null;
  }): Promise<{
    id: string;
    ticket_number: string;
    warranty_duration: number;
    warranty_unit: string;
    warranty_start_date: string | null;
    warranty_expiry: string | null;
    warranty_notes: string | null;
    warranty_updated_by: string | null;
    warranty_updated_at: string;
    closed_at: string;
    revision_reason: string | null;
    unit_checks: Record<string, any>;
  }> {
    const cleanDays = Math.max(0, Math.floor(Number(payload.warrantyDays) || 0));
    const cleanReason = payload.reason?.trim() || null;
    const cleanNotes =
      payload.warrantyNotes !== undefined ? payload.warrantyNotes?.trim() || null : undefined;

    let resultData: any = null;

    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "update_closed_ticket_warranty" as any,
      {
        _order_id: payload.orderId,
        _warranty_days: cleanDays,
        _reason: cleanReason,
        _warranty_notes: cleanNotes ?? null,
      }
    );

    if (!rpcError && rpcData) {
      resultData = rpcData;
    } else if (
      rpcError &&
      !/could not find the function|does not exist|schema cache/i.test(rpcError.message || "")
    ) {
      throw new Error(rpcError.message || "Gagal memperbarui masa garansi tiket");
    } else {
      // Fallback if SQL migration 20261213180000 has not been applied yet: verify Owner role strictly first
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData?.user?.id;
      if (!uid) throw new Error("Sesi login tidak valid");

      const { data: ownerRole } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", uid)
        .eq("role", "owner")
        .maybeSingle();
      if (!ownerRole) {
        throw new Error(
          "Akses ditolak: Hanya pengguna dengan role Owner yang diizinkan mengedit masa garansi tiket Close."
        );
      }

      const { data: orderRow, error: fetchErr } = await supabase
        .from("service_orders")
        .select("*")
        .eq("id", payload.orderId)
        .single();
      if (fetchErr || !orderRow) throw new Error("Tiket servis tidak ditemukan");
      if (orderRow.status !== "Close") {
        throw new Error("Fitur ini hanya berlaku untuk tiket servis yang sudah berstatus Close.");
      }

      const checks = ((orderRow.unit_checks || {}) as Record<string, any>);
      const { data: closeUpdate } = await supabase
        .from("service_updates")
        .select("created_at")
        .eq("order_id", payload.orderId)
        .eq("status", "Close" as any)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const closedAtIso =
        checks._warranty_start_date ||
        checks._invoiced_at ||
        closeUpdate?.created_at ||
        orderRow.updated_at ||
        new Date().toISOString();
      const closedAtDate = new Date(closedAtIso);
      const newStart = cleanDays > 0 ? closedAtDate.toISOString() : null;
      const newExpiry =
        cleanDays > 0
          ? new Date(closedAtDate.getTime() + cleanDays * 24 * 60 * 60 * 1000).toISOString()
          : null;
      const resolvedNotes =
        cleanNotes !== undefined
          ? cleanNotes
          : cleanDays === 0
          ? null
          : orderRow.warranty_notes || null;
      const nowIso = new Date().toISOString();

      const nextChecks: Record<string, any> = {
        ...checks,
        _warranty_duration: cleanDays,
        _warranty_unit: "hari",
        _warranty_start_date: newStart,
        _warranty_expiry: newExpiry,
        _warranty_notes: resolvedNotes,
        _warranty_updated_by: uid,
        _warranty_updated_at: nowIso,
        _warranty_revision_reason: cleanReason,
      };

      const { error: updErr } = await supabase
        .from("service_orders")
        .update({
          warranty_duration: cleanDays,
          warranty_unit: "hari",
          warranty_expiry: newExpiry,
          warranty_notes: resolvedNotes,
          warranty_updated_by: uid,
          warranty_updated_at: nowIso,
          unit_checks: nextChecks as any,
        } as any)
        .eq("id", payload.orderId);

      if (updErr && /warranty_updated_by|warranty_updated_at/i.test(updErr.message || "")) {
        const retry = await supabase
          .from("service_orders")
          .update({
            warranty_duration: cleanDays,
            warranty_unit: "hari",
            warranty_expiry: newExpiry,
            warranty_notes: resolvedNotes,
            unit_checks: nextChecks as any,
          })
          .eq("id", payload.orderId);
        if (retry.error) throw retry.error;
      } else if (updErr) {
        throw updErr;
      }

      // Sync linked finance_invoices in Supabase
      try {
        await supabase
          .from("finance_invoices" as any)
          .update({
            warranty_duration: cleanDays,
            warranty_start_date: newStart,
            warranty_end_date: newExpiry,
            warranty_notes: resolvedNotes,
            updated_at: nowIso,
          })
          .eq("ticket_id", payload.orderId)
          .neq("status", "void");
      } catch (invErr) {
        console.warn("Warranty invoice sync warning:", invErr);
      }

      // Audit trail in service_updates
      const prevDays = Number(orderRow.warranty_duration ?? checks._warranty_duration ?? 0);
      const expText = newExpiry
        ? ` (Berlaku s/d ${new Date(newExpiry).toLocaleDateString("id-ID", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })})`
        : "";
      await supabase.from("service_updates").insert({
        order_id: payload.orderId,
        status: "Close" as any,
        description: `[REVISI GARANSI OWNER] Masa garansi diperbarui dari ${prevDays} hari menjadi ${
          cleanDays > 0 ? `${cleanDays} hari` : "Tanpa Garansi (0 hari)"
        }${expText}.${cleanReason ? ` Alasan: ${cleanReason}` : ""}`,
        updated_by: uid,
      });

      resultData = {
        id: payload.orderId,
        ticket_number: orderRow.ticket_number,
        warranty_duration: cleanDays,
        warranty_unit: "hari",
        warranty_start_date: newStart,
        warranty_expiry: newExpiry,
        warranty_notes: resolvedNotes,
        warranty_updated_by: uid,
        warranty_updated_at: nowIso,
        closed_at: closedAtIso,
        revision_reason: cleanReason,
        unit_checks: nextChecks,
      };
    }

    // Mirror warranty update to cached Finance Invoices in localStorage so reprint is immediately updated
    try {
      const localInvoices = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
      const linkedInvoiceId = resultData?.unit_checks?._invoice_id;
      const updatedInvoices = localInvoices.map((inv) =>
        inv.status !== "void" &&
        (inv.ticket_id === payload.orderId ||
          (linkedInvoiceId && inv.id === linkedInvoiceId))
          ? {
              ...inv,
              warranty_duration: resultData.warranty_duration,
              warranty_start_date: resultData.warranty_start_date,
              warranty_end_date: resultData.warranty_expiry,
              warranty_notes: resultData.warranty_notes,
              updated_at: resultData.warranty_updated_at || new Date().toISOString(),
            }
          : inv
      );
      setLocal(STORAGE_KEYS.INVOICES, updatedInvoices);
    } catch {
      // ignore local cache mirror error
    }

    // Notify Admin, Finance, & Technician via Web Push (non-blocking)
    try {
      const uid = resultData?.warranty_updated_by || null;
      void supabase.functions
        .invoke("notify-staff-update", {
          body: {
            order_id: payload.orderId,
            ticket_number: resultData?.ticket_number,
            status: "Close",
            updated_by: uid,
            action: "edit_data",
            note_content: `Masa garansi diubah menjadi ${
              cleanDays > 0 ? `${cleanDays} hari` : "Tanpa Garansi (0 hari)"
            }${cleanReason ? ` (${cleanReason})` : ""}`,
          },
        })
        .catch(() => {});
    } catch {
      // ignore push error
    }

    return resultData;
  },
};
