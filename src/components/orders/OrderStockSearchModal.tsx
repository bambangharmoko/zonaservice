import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Search, Plus } from "lucide-react";
import { UnifiedInventoryModal } from "@/components/finance/UnifiedInventoryForm";
import { OrderDetailContextValue } from "@/hooks/useOrderDetail";

interface OrderStockSearchModalProps {
  detail: OrderDetailContextValue;
}

export function OrderStockSearchModal({ detail }: OrderStockSearchModalProps) {
  const {
    addPartModalOpen,
    setAddPartModalOpen,
    newPartModalOpen,
    setNewPartModalOpen,
    stockSearchQuery,
    setStockSearchQuery,
    stockSearchInputRef,
    filteredInventoryItems,
    ticketSpareparts,
    addingPartLoading,
    handlePickStockProduct,
    handleAddNewCreatedProductToTicket,
  } = detail;

  return (
    <>
      <Dialog
        open={addPartModalOpen}
        onOpenChange={(open) => {
          setAddPartModalOpen(open);
          if (!open) setStockSearchQuery("");
        }}
      >
        <DialogContent className="w-[calc(100vw-1rem)] sm:w-full max-w-[95vw] sm:max-w-lg max-h-[88dvh] flex flex-col p-4 sm:p-6 overflow-hidden">
          <DialogHeader className="shrink-0 pr-6 text-left">
            <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
              <Search className="h-4 w-4 sm:h-5 sm:w-5 text-emerald-500 shrink-0" />
              <span className="break-words">Cari &amp; Tambah dari Stok Master</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Ketik nama sparepart, kode/SKU, atau kategori untuk menambahkan langsung ke daftar
              estimasi.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 min-h-0 flex flex-col gap-3 py-1 text-xs">
            <div className="relative shrink-0">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                ref={stockSearchInputRef}
                autoFocus
                type="text"
                value={stockSearchQuery}
                onChange={(e) => setStockSearchQuery(e.target.value)}
                placeholder="Ketik nama sparepart, kode/SKU, atau kategori..."
                className="pl-9 h-10 text-xs sm:text-sm w-full"
              />
            </div>

            {filteredInventoryItems.length === 0 ? (
              <div className="p-4 sm:p-5 rounded-lg border border-dashed border-border bg-muted/30 text-center space-y-3">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Sparepart tidak ditemukan di stok. Gunakan tombol{" "}
                  <strong className="text-foreground">&apos;+ Input Barang / Jasa Baru&apos;</strong>{" "}
                  untuk input manual.
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setAddPartModalOpen(false);
                    setNewPartModalOpen(true);
                  }}
                  className="h-8 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>+ Input Barang / Jasa Baru</span>
                </Button>
              </div>
            ) : (
              <div className="flex-1 min-h-[140px] max-h-[46dvh] sm:max-h-72 overflow-y-auto overflow-x-hidden divide-y divide-border/60 border rounded-lg bg-card">
                {filteredInventoryItems.map((p) => {
                  const isSvc = Boolean(p.is_service || p.category === "Jasa");
                  const stockQty = Math.max(0, Number(p.stock) || 0);
                  const isOutOfStock = !isSvc && stockQty <= 0;
                  const existingInTicket = ticketSpareparts.find(
                    (sp) => sp.product_id === p.id && sp.status !== "cancelled"
                  );

                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={isOutOfStock || addingPartLoading}
                      onClick={() => void handlePickStockProduct(p)}
                      className={`w-full text-left p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 transition-colors ${
                        isOutOfStock
                          ? "opacity-60 cursor-not-allowed bg-muted/20"
                          : "hover:bg-emerald-500/10 cursor-pointer"
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start sm:items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-foreground break-words whitespace-normal text-xs sm:text-sm leading-snug">
                            {p.name}
                          </span>
                          {p.sku && (
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                              {p.sku}
                            </span>
                          )}
                          {existingInTicket && (
                            <Badge
                              variant="outline"
                              className="text-[10px] border-primary/40 text-primary shrink-0"
                            >
                              +{existingInTicket.quantity} di tiket
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                          <span className="break-words">{p.category}</span>
                          <span>•</span>
                          <span className="font-semibold text-emerald-500 font-mono">
                            Rp {Number(p.selling_price || 0).toLocaleString("id-ID")}
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0 self-start sm:self-center">
                        {isSvc ? (
                          <Badge
                            variant="outline"
                            className="text-[10px] border-indigo-400/40 bg-indigo-500/10 text-indigo-400"
                          >
                            Jasa
                          </Badge>
                        ) : isOutOfStock ? (
                          <Badge variant="destructive" className="text-[10px] font-semibold">
                            Stok Habis (0)
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="text-[10px] font-semibold border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          >
                            Stok: {stockQty}
                          </Badge>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-muted-foreground">
                Klik item untuk langsung menambahkan (+1 qty).
              </span>
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs text-blue-500"
                onClick={() => {
                  setAddPartModalOpen(false);
                  setNewPartModalOpen(true);
                }}
              >
                + Input Barang / Jasa Baru
              </Button>
            </div>
          </div>

          <DialogFooter className="shrink-0 pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full sm:w-auto"
              onClick={() => setAddPartModalOpen(false)}
            >
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <UnifiedInventoryModal
        open={newPartModalOpen}
        onOpenChange={setNewPartModalOpen}
        mode="ticket_estimation"
        defaultQuantity={1}
        onSuccess={handleAddNewCreatedProductToTicket}
      />
    </>
  );
}
