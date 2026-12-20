import { supabase } from "@/integrations/supabase/client";
import { runSupabaseQuery, withRetry } from "@/lib/resilientFetch";
import { formatDeviceUnitName } from "@/lib/whatsapp";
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
  isWalkInCustomer,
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
export const posService = {
  generateApprovalTokenString(): string {
    const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    let rand = "";
    try {
      const bytes = new Uint8Array(10);
      crypto.getRandomValues(bytes);
      for (let i = 0; i < bytes.length; i++) {
        rand += chars[bytes[i] % chars.length];
      }
    } catch {
      rand = Math.random().toString(36).slice(2, 12).padEnd(10, "0");
    }
    return `tok_srv_${rand}`;
  },

  async ensureTicketApprovalToken(order: any): Promise<string> {
    if (!order?.id) throw new Error("Data tiket tidak valid");
    const checks = (order.unit_checks || {}) as Record<string, any>;
    const existingColToken =
      typeof order.approval_token === "string" ? order.approval_token.trim() : "";
    const existingCheckToken =
      typeof checks._approval_token === "string" ? checks._approval_token.trim() : "";

    if (
      existingColToken &&
      (!order.approval_status || order.approval_status === "pending")
    ) {
      return existingColToken;
    }

    const token = existingColToken || existingCheckToken || this.generateApprovalTokenString();
    const nowIso = new Date().toISOString();
    const nextChecks = {
      ...checks,
      _approval_token: token,
      _approval_token_created_at: nowIso,
      _approval_status: "pending",
    };

    try {
      const { error } = await supabase
        .from("service_orders")
        .update({
          approval_token: token,
          approval_token_created_at: nowIso,
          approval_status: "pending",
          unit_checks: nextChecks as any,
        } as any)
        .eq("id", order.id);

      if (error && /approval_token|approval_status/i.test(error.message || "")) {
        await supabase
          .from("service_orders")
          .update({ unit_checks: nextChecks as any })
          .eq("id", order.id);
      }
    } catch (err) {
      console.warn("Failed to persist approval_token on service_orders:", err);
    }

    return token;
  },

  buildCustomerApprovalWhatsAppMessage(
    order: any,
    approvalToken: string,
    overrides?: { totalCost?: number; actionNote?: string }
  ): string {
    const checks = (order?.unit_checks || {}) as Record<string, any>;
    const parts = ((checks._used_spareparts || []) as TicketSparepart[]).filter(
      (p) => p.status !== "cancelled"
    );
    const partsTotal = parts.reduce(
      (sum, p) => sum + (Number(p.selling_price) || 0) * (Number(p.quantity) || 1),
      0
    );
    const explicitLegacyLabor = Number(checks._service_labor_cost || 0);
    const totalCost =
      overrides?.totalCost !== undefined
        ? Number(overrides.totalCost)
        : parts.length > 0
          ? partsTotal + explicitLegacyLabor
          : Number(order?.estimated_cost ?? explicitLegacyLabor ?? 0);

    const brandModel = formatDeviceUnitName(order?.device_brand, order?.device_model);
    const unitBase =
      brandModel && brandModel !== "-"
        ? order?.device_type &&
          !brandModel.toLowerCase().includes(String(order.device_type).trim().toLowerCase())
          ? `${order.device_type} ${brandModel}`
          : brandModel
        : order?.device_type || "";
    const unitDisplay = unitBase
      ? order?.serial_number
        ? `${unitBase} / SN: ${order.serial_number}`
        : unitBase
      : order?.serial_number || "Perangkat Elektronik";

    const itemsSummary = parts
      .map((p) => `${p.product_name} (${p.quantity}x)`)
      .join(", ");

    const actionDisplay =
      overrides?.actionNote?.trim() ||
      checks._technician_action_note ||
      itemsSummary ||
      order?.damage_description ||
      order?.problem_explanation ||
      "Perbaikan unit sesuai hasil diagnosa teknisi";

    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const approvalUrl = `${origin}/track/${order?.ticket_number}?token=${encodeURIComponent(
      approvalToken
    )}`;

    return (
      `Halo Kak ${order?.customer_name || "Pelanggan"},\n\n` +
      `Berikut adalah hasil diagnosis & estimasi biaya perbaikan untuk unit Anda di Zona Service Balikpapan:\n\n` +
      `📋 No. Tiket: ${order?.ticket_number || "-"}\n` +
      `💻 Unit: ${unitDisplay}\n` +
      `🔍 Info Kerusakan & Perbaikan: ${actionDisplay}\n` +
      `💰 Estimasi Biaya: Rp ${Math.max(0, totalCost).toLocaleString("id-ID")}\n\n` +
      `Mohon konfirmasi persetujuan Anda untuk melanjutkan pengerjaan atau pembatalan melalui link resmi berikut:\n` +
      `🔗 ${approvalUrl}\n\n` +
      `(Link ini bersifat rahasia dan aman khusus untuk tiket Anda. Berlaku hingga konfirmasi dibuat).\n\n` +
      `Terima kasih,\n` +
      `Zona Service Balikpapan`
    );
  },

  async getUnbilledServiceOrders(): Promise<any[]> {
    try {
      const data = await runSupabaseQuery(async () =>
        supabase
          .from("service_orders")
          .select("*")
          .in("status", ["Siap diAmbil", "Selesai"])
          .is("deleted_at", null)
          .order("updated_at", { ascending: false })
      );

      if (!data) return getLocal<any[]>(STORAGE_KEYS.UNBILLED_ORDERS, []);

      const unbilled = data.filter((order) => {
        const checks = (order.unit_checks || {}) as Record<string, any>;
        return checks._invoice_status !== "invoiced";
      });
      setLocal(STORAGE_KEYS.UNBILLED_ORDERS, unbilled);
      return unbilled;
    } catch (err) {
      console.warn("Failed to fetch unbilled service orders from Supabase, using cache:", err);
      return getLocal<any[]>(STORAGE_KEYS.UNBILLED_ORDERS, []);
    }
  },
  // ─── Customers & Finance Settings (Digital Signature + Bank) ───
  async getSavedCustomers(): Promise<FinanceSavedCustomer[]> {
    try {
      const data = await runSupabaseQuery(async () =>
        supabase
          .from("saved_customers")
          .select("*")
          .order("created_at", { ascending: false })
      );
      const list = (data || []) as unknown as FinanceSavedCustomer[];
      setLocal(STORAGE_KEYS.SAVED_CUSTOMERS, list);
      return list;
    } catch (err) {
      console.warn("Failed to fetch saved_customers, using cache:", err);
      return getLocal<FinanceSavedCustomer[]>(STORAGE_KEYS.SAVED_CUSTOMERS, []);
    }
  },

  async searchCustomers(
    query: string,
    limit = 12
  ): Promise<FinanceSavedCustomer[]> {
    const cleanQ = (query || "").trim();
    if (cleanQ.length < 2) return [];

    const lowerQ = cleanQ.toLowerCase();
    const normDigits = normalizePhoneForMatch(cleanQ);
    const localPool = getLocal<FinanceSavedCustomer[]>(
      STORAGE_KEYS.SAVED_CUSTOMERS,
      []
    );

    const filterList = (list: FinanceSavedCustomer[]) =>
      list
        .filter((c) => {
          const nameMatch = (c.customer_name || "").toLowerCase().includes(lowerQ);
          const compMatch = (c.nama_perusahaan || "").toLowerCase().includes(lowerQ);
          const phoneRawMatch = (c.customer_phone || "").toLowerCase().includes(lowerQ);
          const phoneNormMatch =
            normDigits.length >= 2 &&
            normalizePhoneForMatch(c.customer_phone).includes(normDigits);
          return nameMatch || compMatch || phoneRawMatch || phoneNormMatch;
        })
        .slice(0, limit);

    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc(
        "search_customers",
        { p_query: cleanQ, p_limit: limit }
      );
      if (!rpcErr && Array.isArray(rpcData)) {
        return rpcData as unknown as FinanceSavedCustomer[];
      }

      const escaped = cleanQ.replace(/[,%()]/g, " ").trim();
      const orParts = [
        `customer_name.ilike.%${escaped}%`,
        `nama_perusahaan.ilike.%${escaped}%`,
        `customer_phone.ilike.%${escaped}%`,
      ];
      if (normDigits.length >= 3 && normDigits !== escaped) {
        orParts.push(`customer_phone.ilike.%${normDigits}%`);
      }

      const { data, error } = await supabase
        .from("saved_customers")
        .select("*")
        .or(orParts.join(","))
        .order("created_at", { ascending: false })
        .limit(limit);

      if (!error && Array.isArray(data)) {
        return data as unknown as FinanceSavedCustomer[];
      }
    } catch {
      // Fallback to cached local customers
    }

    return filterList(localPool);
  },

  async upsertCustomerFromTransaction(payload: {
    customer_id?: string | null;
    customer_name: string;
    customer_company?: string | null;
    customer_phone?: string | null;
    customer_address?: string | null;
    customer_email?: string | null;
    created_by?: string | null;
  }): Promise<FinanceSavedCustomer | null> {
    if (
      isWalkInCustomer(
        payload.customer_name,
        payload.customer_phone,
        payload.customer_company
      )
    ) {
      return null;
    }

    const cleanName = (payload.customer_name || "").trim();
    const cleanCompany = (payload.customer_company || "").trim() || null;
    const cleanPhone = (payload.customer_phone || "").trim();
    const cleanAddress = (payload.customer_address || "").trim() || null;
    const cleanEmail = (payload.customer_email || "").trim() || null;
    const normTargetPhone = normalizePhoneForMatch(cleanPhone);

    let actorId = payload.created_by || null;
    if (!actorId) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        actorId = authData?.user?.id || null;
      } catch {
        actorId = null;
      }
    }

    const syncLocalCache = (cust: FinanceSavedCustomer) => {
      const local = getLocal<FinanceSavedCustomer[]>(
        STORAGE_KEYS.SAVED_CUSTOMERS,
        []
      );
      const existsIdx = local.findIndex(
        (c) =>
          c.id === cust.id ||
          (normTargetPhone &&
            normalizePhoneForMatch(c.customer_phone) === normTargetPhone)
      );
      const next =
        existsIdx >= 0
          ? local.map((c, idx) => (idx === existsIdx ? cust : c))
          : [cust, ...local];
      setLocal(STORAGE_KEYS.SAVED_CUSTOMERS, next);
    };

    try {
      // Check existing by customer_id or normalized phone first
      const pool = await this.getSavedCustomers();
      const matched =
        (payload.customer_id
          ? pool.find((c) => c.id === payload.customer_id)
          : undefined) ||
        pool.find(
          (c) =>
            normTargetPhone &&
            normalizePhoneForMatch(c.customer_phone) === normTargetPhone
        );

      if (matched) {
        const updates: Record<string, any> = {};
        if (!matched.customer_address?.trim() && cleanAddress) {
          updates.customer_address = cleanAddress;
        }
        if (!matched.nama_perusahaan?.trim() && cleanCompany) {
          updates.nama_perusahaan = cleanCompany;
        }
        if (!matched.customer_email?.trim() && cleanEmail) {
          updates.customer_email = cleanEmail;
        }

        if (Object.keys(updates).length > 0 && !matched.id.startsWith("cust-")) {
          const { data: updData, error: updErr } = await supabase
            .from("saved_customers")
            .update(updates as any)
            .eq("id", matched.id)
            .select()
            .single();

          if (!updErr && updData) {
            const updatedRec = updData as unknown as FinanceSavedCustomer;
            syncLocalCache(updatedRec);
            return updatedRec;
          }
        }

        const mergedLocal: FinanceSavedCustomer = {
          ...matched,
          ...updates,
        };
        syncLocalCache(mergedLocal);
        return mergedLocal;
      }

      // Not found in pool -> try RPC upsert_saved_customer first
      const { data: rpcRow, error: rpcErr } = await supabase.rpc(
        "upsert_saved_customer",
        {
          p_customer_name: cleanName || cleanCompany || "Pelanggan",
          p_customer_phone: cleanPhone,
          p_nama_perusahaan: cleanCompany,
          p_customer_address: cleanAddress,
          p_customer_email: cleanEmail,
          p_created_by: actorId,
        }
      );

      if (!rpcErr && rpcRow) {
        const created = rpcRow as unknown as FinanceSavedCustomer;
        syncLocalCache(created);
        return created;
      }

      // Direct insert fallback if RPC isn't migrated yet
      if (actorId) {
        const created = await this.createSavedCustomer({
          customer_name: cleanName || cleanCompany || "Pelanggan",
          customer_phone: cleanPhone,
          customer_company: cleanCompany,
          customer_address: cleanAddress,
          customer_email: cleanEmail,
          created_by: actorId,
        });
        if (created) {
          syncLocalCache(created);
          return created;
        }
      }
    } catch (err) {
      console.warn("upsertCustomerFromTransaction warning:", err);
    }

    return null;
  },

  async createSavedCustomer(payload: {
    customer_name: string;
    customer_phone: string;
    customer_email?: string | null;
    nama_perusahaan?: string | null;
    customer_company?: string | null;
    customer_address?: string | null;
    created_by: string;
  }): Promise<FinanceSavedCustomer | null> {
    try {
      const insertObj: any = {
        customer_name: payload.customer_name.trim(),
        customer_phone: payload.customer_phone.trim(),
        customer_email: payload.customer_email?.trim() || null,
        nama_perusahaan:
          (payload.nama_perusahaan ?? payload.customer_company)?.trim() || null,
        customer_address: payload.customer_address?.trim() || null,
        created_by: payload.created_by,
      };
      let { data, error } = await supabase
        .from("saved_customers")
        .insert(insertObj)
        .select()
        .single();

      if (
        error &&
        /nama_perusahaan|customer_address/i.test(error.message || "")
      ) {
        if (/nama_perusahaan/i.test(error.message || "")) {
          delete insertObj.nama_perusahaan;
        }
        if (/customer_address/i.test(error.message || "")) {
          delete insertObj.customer_address;
        }
        const retry = await supabase
          .from("saved_customers")
          .insert(insertObj)
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) throw error;
      const created = data as unknown as FinanceSavedCustomer;
      const local = getLocal<FinanceSavedCustomer[]>(
        STORAGE_KEYS.SAVED_CUSTOMERS,
        []
      );
      setLocal(STORAGE_KEYS.SAVED_CUSTOMERS, [
        created,
        ...local.filter((c) => c.id !== created.id),
      ]);
      return created;
    } catch (err) {
      console.warn("Failed to create saved customer:", err);
      return null;
    }
  },

  async getFinanceSettings(): Promise<FinanceSettings> {
    const local = normalizeLegacyBankSettings(
      getLocal<FinanceSettings>(STORAGE_KEYS.SETTINGS, DEFAULT_FINANCE_SETTINGS)
    );
    try {
      const { data, error } = await supabase
        .from("finance_settings" as any)
        .select("*")
        .eq("id", "default")
        .maybeSingle();

      if (!error && data) {
        const merged = normalizeLegacyBankSettings({
          ...DEFAULT_FINANCE_SETTINGS,
          ...(data as any),
        });
        setLocal(STORAGE_KEYS.SETTINGS, merged);
        return merged;
      }
      setLocal(STORAGE_KEYS.SETTINGS, local);
      return local;
    } catch {
      return local;
    }
  },

  async saveFinanceSettings(
    payload: Partial<FinanceSettings> & { updated_by?: string | null }
  ): Promise<FinanceSettings> {
    const current = await this.getFinanceSettings();
    const updated: FinanceSettings = {
      ...current,
      ...payload,
      id: "default",
      updated_at: new Date().toISOString(),
    };
    setLocal(STORAGE_KEYS.SETTINGS, updated);

    try {
      await supabase.from("finance_settings" as any).upsert({
        id: "default",
        digital_signature_url: updated.digital_signature_url || null,
        signer_name: updated.signer_name || "Bambang Harmoko",
        signer_title: updated.signer_title || "Finance",
        bank_name: updated.bank_name || "Bank Mandiri",
        bank_account_number: updated.bank_account_number || "1490013639838",
        bank_account_holder: updated.bank_account_holder || "BAMBANG HARMOKO",
        updated_at: updated.updated_at,
        updated_by: payload.updated_by || null,
      });
    } catch (err) {
      console.warn("Supabase finance_settings upsert failed, saved locally:", err);
    }

    return updated;
  },
  /**
   * Owner-only: Edit Warranty duration on a 'Close' ticket, recalculate expiry from closed_at,
   * sync linked Struk/Invoice, record audit log, and broadcast real-time updates.
   */
  async updateClosedTicketWarranty(payload: {
    orderId: string;
    warrantyDays: number;
    reason?: string | null;
    warrantyNotes?: string | null;
  }): Promise<{
    id: string;
    ticket_number: string;
    warranty_duration: number;
    warranty_unit: string;
    warranty_start_date: string | null;
    warranty_expiry: string | null;
    warranty_notes: string | null;
    warranty_updated_by: string | null;
    warranty_updated_at: string;
    closed_at: string;
    revision_reason: string | null;
    unit_checks: Record<string, any>;
  }> {
    const cleanDays = Math.max(0, Math.floor(Number(payload.warrantyDays) || 0));
    const cleanReason = payload.reason?.trim() || null;
    const cleanNotes =
      payload.warrantyNotes !== undefined ? payload.warrantyNotes?.trim() || null : undefined;

    let resultData: any = null;

    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "update_closed_ticket_warranty",
      {
        _order_id: payload.orderId,
        _warranty_days: cleanDays,
        _reason: cleanReason,
        _warranty_notes: cleanNotes ?? null,
      }
    );

    if (!rpcError && rpcData) {
      resultData = rpcData;
    } else if (
      rpcError &&
      !/could not find the function|does not exist|schema cache/i.test(rpcError.message || "")
    ) {
      throw new Error(rpcError.message || "Gagal memperbarui masa garansi tiket");
    } else {
      // Fallback if SQL migration 20261213180000 has not been applied yet: verify Owner role strictly first
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData?.user?.id;
      if (!uid) throw new Error("Sesi login tidak valid");

      const { data: ownerRole } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", uid)
        .eq("role", "owner")
        .maybeSingle();
      if (!ownerRole) {
        throw new Error(
          "Akses ditolak: Hanya pengguna dengan role Owner yang diizinkan mengedit masa garansi tiket Close."
        );
      }

      const { data: orderRow, error: fetchErr } = await supabase
        .from("service_orders")
        .select("*")
        .eq("id", payload.orderId)
        .single();
      if (fetchErr || !orderRow) throw new Error("Tiket servis tidak ditemukan");
      if (orderRow.status !== "Close") {
        throw new Error("Fitur ini hanya berlaku untuk tiket servis yang sudah berstatus Close.");
      }

      const checks = ((orderRow.unit_checks || {}) as Record<string, any>);
      const { data: closeUpdate } = await supabase
        .from("service_updates")
        .select("created_at")
        .eq("order_id", payload.orderId)
        .eq("status", "Close" as any)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const closedAtIso =
        checks._warranty_start_date ||
        checks._invoiced_at ||
        closeUpdate?.created_at ||
        orderRow.updated_at ||
        new Date().toISOString();
      const closedAtDate = new Date(closedAtIso);
      const newStart = cleanDays > 0 ? closedAtDate.toISOString() : null;
      const newExpiry =
        cleanDays > 0
          ? new Date(closedAtDate.getTime() + cleanDays * 24 * 60 * 60 * 1000).toISOString()
          : null;
      const resolvedNotes =
        cleanNotes !== undefined
          ? cleanNotes
          : cleanDays === 0
          ? null
          : orderRow.warranty_notes || null;
      const nowIso = new Date().toISOString();

      const nextChecks: Record<string, any> = {
        ...checks,
        _warranty_duration: cleanDays,
        _warranty_unit: "hari",
        _warranty_start_date: newStart,
        _warranty_expiry: newExpiry,
        _warranty_notes: resolvedNotes,
        _warranty_updated_by: uid,
        _warranty_updated_at: nowIso,
        _warranty_revision_reason: cleanReason,
      };

      const { error: updErr } = await supabase
        .from("service_orders")
        .update({
          warranty_duration: cleanDays,
          warranty_unit: "hari",
          warranty_expiry: newExpiry,
          warranty_notes: resolvedNotes,
          warranty_updated_by: uid,
          warranty_updated_at: nowIso,
          unit_checks: nextChecks as any,
        } as any)
        .eq("id", payload.orderId);

      if (updErr && /warranty_updated_by|warranty_updated_at/i.test(updErr.message || "")) {
        const retry = await supabase
          .from("service_orders")
          .update({
            warranty_duration: cleanDays,
            warranty_unit: "hari",
            warranty_expiry: newExpiry,
            warranty_notes: resolvedNotes,
            unit_checks: nextChecks as any,
          })
          .eq("id", payload.orderId);
        if (retry.error) throw retry.error;
      } else if (updErr) {
        throw updErr;
      }

      // Sync linked finance_invoices in Supabase
      try {
        await supabase
          .from("finance_invoices" as any)
          .update({
            warranty_duration: cleanDays,
            warranty_start_date: newStart,
            warranty_end_date: newExpiry,
            warranty_notes: resolvedNotes,
            updated_at: nowIso,
          })
          .eq("ticket_id", payload.orderId)
          .neq("status", "void");
      } catch (invErr) {
        console.warn("Warranty invoice sync warning:", invErr);
      }

      // Audit trail in service_updates
      const prevDays = Number(orderRow.warranty_duration ?? checks._warranty_duration ?? 0);
      const expText = newExpiry
        ? ` (Berlaku s/d ${new Date(newExpiry).toLocaleDateString("id-ID", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })})`
        : "";
      await supabase.from("service_updates").insert({
        order_id: payload.orderId,
        status: "Close" as any,
        description: `[REVISI GARANSI OWNER] Masa garansi diperbarui dari ${prevDays} hari menjadi ${
          cleanDays > 0 ? `${cleanDays} hari` : "Tanpa Garansi (0 hari)"
        }${expText}.${cleanReason ? ` Alasan: ${cleanReason}` : ""}`,
        updated_by: uid,
      });

      resultData = {
        id: payload.orderId,
        ticket_number: orderRow.ticket_number,
        warranty_duration: cleanDays,
        warranty_unit: "hari",
        warranty_start_date: newStart,
        warranty_expiry: newExpiry,
        warranty_notes: resolvedNotes,
        warranty_updated_by: uid,
        warranty_updated_at: nowIso,
        closed_at: closedAtIso,
        revision_reason: cleanReason,
        unit_checks: nextChecks,
      };
    }

    // Mirror warranty update to cached Finance Invoices in localStorage so reprint is immediately updated
    try {
      const localInvoices = getLocal<FinanceInvoice[]>(STORAGE_KEYS.INVOICES, []);
      const linkedInvoiceId = resultData?.unit_checks?._invoice_id;
      const updatedInvoices = localInvoices.map((inv) =>
        inv.status !== "void" &&
        (inv.ticket_id === payload.orderId ||
          (linkedInvoiceId && inv.id === linkedInvoiceId))
          ? {
              ...inv,
              warranty_duration: resultData.warranty_duration,
              warranty_start_date: resultData.warranty_start_date,
              warranty_end_date: resultData.warranty_expiry,
              warranty_notes: resultData.warranty_notes,
              updated_at: resultData.warranty_updated_at || new Date().toISOString(),
            }
          : inv
      );
      setLocal(STORAGE_KEYS.INVOICES, updatedInvoices);
    } catch {
      // ignore local cache mirror error
    }

    // Notify Admin, Finance, & Technician via Web Push (non-blocking)
    try {
      const uid = resultData?.warranty_updated_by || null;
      void supabase.functions
        .invoke("notify-staff-update", {
          body: {
            order_id: payload.orderId,
            ticket_number: resultData?.ticket_number,
            status: "Close",
            updated_by: uid,
            action: "edit_data",
            note_content: `Masa garansi diubah menjadi ${
              cleanDays > 0 ? `${cleanDays} hari` : "Tanpa Garansi (0 hari)"
            }${cleanReason ? ` (${cleanReason})` : ""}`,
          },
        })
        .catch(() => {});
    } catch {
      // ignore push error
    }

    return resultData;
  },
};
