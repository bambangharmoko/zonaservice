import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  extractExpensePaymentMethod,
  stripExpensePaymentMethodTag,
  toIsoDateOnly,
} from "@/lib/financeFiltersAndExport";
import type { FinanceOverviewAnalyticsResult } from "@/lib/financeOverviewAnalytics";

export type ActiveOverviewMetricModal =
  | "omzet"
  | "hpp"
  | "gross_profit"
  | "expenses"
  | "net_profit"
  | null;

interface OverviewMetricDetailDialogProps {
  activeMetric: ActiveOverviewMetricModal;
  onClose: () => void;
  analytics: FinanceOverviewAnalyticsResult;
  formatRupiah: (val: number) => string;
}

const MODAL_TITLES: Record<Exclude<ActiveOverviewMetricModal, null>, { title: string; subtitle: string }> = {
  omzet: {
    title: "Rincian Omzet (Pendapatan Kotor)",
    subtitle: "Daftar seluruh nota lunas (Struk & Invoice) sesuai filter aktif.",
  },
  hpp: {
    title: "Rincian Modal (HPP Barang & Sparepart)",
    subtitle: "Daftar beban modal per item. Seluruh layanan bertipe Jasa otomatis dihitung bermodal Rp 0.",
  },
  gross_profit: {
    title: "Rincian Laba Kotor (Omzet − Modal HPP)",
    subtitle: "Perbandingan pendapatan kotor, beban modal, dan persentase margin kotor tiap transaksi.",
  },
  expenses: {
    title: "Rincian Biaya Operasional",
    subtitle: "Daftar seluruh pengeluaran operasional toko pada periode & filter terpilih.",
  },
  net_profit: {
    title: "Alur Perhitungan Laba Bersih (Laba Rugi)",
    subtitle: "Transparansi alur perhitungan mulai dari Omzet Kotor hingga Laba Bersih akhir.",
  },
};

export function OverviewMetricDetailDialog({
  activeMetric,
  onClose,
  analytics,
  formatRupiah,
}: OverviewMetricDetailDialogProps) {
  if (!activeMetric) return null;
  const meta = MODAL_TITLES[activeMetric];

  return (
    <Dialog open={Boolean(activeMetric)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl max-h-[88vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2 flex-wrap">
            <span>{meta.title}</span>
            <Badge variant="outline" className="text-[11px] font-normal">
              {analytics.periodLabel}
            </Badge>
          </DialogTitle>
          <DialogDescription className="text-xs">{meta.subtitle}</DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto pr-1 space-y-3 py-1">
          {activeMetric === "omzet" && (
            <div className="rounded-lg border border-border overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/70 text-muted-foreground uppercase text-[10px] border-b border-border">
                  <tr>
                    <th className="py-2.5 px-3">No. Dokumen / Tiket</th>
                    <th className="py-2.5 px-3">Tanggal</th>
                    <th className="py-2.5 px-3">Pelanggan</th>
                    <th className="py-2.5 px-3">Jenis</th>
                    <th className="py-2.5 px-3">Metode Bayar</th>
                    <th className="py-2.5 px-3 text-right">Nominal Omzet</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {analytics.filteredTickets.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        Tidak ada transaksi lunas pada filter aktif
                      </td>
                    </tr>
                  ) : (
                    analytics.filteredTickets.map((t) => (
                      <tr key={t.invoiceId} className="hover:bg-muted/20">
                        <td className="py-2 px-3 font-mono font-medium">{t.referenceLabel}</td>
                        <td className="py-2 px-3 whitespace-nowrap text-muted-foreground">{t.date}</td>
                        <td className="py-2 px-3">{t.customerName}</td>
                        <td className="py-2 px-3">
                          <Badge variant="outline" className="text-[10px]">
                            {t.documentLabel}
                          </Badge>
                        </td>
                        <td className="py-2 px-3">{t.paymentMethod}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-emerald-400">
                          {formatRupiah(t.omzet)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-emerald-500/10 border-t border-emerald-500/30 font-bold">
                  <tr>
                    <td colSpan={5} className="py-2.5 px-3">
                      TOTAL OMZET KOTOR ({analytics.filteredTickets.length} Nota Lunas)
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-400">
                      {formatRupiah(analytics.omzet)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {activeMetric === "hpp" && (
            <div className="rounded-lg border border-border overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/70 text-muted-foreground uppercase text-[10px] border-b border-border">
                  <tr>
                    <th className="py-2.5 px-3">Nama Item / SKU</th>
                    <th className="py-2.5 px-3">Tipe</th>
                    <th className="py-2.5 px-3 text-center">Qty</th>
                    <th className="py-2.5 px-3 text-right">Modal Satuan</th>
                    <th className="py-2.5 px-3 text-right">Total HPP</th>
                    <th className="py-2.5 px-3">Dokumen / Tiket</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {analytics.allFilteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        Tidak ada rincian item pada filter aktif
                      </td>
                    </tr>
                  ) : (
                    analytics.allFilteredItems.map((it) => (
                      <tr key={it.id} className="hover:bg-muted/20">
                        <td className="py-2 px-3">
                          <p className="font-medium">{it.productName}</p>
                          {it.sku && (
                            <p className="text-[10px] font-mono text-muted-foreground">{it.sku}</p>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${
                              it.isService
                                ? "border-indigo-500/40 text-indigo-400"
                                : "border-blue-500/40 text-blue-400"
                            }`}
                          >
                            {it.isService ? "Jasa (Modal Rp 0)" : "Sparepart / Barang"}
                          </Badge>
                        </td>
                        <td className="py-2 px-3 text-center font-mono">
                          {it.quantity} {it.unit}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-muted-foreground">
                          {formatRupiah(it.hppUnitCost)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-blue-400">
                          {formatRupiah(it.hppSubtotal)}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-muted-foreground">
                          {it.ticketNumber ? `#${it.ticketNumber} (${it.invoiceNumber})` : it.invoiceNumber}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-blue-500/10 border-t border-blue-500/30 font-bold">
                  <tr>
                    <td colSpan={4} className="py-2.5 px-3">
                      TOTAL BEBAN MODAL / HPP
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-blue-400">
                      {formatRupiah(analytics.hpp)}
                    </td>
                    <td className="py-2.5 px-3" />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {activeMetric === "gross_profit" && (
            <div className="rounded-lg border border-border overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/70 text-muted-foreground uppercase text-[10px] border-b border-border">
                  <tr>
                    <th className="py-2.5 px-3">No. Dokumen / Tiket</th>
                    <th className="py-2.5 px-3">Pelanggan</th>
                    <th className="py-2.5 px-3 text-right">Omzet</th>
                    <th className="py-2.5 px-3 text-right">Modal (HPP)</th>
                    <th className="py-2.5 px-3 text-right">Laba Kotor</th>
                    <th className="py-2.5 px-3 text-right">Margin Kotor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {analytics.filteredTickets.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        Tidak ada transaksi pada filter aktif
                      </td>
                    </tr>
                  ) : (
                    analytics.filteredTickets.map((t) => (
                      <tr key={t.invoiceId} className="hover:bg-muted/20">
                        <td className="py-2 px-3 font-mono font-medium">{t.referenceLabel}</td>
                        <td className="py-2 px-3">{t.customerName}</td>
                        <td className="py-2 px-3 text-right font-mono">{formatRupiah(t.omzet)}</td>
                        <td className="py-2 px-3 text-right font-mono text-blue-400">
                          {formatRupiah(t.hpp)}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono font-bold ${
                            t.grossProfit >= 0 ? "text-cyan-400" : "text-rose-400"
                          }`}
                        >
                          {formatRupiah(t.grossProfit)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono">
                          {t.marginPct.toFixed(1)}%
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-cyan-500/10 border-t border-cyan-500/30 font-bold">
                  <tr>
                    <td colSpan={2} className="py-2.5 px-3">
                      TOTAL LABA KOTOR
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">{formatRupiah(analytics.omzet)}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-blue-400">
                      {formatRupiah(analytics.hpp)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-cyan-400">
                      {formatRupiah(analytics.grossProfit)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      {analytics.grossMarginPct.toFixed(1)}%
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {activeMetric === "expenses" && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5">
                  <p className="text-[11px] text-muted-foreground">Total Biaya Operasional</p>
                  <p className="font-mono font-bold text-sm text-amber-400">
                    {formatRupiah(analytics.operationalExpenses)}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5">
                  <p className="text-[11px] text-muted-foreground">Gaji Karyawan</p>
                  <p className="font-mono font-bold text-sm text-emerald-400">
                    {formatRupiah(analytics.payrollExpenses)}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg border border-border bg-muted/20">
                  <p className="text-[11px] text-muted-foreground">Biaya Operasional Lainnya</p>
                  <p className="font-mono font-bold text-sm">
                    {formatRupiah(analytics.otherOperationalExpenses)}
                  </p>
                </div>
              </div>
              <div className="rounded-lg border border-border overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/70 text-muted-foreground uppercase text-[10px] border-b border-border">
                  <tr>
                    <th className="py-2.5 px-3">Tanggal</th>
                    <th className="py-2.5 px-3">Kategori</th>
                    <th className="py-2.5 px-3">Deskripsi</th>
                    <th className="py-2.5 px-3">Metode</th>
                    <th className="py-2.5 px-3">Catatan</th>
                    <th className="py-2.5 px-3 text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {analytics.filteredExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        Tidak ada catatan pengeluaran operasional pada filter aktif
                      </td>
                    </tr>
                  ) : (
                    analytics.filteredExpenses.map((e) => {
                      const method = extractExpensePaymentMethod(e);
                      const cleanNote = stripExpensePaymentMethodTag(e.notes);
                      const isSynced =
                        e.source_type === "payroll_sync" ||
                        String(e.source_ref_key || "").startsWith("payroll-");
                      return (
                        <tr key={e.id} className="hover:bg-muted/20">
                          <td className="py-2 px-3 whitespace-nowrap text-muted-foreground">
                            {toIsoDateOnly(e.date || e.created_at)}
                          </td>
                          <td className="py-2 px-3">
                            <div className="flex flex-wrap items-center gap-1">
                              <Badge variant="outline" className="text-[10px]">
                                {e.category}
                              </Badge>
                              {isSynced && (
                                <Badge className="bg-emerald-600/20 text-emerald-400 border-emerald-500/30 text-[9px]">
                                  Sinkron Gaji
                                </Badge>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-3 font-medium">{e.title}</td>
                          <td className="py-2 px-3">{method}</td>
                          <td className="py-2 px-3 text-muted-foreground">{cleanNote || "-"}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-amber-400">
                            {formatRupiah(e.amount)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot className="bg-amber-500/10 border-t border-amber-500/30 font-bold">
                  <tr>
                    <td colSpan={5} className="py-2.5 px-3">
                      TOTAL BIAYA OPERASIONAL ({analytics.filteredExpenses.length} Transaksi)
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-amber-400">
                      {formatRupiah(analytics.operationalExpenses)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            </div>
          )}

          {activeMetric === "net_profit" && (
            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-border bg-muted/20 divide-y divide-border/60">
                <div className="p-3.5 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-foreground">(+) Total Omzet Kotor</p>
                    <p className="text-[11px] text-muted-foreground">
                      Dari {analytics.filteredTickets.length} transaksi lunas (Jasa:{" "}
                      {formatRupiah(analytics.profitSourceSplit.serviceRevenue)} | Barang:{" "}
                      {formatRupiah(analytics.profitSourceSplit.physicalRevenue)})
                    </p>
                  </div>
                  <span className="font-mono font-bold text-sm text-emerald-400">
                    {formatRupiah(analytics.omzet)}
                  </span>
                </div>

                <div className="p-3.5 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-foreground">(−) Total Modal / HPP</p>
                    <p className="text-[11px] text-muted-foreground">
                      Modal Jasa Servis = Rp 0 • Modal Sparepart &amp; Barang ={" "}
                      {formatRupiah(analytics.hpp)}
                    </p>
                  </div>
                  <span className="font-mono font-bold text-sm text-blue-400">
                    −{formatRupiah(analytics.hpp)}
                  </span>
                </div>

                <div className="p-3.5 flex items-center justify-between bg-cyan-500/5">
                  <div>
                    <p className="font-bold text-cyan-400">(=) Total Laba Kotor</p>
                    <p className="text-[11px] text-muted-foreground">
                      Rasio Margin Kotor: {analytics.grossMarginPct.toFixed(1)}%
                    </p>
                  </div>
                  <span className="font-mono font-bold text-sm text-cyan-400">
                    {formatRupiah(analytics.grossProfit)}
                  </span>
                </div>

                <div className="p-3.5 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-foreground">(−) Total Biaya Operasional</p>
                    <p className="text-[11px] text-muted-foreground">
                      Gaji Karyawan: {formatRupiah(analytics.payrollExpenses)} • Operasional Lainnya:{" "}
                      {formatRupiah(analytics.otherOperationalExpenses)} ({analytics.filteredExpenses.length} catatan)
                    </p>
                  </div>
                  <span className="font-mono font-bold text-sm text-amber-400">
                    −{formatRupiah(analytics.operationalExpenses)}
                  </span>
                </div>

                <div
                  className={`p-4 flex items-center justify-between ${
                    analytics.netProfit >= 0 ? "bg-emerald-500/10" : "bg-rose-500/10"
                  }`}
                >
                  <div>
                    <p className="font-extrabold text-sm">(=) LABA BERSIH FINAL</p>
                    <p className="text-[11px] text-muted-foreground">
                      Rasio Margin Bersih terhadap Omzet:{" "}
                      <strong>{analytics.netMarginPct.toFixed(1)}%</strong>
                    </p>
                  </div>
                  <span
                    className={`font-mono font-extrabold text-lg ${
                      analytics.netProfit >= 0 ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {formatRupiah(analytics.netProfit)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="pt-2 border-t">
          <Button size="sm" variant="outline" onClick={onClose}>
            Tutup Rincian
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
