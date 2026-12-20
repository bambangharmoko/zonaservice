import { supabase } from "@/integrations/supabase/client";
import { runSupabaseQuery } from "@/lib/resilientFetch";
import {
  getLocal,
  isEmployeeSalaryConfigured,
  mapStaffRoleToPosition,
  setLocal,
  STORAGE_KEYS,
  type FinanceEmployee,
  type FinanceExpense,
  type FinancePayrollEntry,
  type PayrollImportScenario,
  type PayrollStatus,
} from "./shared";
import { expenseService } from "./expenseService";

export type EmployeeCreatePayload = Omit<
  FinanceEmployee,
  "id" | "created_at" | "updated_at"
>;

export type PayrollUpsertInput = Omit<
  FinancePayrollEntry,
  "id" | "created_at" | "updated_at"
>;

export interface PayrollSyncResult {
  syncedPeriods: string[];
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  savedEntries: FinancePayrollEntry[];
}

export function generateNextEmployeeCode(existing: FinanceEmployee[]): string {
  let maxNum = 0;
  for (const emp of existing) {
    const m = String(emp.kode_karyawan || "")
      .trim()
      .toUpperCase()
      .match(/^EMP[-_]?(\d+)$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `EMP-${String(maxNum + 1).padStart(3, "0")}`;
}

export function resolveMonthEndDate(periodeBulan: string): string {
  const match = String(periodeBulan || "").match(/^(\d{4})-(\d{2})$/);
  if (!match) return new Date().toISOString().slice(0, 10);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDay = new Date(year, month, 0).getDate();
  return `${match[1]}-${match[2]}-${String(lastDay).padStart(2, "0")}`;
}

export function computePayrollEntryAmounts(params: {
  gaji_pokok: number;
  jam_lembur: number;
  tarif_lembur_per_jam: number;
  tunjangan_bonus: number;
  hari_izin: number;
  tarif_potongan_izin: number;
  hari_mangkir: number;
  tarif_potongan_mangkir: number;
  potongan_lainnya: number;
}): {
  total_lembur: number;
  total_potongan_izin: number;
  total_potongan_mangkir: number;
  total_penerimaan: number;
  total_potongan: number;
  total_gaji_bersih: number;
} {
  const gajiPokok = Math.max(0, Number(params.gaji_pokok) || 0);
  const jamLembur = Math.max(0, Number(params.jam_lembur) || 0);
  const tarifLembur = Math.max(0, Number(params.tarif_lembur_per_jam) || 0);
  const tunjanganBonus = Math.max(0, Number(params.tunjangan_bonus) || 0);
  const hariIzin = Math.max(0, Number(params.hari_izin) || 0);
  const tarifIzin = Math.max(0, Number(params.tarif_potongan_izin) || 0);
  const hariMangkir = Math.max(0, Number(params.hari_mangkir) || 0);
  const tarifMangkir = Math.max(0, Number(params.tarif_potongan_mangkir) || 0);
  const potonganLainnya = Math.max(0, Number(params.potongan_lainnya) || 0);

  const total_lembur = Math.round(jamLembur * tarifLembur);
  const total_potongan_izin = Math.round(hariIzin * tarifIzin);
  const total_potongan_mangkir = Math.round(hariMangkir * tarifMangkir);
  const total_penerimaan = Math.round(gajiPokok + total_lembur + tunjanganBonus);
  const total_potongan = Math.round(
    total_potongan_izin + total_potongan_mangkir + potonganLainnya
  );
  const total_gaji_bersih = Math.max(0, total_penerimaan - total_potongan);

  return {
    total_lembur,
    total_potongan_izin,
    total_potongan_mangkir,
    total_penerimaan,
    total_potongan,
    total_gaji_bersih,
  };
}

function normalizeEmployeeRow(raw: any): FinanceEmployee {
  const row: FinanceEmployee = {
    id: String(raw.id),
    user_id: raw.user_id || null,
    kode_karyawan: String(raw.kode_karyawan || ""),
    nama: String(raw.nama || ""),
    email: raw.email || null,
    posisi: String(raw.posisi || "Staf"),
    gaji_pokok: Number(raw.gaji_pokok) || 0,
    tarif_lembur_per_jam: Number(raw.tarif_lembur_per_jam) || 0,
    potongan_izin_per_hari: Number(raw.potongan_izin_per_hari) || 0,
    potongan_mangkir_per_hari: Number(raw.potongan_mangkir_per_hari) || 0,
    metode_pembayaran: String(raw.metode_pembayaran || "Transfer Bank"),
    info_rekening: raw.info_rekening || null,
    ikut_penggajian: raw.ikut_penggajian !== false,
    salary_configured: Boolean(raw.salary_configured),
    is_active: raw.is_active !== false,
    created_by: raw.created_by || null,
    created_at: raw.created_at || new Date().toISOString(),
    updated_at: raw.updated_at || new Date().toISOString(),
  };
  if (!row.salary_configured && isEmployeeSalaryConfigured(row)) {
    row.salary_configured = true;
  }
  return row;
}

export interface StaffAccountSnapshot {
  id: string;
  full_name: string;
  email: string;
  role: string;
  is_approved: boolean;
}

const ELIGIBLE_STAFF_ROLES = new Set(["owner", "admin", "finance", "technician"]);

/**
 * Pure helper to merge staff accounts (`profiles` + `user_roles`) into `finance_employees`
 * without ever overwriting Finance's custom payroll configuration or losing non-account staff.
 */
export function mergeStaffAccountsWithEmployees(
  staffAccounts: StaffAccountSnapshot[],
  existingEmployees: FinanceEmployee[],
  nowIso = new Date().toISOString()
): {
  merged: FinanceEmployee[];
  toInsert: Array<Omit<FinanceEmployee, "id" | "created_at" | "updated_at">>;
  toUpdate: Array<{ id: string; updates: Partial<FinanceEmployee> }>;
} {
  const result = existingEmployees.map(normalizeEmployeeRow);
  const byUserId = new Map<string, FinanceEmployee>();
  for (const emp of result) {
    if (emp.user_id) byUserId.set(emp.user_id, emp);
  }

  const activeAccountIds = new Set<string>();
  const toInsert: Array<Omit<FinanceEmployee, "id" | "created_at" | "updated_at">> = [];
  const toUpdate: Array<{ id: string; updates: Partial<FinanceEmployee> }> = [];

  for (const acc of staffAccounts) {
    const roleLower = String(acc.role || "").trim().toLowerCase();
    const isEligible = Boolean(acc.is_approved) && ELIGIBLE_STAFF_ROLES.has(roleLower);
    const existing = byUserId.get(acc.id);

    if (!isEligible) {
      if (existing && existing.is_active) {
        existing.is_active = false;
        existing.updated_at = nowIso;
        toUpdate.push({ id: existing.id, updates: { is_active: false } });
      }
      continue;
    }

    activeAccountIds.add(acc.id);
    const mappedName = (acc.full_name || "").trim() || acc.email || "Staf ZONTRA";
    const mappedPos = mapStaffRoleToPosition(roleLower);

    if (existing) {
      const updates: Partial<FinanceEmployee> = {};
      if (existing.nama !== mappedName) updates.nama = mappedName;
      if ((existing.email || "") !== (acc.email || "")) updates.email = acc.email || null;
      if (existing.posisi !== mappedPos) updates.posisi = mappedPos;
      if (!existing.is_active) updates.is_active = true;

      if (Object.keys(updates).length > 0) {
        Object.assign(existing, updates, { updated_at: nowIso });
        toUpdate.push({ id: existing.id, updates });
      }
    } else {
      const nextCode = generateNextEmployeeCode(result);
      const newRec: Omit<FinanceEmployee, "id" | "created_at" | "updated_at"> = {
        user_id: acc.id,
        kode_karyawan: nextCode,
        nama: mappedName,
        email: acc.email || null,
        posisi: mappedPos,
        gaji_pokok: 0,
        tarif_lembur_per_jam: 0,
        potongan_izin_per_hari: 0,
        potongan_mangkir_per_hari: 0,
        metode_pembayaran: "Transfer Bank",
        info_rekening: null,
        ikut_penggajian: true,
        salary_configured: false,
        is_active: true,
      };
      const localObj = normalizeEmployeeRow({
        ...newRec,
        id: `emp-acc-${acc.id.slice(0, 8)}-${Date.now()}`,
        created_at: nowIso,
        updated_at: nowIso,
      });
      result.push(localObj);
      byUserId.set(acc.id, localObj);
      toInsert.push(newRec);
    }
  }

  // Account-linked employees whose user account was deleted: mark inactive without deleting historical records
  for (const emp of result) {
    if (emp.user_id && staffAccounts.length > 0 && !activeAccountIds.has(emp.user_id) && emp.is_active) {
      const match = staffAccounts.find((a) => a.id === emp.user_id);
      if (!match) {
        emp.is_active = false;
        emp.updated_at = nowIso;
        toUpdate.push({ id: emp.id, updates: { is_active: false } });
      }
    }
  }

  result.sort((a, b) => a.kode_karyawan.localeCompare(b.kode_karyawan, "id"));
  return { merged: result, toInsert, toUpdate };
}

function normalizePayrollRow(raw: any): FinancePayrollEntry {
  return {
    id: String(raw.id),
    employee_id: String(raw.employee_id),
    kode_karyawan: String(raw.kode_karyawan || ""),
    nama_karyawan: String(raw.nama_karyawan || ""),
    posisi: String(raw.posisi || "Staf"),
    periode_bulan: String(raw.periode_bulan || ""),
    gaji_pokok: Number(raw.gaji_pokok) || 0,
    jam_lembur: Number(raw.jam_lembur) || 0,
    tarif_lembur_per_jam: Number(raw.tarif_lembur_per_jam) || 0,
    total_lembur: Number(raw.total_lembur) || 0,
    tunjangan_bonus: Number(raw.tunjangan_bonus) || 0,
    hari_izin: Number(raw.hari_izin) || 0,
    tarif_potongan_izin: Number(raw.tarif_potongan_izin) || 0,
    total_potongan_izin: Number(raw.total_potongan_izin) || 0,
    hari_mangkir: Number(raw.hari_mangkir) || 0,
    tarif_potongan_mangkir: Number(raw.tarif_potongan_mangkir) || 0,
    total_potongan_mangkir: Number(raw.total_potongan_mangkir) || 0,
    potongan_lainnya: Number(raw.potongan_lainnya) || 0,
    total_penerimaan: Number(raw.total_penerimaan) || 0,
    total_potongan: Number(raw.total_potongan) || 0,
    total_gaji_bersih: Number(raw.total_gaji_bersih) || 0,
    metode_pembayaran: String(raw.metode_pembayaran || "Transfer Bank"),
    info_rekening: raw.info_rekening || null,
    status: (raw.status || "Draft") as PayrollStatus,
    tanggal_bayar: raw.tanggal_bayar || null,
    import_scenario: (raw.import_scenario || "manual") as PayrollImportScenario,
    expense_id: raw.expense_id || null,
    catatan: raw.catatan || null,
    has_discrepancy: Boolean(raw.has_discrepancy),
    discrepancy_note: raw.discrepancy_note || null,
    created_by: raw.created_by || null,
    created_at: raw.created_at || new Date().toISOString(),
    updated_at: raw.updated_at || new Date().toISOString(),
  };
}

export const payrollService = {
  // ─── Master Karyawan (Auto-Sync dari Akun Staf + Non-Akun) ───
  async syncStaffAccounts(): Promise<FinanceEmployee[]> {
    let baseEmployees = getLocal<FinanceEmployee[]>(STORAGE_KEYS.EMPLOYEES, []).map(normalizeEmployeeRow);

    try {
      const empRows = await runSupabaseQuery(async () =>
        supabase
          .from("finance_employees" as any)
          .select("*")
          .order("kode_karyawan", { ascending: true })
      );
      if (empRows && empRows.length > 0) {
        baseEmployees = (empRows as any[]).map(normalizeEmployeeRow);
      }
    } catch {
      // fall back to local cache
    }

    try {
      const [profilesRes, rolesRes] = await Promise.all([
        supabase.from("profiles").select("id, full_name, email, is_approved, requested_role"),
        supabase.from("user_roles").select("user_id, role"),
      ]);

      const profilesData = profilesRes?.data as any[] | null;
      const rolesData = rolesRes?.data as any[] | null;

      if (profilesData && profilesData.length > 0) {
        const roleByUserId = new Map<string, string>();
        for (const r of rolesData || []) {
          roleByUserId.set(r.user_id, String(r.role));
        }

        const staffSnapshots: StaffAccountSnapshot[] = profilesData.map((p) => ({
          id: p.id,
          full_name: p.full_name || p.email || "Staf ZONTRA",
          email: p.email || "",
          role: roleByUserId.get(p.id) || String(p.requested_role || "pending"),
          is_approved: Boolean(p.is_approved),
        }));

        const { merged, toInsert, toUpdate } = mergeStaffAccountsWithEmployees(
          staffSnapshots,
          baseEmployees
        );

        if (toInsert.length > 0) {
          try {
            const { data: insertedRows, error } = await supabase
              .from("finance_employees" as any)
              .upsert(
                toInsert.map((item) => ({
                  ...item,
                  updated_at: new Date().toISOString(),
                })),
                { onConflict: "user_id" }
              )
              .select();
            if (!error && insertedRows && insertedRows.length > 0) {
              const insertedNormalized = (insertedRows as any[]).map(normalizeEmployeeRow);
              const insertedByUser = new Map(
                insertedNormalized.map((r) => [r.user_id || r.kode_karyawan, r])
              );
              for (let i = 0; i < merged.length; i++) {
                const key = merged[i].user_id || merged[i].kode_karyawan;
                if (insertedByUser.has(key)) {
                  merged[i] = insertedByUser.get(key)!;
                }
              }
            }
          } catch {
            // graceful local fallback
          }
        }

        for (const upd of toUpdate) {
          try {
            await supabase
              .from("finance_employees" as any)
              .update({ ...upd.updates, updated_at: new Date().toISOString() })
              .eq("id", upd.id);
          } catch {
            // graceful local fallback
          }
        }

        setLocal(STORAGE_KEYS.EMPLOYEES, merged);
        return merged;
      }
    } catch {
      // profiles/user_roles unavailable in offline/mock environment -> return baseEmployees
    }

    setLocal(STORAGE_KEYS.EMPLOYEES, baseEmployees);
    return baseEmployees;
  },

  async getEmployees(): Promise<FinanceEmployee[]> {
    return this.syncStaffAccounts();
  },

  async createEmployee(
    payload: Omit<EmployeeCreatePayload, "kode_karyawan"> & { kode_karyawan?: string }
  ): Promise<FinanceEmployee> {
    const existing = await this.getEmployees();
    const kode = (payload.kode_karyawan || "").trim() || generateNextEmployeeCode(existing);
    if (existing.some((e) => e.kode_karyawan.toLowerCase() === kode.toLowerCase())) {
      throw new Error(`Kode karyawan "${kode}" sudah digunakan. Gunakan kode unik lain.`);
    }

    const now = new Date().toISOString();
    const insertRow = {
      user_id: payload.user_id || null,
      kode_karyawan: kode,
      nama: payload.nama.trim(),
      email: payload.email ? payload.email.trim() : null,
      posisi: payload.posisi.trim() || "Staf",
      gaji_pokok: Math.max(0, Number(payload.gaji_pokok) || 0),
      tarif_lembur_per_jam: Math.max(0, Number(payload.tarif_lembur_per_jam) || 0),
      potongan_izin_per_hari: Math.max(0, Number(payload.potongan_izin_per_hari) || 0),
      potongan_mangkir_per_hari: Math.max(0, Number(payload.potongan_mangkir_per_hari) || 0),
      metode_pembayaran: payload.metode_pembayaran || "Transfer Bank",
      info_rekening: payload.info_rekening ? payload.info_rekening.trim() : null,
      ikut_penggajian: payload.ikut_penggajian !== false,
      salary_configured:
        payload.salary_configured !== undefined
          ? payload.salary_configured
          : isEmployeeSalaryConfigured(payload as any),
      is_active: payload.is_active !== false,
      updated_at: now,
    };

    try {
      const { data, error } = await supabase
        .from("finance_employees" as any)
        .insert([insertRow])
        .select()
        .single();
      if (error) throw error;
      const created = normalizeEmployeeRow(data);
      setLocal(STORAGE_KEYS.EMPLOYEES, [created, ...existing.filter((e) => e.id !== created.id)]);
      return created;
    } catch (err: any) {
      if (err?.code === "42501" || /permission|policy/i.test(err?.message || "")) {
        throw new Error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan mengelola karyawan.");
      }
      if (err?.code === "23505") {
        throw new Error(`Kode karyawan "${kode}" sudah terdaftar.`);
      }
      const created: FinanceEmployee = normalizeEmployeeRow({
        ...insertRow,
        id: `emp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        created_at: now,
      });
      setLocal(STORAGE_KEYS.EMPLOYEES, [created, ...existing]);
      return created;
    }
  },

  async updateEmployee(
    id: string,
    updates: Partial<EmployeeCreatePayload>
  ): Promise<FinanceEmployee> {
    const existing = await this.getEmployees();
    const target = existing.find((e) => e.id === id);
    if (!target) throw new Error("Data karyawan tidak ditemukan.");

    if (
      updates.kode_karyawan &&
      existing.some(
        (e) =>
          e.id !== id &&
          e.kode_karyawan.toLowerCase() === updates.kode_karyawan!.trim().toLowerCase()
      )
    ) {
      throw new Error(`Kode karyawan "${updates.kode_karyawan}" sudah digunakan karyawan lain.`);
    }

    const now = new Date().toISOString();
    const cleanUpdates: Record<string, any> = {
      ...updates,
      updated_at: now,
    };
    if (
      updates.gaji_pokok !== undefined ||
      updates.tarif_lembur_per_jam !== undefined ||
      updates.potongan_izin_per_hari !== undefined ||
      updates.potongan_mangkir_per_hari !== undefined
    ) {
      if (updates.salary_configured === undefined) {
        cleanUpdates.salary_configured = true;
      }
    }
    if (updates.kode_karyawan !== undefined) cleanUpdates.kode_karyawan = updates.kode_karyawan.trim();
    if (updates.nama !== undefined) cleanUpdates.nama = updates.nama.trim();
    if (updates.posisi !== undefined) cleanUpdates.posisi = updates.posisi.trim();

    try {
      const { data, error } = await supabase
        .from("finance_employees" as any)
        .update(cleanUpdates)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      const updated = normalizeEmployeeRow(data);
      setLocal(
        STORAGE_KEYS.EMPLOYEES,
        existing.map((e) => (e.id === id ? updated : e))
      );
      return updated;
    } catch (err: any) {
      if (err?.code === "42501" || /permission|policy/i.test(err?.message || "")) {
        throw new Error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan mengubah data karyawan.");
      }
      const updated = normalizeEmployeeRow({ ...target, ...cleanUpdates });
      setLocal(
        STORAGE_KEYS.EMPLOYEES,
        existing.map((e) => (e.id === id ? updated : e))
      );
      return updated;
    }
  },

  async deleteEmployee(id: string): Promise<void> {
    const payrolls = await this.getPayrollEntries();
    if (payrolls.some((p) => p.employee_id === id)) {
      throw new Error(
        "Karyawan sudah memiliki riwayat penggajian. Nonaktifkan status karyawan agar historis slip gaji tetap utuh."
      );
    }
    try {
      const { error } = await supabase
        .from("finance_employees" as any)
        .delete()
        .eq("id", id);
      if (error) throw error;
    } catch (err: any) {
      if (err?.code === "23503") {
        throw new Error(
          "Karyawan sudah memiliki riwayat penggajian di database. Nonaktifkan status karyawan saja."
        );
      }
      if (err?.code === "42501") {
        throw new Error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan menghapus karyawan.");
      }
    }
    const local = getLocal<FinanceEmployee[]>(STORAGE_KEYS.EMPLOYEES, []);
    setLocal(
      STORAGE_KEYS.EMPLOYEES,
      local.filter((e) => e.id !== id)
    );
  },

  // ─── Penggajian Bulanan ───
  async getPayrollEntries(periodeBulan?: string): Promise<FinancePayrollEntry[]> {
    try {
      const data = await runSupabaseQuery(async () => {
        let query = supabase
          .from("finance_payroll_entries" as any)
          .select("*")
          .order("periode_bulan", { ascending: false })
          .order("nama_karyawan", { ascending: true });
        if (periodeBulan) {
          query = query.eq("periode_bulan", periodeBulan);
        }
        return query;
      });
      if (data && data.length > 0) {
        const normalized = (data as any[]).map(normalizePayrollRow);
        if (!periodeBulan) {
          setLocal(STORAGE_KEYS.PAYROLL_ENTRIES, normalized);
        } else {
          const prevAll = getLocal<FinancePayrollEntry[]>(STORAGE_KEYS.PAYROLL_ENTRIES, []);
          const otherMonths = prevAll.filter((p) => p.periode_bulan !== periodeBulan);
          setLocal(STORAGE_KEYS.PAYROLL_ENTRIES, [...normalized, ...otherMonths]);
        }
        return normalized;
      }
      const cached = getLocal<FinancePayrollEntry[]>(STORAGE_KEYS.PAYROLL_ENTRIES, []);
      return periodeBulan ? cached.filter((p) => p.periode_bulan === periodeBulan) : cached;
    } catch {
      const cached = getLocal<FinancePayrollEntry[]>(STORAGE_KEYS.PAYROLL_ENTRIES, []);
      return periodeBulan ? cached.filter((p) => p.periode_bulan === periodeBulan) : cached;
    }
  },

  async syncMonthlyPayrollToExpense(periodeBulan: string): Promise<FinanceExpense | null> {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodeBulan)) return null;

    const monthEntries = await this.getPayrollEntries(periodeBulan);
    const eligible = monthEntries.filter(
      (entry) => entry.status === "Final" || entry.status === "Dibayar"
    );

    const totalGajiBulan = eligible.reduce(
      (sum, entry) => sum + (Number(entry.total_gaji_bersih) || 0),
      0
    );
    const sourceRefKey = `payroll-${periodeBulan}`;

    const allExpenses = await expenseService.getExpenses();
    const existingSynced = allExpenses.filter(
      (e) =>
        e.source_ref_key === sourceRefKey ||
        (e.source_type === "payroll_sync" && String(e.date || "").slice(0, 7) === periodeBulan)
    );

    if (eligible.length === 0 || totalGajiBulan <= 0) {
      for (const obsolete of existingSynced) {
        await expenseService.deleteExpense(obsolete.id);
      }
      return null;
    }

    const paidDatesInMonth = eligible
      .map((e) => e.tanggal_bayar)
      .filter((d): d is string => Boolean(d) && String(d).startsWith(periodeBulan))
      .sort();
    const syncDate =
      paidDatesInMonth.length > 0
        ? paidDatesInMonth[paidDatesInMonth.length - 1]
        : resolveMonthEndDate(periodeBulan);

    const paidCount = eligible.filter((e) => e.status === "Dibayar").length;
    const finalCount = eligible.filter((e) => e.status === "Final").length;
    const syncTitle = `Gaji Karyawan Periode ${periodeBulan} (${eligible.length} Staf)`;
    const syncNotes = `Sinkron otomatis dari modul Kelola Gaji & Karyawan • Periode ${periodeBulan} • Dibayar: ${paidCount}, Final: ${finalCount} • Total Take Home Pay: Rp ${totalGajiBulan.toLocaleString("id-ID")}`;

    if (existingSynced.length > 0) {
      const [primary, ...duplicates] = existingSynced;
      for (const dup of duplicates) {
        await expenseService.deleteExpense(dup.id);
      }
      const updated = await expenseService.updateExpense(primary.id, {
        date: syncDate,
        title: syncTitle,
        category: "Gaji Karyawan",
        amount: totalGajiBulan,
        notes: syncNotes,
        source_type: "payroll_sync",
        source_ref_key: sourceRefKey,
      });
      return updated;
    }

    return await expenseService.createExpense({
      date: syncDate,
      title: syncTitle,
      category: "Gaji Karyawan",
      amount: totalGajiBulan,
      notes: syncNotes,
      source_type: "payroll_sync",
      source_ref_key: sourceRefKey,
    });
  },

  async upsertPayrollEntries(
    items: PayrollUpsertInput[],
    conflictMode: "skip" | "overwrite" = "overwrite"
  ): Promise<PayrollSyncResult> {
    if (!items.length) {
      return {
        syncedPeriods: [],
        insertedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        savedEntries: [],
      };
    }

    const existingAll = await this.getPayrollEntries();
    const existingByKey = new Map<string, FinancePayrollEntry>();
    for (const row of existingAll) {
      existingByKey.set(`${row.employee_id}::${row.periode_bulan}`, row);
    }

    const now = new Date().toISOString();
    const toInsert: any[] = [];
    const toUpdate: Array<{ id: string; payload: any }> = [];
    let skippedCount = 0;
    const affectedPeriods = new Set<string>();

    // Deduplicate within the incoming batch itself (last occurrence wins cleanly)
    const batchMap = new Map<string, PayrollUpsertInput>();
    for (const item of items) {
      batchMap.set(`${item.employee_id}::${item.periode_bulan}`, item);
    }

    for (const [key, item] of batchMap.entries()) {
      const existing = existingByKey.get(key);
      const dbRow = {
        employee_id: item.employee_id,
        kode_karyawan: item.kode_karyawan,
        nama_karyawan: item.nama_karyawan,
        posisi: item.posisi,
        periode_bulan: item.periode_bulan,
        gaji_pokok: Math.max(0, Number(item.gaji_pokok) || 0),
        jam_lembur: Math.max(0, Number(item.jam_lembur) || 0),
        tarif_lembur_per_jam: Math.max(0, Number(item.tarif_lembur_per_jam) || 0),
        total_lembur: Math.max(0, Number(item.total_lembur) || 0),
        tunjangan_bonus: Math.max(0, Number(item.tunjangan_bonus) || 0),
        hari_izin: Math.max(0, Number(item.hari_izin) || 0),
        tarif_potongan_izin: Math.max(0, Number(item.tarif_potongan_izin) || 0),
        total_potongan_izin: Math.max(0, Number(item.total_potongan_izin) || 0),
        hari_mangkir: Math.max(0, Number(item.hari_mangkir) || 0),
        tarif_potongan_mangkir: Math.max(0, Number(item.tarif_potongan_mangkir) || 0),
        total_potongan_mangkir: Math.max(0, Number(item.total_potongan_mangkir) || 0),
        potongan_lainnya: Math.max(0, Number(item.potongan_lainnya) || 0),
        total_penerimaan: Math.max(0, Number(item.total_penerimaan) || 0),
        total_potongan: Math.max(0, Number(item.total_potongan) || 0),
        total_gaji_bersih: Math.max(0, Number(item.total_gaji_bersih) || 0),
        metode_pembayaran: item.metode_pembayaran || "Transfer Bank",
        info_rekening: item.info_rekening || null,
        status: item.status || "Draft",
        tanggal_bayar: item.tanggal_bayar || null,
        import_scenario: item.import_scenario || "manual",
        catatan: item.catatan || null,
        has_discrepancy: Boolean(item.has_discrepancy),
        discrepancy_note: item.discrepancy_note || null,
        updated_at: now,
      };

      if (existing) {
        if (conflictMode === "skip") {
          skippedCount += 1;
          continue;
        }
        toUpdate.push({ id: existing.id, payload: dbRow });
        affectedPeriods.add(item.periode_bulan);
      } else {
        toInsert.push(dbRow);
        affectedPeriods.add(item.periode_bulan);
      }
    }

    const savedEntries: FinancePayrollEntry[] = [];
    let currentLocal = [...existingAll];

    if (toInsert.length > 0) {
      try {
        const { data, error } = await supabase
          .from("finance_payroll_entries" as any)
          .upsert(toInsert, { onConflict: "employee_id,periode_bulan" })
          .select();
        if (error) throw error;
        const rows = ((data || []) as any[]).map(normalizePayrollRow);
        savedEntries.push(...rows);
        const savedKeys = new Set(rows.map((r) => `${r.employee_id}::${r.periode_bulan}`));
        currentLocal = [
          ...rows,
          ...currentLocal.filter((r) => !savedKeys.has(`${r.employee_id}::${r.periode_bulan}`)),
        ];
      } catch (err: any) {
        if (err?.code === "42501") {
          throw new Error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan menyimpan data penggajian.");
        }
        const fallbackRows = toInsert.map((row, idx) =>
          normalizePayrollRow({
            ...row,
            id: `pay-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
            created_at: now,
          })
        );
        savedEntries.push(...fallbackRows);
        currentLocal = [...fallbackRows, ...currentLocal];
      }
    }

    for (const upd of toUpdate) {
      try {
        const { data, error } = await supabase
          .from("finance_payroll_entries" as any)
          .update(upd.payload)
          .eq("id", upd.id)
          .select()
          .single();
        if (error) throw error;
        const updated = normalizePayrollRow(data);
        savedEntries.push(updated);
        currentLocal = currentLocal.map((r) => (r.id === upd.id ? updated : r));
      } catch (err: any) {
        if (err?.code === "42501") {
          throw new Error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan memperbarui data penggajian.");
        }
        const prev = currentLocal.find((r) => r.id === upd.id);
        const updated = normalizePayrollRow({ ...prev, ...upd.payload, id: upd.id });
        savedEntries.push(updated);
        currentLocal = currentLocal.map((r) => (r.id === upd.id ? updated : r));
      }
    }

    setLocal(STORAGE_KEYS.PAYROLL_ENTRIES, currentLocal);

    const syncedPeriods: string[] = [];
    for (const period of affectedPeriods) {
      await this.syncMonthlyPayrollToExpense(period);
      syncedPeriods.push(period);
    }

    return {
      syncedPeriods,
      insertedCount: toInsert.length,
      updatedCount: toUpdate.length,
      skippedCount,
      savedEntries,
    };
  },

  async updatePayrollEntry(
    id: string,
    updates: Partial<PayrollUpsertInput>
  ): Promise<FinancePayrollEntry> {
    const all = await this.getPayrollEntries();
    const target = all.find((p) => p.id === id);
    if (!target) throw new Error("Data penggajian tidak ditemukan.");

    const now = new Date().toISOString();
    const merged: Record<string, any> = {
      ...updates,
      updated_at: now,
    };

    try {
      const { data, error } = await supabase
        .from("finance_payroll_entries" as any)
        .update(merged)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      const updated = normalizePayrollRow(data);
      setLocal(
        STORAGE_KEYS.PAYROLL_ENTRIES,
        all.map((p) => (p.id === id ? updated : p))
      );
      await this.syncMonthlyPayrollToExpense(updated.periode_bulan);
      return updated;
    } catch (err: any) {
      if (err?.code === "42501") {
        throw new Error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan mengubah status gaji.");
      }
      const updated = normalizePayrollRow({ ...target, ...merged });
      setLocal(
        STORAGE_KEYS.PAYROLL_ENTRIES,
        all.map((p) => (p.id === id ? updated : p))
      );
      await this.syncMonthlyPayrollToExpense(updated.periode_bulan);
      return updated;
    }
  },

  async deletePayrollEntry(id: string): Promise<void> {
    const all = await this.getPayrollEntries();
    const target = all.find((p) => p.id === id);
    try {
      const { error } = await supabase
        .from("finance_payroll_entries" as any)
        .delete()
        .eq("id", id);
      if (error) throw error;
    } catch (err: any) {
      if (err?.code === "42501") {
        throw new Error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan menghapus data penggajian.");
      }
    }
    setLocal(
      STORAGE_KEYS.PAYROLL_ENTRIES,
      all.filter((p) => p.id !== id)
    );
    if (target?.periode_bulan) {
      await this.syncMonthlyPayrollToExpense(target.periode_bulan);
    }
  },
};
