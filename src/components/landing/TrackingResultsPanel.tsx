import { motion, AnimatePresence } from "framer-motion";
import { ChevronRight, Loader2, Search, X } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { OrderResult } from "./landingData";

interface TrackingResultsPanelProps {
  searched: boolean;
  searching: boolean;
  results: OrderResult[];
  query: string;
  onReset: () => void;
  onSelectOrder: (ticketNumber: string) => void;
}

export function TrackingResultsPanel({
  searched,
  searching,
  results,
  query,
  onReset,
  onSelectOrder,
}: TrackingResultsPanelProps) {
  const belumDikerjakan = results.filter((o) => ["Diterima"].includes(o.status));
  const sedangDikerjakan = results.filter((o) =>
    [
      "Diagnosa",
      "Menunggu Persetujuan Pelanggan",
      "Disetujui Pelanggan",
      "Menunggu Sparepart",
      "Perbaikan",
    ].includes(o.status)
  );
  const selesaiPengerjaan = results.filter((o) =>
    ["Selesai", "Siap diAmbil"].includes(o.status)
  );
  const unitClose = results.filter((o) => ["Close", "Cancelled"].includes(o.status));

  const renderCard = (order: OrderResult) => (
    <motion.button
      type="button"
      key={order.id}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ y: -2 }}
      transition={{ duration: 0.2 }}
      onClick={() => onSelectOrder(order.ticket_number)}
      className="w-full text-left group rounded-2xl border border-neutral-200 bg-[#FAFAFA] hover:bg-white hover:border-[#EE543D]/50 p-4 sm:p-5 transition-all shadow-xs cursor-pointer"
    >
      <div className="flex justify-between items-start gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#111111] text-sm tracking-wide">
              {order.ticket_number}
            </span>
            <span className="text-[11px] font-medium text-neutral-600 bg-white border border-neutral-200 px-2 py-0.5 rounded-full">
              {order.device_type || "Unit"}
            </span>
          </div>
          <p className="text-neutral-800 text-xs sm:text-sm mt-1.5 font-medium truncate">
            {order.customer_name}
          </p>
          <p className="text-neutral-500 text-xs mt-0.5 truncate">
            {order.device_brand} — {order.service_type}
          </p>
        </div>
        <div className="shrink-0">
          <StatusBadge status={order.status} />
        </div>
      </div>

      <div className="mt-3.5 pt-3 border-t border-neutral-200/80 flex items-center justify-between text-xs text-neutral-500 group-hover:text-[#EE543D] transition-colors">
        <span>Lihat rincian riwayat servis</span>
        <ChevronRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
      </div>
    </motion.button>
  );

  const tabs = [
    { value: "belum_dikerjakan", label: "Antrean Masuk", data: belumDikerjakan },
    { value: "sedang_dikerjakan", label: "Dalam Pengerjaan", data: sedangDikerjakan },
    { value: "selesai_pengerjaan", label: "Siap Diambil", data: selesaiPengerjaan },
    { value: "unit_close", label: "Riwayat Selesai", data: unitClose },
  ];

  const defaultTab =
    sedangDikerjakan.length > 0
      ? "sedang_dikerjakan"
      : belumDikerjakan.length > 0
      ? "belum_dikerjakan"
      : selesaiPengerjaan.length > 0
      ? "selesai_pengerjaan"
      : "unit_close";

  return (
    <AnimatePresence>
      {searched && (
        <motion.section
          id="hasil-pelacakan"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.28 }}
          className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-10 pb-2"
        >
          <div className="rounded-[24px] border border-neutral-200 bg-white shadow-sm overflow-hidden">
            <div className="px-5 py-4 sm:px-7 sm:py-5 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-3 bg-[#FAFAFA]">
              <div>
                <h2 className="text-base font-semibold text-[#111111]">
                  Hasil Pelacakan Tiket
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Menampilkan data servis terkait pencarian{" "}
                  {query ? <span className="font-medium text-neutral-700">“{query}”</span> : "Anda"}
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                {results.length > 0 && !searching && (
                  <span className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                    {results.length} Tiket Ditemukan
                  </span>
                )}
                <button
                  type="button"
                  onClick={onReset}
                  aria-label="Tutup hasil pelacakan"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-500 hover:text-[#111111] hover:border-neutral-300 transition-colors cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="p-5 sm:p-7">
              {searching ? (
                <div className="flex flex-col items-center justify-center py-12 text-neutral-500 gap-3">
                  <Loader2 className="h-6 w-6 animate-spin text-[#EE543D]" />
                  <span className="text-xs sm:text-sm">Memeriksa status servis di database...</span>
                </div>
              ) : results.length === 0 ? (
                <div className="text-center py-10 px-4">
                  <div className="w-12 h-12 rounded-2xl bg-[#F6F6F6] border border-neutral-200 flex items-center justify-center mx-auto mb-3 text-neutral-500">
                    <Search className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-semibold text-[#111111]">
                    Tidak ada data tiket ditemukan
                  </p>
                  <p className="text-xs sm:text-sm text-neutral-500 mt-1 max-w-md mx-auto leading-relaxed">
                    Pastikan kode tiket, nomor WhatsApp, atau email yang Anda masukkan sesuai dengan yang didaftarkan saat penyerahan unit.
                  </p>
                </div>
              ) : (
                <Tabs key={`${query}-${results.length}`} defaultValue={defaultTab} className="space-y-5">
                  <TabsList className="bg-[#F5F5F5] border border-neutral-200/80 p-1 rounded-2xl sm:rounded-full w-full grid grid-cols-2 sm:grid-cols-4 gap-1 h-auto">
                    {tabs.map((tab) => (
                      <TabsTrigger
                        key={tab.value}
                        value={tab.value}
                        className="text-xs font-medium rounded-xl sm:rounded-full data-[state=active]:bg-[#111318] data-[state=active]:text-white text-neutral-600 py-2 px-2.5 sm:px-3 transition-all whitespace-nowrap truncate"
                      >
                        {tab.label} ({tab.data.length})
                      </TabsTrigger>
                    ))}
                  </TabsList>

                  {tabs.map((tab) => (
                    <TabsContent key={tab.value} value={tab.value} className="mt-0">
                      {tab.data.length === 0 ? (
                        <div className="text-center py-10 text-xs sm:text-sm text-neutral-500 border border-dashed border-neutral-200 rounded-2xl bg-[#FAFAFA]">
                          Tidak ada tiket dalam kategori ini.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          {tab.data.map(renderCard)}
                        </div>
                      )}
                    </TabsContent>
                  ))}
                </Tabs>
              )}
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
