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
  getLocal,
  getNextSequenceForPrefix,
  isQuotationActive,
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

export const quotationService = {
  // ─── Quotations (Penawaran Resmi Corporate / Instansi) ───
  async getQuotations(): Promise<FinanceQuotation[]> {
    try {
      const quotes = await runSupabaseQuery(async () =>
        supabase
          .from("finance_quotations" as any)
          .select("*")
          .order("created_at", { ascending: false })
      );

      if (Array.isArray(quotes)) {
        if (quotes.length === 0) {
          setLocal(STORAGE_KEYS.QUOTATIONS, []);
          return [];
        }
        const items = await runSupabaseQuery(async () =>
          supabase.from("finance_quotation_items" as any).select("*")
        ).catch(() => [] as any[]);

        const itemsMap = (items || []).reduce((acc: any, it: any) => {
          if (!acc[it.quotation_id]) acc[it.quotation_id] = [];
          acc[it.quotation_id].push(it);
          return acc;
        }, {});

        const localCached = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
        const localById = new Map(localCached.map((l) => [l.id, l]));
        const localInvoices = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
        const activeInvByQuoteId = new Map<string, FinanceInvoice>();
        localInvoices.forEach((inv) => {
          if (inv.status !== "void" && inv.quotation_id && !activeInvByQuoteId.has(inv.quotation_id)) {
            activeInvByQuoteId.set(inv.quotation_id, inv);
          }
        });
        const actorMap = await resolveActorIdentities(
          (quotes as any[]).map((q) => q.created_by)
        );

        const dbList: FinanceQuotation[] = (quotes as unknown as FinanceQuotation[]).map((q): FinanceQuotation => {
          const cached = localById.get(q.id);
          const linkedInv = activeInvByQuoteId.get(q.id);
          const actor = q.created_by ? actorMap[q.created_by] : undefined;
          const isConverted = Boolean(
            q.is_converted ||
              q.is_invoiced ||
              q.status === "invoiced" ||
              cached?.is_converted ||
              cached?.is_invoiced ||
              cached?.status === "invoiced" ||
              linkedInv
          );
          const resolvedStatus: FinanceQuotation["status"] = isConverted
            ? "invoiced"
            : q.status;

          return {
            ...q,
            status: resolvedStatus,
            is_converted: isConverted,
            is_invoiced: isConverted,
            invoice_id: q.invoice_id || cached?.invoice_id || linkedInv?.id || null,
            invoice_number:
              q.invoice_number ||
              cached?.invoice_number ||
              linkedInv?.invoice_number ||
              null,
            invoiced_at:
              q.invoiced_at || cached?.invoiced_at || linkedInv?.created_at || null,
            tax_operation: q.tax_operation || cached?.tax_operation || null,
            signer_name: q.signer_name || actor?.full_name || cached?.signer_name || null,
            signer_role: q.signer_role || cached?.signer_role || actor?.role || null,
            quotation_type: q.quotation_type || (q.ticket_id || q.ticket_number ? "service" : "goods"),
            items: (itemsMap[q.id] || q.items || cached?.items || []).map((it: any) => {
              const cachedItem = (cached?.items || []).find(
                (ci) => ci.id === it.id || (ci.description === it.description && ci.quantity === it.quantity)
              );
              return {
                ...it,
                status: it.status || cachedItem?.status || "approved",
              };
            }),
          };
        });
        setLocal(STORAGE_KEYS.QUOTATIONS, dbList);
        return dbList;
      }

      return getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    } catch {
      return getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    }
  },

  async getQuotationById(id: string): Promise<FinanceQuotation | null> {
    const list = await this.getQuotations();
    return list.find((q) => q.id === id) || null;
  },

  async getQuotationsByTicketId(
    ticketId: string,
    ticketNumber?: string
  ): Promise<FinanceQuotation[]> {
    const list = await this.getQuotations();
    const normTicketId = String(ticketId || "").trim();
    const normTicketNo = String(ticketNumber || "").trim().toUpperCase();
    return list.filter(
      (q) =>
        (normTicketId && (q.ticket_id === normTicketId || q.ticket_number === normTicketId)) ||
        (normTicketNo && String(q.ticket_number || "").trim().toUpperCase() === normTicketNo)
    );
  },

  async generateQuotationNumber(type: "service" | "goods" = "service"): Promise<string> {
    const ddmmyyyy = formatDateDDMMYYYY(new Date());
    const typeCode = type === "goods" ? "OFF-BRG" : "OFF-SVC";
    const prefix = `ZS/${typeCode}/${ddmmyyyy}/`;
    const codes: Array<string | null | undefined> = [];

    try {
      const { data } = await supabase
        .from("finance_quotations" as any)
        .select("quotation_number")
        .ilike("quotation_number", `${prefix}%`);
      if (Array.isArray(data)) {
        data.forEach((row: any) => codes.push(row?.quotation_number));
      }
    } catch {
      // ignore and rely on local fallback
    }

    const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    localQuotes.forEach((q) => codes.push(q.quotation_number));

    const seq = getNextSequenceForPrefix(codes, prefix);
    return `${prefix}${seq}`; // Contoh: ZS/OFF-SVC/01122026/0001 atau ZS/OFF-BRG/01122026/0001
  },

  async getActiveQuotationMap(): Promise<Record<string, FinanceQuotation>> {
    const map: Record<string, FinanceQuotation> = {};
    const quotes = await this.getQuotations();
    for (const q of quotes) {
      if (!isQuotationActive(q)) continue;
      if (q.ticket_id && !map[q.ticket_id]) map[q.ticket_id] = q;
      if (q.ticket_number && !map[q.ticket_number]) map[q.ticket_number] = q;
    }
    return map;
  },

  async getServiceOrdersForQuotation(): Promise<any[]> {
    try {
      const [ordersData, activeMap] = await Promise.all([
        runSupabaseQuery(async () =>
          supabase
            .from("service_orders")
            .select("*")
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
        ),
        this.getActiveQuotationMap(),
      ]);

      const mapped = (ordersData || []).map((order: any) => {
        const activeQuote =
          activeMap[order.id] ||
          (order.ticket_number ? activeMap[order.ticket_number] : undefined) ||
          null;
        return {
          ...order,
          active_quotation: activeQuote,
          has_active_quotation: Boolean(activeQuote),
        };
      });
      setLocal(STORAGE_KEYS.SERVICE_ORDERS, mapped);
      return mapped;
    } catch (err) {
      console.warn("Failed to fetch service orders for quotation, using cache:", err);
      return getLocal<any[]>(STORAGE_KEYS.SERVICE_ORDERS, []);
    }
  },

  async createQuotation(payload: {
    quotation_type?: "service" | "goods";
    ticket_id?: string | null;
    ticket_number?: string | null;
    customer_id?: string | null;
    customer_name: string;
    customer_company?: string | null;
    customer_phone: string;
    customer_email?: string | null;
    device_info?: string | null;
    serial_number?: string | null;
    accessories?: string | null;
    damage_description?: string | null;
    technician_diagnosis?: string | null;
    digital_signature_url?: string | null;
    signer_name?: string | null;
    signer_role?: string | null;
    items: {
      product_id?: string | null;
      description: string;
      quantity: number;
      unit?: string;
      unit_price: number;
      item_discount?: number;
      is_sparepart?: boolean;
    }[];
    discount_type: "fixed" | "percent";
    discount_value: number;
    is_tax_active?: boolean;
    tax_type?: string | null;
    tax_rate?: number | null;
    tax_amount?: number | null;
    tax_operation?: "add" | "deduct";
    notes?: string | null;
    created_by?: string | null;
    author_name?: string | null;
  }): Promise<FinanceQuotation> {
    const now = new Date();
    const quotation_type: "service" | "goods" = payload.quotation_type || "service";

    // Backend validation: Single Active Quotation per Service Ticket
    if (quotation_type === "service" && (payload.ticket_id || payload.ticket_number)) {
      const activeMap = await this.getActiveQuotationMap();
      const existingActive =
        (payload.ticket_id ? activeMap[payload.ticket_id] : undefined) ||
        (payload.ticket_number ? activeMap[payload.ticket_number] : undefined);
      if (existingActive) {
        throw new Error(
          `Tiket servis #${payload.ticket_number || ""} masih dalam proses penawaran aktif (${existingActive.quotation_number}). Batalkan/tolak penawaran aktif terlebih dahulu sebelum membuat penawaran baru.`
        );
      }
    }

    const quotation_number = await this.generateQuotationNumber(quotation_type);
    const validUntilDate = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const valid_until = validUntilDate.toISOString().split("T")[0];
    const dateStr = now.toISOString().split("T")[0];
    const isoNow = now.toISOString();
    const settings = await posService.getFinanceSettings();

    const newQuotationId = `quot-${Date.now()}`;
    const quotationItems: FinanceQuotationItem[] = payload.items.map((it: any, idx) => {
      const qty = Math.max(1, Number(it.quantity) || 1);
      const price = Math.max(0, Number(it.unit_price) || 0);
      const lineGross = qty * price;
      const itemDiscount = Math.min(lineGross, Math.max(0, Number(it.item_discount) || 0));
      return {
        id: `qitem-${Date.now()}-${idx}`,
        quotation_id: newQuotationId,
        product_id: it.product_id || null,
        description: it.description,
        quantity: qty,
        unit: it.unit || (quotation_type === "service" && !it.is_sparepart ? "Jasa" : "Pcs"),
        unit_price: price,
        item_discount: itemDiscount,
        subtotal: Math.max(0, lineGross - itemDiscount),
        is_sparepart: Boolean(it.is_sparepart),
        status: it.status === "cancelled" ? "cancelled" : "approved",
        created_at: isoNow,
      };
    });

    const subtotal = quotationItems
      .filter((item) => item.status !== "cancelled")
      .reduce((sum, item) => sum + item.subtotal, 0);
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
    const rawTaxAmount = is_tax_active
      ? Math.max(0, Math.round(Number(payload.tax_amount) ?? (netAfterDiscount * tax_rate) / 100))
      : 0;
    const isDeductTax =
      is_tax_active &&
      (payload.tax_operation === "deduct" ||
        (!payload.tax_operation && /pph/i.test(tax_type || "")));
    const tax_amount = rawTaxAmount;
    const grand_total = is_tax_active
      ? isDeductTax
        ? Math.max(0, netAfterDiscount - tax_amount)
        : netAfterDiscount + tax_amount
      : netAfterDiscount;

    const quotationRecord: FinanceQuotation = {
      id: newQuotationId,
      quotation_number,
      quotation_type,
      ticket_id: payload.ticket_id || null,
      ticket_number: payload.ticket_number || null,
      date: dateStr,
      valid_until,
      customer_id: payload.customer_id || null,
      customer_name: payload.customer_name,
      customer_company: payload.customer_company || null,
      customer_phone: payload.customer_phone,
      customer_email: payload.customer_email || null,
      device_info: payload.device_info || (quotation_type === "goods" ? "Pengadaan Barang & Komponen" : null),
      serial_number: payload.serial_number || null,
      accessories: payload.accessories || null,
      damage_description: payload.damage_description || null,
      technician_diagnosis: payload.technician_diagnosis || null,
      digital_signature_url: payload.digital_signature_url ?? settings.digital_signature_url ?? null,
      signer_name: payload.signer_name || settings.signer_name || "Petugas",
      signer_role: payload.signer_role || settings.signer_title || "Staff",
      items: quotationItems,
      subtotal,
      discount_type: payload.discount_type,
      discount_value: payload.discount_value,
      total_discount,
      is_tax_active,
      tax_type,
      tax_rate,
      tax_amount,
      tax_operation: is_tax_active ? (isDeductTax ? "deduct" : "add") : null,
      grand_total,
      status: "sent",
      notes: payload.notes || null,
      created_by: payload.created_by || null,
      created_at: isoNow,
      updated_at: isoNow,
    };

    // Attempt Supabase insert
    try {
      const insertHeader: any = {
        quotation_number,
        quotation_type,
        ticket_id: payload.ticket_id || null,
        ticket_number: payload.ticket_number || null,
        date: dateStr,
        valid_until,
        customer_id:
          payload.customer_id && !String(payload.customer_id).startsWith("cust-")
            ? payload.customer_id
            : null,
        customer_name: payload.customer_name,
        customer_company: payload.customer_company || null,
        customer_phone: payload.customer_phone,
        customer_email: payload.customer_email || null,
        device_info: quotationRecord.device_info,
        serial_number: payload.serial_number || null,
        accessories: payload.accessories || null,
        damage_description: payload.damage_description || null,
        technician_diagnosis: payload.technician_diagnosis || null,
        digital_signature_url: quotationRecord.digital_signature_url,
        signer_name: quotationRecord.signer_name,
        subtotal,
        discount_type: payload.discount_type,
        discount_value: payload.discount_value,
        total_discount,
        is_tax_active,
        tax_type,
        tax_rate,
        tax_amount,
        tax_operation: is_tax_active ? (isDeductTax ? "deduct" : "add") : null,
        grand_total,
        status: "sent",
        notes: payload.notes || null,
        created_by: payload.created_by || null,
      };

      let { data, error } = await supabase
        .from("finance_quotations" as any)
        .insert([insertHeader])
        .select()
        .single();

      // Fallback if newer columns haven't been migrated in DB yet or ticket_number is still NOT NULL
      if (
        error &&
        /quotation_type|digital_signature_url|signer_name|is_tax_active|tax_type|tax_rate|tax_amount|tax_operation|customer_id|not-null|null value/i.test(
          error.message || ""
        )
      ) {
        delete insertHeader.quotation_type;
        delete insertHeader.digital_signature_url;
        delete insertHeader.signer_name;
        delete insertHeader.is_tax_active;
        delete insertHeader.tax_type;
        delete insertHeader.tax_rate;
        delete insertHeader.tax_amount;
        delete insertHeader.tax_operation;
        delete insertHeader.customer_id;
        if (insertHeader.ticket_number == null) insertHeader.ticket_number = "";
        if (insertHeader.device_info == null) insertHeader.device_info = "Pengadaan Barang & Komponen";
        const retry = await supabase
          .from("finance_quotations" as any)
          .insert([insertHeader])
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (!error && data) {
        const createdQuote = data as unknown as FinanceQuotation;
        quotationRecord.id = createdQuote.id;

        const dbItems = quotationItems.map((it) => ({
          quotation_id: createdQuote.id,
          product_id: it.product_id || null,
          description: it.description,
          quantity: it.quantity,
          unit: it.unit || "Pcs",
          unit_price: it.unit_price,
          item_discount: it.item_discount || 0,
          subtotal: it.subtotal,
          is_sparepart: it.is_sparepart,
          status: it.status || "approved",
        }));

        const { error: itemErr } = await supabase
          .from("finance_quotation_items" as any)
          .insert(dbItems);

        if (itemErr && /unit|item_discount|product_id|status/i.test(itemErr.message || "")) {
          await supabase.from("finance_quotation_items" as any).insert(
            quotationItems.map((it) => ({
              quotation_id: createdQuote.id,
              description: it.description,
              quantity: it.quantity,
              unit_price: it.unit_price,
              subtotal: it.subtotal,
              is_sparepart: it.is_sparepart,
            }))
          );
        }
      }
    } catch (dbErr) {
      console.warn("Supabase quotation insert failed, using local storage:", dbErr);
    }

    // Always update local storage
    const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    setLocal(STORAGE_KEYS.QUOTATIONS, [quotationRecord, ...localQuotes]);

    // Insert service update & internal note to ticket ONLY for service quotations
    if (quotation_type === "service" && payload.ticket_id) {
      try {
        const author = payload.author_name || "Finance";
        await supabase.from("service_updates").insert({
          order_id: payload.ticket_id,
          status: "Menunggu Persetujuan Pelanggan" as any,
          description: `[SURAT PENAWARAN RESMI] Diterbitkan No. ${quotation_number} sebesar Rp ${grand_total.toLocaleString("id-ID")} oleh ${author}. Berlaku s/d ${valid_until}.`,
          updated_by: payload.created_by || undefined,
        });

        // Store quotation summary in ticket's unit_checks
        const { data: ticketData } = await supabase
          .from("service_orders")
          .select("unit_checks")
          .eq("id", payload.ticket_id)
          .single();

        const currentChecks = (ticketData?.unit_checks || {}) as Record<string, any>;
        const nextChecks = {
          ...currentChecks,
          _is_quotation_locked: true,
          _show_acc_popup: false,
          _latest_quotation: {
            id: quotationRecord.id,
            quotation_number,
            grand_total,
            date: dateStr,
            valid_until,
            status: "sent",
          },
        };
        const { error: lockSyncErr } = await supabase
          .from("service_orders")
          .update({
            is_locked: true,
            show_acc_popup: false,
            unit_checks: nextChecks as any,
          } as any)
          .eq("id", payload.ticket_id);

        if (lockSyncErr) {
          await supabase
            .from("service_orders")
            .update({ unit_checks: nextChecks as any })
            .eq("id", payload.ticket_id);
        }
      } catch (err) {
        console.warn("Failed to attach quotation update to ticket:", err);
      }
    }

    // Notify Technician (if service ticket), Admin, Owner, & other Finance staff
    void supabase.functions
      .invoke("notify-staff-update", {
        body: {
          action: "finance_event",
          order_id: quotationRecord.ticket_id || null,
          ticket_number: quotationRecord.ticket_number || null,
          updated_by: payload.created_by || null,
          finance_event: {
            event_type: "quotation_created",
            document_id: quotationRecord.id,
            document_number: quotationRecord.quotation_number,
            customer_name: quotationRecord.customer_company || quotationRecord.customer_name,
            grand_total: quotationRecord.grand_total,
            finance_url: `/dashboard/finance/documents?tab=quotations&previewId=${encodeURIComponent(
              quotationRecord.id
            )}`,
          },
        },
      })
      .catch((err) => console.warn("Push notification on quotation_created failed:", err));

    return quotationRecord;
  },

  async updateQuotationStatus(
    id: string,
    newStatus: "draft" | "sent" | "approved" | "rejected" | "expired",
    options?: {
      authorName?: string;
      userId?: string;
      nextTicketStatus?: string;
    }
  ): Promise<FinanceQuotation> {
    const now = new Date().toISOString();
    let updatedQuote: FinanceQuotation | null = null;

    try {
      const updatePayload: any = {
        status: newStatus,
        updated_at: now,
      };
      if (newStatus === "approved") {
        updatePayload.approved_at = now;
      }
      if (newStatus === "sent") {
        const nextValid = new Date();
        nextValid.setDate(nextValid.getDate() + 14);
        updatePayload.valid_until = nextValid.toISOString().split("T")[0];
      }

      const { data, error } = await supabase
        .from("finance_quotations" as any)
        .update(updatePayload)
        .eq("id", id)
        .select()
        .single();

      if (!error && data) {
        updatedQuote = data as unknown as FinanceQuotation;
      }
    } catch {
      // local fallback below
    }

    const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    const existing = localQuotes.find((q) => q.id === id);
    if (existing) {
      updatedQuote = {
        ...existing,
        status: newStatus,
        approved_at: newStatus === "approved" ? now : existing.approved_at,
        valid_until:
          newStatus === "sent"
            ? new Date(Date.now() + 14 * 86400000).toISOString().split("T")[0]
            : existing.valid_until,
        updated_at: now,
      };
      setLocal(
        STORAGE_KEYS.QUOTATIONS,
        localQuotes.map((q) => (q.id === id ? updatedQuote! : q))
      );
    }

    if (!updatedQuote) throw new Error("Penawaran tidak ditemukan");

    // If approved or rejected, update ticket status and log
    if (updatedQuote.ticket_id) {
      try {
        const author = options?.authorName || "Finance";
        if (newStatus === "approved") {
          const nextStatus = options?.nextTicketStatus || "Disetujui Pelanggan";

          const { data: ticketData } = await supabase
            .from("service_orders")
            .select("unit_checks")
            .eq("id", updatedQuote.ticket_id)
            .single();
          const currentChecks = (ticketData?.unit_checks || {}) as Record<string, any>;
          const nextChecks = {
            ...currentChecks,
            _is_quotation_locked: false,
            _show_acc_popup: true,
            _acc_popup_quotation_number: updatedQuote.quotation_number,
            _acc_popup_quotation_id: updatedQuote.id,
            _latest_quotation: {
              ...(currentChecks._latest_quotation || {}),
              id: updatedQuote.id,
              quotation_number: updatedQuote.quotation_number,
              grand_total: updatedQuote.grand_total,
              status: "approved",
            },
          };

          const { error: accErr } = await supabase
            .from("service_orders")
            .update({
              status: nextStatus as any,
              is_locked: false,
              show_acc_popup: true,
              update_delay_reason: null,
              updated_at: new Date().toISOString(),
              unit_checks: nextChecks as any,
            } as any)
            .eq("id", updatedQuote.ticket_id);

          if (accErr) {
            await supabase
              .from("service_orders")
              .update({
                status: nextStatus as any,
                update_delay_reason: null,
                updated_at: new Date().toISOString(),
                unit_checks: nextChecks as any,
              })
              .eq("id", updatedQuote.ticket_id);
          }

          await supabase.from("service_updates").insert({
            order_id: updatedQuote.ticket_id,
            status: nextStatus as any,
            description: `[PENAWARAN DISETUJUI] Pelanggan menyetujui Surat Penawaran ${updatedQuote.quotation_number} (Rp ${updatedQuote.grand_total.toLocaleString("id-ID")}). Dikonfirmasi oleh ${author}.`,
            updated_by: options?.userId,
          });
        } else if (newStatus === "rejected") {
          const { data: ticketData } = await supabase
            .from("service_orders")
            .select("*")
            .eq("id", updatedQuote.ticket_id)
            .single();

          if (ticketData) {
            try {
              await inventoryService.restoreCancelledTicketSpareparts(ticketData);
            } catch (err) {
              console.warn("Failed to restore spareparts on quotation rejection:", err);
            }

            const currentChecks = (ticketData.unit_checks || {}) as Record<string, any>;
            const nextChecks = {
              ...currentChecks,
              _is_quotation_locked: false,
              _show_acc_popup: false,
              _latest_quotation: {
                ...(currentChecks._latest_quotation || {}),
                id: updatedQuote.id,
                quotation_number: updatedQuote.quotation_number,
                grand_total: updatedQuote.grand_total,
                status: "rejected",
              },
            };
            const { error: rejErr } = await supabase
              .from("service_orders")
              .update({
                status: "Cancelled" as any,
                is_locked: false,
                show_acc_popup: false,
                unit_checks: nextChecks as any,
              } as any)
              .eq("id", updatedQuote.ticket_id);

            if (rejErr) {
              await supabase
                .from("service_orders")
                .update({
                  status: "Cancelled" as any,
                  unit_checks: nextChecks as any,
                })
                .eq("id", updatedQuote.ticket_id);
            }
          } else {
            await supabase
              .from("service_orders")
              .update({ status: "Cancelled" as any })
              .eq("id", updatedQuote.ticket_id);
          }

          await supabase.from("service_updates").insert({
            order_id: updatedQuote.ticket_id,
            status: "Cancelled" as any,
            cancel_type: "Cancel by Customer",
            description: `[PENAWARAN DITOLAK] Pelanggan menolak Surat Penawaran ${updatedQuote.quotation_number} (Rp ${updatedQuote.grand_total.toLocaleString("id-ID")}). Status tiket otomatis diubah menjadi Cancel by Customer oleh ${author}.`,
            updated_by: options?.userId,
          });
        } else if (newStatus === "sent" || newStatus === "expired") {
          const { data: ticketData } = await supabase
            .from("service_orders")
            .select("unit_checks")
            .eq("id", updatedQuote.ticket_id)
            .single();
          const currentChecks = (ticketData?.unit_checks || {}) as Record<string, any>;
          const isSent = newStatus === "sent";
          const nextChecks = {
            ...currentChecks,
            _is_quotation_locked: isSent,
            _show_acc_popup: false,
            _latest_quotation: {
              ...(currentChecks._latest_quotation || {}),
              id: updatedQuote.id,
              quotation_number: updatedQuote.quotation_number,
              grand_total: updatedQuote.grand_total,
              status: newStatus,
            },
          };
          const { error: syncErr } = await supabase
            .from("service_orders")
            .update({
              is_locked: isSent,
              show_acc_popup: false,
              unit_checks: nextChecks as any,
            } as any)
            .eq("id", updatedQuote.ticket_id);

          if (syncErr) {
            await supabase
              .from("service_orders")
              .update({ unit_checks: nextChecks as any })
              .eq("id", updatedQuote.ticket_id);
          }
        }
      } catch (err) {
        console.warn("Failed to sync quotation status to service ticket:", err);
      }
    }

    if (newStatus === "approved" || newStatus === "rejected" || newStatus === "expired") {
      const evtType =
        newStatus === "approved"
          ? "quotation_approved"
          : newStatus === "rejected"
          ? "quotation_rejected"
          : "quotation_expired";
      void supabase.functions
        .invoke("notify-staff-update", {
          body: {
            action: "finance_event",
            order_id: updatedQuote.ticket_id || null,
            ticket_number: updatedQuote.ticket_number || null,
            updated_by: options?.userId || null,
            finance_event: {
              event_type: evtType,
              document_id: updatedQuote.id,
              document_number: updatedQuote.quotation_number,
              customer_name: updatedQuote.customer_company || updatedQuote.customer_name,
              grand_total: updatedQuote.grand_total,
              finance_url: `/dashboard/finance/documents?tab=quotations&previewId=${encodeURIComponent(
                updatedQuote.id
              )}`,
            },
          },
        })
        .catch((err) => console.warn("Push notification on quotation status change failed:", err));
    }

    return updatedQuote;
  },

  async updateQuotation(
    id: string,
    payload: {
      customer_name: string;
      customer_company?: string | null;
      customer_phone: string;
      customer_email?: string | null;
      device_info?: string | null;
      serial_number?: string | null;
      accessories?: string | null;
      damage_description?: string | null;
      technician_diagnosis?: string | null;
      items: {
        product_id?: string | null;
        description: string;
        quantity: number;
        unit?: string;
        unit_price: number;
        item_discount?: number;
        is_sparepart?: boolean;
        status?: "approved" | "cancelled";
      }[];
      discount_type: "fixed" | "percent";
      discount_value: number;
      is_tax_active?: boolean;
      tax_type?: string | null;
      tax_rate?: number | null;
      tax_amount?: number | null;
      tax_operation?: "add" | "deduct";
      notes?: string | null;
    }
  ): Promise<FinanceQuotation> {
    const existing = await this.getQuotationById(id);
    if (!existing) throw new Error("Penawaran tidak ditemukan");

    const isoNow = new Date().toISOString();
    const quotation_type = existing.quotation_type || (existing.ticket_id ? "service" : "goods");

    const updatedItems: FinanceQuotationItem[] = payload.items.map((it, idx) => {
      const qty = Math.max(1, Number(it.quantity) || 1);
      const price = Math.max(0, Number(it.unit_price) || 0);
      const lineGross = qty * price;
      const itemDiscount = Math.min(lineGross, Math.max(0, Number(it.item_discount) || 0));
      return {
        id: `qitem-${Date.now()}-${idx}`,
        quotation_id: id,
        product_id: it.product_id || null,
        description: it.description,
        quantity: qty,
        unit: it.unit || (quotation_type === "service" && !it.is_sparepart ? "Jasa" : "Pcs"),
        unit_price: price,
        item_discount: itemDiscount,
        subtotal: Math.max(0, lineGross - itemDiscount),
        is_sparepart: Boolean(it.is_sparepart),
        status: it.status === "cancelled" ? "cancelled" : "approved",
        created_at: isoNow,
      };
    });

    const subtotal = updatedItems
      .filter((item) => item.status !== "cancelled")
      .reduce((sum, item) => sum + item.subtotal, 0);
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
    const tax_amount = is_tax_active
      ? Math.max(0, Math.round(Number(payload.tax_amount) ?? (netAfterDiscount * tax_rate) / 100))
      : 0;
    const isDeductTax =
      is_tax_active &&
      (payload.tax_operation === "deduct" ||
        (!payload.tax_operation && /pph/i.test(tax_type || "")));
    const grand_total = is_tax_active
      ? isDeductTax
        ? Math.max(0, netAfterDiscount - tax_amount)
        : netAfterDiscount + tax_amount
      : netAfterDiscount;

    const updatedRecord: FinanceQuotation = {
      ...existing,
      customer_name: payload.customer_name,
      customer_company: payload.customer_company || null,
      customer_phone: payload.customer_phone,
      customer_email: payload.customer_email || null,
      device_info: payload.device_info ?? existing.device_info,
      serial_number: payload.serial_number ?? existing.serial_number,
      accessories: payload.accessories ?? existing.accessories,
      damage_description: payload.damage_description ?? existing.damage_description,
      technician_diagnosis: payload.technician_diagnosis ?? existing.technician_diagnosis,
      items: updatedItems,
      subtotal,
      discount_type: payload.discount_type,
      discount_value: payload.discount_value,
      total_discount,
      is_tax_active,
      tax_type,
      tax_rate,
      tax_amount,
      tax_operation: is_tax_active ? (isDeductTax ? "deduct" : "add") : null,
      grand_total,
      notes: payload.notes || null,
      updated_at: isoNow,
    };

    try {
      const updateHeader: any = {
        customer_name: updatedRecord.customer_name,
        customer_company: updatedRecord.customer_company,
        customer_phone: updatedRecord.customer_phone,
        customer_email: updatedRecord.customer_email,
        device_info: updatedRecord.device_info,
        serial_number: updatedRecord.serial_number,
        accessories: updatedRecord.accessories,
        damage_description: updatedRecord.damage_description,
        technician_diagnosis: updatedRecord.technician_diagnosis,
        subtotal,
        discount_type: payload.discount_type,
        discount_value: payload.discount_value,
        total_discount,
        is_tax_active,
        tax_type,
        tax_rate,
        tax_amount,
        grand_total,
        notes: updatedRecord.notes,
        updated_at: isoNow,
      };

      let { error } = await supabase
        .from("finance_quotations" as any)
        .update(updateHeader)
        .eq("id", id);

      if (error && /is_tax_active|tax_type|tax_rate|tax_amount/i.test(error.message || "")) {
        delete updateHeader.is_tax_active;
        delete updateHeader.tax_type;
        delete updateHeader.tax_rate;
        delete updateHeader.tax_amount;
        await supabase
          .from("finance_quotations" as any)
          .update(updateHeader)
          .eq("id", id);
      }

      // Replace items in DB
      await supabase
        .from("finance_quotation_items" as any)
        .delete()
        .eq("quotation_id", id);

      const dbItems = updatedItems.map((it) => ({
        quotation_id: id,
        product_id: it.product_id || null,
        description: it.description,
        quantity: it.quantity,
        unit: it.unit || "Pcs",
        unit_price: it.unit_price,
        item_discount: it.item_discount || 0,
        subtotal: it.subtotal,
        is_sparepart: it.is_sparepart,
        status: it.status || "approved",
      }));
      const { error: itemErr } = await supabase
        .from("finance_quotation_items" as any)
        .insert(dbItems);
      if (itemErr && /unit|item_discount|product_id|status/i.test(itemErr.message || "")) {
        await supabase.from("finance_quotation_items" as any).insert(
          updatedItems.map((it) => ({
            quotation_id: id,
            description: it.description,
            quantity: it.quantity,
            unit_price: it.unit_price,
            subtotal: it.subtotal,
            is_sparepart: it.is_sparepart,
          }))
        );
      }
    } catch (err) {
      console.warn("Supabase updateQuotation failed, updating localStorage:", err);
    }

    const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    setLocal(
      STORAGE_KEYS.QUOTATIONS,
      localQuotes.map((q) => (q.id === id ? updatedRecord : q))
    );

    return updatedRecord;
  },

  async toggleQuotationItemStatus(
    quotationId: string,
    itemId: string,
    nextStatus: "approved" | "cancelled"
  ): Promise<FinanceQuotation> {
    const existing = await this.getQuotationById(quotationId);
    if (!existing) throw new Error("Penawaran tidak ditemukan");

    const isoNow = new Date().toISOString();
    const targetItem = (existing.items || []).find((it) => it.id === itemId);
    const updatedItems: FinanceQuotationItem[] = (existing.items || []).map((it) =>
      it.id === itemId ? { ...it, status: nextStatus } : it
    );

    const subtotal = updatedItems
      .filter((it) => it.status !== "cancelled")
      .reduce((sum, it) => sum + (Number(it.subtotal) || 0), 0);

    let total_discount = 0;
    if (existing.discount_type === "percent") {
      total_discount = Math.round((subtotal * (existing.discount_value || 0)) / 100);
    } else {
      total_discount = Math.min(subtotal, existing.discount_value || 0);
    }
    const netAfterDiscount = Math.max(0, subtotal - total_discount);

    const is_tax_active = Boolean(existing.is_tax_active);
    const tax_rate = is_tax_active ? Math.max(0, Number(existing.tax_rate) || 0) : 0;
    const tax_amount = is_tax_active ? Math.max(0, Math.round((netAfterDiscount * tax_rate) / 100)) : 0;
    const isDeductTax =
      is_tax_active &&
      (existing.tax_operation === "deduct" ||
        (!existing.tax_operation && /pph/i.test(existing.tax_type || "")));
    const grand_total = is_tax_active
      ? isDeductTax
        ? Math.max(0, netAfterDiscount - tax_amount)
        : netAfterDiscount + tax_amount
      : netAfterDiscount;

    const updatedQuote: FinanceQuotation = {
      ...existing,
      items: updatedItems,
      subtotal,
      total_discount,
      tax_amount,
      grand_total,
      updated_at: isoNow,
    };

    try {
      await supabase
        .from("finance_quotation_items" as any)
        .update({ status: nextStatus })
        .eq("id", itemId);
    } catch {
      // ignore if DB column not yet present; localStorage tracks status
    }

    try {
      await supabase
        .from("finance_quotations" as any)
        .update({
          subtotal,
          total_discount,
          tax_amount,
          grand_total,
          updated_at: isoNow,
        })
        .eq("id", quotationId);
    } catch (err) {
      console.warn("Failed to update quotation totals in Supabase:", err);
    }

    const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    setLocal(
      STORAGE_KEYS.QUOTATIONS,
      localQuotes.map((q) => (q.id === quotationId ? updatedQuote : q))
    );

    // If linked to a service ticket, also sync matching sparepart status & stock
    if (existing.ticket_id && targetItem) {
      try {
        const { data: ticketData } = await supabase
          .from("service_orders")
          .select("id, ticket_number, unit_checks")
          .eq("id", existing.ticket_id)
          .maybeSingle();

        if (ticketData) {
          const checks = (ticketData.unit_checks || {}) as Record<string, any>;
          const usedParts = (checks._used_spareparts || []) as TicketSparepart[];
          const matchingPart = usedParts.find(
            (p) =>
              (targetItem.product_id && p.product_id === targetItem.product_id) ||
              p.product_name.toLowerCase() === targetItem.description.toLowerCase()
          );

          if (matchingPart) {
            await inventoryService.toggleTicketSparepartStatus(ticketData as any, matchingPart.id, nextStatus, {
              fromFinanceQuotation: true,
            });
          }

          const refreshedTicket = await supabase
            .from("service_orders")
            .select("unit_checks")
            .eq("id", existing.ticket_id)
            .maybeSingle();
          const refreshedChecks = (refreshedTicket.data?.unit_checks || checks) as Record<string, any>;

          await supabase
            .from("service_orders")
            .update({
              unit_checks: {
                ...refreshedChecks,
                _latest_quotation: {
                  ...(refreshedChecks._latest_quotation || {}),
                  id: quotationId,
                  quotation_number: existing.quotation_number,
                  grand_total,
                },
              } as any,
            })
            .eq("id", existing.ticket_id);
        }
      } catch (err) {
        console.warn("Failed to sync partial quotation item toggle to ticket:", err);
      }
    }

    return updatedQuote;
  },

  async rejectQuotationsOnTicketCancel(
    ticketId: string,
    ticketNumber?: string,
    reason?: string
  ): Promise<number> {
    const now = new Date().toISOString();
    const noteSuffix = reason
      ? `[Ditolak otomatis karena tiket servis dibatalkan (Cancel): ${reason}]`
      : "[Ditolak otomatis karena tiket servis dibatalkan (Cancel)]";
    const normTicketNo = String(ticketNumber || "").trim().toUpperCase();
    let updatedCount = 0;

    try {
      const allQuotes = await this.getQuotations();
      const targets = allQuotes.filter((q) => {
        const matchesTicket =
          (ticketId && q.ticket_id === ticketId) ||
          (normTicketNo && String(q.ticket_number || "").trim().toUpperCase() === normTicketNo);
        const isFinal =
          q.status === "rejected" ||
          q.status === "invoiced" ||
          q.status === "expired" ||
          Boolean(q.is_invoiced) ||
          Boolean(q.is_converted);
        return matchesTicket && !isFinal;
      });

      for (const q of targets) {
        const nextNotes = q.notes
          ? q.notes.includes("Ditolak otomatis karena tiket servis dibatalkan")
            ? q.notes
            : `${q.notes} | ${noteSuffix}`
          : noteSuffix;

        const { error } = await supabase
          .from("finance_quotations" as any)
          .update({
            status: "rejected",
            rejected_at: now,
            approval_source: q.approval_source || "ticket_cancel",
            ticket_id: q.ticket_id || ticketId,
            notes: nextNotes,
            updated_at: now,
          })
          .eq("id", q.id);

        if (error && /rejected_at|approval_source/i.test(error.message || "")) {
          await supabase
            .from("finance_quotations" as any)
            .update({
              status: "rejected",
              notes: nextNotes,
              updated_at: now,
            })
            .eq("id", q.id);
        }
        updatedCount += 1;
      }

      const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
      if (localQuotes.length > 0) {
        const nextLocal = localQuotes.map((q) => {
          const matchesTicket =
            (ticketId && q.ticket_id === ticketId) ||
            (normTicketNo && String(q.ticket_number || "").trim().toUpperCase() === normTicketNo);
          const isFinal =
            q.status === "rejected" ||
            q.status === "invoiced" ||
            q.status === "expired" ||
            Boolean(q.is_invoiced) ||
            Boolean(q.is_converted);
          if (!matchesTicket || isFinal) return q;
          return {
            ...q,
            status: "rejected" as const,
            rejected_at: now,
            approval_source: q.approval_source || "ticket_cancel",
            updated_at: now,
          };
        });
        setLocal(STORAGE_KEYS.QUOTATIONS, nextLocal);
      }
    } catch (err) {
      console.warn("Failed to reject linked quotations on ticket cancel:", err);
    }

    return updatedCount;
  },

  async dismissTicketAccPopup(
    orderId: string,
    currentChecks?: Record<string, any> | null
  ): Promise<Record<string, any>> {
    const nextChecks = {
      ...(currentChecks || {}),
      _show_acc_popup: false,
    };
    try {
      const { error } = await supabase
        .from("service_orders")
        .update({
          show_acc_popup: false,
          unit_checks: nextChecks as any,
        } as any)
        .eq("id", orderId);

      if (error) {
        await supabase
          .from("service_orders")
          .update({ unit_checks: nextChecks as any })
          .eq("id", orderId);
      }
    } catch (err) {
      console.warn("Failed to dismiss ticket ACC popup flag:", err);
    }
    return nextChecks;
  },

  async deleteQuotation(id: string): Promise<void> {
    const existing = await this.getQuotationById(id);

    try {
      await supabase.from("finance_quotation_items" as any).delete().eq("quotation_id", id);
      await supabase.from("finance_quotations" as any).delete().eq("id", id);

      if (existing?.ticket_id) {
        const { data: ticketData } = await supabase
          .from("service_orders")
          .select("id, unit_checks")
          .eq("id", existing.ticket_id)
          .single();

        if (ticketData) {
          const currentChecks = ((ticketData as any).unit_checks || {}) as Record<string, any>;
          if (currentChecks._latest_quotation?.id === id) {
            const nextChecks = { ...currentChecks };
            delete nextChecks._latest_quotation;
            nextChecks._is_quotation_locked = false;
            nextChecks._show_acc_popup = false;
            const { error: delSyncErr } = await supabase
              .from("service_orders")
              .update({
                is_locked: false,
                show_acc_popup: false,
                unit_checks: nextChecks as any,
              } as any)
              .eq("id", existing.ticket_id);
            if (delSyncErr) {
              await supabase
                .from("service_orders")
                .update({ unit_checks: nextChecks as any })
                .eq("id", existing.ticket_id);
            }
          }
        }
      }
    } catch (err) {
      console.warn("Supabase deleteQuotation failed, deleting local cache:", err);
    }

    const localQuotes = getLocal<FinanceQuotation[]>(STORAGE_KEYS.QUOTATIONS, []);
    setLocal(
      STORAGE_KEYS.QUOTATIONS,
      localQuotes.filter((q) => q.id !== id)
    );
  },
};
