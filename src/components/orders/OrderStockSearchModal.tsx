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
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Search className="h-5 w-5 text-emerald-500" />
              <span>Cari &amp; Tambah dari Stok Master</span>
            </DialogTitle>
            <DialogDescription>
              Ketik nama sparepart, kode/SKU, atau kategori untuk menambahkan langsung ke daftar
              estimasi.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1 text-xs">
            <div className="relative">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                ref={stockSearchInputRef}
                autoFocus
                type="text"
                value={stockSearchQuery}
                onChange={(e) => setStockSearchQuery(e.target.value)}
                placeholder="Ketik nama sparepart, kode/SKU, atau kategori..."
                className="pl-9 h-10 text-xs sm:text-sm"
              />
            </div>

            {filteredInventoryItems.length === 0 ? (
              <div className="p-5 rounded-lg border border-dashed border-border bg-muted/30 text-center space-y-3">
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
              <div className="max-h-64 overflow-y-auto divide-y divide-border/60 border rounded-lg bg-card">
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
                      className={`w-full text-left p-3 flex items-center justify-between gap-3 transition-colors ${
                        isOutOfStock
                          ? "opacity-60 cursor-not-allowed bg-muted/20"
                          : "hover:bg-emerald-500/10 cursor-pointer"
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-foreground truncate text-xs sm:text-sm">
                            {p.name}
                          </span>
                          {p.sku && (
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                              {p.sku}
                            </span>
                          )}
                          {existingInTicket && (
                            <Badge
                              variant="outline"
                              className="text-[10px] border-primary/40 text-primary"
                            >
                              +{existingInTicket.quantity} di tiket
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                          <span>{p.category}</span>
                          <span>•</span>
                          <span className="font-semibold text-emerald-500 font-mono">
                            Rp {Number(p.selling_price || 0).toLocaleString("id-ID")}
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0">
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

            <div className="flex items-center justify-between gap-2 pt-1">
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

          <DialogFooter className="pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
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
