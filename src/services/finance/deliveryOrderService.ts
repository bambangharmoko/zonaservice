import { supabase } from "@/integrations/supabase/client";
import { runSupabaseQuery, withRetry } from "@/lib/resilientFetch";
import {
  assertCurrentUserIsTechnician,
  buildDocumentPrefix,
  DEFAULT_FINANCE_SETTINGS,
  DEFAULT_PRODUCTS,
  formatDateDDMMYYYY,
  generateNextSkuForCategory,
  getDeliveryOrderTransactionType,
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
export const deliveryOrderService = {
  // ─── Surat Jalan / Delivery Orders (A4) ───
  async generateDeliveryOrderNumber(options?: {
    transactionType?: InvoiceTransactionType | null;
    sourceNumber?: string | null;
    date?: Date;
  }): Promise<string> {
    const catCode = getDocumentCategoryCode(
      options?.sourceNumber,
      options?.transactionType || "penjualan"
    );
    const prefix = buildDocumentPrefix("SJ", catCode, options?.date || new Date());
    const codes: Array<string | null | undefined> = [];

    try {
      const { data } = await supabase
        .from("finance_delivery_orders" as any)
        .select("delivery_number")
        .ilike("delivery_number", `${prefix}%`);
      if (Array.isArray(data)) {
        data.forEach((row: any) => codes.push(row?.delivery_number));
      }
    } catch {
      // ignore and rely on local fallback
    }

    const local = getLocal<FinanceDeliveryOrder[]>(STORAGE_KEYS.DELIVERY_ORDERS, []);
    local.forEach((d) => codes.push(d.delivery_number));

    const seq = getNextSequenceForPrefix(codes, prefix);
    return `${prefix}${seq}`;
  },

  async getDeliveryOrders(): Promise<FinanceDeliveryOrder[]> {
    try {
      const rows = await runSupabaseQuery(async () =>
        supabase
          .from("finance_delivery_orders" as any)
          .select("*")
          .order("created_at", { ascending: false })
      );

      if (rows && Array.isArray(rows) && rows.length > 0) {
        const mapped: FinanceDeliveryOrder[] = (rows as unknown as FinanceDeliveryOrder[]).map((r): FinanceDeliveryOrder => {
          const items = Array.isArray(r.items) ? r.items : [];
          return {
            ...r,
            items,
            delivery_category: getDeliveryOrderTransactionType({ ...r, items }),
          };
        });
        setLocal(STORAGE_KEYS.DELIVERY_ORDERS, mapped);
        return mapped;
      }
      return getLocal<FinanceDeliveryOrder[]>(STORAGE_KEYS.DELIVERY_ORDERS, []);
    } catch {
      return getLocal<FinanceDeliveryOrder[]>(STORAGE_KEYS.DELIVERY_ORDERS, []);
    }
  },

  async getDeliveryOrderByInvoice(
    invoiceIdOrNumber: { invoiceId?: string | null; invoiceNumber?: string | null }
  ): Promise<FinanceDeliveryOrder | null> {
    const { invoiceId, invoiceNumber } = invoiceIdOrNumber;
    if (!invoiceId && !invoiceNumber) return null;
    const all = await this.getDeliveryOrders();
    return (
      all.find(
        (d) =>
          (invoiceId && d.invoice_id === invoiceId) ||
          (invoiceNumber && (d.invoice_number === invoiceNumber || d.source_number === invoiceNumber))
      ) || null
    );
  },

  async getDeliveryOrderBySource(source: {
    invoiceId?: string | null;
    quotationId?: string | null;
    sourceNumber?: string | null;
  }): Promise<FinanceDeliveryOrder | null> {
    const { invoiceId, quotationId, sourceNumber } = source;
    if (!invoiceId && !quotationId && !sourceNumber) return null;
    const all = await this.getDeliveryOrders();
    return (
      all.find(
        (d) =>
          (invoiceId && d.invoice_id === invoiceId) ||
          (quotationId && d.quotation_id === quotationId) ||
          (sourceNumber &&
            (d.source_number === sourceNumber ||
              d.invoice_number === sourceNumber ||
              d.quotation_number === sourceNumber))
      ) || null
    );
  },

  buildDefaultDeliveryItemsFromInvoice(
    invoice: FinanceInvoice,
    productsPool: FinanceProduct[] = []
  ): FinanceDeliveryOrderItem[] {
    const prodById = new Map(productsPool.map((p) => [p.id, p]));
    const prodByName = new Map(
      productsPool.map((p) => [p.name.toLowerCase().trim(), p])
    );

    return (invoice.items || []).map((item) => {
      const matchedProd =
        (item.product_id && prodById.get(item.product_id)) ||
        prodByName.get((item.product_name || "").toLowerCase().trim());

      const isServiceLine = /^Jasa\s+(Servis|Perbaikan)/i.test(item.product_name || "");
      return {
        sku: item.sku || matchedProd?.sku || (isServiceLine ? "SVC" : "-"),
        description: item.product_name,
        quantity: Math.max(1, Number(item.quantity) || 1),
        unit: item.unit || matchedProd?.unit || (isServiceLine ? "Jasa" : "Pcs"),
        serial_number: item.serial_number || (isServiceLine && invoice.device_info ? invoice.device_info : ""),
        notes: item.is_from_ticket
          ? "Sparepart Terpasang (Servis)"
          : isServiceLine && invoice.ticket_number
          ? `Tiket #${invoice.ticket_number}`
          : "",
      };
    });
  },

  buildDefaultDeliveryItemsFromQuotation(
    quote: FinanceQuotation,
    productsPool: FinanceProduct[] = []
  ): FinanceDeliveryOrderItem[] {
    const prodById = new Map(productsPool.map((p) => [p.id, p]));
    const prodByName = new Map(
      productsPool.map((p) => [p.name.toLowerCase().trim(), p])
    );

    return (quote.items || []).map((item) => {
      const matchedProd =
        (item.product_id && prodById.get(item.product_id)) ||
        prodByName.get((item.description || "").toLowerCase().trim());

      const isServiceLine = Boolean(
        !item.is_sparepart &&
          (quote.quotation_type === "service" || /^Jasa\s+(Servis|Perbaikan)/i.test(item.description || ""))
      );
      return {
        sku: matchedProd?.sku || (isServiceLine ? "SVC" : "-"),
        description: item.description,
        quantity: Math.max(1, Number(item.quantity) || 1),
        unit: item.unit || matchedProd?.unit || (isServiceLine ? "Jasa" : "Pcs"),
        serial_number: isServiceLine && quote.serial_number ? quote.serial_number : "",
        notes: quote.ticket_number
          ? `Tiket #${quote.ticket_number}`
          : isServiceLine && quote.device_info
          ? quote.device_info
          : "",
      };
    });
  },

  async saveDeliveryOrder(payload: {
    id?: string;
    delivery_category?: InvoiceTransactionType | null;
    source_type?: DeliveryOrderSourceType;
    invoice_id?: string | null;
    invoice_number?: string | null;
    quotation_id?: string | null;
    quotation_number?: string | null;
    source_number?: string | null;
    delivery_date?: string;
    recipient_name: string;
    recipient_company?: string | null;
    delivery_address?: string | null;
    contact_person?: string | null;
    contact_phone?: string | null;
    courier_name?: string | null;
    notes?: string | null;
    items: FinanceDeliveryOrderItem[];
    created_by?: string | null;
    author_name?: string | null;
  }): Promise<FinanceDeliveryOrder> {
    const now = new Date().toISOString();
    const resolvedSourceNum =
      payload.source_number?.trim() ||
      payload.invoice_number?.trim() ||
      payload.quotation_number?.trim() ||
      "-";
    const resolvedSourceType: DeliveryOrderSourceType =
      payload.source_type ||
      (payload.quotation_id || payload.quotation_number ? "quotation" : "invoice");

    const existing = payload.id
      ? (await this.getDeliveryOrders()).find((d) => d.id === payload.id) || null
      : await this.getDeliveryOrderBySource({
          invoiceId: payload.invoice_id,
          quotationId: payload.quotation_id,
          sourceNumber: resolvedSourceNum,
        });

    const resolvedDeliveryCategory: InvoiceTransactionType =
      payload.delivery_category === "jasa"
        ? "jasa"
        : payload.delivery_category === "penjualan"
        ? "penjualan"
        : getDeliveryOrderTransactionType({
            delivery_category: existing?.delivery_category || null,
            delivery_number: existing?.delivery_number || "",
            source_number: resolvedSourceNum,
            invoice_number: payload.invoice_number,
            quotation_number: payload.quotation_number,
            items: payload.items || [],
          });

    const delivery_number =
      existing?.delivery_number ||
      (await this.generateDeliveryOrderNumber({
        transactionType: resolvedDeliveryCategory,
        sourceNumber: resolvedSourceNum,
      }));

    const record: FinanceDeliveryOrder = {
      id: existing?.id || `sj-${Date.now()}`,
      delivery_number,
      delivery_category: resolvedDeliveryCategory,
      source_type: resolvedSourceType,
      invoice_id: payload.invoice_id ?? existing?.invoice_id ?? null,
      invoice_number: payload.invoice_number ?? existing?.invoice_number ?? null,
      quotation_id: payload.quotation_id ?? existing?.quotation_id ?? null,
      quotation_number: payload.quotation_number ?? existing?.quotation_number ?? null,
      source_number: resolvedSourceNum,
      delivery_date: payload.delivery_date || existing?.delivery_date || now,
      recipient_name: payload.recipient_name.trim() || "Pelanggan",
      recipient_company: payload.recipient_company?.trim() || null,
      delivery_address: payload.delivery_address?.trim() || null,
      contact_person: payload.contact_person?.trim() || payload.recipient_name.trim() || null,
      contact_phone: payload.contact_phone?.trim() || null,
      courier_name: payload.courier_name?.trim() || null,
      notes: payload.notes?.trim() || null,
      items: payload.items || [],
      created_by: payload.created_by ?? existing?.created_by ?? null,
      author_name: payload.author_name?.trim() || existing?.author_name || null,
      created_at: existing?.created_at || now,
      updated_at: now,
    };

    try {
      const dbPayload: Record<string, any> = {
        delivery_number: record.delivery_number,
        delivery_category: record.delivery_category,
        source_type: record.source_type,
        invoice_id:
          record.invoice_id && !record.invoice_id.startsWith("inv-")
            ? record.invoice_id
            : null,
        invoice_number: record.invoice_number,
        quotation_id:
          record.quotation_id && !record.quotation_id.startsWith("quote-")
            ? record.quotation_id
            : null,
        quotation_number: record.quotation_number,
        source_number: record.source_number,
        delivery_date: record.delivery_date,
        recipient_name: record.recipient_name,
        recipient_company: record.recipient_company,
        delivery_address: record.delivery_address,
        contact_person: record.contact_person,
        contact_phone: record.contact_phone,
        courier_name: record.courier_name,
        notes: record.notes,
        items: record.items as any,
        created_by: record.created_by,
        author_name: record.author_name,
        updated_at: now,
      };

      if (existing && !existing.id.startsWith("sj-")) {
        let { data: updated, error } = await supabase
          .from("finance_delivery_orders" as any)
          .update(dbPayload)
          .eq("id", existing.id)
          .select()
          .single();
        if (error && /delivery_category/i.test(error.message || "")) {
          const fallbackPayload = { ...dbPayload };
          delete fallbackPayload.delivery_category;
          const retry = await supabase
            .from("finance_delivery_orders" as any)
            .update(fallbackPayload)
            .eq("id", existing.id)
            .select()
            .single();
          updated = retry.data;
          error = retry.error;
        }
        if (!error && updated) {
          record.id = (updated as any).id;
        }
      } else {
        let { data: inserted, error } = await supabase
          .from("finance_delivery_orders" as any)
          .insert([dbPayload])
          .select()
          .single();
        if (error && /delivery_category/i.test(error.message || "")) {
          const fallbackPayload = { ...dbPayload };
          delete fallbackPayload.delivery_category;
          const retry = await supabase
            .from("finance_delivery_orders" as any)
            .insert([fallbackPayload])
            .select()
            .single();
          inserted = retry.data;
          error = retry.error;
        }
        if (!error && inserted) {
          record.id = (inserted as any).id;
        }
      }
    } catch (err) {
      console.warn("Supabase saveDeliveryOrder fallback to localStorage:", err);
    }

    const local = getLocal<FinanceDeliveryOrder[]>(STORAGE_KEYS.DELIVERY_ORDERS, []);
    const existsIdx = local.findIndex(
      (d) => d.id === record.id || d.delivery_number === record.delivery_number
    );
    const updatedLocal =
      existsIdx >= 0
        ? local.map((d, i) => (i === existsIdx ? record : d))
        : [record, ...local];
    setLocal(STORAGE_KEYS.DELIVERY_ORDERS, updatedLocal);

    if (!existing) {
      let linkedTicketNumber: string | null = null;
      let linkedTicketId: string | null = null;
      if (record.invoice_id) {
        const matchedInv = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []).find(
          (inv) => inv.id === record.invoice_id || inv.invoice_number === record.invoice_number
        );
        linkedTicketId = matchedInv?.ticket_id || null;
        linkedTicketNumber = matchedInv?.ticket_number || null;
      } else if (record.quotation_id) {
        const matchedQuote = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []).find(
          (q) => q.id === record.quotation_id || q.quotation_number === record.quotation_number
        );
        linkedTicketId = matchedQuote?.ticket_id || null;
        linkedTicketNumber = matchedQuote?.ticket_number || null;
      }
      void supabase.functions
        .invoke("notify-staff-update", {
          body: {
            action: "finance_event",
            order_id: linkedTicketId,
            ticket_number: linkedTicketNumber,
            updated_by: record.created_by || null,
            finance_event: {
              event_type: "delivery_order_created",
              document_id: record.id,
              document_number: record.delivery_number,
              customer_name: record.recipient_company || record.recipient_name,
              grand_total: 0,
              finance_url: `/dashboard/finance/documents?tab=surat_jalan&sjId=${encodeURIComponent(
                record.id
              )}`,
            },
          },
        })
        .catch((err) => console.warn("Push notification on delivery_order_created failed:", err));
    }

    return record;
  },
};
