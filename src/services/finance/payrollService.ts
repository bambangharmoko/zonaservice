import { supabase } from "@/integrations/supabase/client";
import { runSupabaseQuery } from "@/lib/resilientFetch";
import {
  isEmployeeSalaryConfigured,
  mapStaffRoleToPosition,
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

export function formatPayrollCloudError(err: any, fallbackMsg: string): Error {
  const code = String(err?.code || "");
  const msg = String(err?.message || "");
  if (code === "42501" || /permission|policy|row-level security/i.test(msg)) {
    return new Error(
      "Akses ditolak (RLS): Pastikan Anda login dengan akun Owner atau Finance yang terverifikasi."
    );
  }
  if (code === "42P01" || /relation .* does not exist|PGRST205/i.test(msg)) {
    return new Error(
      "Tabel penggajian belum tersedia di Supabase Cloud. Jalankan migrasi SQL penggajian terbaru di Supabase SQL Editor."
    );
  }
  if (code === "42703" || /column .* does not exist/i.test(msg)) {
    return new Error(
      "Skema kolom penggajian di Supabase belum lengkap. Jalankan file migrasi SQL 20261220120000_payroll_cloud_sync_and_rpc.sql."
    );
  }
  if (code === "23505") {
    return new Error("Data duplikat terdeteksi di database cloud Supabase.");
  }
  if (code === "22P02") {
    return new Error(
      "Referensi ID tidak valid untuk database Supabase. Muat ulang halaman agar data tersinkron dengan cloud."
    );
  }
  if (err instanceof Error && msg) {
    return new Error(`${fallbackMsg}: ${msg}`);
  }
  return new Error(fallbackMsg);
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

export interface StaffAccountSnapshot {
  id: string;
  full_name: string;
  email: string;
  role: string;
  is_approved: boolean;
}

const ELIGIBLE_STAFF_ROLES = new Set(["owner", "admin", "finance", "technician"]);

/**
 * Pure merge helper used when client-side sync runs (plus unit tested).
 * Never invents persistent fake IDs for cloud storage — inserts carry no `id`
 * and updates target existing `id` rows.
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
      toInsert.push(newRec);
      result.push(
        normalizeEmployeeRow({
          ...newRec,
          id: `pending-${acc.id}`,
          created_at: nowIso,
          updated_at: nowIso,
        })
      );
    }
  }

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

export const payrollService = {
  // ─── Master Karyawan (100% Supabase Cloud-Authoritative) ───
  async syncStaffAccounts(): Promise<FinanceEmployee[]> {
    // 1. Primary path: authoritative SECURITY DEFINER Postgres RPC (works cleanly for both Owner & Finance)
    try {
      const { data: rpcRows, error: rpcError } = await supabase.rpc(
        "sync_and_list_finance_employees" as any
      );
      if (!rpcError && Array.isArray(rpcRows)) {
        return rpcRows.map(normalizeEmployeeRow);
      }
      if (
        rpcError &&
        rpcError.code !== "42883" &&
        rpcError.code !== "PGRST202" &&
        !/does not exist/i.test(rpcError.message || "")
      ) {
        throw formatPayrollCloudError(
          rpcError,
          "Gagal menyinkronkan Master Karyawan dengan Supabase"
        );
      }
    } catch (err: any) {
      if (
        err instanceof Error &&
        err.message &&
        !err.message.includes("PGRST202") &&
        !err.message.includes("does not exist")
      ) {
        throw err;
      }
    }

    // 2. Fallback path if RPC is not yet deployed: query finance_employees directly from Supabase
    const baseData = await runSupabaseQuery(async () =>
      supabase
        .from("finance_employees" as any)
        .select("*")
        .order("kode_karyawan", { ascending: true })
    ).catch((err) => {
      throw formatPayrollCloudError(err, "Gagal membaca Master Karyawan dari Supabase");
    });

    const baseEmployees = ((baseData || []) as any[]).map(normalizeEmployeeRow);

    // Best-effort client sync for Owner (when profiles/user_roles SELECT is permitted)
    try {
      const [profilesRes, rolesRes] = await Promise.all([
        supabase.from("profiles").select("id, full_name, email, is_approved, requested_role"),
        supabase.from("user_roles").select("user_id, role"),
      ]);

      const profilesData = profilesRes?.data as any[] | null;
      const rolesData = rolesRes?.data as any[] | null;

      if (profilesData && profilesData.length > 0 && rolesData && rolesData.length > 0) {
        const roleByUserId = new Map<string, string>();
        for (const r of rolesData) {
          roleByUserId.set(r.user_id, String(r.role));
        }

        const staffSnapshots: StaffAccountSnapshot[] = profilesData.map((p) => ({
          id: p.id,
          full_name: p.full_name || p.email || "Staf ZONTRA",
          email: p.email || "",
          role: roleByUserId.get(p.id) || String(p.requested_role || "pending"),
          is_approved: Boolean(p.is_approved),
        }));

        const { toInsert, toUpdate } = mergeStaffAccountsWithEmployees(
          staffSnapshots,
          baseEmployees
        );

        if (toInsert.length > 0) {
          const { error: upsertErr } = await supabase
            .from("finance_employees" as any)
            .upsert(
              toInsert.map((item) => ({
                ...item,
                updated_at: new Date().toISOString(),
              })),
              { onConflict: "user_id" }
            );
          if (upsertErr) {
            throw formatPayrollCloudError(
              upsertErr,
              "Gagal menyimpan sinkronisasi akun karyawan ke Supabase"
            );
          }
        }

        for (const upd of toUpdate) {
          const { error: updErr } = await supabase
            .from("finance_employees" as any)
            .update({ ...upd.updates, updated_at: new Date().toISOString() })
            .eq("id", upd.id);
          if (updErr) {
            throw formatPayrollCloudError(
              updErr,
              "Gagal memperbarui sinkronisasi akun karyawan di Supabase"
            );
          }
        }

        if (toInsert.length > 0 || toUpdate.length > 0) {
          const refreshed = await runSupabaseQuery(async () =>
            supabase
              .from("finance_employees" as any)
              .select("*")
              .order("kode_karyawan", { ascending: true })
          );
          return ((refreshed || []) as any[]).map(normalizeEmployeeRow);
        }
      }
    } catch (err: any) {
      // Ignore only if RLS restricts Finance from reading raw profiles/user_roles; rethrow real write errors
      if (err instanceof Error && err.message.startsWith("Gagal")) {
        throw err;
      }
    }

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

    const { data, error } = await supabase
      .from("finance_employees" as any)
      .insert([insertRow])
      .select()
      .single();

    if (error) {
      throw formatPayrollCloudError(error, "Gagal menambahkan karyawan ke Supabase");
    }
    if (!data) {
      throw new Error("Server Supabase tidak mengembalikan data karyawan baru.");
    }

    return normalizeEmployeeRow(data);
  },

  async updateEmployee(
    id: string,
    updates: Partial<EmployeeCreatePayload>
  ): Promise<FinanceEmployee> {
    const existing = await this.getEmployees();
    const target = existing.find((e) => e.id === id);
    if (!target) {
      throw new Error("Data karyawan tidak ditemukan di database cloud.");
    }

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

    const { data, error } = await supabase
      .from("finance_employees" as any)
      .update(cleanUpdates)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      throw formatPayrollCloudError(error, "Gagal menyimpan perubahan gaji/karyawan ke Supabase");
    }
    if (!data) {
      throw new Error("Pembaruan tidak tersimpan (data karyawan tidak ditemukan atau diblokir RLS).");
    }

    return normalizeEmployeeRow(data);
  },

  async deleteEmployee(id: string): Promise<void> {
    const payrolls = await this.getPayrollEntries();
    if (payrolls.some((p) => p.employee_id === id)) {
      throw new Error(
        "Karyawan sudah memiliki riwayat penggajian. Nonaktifkan status karyawan agar historis slip gaji tetap utuh."
      );
    }

    const { error } = await supabase
      .from("finance_employees" as any)
      .delete()
      .eq("id", id);

    if (error) {
      if (error.code === "23503") {
        throw new Error(
          "Karyawan sudah memiliki riwayat penggajian di database. Nonaktifkan status karyawan saja."
        );
      }
      throw formatPayrollCloudError(error, "Gagal menghapus karyawan dari Supabase");
    }
  },

  // ─── Penggajian Bulanan (100% Supabase Cloud-Authoritative) ───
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
      return ((data || []) as any[]).map(normalizePayrollRow);
    } catch (err: any) {
      throw formatPayrollCloudError(err, "Gagal membaca data penggajian dari Supabase");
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

    let syncedExpense: FinanceExpense;
    if (existingSynced.length > 0) {
      const [primary, ...duplicates] = existingSynced;
      for (const dup of duplicates) {
        await expenseService.deleteExpense(dup.id);
      }
      syncedExpense = await expenseService.updateExpense(primary.id, {
        date: syncDate,
        title: syncTitle,
        category: "Gaji Karyawan",
        amount: totalGajiBulan,
        notes: syncNotes,
        source_type: "payroll_sync",
        source_ref_key: sourceRefKey,
      });
    } else {
      syncedExpense = await expenseService.createExpense({
        date: syncDate,
        title: syncTitle,
        category: "Gaji Karyawan",
        amount: totalGajiBulan,
        notes: syncNotes,
        source_type: "payroll_sync",
        source_ref_key: sourceRefKey,
      });
    }

    // Stamp expense_id reference on synced payroll rows in cloud DB
    if (syncedExpense?.id) {
      const idsToLink = eligible
        .filter((e) => e.expense_id !== syncedExpense.id)
        .map((e) => e.id);
      if (idsToLink.length > 0) {
        await supabase
          .from("finance_payroll_entries" as any)
          .update({ expense_id: syncedExpense.id, updated_at: new Date().toISOString() })
          .in("id", idsToLink)
          .then(() => undefined, () => undefined);
      }
    }

    return syncedExpense;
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

    if (toInsert.length > 0) {
      const { data, error } = await supabase
        .from("finance_payroll_entries" as any)
        .upsert(toInsert, { onConflict: "employee_id,periode_bulan" })
        .select();

      if (error) {
        throw formatPayrollCloudError(error, "Gagal menyimpan data penggajian ke Supabase");
      }
      if (!data || data.length === 0) {
        throw new Error(
          "Server Supabase tidak mengembalikan konfirmasi data penggajian yang tersimpan."
        );
      }
      savedEntries.push(...((data as any[]).map(normalizePayrollRow)));
    }

    for (const upd of toUpdate) {
      const { data, error } = await supabase
        .from("finance_payroll_entries" as any)
        .update(upd.payload)
        .eq("id", upd.id)
        .select()
        .single();

      if (error) {
        throw formatPayrollCloudError(error, "Gagal memperbarui data penggajian di Supabase");
      }
      if (!data) {
        throw new Error("Gagal memperbarui data penggajian: entri tidak ditemukan di cloud.");
      }
      savedEntries.push(normalizePayrollRow(data));
    }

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
    const now = new Date().toISOString();
    const merged: Record<string, any> = {
      ...updates,
      updated_at: now,
    };

    const { data, error } = await supabase
      .from("finance_payroll_entries" as any)
      .update(merged)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      throw formatPayrollCloudError(error, "Gagal memperbarui status/nominal gaji di Supabase");
    }
    if (!data) {
      throw new Error("Data penggajian tidak ditemukan di database cloud.");
    }

    const updated = normalizePayrollRow(data);
    await this.syncMonthlyPayrollToExpense(updated.periode_bulan);
    return updated;
  },

  async deletePayrollEntry(id: string): Promise<void> {
    const all = await this.getPayrollEntries();
    const target = all.find((p) => p.id === id);

    const { error } = await supabase
      .from("finance_payroll_entries" as any)
      .delete()
      .eq("id", id);

    if (error) {
      throw formatPayrollCloudError(error, "Gagal menghapus data penggajian dari Supabase");
    }

    if (target?.periode_bulan) {
      await this.syncMonthlyPayrollToExpense(target.periode_bulan);
    }
  },
};
