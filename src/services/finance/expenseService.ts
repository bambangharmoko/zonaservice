import { supabase } from "@/integrations/supabase/client";
import { runSupabaseQuery } from "@/lib/resilientFetch";
import { type FinanceExpense } from "./shared";

function formatExpenseCloudError(err: any, defaultMsg: string): Error {
  const code = String(err?.code || "");
  const msg = String(err?.message || "");
  if (code === "42501" || /permission|policy|row-level security/i.test(msg)) {
    return new Error(
      "Akses ditolak: Hanya role Owner atau Finance terverifikasi yang diizinkan mengelola pengeluaran di Supabase."
    );
  }
  if (code === "42P01" || /does not exist|PGRST205/i.test(msg)) {
    return new Error(
      "Tabel finance_expenses belum tersedia di Supabase Cloud. Jalankan migrasi SQL terbaru."
    );
  }
  return new Error(msg ? `${defaultMsg}: ${msg}` : defaultMsg);
}

export const expenseService = {
  // ─── Expenses (100% Supabase Cloud-Authoritative) ───
  async getExpenses(): Promise<FinanceExpense[]> {
    try {
      const data = await runSupabaseQuery(async () =>
        supabase
          .from("finance_expenses" as any)
          .select("*")
          .order("date", { ascending: false })
      );
      return (data || []) as unknown as FinanceExpense[];
    } catch (err: any) {
      throw formatExpenseCloudError(err, "Gagal memuat data pengeluaran dari Supabase");
    }
  },

  async createExpense(
    payload: Omit<FinanceExpense, "id" | "created_at" | "updated_at">
  ): Promise<FinanceExpense> {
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

    if (error) {
      throw formatExpenseCloudError(error, "Gagal menyimpan pengeluaran ke Supabase");
    }
    if (!data) {
      throw new Error("Server Supabase tidak mengembalikan data pengeluaran yang tersimpan.");
    }

    return {
      ...(data as unknown as FinanceExpense),
      source_type: payload.source_type ?? (data as any)?.source_type ?? "manual",
      source_ref_key: payload.source_ref_key ?? (data as any)?.source_ref_key ?? null,
    };
  },

  async bulkImportExpenses(
    items: Array<Omit<FinanceExpense, "id" | "created_at" | "updated_at">>
  ): Promise<FinanceExpense[]> {
    if (!items.length) return [];

    // Anti-duplication guard: block manual/Excel import of "Gaji Karyawan" for months with active payroll_sync
    const existing = await this.getExpenses();
    const syncedMonths = new Set(
      existing
        .filter(
          (e) =>
            e.source_type === "payroll_sync" ||
            String(e.source_ref_key || "").startsWith("payroll-")
        )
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
        throw formatExpenseCloudError(error, "Gagal menyimpan import pengeluaran ke Supabase");
      }

      insertedExpenses.push(...((data || []) as unknown as FinanceExpense[]));
    }

    return insertedExpenses;
  },

  async updateExpense(id: string, updates: Partial<FinanceExpense>): Promise<FinanceExpense> {
    const now = new Date().toISOString();
    const cleanUpdates: Record<string, any> = {
      ...updates,
      updated_at: now,
    };

    let { data, error } = await supabase
      .from("finance_expenses" as any)
      .update(cleanUpdates)
      .eq("id", id)
      .select()
      .single();

    if (error && /source_type|source_ref_key/i.test(error.message || "")) {
      const { source_type: _st, source_ref_key: _srk, ...legacyUpdates } = cleanUpdates;
      const retry = await supabase
        .from("finance_expenses" as any)
        .update(legacyUpdates)
        .eq("id", id)
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      throw formatExpenseCloudError(error, "Gagal memperbarui pengeluaran di Supabase");
    }
    if (!data) {
      throw new Error("Pengeluaran tidak ditemukan di database Supabase.");
    }

    return data as unknown as FinanceExpense;
  },

  async deleteExpense(id: string): Promise<void> {
    const { error } = await supabase.from("finance_expenses" as any).delete().eq("id", id);
    if (error) {
      throw formatExpenseCloudError(error, "Gagal menghapus pengeluaran di Supabase");
    }
  },
};
