import { supabase } from "@/integrations/supabase/client";
import { runSupabaseQuery, withRetry } from "@/lib/resilientFetch";
import {
  assertCurrentUserIsTechnician,
  buildDocumentPrefix,
  DEFAULT_FINANCE_SETTINGS,
  DEFAULT_PRODUCTS,
  formatDateDDMMYYYY,
  generateNextSkuForCategory,
  getDocumentCategoryCode,
  getInvoiceQuotationNumber,
  getInvoiceTicketNumber,
  getInvoiceTransactionType,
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
import { inventoryService } from "./inventoryService";
import { posService } from "./posService";
import { quotationService } from "./quotationService";

export const invoiceService = {
  // ─── Invoices (POS) ───
  async getInvoices(): Promise<FinanceInvoice[]> {
    try {
      const invoices = await runSupabaseQuery(async () =>
        supabase
          .from("finance_invoices" as any)
          .select("*")
          .order("created_at", { ascending: false })
      );

      if (invoices && invoices.length > 0) {
        const items = await runSupabaseQuery(async () =>
          supabase.from("finance_invoice_items" as any).select("*")
        ).catch(() => [] as any[]);

        const itemsMap = (items || []).reduce((acc: any, it: any) => {
          if (!acc[it.invoice_id]) acc[it.invoice_id] = [];
          acc[it.invoice_id].push(it);
          return acc;
        }, {});

        const localCached = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
        const localById = new Map(localCached.map((l) => [l.id, l]));
        const actorMap = await resolveActorIdentities(
          (invoices as any[]).map((inv) => inv.created_by)
        );

        const mapped: FinanceInvoice[] = (invoices as unknown as FinanceInvoice[]).map((inv): FinanceInvoice => {
          const cached = localById.get(inv.id);
          const actor = inv.created_by ? actorMap[inv.created_by] : undefined;
          const resolvedTicketNo =
            inv.ticket_number ||
            cached?.ticket_number ||
            getInvoiceTicketNumber(inv);
          const resolvedQuotationNo =
            inv.quotation_number ||
            cached?.quotation_number ||
            getInvoiceQuotationNumber(inv);
          const resolvedItems =
            itemsMap[inv.id] || inv.items || cached?.items || [];
          const resolvedDocCat = resolveInvoiceDocumentCategory({
            ...inv,
            document_category:
              inv.document_category || cached?.document_category || null,
            document_format:
              inv.document_format || cached?.document_format || null,
            customer_company:
              inv.customer_company || cached?.customer_company || null,
            customer_address:
              inv.customer_address || cached?.customer_address || null,
            quotation_number: resolvedQuotationNo,
            is_tax_active: Boolean(inv.is_tax_active ?? cached?.is_tax_active),
          });
          const resolvedDocFormat: InvoiceDocumentFormat =
            resolvedDocCat === "invoice" ? "invoice_a4" : "struk_a6";
          const resolvedInvoiceType = getInvoiceTransactionType({
            ...inv,
            invoice_type: inv.invoice_type || cached?.invoice_type || null,
            ticket_id: inv.ticket_id || cached?.ticket_id || null,
            ticket_number: resolvedTicketNo,
            quotation_number: resolvedQuotationNo,
            device_info: inv.device_info || cached?.device_info || null,
            items: resolvedItems,
          });
          return {
            ...inv,
            document_category: resolvedDocCat,
            document_format: resolvedDocFormat,
            invoice_type: resolvedInvoiceType,
            quotation_id: inv.quotation_id || cached?.quotation_id || null,
            quotation_number: resolvedQuotationNo,
            ticket_id: inv.ticket_id || cached?.ticket_id || null,
            ticket_number: resolvedTicketNo,
            device_info: inv.device_info || cached?.device_info || null,
            customer_company:
              inv.customer_company || cached?.customer_company || null,
            customer_address:
              inv.customer_address || cached?.customer_address || null,
            is_tax_active: Boolean(inv.is_tax_active ?? cached?.is_tax_active),
            tax_type: inv.tax_type || cached?.tax_type || null,
            tax_rate: inv.tax_rate ?? cached?.tax_rate ?? null,
            tax_amount: inv.tax_amount ?? cached?.tax_amount ?? null,
            tax_operation: inv.tax_operation || cached?.tax_operation || null,
            warranty_duration:
              inv.warranty_duration ?? cached?.warranty_duration ?? null,
            warranty_start_date:
              inv.warranty_start_date || cached?.warranty_start_date || null,
            warranty_end_date:
              inv.warranty_end_date || cached?.warranty_end_date || null,
            warranty_notes: inv.warranty_notes || cached?.warranty_notes || null,
            author_name:
              inv.author_name ||
              actor?.username ||
              cached?.author_name ||
              null,
            items: resolvedItems,
          };
        });
        setLocal(STORAGE_KEYS.INVOICES, mapped);
        return mapped;
      }

      return getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
    } catch {
      return getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
    }
  },

  async queryInvoices(
    params: InvoiceQueryFilters = {}
  ): Promise<FinanceInvoice[]> {
    const all = await this.getInvoices();
    return filterInvoicesByParams(all, params);
  },

  async generateInvoiceNumber(options?: {
    documentCategory?: InvoiceDocumentCategory;
    transactionType?: InvoiceTransactionType;
    date?: Date;
  }): Promise<string> {
    const docCategory: InvoiceDocumentCategory =
      options?.documentCategory === "invoice" ? "invoice" : "struk";
    const txType: InvoiceTransactionType =
      options?.transactionType === "jasa" ? "jasa" : "penjualan";
    const docType = docCategory === "invoice" ? "INV" : "STR";
    const catCode: DocumentCategoryCode = txType === "jasa" ? "SVC" : "BRG";
    const prefix = buildDocumentPrefix(docType, catCode, options?.date || new Date());
    const codes: Array<string | null | undefined> = [];

    try {
      const { data } = await supabase
        .from("finance_invoices" as any)
        .select("invoice_number")
        .ilike("invoice_number", `${prefix}%`);
      if (Array.isArray(data)) {
        data.forEach((row: any) => codes.push(row?.invoice_number));
      }
    } catch {
      // ignore and rely on local fallback
    }

    const local = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
    local.forEach((inv) => codes.push(inv.invoice_number));

    const seq = getNextSequenceForPrefix(codes, prefix);
    return `${prefix}${seq}`;
  },

  async createInvoice(payload: {
    customer_id?: string | null;
    save_customer?: boolean;
    customer_name: string;
    customer_company?: string | null;
    customer_phone?: string;
    customer_address?: string | null;
    document_category?: InvoiceDocumentCategory | null;
    document_format?: InvoiceDocumentFormat | null;
    invoice_type?: InvoiceTransactionType | null;
    quotation_id?: string | null;
    quotation_number?: string | null;
    ticket_id?: string | null;
    ticket_number?: string | null;
    device_info?: string | null;
    warranty_duration?: number | null;
    warranty_notes?: string | null;
    items: {
      product_id?: string | null;
      sku?: string | null;
      product_name: string;
      unit?: string | null;
      serial_number?: string | null;
      purchase_price: number;
      selling_price: number;
      quantity: number;
      is_from_ticket?: boolean;
    }[];
    discount_type: "fixed" | "percent";
    discount_value: number;
    is_tax_active?: boolean;
    tax_type?: string | null;
    tax_rate?: number | null;
    tax_amount?: number | null;
    tax_operation?: "add" | "deduct" | null;
    payment_method: "Tunai" | "Transfer" | "QRIS";
    amount_paid: number;
    notes?: string;
    created_by?: string | null;
    author_name?: string | null;
  }): Promise<FinanceInvoice> {
    // Guard anti-double-invoice for quotation conversions
    if (payload.quotation_id) {
      const existingQuote = await quotationService.getQuotationById(payload.quotation_id);
      if (
        existingQuote &&
        (existingQuote.is_converted ||
          existingQuote.is_invoiced ||
          existingQuote.status === "invoiced") &&
        existingQuote.invoice_id
      ) {
        throw new Error(
          `Penawaran ${existingQuote.quotation_number} sudah diterbitkan nota sebelumnya (${
            existingQuote.invoice_number || existingQuote.invoice_id
          }).`
        );
      }
    }

    // 1. Calculate totals
    const subtotal = payload.items.reduce((sum, item) => sum + item.selling_price * item.quantity, 0);
    const total_hpp = payload.items.reduce((sum, item) => sum + item.purchase_price * item.quantity, 0);

    let total_discount = 0;
    if (payload.discount_type === "percent") {
      total_discount = Math.round((subtotal * (payload.discount_value || 0)) / 100);
    } else {
      total_discount = Math.min(subtotal, payload.discount_value || 0);
    }

    const netAfterDiscount = Math.max(0, subtotal - total_discount);
    const is_tax_active = Boolean(payload.is_tax_active);
    const tax_type = is_tax_active ? (payload.tax_type?.trim() || "PPN") : null;
    const tax_rate = is_tax_active ? Math.max(0, Number(payload.tax_rate) || 0) : 0;
    const tax_operation: "add" | "deduct" =
      payload.tax_operation === "deduct" ? "deduct" : "add";
    const tax_amount = is_tax_active
      ? Math.max(
          0,
          payload.tax_amount !== undefined && payload.tax_amount !== null
            ? Math.round(Number(payload.tax_amount) || 0)
            : Math.round((netAfterDiscount * tax_rate) / 100)
        )
      : 0;

    const grand_total = is_tax_active
      ? tax_operation === "deduct"
        ? Math.max(0, netAfterDiscount - tax_amount)
        : netAfterDiscount + tax_amount
      : netAfterDiscount;

    const amount_paid = payload.payment_method === "Tunai" ? payload.amount_paid : grand_total;
    const change_amount = Math.max(0, amount_paid - grand_total);

    let resolvedCreatorId = payload.created_by || null;
    if (!resolvedCreatorId) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        resolvedCreatorId = authData?.user?.id || null;
      } catch {}
    }

    // 1b. Smart Customer Upsert (unless walk-in / save_customer explicitly disabled)
    let resolvedCustomerId: string | null = payload.customer_id || null;
    if (payload.save_customer !== false) {
      try {
        const syncedCustomer = await posService.upsertCustomerFromTransaction({
          customer_id: payload.customer_id || null,
          customer_name: payload.customer_name,
          customer_company: payload.customer_company || null,
          customer_phone: payload.customer_phone || null,
          customer_address: payload.customer_address || null,
          created_by: resolvedCreatorId,
        });
        if (syncedCustomer?.id) {
          resolvedCustomerId = syncedCustomer.id;
        }
      } catch (custErr) {
        console.warn("Customer upsert warning on createInvoice:", custErr);
      }
    }

    let resolvedNotes = payload.notes?.trim() || "";
    if (
      payload.quotation_number &&
      !resolvedNotes.includes(payload.quotation_number)
    ) {
      resolvedNotes = resolvedNotes
        ? `${resolvedNotes} | Ref. Penawaran: ${payload.quotation_number}`
        : `Ref. Penawaran: ${payload.quotation_number}`;
    }

    const resolvedInvoiceType: InvoiceTransactionType = (() => {
      const explicit = String(payload.invoice_type || "").toLowerCase().trim();
      if (explicit === "jasa") return "jasa";
      if (explicit === "penjualan") return "penjualan";
      if (payload.quotation_number) {
        if (/^ZS\/OFF-SVC/i.test(payload.quotation_number)) return "jasa";
        if (/^ZS\/OFF-BRG/i.test(payload.quotation_number)) return "penjualan";
      }
      if (payload.ticket_id || payload.ticket_number || payload.device_info) {
        return "jasa";
      }
      if (
        payload.items.some(
          (it) =>
            it.is_from_ticket ||
            /^Jasa\s+(Perbaikan|Servis)/i.test(it.product_name || "")
        )
      ) {
        return "jasa";
      }
      return "penjualan";
    })();

    const resolvedCategory: InvoiceDocumentCategory =
      payload.document_category === "invoice" ||
      payload.document_format === "invoice_a4"
        ? "invoice"
        : "struk";
    const resolvedDocFormat: InvoiceDocumentFormat =
      resolvedCategory === "invoice" ? "invoice_a4" : "struk_a6";

    // 2. Generate unique exclusive document number:
    //    Struk (A6): ZS/STR-SVC/DDMMYYYY/XXXX | ZS/STR-BRG/DDMMYYYY/XXXX
    //    Invoice (A4): ZS/INV-SVC/DDMMYYYY/XXXX | ZS/INV-BRG/DDMMYYYY/XXXX
    const now = new Date();
    const invoice_number = await this.generateInvoiceNumber({
      documentCategory: resolvedCategory,
      transactionType: resolvedInvoiceType,
      date: now,
    });

    const invoiceId = `inv-${Date.now()}`;

    // Resolve warranty duration & compute active warranty dates BEFORE DB insert
    let prefetchedOrderData: any = null;
    if (payload.ticket_id) {
      try {
        const { data: orderData } = await supabase
          .from("service_orders")
          .select("id, ticket_number, status, unit_checks, warranty_duration, warranty_notes, created_by")
          .eq("id", payload.ticket_id)
          .single();
        prefetchedOrderData = orderData || null;
      } catch {
        prefetchedOrderData = null;
      }
    }

    const prefetchedChecks = (prefetchedOrderData?.unit_checks || {}) as Record<string, any>;
    const resolvedWarrantyDuration: number | null =
      payload.warranty_duration !== undefined && payload.warranty_duration !== null
        ? Math.max(0, Number(payload.warranty_duration) || 0)
        : payload.ticket_id
          ? Math.max(
              0,
              Number(
                prefetchedOrderData?.warranty_duration ??
                  prefetchedChecks._warranty_duration ??
                  0
              ) || 0
            )
          : null;

    const resolvedWarrantyNotes: string | null =
      payload.warranty_notes !== undefined && payload.warranty_notes !== null
        ? String(payload.warranty_notes).trim() || null
        : prefetchedOrderData?.warranty_notes ||
          prefetchedChecks._warranty_notes ||
          null;

    const warrantyStartDate: string | null =
      resolvedWarrantyDuration !== null && resolvedWarrantyDuration > 0
        ? now.toISOString()
        : null;
    const warrantyEndDate: string | null =
      resolvedWarrantyDuration !== null && resolvedWarrantyDuration > 0
        ? new Date(
            now.getTime() + resolvedWarrantyDuration * 24 * 60 * 60 * 1000
          ).toISOString()
        : null;

    const invoiceRecord: FinanceInvoice = {
      id: invoiceId,
      invoice_number,
      document_category: resolvedCategory,
      document_format: resolvedDocFormat,
      invoice_type: resolvedInvoiceType,
      quotation_id: payload.quotation_id || null,
      quotation_number: payload.quotation_number || null,
      ticket_id: payload.ticket_id || null,
      ticket_number: payload.ticket_number || null,
      device_info: payload.device_info || null,
      warranty_duration: resolvedWarrantyDuration,
      warranty_start_date: warrantyStartDate,
      warranty_end_date: warrantyEndDate,
      warranty_notes: resolvedWarrantyNotes,
      date: now.toISOString(),
      customer_id: resolvedCustomerId,
      customer_name: payload.customer_name?.trim() || "Umum",
      customer_company: payload.customer_company?.trim() || null,
      customer_phone: payload.customer_phone?.trim() || null,
      customer_address: payload.customer_address?.trim() || null,
      subtotal,
      discount_type: payload.discount_type,
      discount_value: payload.discount_value,
      total_discount,
      is_tax_active,
      tax_type,
      tax_rate,
      tax_amount,
      tax_operation: is_tax_active ? tax_operation : null,
      total_hpp,
      grand_total,
      payment_method: payload.payment_method,
      amount_paid,
      change_amount,
      status: "paid",
      notes: resolvedNotes || null,
      created_by: resolvedCreatorId,
      author_name: payload.author_name?.trim() || null,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    };

    const invoiceItems: FinanceInvoiceItem[] = payload.items.map((item, idx) => ({
      id: `item-${invoiceId}-${idx}`,
      invoice_id: invoiceId,
      product_id: item.product_id || null,
      sku: item.sku || null,
      product_name: item.product_name,
      unit: item.unit || null,
      serial_number: item.serial_number || null,
      purchase_price: item.purchase_price,
      selling_price: item.selling_price,
      quantity: item.quantity,
      subtotal: item.selling_price * item.quantity,
      is_from_ticket: !!item.is_from_ticket,
      created_at: now.toISOString(),
    }));

    invoiceRecord.items = invoiceItems;

    // 3. Persist to Supabase if available
    try {
      const insertInvoicePayload: Record<string, any> = {
        invoice_number,
        document_category: invoiceRecord.document_category,
        document_format: invoiceRecord.document_format,
        invoice_type: invoiceRecord.invoice_type,
        quotation_id: invoiceRecord.quotation_id,
        quotation_number: invoiceRecord.quotation_number,
        ticket_id: invoiceRecord.ticket_id,
        ticket_number: invoiceRecord.ticket_number,
        device_info: invoiceRecord.device_info,
        customer_id:
          resolvedCustomerId && !String(resolvedCustomerId).startsWith("cust-")
            ? resolvedCustomerId
            : null,
        customer_name: invoiceRecord.customer_name,
        customer_company: invoiceRecord.customer_company,
        customer_phone: invoiceRecord.customer_phone,
        customer_address: invoiceRecord.customer_address,
        subtotal,
        discount_type: invoiceRecord.discount_type,
        discount_value: invoiceRecord.discount_value,
        total_discount,
        is_tax_active,
        tax_type,
        tax_rate,
        tax_amount,
        tax_operation: is_tax_active ? tax_operation : null,
        total_hpp,
        grand_total,
        payment_method: invoiceRecord.payment_method,
        amount_paid,
        change_amount,
        status: "paid",
        notes: invoiceRecord.notes,
        warranty_duration: resolvedWarrantyDuration,
        warranty_start_date: warrantyStartDate,
        warranty_end_date: warrantyEndDate,
        warranty_notes: resolvedWarrantyNotes,
        created_by: resolvedCreatorId,
        author_name: invoiceRecord.author_name,
      };

      let { data: dbInv, error: invErr } = await supabase
        .from("finance_invoices" as any)
        .insert([insertInvoicePayload])
        .select()
        .single();

      // Retry without newly migrated optional columns if migrations aren't applied yet
      if (
        invErr &&
        /document_category|customer_id|warranty_duration|warranty_start_date|warranty_end_date|warranty_notes/i.test(
          invErr.message || ""
        )
      ) {
        const fallbackPayload = { ...insertInvoicePayload };
        if (/document_category/i.test(invErr.message || "")) {
          delete fallbackPayload.document_category;
        }
        if (/customer_id/i.test(invErr.message || "")) {
          delete fallbackPayload.customer_id;
        }
        if (/warranty_duration/i.test(invErr.message || "")) {
          delete fallbackPayload.warranty_duration;
        }
        if (/warranty_start_date/i.test(invErr.message || "")) {
          delete fallbackPayload.warranty_start_date;
        }
        if (/warranty_end_date/i.test(invErr.message || "")) {
          delete fallbackPayload.warranty_end_date;
        }
        if (/warranty_notes/i.test(invErr.message || "")) {
          delete fallbackPayload.warranty_notes;
        }
        const retryCat = await supabase
          .from("finance_invoices" as any)
          .insert([fallbackPayload])
          .select()
          .single();
        dbInv = retryCat.data;
        invErr = retryCat.error;
      }

      // Fallback if extended columns haven't been migrated in DB yet
      if (invErr) {
        const legacyPayload = {
          invoice_number,
          customer_name: invoiceRecord.customer_name,
          customer_phone: invoiceRecord.customer_phone,
          subtotal,
          discount_type: invoiceRecord.discount_type,
          discount_value: invoiceRecord.discount_value,
          total_discount,
          total_hpp,
          grand_total,
          payment_method: invoiceRecord.payment_method,
          amount_paid,
          change_amount,
          status: "paid",
          notes: invoiceRecord.notes,
          created_by: resolvedCreatorId,
        };
        const retry = await supabase
          .from("finance_invoices" as any)
          .insert([legacyPayload])
          .select()
          .single();
        dbInv = retry.data;
        invErr = retry.error;
      }

      if (!invErr && dbInv) {
        const dbId = (dbInv as any).id;
        invoiceRecord.id = dbId;
        const fullItemsToInsert = invoiceItems.map((it) => ({
          invoice_id: dbId,
          product_id: it.product_id,
          sku: it.sku,
          product_name: it.product_name,
          unit: it.unit,
          serial_number: it.serial_number,
          purchase_price: it.purchase_price,
          selling_price: it.selling_price,
          quantity: it.quantity,
          subtotal: it.subtotal,
        }));
        const { error: itemInsertErr } = await supabase
          .from("finance_invoice_items" as any)
          .insert(fullItemsToInsert);
        if (itemInsertErr) {
          const legacyItems = invoiceItems.map((it) => ({
            invoice_id: dbId,
            product_id: it.product_id,
            product_name: it.product_name,
            purchase_price: it.purchase_price,
            selling_price: it.selling_price,
            quantity: it.quantity,
            subtotal: it.subtotal,
          }));
          await supabase.from("finance_invoice_items" as any).insert(legacyItems);
        }
      }
    } catch {
      // Local fallback continues smoothly
    }

    // 4. Anti-Double Deduction:
    // Only deduct stock for items that are NOT from service ticket (spareparts from ticket already deducted by technician!)
    for (const item of payload.items) {
      if (item.product_id && !item.is_from_ticket) {
        try {
          await inventoryService.adjustStock(
            item.product_id,
            -item.quantity,
            "sale",
            `Penjualan kasir: ${invoice_number} (${item.quantity} ${item.product_name})`
          );
        } catch (err) {
          console.warn(`Failed to deduct stock for ${item.product_id}:`, err);
        }
      }
    }

    // 5. Anti-Double Billing, Warranty Activation & Auto-Close:
    // If invoice created from service ticket, activate warranty countdown, auto-close ticket to 'Close', and update log
    if (payload.ticket_id) {
      try {
        const orderData =
          prefetchedOrderData ||
          (
            await supabase
              .from("service_orders")
              .select("id, ticket_number, status, unit_checks, warranty_duration, warranty_notes, created_by")
              .eq("id", payload.ticket_id)
              .single()
          ).data;

        const currentChecks = (orderData?.unit_checks || {}) as Record<string, any>;
        const warrantyDuration = Math.max(0, resolvedWarrantyDuration ?? 0);
        const warrantyNotes = resolvedWarrantyNotes;
        const warrantyExpiry = warrantyEndDate;

        invoiceRecord.warranty_duration = warrantyDuration;
        invoiceRecord.warranty_start_date = warrantyStartDate;
        invoiceRecord.warranty_end_date = warrantyExpiry;
        invoiceRecord.warranty_notes = warrantyNotes;

        const updatedChecks = {
          ...currentChecks,
          _invoice_status: "invoiced",
          _invoice_id: invoiceRecord.id,
          _invoice_number: invoiceRecord.invoice_number,
          _invoiced_at: now.toISOString(),
          _warranty_duration: warrantyDuration || 0,
          _warranty_unit: "hari",
          _warranty_start_date: warrantyStartDate,
          _warranty_expiry: warrantyExpiry,
          _warranty_notes: warrantyNotes,
        };

        // Otomatis ubah status tiket ke "Close" dan simpan masa garansi
        await supabase
          .from("service_orders")
          .update({
            status: "Close" as any,
            unit_checks: updatedChecks as any,
            final_cost: grand_total,
            warranty_duration: warrantyDuration || 0,
            warranty_unit: "hari",
            warranty_notes: warrantyNotes,
            warranty_expiry: warrantyExpiry,
          })
          .eq("id", payload.ticket_id);

        // Catat riwayat status di service_updates
        const { data: authData } = await supabase.auth.getUser();
        const actorId = authData?.user?.id || orderData?.created_by;
        const expiryFormatted = warrantyExpiry ? new Date(warrantyExpiry).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "";
        if (actorId) {
          await supabase.from("service_updates").insert({
            order_id: payload.ticket_id,
            status: "Close" as any,
            description: `Nota lunas diterbitkan oleh Finance (No. Nota: ${invoiceRecord.invoice_number}). Unit telah diambil & status ditutup. ${
              warrantyDuration > 0
                ? `Masa garansi ${warrantyDuration} hari aktif mulai sekarang s/d ${expiryFormatted}.`
                : "Layanan ini Tanpa Garansi."
            }`,
            updated_by: actorId,
          });
        }
      } catch (err) {
        console.warn("Failed to mark service order as invoiced & Close in Supabase:", err);
      }

      // Also mark local ticket cache
      const localTicketsKey = "zs_unbilled_tickets_cache";
      try {
        const localCached = JSON.parse(localStorage.getItem(localTicketsKey) || "{}");
        localCached[payload.ticket_id] = {
          status: "invoiced",
          invoice_number,
          invoiced_at: now.toISOString(),
        };
        localStorage.setItem(localTicketsKey, JSON.stringify(localCached));
      } catch {
        // ignore
      }
    }

    // 6. If converted from an Approved Quotation, link invoice <-> quotation and mark 'invoiced' + is_converted = true
    if (payload.quotation_id) {
      const invoicedAt = now.toISOString();
      try {
        const { error: qErr } = await supabase
          .from("finance_quotations" as any)
          .update({
            status: "invoiced",
            is_converted: true,
            is_invoiced: true,
            invoice_id: invoiceRecord.id,
            invoice_number: invoiceRecord.invoice_number,
            invoiced_at: invoicedAt,
            updated_at: invoicedAt,
          })
          .eq("id", payload.quotation_id);

        if (qErr && /is_converted|is_invoiced|invoice_id|invoice_number|invoiced_at/i.test(qErr.message || "")) {
          const { error: qErrFallback } = await supabase
            .from("finance_quotations" as any)
            .update({
              status: "invoiced",
              is_invoiced: true,
              invoice_id: invoiceRecord.id,
              invoice_number: invoiceRecord.invoice_number,
              invoiced_at: invoicedAt,
              updated_at: invoicedAt,
            })
            .eq("id", payload.quotation_id);
          if (qErrFallback) {
            await supabase
              .from("finance_quotations" as any)
              .update({
                status: "invoiced",
                updated_at: invoicedAt,
              })
              .eq("id", payload.quotation_id);
          }
        }
      } catch (err) {
        console.warn("Failed to mark quotation as invoiced in Supabase:", err);
      }

      const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
      setLocal(
        STORAGE_KEYS.QUOTATIONS,
        localQuotes.map((q): FinanceQuotation =>
          q.id === payload.quotation_id
            ? {
                ...q,
                status: "invoiced" as const,
                is_converted: true,
                is_invoiced: true,
                invoice_id: invoiceRecord.id,
                invoice_number: invoiceRecord.invoice_number,
                invoiced_at: invoicedAt,
                updated_at: invoicedAt,
              }
            : q
        )
      );
    }

    // 7. Save to local storage
    const localInvoices = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
    setLocal(STORAGE_KEYS.INVOICES, [invoiceRecord, ...localInvoices]);

    // 8. Broadcast push notification for Struk / Invoice issuance
    void supabase.functions
      .invoke("notify-staff-update", {
        body: {
          action: "finance_event",
          order_id: payload.ticket_id || null,
          ticket_number: payload.ticket_number || null,
          updated_by: resolvedCreatorId || null,
          finance_event: {
            event_type: "invoice_created",
            document_id: invoiceRecord.id,
            document_number: invoiceRecord.invoice_number,
            document_category: resolvedCategory,
            customer_name: payload.customer_company?.trim()
              ? `${payload.customer_company.trim()} (${payload.customer_name})`
              : payload.customer_name,
            grand_total: invoiceRecord.grand_total,
            finance_url: `/dashboard/finance/documents?tab=${resolvedCategory}&invoiceId=${encodeURIComponent(
              invoiceRecord.id || invoiceRecord.invoice_number
            )}`,
          },
        },
      })
      .catch((err) => console.warn("Push notification on invoice_created failed:", err));

    return invoiceRecord;
  },

  async voidInvoice(id: string, reason: string, userId?: string): Promise<void> {
    const cleanReason = (reason || "").trim();
    if (!cleanReason) {
      throw new Error("Alasan pembatalan (Void) wajib diisi.");
    }

    const invoices = await this.getInvoices();
    const invoice = invoices.find((inv) => inv.id === id);
    if (!invoice) throw new Error("Nota tidak ditemukan");
    if (invoice.status === "void") throw new Error("Nota ini sudah dibatalkan sebelumnya");

    const now = new Date().toISOString();
    let actorId: string | null = userId || null;
    if (!actorId) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        actorId = authData?.user?.id || null;
      } catch {
        actorId = null;
      }
    }

    // 1. Restore Stock ONLY for items that were retail (not from ticket, since ticket parts are managed on the ticket)
    if (invoice.items && invoice.items.length > 0) {
      for (const item of invoice.items) {
        if (item.product_id && !item.is_from_ticket) {
          try {
            await inventoryService.adjustStock(
              item.product_id,
              item.quantity,
              "void_return",
              `Pengembalian stok pembatalan nota: ${invoice.invoice_number} (${item.quantity} ${item.product_name})`
            );
          } catch (err) {
            console.warn(`Failed to restore stock for ${item.product_id}:`, err);
          }
        }
      }
    }

    // 2. If invoice was from a ticket, restore ticket status back to "Siap diAmbil" and reset warranty countdown
    if (invoice.ticket_id) {
      try {
        const { data: orderData } = await supabase
          .from("service_orders")
          .select("id, unit_checks, created_by")
          .eq("id", invoice.ticket_id)
          .single();

        const currentChecks = (orderData?.unit_checks || {}) as Record<string, any>;
        const updatedChecks = {
          ...currentChecks,
          _invoice_status: "unbilled",
          _invoice_id: null,
          _invoice_number: null,
          _voided_at: now,
          _warranty_start_date: null,
          _warranty_expiry: null,
        };

        await supabase
          .from("service_orders")
          .update({
            status: "Siap diAmbil" as any,
            unit_checks: updatedChecks as any,
            warranty_expiry: null,
          })
          .eq("id", invoice.ticket_id);

        const { data: authData } = await supabase.auth.getUser();
        const actorId = authData?.user?.id || orderData?.created_by;
        if (actorId) {
          await supabase.from("service_updates").insert({
            order_id: invoice.ticket_id,
            status: "Siap diAmbil" as any,
            description: `Nota pembayaran ${invoice.invoice_number} dibatalkan (Void) oleh Finance. Status tiket dikembalikan ke Siap diAmbil dan hitung mundur garansi di-reset.`,
            updated_by: actorId,
          });
        }
      } catch (err) {
        console.warn("Failed to unmark ticket invoice status in Supabase:", err);
      }

      // Also revert local ticket cache
      const localTicketsKey = "zs_unbilled_tickets_cache";
      try {
        const localCached = JSON.parse(localStorage.getItem(localTicketsKey) || "{}");
        delete localCached[invoice.ticket_id];
        localStorage.setItem(localTicketsKey, JSON.stringify(localCached));
      } catch {
        // ignore
      }
    }

    // 2b. If invoice was converted from a Quotation, revert quotation back to 'approved' & unlinked
    if (invoice.quotation_id || invoice.quotation_number) {
      const targetQuoteId = invoice.quotation_id;
      const targetQuoteNo = invoice.quotation_number;
      try {
        const matchField = targetQuoteId ? "id" : "quotation_number";
        const matchVal = targetQuoteId || targetQuoteNo;
        if (matchVal) {
          const { error: revErr } = await supabase
            .from("finance_quotations" as any)
            .update({
              status: "approved",
              is_converted: false,
              is_invoiced: false,
              invoice_id: null,
              invoice_number: null,
              invoiced_at: null,
              updated_at: now,
            })
            .eq(matchField, matchVal);

          if (revErr && /is_converted|is_invoiced|invoice_id|invoice_number|invoiced_at/i.test(revErr.message || "")) {
            await supabase
              .from("finance_quotations" as any)
              .update({ status: "approved", updated_at: now })
              .eq(matchField, matchVal);
          }
        }
      } catch (err) {
        console.warn("Failed to revert quotation invoiced status on void:", err);
      }

      const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
      setLocal(
        STORAGE_KEYS.QUOTATIONS,
        localQuotes.map((q) =>
          (targetQuoteId && q.id === targetQuoteId) ||
          (targetQuoteNo && q.quotation_number === targetQuoteNo)
            ? {
                ...q,
                status: "approved",
                is_converted: false,
                is_invoiced: false,
                invoice_id: null,
                invoice_number: null,
                invoiced_at: null,
                updated_at: now,
              }
            : q
        )
      );
    }

    // 3. Update status in Supabase
    try {
      await supabase
        .from("finance_invoices" as any)
        .update({
          status: "void",
          void_reason: cleanReason,
          void_at: now,
          void_by: actorId,
          updated_at: now,
        })
        .eq("id", id);
    } catch {
      // local fallback
    }

    // 4. Update local storage
    const updatedInvoices = invoices.map((inv) =>
      inv.id === id
        ? {
            ...inv,
            status: "void" as const,
            void_reason: cleanReason,
            void_at: now,
            void_by: actorId,
            updated_at: now,
          }
        : inv
    );
    setLocal(STORAGE_KEYS.INVOICES, updatedInvoices);

    // 5. Notify staff & technician about voided invoice/struk
    void supabase.functions
      .invoke("notify-staff-update", {
        body: {
          action: "finance_event",
          order_id: invoice.ticket_id || null,
          ticket_number: invoice.ticket_number || null,
          updated_by: actorId || null,
          finance_event: {
            event_type: "invoice_voided",
            document_id: invoice.id,
            document_number: invoice.invoice_number,
            document_category: invoice.document_category || "struk",
            customer_name: invoice.customer_company || invoice.customer_name,
            grand_total: invoice.grand_total,
            reason: cleanReason,
            finance_url: `/dashboard/finance/documents?tab=${
              invoice.document_category === "invoice" ? "invoice" : "struk"
            }&invoiceId=${encodeURIComponent(invoice.id || invoice.invoice_number)}`,
          },
        },
      })
      .catch((err) => console.warn("Push notification on invoice_voided failed:", err));
  },

  async updateInvoice(
    id: string,
    payload: {
      customer_name: string;
      customer_phone?: string;
      payment_method: "Tunai" | "Transfer" | "QRIS";
      discount_type: "fixed" | "percent";
      discount_value: number;
      amount_paid: number;
      notes?: string | null;
      items: {
        id?: string;
        product_id?: string | null;
        product_name: string;
        purchase_price: number;
        selling_price: number;
        quantity: number;
        is_from_ticket?: boolean;
      }[];
    },
    userId?: string
  ): Promise<FinanceInvoice> {
    const invoices = await this.getInvoices();
    const existing = invoices.find((inv) => inv.id === id);
    if (!existing) throw new Error("Struk / Nota tidak ditemukan");

    const now = new Date().toISOString();
    let actorId: string | null = userId || null;
    if (!actorId) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        actorId = authData?.user?.id || null;
      } catch {
        actorId = null;
      }
    }

    const updatedItems: FinanceInvoiceItem[] = payload.items.map((it, idx) => {
      const qty = Math.max(1, Number(it.quantity) || 1);
      const sell = Math.max(0, Number(it.selling_price) || 0);
      const buy = Math.max(0, Number(it.purchase_price) || 0);
      return {
        id: it.id || `item-${Date.now()}-${idx}`,
        invoice_id: id,
        product_id: it.product_id || null,
        product_name: it.product_name.trim() || "Item",
        purchase_price: buy,
        selling_price: sell,
        quantity: qty,
        subtotal: qty * sell,
        is_from_ticket: Boolean(it.is_from_ticket),
        created_at: now,
      };
    });

    const subtotal = updatedItems.reduce((sum, item) => sum + item.subtotal, 0);
    const total_hpp = updatedItems.reduce(
      (sum, item) => sum + item.purchase_price * item.quantity,
      0
    );

    let total_discount = 0;
    if (payload.discount_type === "percent") {
      total_discount = Math.round((subtotal * (payload.discount_value || 0)) / 100);
    } else {
      total_discount = Math.min(subtotal, Math.max(0, payload.discount_value || 0));
    }

    const grand_total = Math.max(0, subtotal - total_discount);
    const amount_paid = Math.max(0, Number(payload.amount_paid) || 0);
    const change_amount = Math.max(0, amount_paid - grand_total);

    const updatedRecord: FinanceInvoice = {
      ...existing,
      customer_name: payload.customer_name.trim() || "Pelanggan Umum",
      customer_phone: payload.customer_phone?.trim() || null,
      payment_method: payload.payment_method,
      discount_type: payload.discount_type,
      discount_value: Math.max(0, payload.discount_value || 0),
      total_discount,
      subtotal,
      total_hpp,
      grand_total,
      amount_paid,
      change_amount,
      notes: payload.notes ?? existing.notes ?? null,
      edited_at: now,
      edited_by: actorId,
      updated_at: now,
      items: updatedItems,
    };

    try {
      await supabase
        .from("finance_invoices" as any)
        .update({
          customer_name: updatedRecord.customer_name,
          customer_phone: updatedRecord.customer_phone,
          subtotal,
          discount_type: updatedRecord.discount_type,
          discount_value: updatedRecord.discount_value,
          total_discount,
          total_hpp,
          grand_total,
          payment_method: updatedRecord.payment_method,
          amount_paid,
          change_amount,
          notes: updatedRecord.notes,
          updated_at: now,
        })
        .eq("id", id);

      await supabase.from("finance_invoice_items" as any).delete().eq("invoice_id", id);
      if (updatedItems.length > 0) {
        await supabase.from("finance_invoice_items" as any).insert(
          updatedItems.map((it) => ({
            invoice_id: id,
            product_id: it.product_id,
            product_name: it.product_name,
            purchase_price: it.purchase_price,
            selling_price: it.selling_price,
            quantity: it.quantity,
            subtotal: it.subtotal,
          }))
        );
      }

      if (existing.ticket_id && existing.status === "paid") {
        await supabase
          .from("service_orders")
          .update({ final_cost: grand_total })
          .eq("id", existing.ticket_id);
      }
    } catch (err) {
      console.warn("Supabase updateInvoice failed, saving to localStorage:", err);
    }

    setLocal(
      STORAGE_KEYS.INVOICES,
      invoices.map((inv) => (inv.id === id ? updatedRecord : inv))
    );

    return updatedRecord;
  },

  async bulkImportRevenueInvoices(
    payloads: Array<{
      date: string;
      invoice_number: string;
      document_category: InvoiceDocumentCategory;
      invoice_type: InvoiceTransactionType;
      customer_name: string;
      payment_method: "Tunai" | "Transfer" | "QRIS";
      source_ref_key: string;
      notes?: string | null;
      items: Array<{
        product_name: string;
        quantity: number;
        selling_price: number;
        purchase_price: number;
      }>;
    }>
  ): Promise<{ insertedInvoices: FinanceInvoice[]; skippedCount: number }> {
    if (!payloads.length) return { insertedInvoices: [], skippedCount: 0 };

    const existing = await this.getInvoices();
    const existingNumbers = new Set(
      existing.map((i) => String(i.invoice_number || "").trim().toLowerCase())
    );
    const existingRefKeys = new Set(
      existing
        .map((i) => String(i.source_ref_key || "").trim().toLowerCase())
        .filter(Boolean)
    );
    const existingSignatures = new Set(
      existing
        .filter((i) => i.status !== "void")
        .map(
          (i) =>
            `${String(i.date || "").slice(0, 10)}|${String(i.customer_name || "").trim().toLowerCase()}|${Math.round(Number(i.grand_total) || 0)}`
        )
    );

    const now = new Date().toISOString();
    const insertedInvoices: FinanceInvoice[] = [];
    let skippedCount = 0;

    for (const entry of payloads) {
      const cleanNo = entry.invoice_number.trim();
      const cleanRef = entry.source_ref_key.trim().toLowerCase();
      const subtotal = entry.items.reduce(
        (sum, it) => sum + Math.round((Number(it.quantity) || 0) * (Number(it.selling_price) || 0)),
        0
      );
      const totalHpp = entry.items.reduce(
        (sum, it) => sum + Math.round((Number(it.quantity) || 0) * (Number(it.purchase_price) || 0)),
        0
      );
      const signature = `${String(entry.date || "").slice(0, 10)}|${entry.customer_name.trim().toLowerCase()}|${Math.round(subtotal)}`;

      if (
        existingNumbers.has(cleanNo.toLowerCase()) ||
        existingRefKeys.has(cleanRef) ||
        existingSignatures.has(signature)
      ) {
        skippedCount += 1;
        continue;
      }

      const documentFormat: InvoiceDocumentFormat =
        entry.document_category === "invoice" ? "invoice_a4" : "struk_a6";

      const invoiceInsert: Record<string, any> = {
        invoice_number: cleanNo,
        document_category: entry.document_category,
        document_format: documentFormat,
        invoice_type: entry.invoice_type,
        date: entry.date,
        customer_name: entry.customer_name.trim() || "Pelanggan Umum",
        subtotal,
        discount_type: "fixed",
        discount_value: 0,
        total_discount: 0,
        is_tax_active: false,
        total_hpp: totalHpp,
        grand_total: subtotal,
        payment_method: entry.payment_method,
        amount_paid: subtotal,
        change_amount: 0,
        status: "paid",
        notes: entry.notes || "Import Excel Rincian Omzet & HPP",
        source_type: "excel_import",
        source_ref_key: entry.source_ref_key.trim(),
        updated_at: now,
      };

      let savedInvoice: FinanceInvoice | null = null;
      try {
        let { data, error } = await supabase
          .from("finance_invoices" as any)
          .insert([invoiceInsert])
          .select()
          .single();

        if (error && /source_type|source_ref_key/i.test(error.message || "")) {
          const { source_type: _st, source_ref_key: _srk, ...legacyInsert } = invoiceInsert;
          const retry = await supabase
            .from("finance_invoices" as any)
            .insert([legacyInsert])
            .select()
            .single();
          data = retry.data;
          error = retry.error;
        }

        if (error) {
          if (error.code === "23505") {
            skippedCount += 1;
            continue;
          }
          if (error.code === "42501") {
            throw new Error("Akses ditolak: Hanya role Owner atau Finance yang diizinkan mengimpor omzet.");
          }
          throw error;
        }

        const invId = (data as any).id as string;
        const itemRows = entry.items.map((it) => ({
          invoice_id: invId,
          product_id: null,
          product_name: it.product_name,
          purchase_price: Math.max(0, Number(it.purchase_price) || 0),
          selling_price: Math.max(0, Number(it.selling_price) || 0),
          quantity: Math.max(1, Number(it.quantity) || 1),
          subtotal: Math.round((Number(it.quantity) || 1) * (Number(it.selling_price) || 0)),
          unit: "pcs",
        }));

        const { data: insertedItemsData } = await supabase
          .from("finance_invoice_items" as any)
          .insert(itemRows)
          .select();

        savedInvoice = {
          ...(data as unknown as FinanceInvoice),
          source_type: "excel_import",
          source_ref_key: entry.source_ref_key.trim(),
          items: (insertedItemsData || itemRows) as unknown as FinanceInvoiceItem[],
        };
      } catch (err: any) {
        if (err?.message?.includes("Akses ditolak")) throw err;
        const fallbackId = `inv-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        savedInvoice = {
          ...(invoiceInsert as any),
          id: fallbackId,
          created_at: now,
          items: entry.items.map((it, idx) => ({
            id: `item-${fallbackId}-${idx}`,
            invoice_id: fallbackId,
            product_id: null,
            product_name: it.product_name,
            purchase_price: Math.max(0, Number(it.purchase_price) || 0),
            selling_price: Math.max(0, Number(it.selling_price) || 0),
            quantity: Math.max(1, Number(it.quantity) || 1),
            subtotal: Math.round((Number(it.quantity) || 1) * (Number(it.selling_price) || 0)),
            unit: "pcs",
          })),
        };
      }

      if (savedInvoice) {
        insertedInvoices.push(savedInvoice);
        existingNumbers.add(cleanNo.toLowerCase());
        existingRefKeys.add(cleanRef);
        existingSignatures.add(signature);
      }
    }

    if (insertedInvoices.length > 0) {
      setLocal(STORAGE_KEYS.INVOICES, [...insertedInvoices, ...existing]);
    }

    return { insertedInvoices, skippedCount };
  },
};
