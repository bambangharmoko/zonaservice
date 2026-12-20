import type ExcelJSType from "exceljs";
import {
  differenceInCalendarDays,
  endOfMonth,
  format,
  isValid,
  parseISO,
  startOfMonth,
  startOfYear,
  subDays,
  subMonths,
} from "date-fns";
import {
  getInvoiceTransactionType,
  resolveInvoiceDocumentCategory,
  type FinanceExpense,
  type FinanceInvoice,
  type FinanceInvoiceItem,
  type FinanceProduct,
  type FinanceQuotation,
} from "@/services/financeService";
import {
  extractExpensePaymentMethod,
  isServiceProduct,
  stripExpensePaymentMethodTag,
  toIsoDateOnly,
} from "@/lib/financeFiltersAndExport";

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

// ─────────────────────────────────────────────────────────────────────────────
// FILTER TYPES & DATE PRESETS
// ─────────────────────────────────────────────────────────────────────────────

export type OverviewPeriodPreset =
  | "today"
  | "yesterday"
  | "last7days"
  | "last30days"
  | "thisMonth"
  | "lastMonth"
  | "thisYear"
  | "custom";

export type OverviewDocTypeFilter = "all" | "struk" | "invoice";
export type OverviewTxCategoryFilter = "all" | "jasa" | "penjualan";
export type OverviewPaymentFilter = "all" | "Tunai" | "Transfer Bank" | "QRIS";
export type OverviewSortOption =
  | "newest"
  | "oldest"
  | "omzet_desc"
  | "profit_desc"
  | "profit_asc";

export interface OverviewFilterState {
  periodPreset: OverviewPeriodPreset;
  dateFrom: string;
  dateTo: string;
  documentType: OverviewDocTypeFilter;
  transactionCategory: OverviewTxCategoryFilter;
  paymentMethod: OverviewPaymentFilter;
  expenseCategory: string;
  sortBy: OverviewSortOption;
}

export function resolveOverviewDateRange(
  preset: OverviewPeriodPreset,
  referenceDate = new Date()
): { dateFrom: string; dateTo: string; label: string } {
  const todayStr = format(referenceDate, "yyyy-MM-dd");
  switch (preset) {
    case "today":
      return { dateFrom: todayStr, dateTo: todayStr, label: "Hari Ini" };
    case "yesterday": {
      const y = format(subDays(referenceDate, 1), "yyyy-MM-dd");
      return { dateFrom: y, dateTo: y, label: "Kemarin" };
    }
    case "last7days":
      return {
        dateFrom: format(subDays(referenceDate, 6), "yyyy-MM-dd"),
        dateTo: todayStr,
        label: "7 Hari Terakhir",
      };
    case "last30days":
      return {
        dateFrom: format(subDays(referenceDate, 29), "yyyy-MM-dd"),
        dateTo: todayStr,
        label: "30 Hari Terakhir",
      };
    case "thisMonth":
      return {
        dateFrom: format(startOfMonth(referenceDate), "yyyy-MM-dd"),
        dateTo: format(endOfMonth(referenceDate), "yyyy-MM-dd"),
        label: "Bulan Ini",
      };
    case "lastMonth": {
      const prev = subMonths(referenceDate, 1);
      return {
        dateFrom: format(startOfMonth(prev), "yyyy-MM-dd"),
        dateTo: format(endOfMonth(prev), "yyyy-MM-dd"),
        label: "Bulan Lalu",
      };
    }
    case "thisYear":
      return {
        dateFrom: format(startOfYear(referenceDate), "yyyy-MM-dd"),
        dateTo: todayStr,
        label: "Tahun Ini",
      };
    case "custom":
      return { dateFrom: "", dateTo: "", label: "Periode Kustom" };
  }
}

export function createDefaultOverviewFilters(referenceDate = new Date()): OverviewFilterState {
  const range = resolveOverviewDateRange("thisMonth", referenceDate);
  return {
    periodPreset: "thisMonth",
    dateFrom: range.dateFrom,
    dateTo: range.dateTo,
    documentType: "all",
    transactionCategory: "all",
    paymentMethod: "all",
    expenseCategory: "Semua",
    sortBy: "newest",
  };
}

export function countActiveOverviewFilters(
  filters: OverviewFilterState,
  referenceDate = new Date()
): number {
  let count = 0;
  const def = createDefaultOverviewFilters(referenceDate);
  if (
    filters.periodPreset !== "thisMonth" ||
    filters.dateFrom !== def.dateFrom ||
    filters.dateTo !== def.dateTo
  ) {
    count += 1;
  }
  if (filters.documentType !== "all") count += 1;
  if (filters.transactionCategory !== "all") count += 1;
  if (filters.paymentMethod !== "all") count += 1;
  if (filters.expenseCategory !== "Semua") count += 1;
  return count;
}

export function normalizePaymentMethodLabel(
  raw?: string | null
): "Tunai" | "Transfer Bank" | "QRIS" | "Lainnya" {
  const lower = (raw || "").trim().toLowerCase();
  if (lower === "tunai" || lower === "cash") return "Tunai";
  if (lower.includes("transfer")) return "Transfer Bank";
  if (lower === "qris") return "QRIS";
  return "Lainnya";
}

// ─────────────────────────────────────────────────────────────────────────────
// ITEM & TICKET PROFITABILITY ENGINE
// ─────────────────────────────────────────────────────────────────────────────

export interface AnalyzedInvoiceItem {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  ticketNumber: string | null;
  date: string;
  productName: string;
  sku: string | null;
  quantity: number;
  unit: string;
  isService: boolean;
  sellingUnitPrice: number;
  sellingSubtotal: number;
  hppUnitCost: number;
  hppSubtotal: number;
  grossProfit: number;
  marginPct: number;
  hasZeroCostAnomaly: boolean;
  hasLowOrNegativeMarginAnomaly: boolean;
}

export type TicketMixKind = "Jasa Servis" | "Penjualan Barang" | "Campuran";

export interface AnalyzedTicketProfit {
  invoice: FinanceInvoice;
  invoiceId: string;
  invoiceNumber: string;
  ticketNumber: string | null;
  referenceLabel: string;
  date: string;
  timestampMs: number;
  customerName: string;
  documentCategory: "struk" | "invoice";
  documentLabel: "Struk" | "Invoice";
  transactionCategory: "jasa" | "penjualan";
  mixKind: TicketMixKind;
  paymentMethod: "Tunai" | "Transfer Bank" | "QRIS" | "Lainnya";
  items: AnalyzedInvoiceItem[];
  itemsSellingTotal: number;
  discountAmount: number;
  taxAdjustment: number;
  omzet: number;
  hpp: number;
  grossProfit: number;
  marginPct: number;
  serviceRevenue: number;
  physicalRevenue: number;
  physicalHpp: number;
  hasAnomaly: boolean;
  isLowMarginOrLoss: boolean;
}

export function isInvoiceItemService(
  item: FinanceInvoiceItem,
  productsById: Map<string, FinanceProduct>
): boolean {
  if (item.product_id) {
    const matched = productsById.get(item.product_id);
    if (matched) {
      return isServiceProduct(matched);
    }
  }
  const unitLower = (item.unit || "").trim().toLowerCase();
  if (unitLower === "jasa") return true;
  if (/^jsa-/i.test((item.sku || "").trim())) return true;
  const name = (item.product_name || "").trim();
  if (
    /^(jasa\b|biaya\s+(jasa|servis|perbaikan)|tarif\s+jasa|instalasi\s+(os|windows|software|driver)|cleaning\s*&?\s*repasta)/i.test(
      name
    )
  ) {
    return true;
  }
  return false;
}

export function isUnpaidOrDpInvoice(inv: FinanceInvoice): boolean {
  if (inv.status === "void") return false;
  const st = String(inv.status || "").toLowerCase();
  if (st === "unpaid" || st === "dp" || st === "partial" || st === "belum_lunas") {
    return true;
  }
  const grand = Number(inv.grand_total) || 0;
  const paid = Number(inv.amount_paid) || 0;
  return grand > 0 && paid > 0 && paid < grand;
}

export function isPaidInvoice(inv: FinanceInvoice): boolean {
  if (inv.status === "void") return false;
  return !isUnpaidOrDpInvoice(inv);
}

export function analyzeInvoiceProfit(
  inv: FinanceInvoice,
  productsById: Map<string, FinanceProduct>
): AnalyzedTicketProfit {
  const docCat = resolveInvoiceDocumentCategory(inv);
  const txCat = getInvoiceTransactionType(inv);
  const paymentMethod = normalizePaymentMethodLabel(inv.payment_method);
  const isoDate = toIsoDateOnly(inv.date || inv.created_at);
  const timestampMs = new Date(inv.date || inv.created_at || 0).getTime() || 0;

  const rawItems = Array.isArray(inv.items) ? inv.items : [];
  let hasService = false;
  let hasPhysical = false;
  let serviceRevenue = 0;
  let physicalRevenue = 0;
  let physicalHpp = 0;

  const analyzedItems: AnalyzedInvoiceItem[] = rawItems.map((it, idx) => {
    const isSvc = isInvoiceItemService(it, productsById);
    if (isSvc) hasService = true;
    else hasPhysical = true;

    const qty = Math.max(1, Number(it.quantity) || 1);
    const sellUnit = Number(it.selling_price) || 0;
    const sellSub =
      it.subtotal !== undefined && it.subtotal !== null
        ? Number(it.subtotal) || 0
        : sellUnit * qty;

    // Jasa wajib bermodal Rp 0
    const hppUnit = isSvc ? 0 : Math.max(0, Number(it.purchase_price) || 0);
    const hppSub = isSvc ? 0 : hppUnit * qty;
    const gross = sellSub - hppSub;
    const marginPct = sellSub > 0 ? (gross / sellSub) * 100 : hppSub > 0 ? -100 : 0;

    if (isSvc) {
      serviceRevenue += sellSub;
    } else {
      physicalRevenue += sellSub;
      physicalHpp += hppSub;
    }

    const hasZeroCostAnomaly = !isSvc && sellSub > 0 && hppUnit === 0;
    const hasLowOrNegativeMarginAnomaly = !isSvc && sellUnit <= hppUnit;

    return {
      id: it.id || `${inv.id}-item-${idx}`,
      invoiceId: inv.id,
      invoiceNumber: inv.invoice_number,
      ticketNumber: inv.ticket_number || null,
      date: isoDate,
      productName: it.product_name || "Item Tanpa Nama",
      sku: it.sku || (it.product_id ? productsById.get(it.product_id)?.sku || null : null),
      quantity: qty,
      unit: isSvc ? "Jasa" : it.unit || "Pcs",
      isService: isSvc,
      sellingUnitPrice: sellUnit,
      sellingSubtotal: sellSub,
      hppUnitCost: hppUnit,
      hppSubtotal: hppSub,
      grossProfit: gross,
      marginPct,
      hasZeroCostAnomaly,
      hasLowOrNegativeMarginAnomaly,
    };
  });

  // Fallback jika nota lawas tidak memiliki rincian items di tabel anak
  const omzet = Number(inv.grand_total) || 0;
  let totalHpp = 0;
  if (analyzedItems.length > 0) {
    totalHpp = analyzedItems.reduce((s, i) => s + i.hppSubtotal, 0);
  } else {
    totalHpp = txCat === "jasa" ? 0 : Math.max(0, Number(inv.total_hpp) || 0);
    if (txCat === "jasa") {
      hasService = true;
      serviceRevenue = omzet;
    } else {
      hasPhysical = true;
      physicalRevenue = omzet;
      physicalHpp = totalHpp;
    }
  }

  // Proporsikan penyesuaian diskon/pajak nota antara porsi Jasa vs Barang agar total omzet selaras
  const itemsSellingTotal =
    analyzedItems.length > 0
      ? analyzedItems.reduce((s, i) => s + i.sellingSubtotal, 0)
      : omzet;

  if (analyzedItems.length > 0 && itemsSellingTotal > 0 && itemsSellingTotal !== omzet) {
    const ratio = omzet / itemsSellingTotal;
    serviceRevenue = Math.round(serviceRevenue * ratio);
    physicalRevenue = omzet - serviceRevenue;
  }

  const mixKind: TicketMixKind =
    hasService && hasPhysical
      ? "Campuran"
      : hasService || txCat === "jasa"
      ? "Jasa Servis"
      : "Penjualan Barang";

  const grossProfit = omzet - totalHpp;
  const marginPct = omzet > 0 ? (grossProfit / omzet) * 100 : totalHpp > 0 ? -100 : 0;
  const discountAmount = Number(inv.total_discount) || 0;
  const netAfterDisc = Math.max(0, itemsSellingTotal - discountAmount);
  const taxAdjustment = omzet - netAfterDisc;

  const hasAnomaly = analyzedItems.some(
    (i) => i.hasZeroCostAnomaly || i.hasLowOrNegativeMarginAnomaly
  );
  const isLowMarginOrLoss =
    grossProfit <= 0 || marginPct < 20 || analyzedItems.some((i) => i.hasLowOrNegativeMarginAnomaly);

  const referenceLabel = inv.ticket_number
    ? `#${inv.ticket_number} (${inv.invoice_number})`
    : inv.invoice_number;

  return {
    invoice: inv,
    invoiceId: inv.id,
    invoiceNumber: inv.invoice_number,
    ticketNumber: inv.ticket_number || null,
    referenceLabel,
    date: isoDate,
    timestampMs,
    customerName: inv.customer_company
      ? `${inv.customer_name} (${inv.customer_company})`
      : inv.customer_name || "Umum",
    documentCategory: docCat,
    documentLabel: docCat === "invoice" ? "Invoice" : "Struk",
    transactionCategory: txCat,
    mixKind,
    paymentMethod,
    items: analyzedItems,
    itemsSellingTotal,
    discountAmount,
    taxAdjustment,
    omzet,
    hpp: totalHpp,
    grossProfit,
    marginPct,
    serviceRevenue,
    physicalRevenue,
    physicalHpp,
    hasAnomaly,
    isLowMarginOrLoss,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// FULL OVERVIEW ANALYTICS AGGREGATOR
// ─────────────────────────────────────────────────────────────────────────────

export interface DailyChartPoint {
  isoDate: string;
  label: string;
  omzet: number;
  hpp: number;
  pengeluaran: number;
  labaBersih: number;
}

export interface PaymentMethodReconciliation {
  method: string;
  cashIn: number;
  cashOut: number;
  netCash: number;
  inCount: number;
  outCount: number;
}

export interface TopProfitItemSummary {
  name: string;
  isService: boolean;
  quantity: number;
  revenue: number;
  hpp: number;
  grossProfit: number;
}

export interface ExpenseCategorySummary {
  category: string;
  count: number;
  amount: number;
  sharePct: number;
}

export interface CashflowLedgerRow {
  isoDate: string;
  rawDate: string;
  timestampMs: number;
  type: "in" | "out";
  ref: string;
  description: string;
  category: string;
  paymentMethod: string;
  amount: number;
}

export interface OverviewPeriodComparison {
  prevDateFrom: string;
  prevDateTo: string;
  omzetDeltaPct: number | null;
  grossProfitDeltaPct: number | null;
  expensesDeltaPct: number | null;
  netProfitDeltaPct: number | null;
}

export interface FinanceOverviewAnalyticsResult {
  periodLabel: string;
  filteredTickets: AnalyzedTicketProfit[];
  filteredExpenses: FinanceExpense[];
  allFilteredItems: AnalyzedInvoiceItem[];
  // 5 Primary Metrics
  omzet: number;
  hpp: number;
  grossProfit: number;
  grossMarginPct: number;
  operationalExpenses: number;
  payrollExpenses: number;
  otherOperationalExpenses: number;
  cashflowSummary: {
    cashInTotal: number;
    cashInService: number;
    cashInGoods: number;
    cashOutHpp: number;
    cashOutPayroll: number;
    cashOutOtherExpenses: number;
    cashOutTotal: number;
    netCashFlow: number;
  };
  netProfit: number;
  netMarginPct: number;
  // Snapshot Hari Ini (independent of period filter)
  todaySnapshot: {
    date: string;
    omzet: number;
    hpp: number;
    expenses: number;
    hppAndExpenses: number;
    netProfit: number;
    paidCount: number;
  };
  // Jasa vs Barang Profit Source Split
  profitSourceSplit: {
    serviceRevenue: number;
    serviceGrossProfit: number;
    serviceShareOfProfitPct: number;
    physicalRevenue: number;
    physicalHpp: number;
    physicalGrossProfit: number;
    physicalMarginPct: number;
    physicalShareOfProfitPct: number;
  };
  // Anomalies (Anti Laba Palsu)
  anomalies: {
    zeroCostItems: AnalyzedInvoiceItem[];
    lowOrNegativeMarginItems: AnalyzedInvoiceItem[];
    totalCount: number;
  };
  // Payment Method Reconciliation
  paymentReconciliation: PaymentMethodReconciliation[];
  // Unpaid / DP & Approved Unbilled Quotations (Piutang)
  receivables: {
    unpaidInvoices: Array<{
      id: string;
      invoiceNumber: string;
      ticketNumber: string | null;
      customerName: string;
      grandTotal: number;
      amountPaid: number;
      remaining: number;
      date: string;
    }>;
    unpaidInvoiceRemainingTotal: number;
    approvedUnbilledQuotations: Array<{
      id: string;
      quotationNumber: string;
      customerName: string;
      grandTotal: number;
    }>;
    approvedQuotationTotal: number;
  };
  // Period Comparison & Highlights
  comparison: OverviewPeriodComparison | null;
  topProfitItems: TopProfitItemSummary[];
  expenseByCategory: ExpenseCategorySummary[];
  // 4-Series Chart & Chronological Cashflow
  chartData: DailyChartPoint[];
  cashflowRows: CashflowLedgerRow[];
}

function calcDeltaPct(current: number, previous: number): number | null {
  if (previous === 0) {
    return current === 0 ? 0 : null;
  }
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function computeFinanceOverviewAnalytics(params: {
  invoices: FinanceInvoice[];
  expenses: FinanceExpense[];
  quotations?: FinanceQuotation[];
  products: FinanceProduct[];
  filters: OverviewFilterState;
  referenceDate?: Date;
}): FinanceOverviewAnalyticsResult {
  const {
    invoices,
    expenses,
    quotations = [],
    products,
    filters,
    referenceDate = new Date(),
  } = params;

  const productsById = new Map<string, FinanceProduct>();
  products.forEach((p) => productsById.set(p.id, p));

  const paidInvoices = invoices.filter(isPaidInvoice);
  const allAnalyzedPaid = paidInvoices.map((inv) => analyzeInvoiceProfit(inv, productsById));

  // 1. Snapshot Hari Ini (selalu hari berjalan)
  const todayIso = format(referenceDate, "yyyy-MM-dd");
  const todayPaid = allAnalyzedPaid.filter((t) => t.date === todayIso);
  const todayExp = expenses.filter((e) => toIsoDateOnly(e.date || e.created_at) === todayIso);
  const todayOmzet = todayPaid.reduce((s, t) => s + t.omzet, 0);
  const todayHpp = todayPaid.reduce((s, t) => s + t.hpp, 0);
  const todayExpensesVal = todayExp.reduce((s, e) => s + (Number(e.amount) || 0), 0);

  const todaySnapshot = {
    date: todayIso,
    omzet: todayOmzet,
    hpp: todayHpp,
    expenses: todayExpensesVal,
    hppAndExpenses: todayHpp + todayExpensesVal,
    netProfit: todayOmzet - todayHpp - todayExpensesVal,
    paidCount: todayPaid.length,
  };

  // 2. Apply Unified Advanced Filter to Paid Invoices & Expenses
  const matchesInvoiceFilters = (
    t: AnalyzedTicketProfit,
    dateFrom: string,
    dateTo: string
  ): boolean => {
    if (dateFrom && (!t.date || t.date < dateFrom)) return false;
    if (dateTo && (!t.date || t.date > dateTo)) return false;
    if (filters.documentType !== "all" && t.documentCategory !== filters.documentType) {
      return false;
    }
    if (
      filters.transactionCategory !== "all" &&
      t.transactionCategory !== filters.transactionCategory
    ) {
      return false;
    }
    if (filters.paymentMethod !== "all" && t.paymentMethod !== filters.paymentMethod) {
      return false;
    }
    return true;
  };

  const matchesExpenseFilters = (
    exp: FinanceExpense,
    dateFrom: string,
    dateTo: string
  ): boolean => {
    const expDate = toIsoDateOnly(exp.date || exp.created_at);
    if (dateFrom && (!expDate || expDate < dateFrom)) return false;
    if (dateTo && (!expDate || expDate > dateTo)) return false;
    if (filters.expenseCategory !== "Semua" && exp.category !== filters.expenseCategory) {
      return false;
    }
    if (filters.paymentMethod !== "all") {
      const m = extractExpensePaymentMethod(exp);
      if (m !== filters.paymentMethod) return false;
    }
    return true;
  };

  const filteredTickets = allAnalyzedPaid.filter((t) =>
    matchesInvoiceFilters(t, filters.dateFrom, filters.dateTo)
  );

  // Sort tickets per filters.sortBy
  filteredTickets.sort((a, b) => {
    switch (filters.sortBy) {
      case "newest":
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.timestampMs - a.timestampMs;
      case "oldest":
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        return a.timestampMs - b.timestampMs;
      case "omzet_desc":
        return b.omzet - a.omzet;
      case "profit_desc":
        return b.grossProfit - a.grossProfit;
      case "profit_asc":
        return a.grossProfit - b.grossProfit;
      default:
        return 0;
    }
  });

  const filteredExpenses = expenses
    .filter((e) => matchesExpenseFilters(e, filters.dateFrom, filters.dateTo))
    .sort((a, b) => {
      const da = toIsoDateOnly(a.date || a.created_at);
      const db = toIsoDateOnly(b.date || b.created_at);
      if (filters.sortBy === "oldest") return da.localeCompare(db);
      if (filters.sortBy === "omzet_desc" || filters.sortBy === "profit_desc") {
        return (Number(b.amount) || 0) - (Number(a.amount) || 0);
      }
      if (filters.sortBy === "profit_asc") {
        return (Number(a.amount) || 0) - (Number(b.amount) || 0);
      }
      return db.localeCompare(da);
    });

  const allFilteredItems = filteredTickets.flatMap((t) => t.items);

  // 3. Primary 5 Metrics
  const omzet = filteredTickets.reduce((s, t) => s + t.omzet, 0);
  const hpp = filteredTickets.reduce((s, t) => s + t.hpp, 0);
  const grossProfit = omzet - hpp;
  const grossMarginPct = omzet > 0 ? (grossProfit / omzet) * 100 : 0;
  const operationalExpenses = filteredExpenses.reduce(
    (s, e) => s + (Number(e.amount) || 0),
    0
  );
  const payrollExpenses = filteredExpenses
    .filter((e) => {
      const cat = String(e.category || "").trim().toLowerCase();
      return (
        e.source_type === "payroll_sync" ||
        String(e.source_ref_key || "").startsWith("payroll-") ||
        cat === "gaji karyawan" ||
        cat === "gaji & uang makan staf"
      );
    })
    .reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const otherOperationalExpenses = Math.max(0, operationalExpenses - payrollExpenses);
  const netProfit = grossProfit - operationalExpenses;
  const netMarginPct = omzet > 0 ? (netProfit / omzet) * 100 : 0;

  // 4. Jasa vs Barang Profit Source Split
  const serviceRevenue = filteredTickets.reduce((s, t) => s + t.serviceRevenue, 0);
  const serviceGrossProfit = serviceRevenue; // Modal Jasa = Rp 0
  const physicalRevenue = filteredTickets.reduce((s, t) => s + t.physicalRevenue, 0);
  const physicalHpp = filteredTickets.reduce((s, t) => s + t.physicalHpp, 0);
  const physicalGrossProfit = physicalRevenue - physicalHpp;
  const positiveProfitPool = Math.max(0, serviceGrossProfit) + Math.max(0, physicalGrossProfit);

  const profitSourceSplit = {
    serviceRevenue,
    serviceGrossProfit,
    serviceShareOfProfitPct:
      positiveProfitPool > 0 ? (Math.max(0, serviceGrossProfit) / positiveProfitPool) * 100 : 0,
    physicalRevenue,
    physicalHpp,
    physicalGrossProfit,
    physicalMarginPct:
      physicalRevenue > 0 ? (physicalGrossProfit / physicalRevenue) * 100 : 0,
    physicalShareOfProfitPct:
      positiveProfitPool > 0 ? (Math.max(0, physicalGrossProfit) / positiveProfitPool) * 100 : 0,
  };

  // 5. Cost & Margin Anomalies (Anti Laba Palsu)
  const zeroCostItems = allFilteredItems.filter((i) => i.hasZeroCostAnomaly);
  const lowOrNegativeMarginItems = allFilteredItems.filter(
    (i) => !i.hasZeroCostAnomaly && i.hasLowOrNegativeMarginAnomaly
  );
  const anomalies = {
    zeroCostItems,
    lowOrNegativeMarginItems,
    totalCount: zeroCostItems.length + lowOrNegativeMarginItems.length,
  };

  // 6. Payment Method Reconciliation
  const methodKeys = ["Tunai", "Transfer Bank", "QRIS"];
  const methodMap = new Map<string, PaymentMethodReconciliation>();
  methodKeys.forEach((m) =>
    methodMap.set(m, { method: m, cashIn: 0, cashOut: 0, netCash: 0, inCount: 0, outCount: 0 })
  );

  filteredTickets.forEach((t) => {
    const key = methodMap.has(t.paymentMethod) ? t.paymentMethod : "Lainnya";
    if (!methodMap.has(key)) {
      methodMap.set(key, {
        method: key,
        cashIn: 0,
        cashOut: 0,
        netCash: 0,
        inCount: 0,
        outCount: 0,
      });
    }
    const entry = methodMap.get(key)!;
    entry.cashIn += t.omzet;
    entry.inCount += 1;
    entry.netCash = entry.cashIn - entry.cashOut;
  });

  filteredExpenses.forEach((e) => {
    const rawM = extractExpensePaymentMethod(e);
    const key = rawM === "-" ? "Tanpa Label Metode" : rawM;
    if (!methodMap.has(key)) {
      methodMap.set(key, {
        method: key,
        cashIn: 0,
        cashOut: 0,
        netCash: 0,
        inCount: 0,
        outCount: 0,
      });
    }
    const entry = methodMap.get(key)!;
    entry.cashOut += Number(e.amount) || 0;
    entry.outCount += 1;
    entry.netCash = entry.cashIn - entry.cashOut;
  });

  const paymentReconciliation = Array.from(methodMap.values()).filter(
    (m) => methodKeys.includes(m.method) || m.inCount > 0 || m.outCount > 0
  );

  // 7. Unpaid / DP Invoices & Approved Unbilled Quotations (Piutang)
  const unpaidInvoices = invoices
    .filter(isUnpaidOrDpInvoice)
    .map((inv) => {
      const grand = Number(inv.grand_total) || 0;
      const paid = Math.max(0, Number(inv.amount_paid) || 0);
      return {
        id: inv.id,
        invoiceNumber: inv.invoice_number,
        ticketNumber: inv.ticket_number || null,
        customerName: inv.customer_name || "Umum",
        grandTotal: grand,
        amountPaid: paid,
        remaining: Math.max(0, grand - paid),
        date: toIsoDateOnly(inv.date || inv.created_at),
      };
    });
  const unpaidInvoiceRemainingTotal = unpaidInvoices.reduce((s, u) => s + u.remaining, 0);

  const approvedUnbilledQuotations = quotations
    .filter(
      (q) =>
        q.status === "approved" &&
        !q.is_invoiced &&
        !q.invoice_id
    )
    .map((q) => ({
      id: q.id,
      quotationNumber: q.quotation_number,
      customerName: q.customer_company
        ? `${q.customer_name} (${q.customer_company})`
        : q.customer_name,
      grandTotal: Number(q.grand_total) || 0,
    }));
  const approvedQuotationTotal = approvedUnbilledQuotations.reduce(
    (s, q) => s + q.grandTotal,
    0
  );

  // 8. Previous Period Comparison (same duration)
  let comparison: OverviewPeriodComparison | null = null;
  if (filters.dateFrom && filters.dateTo && filters.dateFrom <= filters.dateTo) {
    try {
      const start = parseISO(filters.dateFrom);
      const end = parseISO(filters.dateTo);
      if (isValid(start) && isValid(end)) {
        const spanDays = Math.max(1, differenceInCalendarDays(end, start) + 1);
        const prevEnd = subDays(start, 1);
        const prevStart = subDays(prevEnd, spanDays - 1);
        const prevFrom = format(prevStart, "yyyy-MM-dd");
        const prevTo = format(prevEnd, "yyyy-MM-dd");

        const prevTickets = allAnalyzedPaid.filter((t) =>
          matchesInvoiceFilters(t, prevFrom, prevTo)
        );
        const prevExp = expenses.filter((e) => matchesExpenseFilters(e, prevFrom, prevTo));

        const prevOmzet = prevTickets.reduce((s, t) => s + t.omzet, 0);
        const prevHpp = prevTickets.reduce((s, t) => s + t.hpp, 0);
        const prevGross = prevOmzet - prevHpp;
        const prevExpensesTotal = prevExp.reduce((s, e) => s + (Number(e.amount) || 0), 0);
        const prevNet = prevGross - prevExpensesTotal;

        comparison = {
          prevDateFrom: prevFrom,
          prevDateTo: prevTo,
          omzetDeltaPct: calcDeltaPct(omzet, prevOmzet),
          grossProfitDeltaPct: calcDeltaPct(grossProfit, prevGross),
          expensesDeltaPct: calcDeltaPct(operationalExpenses, prevExpensesTotal),
          netProfitDeltaPct: calcDeltaPct(netProfit, prevNet),
        };
      }
    } catch {
      comparison = null;
    }
  }

  // 9. Top Profitable Items/Services & Top Expense Categories
  const itemAgg = new Map<string, TopProfitItemSummary>();
  allFilteredItems.forEach((it) => {
    const key = `${it.isService ? "svc" : "prd"}:${it.productName.trim().toLowerCase()}`;
    const existing = itemAgg.get(key) || {
      name: it.productName,
      isService: it.isService,
      quantity: 0,
      revenue: 0,
      hpp: 0,
      grossProfit: 0,
    };
    existing.quantity += it.quantity;
    existing.revenue += it.sellingSubtotal;
    existing.hpp += it.hppSubtotal;
    existing.grossProfit += it.grossProfit;
    itemAgg.set(key, existing);
  });
  const topProfitItems = Array.from(itemAgg.values())
    .sort((a, b) => b.grossProfit - a.grossProfit)
    .slice(0, 5);

  const expCatAgg = new Map<string, { count: number; amount: number }>();
  filteredExpenses.forEach((e) => {
    const cat = e.category || "Lain-lain";
    const cur = expCatAgg.get(cat) || { count: 0, amount: 0 };
    cur.count += 1;
    cur.amount += Number(e.amount) || 0;
    expCatAgg.set(cat, cur);
  });
  const expenseByCategory: ExpenseCategorySummary[] = Array.from(expCatAgg.entries())
    .map(([category, v]) => ({
      category,
      count: v.count,
      amount: v.amount,
      sharePct: operationalExpenses > 0 ? (v.amount / operationalExpenses) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  // 10. 4-Series Chronological Chart Data (Omzet, HPP, Pengeluaran, Laba Bersih)
  const dailyMap = new Map<
    string,
    { isoDate: string; omzet: number; hpp: number; pengeluaran: number }
  >();

  filteredTickets.forEach((t) => {
    if (!t.date) return;
    const d = dailyMap.get(t.date) || {
      isoDate: t.date,
      omzet: 0,
      hpp: 0,
      pengeluaran: 0,
    };
    d.omzet += t.omzet;
    d.hpp += t.hpp;
    dailyMap.set(t.date, d);
  });

  filteredExpenses.forEach((e) => {
    const iso = toIsoDateOnly(e.date || e.created_at);
    if (!iso) return;
    const d = dailyMap.get(iso) || {
      isoDate: iso,
      omzet: 0,
      hpp: 0,
      pengeluaran: 0,
    };
    d.pengeluaran += Number(e.amount) || 0;
    dailyMap.set(iso, d);
  });

  const chartData: DailyChartPoint[] = Array.from(dailyMap.values())
    .sort((a, b) => a.isoDate.localeCompare(b.isoDate))
    .map((d) => {
      let label = d.isoDate;
      try {
        label = format(parseISO(d.isoDate), "dd MMM");
      } catch {
        // keep isoDate
      }
      return {
        isoDate: d.isoDate,
        label,
        omzet: d.omzet,
        hpp: d.hpp,
        pengeluaran: d.pengeluaran,
        labaBersih: d.omzet - d.hpp - d.pengeluaran,
      };
    });

  // 11. Chronological Cashflow Ledger (Laporan Ringkas)
  const cashflowRows: CashflowLedgerRow[] = [];
  filteredTickets.forEach((t) => {
    cashflowRows.push({
      isoDate: t.date,
      rawDate: t.invoice.date || t.invoice.created_at,
      timestampMs: t.timestampMs,
      type: "in",
      ref: t.referenceLabel,
      description: t.ticketNumber
        ? `Servis #${t.ticketNumber} (${t.customerName})`
        : `${t.documentLabel} ${t.mixKind} (${t.customerName})`,
      category: `${t.documentLabel} • ${t.mixKind}`,
      paymentMethod: t.paymentMethod,
      amount: t.omzet,
    });
  });

  filteredExpenses.forEach((e) => {
    const rawDate = e.date || e.created_at;
    const isoDate = toIsoDateOnly(rawDate);
    const method = extractExpensePaymentMethod(e);
    const cleanNote = stripExpensePaymentMethodTag(e.notes);
    cashflowRows.push({
      isoDate,
      rawDate,
      timestampMs: new Date(rawDate || 0).getTime() || 0,
      type: "out",
      ref: "-",
      description: cleanNote ? `${e.title} (${cleanNote})` : e.title,
      category: e.category,
      paymentMethod: method === "-" ? "Tanpa Label" : method,
      amount: Number(e.amount) || 0,
    });
  });

  cashflowRows.sort((a, b) => {
    if (filters.sortBy === "oldest") {
      if (a.isoDate !== b.isoDate) return a.isoDate.localeCompare(b.isoDate);
      return a.timestampMs - b.timestampMs;
    }
    if (a.isoDate !== b.isoDate) return b.isoDate.localeCompare(a.isoDate);
    return b.timestampMs - a.timestampMs;
  });

  const periodLabel =
    filters.dateFrom && filters.dateTo
      ? filters.dateFrom === filters.dateTo
        ? filters.dateFrom
        : `${filters.dateFrom} s/d ${filters.dateTo}`
      : filters.dateFrom
      ? `Mulai ${filters.dateFrom}`
      : filters.dateTo
      ? `Sampai ${filters.dateTo}`
      : "Semua Waktu";

  const cashflowSummary = {
    cashInTotal: omzet,
    cashInService: profitSourceSplit.serviceRevenue,
    cashInGoods: profitSourceSplit.physicalRevenue,
    cashOutHpp: hpp,
    cashOutPayroll: payrollExpenses,
    cashOutOtherExpenses: otherOperationalExpenses,
    cashOutTotal: hpp + operationalExpenses,
    netCashFlow: omzet - (hpp + operationalExpenses),
  };

  return {
    periodLabel,
    filteredTickets,
    filteredExpenses,
    allFilteredItems,
    omzet,
    hpp,
    grossProfit,
    grossMarginPct,
    operationalExpenses,
    payrollExpenses,
    otherOperationalExpenses,
    cashflowSummary,
    netProfit,
    netMarginPct,
    todaySnapshot,
    profitSourceSplit,
    anomalies,
    paymentReconciliation,
    receivables: {
      unpaidInvoices,
      unpaidInvoiceRemainingTotal,
      approvedUnbilledQuotations,
      approvedQuotationTotal,
    },
    comparison,
    topProfitItems,
    expenseByCategory,
    chartData,
    cashflowRows,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// MULTI-SHEET EXCEL EXPORT (Ringkasan_Laba_Bersih, Profit_Per_Tiket_Item, Arus_Kas)
// ─────────────────────────────────────────────────────────────────────────────

function styleExportHeaderRow(row: ExcelJSType.Row): void {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF047857" },
    };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });
}

function autoFitCols(ws: ExcelJSType.Worksheet, startRow = 1): void {
  for (let c = 1; c <= ws.columnCount; c++) {
    let width = 14;
    for (let r = startRow; r <= ws.rowCount; r++) {
      const v = ws.getCell(r, c).value;
      if (v === null || v === undefined) continue;
      const len =
        typeof v === "number"
          ? v.toLocaleString("id-ID").length + 4
          : String(v).length + 3;
      if (len > width) width = len;
    }
    ws.getColumn(c).width = Math.min(46, width);
  }
}

export async function buildFinanceOverviewExportBuffer(
  analytics: FinanceOverviewAnalyticsResult,
  filters: OverviewFilterState
): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ZONTRA Finance";
  wb.created = new Date();

  const filterDesc = `Periode: ${analytics.periodLabel} | Dokumen: ${filters.documentType.toUpperCase()} | Kategori Transaksi: ${filters.transactionCategory.toUpperCase()} | Metode: ${filters.paymentMethod} | Kategori Biaya: ${filters.expenseCategory}`;

  // 1. Sheet: Ringkasan_Laba_Bersih
  const wsSummary = wb.addWorksheet("Ringkasan_Laba_Bersih", {
    views: [{ state: "frozen", ySplit: 4 }],
  });
  wsSummary.addRow(["RINGKASAN KEUANGAN & LAPORAN LABA RUGI — ZONTRA (ZONA SERVICE BALIKPAPAN)"]).font = {
    bold: true,
    size: 12,
  };
  wsSummary.addRow([filterDesc]).font = { italic: true, size: 10 };
  wsSummary.addRow([]);

  const sumHeader = wsSummary.addRow(["Komponen Laporan Laba Rugi", "Keterangan", "Nominal (IDR)"]);
  styleExportHeaderRow(sumHeader);

  const summaryLines: Array<[string, string, number]> = [
    ["1. Total Omzet (Pendapatan Kotor)", `${analytics.filteredTickets.length} Nota Lunas`, analytics.omzet],
    ["   • Omzet Jasa Servis (Modal Rp 0)", "Porsi Jasa Murni", analytics.profitSourceSplit.serviceRevenue],
    ["   • Omzet Penjualan / Sparepart", "Porsi Barang Fisik", analytics.profitSourceSplit.physicalRevenue],
    ["2. Total Modal (HPP)", "Jasa = Rp 0, Barang = Harga Modal", analytics.hpp],
    ["3. Total Laba Kotor (Omzet - HPP)", `Margin Kotor ${analytics.grossMarginPct.toFixed(1)}%`, analytics.grossProfit],
    ["4. Total Biaya Operasional", `${analytics.filteredExpenses.length} Catatan Pengeluaran`, analytics.operationalExpenses],
    ["   • Gaji Karyawan", "Tersinkron Penggajian & Beban Gaji", analytics.payrollExpenses],
    ["   • Biaya Operasional Lainnya", "Listrik, Internet, Sewa, ATK, dll.", analytics.otherOperationalExpenses],
    ["5. LABA BERSIH FINAL (Laba Kotor - Biaya Operasional)", `Margin Bersih ${analytics.netMarginPct.toFixed(1)}%`, analytics.netProfit],
    ["6. ARUS KAS BERSIH (Omzet - HPP - Biaya Operasional)", "Rekapitulasi Arus Kas Periode", analytics.cashflowSummary.netCashFlow],
  ];

  summaryLines.forEach(([label, desc, val], idx) => {
    const r = wsSummary.addRow([label, desc, val]);
    r.getCell(3).numFmt = "#,##0";
    r.getCell(3).alignment = { horizontal: "right" };
    if (idx === 4 || idx === 8 || idx === 9) {
      r.font = { bold: true, size: 10 };
    }
  });

  if (analytics.expenseByCategory.length > 0) {
    wsSummary.addRow([]);
    const catHeader = wsSummary.addRow(["Rincian Biaya Operasional per Kategori", "Jumlah Transaksi", "Nominal (IDR)"]);
    styleExportHeaderRow(catHeader);
    analytics.expenseByCategory.forEach((c) => {
      const r = wsSummary.addRow([c.category, `${c.count}x (${c.sharePct.toFixed(1)}%)`, c.amount]);
      r.getCell(3).numFmt = "#,##0";
      r.getCell(3).alignment = { horizontal: "right" };
    });
  }

  wsSummary.addRow([]);
  const payHeader = wsSummary.addRow(["Rekap Metode Pembayaran", "Uang Masuk (IDR)", "Uang Keluar (IDR)"]);
  styleExportHeaderRow(payHeader);
  analytics.paymentReconciliation.forEach((p) => {
    const r = wsSummary.addRow([p.method, p.cashIn, p.cashOut]);
    r.getCell(2).numFmt = "#,##0";
    r.getCell(3).numFmt = "#,##0";
  });
  autoFitCols(wsSummary, 4);

  // 2. Sheet: Profit_Per_Tiket_Item
  const wsProfit = wb.addWorksheet("Profit_Per_Tiket_Item", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  const profitHeader = wsProfit.addRow([
    "Tanggal",
    "No_Dokumen",
    "No_Tiket",
    "Jenis_Dokumen",
    "Pelanggan",
    "Nama_Item_atau_Jasa",
    "Tipe_Item",
    "Qty",
    "Harga_Jual_Subtotal",
    "Modal_HPP_Subtotal",
    "Laba_Kotor_Item",
    "Margin_Persen",
    "Catatan_Anomali",
  ]);
  styleExportHeaderRow(profitHeader);

  analytics.filteredTickets.forEach((t) => {
    if (t.items.length > 0) {
      t.items.forEach((it) => {
        const anomalyNote = it.hasZeroCostAnomaly
          ? "PERIKSA: Barang fisik modal Rp 0"
          : it.hasLowOrNegativeMarginAnomaly
          ? "PERIKSA: Harga jual <= modal"
          : "";
        const r = wsProfit.addRow([
          t.date,
          t.invoiceNumber,
          t.ticketNumber || "-",
          t.documentLabel,
          t.customerName,
          it.productName,
          it.isService ? "Jasa (Modal Rp 0)" : "Sparepart / Barang",
          it.quantity,
          it.sellingSubtotal,
          it.hppSubtotal,
          it.grossProfit,
          Number(it.marginPct.toFixed(1)),
          anomalyNote,
        ]);
        [8, 9, 10, 11].forEach((cIdx) => {
          r.getCell(cIdx).numFmt = "#,##0";
        });
      });

      if (t.discountAmount > 0 || t.taxAdjustment !== 0) {
        const adj = t.taxAdjustment - t.discountAmount;
        const r = wsProfit.addRow([
          t.date,
          t.invoiceNumber,
          t.ticketNumber || "-",
          t.documentLabel,
          t.customerName,
          "[Penyesuaian Diskon / Pajak Nota]",
          "Penyesuaian",
          1,
          adj,
          0,
          adj,
          0,
          "",
        ]);
        [9, 10, 11].forEach((cIdx) => {
          r.getCell(cIdx).numFmt = "#,##0";
        });
      }
    } else {
      const r = wsProfit.addRow([
        t.date,
        t.invoiceNumber,
        t.ticketNumber || "-",
        t.documentLabel,
        t.customerName,
        `Ringkasan ${t.mixKind}`,
        t.mixKind,
        1,
        t.omzet,
        t.hpp,
        t.grossProfit,
        Number(t.marginPct.toFixed(1)),
        "",
      ]);
      [8, 9, 10, 11].forEach((cIdx) => {
        r.getCell(cIdx).numFmt = "#,##0";
      });
    }
  });

  const profitFooter = wsProfit.addRow([
    "TOTAL AKUMULASI",
    `${analytics.filteredTickets.length} Nota`,
    "",
    "",
    "",
    "Total Omzet / HPP / Laba Kotor",
    "",
    "",
    analytics.omzet,
    analytics.hpp,
    analytics.grossProfit,
    Number(analytics.grossMarginPct.toFixed(1)),
    `Dikurangi Biaya Operasional (${analytics.operationalExpenses.toLocaleString("id-ID")}) = Laba Bersih ${analytics.netProfit.toLocaleString("id-ID")}`,
  ]);
  profitFooter.font = { bold: true, size: 10 };
  [9, 10, 11].forEach((cIdx) => {
    profitFooter.getCell(cIdx).numFmt = "#,##0";
  });
  autoFitCols(wsProfit, 1);

  // 3. Sheet: Arus_Kas_Kronologis
  const wsCash = wb.addWorksheet("Arus_Kas_Kronologis", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  const cashHeader = wsCash.addRow([
    "Tanggal",
    "Tipe_Arus_Kas",
    "Referensi",
    "Deskripsi",
    "Kategori",
    "Metode_Pembayaran",
    "Nominal_Arus_Kas",
  ]);
  styleExportHeaderRow(cashHeader);

  analytics.cashflowRows.forEach((row) => {
    const signedVal = row.type === "in" ? row.amount : -row.amount;
    const r = wsCash.addRow([
      row.isoDate,
      row.type === "in" ? "Masuk (Omzet)" : "Keluar (Pengeluaran)",
      row.ref,
      row.description,
      row.category,
      row.paymentMethod,
      signedVal,
    ]);
    r.getCell(7).numFmt = "#,##0";
  });

  const cashOutHppRow = wsCash.addRow([
    "TOTAL ARUS KAS MASUK (OMZET)",
    "Masuk",
    "-",
    "Jasa Servis + Penjualan Barang",
    "Omzet",
    "Semua",
    analytics.cashflowSummary.cashInTotal,
  ]);
  cashOutHppRow.font = { bold: true, size: 10 };
  cashOutHppRow.getCell(7).numFmt = "#,##0";

  const cashOutBreakdownRow = wsCash.addRow([
    "TOTAL ARUS KAS KELUAR (HPP + GAJI + OPS)",
    "Keluar",
    "-",
    `HPP: ${analytics.cashflowSummary.cashOutHpp.toLocaleString("id-ID")} | Gaji: ${analytics.cashflowSummary.cashOutPayroll.toLocaleString("id-ID")} | Ops Lain: ${analytics.cashflowSummary.cashOutOtherExpenses.toLocaleString("id-ID")}`,
    "Arus Keluar",
    "Semua",
    -analytics.cashflowSummary.cashOutTotal,
  ]);
  cashOutBreakdownRow.font = { bold: true, size: 10 };
  cashOutBreakdownRow.getCell(7).numFmt = "#,##0";

  const cashFooter = wsCash.addRow([
    "ARUS KAS BERSIH (NET CASH FLOW)",
    "",
    "",
    `${analytics.cashflowRows.length} Catatan Buku Besar`,
    "",
    "",
    analytics.cashflowSummary.netCashFlow,
  ]);
  cashFooter.font = { bold: true, size: 10 };
  cashFooter.getCell(7).numFmt = "#,##0";
  autoFitCols(wsCash, 1);

  const rawBuffer = await wb.xlsx.writeBuffer();
  return toArrayBuffer(rawBuffer);
}

export async function exportFinanceOverviewToExcel(
  analytics: FinanceOverviewAnalyticsResult,
  filters: OverviewFilterState,
  exportDate = new Date()
): Promise<string> {
  const buffer = await buildFinanceOverviewExportBuffer(analytics, filters);
  const filename = `Laporan_Ringkasan_Keuangan_ZONTRA_${format(exportDate, "yyyy-MM-dd")}.xlsx`;
  triggerBufferDownload(buffer, filename);
  return filename;
}
