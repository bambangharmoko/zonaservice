import { supabase } from "@/integrations/supabase/client";
import { runSupabaseQuery, withRetry } from "@/lib/resilientFetch";
import {
  assertCurrentUserCanEditTicketEstimation,
  buildDocumentPrefix,
  DEFAULT_FINANCE_SETTINGS,
  DEFAULT_PRODUCTS,
  formatDateDDMMYYYY,
  generateNextSkuForCategory,
  getDocumentCategoryCode,
  getLocal,
  getNextSequenceForPrefix,
  normalizeLegacyBankSettings,
  normalizePhoneForMatch,
  resolveActorIdentities,
  resolveInvoiceDocumentCategory,
  resolveInvoiceDocumentFormat,
  setLocal,
  STORAGE_KEYS,
  type DeliveryOrderSourceType,
  type DocumentCategoryCode,
  type FinanceDeliveryOrder,
  type FinanceDeliveryOrderItem,
  type FinanceExpense,
  type FinanceInvoice,
  type FinanceInvoiceItem,
  type FinanceProduct,
  type FinanceQuotation,
  type FinanceQuotationItem,
  type FinanceSavedCustomer,
  type FinanceSettings,
  type FinanceStockLog,
  type InvoiceDocumentCategory,
  type InvoiceDocumentFormat,
  type InvoiceQueryFilters,
  type InvoiceTransactionType,
  type TicketSparepart,
  filterInvoicesByParams,
} from "./shared";
export const inventoryService = {
  // ─── Products ───
  async getProducts(): Promise<FinanceProduct[]> {
    try {
      const data = await runSupabaseQuery(async () =>
        supabase
          .from("finance_products" as any)
          .select("*")
          .order("name", { ascending: true })
      );

      if (Array.isArray(data)) {
        const localCached = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, []);
        const cachedById = new Map(localCached.map((p) => [p.id, p]));
        const list = (data as unknown as FinanceProduct[]).map((p) => ({
          ...p,
          is_service: Boolean(
            p.is_service ?? cachedById.get(p.id)?.is_service ?? p.category === "Jasa"
          ),
        }));
        setLocal(STORAGE_KEYS.PRODUCTS, list);
        return list;
      }

      const local = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, []);
      if (local.length > 0) return local;

      setLocal(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
      return DEFAULT_PRODUCTS;
    } catch (err: any) {
      if (err?.code === "42501" || /row-level security|permission denied/i.test(err?.message || "")) {
        throw new Error(
          "Akses ditolak saat memuat Master Stok Barang. Pastikan migrasi database RLS terbaru sudah dijalankan."
        );
      }
      return getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
    }
  },

  async createProduct(payload: Omit<FinanceProduct, "id" | "created_at" | "updated_at">): Promise<FinanceProduct> {
    const now = new Date().toISOString();
    const trimmedName = payload.name?.trim() || "";
    if (!trimmedName) {
      throw new Error("Nama barang / jasa wajib diisi.");
    }
    const resolvedCategory = payload.category?.trim() || (payload.is_service ? "Jasa" : "Sparepart");
    const isService = Boolean(payload.is_service || resolvedCategory.toLowerCase() === "jasa");
    let workingProducts = await this.getProducts().catch(() => [] as FinanceProduct[]);

    const manualSku = payload.sku?.trim() || "";
    if (manualSku) {
      const duplicate = workingProducts.find(
        (p) => (p.sku || "").trim().toLowerCase() === manualSku.toLowerCase()
      );
      if (duplicate) {
        throw new Error(
          `Kode / SKU "${manualSku}" sudah dipakai oleh "${duplicate.name}" (Kategori: ${duplicate.category}). Gunakan kode yang berbeda.`
        );
      }
    }

    const basePayload: Omit<FinanceProduct, "id" | "created_at" | "updated_at"> = {
      ...payload,
      name: trimmedName,
      category: resolvedCategory,
      sku: manualSku,
      purchase_price: isService ? 0 : Math.max(0, Number(payload.purchase_price) || 0),
      selling_price: Math.max(0, Number(payload.selling_price) || 0),
      stock: isService ? 0 : Math.max(0, Number(payload.stock) || 0),
      min_stock: isService ? 0 : Math.max(0, Number(payload.min_stock) || 0),
      unit: isService ? (payload.unit?.trim() || "Jasa") : payload.unit?.trim() || "Pcs",
      is_service: isService,
      description: payload.description?.trim() || null,
    };

    const maxAttempts = manualSku ? 1 : 5;
    let data: any = null;
    let error: any = null;
    let finalSkuUsed = manualSku;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      finalSkuUsed =
        manualSku || generateNextSkuForCategory(resolvedCategory, workingProducts);

      const insertRow: any = {
        ...basePayload,
        sku: finalSkuUsed,
        updated_at: now,
      };

      const res = await supabase
        .from("finance_products" as any)
        .insert([insertRow])
        .select()
        .single();
      data = res.data;
      error = res.error;

      if (error && /is_service|description/i.test(error.message || "")) {
        if (/is_service/i.test(error.message || "")) delete insertRow.is_service;
        if (/description/i.test(error.message || "")) delete insertRow.description;
        const retry = await supabase
          .from("finance_products" as any)
          .insert([insertRow])
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (!error) break;

      const isDuplicateKey =
        error.code === "23505" || /duplicate key/i.test(error.message || "");
      if (!manualSku && isDuplicateKey && attempt < maxAttempts) {
        const refreshed = await this.getProducts().catch(() => workingProducts);
        workingProducts = [
          ...refreshed,
          { sku: finalSkuUsed, category: resolvedCategory } as FinanceProduct,
        ];
        continue;
      }
      break;
    }

    if (error) {
      if (error.code === "42501" || /permission|policy|row-level security/i.test(error.message || "")) {
        throw new Error(
          "Akses ditolak (RLS): Akun Anda belum memiliki izin menyimpan item ke Master Stok Barang di cloud. Jalankan migrasi SQL terbaru terlebih dahulu."
        );
      }
      if (error.code === "23505" || /duplicate key/i.test(error.message || "")) {
        throw new Error(
          `Kode / SKU "${finalSkuUsed}" sudah terdaftar di Master Stok Barang. Gunakan kode yang berbeda.`
        );
      }
      throw new Error(error.message || "Gagal menyimpan barang/jasa ke database cloud.");
    }

    if (!data) {
      throw new Error("Server tidak mengembalikan data barang/jasa yang baru disimpan.");
    }

    const created: FinanceProduct = {
      ...(data as unknown as FinanceProduct),
      is_service: isService,
      unit: (data as any).unit || basePayload.unit,
      description: (data as any).description ?? basePayload.description ?? null,
    };

    const local = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
    setLocal(STORAGE_KEYS.PRODUCTS, [created, ...local.filter((p) => p.id !== created.id)]);

    // Create initial stock log if physical and stock > 0
    if (!isService && basePayload.stock > 0) {
      await this.logStockMovement({
        product_id: created.id,
        product_name: created.name,
        type: "in",
        quantity: basePayload.stock,
        current_stock: basePayload.stock,
        notes: "Stok awal produk baru",
      });
    }

    return created;
  },

  async bulkImportProducts(
    items: Array<Omit<FinanceProduct, "id" | "created_at" | "updated_at">>
  ): Promise<FinanceProduct[]> {
    if (!items.length) return [];

    const existingProducts = await this.getProducts().catch(() => [] as FinanceProduct[]);
    const workingList: Array<{ sku?: string | null; category?: string | null; name?: string }> =
      existingProducts.map((p) => ({ sku: p.sku, category: p.category, name: p.name }));

    const usedSkus = new Set(
      workingList.map((p) => (p.sku || "").trim().toLowerCase()).filter(Boolean)
    );
    const usedNames = new Set(
      workingList.map((p) => (p.name || "").trim().toLowerCase()).filter(Boolean)
    );

    const now = new Date().toISOString();
    const preparedRows: Array<Omit<FinanceProduct, "id" | "created_at" | "updated_at"> & { updated_at: string }> = [];

    for (const item of items) {
      const trimmedName = (item.name || "").trim();
      const normName = trimmedName.toLowerCase();
      if (!trimmedName) {
        throw new Error("Terdapat baris dengan Nama Barang kosong.");
      }
      if (usedNames.has(normName)) {
        throw new Error(`Nama barang "${trimmedName}" sudah terdaftar di Master Stok atau duplikat dalam file.`);
      }

      const category = (item.category || "Sparepart").trim() || "Sparepart";
      const isService = Boolean(item.is_service || category.toLowerCase() === "jasa");
      const manualSku = (item.sku || "").trim();

      if (manualSku && usedSkus.has(manualSku.toLowerCase())) {
        throw new Error(`Kode / SKU "${manualSku}" sudah terdaftar di Master Stok atau duplikat dalam file.`);
      }

      const finalSku = manualSku || generateNextSkuForCategory(category, workingList);
      usedSkus.add(finalSku.toLowerCase());
      usedNames.add(normName);
      workingList.push({ sku: finalSku, category, name: trimmedName });

      preparedRows.push({
        sku: finalSku,
        name: trimmedName,
        category,
        purchase_price: isService ? 0 : Math.max(0, Number(item.purchase_price) || 0),
        selling_price: Math.max(0, Number(item.selling_price) || 0),
        stock: isService ? 0 : Math.max(0, Math.trunc(Number(item.stock) || 0)),
        min_stock: isService ? 0 : Math.max(0, Math.trunc(Number(item.min_stock) || 0)),
        unit: isService ? "Jasa" : (item.unit || "").trim() || "Pcs",
        is_service: isService,
        description: item.description ? item.description.trim() : null,
        updated_at: now,
      });
    }

    const insertedProducts: FinanceProduct[] = [];
    const chunkSize = 50;

    for (let i = 0; i < preparedRows.length; i += chunkSize) {
      const chunk = preparedRows.slice(i, i + chunkSize);
      let { data, error } = await supabase
        .from("finance_products" as any)
        .insert(chunk as any)
        .select();

      if (error && /is_service/i.test(error.message || "")) {
        const legacyChunk = chunk.map(({ is_service: _drop, ...rest }) => rest);
        const retry = await supabase
          .from("finance_products" as any)
          .insert(legacyChunk as any)
          .select();
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        if (error.code === "23505" || /duplicate key/i.test(error.message || "")) {
          throw new Error("Terdapat Kode SKU yang bentrok dengan database. Periksa ulang kolom Kode_SKU.");
        }
        if (error.code === "42501" || /permission|policy/i.test(error.message || "")) {
          throw new Error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan mengimpor stok barang.");
        }
        throw new Error(error.message || "Gagal menyimpan data import stok barang ke database.");
      }

      const chunkInserted = ((data || []) as unknown as FinanceProduct[]).map((row, idx) => ({
        ...row,
        is_service: Boolean(row.is_service ?? chunk[idx]?.is_service ?? row.category === "Jasa"),
      }));
      insertedProducts.push(...chunkInserted);
    }

    const stockLogsForDb = insertedProducts
      .filter((p) => !(p.is_service || p.category === "Jasa") && p.stock > 0)
      .map((p) => ({
        product_id: p.id,
        type: "in",
        quantity: p.stock,
        current_stock: p.stock,
        notes: "Stok awal import Excel",
      }));

    if (stockLogsForDb.length > 0) {
      try {
        await supabase.from("finance_stock_logs" as any).insert(stockLogsForDb);
      } catch (err) {
        console.warn("Gagal mencatat histori stok batch:", err);
      }
    }

    const local = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
    setLocal(STORAGE_KEYS.PRODUCTS, [...insertedProducts, ...local]);

    return insertedProducts;
  },

  async updateProduct(id: string, updates: Partial<FinanceProduct>): Promise<FinanceProduct> {
    const now = new Date().toISOString();
    const isService =
      updates.is_service !== undefined
        ? Boolean(updates.is_service)
        : updates.category !== undefined
        ? updates.category === "Jasa"
        : undefined;

    const existingProducts = await this.getProducts().catch(() => [] as FinanceProduct[]);
    const currentItem = existingProducts.find((p) => p.id === id);
    const nextCategory = updates.category ?? currentItem?.category ?? "Sparepart";

    let resolvedSku = updates.sku !== undefined ? updates.sku?.trim() || null : undefined;
    if (resolvedSku) {
      const duplicate = existingProducts.find(
        (p) => p.id !== id && (p.sku || "").trim().toLowerCase() === resolvedSku!.toLowerCase()
      );
      if (duplicate) {
        throw new Error(
          `Kode / SKU "${resolvedSku}" sudah dipakai oleh "${duplicate.name}" (Kategori: ${duplicate.category}).`
        );
      }
    } else if (
      updates.sku === null ||
      (updates.category &&
        currentItem?.category &&
        updates.category.toLowerCase() !== currentItem.category.toLowerCase() &&
        updates.sku === undefined)
    ) {
      resolvedSku = generateNextSkuForCategory(
        nextCategory,
        existingProducts.filter((p) => p.id !== id)
      );
    }

    const normalizedUpdates: Partial<FinanceProduct> = {
      ...updates,
      ...(resolvedSku !== undefined ? { sku: resolvedSku } : {}),
      ...(typeof isService === "boolean" ? { is_service: isService } : {}),
    };
    const updateRow: any = { ...normalizedUpdates, updated_at: now };
    let { data, error } = await supabase
      .from("finance_products" as any)
      .update(updateRow)
      .eq("id", id)
      .select()
      .single();

    if (error && /is_service|description/i.test(error.message || "")) {
      if (/is_service/i.test(error.message || "")) delete updateRow.is_service;
      if (/description/i.test(error.message || "")) delete updateRow.description;
      const retry = await supabase
        .from("finance_products" as any)
        .update(updateRow)
        .eq("id", id)
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      if (error.code === "42501" || /permission|policy|row-level security/i.test(error.message || "")) {
        throw new Error(
          "Akses ditolak (RLS): Akun Anda belum memiliki izin memperbarui item di Master Stok Barang."
        );
      }
      if (error.code === "23505" || /duplicate key/i.test(error.message || "")) {
        throw new Error("Kode / SKU bentrok dengan item lain di Master Stok Barang.");
      }
      throw new Error(error.message || "Gagal memperbarui data barang/jasa di database cloud.");
    }

    if (!data) {
      throw new Error("Produk tidak ditemukan di database.");
    }

    const updated: FinanceProduct = {
      ...(data as unknown as FinanceProduct),
      is_service:
        typeof isService === "boolean"
          ? isService
          : Boolean((data as any)?.is_service ?? (data as any)?.category === "Jasa"),
    };

    const local = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
    setLocal(STORAGE_KEYS.PRODUCTS, local.map((p) => (p.id === id ? updated : p)));
    return updated;
  },

  async deleteProduct(id: string): Promise<void> {
    const { error } = await supabase.from("finance_products" as any).delete().eq("id", id);
    if (error) {
      if (error.code === "42501" || /permission|policy|row-level security/i.test(error.message || "")) {
        throw new Error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan menghapus item stok.");
      }
      throw new Error(error.message || "Gagal menghapus item dari Master Stok Barang.");
    }
    const local = getLocal<FinanceProduct[]>(STORAGE_KEYS.PRODUCTS, DEFAULT_PRODUCTS);
    setLocal(STORAGE_KEYS.PRODUCTS, local.filter((p) => p.id !== id));
  },

  async adjustStock(
    productId: string,
    delta: number,
    type: FinanceStockLog["type"],
    notes?: string
  ): Promise<FinanceProduct> {
    const products = await this.getProducts();
    const product = products.find((p) => p.id === productId);
    if (!product) throw new Error("Produk tidak ditemukan");

    if (product.is_service || product.category === "Jasa" || delta === 0) {
      return product;
    }

    const newStock = Math.max(0, product.stock + delta);
    const updated = await this.updateProduct(productId, { stock: newStock });

    await this.logStockMovement({
      product_id: productId,
      product_name: product.name,
      type,
      quantity: Math.abs(delta),
      current_stock: newStock,
      notes: notes || (delta > 0 ? "Penambahan stok / kulakan" : "Pengurangan / penyesuaian stok"),
    });

    return updated;
  },

  // ─── Stock Logs ───
  async getStockLogs(productId?: string): Promise<FinanceStockLog[]> {
    try {
      const data = await runSupabaseQuery(async () => {
        let query = supabase
          .from("finance_stock_logs" as any)
          .select("*")
          .order("created_at", { ascending: false });
        if (productId) query = query.eq("product_id", productId);
        return query;
      });

      if (data && data.length > 0) {
        const logs = data as unknown as FinanceStockLog[];
        if (!productId) setLocal(STORAGE_KEYS.STOCK_LOGS, logs);
        return logs;
      }

      const local = getLocal<FinanceStockLog[]>(STORAGE_KEYS.STOCK_LOGS, []);
      return productId ? local.filter((l) => l.product_id === productId) : local;
    } catch {
      const local = getLocal<FinanceStockLog[]>(STORAGE_KEYS.STOCK_LOGS, []);
      return productId ? local.filter((l) => l.product_id === productId) : local;
    }
  },

  async logStockMovement(entry: Omit<FinanceStockLog, "id" | "created_at">): Promise<void> {
    const now = new Date().toISOString();
    const isUuidProductId =
      typeof entry.product_id === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        entry.product_id
      );

    let savedId = `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    let savedCreatedAt = now;

    if (isUuidProductId) {
      try {
        const dbRow: Record<string, any> = {
          product_id: entry.product_id,
          type: entry.type,
          quantity: entry.quantity,
          current_stock: entry.current_stock,
          notes: entry.notes || null,
          reference_id: entry.reference_id || null,
          created_by: (entry as any).created_by || null,
        };
        const { data, error } = await supabase
          .from("finance_stock_logs" as any)
          .insert([dbRow])
          .select()
          .single();
        if (error) {
          console.warn("Gagal menyimpan mutasi stok ke cloud:", error.message);
        } else if (data) {
          savedId = (data as any).id || savedId;
          savedCreatedAt = (data as any).created_at || savedCreatedAt;
        }
      } catch (err) {
        console.warn("Gagal menyimpan mutasi stok:", err);
      }
    }

    const fullLog: FinanceStockLog = {
      id: savedId,
      ...entry,
      created_at: savedCreatedAt,
    };

    const localLogs = getLocal<FinanceStockLog[]>(STORAGE_KEYS.STOCK_LOGS, []);
    setLocal(STORAGE_KEYS.STOCK_LOGS, [fullLog, ...localLogs]);
  },
  // ─── Ticket Sparepart Management (Dashboard Teknisi & Service Billing) ───
  getTicketSpareparts(order: any): TicketSparepart[] {
    if (!order) return [];
    const checks = (order.unit_checks || {}) as Record<string, any>;
    return (checks._used_spareparts || []) as TicketSparepart[];
  },

  async addSparepartToTicket(
    order: { id: string; ticket_number: string; status?: string; unit_checks?: any; estimated_cost?: number | null },
    product: FinanceProduct,
    quantity: number,
    userId?: string
  ): Promise<TicketSparepart[]> {
    await assertCurrentUserCanEditTicketEstimation();
    if (quantity <= 0) throw new Error("Jumlah kuantitas harus minimal 1");

    const isServiceItem = Boolean(product.is_service || product.category === "Jasa");
    const availableStock = Math.max(0, Number(product.stock) || 0);
    // Deduct stock ONLY up to what is actually available in inventory (bypass stock check for empty/new/service items)
    const deductQty = isServiceItem ? 0 : Math.min(availableStock, quantity);

    if (deductQty > 0) {
      await this.adjustStock(
        product.id,
        -deductQty,
        "out",
        `Terpakai di Estimasi/Tiket Servis #${order.ticket_number} (${deductQty} ${product.name})`
      );
    }

    const newPart: TicketSparepart = {
      id: `tsp-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      product_id: product.id,
      product_name: product.name,
      sku: product.sku || null,
      unit: product.unit || (isServiceItem ? "Jasa" : "Pcs"),
      category: product.category,
      is_service: isServiceItem,
      purchase_price: isServiceItem ? 0 : Number(product.purchase_price) || 0,
      selling_price: Number(product.selling_price) || 0,
      quantity,
      status: "approved",
      stock_deducted: deductQty > 0,
      stock_deducted_qty: deductQty,
      added_at: new Date().toISOString(),
      added_by: userId,
    };

    const currentChecks = (order.unit_checks || {}) as Record<string, any>;
    const currentParts = (currentChecks._used_spareparts || []) as TicketSparepart[];
    const existingIndex = currentParts.findIndex(
      (p) => p.product_id === product.id && p.status !== "cancelled"
    );

    const updatedParts =
      existingIndex >= 0
        ? currentParts.map((p, idx) =>
            idx === existingIndex
              ? {
                  ...p,
                  quantity: Number(p.quantity || 0) + quantity,
                  stock_deducted: Boolean(p.stock_deducted) || deductQty > 0,
                  stock_deducted_qty: Number(p.stock_deducted_qty || 0) + deductQty,
                }
              : p
          )
        : [...currentParts, newPart];
    const approvedPartsTotal = updatedParts
      .filter((p) => p.status !== "cancelled")
      .reduce((sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1), 0);
    const laborCost = Number(currentChecks._service_labor_cost ?? 0);
    const nextTotal = approvedPartsTotal + laborCost;

    const updatedChecks = {
      ...currentChecks,
      _used_spareparts: updatedParts,
    };

    const isReadyPickup = ["siap diambil", "siap_diambil"].includes(
      String(order.status || "").trim().toLowerCase()
    );
    const updatePayload: Record<string, any> = {
      unit_checks: updatedChecks as any,
      estimated_cost: nextTotal,
    };
    if (isReadyPickup) {
      updatePayload.final_cost = nextTotal;
      updatePayload.invoice_items = updatedParts
        .filter((p) => p.status !== "cancelled")
        .map((p) => ({
          description: `${p.product_name}${p.quantity > 1 ? ` (x${p.quantity})` : ""}`,
          amount: Number(p.selling_price || 0) * Number(p.quantity || 1),
        }));
    }

    const { error: orderErr } = await supabase
      .from("service_orders")
      .update(updatePayload as any)
      .eq("id", order.id);
    if (orderErr) {
      throw new Error(orderErr.message || "Gagal menyimpan item estimasi ke database.");
    }

    return updatedParts;
  },

  async removeSparepartFromTicket(
    order: { id: string; ticket_number: string; status?: string; unit_checks?: any },
    sparepartId: string
  ): Promise<TicketSparepart[]> {
    await assertCurrentUserCanEditTicketEstimation();
    const currentChecks = (order.unit_checks || {}) as Record<string, any>;
    const currentParts = (currentChecks._used_spareparts || []) as TicketSparepart[];
    const partToRemove = currentParts.find((p) => p.id === sparepartId);

    if (!partToRemove) return currentParts;

    const restoreQty =
      partToRemove.status === "cancelled"
        ? 0
        : partToRemove.stock_deducted_qty !== undefined
        ? Number(partToRemove.stock_deducted_qty) || 0
        : partToRemove.stock_deducted === false || partToRemove.is_service
        ? 0
        : Number(partToRemove.quantity) || 0;

    if (restoreQty > 0 && partToRemove.product_id) {
      await this.adjustStock(
        partToRemove.product_id,
        restoreQty,
        "in",
        `Dihapus dari Tiket Servis #${order.ticket_number} (${restoreQty} ${partToRemove.product_name})`
      );
    }

    const updatedParts = currentParts.filter((p) => p.id !== sparepartId);
    const approvedPartsTotal = updatedParts
      .filter((p) => p.status !== "cancelled")
      .reduce((sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1), 0);
    const laborCost = Number(currentChecks._service_labor_cost ?? 0);
    const nextTotal = approvedPartsTotal + laborCost;
    const updatedChecks = {
      ...currentChecks,
      _used_spareparts: updatedParts,
    };

    const isReadyPickup = ["siap diambil", "siap_diambil"].includes(
      String(order.status || "").trim().toLowerCase()
    );
    const updatePayload: Record<string, any> = {
      unit_checks: updatedChecks as any,
      estimated_cost: nextTotal,
    };
    if (isReadyPickup) {
      updatePayload.final_cost = nextTotal;
      updatePayload.invoice_items = updatedParts
        .filter((p) => p.status !== "cancelled")
        .map((p) => ({
          description: `${p.product_name}${p.quantity > 1 ? ` (x${p.quantity})` : ""}`,
          amount: Number(p.selling_price || 0) * Number(p.quantity || 1),
        }));
    }

    const { error: orderErr } = await supabase
      .from("service_orders")
      .update(updatePayload as any)
      .eq("id", order.id);
    if (orderErr) {
      throw new Error(orderErr.message || "Gagal memperbarui estimasi setelah penghapusan item.");
    }

    return updatedParts;
  },

  async updateTicketSparepartItem(
    order: { id: string; ticket_number: string; status?: string; unit_checks?: any },
    sparepartId: string,
    updates: { quantity: number; selling_price: number }
  ): Promise<TicketSparepart[]> {
    await assertCurrentUserCanEditTicketEstimation();
    const newQty = Math.max(1, Math.trunc(Number(updates.quantity) || 1));
    const newPrice = Math.max(0, Number(updates.selling_price) || 0);

    const currentChecks = (order.unit_checks || {}) as Record<string, any>;
    const currentParts = (currentChecks._used_spareparts || []) as TicketSparepart[];
    const target = currentParts.find((p) => p.id === sparepartId);
    if (!target) {
      throw new Error("Item tidak ditemukan pada daftar estimasi tiket.");
    }

    const oldQty = Math.max(1, Math.trunc(Number(target.quantity) || 1));
    const isActive = target.status !== "cancelled";
    const isPhysicalTracked = Boolean(target.product_id && !target.is_service);
    let nextDeducted = Boolean(target.stock_deducted);
    let nextDeductedQty =
      target.stock_deducted_qty !== undefined
        ? Number(target.stock_deducted_qty) || 0
        : target.stock_deducted === false || target.is_service
        ? 0
        : oldQty;

    if (isActive && isPhysicalTracked && target.product_id && newQty !== oldQty) {
      const qtyDelta = newQty - oldQty;
      if (qtyDelta > 0) {
        const products = await this.getProducts().catch(() => [] as FinanceProduct[]);
        const prod = products.find((p) => p.id === target.product_id);
        const available = Math.max(0, Number(prod?.stock) || 0);
        const extraDeduct = Math.min(available, qtyDelta);
        if (extraDeduct > 0) {
          await this.adjustStock(
            target.product_id,
            -extraDeduct,
            "out",
            `Update Qty (+${extraDeduct}) item ${target.product_name} pada Tiket #${order.ticket_number}`
          );
          nextDeductedQty += extraDeduct;
          nextDeducted = nextDeductedQty > 0;
        }
      } else {
        const returnQty = Math.min(nextDeductedQty, Math.abs(qtyDelta));
        if (returnQty > 0) {
          await this.adjustStock(
            target.product_id,
            returnQty,
            "in",
            `Pengembalian stok (-${returnQty}) item ${target.product_name} pada Tiket #${order.ticket_number}`
          );
          nextDeductedQty = Math.max(0, nextDeductedQty - returnQty);
          nextDeducted = nextDeductedQty > 0;
        }
      }
    }

    const updatedParts = currentParts.map((p) =>
      p.id === sparepartId
        ? {
            ...p,
            quantity: newQty,
            selling_price: newPrice,
            stock_deducted: nextDeducted,
            stock_deducted_qty: nextDeductedQty,
          }
        : p
    );

    const approvedPartsTotal = updatedParts
      .filter((p) => p.status !== "cancelled")
      .reduce((sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1), 0);
    const laborCost = Number(currentChecks._service_labor_cost ?? 0);
    const nextTotal = approvedPartsTotal + laborCost;

    const updatedChecks = {
      ...currentChecks,
      _used_spareparts: updatedParts,
    };

    const isReadyPickup = ["siap diambil", "siap_diambil"].includes(
      String(order.status || "").trim().toLowerCase()
    );
    const updatePayload: Record<string, any> = {
      unit_checks: updatedChecks as any,
      estimated_cost: nextTotal,
    };
    if (isReadyPickup) {
      updatePayload.final_cost = nextTotal;
      updatePayload.invoice_items = updatedParts
        .filter((p) => p.status !== "cancelled")
        .map((p) => ({
          description: `${p.product_name}${p.quantity > 1 ? ` (x${p.quantity})` : ""}`,
          amount: Number(p.selling_price || 0) * Number(p.quantity || 1),
        }));
    }

    const { error: orderErr } = await supabase
      .from("service_orders")
      .update(updatePayload as any)
      .eq("id", order.id);
    if (orderErr) {
      throw new Error(orderErr.message || "Gagal menyimpan perubahan item ke database.");
    }

    return updatedParts;
  },

  async saveTicketActionNote(
    order: { id: string; unit_checks?: any },
    actionNote: string
  ): Promise<Record<string, any>> {
    await assertCurrentUserCanEditTicketEstimation();
    const currentChecks = (order.unit_checks || {}) as Record<string, any>;
    const updatedChecks = {
      ...currentChecks,
      _technician_action_note: actionNote.trim() || null,
    };
    const { error } = await supabase
      .from("service_orders")
      .update({ unit_checks: updatedChecks as any } as any)
      .eq("id", order.id);
    if (error) {
      throw new Error(error.message || "Gagal menyimpan keterangan tindakan perbaikan.");
    }
    return updatedChecks;
  },

  async toggleTicketSparepartStatus(
    order: { id: string; ticket_number: string; unit_checks?: any },
    sparepartId: string,
    nextStatus: "approved" | "cancelled",
    options?: { fromFinanceQuotation?: boolean }
  ): Promise<{ updatedParts: TicketSparepart[]; estimatedCost: number }> {
    if (!options?.fromFinanceQuotation) {
      await assertCurrentUserCanEditTicketEstimation();
    }
    const currentChecks = (order.unit_checks || {}) as Record<string, any>;
    const currentParts = (currentChecks._used_spareparts || []) as TicketSparepart[];
    const target = currentParts.find((p) => p.id === sparepartId);
    if (!target) {
      const existingTotal = currentParts
        .filter((p) => p.status !== "cancelled")
        .reduce((sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1), 0);
      return {
        updatedParts: currentParts,
        estimatedCost: existingTotal + Number(currentChecks._service_labor_cost ?? 0),
      };
    }

    const prevStatus = target.status === "cancelled" ? "cancelled" : "approved";
    if (prevStatus === nextStatus) {
      const existingTotal = currentParts
        .filter((p) => p.status !== "cancelled")
        .reduce((sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1), 0);
      return {
        updatedParts: currentParts,
        estimatedCost: existingTotal + Number(currentChecks._service_labor_cost ?? 0),
      };
    }

    let nextDeducted = Boolean(target.stock_deducted);
    let nextDeductedQty =
      target.stock_deducted_qty !== undefined
        ? Number(target.stock_deducted_qty) || 0
        : target.stock_deducted === false || target.is_service
        ? 0
        : Number(target.quantity) || 0;

    if (nextStatus === "cancelled") {
      if (nextDeductedQty > 0 && target.product_id) {
        try {
          await this.adjustStock(
            target.product_id,
            nextDeductedQty,
            "in",
            `Pengembalian stok pembatalan parsial Tiket #${order.ticket_number} (${nextDeductedQty} ${target.product_name})`
          );
        } catch (err) {
          console.warn("Failed to restore partial cancelled stock:", err);
        }
      }
      nextDeducted = false;
      nextDeductedQty = 0;
    } else if (!target.is_service && target.product_id) {
      try {
        const products = await this.getProducts();
        const prod = products.find((p) => p.id === target.product_id);
        const avail = Math.max(0, Number(prod?.stock) || 0);
        const deduct = Math.min(avail, Number(target.quantity) || 1);
        if (deduct > 0) {
          await this.adjustStock(
            target.product_id,
            -deduct,
            "out",
            `Pengaktifan ulang item Tiket #${order.ticket_number} (${deduct} ${target.product_name})`
          );
          nextDeducted = true;
          nextDeductedQty = deduct;
        }
      } catch (err) {
        console.warn("Failed to re-deduct stock on item restore:", err);
      }
    }

    const updatedParts: TicketSparepart[] = currentParts.map((p) =>
      p.id === sparepartId
        ? {
            ...p,
            status: nextStatus,
            stock_deducted: nextDeducted,
            stock_deducted_qty: nextDeductedQty,
          }
        : p
    );

    const approvedPartsTotal = updatedParts
      .filter((p) => p.status !== "cancelled")
      .reduce((sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1), 0);
    const laborCost = Number(currentChecks._service_labor_cost ?? 0);
    const estimatedCost = approvedPartsTotal + laborCost;

    const updatedChecks: Record<string, any> = {
      ...currentChecks,
      _used_spareparts: updatedParts,
    };

    try {
      await supabase
        .from("service_orders")
        .update({
          unit_checks: updatedChecks as any,
          estimated_cost: estimatedCost,
        })
        .eq("id", order.id);
    } catch (err) {
      console.warn("Failed to persist partial cancellation on service_orders:", err);
    }

    return { updatedParts, estimatedCost };
  },

  async saveTicketServiceAction(
    order: { id: string; unit_checks?: any },
    actionNote: string,
    laborCost: number,
    isPureService?: boolean
  ): Promise<Record<string, any>> {
    await assertCurrentUserCanEditTicketEstimation();
    const currentChecks = (order.unit_checks || {}) as Record<string, any>;
    const updatedChecks = {
      ...currentChecks,
      _technician_action_note: actionNote.trim(),
      _service_labor_cost: laborCost >= 0 ? laborCost : 0,
      ...(typeof isPureService === "boolean"
        ? { _is_pure_service: isPureService }
        : {}),
    };

    const { error } = await supabase
      .from("service_orders")
      .update({
        unit_checks: updatedChecks as any,
        estimated_cost: laborCost >= 0 ? laborCost : 0,
      })
      .eq("id", order.id);

    if (error) {
      throw new Error(error.message || "Gagal menyimpan estimasi jasa ke database");
    }

    return updatedChecks;
  },

  async restoreCancelledTicketSpareparts(
    order: any,
    options?: { skipOrderUpdate?: boolean }
  ): Promise<void> {
    if (!order) return;
    const checks = (order.unit_checks || {}) as Record<string, any>;
    const parts = (checks._used_spareparts || []) as TicketSparepart[];
    if (parts && parts.length > 0) {
      for (const part of parts) {
        const restoreQty =
          part.status === "cancelled"
            ? 0
            : part.stock_deducted_qty !== undefined
            ? Number(part.stock_deducted_qty) || 0
            : part.stock_deducted === false || part.is_service
            ? 0
            : Number(part.quantity) || 0;
        if (part.product_id && restoreQty > 0) {
          try {
            await this.adjustStock(
              part.product_id,
              restoreQty,
              "in",
              `Pengembalian stok pembatalan tiket servis #${order.ticket_number} (${restoreQty} ${part.product_name})`
            );
          } catch (err) {
            console.warn(`Failed to return stock for cancelled ticket item ${part.product_id}:`, err);
          }
        }
      }
    }

    if (options?.skipOrderUpdate) return;

    const updatedChecks = {
      ...checks,
      _used_spareparts: [],
    };

    try {
      await supabase
        .from("service_orders")
        .update({ unit_checks: updatedChecks as any })
        .eq("id", order.id);
    } catch {
      // ignore
    }
  },
};
