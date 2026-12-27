import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Wrench, Package, Sparkles, RefreshCw } from "lucide-react";
import {
  financeService,
  FinanceProduct,
  STANDARD_INVENTORY_CATEGORIES,
  STANDARD_UNIT_OPTIONS,
  getCategorySkuPrefix,
  generateNextSkuForCategory,
} from "@/services/financeService";

export type UnifiedInventoryMode = "inventory" | "ticket_estimation" | "quotation_goods";

const NON_CUSTOM_CATEGORIES = STANDARD_INVENTORY_CATEGORIES.filter((c) => c !== "Lainnya");

interface UnifiedInventoryFormProps {
  mode?: UnifiedInventoryMode;
  editingProduct?: FinanceProduct | null;
  defaultQuantity?: number;
  defaultCategory?: string;
  onSuccess: (product: FinanceProduct, quantity?: number) => void | Promise<void>;
  onCancel?: () => void;
}

export function UnifiedInventoryForm({
  mode = "inventory",
  editingProduct = null,
  defaultQuantity = 1,
  defaultCategory,
  onSuccess,
  onCancel,
}: UnifiedInventoryFormProps) {
  const isEditing = Boolean(editingProduct && mode === "inventory");

  const [name, setName] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("Sparepart");
  const [customCategory, setCustomCategory] = useState("");
  const [sku, setSku] = useState("");
  const [isSkuManuallyEdited, setIsSkuManuallyEdited] = useState(false);
  const [existingProducts, setExistingProducts] = useState<FinanceProduct[]>([]);
  const [purchasePrice, setPurchasePrice] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const [stock, setStock] = useState(mode === "inventory" ? "10" : "0");
  const [minStock, setMinStock] = useState("2");
  const [unit, setUnit] = useState("Pcs");
  const [description, setDescription] = useState("");
  const [quantity, setQuantity] = useState(String(Math.max(1, defaultQuantity)));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    financeService
      .getProducts()
      .then((list) => {
        if (active) setExistingProducts(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (editingProduct) {
      setName(editingProduct.name || "");
      const existingCat = editingProduct.category || "Sparepart";
      const isStandard = (NON_CUSTOM_CATEGORIES as readonly string[]).includes(existingCat);
      if (isStandard) {
        setSelectedCategory(existingCat);
        setCustomCategory("");
      } else {
        setSelectedCategory("Lainnya");
        setCustomCategory(existingCat === "Lainnya" ? "" : existingCat);
      }
      setSku(editingProduct.sku || "");
      setIsSkuManuallyEdited(Boolean(editingProduct.sku));
      setPurchasePrice(String(editingProduct.purchase_price ?? 0));
      setSellingPrice(String(editingProduct.selling_price ?? 0));
      setStock(String(editingProduct.stock ?? 0));
      setMinStock(String(editingProduct.min_stock ?? 2));
      setUnit(editingProduct.unit || "Pcs");
      setDescription(editingProduct.description || "");
    } else {
      const initialCat =
        defaultCategory && (STANDARD_INVENTORY_CATEGORIES as readonly string[]).includes(defaultCategory)
          ? defaultCategory
          : mode === "quotation_goods"
          ? "Sparepart"
          : "Sparepart";
      setName("");
      setSelectedCategory(initialCat);
      setCustomCategory("");
      setSku("");
      setIsSkuManuallyEdited(false);
      setPurchasePrice("");
      setSellingPrice("");
      setStock(mode === "inventory" ? "10" : "0");
      setMinStock("2");
      setUnit(initialCat === "Licensi" ? "Lisensi" : "Pcs");
      setDescription("");
      setQuantity(String(Math.max(1, defaultQuantity)));
    }
  }, [editingProduct, mode, defaultQuantity, defaultCategory]);

  const isServiceCategory = selectedCategory === "Jasa";
  const isCustomCategory = selectedCategory === "Lainnya";
  const effectiveCategory = isCustomCategory
    ? customCategory.trim() || "Lainnya"
    : selectedCategory;
  const autoCategorySku = generateNextSkuForCategory(
    effectiveCategory,
    editingProduct
      ? existingProducts.filter((p) => p.id !== editingProduct.id)
      : existingProducts
  );
  const activeSkuPrefix =
    autoCategorySku.split("-")[0] || getCategorySkuPrefix(effectiveCategory);

  useEffect(() => {
    if (!isSkuManuallyEdited) {
      setSku(autoCategorySku);
    }
  }, [autoCategorySku, isSkuManuallyEdited]);

  const handleCategoryChange = (val: string) => {
    setSelectedCategory(val);
    if (!isEditing) {
      setIsSkuManuallyEdited(false);
    } else if (editingProduct) {
      const oldPrefix = getCategorySkuPrefix(editingProduct.category);
      if ((sku || "").toUpperCase().startsWith(`${oldPrefix}-`)) {
        setIsSkuManuallyEdited(false);
      }
    }
    if (val === "Licensi" && unit === "Pcs") {
      setUnit("Lisensi");
    } else if (val !== "Jasa" && val !== "Licensi" && unit === "Jasa") {
      setUnit("Pcs");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error(isServiceCategory ? "Nama Jasa Service wajib diisi" : "Nama Barang wajib diisi");
      return;
    }

    const finalCategory = isCustomCategory ? customCategory.trim() : selectedCategory;
    if (isCustomCategory && !finalCategory) {
      toast.error("Silakan ketik nama kategori baru untuk opsi Lainnya");
      return;
    }

    const parsedSell = Number(sellingPrice);
    if (Number.isNaN(parsedSell) || parsedSell < 0 || (!sellingPrice && !isEditing)) {
      toast.error(
        isServiceCategory
          ? "Tarif / Biaya Jasa Service wajib diisi dengan angka valid"
          : "Harga Jual wajib diisi dengan angka valid"
      );
      return;
    }

    let parsedBuy = 0;
    let parsedStock = 0;
    let parsedMinStock = 0;
    let finalUnit = "Jasa";

    if (!isServiceCategory) {
      parsedBuy = Number(purchasePrice || 0);
      if (Number.isNaN(parsedBuy) || parsedBuy < 0) {
        toast.error("Harga Modal / Beli harus berupa angka valid");
        return;
      }
      parsedStock = Math.max(0, Number(stock || 0));
      parsedMinStock = Math.max(0, Number(minStock || 0));
      finalUnit = unit.trim() || "Pcs";
    }

    const parsedQty = Math.max(1, Number(quantity) || 1);
    const submitSku: string = isEditing
      ? sku.trim() || autoCategorySku
      : isSkuManuallyEdited && sku.trim()
        ? sku.trim()
        : "";

    setSaving(true);
    try {
      let result: FinanceProduct;
      if (isEditing && editingProduct) {
        result = await financeService.updateProduct(editingProduct.id, {
          sku: submitSku,
          name: trimmedName,
          category: finalCategory,
          purchase_price: parsedBuy,
          selling_price: parsedSell,
          stock: parsedStock,
          min_stock: parsedMinStock,
          unit: finalUnit,
          is_service: isServiceCategory,
          description: description.trim() || null,
        });
        toast.success(`Item "${result.name}" berhasil diperbarui`);
      } else {
        result = await financeService.createProduct({
          sku: submitSku,
          name: trimmedName,
          category: finalCategory,
          purchase_price: parsedBuy,
          selling_price: parsedSell,
          stock: parsedStock,
          min_stock: parsedMinStock,
          unit: finalUnit,
          is_service: isServiceCategory,
          description: description.trim() || null,
        });
        toast.success(
          mode === "inventory"
            ? `${isServiceCategory ? "Layanan Jasa" : "Produk"} "${result.name}" ditambahkan ke Master Stok`
            : `"${result.name}" otomatis tersimpan ke Master Stok & ditambahkan ke daftar`
        );
      }
      await onSuccess(result, parsedQty);
    } catch (err: any) {
      toast.error(err?.message || "Gagal menyimpan item ke Master Stok");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 py-1">
      {mode !== "inventory" && (
        <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50/80 px-3 py-2 text-xs text-blue-800 dark:border-blue-800/60 dark:bg-blue-950/30 dark:text-blue-200">
          <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-blue-600" />
          <span>
            Setiap item baru yang dibuat di sini <strong>otomatis masuk ke Master Stok Barang</strong>{" "}
            secara real-time (stok awal {isServiceCategory ? "layanan jasa" : stock || "0"}).
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Category Dropdown (Always 6 standard choices) */}
        <div className={isCustomCategory ? "sm:col-span-2" : ""}>
          <Label htmlFor="unified-category">Kategori *</Label>
          <Select value={selectedCategory} onValueChange={handleCategoryChange}>
            <SelectTrigger id="unified-category" className="mt-1">
              <SelectValue placeholder="Pilih Kategori" />
            </SelectTrigger>
            <SelectContent>
              {STANDARD_INVENTORY_CATEGORIES.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {cat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {isCustomCategory && (
            <div className="mt-2">
              <Label htmlFor="unified-custom-category" className="text-xs text-muted-foreground">
                Nama Kategori Baru *
              </Label>
              <Input
                id="unified-custom-category"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="Ketik nama kategori baru (cth: Networking, Software, dll)..."
                className="mt-1"
                required
              />
            </div>
          )}
        </div>

        {/* Name field */}
        <div className={isCustomCategory ? "sm:col-span-2" : ""}>
          <Label htmlFor="unified-name">
            {isServiceCategory ? "Nama Jasa Service *" : "Nama Barang *"}
          </Label>
          <Input
            id="unified-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              isServiceCategory
                ? "cth: Jasa Instalasi OS / Reball Chipset / Cleaning"
                : "cth: SSD NVMe 512GB / LCD 14 Inch / Office 365"
            }
            className="mt-1"
            required
          />
        </div>

        {isServiceCategory ? (
          <>
            <div className="sm:col-span-2 rounded-lg border border-indigo-200 bg-indigo-50/50 px-3 py-2 flex items-center justify-between gap-2 text-xs text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-200">
              <div className="flex items-center gap-2">
                <Wrench className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Mode <strong>Jasa Service</strong>: Harga modal & stok fisik otomatis diset 0.
                </span>
              </div>
              <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-indigo-500/15 border border-indigo-400/30 shrink-0">
                Kode: {sku || autoCategorySku}
              </span>
            </div>

            <div className={mode !== "inventory" ? "" : "sm:col-span-2"}>
              <Label htmlFor="unified-service-fee">Tarif / Biaya Jasa Service (Rp) *</Label>
              <Input
                id="unified-service-fee"
                type="number"
                min="0"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="cth: 150000"
                className="mt-1"
                required
              />
            </div>

            {mode !== "inventory" && (
              <div>
                <Label htmlFor="unified-qty-svc">Qty</Label>
                <Input
                  id="unified-qty-svc"
                  type="number"
                  min="1"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="mt-1"
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <Label htmlFor="unified-desc">Keterangan / Deskripsi Tindakan</Label>
              <Textarea
                id="unified-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="cth: Instalasi Windows + Driver lengkap + Optimasi sistem..."
                className="mt-1 min-h-[72px]"
              />
            </div>
          </>
        ) : (
          <>
            <div>
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="unified-sku">Kode / SKU Barang</Label>
                <span className="text-[10px] font-mono text-primary font-semibold">
                  Prefix: {activeSkuPrefix}-XXXX
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-1">
                <Input
                  id="unified-sku"
                  value={sku}
                  onChange={(e) => {
                    setIsSkuManuallyEdited(true);
                    setSku(e.target.value);
                  }}
                  placeholder={`Auto: ${autoCategorySku}`}
                  className="font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  title={`Generate ulang SKU otomatis untuk kategori ${effectiveCategory}`}
                  onClick={() => {
                    setIsSkuManuallyEdited(false);
                    financeService
                      .getProducts()
                      .then((list) => {
                        setExistingProducts(list);
                        setSku(
                          generateNextSkuForCategory(
                            effectiveCategory,
                            editingProduct
                              ? list.filter((p) => p.id !== editingProduct.id)
                              : list
                          )
                        );
                      })
                      .catch(() => setSku(autoCategorySku));
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div>
              <Label htmlFor="unified-unit">Satuan *</Label>
              <Select value={unit} onValueChange={setUnit}>
                <SelectTrigger id="unified-unit" className="mt-1">
                  <SelectValue placeholder="Pilih Satuan" />
                </SelectTrigger>
                <SelectContent>
                  {STANDARD_UNIT_OPTIONS.map((u) => (
                    <SelectItem key={u} value={u}>
                      {u}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="unified-buy-price">Harga Modal / Beli (Rp) *</Label>
              <Input
                id="unified-buy-price"
                type="number"
                min="0"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                placeholder="cth: 250000"
                className="mt-1"
                required
              />
            </div>

            <div>
              <Label htmlFor="unified-sell-price">Harga Jual (Rp) *</Label>
              <Input
                id="unified-sell-price"
                type="number"
                min="0"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="cth: 350000"
                className="mt-1"
                required
              />
            </div>

            <div>
              <Label htmlFor="unified-stock">
                {isEditing ? "Stok Saat Ini" : "Stok Awal"}
              </Label>
              <Input
                id="unified-stock"
                type="number"
                min="0"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="mt-1"
              />
              {mode !== "inventory" && (
                <p className="text-[11px] text-muted-foreground mt-1">
                  Default 0 jika barang belum tersedia di gudang.
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="unified-min-stock">Min. Alert Stok</Label>
              <Input
                id="unified-min-stock"
                type="number"
                min="0"
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="mt-1"
              />
            </div>

            {mode !== "inventory" && (
              <div className="sm:col-span-2">
                <Label htmlFor="unified-qty">Jumlah (Qty) yang Ditambahkan ke Dokumen *</Label>
                <Input
                  id="unified-qty"
                  type="number"
                  min="1"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="mt-1"
                  required
                />
              </div>
            )}
          </>
        )}
      </div>

      <DialogFooter className="pt-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
            Batal
          </Button>
        )}
        <Button type="submit" disabled={saving}>
          {saving ? (
            "Menyimpan..."
          ) : isEditing ? (
            "Simpan Perubahan"
          ) : mode === "inventory" ? (
            <>
              <Package className="h-4 w-4 mr-1.5" /> Simpan ke Master Stok
            </>
          ) : (
            <>
              <Package className="h-4 w-4 mr-1.5" /> Simpan ke Stok & Tambahkan Item
            </>
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

interface UnifiedInventoryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: UnifiedInventoryMode;
  editingProduct?: FinanceProduct | null;
  defaultQuantity?: number;
  defaultCategory?: string;
  title?: string;
  description?: string;
  onSuccess: (product: FinanceProduct, quantity?: number) => void | Promise<void>;
}

export function UnifiedInventoryModal({
  open,
  onOpenChange,
  mode = "inventory",
  editingProduct = null,
  defaultQuantity = 1,
  defaultCategory,
  title,
  description,
  onSuccess,
}: UnifiedInventoryModalProps) {
  const defaultTitle =
    editingProduct && mode === "inventory"
      ? "Edit Item Master Stok"
      : mode === "ticket_estimation"
      ? "Input Barang / Jasa Baru ke Estimasi & Master Stok"
      : mode === "quotation_goods"
      ? "Input Barang / Jasa Baru ke Penawaran & Master Stok"
      : "Tambah Barang / Jasa Baru";

  const defaultDesc =
    mode === "inventory"
      ? "Gunakan 6 kategori baku. Opsi Lainnya mendukung nama kategori kustom dan opsi Jasa menyesuaikan form khusus layanan servis."
      : "Item baru langsung tersimpan otomatis ke Master Stok Barang (stok 0 jika barang belum tersedia) dan langsung dimasukkan ke daftar.";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title || defaultTitle}</DialogTitle>
          <DialogDescription>{description || defaultDesc}</DialogDescription>
        </DialogHeader>
        <UnifiedInventoryForm
          mode={mode}
          editingProduct={editingProduct}
          defaultQuantity={defaultQuantity}
          defaultCategory={defaultCategory}
          onCancel={() => onOpenChange(false)}
          onSuccess={async (prod, qty) => {
            await onSuccess(prod, qty);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
