import { useMemo, useState } from "react";
import {
  FinanceEmployee,
  FinancePayrollEntry,
  FinanceSettings,
} from "@/services/financeService";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Printer, Users, Calendar, FileCheck2 } from "lucide-react";

const formatRp = (n: number) => `Rp ${Math.round(Number(n) || 0).toLocaleString("id-ID")}`;

export function filterPayslipsForRange(
  entries: FinancePayrollEntry[],
  params: {
    fromMonth: string;
    toMonth: string;
    selectedEmployeeIds: string[];
    includeDraft: boolean;
  }
): FinancePayrollEntry[] {
  const from = params.fromMonth || "0000-00";
  const to = params.toMonth || "9999-99";
  const minMonth = from <= to ? from : to;
  const maxMonth = from <= to ? to : from;
  const empFilter = params.selectedEmployeeIds.length > 0 ? new Set(params.selectedEmployeeIds) : null;

  return entries
    .filter((entry) => {
      if (!params.includeDraft && entry.status === "Draft") return false;
      if (entry.periode_bulan < minMonth || entry.periode_bulan > maxMonth) return false;
      if (empFilter && !empFilter.has(entry.employee_id)) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.nama_karyawan !== b.nama_karyawan) {
        return a.nama_karyawan.localeCompare(b.nama_karyawan, "id");
      }
      return a.periode_bulan.localeCompare(b.periode_bulan);
    });
}

export function buildMultiMonthEmployeeSummaries(slips: FinancePayrollEntry[]) {
  const map = new Map<
    string,
    {
      employee_id: string;
      kode_karyawan: string;
      nama_karyawan: string;
      posisi: string;
      monthCount: number;
      periods: string[];
      totalPenerimaan: number;
      totalPotongan: number;
      totalGajiBersih: number;
    }
  >();

  for (const s of slips) {
    const cur = map.get(s.employee_id) || {
      employee_id: s.employee_id,
      kode_karyawan: s.kode_karyawan,
      nama_karyawan: s.nama_karyawan,
      posisi: s.posisi,
      monthCount: 0,
      periods: [],
      totalPenerimaan: 0,
      totalPotongan: 0,
      totalGajiBersih: 0,
    };
    cur.monthCount += 1;
    cur.periods.push(s.periode_bulan);
    cur.totalPenerimaan += Number(s.total_penerimaan) || 0;
    cur.totalPotongan += Number(s.total_potongan) || 0;
    cur.totalGajiBersih += Number(s.total_gaji_bersih) || 0;
    map.set(s.employee_id, cur);
  }

  return Array.from(map.values());
}

interface PayslipPrintSectionProps {
  employees: FinanceEmployee[];
  entries: FinancePayrollEntry[];
  settings: FinanceSettings;
  defaultMonth: string;
}

export function PayslipPrintSection({
  employees,
  entries,
  settings,
  defaultMonth,
}: PayslipPrintSectionProps) {
  const [fromMonth, setFromMonth] = useState(defaultMonth);
  const [toMonth, setToMonth] = useState(defaultMonth);
  const [selectionMode, setSelectionMode] = useState<"all" | "multi">("all");
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [includeDraft, setIncludeDraft] = useState(false);
  const [includeSummary, setIncludeSummary] = useState(true);

  const filteredSlips = useMemo(
    () =>
      filterPayslipsForRange(entries, {
        fromMonth,
        toMonth,
        selectedEmployeeIds: selectionMode === "all" ? [] : selectedEmployeeIds,
        includeDraft,
      }),
    [entries, fromMonth, toMonth, selectionMode, selectedEmployeeIds, includeDraft]
  );

  const employeeSummaries = useMemo(
    () => buildMultiMonthEmployeeSummaries(filteredSlips),
    [filteredSlips]
  );

  const toggleEmployee = (empId: string) => {
    setSelectedEmployeeIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const grandTotalSlip = filteredSlips.reduce(
    (sum, s) => sum + (Number(s.total_gaji_bersih) || 0),
    0
  );

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4">
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 12mm; }
          body * { visibility: hidden; }
          #payroll-payslip-print-area,
          #payroll-payslip-print-area * {
            visibility: visible;
          }
          #payroll-payslip-print-area {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
          }
          .payslip-page-card {
            break-inside: avoid;
            page-break-inside: avoid;
            border: 1px solid #cbd5e1 !important;
            box-shadow: none !important;
            margin-bottom: 14mm;
          }
          .payslip-page-break {
            break-after: page;
            page-break-after: always;
          }
        }
      `}</style>

      {/* Filter Controls (hidden when printing) */}
      <Card className="print:hidden">
        <CardHeader className="pb-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-emerald-600" />
                Pengaturan Cetak Slip Gaji Multi-Bulan
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Pilih rentang beberapa bulan sekaligus dan 1 / beberapa / semua karyawan, lalu cetak atau simpan PDF.
              </p>
            </div>
            <Button
              onClick={handlePrint}
              disabled={filteredSlips.length === 0}
              className="gap-2 bg-emerald-600 hover:bg-emerald-700"
            >
              <Printer className="h-4 w-4" />
              Cetak / Simpan PDF ({filteredSlips.length} Slip)
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1 mb-1">
                <Calendar className="h-3.5 w-3.5" /> Dari Bulan
              </label>
              <Input
                type="month"
                value={fromMonth}
                onChange={(e) => setFromMonth(e.target.value)}
                className="h-9 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1 mb-1">
                <Calendar className="h-3.5 w-3.5" /> Sampai Bulan
              </label>
              <Input
                type="month"
                value={toMonth}
                onChange={(e) => setToMonth(e.target.value)}
                className="h-9 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1 mb-1">
                <Users className="h-3.5 w-3.5" /> Target Karyawan
              </label>
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={selectionMode === "all" ? "default" : "outline"}
                  onClick={() => setSelectionMode("all")}
                  className="flex-1 h-9 text-xs"
                >
                  Semua ({employees.length})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={selectionMode === "multi" ? "default" : "outline"}
                  onClick={() => setSelectionMode("multi")}
                  className="flex-1 h-9 text-xs"
                >
                  Pilih Karyawan
                </Button>
              </div>
            </div>
            <div className="flex flex-col justify-end gap-1.5">
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDraft}
                  onChange={(e) => setIncludeDraft(e.target.checked)}
                  className="rounded border-input"
                />
                Sertakan status Draft
              </label>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSummary}
                  onChange={(e) => setIncludeSummary(e.target.checked)}
                  className="rounded border-input"
                />
                Tampilkan rekap total multi-bulan
              </label>
            </div>
          </div>

          {selectionMode === "multi" && (
            <div className="p-3 rounded-lg border bg-muted/30">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium">
                  Pilih Karyawan ({selectedEmployeeIds.length} dipilih):
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedEmployeeIds(employees.map((e) => e.id))}
                    className="text-xs text-emerald-700 hover:underline"
                  >
                    Pilih Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedEmployeeIds([])}
                    className="text-xs text-muted-foreground hover:underline"
                  >
                    Reset
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-40 overflow-y-auto">
                {employees.map((emp) => {
                  const checked = selectedEmployeeIds.includes(emp.id);
                  return (
                    <label
                      key={emp.id}
                      className={`flex items-center gap-2 p-2 rounded border text-xs cursor-pointer ${
                        checked ? "border-emerald-500 bg-emerald-50/70" : "bg-background"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleEmployee(emp.id)}
                      />
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {emp.kode_karyawan}
                      </span>
                      <span className="font-medium truncate">{emp.nama}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-xs text-muted-foreground">
            <span>
              Ditemukan <strong className="text-foreground">{filteredSlips.length}</strong> slip gaji pada rentang{" "}
              <strong className="text-foreground">{fromMonth}</strong> s/d{" "}
              <strong className="text-foreground">{toMonth}</strong>
            </span>
            <span>
              Total Nilai Slip: <strong className="text-emerald-700">{formatRp(grandTotalSlip)}</strong>
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Printable Preview Area */}
      {filteredSlips.length === 0 ? (
        <Card className="print:hidden">
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Tidak ada slip gaji yang cocok pada rentang bulan tersebut (pastikan status minimal <strong>Final</strong> atau centang "Sertakan status Draft").
          </CardContent>
        </Card>
      ) : (
        <div id="payroll-payslip-print-area" className="space-y-6">
          {includeSummary && employeeSummaries.length > 0 && (
            <div className="payslip-page-card bg-white text-slate-900 rounded-xl border p-6 shadow-sm">
              <div className="flex items-start justify-between border-b border-slate-200 pb-3 mb-4">
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-slate-900">
                    ZONA SERVICE BALIKPAPAN — REKAP SLIP GAJI
                  </h2>
                  <p className="text-xs text-slate-500">
                    Periode {fromMonth} s/d {toMonth} • ZONTRA Finance Payroll
                  </p>
                </div>
                <div className="text-right text-xs text-slate-600">
                  <div>Total Slip: {filteredSlips.length}</div>
                  <div className="font-bold text-emerald-700 text-sm">{formatRp(grandTotalSlip)}</div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5 text-left">Kode</th>
                      <th className="py-1.5 text-left">Karyawan</th>
                      <th className="py-1.5 text-left">Posisi</th>
                      <th className="py-1.5 text-center">Bulan</th>
                      <th className="py-1.5 text-right">Penerimaan</th>
                      <th className="py-1.5 text-right">Potongan</th>
                      <th className="py-1.5 text-right">Total Bersih</th>
                    </tr>
                  </thead>
                  <tbody>
                    {employeeSummaries.map((sum) => (
                      <tr key={sum.employee_id} className="border-b border-slate-100">
                        <td className="py-1.5 font-mono">{sum.kode_karyawan}</td>
                        <td className="py-1.5 font-medium">{sum.nama_karyawan}</td>
                        <td className="py-1.5">{sum.posisi}</td>
                        <td className="py-1.5 text-center">{sum.monthCount} bln ({sum.periods.join(", ")})</td>
                        <td className="py-1.5 text-right">{formatRp(sum.totalPenerimaan)}</td>
                        <td className="py-1.5 text-right text-rose-600">
                          -{formatRp(sum.totalPotongan)}
                        </td>
                        <td className="py-1.5 text-right font-bold text-emerald-700">
                          {formatRp(sum.totalGajiBersih)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {filteredSlips.map((slip, idx) => {
            const isEvenEnd = (idx + 1) % 2 === 0 && idx < filteredSlips.length - 1;
            return (
              <div
                key={slip.id}
                className={`payslip-page-card bg-white text-slate-900 rounded-xl border p-6 shadow-sm ${
                  isEvenEnd ? "payslip-page-break" : ""
                }`}
              >
                {/* Header Slip */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b-2 border-emerald-700 pb-3 mb-4">
                  <div>
                    <div className="text-base font-bold text-slate-900">
                      SLIP GAJI KARYAWAN — ZONA SERVICE BALIKPAPAN
                    </div>
                    <div className="text-xs text-slate-500">
                      Sistem Keuangan ZONTRA • Dokumen Penggajian Internal
                    </div>
                  </div>
                  <div className="text-left sm:text-right">
                    <div className="text-xs font-semibold text-emerald-700">
                      PERIODE: {slip.periode_bulan}
                    </div>
                    <Badge
                      variant="outline"
                      className="text-[10px] border-slate-300 text-slate-700 mt-0.5 print:border-slate-400"
                    >
                      Status: {slip.status}
                    </Badge>
                  </div>
                </div>

                {/* Employee Metadata */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 p-3 rounded-lg border border-slate-200 mb-4">
                  <div>
                    <div className="text-slate-500">Kode Karyawan</div>
                    <div className="font-mono font-semibold">{slip.kode_karyawan}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Nama Lengkap</div>
                    <div className="font-semibold">{slip.nama_karyawan}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Posisi / Jabatan</div>
                    <div className="font-medium">{slip.posisi}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Metode &amp; Tgl Bayar</div>
                    <div className="font-medium">
                      {slip.metode_pembayaran}
                      {slip.tanggal_bayar ? ` (${slip.tanggal_bayar})` : ""}
                    </div>
                  </div>
                </div>

                {/* Income vs Deductions Breakdown */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs mb-4">
                  <div className="border border-slate-200 rounded-lg p-3">
                    <div className="font-semibold text-emerald-800 border-b border-slate-200 pb-1.5 mb-2">
                      A. PENERIMAAN
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex justify-between">
                        <span>Gaji Pokok</span>
                        <span className="font-medium">{formatRp(slip.gaji_pokok)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>
                          Lembur{" "}
                          {slip.jam_lembur > 0
                            ? `(${slip.jam_lembur} jam × ${formatRp(slip.tarif_lembur_per_jam)})`
                            : ""}
                        </span>
                        <span className="font-medium">{formatRp(slip.total_lembur)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Tunjangan / Bonus</span>
                        <span className="font-medium">{formatRp(slip.tunjangan_bonus)}</span>
                      </div>
                      <div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold text-emerald-800">
                        <span>Total Penerimaan (A)</span>
                        <span>{formatRp(slip.total_penerimaan)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-lg p-3">
                    <div className="font-semibold text-rose-800 border-b border-slate-200 pb-1.5 mb-2">
                      B. POTONGAN
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex justify-between">
                        <span>
                          Potongan Izin{" "}
                          {slip.hari_izin > 0
                            ? `(${slip.hari_izin} hari × ${formatRp(slip.tarif_potongan_izin)})`
                            : ""}
                        </span>
                        <span className="font-medium text-rose-700">
                          {formatRp(slip.total_potongan_izin)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>
                          Potongan Mangkir{" "}
                          {slip.hari_mangkir > 0
                            ? `(${slip.hari_mangkir} hari × ${formatRp(slip.tarif_potongan_mangkir)})`
                            : ""}
                        </span>
                        <span className="font-medium text-rose-700">
                          {formatRp(slip.total_potongan_mangkir)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Potongan Lainnya</span>
                        <span className="font-medium text-rose-700">
                          {formatRp(slip.potongan_lainnya)}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold text-rose-800">
                        <span>Total Potongan (B)</span>
                        <span>{formatRp(slip.total_potongan)}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Take Home Pay Box */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3 mb-4">
                  <div>
                    <div className="text-xs font-semibold text-emerald-900">
                      TOTAL GAJI BERSIH DITERIMA (A - B)
                    </div>
                    {slip.info_rekening && (
                      <div className="text-[11px] text-emerald-800">
                        Rekening Tujuan: {slip.info_rekening}
                      </div>
                    )}
                    {slip.catatan && (
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        Catatan: {slip.catatan}
                      </div>
                    )}
                  </div>
                  <div className="text-xl font-bold text-emerald-800">
                    {formatRp(slip.total_gaji_bersih)}
                  </div>
                </div>

                {/* Signature Slots */}
                <div className="grid grid-cols-2 gap-8 pt-2 text-xs text-center">
                  <div>
                    <div className="text-slate-500">Disetujui / Finance,</div>
                    <div className="h-14 flex items-center justify-center">
                      {settings.digital_signature_url ? (
                        <img
                          src={settings.digital_signature_url}
                          alt="TTD Finance"
                          className="h-12 object-contain"
                        />
                      ) : null}
                    </div>
                    <div className="font-semibold border-t border-slate-300 pt-1 mx-4">
                      {settings.signer_name || "Finance"}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Diterima Oleh,</div>
                    <div className="h-14" />
                    <div className="font-semibold border-t border-slate-300 pt-1 mx-4">
                      {slip.nama_karyawan}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
