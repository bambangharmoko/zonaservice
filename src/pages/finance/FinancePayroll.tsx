import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { useRealtimeSync } from "@/contexts/RealtimeProvider";
import {
  DEFAULT_FINANCE_SETTINGS,
  EXPENSE_PAYMENT_METHODS,
  FinanceEmployee,
  FinanceExpense,
  FinancePayrollEntry,
  FinanceSettings,
  financeService,
  isEmployeeSalaryConfigured,
  PAYROLL_POSITIONS,
  PayrollStatus,
} from "@/services/financeService";
import { Switch } from "@/components/ui/switch";
import { computePayrollEntryAmounts, generateNextEmployeeCode } from "@/services/finance/payrollService";
import {
  downloadRawPayrollTemplate,
  downloadSummaryPayrollTemplate,
  exportEmployeesToExcel,
  parseAndValidateRawPayrollExcel,
  parseAndValidateSummaryPayrollExcel,
  type PayrollExcelParseResult,
} from "@/lib/payrollExcel";
import { PayslipPrintSection } from "@/components/finance/PayslipPrintSection";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

const formatRp = (n: number) => `Rp ${Math.round(Number(n) || 0).toLocaleString("id-ID")}`;

function currentYearMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export default function FinancePayroll() {
  const [employees, setEmployees] = useState<FinanceEmployee[]>([]);
  const [entries, setEntries] = useState<FinancePayrollEntry[]>([]);
  const [expenses, setExpenses] = useState<FinanceExpense[]>([]);
  const [settings, setSettings] = useState<FinanceSettings>(DEFAULT_FINANCE_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"karyawan" | "penggajian" | "slip">("penggajian");

  // ─── Employee Tab States ───
  const [empSearch, setEmpSearch] = useState("");
  const [empPosFilter, setEmpPosFilter] = useState("ALL");
  const [empStatusFilter, setEmpStatusFilter] = useState<"all" | "active" | "inactive">("active");
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<FinanceEmployee | null>(null);
  const [empSaving, setEmpSaving] = useState(false);
  const [empForm, setEmpForm] = useState({
    kode_karyawan: "",
    nama: "",
    posisi: "Teknisi",
    gaji_pokok: "",
    tarif_lembur_per_jam: "",
    potongan_izin_per_hari: "",
    potongan_mangkir_per_hari: "",
    metode_pembayaran: "Transfer Bank",
    info_rekening: "",
    ikut_penggajian: true,
    is_active: true,
  });

  // ─── Monthly Payroll Tab States ───
  const [selectedMonth, setSelectedMonth] = useState<string>(currentYearMonth());
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [paySearch, setPaySearch] = useState("");
  const [payPosFilter, setPayPosFilter] = useState("ALL");
  const [payStatusFilter, setPayStatusFilter] = useState<"ALL" | PayrollStatus>("ALL");

  // Manual Payroll Modal
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [editingPayroll, setEditingPayroll] = useState<FinancePayrollEntry | null>(null);
  const [paySaving, setPaySaving] = useState(false);
  const [payForm, setPayForm] = useState({
    employee_id: "",
    periode_bulan: currentYearMonth(),
    gaji_pokok: "0",
    jam_lembur: "0",
    tunjangan_bonus: "0",
    hari_izin: "0",
    hari_mangkir: "0",
    potongan_lainnya: "0",
    status: "Final" as PayrollStatus,
    tanggal_bayar: new Date().toISOString().slice(0, 10),
    catatan: "",
  });

  // Excel Dual-Scenario Import States
  const rawFileRef = useRef<HTMLInputElement>(null);
  const summaryFileRef = useRef<HTMLInputElement>(null);
  const [importScenario, setImportScenario] = useState<"data_mentah" | "rekap_jadi">("data_mentah");
  const [importParseResult, setImportParseResult] = useState<PayrollExcelParseResult | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [conflictMode, setConflictMode] = useState<"skip" | "overwrite">("overwrite");
  const [importTargetStatus, setImportTargetStatus] = useState<PayrollStatus>("Final");
  const [importingExcel, setImportingExcel] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [empData, payData, expData, setData] = await Promise.all([
        financeService.getEmployees(),
        financeService.getPayrollEntries(),
        financeService.getExpenses(),
        financeService.getFinanceSettings(),
      ]);
      setEmployees(empData);
      setEntries(payData);
      setExpenses(expData);
      setSettings(setData || DEFAULT_FINANCE_SETTINGS);
      setCloudError(null);
    } catch (err: any) {
      const msg = err?.message || "Gagal memuat data gaji dari database cloud Supabase.";
      setCloudError(msg);
      if (!silent) {
        toast.error(msg);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  useEffect(() => {
    const handleFocusRefresh = () => {
      void loadData(true);
    };
    const handleVisibilityRefresh = () => {
      if (!document.hidden) {
        void loadData(true);
      }
    };
    window.addEventListener("focus", handleFocusRefresh);
    document.addEventListener("visibilitychange", handleVisibilityRefresh);
    return () => {
      window.removeEventListener("focus", handleFocusRefresh);
      document.removeEventListener("visibilitychange", handleVisibilityRefresh);
    };
  }, [loadData]);

  useRealtimeSync(
    ["finance_employees", "finance_payroll_entries", "finance_expenses", "profiles", "user_roles"],
    () => {
      void loadData(true);
    }
  );

  // ─── Employee Filtered List & Actions ───
  const positionOptions = useMemo(() => {
    const set = new Set<string>(PAYROLL_POSITIONS);
    employees.forEach((e) => {
      if (e.posisi) set.add(e.posisi);
    });
    return Array.from(set);
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    return employees.filter((e) => {
      if (empStatusFilter === "active" && !e.is_active) return false;
      if (empStatusFilter === "inactive" && e.is_active) return false;
      if (empPosFilter !== "ALL" && e.posisi !== empPosFilter) return false;
      if (q) {
        const hay = `${e.kode_karyawan} ${e.nama} ${e.posisi} ${e.info_rekening || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [employees, empSearch, empPosFilter, empStatusFilter]);

  const openAddEmployee = () => {
    setEditingEmployee(null);
    setEmpForm({
      kode_karyawan: generateNextEmployeeCode(employees),
      nama: "",
      posisi: "Teknisi",
      gaji_pokok: "0",
      tarif_lembur_per_jam: "0",
      potongan_izin_per_hari: "0",
      potongan_mangkir_per_hari: "0",
      metode_pembayaran: "Transfer Bank",
      info_rekening: "",
      ikut_penggajian: true,
      is_active: true,
    });
    setEmpModalOpen(true);
  };

  const openEditEmployee = (emp: FinanceEmployee) => {
    setEditingEmployee(emp);
    setEmpForm({
      kode_karyawan: emp.kode_karyawan,
      nama: emp.nama,
      posisi: emp.posisi,
      gaji_pokok: String(emp.gaji_pokok),
      tarif_lembur_per_jam: String(emp.tarif_lembur_per_jam),
      potongan_izin_per_hari: String(emp.potongan_izin_per_hari),
      potongan_mangkir_per_hari: String(emp.potongan_mangkir_per_hari),
      metode_pembayaran: emp.metode_pembayaran || "Transfer Bank",
      info_rekening: emp.info_rekening || "",
      ikut_penggajian: emp.ikut_penggajian !== false,
      is_active: emp.is_active,
    });
    setEmpModalOpen(true);
  };

  const handleToggleIkutPenggajian = async (emp: FinanceEmployee, nextVal: boolean) => {
    try {
      await financeService.updateEmployee(emp.id, { ikut_penggajian: nextVal });
      toast.success(
        `${emp.nama} ${
          nextVal
            ? "diikutsertakan dalam penggajian & template Excel"
            : "dikecualikan dari penggajian bulanan"
        }`
      );
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal mengubah keikutsertaan penggajian");
    }
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!empForm.nama.trim()) {
      toast.error("Nama karyawan wajib diisi");
      return;
    }
    setEmpSaving(true);
    try {
      const payload = {
        kode_karyawan: empForm.kode_karyawan.trim(),
        nama: empForm.nama.trim(),
        posisi: empForm.posisi.trim() || "Staf",
        gaji_pokok: Math.max(0, Number(empForm.gaji_pokok) || 0),
        tarif_lembur_per_jam: Math.max(0, Number(empForm.tarif_lembur_per_jam) || 0),
        potongan_izin_per_hari: Math.max(0, Number(empForm.potongan_izin_per_hari) || 0),
        potongan_mangkir_per_hari: Math.max(0, Number(empForm.potongan_mangkir_per_hari) || 0),
        metode_pembayaran: empForm.metode_pembayaran || "Transfer Bank",
        info_rekening: empForm.info_rekening.trim() || null,
        ikut_penggajian: empForm.ikut_penggajian,
        salary_configured: true,
        is_active: empForm.is_active,
      };

      if (editingEmployee) {
        await financeService.updateEmployee(editingEmployee.id, payload);
        toast.success("Data karyawan diperbarui");
      } else {
        await financeService.createEmployee(payload);
        toast.success("Karyawan baru berhasil ditambahkan");
      }
      setEmpModalOpen(false);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal menyimpan data karyawan");
    } finally {
      setEmpSaving(false);
    }
  };

  const handleToggleEmployeeActive = async (emp: FinanceEmployee) => {
    try {
      await financeService.updateEmployee(emp.id, { is_active: !emp.is_active });
      toast.success(
        `${emp.nama} ${!emp.is_active ? "diaktifkan" : "dinonaktifkan"}`
      );
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal mengubah status karyawan");
    }
  };

  // ─── Payroll Filtered List & Synced Expense Indicator ───
  const filteredPayroll = useMemo(() => {
    const q = paySearch.trim().toLowerCase();
    return entries.filter((row) => {
      if (!showAllMonths && row.periode_bulan !== selectedMonth) return false;
      if (payPosFilter !== "ALL" && row.posisi !== payPosFilter) return false;
      if (payStatusFilter !== "ALL" && row.status !== payStatusFilter) return false;
      if (q) {
        const hay = `${row.kode_karyawan} ${row.nama_karyawan} ${row.posisi} ${row.catatan || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, showAllMonths, selectedMonth, payPosFilter, payStatusFilter, paySearch]);

  const syncedExpenseForSelectedMonth = useMemo(() => {
    const refKey = `payroll-${selectedMonth}`;
    return expenses.find(
      (exp) =>
        exp.source_ref_key === refKey ||
        (exp.source_type === "payroll_sync" && String(exp.date || "").slice(0, 7) === selectedMonth)
    );
  }, [expenses, selectedMonth]);

  const totalPayrollFiltered = filteredPayroll.reduce(
    (sum, p) => sum + (Number(p.total_gaji_bersih) || 0),
    0
  );

  const selectedModalEmployee = useMemo(
    () => employees.find((e) => e.id === payForm.employee_id) || null,
    [employees, payForm.employee_id]
  );

  const liveModalCalc = useMemo(() => {
    const emp = selectedModalEmployee;
    return computePayrollEntryAmounts({
      gaji_pokok: Math.max(0, Number(payForm.gaji_pokok) || 0),
      jam_lembur: Math.max(0, Number(payForm.jam_lembur) || 0),
      tarif_lembur_per_jam: emp?.tarif_lembur_per_jam || 0,
      tunjangan_bonus: Math.max(0, Number(payForm.tunjangan_bonus) || 0),
      hari_izin: Math.max(0, Number(payForm.hari_izin) || 0),
      tarif_potongan_izin: emp?.potongan_izin_per_hari || 0,
      hari_mangkir: Math.max(0, Number(payForm.hari_mangkir) || 0),
      tarif_potongan_mangkir: emp?.potongan_mangkir_per_hari || 0,
      potongan_lainnya: Math.max(0, Number(payForm.potongan_lainnya) || 0),
    });
  }, [payForm, selectedModalEmployee]);

  const openAddManualPayroll = () => {
    const firstEligible =
      employees.find((e) => e.is_active && e.ikut_penggajian !== false) ||
      employees.find((e) => e.is_active) ||
      employees[0];
    if (!firstEligible) {
      toast.error("Tambahkan minimal 1 karyawan di Master Data Karyawan terlebih dahulu.");
      setActiveTab("karyawan");
      return;
    }
    setEditingPayroll(null);
    setPayForm({
      employee_id: firstEligible.id,
      periode_bulan: selectedMonth,
      gaji_pokok: String(firstEligible.gaji_pokok),
      jam_lembur: "0",
      tunjangan_bonus: "0",
      hari_izin: "0",
      hari_mangkir: "0",
      potongan_lainnya: "0",
      status: "Final",
      tanggal_bayar: new Date().toISOString().slice(0, 10),
      catatan: "",
    });
    setPayModalOpen(true);
  };

  const openEditPayroll = (entry: FinancePayrollEntry) => {
    setEditingPayroll(entry);
    setPayForm({
      employee_id: entry.employee_id,
      periode_bulan: entry.periode_bulan,
      gaji_pokok: String(entry.gaji_pokok),
      jam_lembur: String(entry.jam_lembur),
      tunjangan_bonus: String(entry.tunjangan_bonus),
      hari_izin: String(entry.hari_izin),
      hari_mangkir: String(entry.hari_mangkir),
      potongan_lainnya: String(entry.potongan_lainnya),
      status: entry.status,
      tanggal_bayar: entry.tanggal_bayar || new Date().toISOString().slice(0, 10),
      catatan: entry.catatan || "",
    });
    setPayModalOpen(true);
  };

  const handleSaveManualPayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedModalEmployee) {
      toast.error("Pilih karyawan terlebih dahulu");
      return;
    }
    setPaySaving(true);
    try {
      const emp = selectedModalEmployee;
      await financeService.upsertPayrollEntries(
        [
          {
            employee_id: emp.id,
            kode_karyawan: emp.kode_karyawan,
            nama_karyawan: emp.nama,
            posisi: emp.posisi,
            periode_bulan: payForm.periode_bulan,
            gaji_pokok: Math.max(0, Number(payForm.gaji_pokok) || 0),
            jam_lembur: Math.max(0, Number(payForm.jam_lembur) || 0),
            tarif_lembur_per_jam: emp.tarif_lembur_per_jam,
            total_lembur: liveModalCalc.total_lembur,
            tunjangan_bonus: Math.max(0, Number(payForm.tunjangan_bonus) || 0),
            hari_izin: Math.max(0, Number(payForm.hari_izin) || 0),
            tarif_potongan_izin: emp.potongan_izin_per_hari,
            total_potongan_izin: liveModalCalc.total_potongan_izin,
            hari_mangkir: Math.max(0, Number(payForm.hari_mangkir) || 0),
            tarif_potongan_mangkir: emp.potongan_mangkir_per_hari,
            total_potongan_mangkir: liveModalCalc.total_potongan_mangkir,
            potongan_lainnya: Math.max(0, Number(payForm.potongan_lainnya) || 0),
            total_penerimaan: liveModalCalc.total_penerimaan,
            total_potongan: liveModalCalc.total_potongan,
            total_gaji_bersih: liveModalCalc.total_gaji_bersih,
            metode_pembayaran: emp.metode_pembayaran,
            info_rekening: emp.info_rekening || null,
            status: payForm.status,
            tanggal_bayar: payForm.status === "Dibayar" ? payForm.tanggal_bayar : null,
            import_scenario: editingPayroll?.import_scenario || "manual",
            catatan: payForm.catatan.trim() || null,
            has_discrepancy: false,
            discrepancy_note: null,
          },
        ],
        "overwrite"
      );
      toast.success(
        `Penggajian ${emp.nama} (${payForm.periode_bulan}) disimpan${
          payForm.status !== "Draft" ? " & tersinkron ke Pengeluaran" : ""
        }`
      );
      setPayModalOpen(false);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal menyimpan penggajian");
    } finally {
      setPaySaving(false);
    }
  };

  const handleQuickStatusChange = async (entry: FinancePayrollEntry, nextStatus: PayrollStatus) => {
    try {
      await financeService.updatePayrollEntry(entry.id, {
        status: nextStatus,
        tanggal_bayar:
          nextStatus === "Dibayar"
            ? entry.tanggal_bayar || new Date().toISOString().slice(0, 10)
            : entry.tanggal_bayar || null,
      });
      toast.success(
        `Status ${entry.nama_karyawan} (${entry.periode_bulan}) → ${nextStatus}. Biaya Operasional diperbarui otomatis.`
      );
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal memperbarui status");
    }
  };

  const handleDeletePayroll = async (entry: FinancePayrollEntry) => {
    try {
      await financeService.deletePayrollEntry(entry.id);
      toast.success(`Data gaji ${entry.nama_karyawan} (${entry.periode_bulan}) dihapus.`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal menghapus data gaji");
    }
  };

  // ─── Dual-Scenario Excel Handlers ───
  const handleSelectExcelFile = async (
    scenario: "data_mentah" | "rekap_jadi",
    file: File | null
  ) => {
    if (!file) return;
    if (employees.length === 0) {
      toast.error("Master Data Karyawan masih kosong. Tambahkan karyawan terlebih dahulu.");
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const parsed =
        scenario === "data_mentah"
          ? parseAndValidateRawPayrollExcel(buf, employees, entries)
          : parseAndValidateSummaryPayrollExcel(buf, employees, entries);
      setImportScenario(scenario);
      setImportParseResult(parsed);
      setConflictMode("overwrite");
      setImportTargetStatus("Final");
      setImportModalOpen(true);
    } catch (err: any) {
      toast.error(err?.message || "Gagal membaca file Excel penggajian");
    }
  };

  const handleConfirmExcelImport = async () => {
    if (!importParseResult || importParseResult.validItems.length === 0) return;
    setImportingExcel(true);
    try {
      const itemsToSave = importParseResult.validItems.map((item) => {
        const autoDibayar =
          importScenario === "rekap_jadi" && Boolean(item.tanggal_bayar) && importTargetStatus !== "Draft";
        const resolvedStatus: PayrollStatus = autoDibayar ? "Dibayar" : importTargetStatus;
        return {
          employee_id: item.employee.id,
          kode_karyawan: item.employee.kode_karyawan,
          nama_karyawan: item.employee.nama,
          posisi: item.employee.posisi,
          periode_bulan: item.periode_bulan,
          gaji_pokok: item.gaji_pokok,
          jam_lembur: item.jam_lembur,
          tarif_lembur_per_jam: item.tarif_lembur_per_jam,
          total_lembur: item.total_lembur,
          tunjangan_bonus: item.tunjangan_bonus,
          hari_izin: item.hari_izin,
          tarif_potongan_izin: item.tarif_potongan_izin,
          total_potongan_izin: item.total_potongan_izin,
          hari_mangkir: item.hari_mangkir,
          tarif_potongan_mangkir: item.tarif_potongan_mangkir,
          total_potongan_mangkir: item.total_potongan_mangkir,
          potongan_lainnya: item.potongan_lainnya,
          total_penerimaan: item.total_penerimaan,
          total_potongan: item.total_potongan,
          total_gaji_bersih: item.total_gaji_bersih,
          metode_pembayaran: item.metode_pembayaran,
          info_rekening: item.info_rekening,
          status: resolvedStatus,
          tanggal_bayar:
            resolvedStatus === "Dibayar"
              ? item.tanggal_bayar || new Date().toISOString().slice(0, 10)
              : null,
          import_scenario: item.import_scenario,
          catatan: item.catatan,
          has_discrepancy: item.has_discrepancy,
          discrepancy_note: item.discrepancy_note,
        };
      });

      const res = await financeService.upsertPayrollEntries(itemsToSave, conflictMode);
      toast.success(
        `Impor berhasil: ${res.insertedCount} baru, ${res.updatedCount} diperbarui, ${res.skippedCount} dilewati. Sinkron periode: ${res.syncedPeriods.join(", ")}`
      );
      setImportModalOpen(false);
      setImportParseResult(null);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Gagal mengimpor data penggajian");
    } finally {
      setImportingExcel(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 print:hidden">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Wallet className="h-6 w-6 text-emerald-600" />
              Kelola Gaji &amp; Karyawan
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Master Data Karyawan, Impor Penggajian Dual-Skenario, Cetak Slip Multi-Bulan, dan Sinkronisasi Otomatis ke Biaya Operasional.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadData(false)} disabled={loading} className="gap-1.5 w-fit">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Muat Ulang
          </Button>
        </div>

        {cloudError && (
          <div className="p-3.5 rounded-lg border border-destructive/50 bg-destructive/10 text-destructive text-xs flex items-start gap-2.5 print:hidden">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold">Sinkronisasi Database Cloud Bermasalah</div>
              <div>{cloudError}</div>
            </div>
          </div>
        )}

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 print:hidden">
          <Card>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-muted-foreground">Karyawan Aktif</div>
                <div className="text-2xl font-bold mt-0.5">
                  {employees.filter((e) => e.is_active).length}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    / {employees.length} Total
                  </span>
                </div>
              </div>
              <Users className="h-8 w-8 text-emerald-600/80" />
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-muted-foreground">
                  Total Gaji ({showAllMonths ? "Semua Periode" : selectedMonth})
                </div>
                <div className="text-2xl font-bold text-emerald-700 mt-0.5">
                  {formatRp(totalPayrollFiltered)}
                </div>
              </div>
              <Wallet className="h-8 w-8 text-emerald-600/80" />
            </CardContent>
          </Card>

          <Card className={syncedExpenseForSelectedMonth ? "border-emerald-300 bg-emerald-50/40" : ""}>
            <CardContent className="p-4">
              <div className="text-xs text-muted-foreground flex items-center justify-between">
                <span>Sinkron Pengeluaran ({selectedMonth})</span>
                {syncedExpenseForSelectedMonth ? (
                  <Badge className="bg-emerald-600 text-white text-[10px]">Tersinkron</Badge>
                ) : (
                  <Badge variant="outline" className="text-[10px]">Belum Final/Dibayar</Badge>
                )}
              </div>
              <div className="text-lg font-bold mt-1">
                {syncedExpenseForSelectedMonth
                  ? formatRp(syncedExpenseForSelectedMonth.amount)
                  : "Rp 0"}
              </div>
              <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                {syncedExpenseForSelectedMonth
                  ? syncedExpenseForSelectedMonth.title
                  : "Otomatis tercatat di Biaya Operasional saat status Final/Dibayar"}
              </div>
            </CardContent>
          </Card>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as "karyawan" | "penggajian" | "slip")}
          className="space-y-4"
        >
          <TabsList className="grid w-full grid-cols-3 lg:w-[600px] print:hidden">
            <TabsTrigger value="penggajian" className="gap-1.5 text-xs sm:text-sm">
              <FileSpreadsheet className="h-4 w-4" />
              Penggajian &amp; Impor
            </TabsTrigger>
            <TabsTrigger value="karyawan" className="gap-1.5 text-xs sm:text-sm">
              <Users className="h-4 w-4" />
              Master Karyawan
            </TabsTrigger>
            <TabsTrigger value="slip" className="gap-1.5 text-xs sm:text-sm">
              <Printer className="h-4 w-4" />
              Cetak Slip Gaji
            </TabsTrigger>
          </TabsList>

          {/* ═══ TAB 2: PENGGAJIAN BULANAN & IMPOR DUAL-SKENARIO ═══ */}
          <TabsContent value="penggajian" className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-base">Penggajian Bulanan &amp; Impor Excel Dual-Skenario</CardTitle>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Unduh template resmi: <strong>Data Mentah</strong> (hitung lembur/izin otomatis dari Master) atau <strong>Rekap Jadi</strong> (validasi nominal langsung).
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => downloadRawPayrollTemplate(employees)}
                      className="gap-1.5 text-xs"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Template Data Mentah
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => rawFileRef.current?.click()}
                      className="gap-1.5 text-xs border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import Data Mentah
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => downloadSummaryPayrollTemplate(employees)}
                      className="gap-1.5 text-xs"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Template Rekap Jadi
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => summaryFileRef.current?.click()}
                      className="gap-1.5 text-xs border-blue-300 text-blue-700 hover:bg-blue-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import Rekap Jadi
                    </Button>
                    <Button size="sm" onClick={openAddManualPayroll} className="gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700">
                      <Plus className="h-3.5 w-3.5" />
                      Input Gaji Manual
                    </Button>
                    <input
                      ref={rawFileRef}
                      type="file"
                      accept=".xlsx,.xls"
                      className="hidden"
                      onChange={(e) => {
                        handleSelectExcelFile("data_mentah", e.target.files?.[0] || null);
                        e.target.value = "";
                      }}
                    />
                    <input
                      ref={summaryFileRef}
                      type="file"
                      accept=".xlsx,.xls"
                      className="hidden"
                      onChange={(e) => {
                        handleSelectExcelFile("rekap_jadi", e.target.files?.[0] || null);
                        e.target.value = "";
                      }}
                    />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Filter Bar */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                  <div className="relative lg:col-span-2">
                    <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground" />
                    <Input
                      placeholder="Cari kode/nama karyawan atau catatan..."
                      value={paySearch}
                      onChange={(e) => setPaySearch(e.target.value)}
                      className="pl-9 h-9 text-sm"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="month"
                      value={selectedMonth}
                      disabled={showAllMonths}
                      onChange={(e) => setSelectedMonth(e.target.value)}
                      className="h-9 text-sm"
                    />
                    <Button
                      type="button"
                      variant={showAllMonths ? "default" : "outline"}
                      size="sm"
                      onClick={() => setShowAllMonths((v) => !v)}
                      className="h-9 text-xs shrink-0"
                    >
                      Semua
                    </Button>
                  </div>
                  <select
                    value={payPosFilter}
                    onChange={(e) => setPayPosFilter(e.target.value)}
                    className="h-9 rounded-md border bg-background px-2.5 text-sm"
                  >
                    <option value="ALL">Semua Posisi</option>
                    {positionOptions.map((pos) => (
                      <option key={pos} value={pos}>
                        {pos}
                      </option>
                    ))}
                  </select>
                  <select
                    value={payStatusFilter}
                    onChange={(e) => setPayStatusFilter(e.target.value as "ALL" | PayrollStatus)}
                    className="h-9 rounded-md border bg-background px-2.5 text-sm"
                  >
                    <option value="ALL">Semua Status</option>
                    <option value="Draft">Draft</option>
                    <option value="Final">Final</option>
                    <option value="Dibayar">Dibayar</option>
                  </select>
                </div>

                {/* Payroll Table */}
                <div className="rounded-lg border overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50 border-b">
                      <tr className="text-muted-foreground">
                        <th className="py-2.5 px-3 text-left">Periode</th>
                        <th className="py-2.5 px-3 text-left">Karyawan</th>
                        <th className="py-2.5 px-3 text-right">Gaji Pokok</th>
                        <th className="py-2.5 px-3 text-right">Lembur &amp; Bonus</th>
                        <th className="py-2.5 px-3 text-right">Total Potongan</th>
                        <th className="py-2.5 px-3 text-right">Gaji Bersih</th>
                        <th className="py-2.5 px-3 text-center">Status</th>
                        <th className="py-2.5 px-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPayroll.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-10 text-center text-muted-foreground">
                            Belum ada data penggajian untuk filter ini. Gunakan Input Gaji Manual atau Import Excel.
                          </td>
                        </tr>
                      ) : (
                        filteredPayroll.map((row) => (
                          <tr key={row.id} className="border-b last:border-0 hover:bg-muted/20">
                            <td className="py-2.5 px-3 font-mono font-medium">
                              <div>{row.periode_bulan}</div>
                              {row.import_scenario && row.import_scenario !== "manual" && (
                                <span className="text-[10px] text-muted-foreground">
                                  {row.import_scenario === "data_mentah" ? "Mentah" : "Rekap"}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-medium flex items-center gap-1.5">
                                {row.nama_karyawan}
                                {row.has_discrepancy && (
                                  <span title={row.discrepancy_note || "Selisih perhitungan"}>
                                    <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                {row.kode_karyawan} • {row.posisi}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right">{formatRp(row.gaji_pokok)}</td>
                            <td className="py-2.5 px-3 text-right text-emerald-700">
                              +{formatRp(row.total_lembur + row.tunjangan_bonus)}
                            </td>
                            <td className="py-2.5 px-3 text-right text-rose-600">
                              -{formatRp(row.total_potongan)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-slate-100">
                              {formatRp(row.total_gaji_bersih)}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <select
                                value={row.status}
                                onChange={(e) =>
                                  handleQuickStatusChange(row, e.target.value as PayrollStatus)
                                }
                                className={`h-7 rounded px-2 text-[11px] font-medium border ${
                                  row.status === "Dibayar"
                                    ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                                    : row.status === "Final"
                                    ? "bg-blue-50 text-blue-800 border-blue-300"
                                    : "bg-amber-50 text-amber-800 border-amber-300"
                                }`}
                              >
                                <option value="Draft">Draft</option>
                                <option value="Final">Final</option>
                                <option value="Dibayar">Dibayar</option>
                              </select>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <div className="flex justify-end gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={() => openEditPayroll(row)}
                                  title="Edit gaji"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-rose-600"
                                  onClick={() => handleDeletePayroll(row)}
                                  title="Hapus"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ═══ TAB 1: MASTER DATA KARYAWAN (TERINTEGRASI AKUN) ═══ */}
          <TabsContent value="karyawan" className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-base">
                      Master Data Karyawan &amp; Standar Upah (Terintegrasi Akun Staf)
                    </CardTitle>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Seluruh akun staf dari Manajemen User otomatis muncul di sini. Lengkapi nominal gaji/lembur atau kecualikan akun yang tidak ikut penggajian.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => exportEmployeesToExcel(filteredEmployees)}
                      disabled={filteredEmployees.length === 0}
                      className="gap-1.5 text-xs"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export Excel
                    </Button>
                    <Button
                      size="sm"
                      onClick={openAddEmployee}
                      className="gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Karyawan Non-Akun
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-2 text-[11px]">
                  <Badge variant="outline" className="bg-blue-500/10 text-blue-500 border-blue-500/30">
                    Terhubung Akun: {employees.filter((e) => Boolean(e.user_id)).length}
                  </Badge>
                  <Badge variant="outline" className="bg-slate-500/10">
                    Non-Akun: {employees.filter((e) => !e.user_id).length}
                  </Badge>
                  <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/30">
                    Ikut Penggajian: {employees.filter((e) => e.is_active && e.ikut_penggajian !== false).length}
                  </Badge>
                  <Badge variant="outline" className="bg-amber-500/10 text-amber-600 border-amber-500/30">
                    Belum Diatur Gaji: {employees.filter((e) => e.is_active && !isEmployeeSalaryConfigured(e)).length}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="relative">
                    <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground" />
                    <Input
                      placeholder="Cari kode, nama, rekening..."
                      value={empSearch}
                      onChange={(e) => setEmpSearch(e.target.value)}
                      className="pl-9 h-9 text-sm"
                    />
                  </div>
                  <select
                    value={empPosFilter}
                    onChange={(e) => setEmpPosFilter(e.target.value)}
                    className="h-9 rounded-md border bg-background px-2.5 text-sm"
                  >
                    <option value="ALL">Semua Posisi</option>
                    {positionOptions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <select
                    value={empStatusFilter}
                    onChange={(e) => setEmpStatusFilter(e.target.value as any)}
                    className="h-9 rounded-md border bg-background px-2.5 text-sm"
                  >
                    <option value="active">Karyawan Aktif</option>
                    <option value="inactive">Nonaktif</option>
                    <option value="all">Semua Status</option>
                  </select>
                </div>

                <div className="rounded-lg border overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50 border-b">
                      <tr className="text-muted-foreground">
                        <th className="py-2.5 px-3 text-left">Kode, Nama &amp; Sumber Akun</th>
                        <th className="py-2.5 px-3 text-left">Posisi</th>
                        <th className="py-2.5 px-3 text-right">Gaji Pokok</th>
                        <th className="py-2.5 px-3 text-right">Lembur/Jam</th>
                        <th className="py-2.5 px-3 text-right">Pot. Izin / Mangkir</th>
                        <th className="py-2.5 px-3 text-center">Ikut Penggajian</th>
                        <th className="py-2.5 px-3 text-center">Kelengkapan</th>
                        <th className="py-2.5 px-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredEmployees.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-10 text-center text-muted-foreground">
                            Belum ada data karyawan yang cocok. Akun staf baru dari Manajemen User otomatis tampil di sini.
                          </td>
                        </tr>
                      ) : (
                        filteredEmployees.map((emp) => {
                          const isConfigured = isEmployeeSalaryConfigured(emp);
                          const isParticipating = emp.ikut_penggajian !== false;
                          return (
                            <tr key={emp.id} className="border-b last:border-0 hover:bg-muted/20">
                              <td className="py-2.5 px-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold">{emp.nama}</span>
                                  <Badge
                                    variant="outline"
                                    className={`text-[9px] px-1.5 py-0 ${
                                      emp.user_id
                                        ? "bg-blue-500/10 text-blue-500 border-blue-500/30"
                                        : "bg-slate-500/10 text-muted-foreground"
                                    }`}
                                  >
                                    {emp.user_id ? "Terhubung Akun" : "Non-Akun"}
                                  </Badge>
                                </div>
                                <div className="font-mono text-[11px] text-muted-foreground">
                                  {emp.kode_karyawan}
                                  {emp.email ? ` • ${emp.email}` : ""}
                                </div>
                              </td>
                              <td className="py-2.5 px-3">{emp.posisi}</td>
                              <td className="py-2.5 px-3 text-right font-medium">
                                {formatRp(emp.gaji_pokok)}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                {formatRp(emp.tarif_lembur_per_jam)}
                              </td>
                              <td className="py-2.5 px-3 text-right text-muted-foreground">
                                {formatRp(emp.potongan_izin_per_hari)} / {formatRp(emp.potongan_mangkir_per_hari)}
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <div className="inline-flex flex-col items-center gap-1">
                                  <Switch
                                    checked={isParticipating}
                                    onCheckedChange={(val) =>
                                      void handleToggleIkutPenggajian(emp, val)
                                    }
                                    aria-label={`Ikut Penggajian ${emp.nama}`}
                                  />
                                  <span className="text-[10px] text-muted-foreground">
                                    {isParticipating ? "Ikut" : "Dikecualikan"}
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <div className="flex flex-col items-center gap-1">
                                  <Badge
                                    variant={isConfigured ? "default" : "outline"}
                                    className={
                                      isConfigured
                                        ? "bg-emerald-600/20 text-emerald-500 border-emerald-500/30 text-[10px]"
                                        : "bg-amber-500/10 text-amber-600 border-amber-500/30 text-[10px]"
                                    }
                                  >
                                    {isConfigured ? "Sudah Diatur" : "Belum Diatur Gaji"}
                                  </Badge>
                                  {!emp.is_active && (
                                    <Badge variant="secondary" className="text-[9px]">
                                      Nonaktif
                                    </Badge>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <div className="flex justify-end gap-1">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2 text-[11px] gap-1"
                                    onClick={() => openEditEmployee(emp)}
                                    title="Atur / Edit Gaji Karyawan"
                                  >
                                    <Edit3 className="h-3 w-3" />
                                    Atur Gaji
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => handleToggleEmployeeActive(emp)}
                                    title={emp.is_active ? "Nonaktifkan" : "Aktifkan"}
                                  >
                                    {emp.is_active ? (
                                      <UserX className="h-3.5 w-3.5 text-amber-600" />
                                    ) : (
                                      <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                                    )}
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ═══ TAB 3: CETAK SLIP GAJI MULTI-BULAN ═══ */}
          <TabsContent value="slip">
            <PayslipPrintSection
              employees={employees}
              entries={entries}
              settings={settings}
              defaultMonth={selectedMonth}
            />
          </TabsContent>
        </Tabs>

        {/* Modal Atur / Edit Gaji Karyawan & Tambah Non-Akun */}
        <Dialog open={empModalOpen} onOpenChange={setEmpModalOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>
                {editingEmployee ? "Atur / Edit Gaji Karyawan" : "Tambah Karyawan Non-Akun"}
              </DialogTitle>
              <DialogDescription>
                {editingEmployee?.user_id
                  ? "Terhubung dengan akun staf di Manajemen User. Nama dan posisi tersinkron otomatis dari profil akun."
                  : "Tarif standar ini otomatis dipakai saat menghitung Excel Data Mentah maupun input manual."}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSaveEmployee} className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium">Kode Karyawan *</label>
                  <Input
                    value={empForm.kode_karyawan}
                    onChange={(e) => setEmpForm({ ...empForm, kode_karyawan: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-medium">Posisi / Jabatan *</label>
                  <Input
                    list="payroll-positions-list"
                    value={empForm.posisi}
                    onChange={(e) => setEmpForm({ ...empForm, posisi: e.target.value })}
                    required
                  />
                  <datalist id="payroll-positions-list">
                    {positionOptions.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
              </div>
              <div>
                <label className="text-xs font-medium">Nama Lengkap *</label>
                <Input
                  value={empForm.nama}
                  onChange={(e) => setEmpForm({ ...empForm, nama: e.target.value })}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium">Gaji Pokok (Rp)</label>
                  <Input
                    type="number"
                    min="0"
                    value={empForm.gaji_pokok}
                    onChange={(e) => setEmpForm({ ...empForm, gaji_pokok: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium">Tarif Lembur / Jam (Rp)</label>
                  <Input
                    type="number"
                    min="0"
                    value={empForm.tarif_lembur_per_jam}
                    onChange={(e) => setEmpForm({ ...empForm, tarif_lembur_per_jam: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium">Potongan Izin / Hari (Rp)</label>
                  <Input
                    type="number"
                    min="0"
                    value={empForm.potongan_izin_per_hari}
                    onChange={(e) => setEmpForm({ ...empForm, potongan_izin_per_hari: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium">Potongan Mangkir / Hari (Rp)</label>
                  <Input
                    type="number"
                    min="0"
                    value={empForm.potongan_mangkir_per_hari}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, potongan_mangkir_per_hari: e.target.value })
                    }
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium">Metode Pembayaran</label>
                  <select
                    value={empForm.metode_pembayaran}
                    onChange={(e) => setEmpForm({ ...empForm, metode_pembayaran: e.target.value })}
                    className="h-9 w-full rounded-md border bg-background px-2.5 text-sm"
                  >
                    {EXPENSE_PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium">Info Rekening / Catatan</label>
                  <Input
                    placeholder="Mandiri 1490xxxx a/n ..."
                    value={empForm.info_rekening}
                    onChange={(e) => setEmpForm({ ...empForm, info_rekening: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-lg border bg-muted/30 text-xs">
                <div>
                  <div className="font-medium">Ikut Penggajian Bulanan</div>
                  <div className="text-[11px] text-muted-foreground">
                    Jika dimatikan, akun ini dikecualikan dari daftar gaji &amp; dropdown template Excel.
                  </div>
                </div>
                <Switch
                  checked={empForm.ikut_penggajian}
                  onCheckedChange={(val) => setEmpForm({ ...empForm, ikut_penggajian: val })}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEmpModalOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" disabled={empSaving} className="bg-emerald-600 hover:bg-emerald-700">
                  {empSaving ? "Menyimpan..." : "Simpan Karyawan"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Modal Input / Edit Penggajian Manual */}
        <Dialog open={payModalOpen} onOpenChange={setPayModalOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>
                {editingPayroll ? "Edit Penggajian Bulanan" : "Input Penggajian Manual"}
              </DialogTitle>
              <DialogDescription>
                Menandai status menjadi Final atau Dibayar otomatis menyinkronkan total gaji periode ini ke Pengeluaran.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSaveManualPayroll} className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium">Karyawan *</label>
                  <select
                    value={payForm.employee_id}
                    disabled={Boolean(editingPayroll)}
                    onChange={(e) => {
                      const emp = employees.find((item) => item.id === e.target.value);
                      setPayForm({
                        ...payForm,
                        employee_id: e.target.value,
                        gaji_pokok: String(emp?.gaji_pokok || 0),
                      });
                    }}
                    className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  >
                    {employees
                      .filter(
                        (emp) =>
                          emp.id === payForm.employee_id ||
                          (emp.is_active && emp.ikut_penggajian !== false)
                      )
                      .map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.kode_karyawan} - {emp.nama}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium">Periode Bulan *</label>
                  <Input
                    type="month"
                    value={payForm.periode_bulan}
                    disabled={Boolean(editingPayroll)}
                    onChange={(e) => setPayForm({ ...payForm, periode_bulan: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-medium">Gaji Pokok</label>
                  <Input
                    type="number"
                    min="0"
                    value={payForm.gaji_pokok}
                    onChange={(e) => setPayForm({ ...payForm, gaji_pokok: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium">Jam Lembur</label>
                  <Input
                    type="number"
                    min="0"
                    step="0.5"
                    value={payForm.jam_lembur}
                    onChange={(e) => setPayForm({ ...payForm, jam_lembur: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium">Tunjangan / Bonus</label>
                  <Input
                    type="number"
                    min="0"
                    value={payForm.tunjangan_bonus}
                    onChange={(e) => setPayForm({ ...payForm, tunjangan_bonus: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-medium">Hari Izin</label>
                  <Input
                    type="number"
                    min="0"
                    step="0.5"
                    value={payForm.hari_izin}
                    onChange={(e) => setPayForm({ ...payForm, hari_izin: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium">Hari Mangkir</label>
                  <Input
                    type="number"
                    min="0"
                    step="0.5"
                    value={payForm.hari_mangkir}
                    onChange={(e) => setPayForm({ ...payForm, hari_mangkir: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium">Potongan Lainnya</label>
                  <Input
                    type="number"
                    min="0"
                    value={payForm.potongan_lainnya}
                    onChange={(e) => setPayForm({ ...payForm, potongan_lainnya: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium">Status Pembayaran</label>
                  <select
                    value={payForm.status}
                    onChange={(e) => setPayForm({ ...payForm, status: e.target.value as PayrollStatus })}
                    className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  >
                    <option value="Draft">Draft (Belum Sinkron)</option>
                    <option value="Final">Final (Sinkron ke Pengeluaran)</option>
                    <option value="Dibayar">Dibayar (Sinkron ke Pengeluaran)</option>
                  </select>
                </div>
                {payForm.status === "Dibayar" && (
                  <div>
                    <label className="text-xs font-medium">Tanggal Dibayar</label>
                    <Input
                      type="date"
                      value={payForm.tanggal_bayar}
                      onChange={(e) => setPayForm({ ...payForm, tanggal_bayar: e.target.value })}
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs font-medium">Catatan</label>
                <Input
                  value={payForm.catatan}
                  onChange={(e) => setPayForm({ ...payForm, catatan: e.target.value })}
                  placeholder="Opsional"
                />
              </div>

              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span>Penerimaan (Pokok + Lembur {formatRp(liveModalCalc.total_lembur)} + Bonus):</span>
                  <strong className="text-emerald-800">{formatRp(liveModalCalc.total_penerimaan)}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Potongan (Izin + Mangkir + Lainnya):</span>
                  <strong className="text-rose-700">-{formatRp(liveModalCalc.total_potongan)}</strong>
                </div>
                <div className="flex justify-between border-t border-emerald-200 pt-1 text-sm font-bold text-emerald-900">
                  <span>Take Home Pay:</span>
                  <span>{formatRp(liveModalCalc.total_gaji_bersih)}</span>
                </div>
              </div>

              <div className="flex items-center justify-between p-2.5 rounded-lg border bg-muted/30 text-xs">
                <div>
                  <div className="font-medium">Ikut Penggajian Bulanan</div>
                  <div className="text-[11px] text-muted-foreground">
                    Jika dimatikan, akun ini dikecualikan dari daftar gaji &amp; dropdown template Excel.
                  </div>
                </div>
                <Switch
                  checked={empForm.ikut_penggajian}
                  onCheckedChange={(val) => setEmpForm({ ...empForm, ikut_penggajian: val })}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setPayModalOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" disabled={paySaving} className="bg-emerald-600 hover:bg-emerald-700">
                  {paySaving ? "Menyimpan..." : "Simpan Penggajian"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Modal Preview & Resolusi Duplikat Impor Excel */}
        <Dialog open={importModalOpen} onOpenChange={setImportModalOpen}>
          <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                Pratinjau Impor Gaji ({importScenario === "data_mentah" ? "Skenario 1: Data Mentah" : "Skenario 2: Rekap Jadi"})
              </DialogTitle>
              <DialogDescription>
                Periksa hasil kalkulasi, potensi duplikat karyawan di periode yang sama, serta peringatan selisih sebelum disimpan.
              </DialogDescription>
            </DialogHeader>

            {importParseResult && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-2.5 rounded border bg-emerald-50/70">
                    <div className="text-muted-foreground">Baris Valid</div>
                    <div className="text-lg font-bold text-emerald-700">{importParseResult.validCount}</div>
                  </div>
                  <div className="p-2.5 rounded border bg-rose-50/70">
                    <div className="text-muted-foreground">Error</div>
                    <div className="text-lg font-bold text-rose-700">{importParseResult.errorCount}</div>
                  </div>
                  <div className="p-2.5 rounded border bg-amber-50/70">
                    <div className="text-muted-foreground">Duplikat Periode</div>
                    <div className="text-lg font-bold text-amber-700">{importParseResult.duplicateCount}</div>
                  </div>
                  <div className="p-2.5 rounded border bg-blue-50/70">
                    <div className="text-muted-foreground">Total Anggaran Gaji</div>
                    <div className="text-base font-bold text-blue-700">
                      {formatRp(importParseResult.totalBudget)}
                    </div>
                  </div>
                </div>

                {importParseResult.discrepancyCount > 0 && (
                  <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <div>
                      Terdeteksi <strong>{importParseResult.discrepancyCount}</strong> baris pada Rekap Jadi yang nilai <code>Total_Gaji_Bersih</code>-nya berbeda dengan penjumlahan rincian komponennya. Periksa kolom Selisih di bawah.
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg border bg-muted/30">
                  <div>
                    <div className="font-semibold mb-1">Jika ditemukan Karyawan + Periode sama:</div>
                    <div className="space-y-1">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          checked={conflictMode === "overwrite"}
                          onChange={() => setConflictMode("overwrite")}
                        />
                        <span>Timpa / Perbarui Data Periode Tersebut</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          checked={conflictMode === "skip"}
                          onChange={() => setConflictMode("skip")}
                        />
                        <span>Lewati Baris Duplikat</span>
                      </label>
                    </div>
                  </div>
                  <div>
                    <div className="font-semibold mb-1">Status Hasil Impor:</div>
                    <select
                      value={importTargetStatus}
                      onChange={(e) => setImportTargetStatus(e.target.value as PayrollStatus)}
                      className="h-8 w-full rounded border bg-background px-2 text-xs"
                    >
                      <option value="Final">Final (Otomatis Sinkron ke Pengeluaran)</option>
                      <option value="Dibayar">Dibayar (Otomatis Sinkron ke Pengeluaran)</option>
                      <option value="Draft">Draft (Simpan tanpa sinkron pengeluaran)</option>
                    </select>
                  </div>
                </div>

                <div className="rounded border overflow-x-auto max-h-64">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/60 border-b sticky top-0">
                      <tr>
                        <th className="py-2 px-2 text-left">Baris</th>
                        <th className="py-2 px-2 text-left">Periode</th>
                        <th className="py-2 px-2 text-left">Karyawan</th>
                        <th className="py-2 px-2 text-right">Gaji Bersih</th>
                        <th className="py-2 px-2 text-left">Status Validasi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importParseResult.rows.map((row) => (
                        <tr key={row.rowNumber} className="border-b last:border-0">
                          <td className="py-1.5 px-2">{row.rowNumber}</td>
                          <td className="py-1.5 px-2 font-mono">{String(row.rawPreview.periode)}</td>
                          <td className="py-1.5 px-2">{String(row.rawPreview.karyawan)}</td>
                          <td className="py-1.5 px-2 text-right font-medium">
                            {formatRp(Number(row.rawPreview.gaji_bersih) || 0)}
                          </td>
                          <td className="py-1.5 px-2">
                            {!row.isValid ? (
                              <span className="text-rose-600">{row.errors.join("; ")}</span>
                            ) : row.parsed?.has_discrepancy ? (
                              <span className="text-amber-700">{row.parsed.discrepancy_note}</span>
                            ) : row.parsed?.isDuplicateExisting ? (
                              <span className="text-amber-700">Duplikat periode ({conflictMode === "skip" ? "akan dilewati" : "akan diperbarui"})</span>
                            ) : (
                              <span className="text-emerald-700 flex items-center gap-1">
                                <CheckCircle2 className="h-3.5 w-3.5" /> Valid
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => setImportModalOpen(false)}>
                Tutup
              </Button>
              <Button
                onClick={handleConfirmExcelImport}
                disabled={importingExcel || !importParseResult || importParseResult.validCount === 0}
                className="bg-emerald-600 hover:bg-emerald-700"
              >
                {importingExcel
                  ? "Menyimpan..."
                  : `Simpan ${importParseResult?.validCount || 0} Data Gaji`}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </DashboardLayout>
  );
}
