import { supabase } from "@/integrations/supabase/client";
import { runSupabaseQuery, withRetry } from "@/lib/resilientFetch";
import {
  assertCurrentUserIsTechnician,
  buildDocumentPrefix,
  DEFAULT_FINANCE_SETTINGS,
  DEFAULT_PRODUCTS,
  formatDateDDMMYYYY,
  generateNextSkuForCategory,
  getDocumentCategoryCode,
  getLocal,
  getNextSequenceForPrefix,
  normalizeLegacyBankSettings,
  normalizePhoneForMatch,
  resolveActorIdentities,
  resolveInvoiceDocumentCategory,
  resolveInvoiceDocumentFormat,
  setLocal,
  STORAGE_KEYS,
  type DeliveryOrderSourceType,
  type DocumentCategoryCode,
  type FinanceDeliveryOrder,
  type FinanceDeliveryOrderItem,
  type FinanceExpense,
  type FinanceInvoice,
  type FinanceInvoiceItem,
  type FinanceProduct,
  type FinanceQuotation,
  type FinanceQuotationItem,
  type FinanceSavedCustomer,
  type FinanceSettings,
  type FinanceStockLog,
  type InvoiceDocumentCategory,
  type InvoiceDocumentFormat,
  type InvoiceQueryFilters,
  type InvoiceTransactionType,
  type TicketSparepart,
  filterInvoicesByParams,
} from "./shared";
export const expenseService = {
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
    const cleanPayload: Record<string, any> = {
      date: payload.date,
      title: payload.title,
      category: payload.category,
      amount: Number(payload.amount),
      notes: payload.notes ?? null,
      source_type: payload.source_type ?? "manual",
      source_ref_key: payload.source_ref_key ?? null,
      updated_at: now,
    };

    try {
      let { data, error } = await supabase
        .from("finance_expenses" as any)
        .insert([cleanPayload])
        .select()
        .single();

      if (error && /source_type|source_ref_key/i.test(error.message || "")) {
        const { source_type: _st, source_ref_key: _srk, ...legacyPayload } = cleanPayload;
        const retryRes = await supabase
          .from("finance_expenses" as any)
          .insert([legacyPayload])
          .select()
          .single();
        data = retryRes.data;
        error = retryRes.error;
      }

      if (error) throw error;
      const created: FinanceExpense = {
        ...(data as unknown as FinanceExpense),
        source_type: payload.source_type ?? (data as any)?.source_type ?? "manual",
        source_ref_key: payload.source_ref_key ?? (data as any)?.source_ref_key ?? null,
      };

      const local = getLocal<FinanceExpense[]>(STORAGE_KEYS.EXPENSES, []);
      setLocal(STORAGE_KEYS.EXPENSES, [created, ...local.filter((e) => e.id !== created.id)]);
      return created;
    } catch {
      const id = `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newExpense: FinanceExpense = {
        id,
        date: payload.date,
        title: payload.title,
        category: payload.category,
        amount: Number(payload.amount),
        notes: payload.notes ?? null,
        source_type: payload.source_type ?? "manual",
        source_ref_key: payload.source_ref_key ?? null,
        created_at: now,
        updated_at: now,
      };
      const local = getLocal<FinanceExpense[]>(STORAGE_KEYS.EXPENSES, []);
      setLocal(STORAGE_KEYS.EXPENSES, [newExpense, ...local]);
      return newExpense;
    }
  },

  async bulkImportExpenses(
    items: Array<Omit<FinanceExpense, "id" | "created_at" | "updated_at">>
  ): Promise<FinanceExpense[]> {
    if (!items.length) return [];

    // Anti-duplication guard: block manual/Excel import of "Gaji Karyawan" for months with active payroll_sync
    const existing = await this.getExpenses();
    const syncedMonths = new Set(
      existing
        .filter((e) => e.source_type === "payroll_sync" || String(e.source_ref_key || "").startsWith("payroll-"))
        .map((e) => String(e.date || "").slice(0, 7))
        .filter(Boolean)
    );

    const conflictingItem = items.find((item) => {
      const cat = String(item.category || "").trim().toLowerCase();
      const month = String(item.date || "").slice(0, 7);
      return (cat === "gaji karyawan" || cat === "gaji & uang makan staf") && syncedMonths.has(month);
    });
    if (conflictingItem) {
      const conflictMonth = String(conflictingItem.date || "").slice(0, 7);
      throw new Error(
        `Bulan ${conflictMonth} sudah tersinkron otomatis dari modul Penggajian Karyawan. Gunakan menu "Kelola Gaji & Karyawan" agar tidak terjadi pencatatan ganda.`
      );
    }

    const now = new Date().toISOString();
    const preparedRows = items.map((item) => ({
      date: item.date,
      title: (item.title || "").trim(),
      category: item.category,
      amount: Number(item.amount),
      notes: item.notes ? item.notes.trim() : null,
      source_type: item.source_type || "excel_import",
      source_ref_key: item.source_ref_key || null,
      updated_at: now,
    }));

    const insertedExpenses: FinanceExpense[] = [];
    const chunkSize = 50;

    for (let i = 0; i < preparedRows.length; i += chunkSize) {
      const chunk = preparedRows.slice(i, i + chunkSize);
      let { data, error } = await supabase
        .from("finance_expenses" as any)
        .insert(chunk as any)
        .select();

      if (error && /source_type|source_ref_key/i.test(error.message || "")) {
        const legacyChunk = chunk.map(({ source_type: _st, source_ref_key: _srk, ...rest }) => rest);
        const retryRes = await supabase
          .from("finance_expenses" as any)
          .insert(legacyChunk as any)
          .select();
        data = retryRes.data;
        error = retryRes.error;
      }

      if (error) {
        if (error.code === "42501" || /permission|policy/i.test(error.message || "")) {
          throw new Error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan mengimpor pengeluaran.");
        }
        throw new Error(error.message || "Gagal menyimpan data import pengeluaran ke database.");
      }

      insertedExpenses.push(...((data || []) as unknown as FinanceExpense[]));
    }

    const local = getLocal<FinanceExpense[]>(STORAGE_KEYS.EXPENSES, []);
    setLocal(STORAGE_KEYS.EXPENSES, [...insertedExpenses, ...local]);

    return insertedExpenses;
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
};
