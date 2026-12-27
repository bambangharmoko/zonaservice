import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import { useAuth } from "@/contexts/AuthContext";
import { useRealtimeSync } from "@/contexts/RealtimeProvider";
import { supabase } from "@/integrations/supabase/client";
import {
  financeService,
  FinanceProduct,
  FinanceInvoice,
  FinanceQuotation,
  FinanceSavedCustomer,
  FinanceSettings,
  InvoiceTransactionType,
  TicketSparepart,
  isWalkInCustomer,
  normalizePhoneForMatch,
  previewNextInvoiceNumber,
} from "@/services/financeService";
import { CustomerAutocompleteInput } from "@/components/finance/CustomerAutocompleteInput";
import { safeFormatDatePrint } from "@/components/finance/print/printUtils";
import { ReceiptPreviewDialog, InvoicePrintDocMode } from "@/components/finance/ReceiptPreviewDialog";
import { QuotationFormWorkspace } from "@/components/finance/QuotationFormWorkspace";
import { SuratJalanFormWorkspace } from "@/components/finance/SuratJalanFormWorkspace";
import { QuotationPreviewDialog } from "@/components/finance/QuotationPreviewDialog";
import { SignaturePadDialog } from "@/components/finance/SignaturePadDialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Receipt,
  CheckCircle,
  DollarSign,
  User,
  Phone,
  CreditCard,
  QrCode,
  Banknote,
  Package,
  Layers,
  Wrench,
  X,
  Laptop,
  Check,
  Tag,
  FileText,
  PenTool,
  ExternalLink,
  Building2,
  MapPin,
  Truck,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";

interface CartItem {
  id: string;
  product_id?: string;
  product_name: string;
  sku?: string | null;
  purchase_price: number;
  selling_price: number;
  quantity: number;
  max_stock?: number;
  unit?: string;
  is_from_ticket?: boolean;
  is_service_labor?: boolean;
  product?: FinanceProduct;
}

export default function FinancePOS() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryInvoiceId = searchParams.get("invoiceId");
  const queryTab = searchParams.get("tab");
  const queryOrderId = searchParams.get("orderId");
  const queryTicketId = searchParams.get("ticketId");
  const queryQuotationId = searchParams.get("quotationId");
  const querySjSourceId = searchParams.get("sjSourceId");
  const prefillOrderId =
    queryOrderId ||
    ((queryTab === "struk" || queryTab === "pos" || queryTab === "invoice") && queryTicketId
      ? queryTicketId
      : null);

  type PosEntryTab = "struk" | "invoice" | "surat_jalan" | "quotation";

  const [entryTab, setEntryTab] = useState<PosEntryTab>(() => {
    if (queryTab === "surat_jalan" || queryTab === "sj" || querySjSourceId) {
      return "surat_jalan";
    }
    if (queryTab === "invoice") return "invoice";
    if (queryTab === "struk" || queryTab === "pos") return "struk";
    if (queryTab === "quotation" || (queryTicketId && !prefillOrderId)) return "quotation";
    return "struk";
  });

  const [products, setProducts] = useState<FinanceProduct[]>([]);
  const [quotations, setQuotations] = useState<FinanceQuotation[]>([]);
  const [existingInvoices, setExistingInvoices] = useState<FinanceInvoice[]>([]);
  const [savedCustomers, setSavedCustomers] = useState<FinanceSavedCustomer[]>([]);
  const [financeSettings, setFinanceSettings] = useState<FinanceSettings>({
    id: "default",
    digital_signature_url: null,
    signer_name: "Bambang Harmoko",
    signer_title: "Finance",
    bank_name: "Bank Mandiri",
    bank_account_number: "1490013639838",
    bank_account_holder: "BAMBANG HARMOKO",
  });
  const [searchProduct, setSearchProduct] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Semua");
  const [cart, setCart] = useState<CartItem[]>([]);

  // Service Ticket & Approved Quotation Integration State
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null);
  const [selectedTicketWarranty, setSelectedTicketWarranty] = useState<{ duration: number; notes: string }>({ duration: 0, notes: "" });
  const [techInputWarrantyDuration, setTechInputWarrantyDuration] = useState<number | null>(null);
  const [selectedQuotation, setSelectedQuotation] = useState<FinanceQuotation | null>(null);
  const [manualTxCategory, setManualTxCategory] = useState<InvoiceTransactionType>("penjualan");
  const loadedQuotationRef = useRef<string | null>(null);
  const loadedPrefillOrderRef = useRef<string | null>(null);
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [quotationModalOpen, setQuotationModalOpen] = useState(false);
  const [quotationSearch, setQuotationSearch] = useState("");
  const [unbilledTickets, setUnbilledTickets] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [ticketSearch, setTicketSearch] = useState("");

  // Checkout states
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [saveCustomerToDb, setSaveCustomerToDb] = useState<boolean>(true);
  const [customerName, setCustomerName] = useState("Umum");
  const [customerCompany, setCustomerCompany] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [includeDeliveryOrder, setIncludeDeliveryOrder] = useState(false);
  const [discountType, setDiscountType] = useState<"fixed" | "percent">("fixed");
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [isTaxActive, setIsTaxActive] = useState(false);
  const [taxType, setTaxType] = useState<string>("PPN");
  const [taxRate, setTaxRate] = useState<number>(0);
  const [taxOperation, setTaxOperation] = useState<"add" | "deduct">("add");
  const [taxManualOverride, setTaxManualOverride] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"Tunai" | "Transfer" | "QRIS">("Tunai");
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Post-creation previews & signature settings
  const [printedInvoice, setPrintedInvoice] = useState<FinanceInvoice | null>(null);
  const [printedDocMode, setPrintedDocMode] = useState<InvoicePrintDocMode>("struk_a6");
  const [previewQuotation, setPreviewQuotation] = useState<FinanceQuotation | null>(null);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const results = await Promise.allSettled([
        financeService.getProducts(),
        financeService.getQuotations(),
        financeService.getSavedCustomers(),
        financeService.getFinanceSettings(),
        financeService.getInvoices(),
      ]);
      if (results[0].status === "fulfilled") {
        const nextProducts = results[0].value;
        setProducts(nextProducts);
        setCart((prevCart) =>
          prevCart.map((item) => {
            if (!item.product_id || item.is_from_ticket || item.is_service_labor) return item;
            const updatedProd = nextProducts.find((p) => p.id === item.product_id);
            if (!updatedProd) return item;
            return {
              ...item,
              max_stock: updatedProd.stock,
              product: updatedProd,
            };
          })
        );
      }
      if (results[1].status === "fulfilled") setQuotations(results[1].value);
      if (results[2].status === "fulfilled") setSavedCustomers(results[2].value);
      if (results[3].status === "fulfilled") setFinanceSettings(results[3].value);
      if (results[4].status === "fulfilled") setExistingInvoices(results[4].value);
    } catch (err) {
      console.warn("Partial load warning on POS data:", err);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useRealtimeSync(
    [
      "finance_products",
      "finance_quotations",
      "finance_invoices",
      "saved_customers",
      "finance_settings",
      "service_orders",
    ],
    () => {
      loadData();
      if (ticketModalOpen) {
        financeService
          .getUnbilledServiceOrders()
          .then((orders) => setUnbilledTickets(orders))
          .catch(() => { });
      }
    }
  );

  // React to URL query tab/orderId/ticketId/quotationId switches
  useEffect(() => {
    if (queryTab === "surat_jalan" || queryTab === "sj" || querySjSourceId) {
      setEntryTab("surat_jalan");
    } else if (queryTab === "invoice") {
      setEntryTab("invoice");
    } else if (queryTab === "pos" || queryTab === "struk") {
      setEntryTab("struk");
    } else if (queryQuotationId) {
      setEntryTab((prev) => (prev === "invoice" ? "invoice" : "struk"));
    } else if (queryTab === "quotation" || (queryTicketId && !prefillOrderId)) {
      setEntryTab("quotation");
    }
  }, [queryTab, queryTicketId, prefillOrderId, queryQuotationId, querySjSourceId]);

  const applyQuotationToCart = useCallback(
    async (
      quote: FinanceQuotation,
      options?: { preserveEntryTab?: boolean; preferredTab?: string | null }
    ) => {
      if (
        quote.is_converted ||
        quote.is_invoiced ||
        quote.status === "invoiced" ||
        quote.invoice_id
      ) {
        toast.info(
          `Penawaran ${quote.quotation_number} sudah diterbitkan nota (${quote.invoice_number || "ZS"
          }). Mengarahkan ke Kelola Dokumen.`
        );
        const destTab = /^ZS\/INV/i.test(quote.invoice_number || "")
          ? "invoice"
          : "struk";
        navigate(
          `/dashboard/finance/documents?tab=${destTab}&invoiceId=${encodeURIComponent(
            quote.invoice_id || quote.invoice_number || ""
          )}`,
          { replace: true }
        );
        return;
      }

      if (quote.status !== "approved") {
        toast.warning(
          "Hanya penawaran berstatus Disetujui yang dapat diterbitkan Struk / Invoice."
        );
        return;
      }

      if (!options?.preserveEntryTab) {
        if (options?.preferredTab === "invoice") {
          setEntryTab("invoice");
        } else if (options?.preferredTab === "struk") {
          setEntryTab("struk");
        } else {
          setEntryTab(
            quote.customer_company?.trim() || quote.is_tax_active
              ? "invoice"
              : "struk"
          );
        }
      }

      setSelectedQuotation(quote);
      setCustomerName(quote.customer_name || quote.customer_company || "Umum");
      setCustomerCompany(quote.customer_company || "");
      setCustomerPhone(quote.customer_phone || "");
      const normQuotePhone = normalizePhoneForMatch(quote.customer_phone);
      const matchedSavedCust =
        (quote.customer_id
          ? savedCustomers.find((c) => c.id === quote.customer_id)
          : undefined) ||
        savedCustomers.find(
          (c) =>
            normQuotePhone &&
            normalizePhoneForMatch(c.customer_phone) === normQuotePhone
        );
      setSelectedCustomerId(quote.customer_id || matchedSavedCust?.id || null);
      if (matchedSavedCust?.customer_address) {
        setCustomerAddress(matchedSavedCust.customer_address);
      }
      setDiscountType(quote.discount_type || "fixed");
      setDiscountValue(Number(quote.discount_value || 0));

      const isServiceQuote =
        quote.quotation_type === "service" ||
        Boolean(quote.ticket_id) ||
        /^ZS\/OFF-SVC/i.test(quote.quotation_number || "");
      setManualTxCategory(isServiceQuote ? "jasa" : "penjualan");

      const taxActive = Boolean(quote.is_tax_active);
      setIsTaxActive(taxActive);
      setTaxType(quote.tax_type || "PPN");
      setTaxRate(Number(quote.tax_rate ?? 0));
      const netAfterDisc = Math.max(
        0,
        (quote.subtotal || 0) - (quote.total_discount || 0)
      );
      const resolvedTaxOp: "add" | "deduct" =
        quote.tax_operation === "deduct" ||
          ((quote.tax_amount || 0) > 0 && quote.grand_total < netAfterDisc) ||
          (/pph/i.test(quote.tax_type || "") && quote.grand_total <= netAfterDisc)
          ? "deduct"
          : "add";
      setTaxOperation(resolvedTaxOp);
      const autoExpected = Math.round(
        (netAfterDisc * (Number(quote.tax_rate) || 0)) / 100
      );
      const savedTaxAmt = Number(quote.tax_amount || 0);
      setTaxManualOverride(
        taxActive && savedTaxAmt !== autoExpected ? savedTaxAmt : null
      );

      const ticketUsedProductIds = new Set<string>();
      if (quote.ticket_id) {
        try {
          const { data: ticketRow } = await supabase
            .from("service_orders")
            .select("*")
            .eq("id", quote.ticket_id)
            .single();

          if (ticketRow) {
            const checks = (ticketRow.unit_checks || {}) as Record<string, any>;
            const usedParts = (checks._used_spareparts || []) as TicketSparepart[];
            usedParts.forEach((p) => {
              if (p.product_id) ticketUsedProductIds.add(p.product_id);
            });
            const dur =
              typeof ticketRow.warranty_duration === "number"
                ? ticketRow.warranty_duration
                : Number(checks._warranty_duration ?? 0);
            const wNotes = ticketRow.warranty_notes || checks._warranty_notes || "";
            setSelectedTicket(ticketRow);
            setSelectedTicketWarranty({ duration: dur, notes: wNotes });
            setTechInputWarrantyDuration(dur);
          }
        } catch {
          setSelectedTicket({
            id: quote.ticket_id,
            ticket_number: quote.ticket_number,
            customer_name: quote.customer_name,
            customer_phone: quote.customer_phone,
            device_type: quote.device_info,
            status: "Siap diAmbil",
          });
          setTechInputWarrantyDuration(0);
        }
      } else {
        setSelectedTicket(null);
        setSelectedTicketWarranty({ duration: 0, notes: "" });
        setTechInputWarrantyDuration(null);
      }

      const latestProducts =
        products.length > 0 ? products : await financeService.getProducts();
      const prodMap = new Map(latestProducts.map((p) => [p.id, p]));

      const convertedItems: CartItem[] = (quote.items || [])
        .filter((it) => it.status !== "cancelled")
        .map((it, idx) => {
          const matchedProd = it.product_id ? prodMap.get(it.product_id) : undefined;
          const qty = Math.max(1, Number(it.quantity) || 1);
          const effectiveUnitPrice =
            it.item_discount && it.item_discount > 0
              ? Math.max(0, Math.round((it.subtotal || 0) / qty))
              : Number(it.unit_price || 0);
          const alreadyDeductedOnTicket = Boolean(
            quote.ticket_id &&
            it.is_sparepart &&
            (!it.product_id || ticketUsedProductIds.has(it.product_id))
          );
          const isServiceLabor = Boolean(
            quote.ticket_id && !it.is_sparepart && !it.product_id
          );

          return {
            id: `quote-${quote.id}-${idx}-${Date.now()}`,
            product_id: it.product_id || undefined,
            product_name: it.description,
            sku: matchedProd?.sku || null,
            purchase_price: matchedProd?.purchase_price ?? 0,
            selling_price: effectiveUnitPrice,
            quantity: qty,
            max_stock: matchedProd?.stock,
            unit: it.unit || matchedProd?.unit || "Pcs",
            is_from_ticket: alreadyDeductedOnTicket,
            is_service_labor: isServiceLabor,
            product: matchedProd,
          };
        });

      setCart(convertedItems);
      setAmountPaid(Number(quote.grand_total || 0));
      setNotes(
        quote.ticket_number
          ? `Tiket Servis #${quote.ticket_number} | Ref. Penawaran: ${quote.quotation_number}`
          : `Ref. Penawaran: ${quote.quotation_number}`
      );
      setQuotationModalOpen(false);
      toast.success(
        `Penawaran ${quote.quotation_number} otomatis dimuat! Silakan pilih metode pembayaran.`
      );
    },
    [navigate, products]
  );

  // Auto-fill POS cart when launched via ?quotationId=... from Kelola Penawaran
  useEffect(() => {
    if (!queryQuotationId) return;
    if (loadedQuotationRef.current === queryQuotationId) return;

    let cancelled = false;
    (async () => {
      try {
        const quote =
          quotations.find(
            (q) => q.id === queryQuotationId || q.quotation_number === queryQuotationId
          ) || (await financeService.getQuotationById(queryQuotationId));

        if (cancelled) return;
        loadedQuotationRef.current = queryQuotationId;

        if (!quote) {
          toast.error("Dokumen penawaran tidak ditemukan.");
          return;
        }

        await applyQuotationToCart(quote, {
          preserveEntryTab: false,
          preferredTab: queryTab,
        });

        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete("quotationId");
        setSearchParams(nextParams, { replace: true });
      } catch (err) {
        console.error("Failed to load quotation to POS:", err);
        toast.error("Gagal menarik data penawaran ke form transaksi");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [queryQuotationId, queryTab, quotations, applyQuotationToCart]);

  // Redirect stale ?invoiceId=... links to Kelola Penawaran & Struk Management Center
  useEffect(() => {
    if (!queryInvoiceId) return;
    navigate(`/dashboard/finance/documents?tab=invoices&invoiceId=${encodeURIComponent(queryInvoiceId)}`, {
      replace: true,
    });
  }, [queryInvoiceId, navigate]);

  // Filter products
  const categories = useMemo(() => {
    const set = new Set(products.map((p) => p.category));
    return ["Semua", ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchCat = selectedCategory === "Semua" || p.category === selectedCategory;
      const matchSearch =
        p.name.toLowerCase().includes(searchProduct.toLowerCase()) ||
        (p.sku && p.sku.toLowerCase().includes(searchProduct.toLowerCase()));
      return matchCat && matchSearch;
    });
  }, [products, selectedCategory, searchProduct]);

  // Load Unbilled Tickets for selection
  const handleOpenTicketModal = async () => {
    setTicketModalOpen(true);
    setLoadingTickets(true);
    try {
      const orders = await financeService.getUnbilledServiceOrders();
      setUnbilledTickets(orders);
    } catch (err) {
      console.error("Failed to load unbilled tickets:", err);
      toast.error("Gagal memuat daftar tiket servis");
    } finally {
      setLoadingTickets(false);
    }
  };

  // Select a service ticket to bill (used by both modal picker and direct ?orderId=... links)
  const handleSelectTicket = useCallback(
    (order: any) => {
      setSelectedQuotation(null);
      setSelectedTicket(order);
      setManualTxCategory("jasa");
      setTicketModalOpen(false);

      // Auto-fill customer info
      const checks = (order.unit_checks || {}) as Record<string, any>;
      if (order.customer_name) setCustomerName(order.customer_name);
      setCustomerCompany(checks._customer_company || "");
      if (order.customer_phone) setCustomerPhone(order.customer_phone);
      const normTicketPhone = normalizePhoneForMatch(order.customer_phone);
      const matchedTicketCust =
        (order.saved_customer_id
          ? savedCustomers.find((c) => c.id === order.saved_customer_id)
          : undefined) ||
        savedCustomers.find(
          (c) =>
            normTicketPhone &&
            normalizePhoneForMatch(c.customer_phone) === normTicketPhone
        );
      setSelectedCustomerId(
        order.saved_customer_id || matchedTicketCust?.id || null
      );
      if (checks._customer_address || matchedTicketCust?.customer_address) {
        setCustomerAddress(
          checks._customer_address || matchedTicketCust?.customer_address || ""
        );
      }

      const parts = ((checks._used_spareparts || []) as TicketSparepart[]).filter(
        (p) => p.status !== "cancelled"
      );
      const techActionNote = String(checks._technician_action_note || "").trim();
      const explicitLegacyLabor = Number(checks._service_labor_cost || 0);
      const deviceName = [order.device_type, order.device_brand, order.device_model]
        .filter(Boolean)
        .join(" ");

      // Simpan masa garansi tiket yang ditentukan teknisi
      const dur = typeof order.warranty_duration === "number"
        ? order.warranty_duration
        : Number(checks._warranty_duration ?? 0);
      const wNotes = order.warranty_notes || checks._warranty_notes || "";
      setSelectedTicketWarranty({ duration: dur, notes: wNotes });
      setTechInputWarrantyDuration(dur);

      const newTicketItems: CartItem[] = [];

      // 1. Item barang/sparepart & jasa yang diinput teknisi pada tiket (Single Source of Truth)
      parts.forEach((p) => {
        const isServiceItem = Boolean(p.is_service || p.category === "Jasa");
        newTicketItems.push({
          id: `part-${p.id}`,
          product_id: p.product_id,
          product_name: p.product_name,
          sku: p.sku,
          purchase_price: isServiceItem ? 0 : p.purchase_price,
          selling_price: p.selling_price,
          quantity: p.quantity,
          is_from_ticket: !isServiceItem,
          is_service_labor: isServiceItem,
        });
      });

      // 2. Fallback untuk tiket lama yang masih memakai _service_labor_cost terpisah atau belum memiliki item
      if (explicitLegacyLabor > 0 || newTicketItems.length === 0) {
        const fallbackCost =
          explicitLegacyLabor > 0
            ? explicitLegacyLabor
            : newTicketItems.length === 0
              ? Number(order.final_cost ?? order.estimated_cost ?? 0)
              : 0;
        const laborTitle = techActionNote
          ? `Jasa Servis: ${techActionNote}`
          : `Jasa Servis - Tiket #${order.ticket_number}${deviceName ? ` (${deviceName})` : ""}`;

        newTicketItems.push({
          id: `labor-${order.id}`,
          product_name: laborTitle,
          purchase_price: 0,
          selling_price: fallbackCost > 0 ? fallbackCost : 0,
          quantity: 1,
          is_service_labor: true,
        });
      }

      // Keep retail items if already present in cart
      setCart((prevCart) => [
        ...newTicketItems,
        ...prevCart.filter((item) => !item.is_service_labor && !item.is_from_ticket),
      ]);

      toast.success(`Tiket #${order.ticket_number} berhasil dimuat ke kasir!`);
    },
    [savedCustomers]
  );

  // Auto-prefill when launched directly from OrderDetail via ?tab=struk&orderId=... or ?tab=invoice&orderId=...
  useEffect(() => {
    if (!prefillOrderId) return;
    if (entryTab !== "struk" && entryTab !== "invoice") return;
    if (loadedPrefillOrderRef.current === prefillOrderId) return;

    let cancelled = false;
    (async () => {
      try {
        const unbilled = await financeService.getUnbilledServiceOrders().catch(() => []);
        if (cancelled) return;

        let matched = unbilled.find(
          (o: any) => o.id === prefillOrderId || o.ticket_number === prefillOrderId
        );

        if (!matched) {
          const isUuid =
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
              prefillOrderId
            );
          const { data: rowData } = await supabase
            .from("service_orders")
            .select("*")
            .eq(isUuid ? "id" : "ticket_number", isUuid ? prefillOrderId : prefillOrderId.toUpperCase())
            .maybeSingle();
          matched = rowData || undefined;
        }

        if (cancelled) return;
        loadedPrefillOrderRef.current = prefillOrderId;

        if (!matched) {
          toast.error("Data tiket servis tidak ditemukan untuk dimuat otomatis.");
          return;
        }

        const checks = (matched.unit_checks || {}) as Record<string, any>;
        if (matched.status === "Close" || checks._invoice_status === "invoiced") {
          toast.info(
            `Tiket #${matched.ticket_number} sudah diterbitkan Struk/Invoice sebelumnya.`
          );
          return;
        }

        handleSelectTicket(matched);
      } catch (err) {
        console.error("Failed to auto-prefill ticket in FinancePOS:", err);
        toast.error("Gagal memuat otomatis data tiket ke form transaksi.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [prefillOrderId, entryTab, handleSelectTicket]);

  // Detach selected ticket
  const handleDetachTicket = () => {
    setSelectedTicket(null);
    setSelectedTicketWarranty({ duration: 0, notes: "" });
    setTechInputWarrantyDuration(null);
    setCart((prev) => prev.filter((item) => !item.is_service_labor && !item.is_from_ticket));
    if (searchParams.has("orderId") || ((queryTab === "struk" || queryTab === "invoice") && searchParams.has("ticketId"))) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("orderId");
      if (queryTab === "struk" || queryTab === "invoice") {
        nextParams.delete("ticketId");
      }
      setSearchParams(nextParams, { replace: true });
    }
    toast.info("Tiket servis dilepas dari kasir");
  };

  // Detach converted quotation
  const handleDetachQuotation = () => {
    setSelectedQuotation(null);
    setIsTaxActive(false);
    setTaxType("PPN");
    setTaxRate(0);
    setTaxOperation("add");
    setTaxManualOverride(null);
    toast.info("Tautan dokumen penawaran dilepas dari transaksi ini");
  };

  // Cart operations with Stock Validation
  const addToCart = (product: FinanceProduct) => {
    const existing = cart.find((item) => item.product_id === product.id && !item.is_from_ticket);
    const currentQty = existing ? existing.quantity : 0;

    // Check available stock
    if (product.stock <= 0) {
      toast.error(`Stok "${product.name}" habis!`);
      return;
    }

    if (currentQty + 1 > product.stock) {
      toast.error(`Maksimal stok tersedia hanya ${product.stock} ${product.unit}`);
      return;
    }

    if (existing) {
      setCart(
        cart.map((item) =>
          item.id === existing.id ? { ...item, quantity: item.quantity + 1 } : item
        )
      );
    } else {
      setCart([
        ...cart,
        {
          id: `retail-${product.id}-${Date.now()}`,
          product_id: product.id,
          product_name: product.name,
          sku: product.sku,
          purchase_price: product.purchase_price,
          selling_price: product.selling_price,
          quantity: 1,
          max_stock: product.stock,
          unit: product.unit,
          is_from_ticket: false,
          product,
        },
      ]);
    }
  };

  const updateQuantity = (itemId: string, delta: number) => {
    const existing = cart.find((item) => item.id === itemId);
    if (!existing) return;

    if (existing.is_service_labor) {
      // Labor quantity stays 1
      return;
    }

    const newQty = existing.quantity + delta;
    if (newQty <= 0) {
      removeFromCart(itemId);
      return;
    }

    if (existing.max_stock !== undefined && newQty > existing.max_stock) {
      toast.error(`Maksimal stok tersedia hanya ${existing.max_stock} ${existing.unit || "item"}`);
      return;
    }

    setCart(
      cart.map((item) =>
        item.id === itemId ? { ...item, quantity: newQty } : item
      )
    );
  };

  const updateLaborPrice = (itemId: string, newPrice: number) => {
    setCart(
      cart.map((item) =>
        item.id === itemId ? { ...item, selling_price: Math.max(0, newPrice) } : item
      )
    );
  };

  const removeFromCart = (itemId: string) => {
    setCart(cart.filter((item) => item.id !== itemId));
  };

  const clearCart = () => {
    setCart([]);
    setSelectedTicket(null);
    setSelectedTicketWarranty({ duration: 0, notes: "" });
    setTechInputWarrantyDuration(null);
    setSelectedQuotation(null);
    setManualTxCategory("penjualan");
    loadedQuotationRef.current = null;
    setSelectedCustomerId(null);
    setSaveCustomerToDb(true);
    setCustomerName("Umum");
    setCustomerCompany("");
    setCustomerPhone("");
    setCustomerAddress("");
    setIncludeDeliveryOrder(false);
    setDiscountValue(0);
    setIsTaxActive(false);
    setTaxType("PPN");
    setTaxRate(0);
    setTaxOperation("add");
    setTaxManualOverride(null);
    setAmountPaid(0);
    setNotes("");
  };

  // Calculations
  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.selling_price * item.quantity, 0),
    [cart]
  );

  const discountAmount = useMemo(() => {
    if (discountType === "percent") {
      return Math.round((subtotal * (discountValue || 0)) / 100);
    }
    return Math.min(subtotal, discountValue || 0);
  }, [subtotal, discountType, discountValue]);

  const netAfterDiscount = Math.max(0, subtotal - discountAmount);

  const taxAmount = useMemo(() => {
    if (!isTaxActive) return 0;
    if (taxManualOverride !== null) return Math.max(0, Math.round(taxManualOverride));
    return Math.round((netAfterDiscount * (taxRate || 0)) / 100);
  }, [isTaxActive, taxManualOverride, netAfterDiscount, taxRate]);

  const grandTotal = useMemo(() => {
    if (!isTaxActive) return netAfterDiscount;
    return taxOperation === "deduct"
      ? Math.max(0, netAfterDiscount - taxAmount)
      : netAfterDiscount + taxAmount;
  }, [isTaxActive, netAfterDiscount, taxOperation, taxAmount]);

  const dpRequirementAmount = grandTotal > 1_000_000 ? Math.round(grandTotal * 0.2) : 0;
  const remainingAfterDp = grandTotal > 1_000_000 ? Math.max(0, grandTotal - dpRequirementAmount) : 0;

  const changeAmount = paymentMethod === "Tunai" ? Math.max(0, amountPaid - grandTotal) : 0;

  const approvedAvailableQuotations = useMemo(() => {
    return quotations.filter(
      (q) =>
        q.status === "approved" &&
        !q.is_converted &&
        !q.is_invoiced &&
        !q.invoice_id
    );
  }, [quotations]);

  const filteredApprovedQuotations = useMemo(() => {
    const q = quotationSearch.trim().toLowerCase();
    return approvedAvailableQuotations.filter((item) => {
      if (!q) return true;
      return (
        item.quotation_number.toLowerCase().includes(q) ||
        (item.ticket_number || "").toLowerCase().includes(q) ||
        item.customer_name.toLowerCase().includes(q) ||
        (item.customer_company || "").toLowerCase().includes(q) ||
        (item.device_info || "").toLowerCase().includes(q) ||
        (item.items || []).some((it) => it.description.toLowerCase().includes(q))
      );
    });
  }, [approvedAvailableQuotations, quotationSearch]);

  const isCategoryAutoLocked = Boolean(
    selectedQuotation ||
    selectedTicket ||
    cart.some((it) => it.is_service_labor || it.is_from_ticket)
  );

  const effectiveTxCategory: InvoiceTransactionType = useMemo(() => {
    if (selectedQuotation) {
      return selectedQuotation.quotation_type === "service" ||
        Boolean(selectedQuotation.ticket_id) ||
        /^ZS\/OFF-SVC/i.test(selectedQuotation.quotation_number || "")
        ? "jasa"
        : "penjualan";
    }
    if (
      selectedTicket ||
      cart.some((it) => it.is_service_labor || it.is_from_ticket)
    ) {
      return "jasa";
    }
    return manualTxCategory;
  }, [selectedQuotation, selectedTicket, cart, manualTxCategory]);

  const liveDocNumberPreview = useMemo(() => {
    const targetCategory = entryTab === "invoice" ? "invoice" : "struk";
    return previewNextInvoiceNumber(
      targetCategory,
      effectiveTxCategory,
      existingInvoices
    );
  }, [entryTab, effectiveTxCategory, existingInvoices]);

  // Handle Quick Cash Buttons
  const setQuickCash = (amount: number) => {
    setAmountPaid(amount);
  };

  // Submit Invoice (with Anti-Double Deduction & Anti-Double Billing)
  const handleCheckout = async () => {
    if (cart.length === 0) {
      toast.error("Keranjang belanja masih kosong!");
      return;
    }

    if (paymentMethod === "Tunai" && amountPaid < grandTotal) {
      toast.error("Nominal uang yang dibayarkan masih kurang!");
      return;
    }

    setSubmitting(true);
    try {
      const deviceName = selectedTicket
        ? [selectedTicket.device_type, selectedTicket.device_brand, selectedTicket.device_model]
          .filter(Boolean)
          .join(" ")
        : selectedQuotation?.device_info || null;

      const activeUsername =
        profile?.username?.trim() ||
        profile?.full_name?.trim() ||
        user?.email?.split("@")[0] ||
        "Petugas";

      const resolvedInvoiceType: InvoiceTransactionType = effectiveTxCategory;

      const shouldCreateSj = includeDeliveryOrder;
      const resolvedAddress = customerAddress.trim() || null;
      const targetCategory = entryTab === "invoice" ? "invoice" : "struk";
      const targetDocFormat = targetCategory === "invoice" ? "invoice_a4" : "struk_a6";

      const newInvoice = await financeService.createInvoice({
        customer_id: selectedCustomerId,
        save_customer: saveCustomerToDb,
        customer_name: customerName,
        customer_company:
          customerCompany.trim() ||
          selectedQuotation?.customer_company ||
          (selectedTicket?.unit_checks as any)?._customer_company ||
          null,
        customer_phone: customerPhone,
        customer_address: resolvedAddress,
        document_category: targetCategory,
        document_format: targetDocFormat,
        invoice_type: resolvedInvoiceType,
        quotation_id: selectedQuotation ? selectedQuotation.id : null,
        quotation_number: selectedQuotation ? selectedQuotation.quotation_number : null,
        ticket_id: selectedTicket?.id || selectedQuotation?.ticket_id || null,
        ticket_number:
          selectedTicket?.ticket_number || selectedQuotation?.ticket_number || null,
        device_info: deviceName,
        warranty_duration:
          selectedTicket || selectedQuotation?.ticket_id
            ? Math.max(0, Number(selectedTicketWarranty.duration) || 0)
            : null,
        warranty_notes:
          selectedTicket || selectedQuotation?.ticket_id
            ? selectedTicketWarranty.notes?.trim() || null
            : null,
        items: cart.map((item) => ({
          product_id: item.product_id || null,
          sku: item.sku || null,
          product_name: item.product_name,
          unit: item.unit || (item.is_service_labor ? "Jasa" : "Pcs"),
          serial_number:
            item.is_service_labor && selectedTicket?.serial_number
              ? selectedTicket.serial_number
              : null,
          purchase_price: item.purchase_price,
          selling_price: item.selling_price,
          quantity: item.quantity,
          is_from_ticket: !!item.is_from_ticket,
        })),
        discount_type: discountType,
        discount_value: discountValue,
        is_tax_active: isTaxActive,
        tax_type: isTaxActive ? taxType : null,
        tax_rate: isTaxActive ? taxRate : 0,
        tax_amount: isTaxActive ? taxAmount : 0,
        tax_operation: isTaxActive ? taxOperation : null,
        payment_method: paymentMethod,
        amount_paid: paymentMethod === "Tunai" ? amountPaid : grandTotal,
        notes:
          notes ||
          (selectedTicket
            ? `Tiket Servis #${selectedTicket.ticket_number}`
            : selectedQuotation
              ? `Ref. Penawaran: ${selectedQuotation.quotation_number}`
              : undefined),
        created_by: user?.id || null,
        author_name: activeUsername,
      });

      if (shouldCreateSj) {
        try {
          const sjItems = financeService.buildDefaultDeliveryItemsFromInvoice(
            newInvoice,
            products
          );
          await financeService.saveDeliveryOrder({
            delivery_category: resolvedInvoiceType,
            source_type: targetDocFormat === "invoice_a4" ? "invoice" : "struk",
            invoice_id: newInvoice.id,
            invoice_number: newInvoice.invoice_number,
            quotation_id: selectedQuotation ? selectedQuotation.id : null,
            quotation_number: selectedQuotation ? selectedQuotation.quotation_number : null,
            source_number: newInvoice.invoice_number,
            recipient_name: newInvoice.customer_name,
            recipient_company: newInvoice.customer_company,
            delivery_address: resolvedAddress,
            contact_person: newInvoice.customer_name,
            contact_phone: newInvoice.customer_phone,
            items: sjItems,
            created_by: user?.id || null,
            author_name: activeUsername,
          });
          toast.success(
            `${targetDocFormat === "invoice_a4" ? "Invoice" : "Struk"
            } ${newInvoice.invoice_number} & Surat Jalan otomatis berhasil dibuat!`
          );
        } catch (sjErr) {
          console.warn("Auto delivery order creation warning:", sjErr);
          toast.success(
            `${targetDocFormat === "invoice_a4" ? "Invoice" : "Struk"} ${newInvoice.invoice_number} berhasil dibuat!`
          );
        }
      } else {
        toast.success(
          `${targetDocFormat === "invoice_a4" ? "Invoice" : "Struk"} ${newInvoice.invoice_number} berhasil dibuat!`
        );
      }

      setPrintedDocMode(targetDocFormat);
      setPrintedInvoice(newInvoice);
      clearCart();
      await loadData();
    } catch (err) {
      console.error("Checkout failed:", err);
      toast.error("Gagal memproses transaksi nota");
    } finally {
      setSubmitting(false);
    }
  };

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(val || 0);
  };

  // Filter tickets in modal
  const filteredUnbilledTickets = useMemo(() => {
    return unbilledTickets.filter((t) => {
      const q = ticketSearch.toLowerCase();
      const num = (t.ticket_number || "").toLowerCase();
      const cust = (t.customer_name || "").toLowerCase();
      const brand = (t.device_brand || "").toLowerCase();
      const model = (t.device_model || "").toLowerCase();
      return num.includes(q) || cust.includes(q) || brand.includes(q) || model.includes(q);
    });
  }, [unbilledTickets, ticketSearch]);

  return (
    <DashboardLayout>
      <div className="space-y-4 max-w-7xl mx-auto">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Buat Dokumen &amp; Transaksi</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="text-xs h-9 gap-1.5"
              onClick={() => setSignatureModalOpen(true)}
              title="Atur Tanda Tangan Digital & Rekening Bank Mandiri"
            >
              <PenTool className="h-4 w-4 text-primary" />
              <span>TTD Digital &amp; Rekening</span>
            </Button>

            <Button
              variant="outline"
              asChild
              className="text-xs h-9 gap-1.5"
            >
              <Link
                to={
                  entryTab === "quotation"
                    ? "/dashboard/finance/documents?tab=quotations"
                    : entryTab === "surat_jalan"
                      ? "/dashboard/finance/documents?tab=surat_jalan"
                      : entryTab === "invoice"
                        ? "/dashboard/finance/documents?tab=invoice"
                        : "/dashboard/finance/documents?tab=struk"
                }
              >
                <ExternalLink className="h-4 w-4" />
                <span>Kelola Dokumen</span>
              </Link>
            </Button>
          </div>
        </div>

        {/* 4 Main Document Creation Sub-Menus */}
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-muted rounded-xl border border-border w-fit">
          <button
            type="button"
            onClick={() => setEntryTab("struk")}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-2 ${entryTab === "struk"
              ? "bg-emerald-600 text-white shadow-sm font-semibold"
              : "text-muted-foreground hover:text-foreground"
              }`}
          >
            <Receipt className="h-4 w-4" />
            <span>Pembuatan Struk (A6)</span>
          </button>

          <button
            type="button"
            onClick={() => setEntryTab("invoice")}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-2 ${entryTab === "invoice"
              ? "bg-indigo-600 text-white shadow-sm font-semibold"
              : "text-muted-foreground hover:text-foreground"
              }`}
          >
            <FileText className="h-4 w-4" />
            <span>Pembuatan Invoice (A4)</span>
          </button>

          <button
            type="button"
            onClick={() => setEntryTab("surat_jalan")}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-2 ${entryTab === "surat_jalan"
              ? "bg-blue-600 text-white shadow-sm font-semibold"
              : "text-muted-foreground hover:text-foreground"
              }`}
          >
            <Truck className="h-4 w-4" />
            <span>Pembuatan Surat Jalan (A4)</span>
          </button>

          <button
            type="button"
            onClick={() => setEntryTab("quotation")}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-2 ${entryTab === "quotation"
              ? "bg-primary text-primary-foreground shadow-sm font-semibold"
              : "text-muted-foreground hover:text-foreground"
              }`}
          >
            <FileText className="h-4 w-4" />
            <span>Pembuatan Penawaran (A4)</span>
          </button>
        </div>

        {/* TAB 1 & TAB 2: PEMBUATAN STRUK (A6) / PEMBUATAN INVOICE RESMI (A4) */}
        {entryTab === "struk" || entryTab === "invoice" ? (
          <div className="space-y-4">
            {/* Quick Source Selection Panel */}
            <Card className="border-border/70 bg-muted/20">
              <CardContent className="p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  SUMBER DATA / TARIK DATA OTOMATIS:
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={selectedTicket && !selectedQuotation ? "default" : "outline"}
                    onClick={handleOpenTicketModal}
                    className={`h-8 text-xs gap-1.5 font-semibold ${selectedTicket && !selectedQuotation
                      ? "bg-purple-600 hover:bg-purple-700 text-white"
                      : "border-purple-500/40 text-purple-500 hover:bg-purple-500/10"
                      }`}
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    <span>Tarik dari Tiket Servis</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={selectedQuotation ? "default" : "outline"}
                    onClick={() => setQuotationModalOpen(true)}
                    className={`h-8 text-xs gap-1.5 font-semibold ${selectedQuotation
                      ? "bg-blue-600 hover:bg-blue-700 text-white"
                      : "border-blue-500/40 text-blue-500 hover:bg-blue-500/10"
                      }`}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>Tarik dari Penawaran Disetujui</span>
                    <Badge
                      variant="secondary"
                      className={`text-[10px] px-1.5 py-0 ${selectedQuotation ? "bg-white/20 text-white border-0" : ""
                        }`}
                    >
                      {approvedAvailableQuotations.length}
                    </Badge>
                  </Button>
                </div>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* LEFT SIDE: Product Catalog & Search (7 Cols) */}
              <div className="lg:col-span-7 space-y-3.5">
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Cari barang atau kode SKU..."
                      value={searchProduct}
                      onChange={(e) => setSearchProduct(e.target.value)}
                      className="pl-9 h-10"
                    />
                  </div>
                  <div className="flex gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border ${selectedCategory === cat
                          ? "bg-emerald-600/15 border-emerald-500/50 text-emerald-400 font-semibold"
                          : "bg-card border-border text-muted-foreground hover:text-foreground"
                          }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Product Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[calc(100vh-250px)] overflow-y-auto pr-1">
                  {filteredProducts.map((prod) => {
                    const isOutOfStock = prod.stock <= 0;
                    const inCartItem = cart.find((item) => item.product_id === prod.id && !item.is_from_ticket);
                    return (
                      <div
                        key={prod.id}
                        onClick={() => !isOutOfStock && addToCart(prod)}
                        className={`relative p-3 rounded-xl border transition-all text-left flex flex-col justify-between ${isOutOfStock
                          ? "opacity-50 cursor-not-allowed bg-muted/30 border-border"
                          : "cursor-pointer bg-card hover:border-emerald-500/60 hover:shadow-md hover:bg-emerald-500/5 border-border/80"
                          }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-1 mb-1.5">
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-border/60">
                              {prod.category}
                            </Badge>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${prod.stock <= prod.min_stock
                                ? "bg-amber-500/15 text-amber-400"
                                : "bg-emerald-500/15 text-emerald-400"
                                }`}
                            >
                              Stok: {prod.stock}
                            </span>
                          </div>
                          <h4 className="font-semibold text-xs sm:text-sm line-clamp-2 leading-tight">
                            {prod.name}
                          </h4>
                          {prod.sku && (
                            <p className="text-[10px] text-muted-foreground mt-0.5 font-mono">
                              {prod.sku}
                            </p>
                          )}
                        </div>

                        <div className="mt-3 pt-2 border-t border-border/40 flex flex-wrap items-center justify-between gap-1 min-w-0">
                          <span className="font-bold text-xs sm:text-sm text-emerald-400 truncate min-w-0" title={formatRupiah(prod.selling_price)}>
                            {formatRupiah(prod.selling_price)}
                          </span>
                          {inCartItem && (
                            <Badge className="bg-emerald-600 text-white text-[10px] h-5 px-1.5 shrink-0">
                              {inCartItem.quantity} di keranjang
                            </Badge>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* RIGHT SIDE: Cart & Payment Checkout (5 Cols) */}
              <div className="lg:col-span-5 space-y-4">
                <Card className="border-border/80 shadow-md">
                  <CardHeader className="p-4 pb-2.5 border-b border-border/60 space-y-2">
                    <div className="flex flex-row items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {entryTab === "invoice" ? (
                          <FileText className="h-4 w-4 text-indigo-400" />
                        ) : (
                          <Receipt className="h-4 w-4 text-emerald-400" />
                        )}
                        <CardTitle className="text-base font-bold">
                          {entryTab === "invoice"
                            ? "Pembuatan Invoice Resmi (A4)"
                            : "Pembuatan Struk Nota"}
                        </CardTitle>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {cart.length > 0 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={clearCart}
                            className="text-xs text-destructive hover:text-destructive hover:bg-destructive/10 h-7 px-2"
                          >
                            Kosongkan
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Live Document Number Preview & Category Selector (-SVC vs -BRG) */}
                    <div className="p-2 rounded-lg bg-muted/50 border border-border/70 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-muted-foreground font-medium">
                          Preview No. Dokumen:
                        </span>
                        <span
                          className={`font-mono font-bold px-2 py-0.5 rounded border ${entryTab === "invoice"
                            ? "bg-indigo-500/10 text-indigo-400 border-indigo-500/30"
                            : "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                            }`}
                        >
                          {liveDocNumberPreview}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-border/40">
                        <span className="text-muted-foreground font-medium">
                          Kategori {isCategoryAutoLocked ? "(Otomatis):" : "(Manual):"}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isCategoryAutoLocked}
                            onClick={() => setManualTxCategory("jasa")}
                            className={`px-2 py-0.5 rounded text-[10.5px] font-semibold border transition-colors ${effectiveTxCategory === "jasa"
                              ? "bg-blue-600 text-white border-blue-600"
                              : "bg-background text-muted-foreground border-border hover:text-foreground"
                              } ${isCategoryAutoLocked ? "opacity-80 cursor-default" : ""}`}
                          >
                            Jasa Servis (-SVC)
                          </button>
                          <button
                            type="button"
                            disabled={isCategoryAutoLocked}
                            onClick={() => setManualTxCategory("penjualan")}
                            className={`px-2 py-0.5 rounded text-[10.5px] font-semibold border transition-colors ${effectiveTxCategory === "penjualan"
                              ? "bg-emerald-600 text-white border-emerald-600"
                              : "bg-background text-muted-foreground border-border hover:text-foreground"
                              } ${isCategoryAutoLocked ? "opacity-80 cursor-default" : ""}`}
                          >
                            Penjualan Barang (-BRG)
                          </button>
                        </div>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="p-4 space-y-3.5">
                    {/* Attached Quotation Banner (Conversion Flow) */}
                    {selectedQuotation && (
                      <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/30 flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <FileText className="h-4 w-4 text-blue-400 shrink-0 mt-0.5" />
                          <div className="min-w-0 text-xs">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-blue-400 font-mono">
                                {selectedQuotation.quotation_number}
                              </span>
                              <Badge className="text-[9px] bg-blue-500/20 text-blue-300 border-blue-500/30 px-1.5 py-0">
                                Dari Penawaran Disetujui
                              </Badge>
                              {effectiveTxCategory === "jasa" ? (
                                <Badge className="text-[9px] bg-blue-600/20 text-blue-400 border-blue-500/40 px-1.5 py-0">
                                  Jasa / Servis (-SVC)
                                </Badge>
                              ) : (
                                <Badge className="text-[9px] bg-emerald-600/20 text-emerald-400 border-emerald-500/40 px-1.5 py-0">
                                  Penjualan Barang (-BRG)
                                </Badge>
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                              Ref. Penawaran: {selectedQuotation.quotation_number} •{" "}
                              {selectedQuotation.customer_company
                                ? `${selectedQuotation.customer_company} (${selectedQuotation.customer_name})`
                                : selectedQuotation.customer_name}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleDetachQuotation}
                          className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-rose-400 shrink-0"
                          title="Lepas Tautan Penawaran"
                        >
                          <X className="h-3.5 w-3.5 mr-0.5" /> Lepas
                        </Button>
                      </div>
                    )}

                    {/* Attached Ticket Banner */}
                    {selectedTicket && (
                      <div className="p-2.5 rounded-lg bg-purple-500/10 border border-purple-500/30 flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <Wrench className="h-4 w-4 text-purple-400 shrink-0 mt-0.5" />
                          <div className="min-w-0 text-xs">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-purple-400 font-mono">
                                #{selectedTicket.ticket_number}
                              </span>
                              <Badge variant="outline" className="text-[9px] bg-purple-500/20 text-purple-300 border-none px-1.5 py-0">
                                {selectedTicket.status}
                              </Badge>
                              {selectedTicketWarranty.duration > 0 ? (
                                <Badge variant="outline" className="text-[9px] bg-emerald-500/20 text-emerald-300 border-emerald-500/30 px-1.5 py-0">
                                  Garansi: {selectedTicketWarranty.duration} Hari
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[9px] text-muted-foreground border-border px-1.5 py-0">
                                  Tanpa Garansi
                                </Badge>
                              )}
                            </div>
                            <p className="text-foreground font-medium truncate mt-0.5">
                              {[selectedTicket.device_type, selectedTicket.device_brand, selectedTicket.device_model]
                                .filter(Boolean)
                                .join(" ") || "Perangkat Servis"}
                            </p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              Pelanggan: {selectedTicket.customer_name}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleDetachTicket}
                          className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-rose-400 shrink-0"
                          title="Lepas Tiket dari Nota"
                        >
                          <X className="h-3.5 w-3.5 mr-0.5" /> Lepas
                        </Button>
                      </div>
                    )}

                    {/* Cart Items List */}
                    {cart.length === 0 ? (
                      <div className="py-8 px-4 text-center text-muted-foreground border border-dashed rounded-lg space-y-2">
                        <Package className="h-8 w-8 mx-auto opacity-40" />
                        <p className="text-xs leading-relaxed">
                          Pilih barang di sebelah kiri untuk menambahkan item, atau gunakan panel{" "}
                          <span className="font-semibold text-foreground/80">
                            Sumber Data / Tarik Data Otomatis
                          </span>{" "}
                          di atas.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {cart.map((item) => (
                          <div
                            key={item.id}
                            className={`p-2.5 rounded-lg border text-xs space-y-1.5 transition-all ${item.is_service_labor
                              ? "bg-purple-500/5 border-purple-500/30"
                              : item.is_from_ticket
                                ? "bg-cyan-500/5 border-cyan-500/30"
                                : "bg-muted/40 border-border/40"
                              }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-medium text-foreground truncate">
                                    {item.product_name}
                                  </span>
                                  {item.is_service_labor && (
                                    <Badge className="bg-purple-600/20 text-purple-300 border-purple-500/30 text-[9px] px-1.5 py-0">
                                      Jasa Servis
                                    </Badge>
                                  )}
                                  {item.is_from_ticket && (
                                    <Badge className="bg-cyan-600/20 text-cyan-300 border-cyan-500/30 text-[9px] px-1.5 py-0" title="Stok sudah terpotong oleh teknisi pada pengerjaan tiket">
                                      Bawaan Tiket
                                    </Badge>
                                  )}
                                </div>
                                {item.sku && (
                                  <span className="text-[10px] text-muted-foreground font-mono">
                                    SKU: {item.sku}
                                  </span>
                                )}
                              </div>

                              <button
                                onClick={() => removeFromCart(item.id)}
                                className="h-6 w-6 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 flex items-center justify-center shrink-0"
                                title="Hapus dari nota"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>

                            <div className="flex items-center justify-between pt-1 border-t border-border/30 text-[11px]">
                              {/* Price display / edit for labor */}
                              {item.is_service_labor ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="text-muted-foreground">Biaya Jasa:</span>
                                  <div className="flex items-center">
                                    <span className="text-muted-foreground mr-1 text-[10px]">Rp</span>
                                    <Input
                                      type="number"
                                      min={0}
                                      value={item.selling_price || ""}
                                      onChange={(e) => updateLaborPrice(item.id, Number(e.target.value) || 0)}
                                      placeholder="0"
                                      className="h-6 text-xs w-28 px-1.5 font-bold text-foreground"
                                    />
                                  </div>
                                </div>
                              ) : (
                                <span className="text-muted-foreground">
                                  {formatRupiah(item.selling_price)} x {item.quantity} ={" "}
                                  <strong className="text-foreground">
                                    {formatRupiah(item.selling_price * item.quantity)}
                                  </strong>
                                </span>
                              )}

                              {/* Quantity controls */}
                              {!item.is_service_labor && (
                                <div className="flex items-center gap-1 shrink-0">
                                  {!item.is_from_ticket ? (
                                    <>
                                      <button
                                        onClick={() => updateQuantity(item.id, -1)}
                                        className="h-5 w-5 rounded bg-card hover:bg-muted border flex items-center justify-center text-muted-foreground"
                                      >
                                        <Minus className="h-2.5 w-2.5" />
                                      </button>
                                      <span className="w-5 text-center font-bold text-xs">{item.quantity}</span>
                                      <button
                                        onClick={() => updateQuantity(item.id, 1)}
                                        className="h-5 w-5 rounded bg-card hover:bg-muted border flex items-center justify-center text-muted-foreground"
                                      >
                                        <Plus className="h-2.5 w-2.5" />
                                      </button>
                                    </>
                                  ) : (
                                    <span className="text-[11px] font-semibold text-cyan-300">
                                      Qty: {item.quantity}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Customer Information Form (Autocomplete + Smart Upsert) */}
                    <div className="space-y-2 pt-2 border-t border-border/60">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1 mb-1">
                            <User className="h-3 w-3" /> Pelanggan / Cari Nama &amp; HP
                          </label>
                          <CustomerAutocompleteInput
                            value={customerName}
                            onChange={(val) => setCustomerName(val)}
                            selectedCustomerId={selectedCustomerId}
                            onSelectCustomer={(cust: FinanceSavedCustomer) => {
                              setSelectedCustomerId(cust.id);
                              setCustomerName(cust.customer_name || "");
                              setCustomerCompany(cust.nama_perusahaan || "");
                              setCustomerPhone(cust.customer_phone || "");
                              setCustomerAddress(cust.customer_address || "");
                            }}
                            onClearSelection={() => setSelectedCustomerId(null)}
                            initialCustomers={savedCustomers}
                            placeholder="Ketik min. 2 huruf/No. WA..."
                            showSearchIcon
                            className="h-8 text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1 mb-1">
                            <Phone className="h-3 w-3" /> No. HP / WhatsApp
                          </label>
                          <Input
                            placeholder="081234..."
                            value={customerPhone}
                            onChange={(e) => {
                              setCustomerPhone(e.target.value);
                              if (selectedCustomerId) {
                                const linked = savedCustomers.find(
                                  (c) => c.id === selectedCustomerId
                                );
                                if (
                                  linked &&
                                  normalizePhoneForMatch(e.target.value) !==
                                  normalizePhoneForMatch(linked.customer_phone)
                                ) {
                                  setSelectedCustomerId(null);
                                }
                              }
                            }}
                            className="h-8 text-xs"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1 mb-1">
                          <Building2 className="h-3 w-3" /> Perusahaan / Instansi (Opsional)
                        </label>
                        <Input
                          placeholder="Nama Perusahaan / Instansi (jika ada)"
                          value={customerCompany}
                          onChange={(e) => setCustomerCompany(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1 mb-1">
                          <MapPin className="h-3 w-3" /> Alamat Pelanggan / Instansi (Untuk Invoice &amp; Surat Jalan A4)
                        </label>
                        <Input
                          placeholder="Alamat lengkap pengiriman / penagihan..."
                          value={customerAddress}
                          onChange={(e) => setCustomerAddress(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>

                      <div className="p-2 rounded-lg bg-muted/40 border border-border/60 space-y-1">
                        <label className="flex items-center gap-2 cursor-pointer select-none text-[11px]">
                          <Checkbox
                            checked={saveCustomerToDb}
                            onCheckedChange={(v) => setSaveCustomerToDb(Boolean(v))}
                          />
                          <span className="font-medium text-foreground">
                            Simpan data pelanggan ini ke Database Pelanggan
                          </span>
                        </label>
                        <p className="text-[10px] text-muted-foreground pl-6">
                          {isWalkInCustomer(customerName, customerPhone, customerCompany)
                            ? 'Pelanggan walk-in ("Umum") tanpa No. HP tidak disimpan ke Master Pelanggan.'
                            : selectedCustomerId
                              ? "Terhubung ke Master Pelanggan — alamat/perusahaan baru otomatis diperbarui tanpa duplikat."
                              : "Jika No. HP belum terdaftar, pelanggan otomatis ditambahkan ke Master Pelanggan."}
                        </p>
                      </div>
                    </div>

                    {/* Discount & Payment Method */}
                    <div className="space-y-2.5 pt-2 border-t border-border/60">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-medium text-muted-foreground">Diskon</label>
                        <div className="flex items-center gap-1.5 w-44">
                          <div className="flex p-0.5 bg-muted rounded border text-[10px]">
                            <button
                              type="button"
                              onClick={() => setDiscountType("fixed")}
                              className={`px-2 py-0.5 rounded ${discountType === "fixed" ? "bg-background font-bold shadow-sm" : "text-muted-foreground"
                                }`}
                            >
                              Rp
                            </button>
                            <button
                              type="button"
                              onClick={() => setDiscountType("percent")}
                              className={`px-2 py-0.5 rounded ${discountType === "percent" ? "bg-background font-bold shadow-sm" : "text-muted-foreground"
                                }`}
                            >
                              %
                            </button>
                          </div>
                          <Input
                            type="number"
                            min={0}
                            value={discountValue || ""}
                            onChange={(e) => setDiscountValue(Number(e.target.value) || 0)}
                            placeholder="0"
                            className="h-8 text-xs text-right"
                          />
                        </div>
                      </div>

                      {/* Editable Warranty Section for Linked Service Ticket */}
                      {(selectedTicket || selectedQuotation?.ticket_id) && (
                        <div className="p-2.5 rounded-lg bg-emerald-500/5 border border-emerald-500/30 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                              <span>🛡️ Masa Garansi (Hari)</span>
                            </label>
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${
                                selectedTicketWarranty.duration > 0
                                  ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                                  : "text-muted-foreground border-border"
                              }`}
                            >
                              {selectedTicketWarranty.duration > 0
                                ? `${selectedTicketWarranty.duration} Hari`
                                : "Tanpa Garansi"}
                            </Badge>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap">
                            {[
                              { label: "Tanpa Garansi", value: 0 },
                              { label: "7 Hari", value: 7 },
                              { label: "14 Hari", value: 14 },
                              { label: "30 Hari", value: 30 },
                              { label: "90 Hari", value: 90 },
                            ].map((opt) => (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  setSelectedTicketWarranty((prev) => ({
                                    ...prev,
                                    duration: opt.value,
                                  }))
                                }
                                className={`px-2 py-1 rounded text-[10px] font-medium border transition-colors ${
                                  selectedTicketWarranty.duration === opt.value
                                    ? "bg-emerald-600 text-white border-emerald-600 font-semibold"
                                    : "bg-background hover:bg-muted border-border text-muted-foreground"
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div>
                              <label className="text-[10px] text-muted-foreground block mb-0.5">
                                Durasi (Hari)
                              </label>
                              <Input
                                type="number"
                                min={0}
                                value={selectedTicketWarranty.duration}
                                onChange={(e) =>
                                  setSelectedTicketWarranty((prev) => ({
                                    ...prev,
                                    duration: Math.max(0, Number(e.target.value) || 0),
                                  }))
                                }
                                placeholder="0"
                                className="h-8 text-xs font-semibold"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-[10px] text-muted-foreground block mb-0.5">
                                Catatan / Ketentuan Garansi
                              </label>
                              <Input
                                value={selectedTicketWarranty.notes}
                                onChange={(e) =>
                                  setSelectedTicketWarranty((prev) => ({
                                    ...prev,
                                    notes: e.target.value,
                                  }))
                                }
                                placeholder="Catatan garansi yang tercetak di nota..."
                                className="h-8 text-xs"
                              />
                            </div>
                          </div>

                          <p className="text-[10px] text-muted-foreground leading-relaxed">
                            {techInputWarrantyDuration !== null && (
                              <>
                                <span className="font-medium text-foreground">
                                  Input teknisi: {techInputWarrantyDuration > 0 ? `${techInputWarrantyDuration} hari` : "Tanpa Garansi"}
                                </span>{" "}
                                — garansi mulai berjalan saat dokumen diterbitkan.{" "}
                              </>
                            )}
                            {selectedTicketWarranty.duration > 0 ? (
                              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                Aktif s/d{" "}
                                {new Date(
                                  Date.now() +
                                    selectedTicketWarranty.duration * 24 * 60 * 60 * 1000
                                ).toLocaleDateString("id-ID", {
                                  day: "2-digit",
                                  month: "2-digit",
                                  year: "numeric",
                                })}
                              </span>
                            ) : (
                              <span>Diterbitkan sebagai Tanpa Garansi.</span>
                            )}
                          </p>
                        </div>
                      )}

                      {/* Metode Pembayaran */}
                      <div>
                        <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                          Metode Pembayaran
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setPaymentMethod("Tunai");
                              if (amountPaid === 0) setAmountPaid(grandTotal);
                            }}
                            className={`py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 border transition-all ${paymentMethod === "Tunai"
                              ? "bg-emerald-600/15 border-emerald-500 text-emerald-400 font-bold"
                              : "border-border text-muted-foreground hover:bg-muted"
                              }`}
                          >
                            <Banknote className="h-3.5 w-3.5" /> Tunai
                          </button>
                          <button
                            type="button"
                            onClick={() => setPaymentMethod("Transfer")}
                            className={`py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 border transition-all ${paymentMethod === "Transfer"
                              ? "bg-emerald-600/15 border-emerald-500 text-emerald-400 font-bold"
                              : "border-border text-muted-foreground hover:bg-muted"
                              }`}
                          >
                            <CreditCard className="h-3.5 w-3.5" /> Transfer
                          </button>
                          <button
                            type="button"
                            onClick={() => setPaymentMethod("QRIS")}
                            className={`py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 border transition-all ${paymentMethod === "QRIS"
                              ? "bg-emerald-600/15 border-emerald-500 text-emerald-400 font-bold"
                              : "border-border text-muted-foreground hover:bg-muted"
                              }`}
                          >
                            <QrCode className="h-3.5 w-3.5" /> QRIS
                          </button>
                        </div>
                      </div>

                      {/* Cash Payment Inputs */}
                      {paymentMethod === "Tunai" && (
                        <div className="space-y-2 p-2.5 rounded-lg bg-muted/40 border border-border/60">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-medium text-muted-foreground">Uang Diterima</label>
                            <Input
                              type="number"
                              min={0}
                              value={amountPaid || ""}
                              onChange={(e) => setAmountPaid(Number(e.target.value) || 0)}
                              placeholder="0"
                              className="h-8 text-xs text-right w-40 font-bold"
                            />
                          </div>

                          {/* Quick Cash Buttons */}
                          <div className="flex flex-wrap gap-1 justify-end">
                            <button
                              type="button"
                              onClick={() => setQuickCash(grandTotal)}
                              className="px-2 py-1 rounded bg-card hover:bg-muted border text-[10px] text-muted-foreground font-medium"
                            >
                              Uang Pas
                            </button>
                            {[50000, 100000, 200000, 500000].map((amt) => (
                              <button
                                key={amt}
                                type="button"
                                onClick={() => setQuickCash(amt)}
                                className="px-2 py-1 rounded bg-card hover:bg-muted border text-[10px] text-muted-foreground"
                              >
                                {(amt / 1000).toFixed(0)}k
                              </button>
                            ))}
                          </div>

                          <div className="flex items-center justify-between pt-1.5 border-t border-border/40 text-xs">
                            <span className="text-muted-foreground font-medium">Kembalian:</span>
                            <span
                              className={`font-bold ${amountPaid >= grandTotal ? "text-emerald-400" : "text-rose-400"
                                }`}
                            >
                              {amountPaid >= grandTotal
                                ? formatRupiah(changeAmount)
                                : `Kurang ${formatRupiah(grandTotal - amountPaid)}`}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Summary Totals */}
                    <div className="space-y-1.5 pt-3 border-t border-border/80 text-xs">
                      <div className="flex justify-between text-muted-foreground">
                        <span>Subtotal</span>
                        <span>{formatRupiah(subtotal)}</span>
                      </div>
                      {discountAmount > 0 && (
                        <div className="flex justify-between text-amber-400">
                          <span>Diskon</span>
                          <span>-{formatRupiah(discountAmount)}</span>
                        </div>
                      )}
                      {isTaxActive && taxAmount > 0 && (
                        <div className="flex justify-between text-blue-400">
                          <span>
                            {taxType} ({taxRate}%)
                          </span>
                          <span>
                            {taxOperation === "deduct" ? "-" : "+"}
                            {formatRupiah(taxAmount)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between items-center gap-2 text-sm sm:text-base font-extrabold pt-2 border-t text-foreground min-w-0">
                        <span>Grand Total</span>
                        <span className="text-emerald-400 font-mono truncate" title={formatRupiah(grandTotal)}>{formatRupiah(grandTotal)}</span>
                      </div>

                      {grandTotal > 1_000_000 && (
                        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] space-y-1 mt-1">
                          <div className="flex justify-between items-center text-amber-500 font-semibold">
                            <span>Ketentuan DP 20% (&gt; Rp 1 Juta):</span>
                            <span className="font-mono">{formatRupiah(dpRequirementAmount)}</span>
                          </div>
                          <div className="flex justify-between items-center text-foreground">
                            <span className="text-muted-foreground">Sisa Pelunasan (80%):</span>
                            <span className="font-mono font-bold">{formatRupiah(remainingAfterDp)}</span>
                          </div>
                        </div>
                      )}
                    </div>

                    <label className="flex items-center gap-2 p-2.5 rounded-lg border border-blue-500/30 bg-blue-500/5 cursor-pointer select-none text-xs">
                      <Checkbox
                        checked={includeDeliveryOrder}
                        onCheckedChange={(v) => setIncludeDeliveryOrder(Boolean(v))}
                      />
                      <Truck className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                      <span className="font-medium text-foreground">
                        Sertakan / Buat Surat Jalan Otomatis (A4)
                      </span>
                    </label>

                    <Button
                      onClick={handleCheckout}
                      disabled={cart.length === 0 || submitting || (paymentMethod === "Tunai" && amountPaid < grandTotal)}
                      className={`w-full text-white font-bold h-11 text-sm shadow-md transition-all gap-2 ${entryTab === "invoice"
                        ? "bg-indigo-600 hover:bg-indigo-700"
                        : "bg-emerald-600 hover:bg-emerald-700"
                        }`}
                    >
                      <CheckCircle className="h-4 w-4" />
                      <span>
                        {submitting
                          ? "Memproses Dokumen..."
                          : entryTab === "invoice"
                            ? "Terbitkan & Cetak Invoice (A4)"
                            : "Terbitkan & Cetak Struk (A6)"}
                      </span>
                    </Button>
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        ) : entryTab === "surat_jalan" ? (
          <SuratJalanFormWorkspace
            products={products}
            quotations={quotations}
            financeSettings={financeSettings}
            initialSourceId={querySjSourceId}
            onClearInitialSourceId={() => {
              if (!querySjSourceId) return;
              const next = new URLSearchParams(searchParams);
              next.delete("sjSourceId");
              setSearchParams(next, { replace: true });
            }}
            onSaved={() => {
              void loadData();
            }}
          />
        ) : (
          <QuotationFormWorkspace
            mode="create"
            initialTicketId={queryTicketId}
            onClearInitialTicketId={() => {
              if (!queryTicketId) return;
              const next = new URLSearchParams(searchParams);
              next.delete("ticketId");
              setSearchParams(next, { replace: true });
            }}
            products={products}
            savedCustomers={savedCustomers}
            quotations={quotations}
            financeSettings={financeSettings}
            onCustomerSaved={loadData}
            onExistingActiveQuotation={(activeQuote) =>
              setPreviewQuotation(activeQuote)
            }
            onSaved={(savedQuote) => {
              setPreviewQuotation(savedQuote);
              loadData();
            }}
          />
        )}

        {/* DIALOG: PILIH DARI TIKET SERVIS */}
        <Dialog open={ticketModalOpen} onOpenChange={setTicketModalOpen}>
          <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-6">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Wrench className="h-5 w-5 text-purple-400" />
                Pilih Tiket Servis untuk Dibuatkan Nota
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-3 flex-1 overflow-hidden flex flex-col">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cari nomor tiket, nama pelanggan, atau tipe perangkat..."
                  value={ticketSearch}
                  onChange={(e) => setTicketSearch(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>

              <div className="overflow-y-auto flex-1 pr-1 space-y-2">
                {loadingTickets ? (
                  <div className="py-8 text-center text-muted-foreground text-xs">
                    Memuat data tiket servis yang telah selesai...
                  </div>
                ) : filteredUnbilledTickets.length === 0 ? (
                  <div className="py-8 text-center text-muted-foreground text-xs border border-dashed rounded-lg">
                    <Laptop className="h-8 w-8 mx-auto mb-2 opacity-40 text-purple-400" />
                    <p className="font-medium text-foreground">Tidak ada tiket servis yang siap dibuatkan nota</p>
                    <p className="text-muted-foreground mt-0.5">
                      Tiket harus berstatus "Selesai", "Siap diAmbil", atau "Close" dan belum pernah dibuatkan nota lunas.
                    </p>
                  </div>
                ) : (
                  filteredUnbilledTickets.map((ticket) => {
                    const checks = (ticket.unit_checks || {}) as Record<string, any>;
                    const parts = ((checks._used_spareparts || []) as TicketSparepart[]).filter(
                      (p) => p.status !== "cancelled"
                    );
                    const partsTotal = parts.reduce(
                      (s, p) => s + Number(p.selling_price || 0) * Number(p.quantity || 1),
                      0
                    );
                    const techActionNote = String(checks._technician_action_note || "").trim();
                    const explicitLegacyLabor = Number(checks._service_labor_cost || 0);
                    const totalTicketEstimate =
                      parts.length > 0
                        ? partsTotal + explicitLegacyLabor
                        : Number(ticket.final_cost ?? ticket.estimated_cost ?? explicitLegacyLabor ?? 0);
                    const deviceName = [ticket.device_type, ticket.device_brand, ticket.device_model]
                      .filter(Boolean)
                      .join(" ");

                    return (
                      <div
                        key={ticket.id}
                        className="p-3 rounded-lg border border-border/80 hover:border-purple-500/60 hover:bg-purple-500/5 transition-all text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-purple-400 text-sm">
                              #{ticket.ticket_number}
                            </span>
                            <Badge className="text-[10px] bg-purple-500/20 text-purple-300 border-none px-2 py-0">
                              {ticket.status}
                            </Badge>
                          </div>

                          <div className="font-semibold text-foreground text-xs">
                            {ticket.customer_name} {ticket.customer_phone ? `(${ticket.customer_phone})` : ""}
                          </div>

                          <div className="text-muted-foreground text-[11px] flex items-center gap-1.5 flex-wrap">
                            <span className="font-medium text-foreground">{deviceName || "Perangkat"}</span>
                            {ticket.problem_description && (
                              <span>• Keluhan: {ticket.problem_description}</span>
                            )}
                          </div>

                          {/* Technician Notes & Parts Summary */}
                          {(techActionNote || parts.length > 0 || totalTicketEstimate > 0 || ticket.warranty_duration || checks._warranty_duration) && (
                            <div className="pt-1.5 flex items-center gap-2 flex-wrap text-[11px]">
                              {techActionNote && (
                                <span className="bg-muted px-2 py-0.5 rounded text-foreground font-medium">
                                  Tindakan: {techActionNote}
                                </span>
                              )}
                              {parts.length > 0 && (
                                <Badge variant="outline" className="text-[10px] border-cyan-500/40 text-cyan-300 bg-cyan-500/10">
                                  {parts.length} Item Estimasi
                                </Badge>
                              )}
                              {totalTicketEstimate > 0 && (
                                <span className="text-emerald-400 font-bold">
                                  Total: {formatRupiah(totalTicketEstimate)}
                                </span>
                              )}
                              {(() => {
                                const wDur = typeof ticket.warranty_duration === "number" ? ticket.warranty_duration : (checks._warranty_duration ?? 0);
                                return (
                                  <Badge variant="outline" className={`text-[10px] ${wDur > 0 ? "border-purple-500/40 text-purple-300 bg-purple-500/10" : "border-border text-muted-foreground"}`}>
                                    {wDur > 0 ? `Garansi: ${wDur} Hari` : "Tanpa Garansi"}
                                  </Badge>
                                );
                              })()}
                            </div>
                          )}
                        </div>

                        <Button
                          size="sm"
                          onClick={() => handleSelectTicket(ticket)}
                          className="bg-purple-600 hover:bg-purple-700 text-white text-xs shrink-0 gap-1.5 font-semibold h-8"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Pilih Tiket Ini</span>
                        </Button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button variant="outline" size="sm" onClick={() => setTicketModalOpen(false)}>
                Tutup
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* DIALOG: TARIK DATA DARI PENAWARAN DISETUJUI */}
        <Dialog open={quotationModalOpen} onOpenChange={setQuotationModalOpen}>
          <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-6">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-blue-500" />
                Pilih Penawaran Disetujui (ZS/OFF-SVC &amp; ZS/OFF-BRG)
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-3 flex-1 overflow-hidden flex flex-col">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cari nomor penawaran ZS/OFF-SVC, ZS/OFF-BRG, pelanggan, atau instansi..."
                  value={quotationSearch}
                  onChange={(e) => setQuotationSearch(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>

              <div className="overflow-y-auto flex-1 pr-1 space-y-2">
                {filteredApprovedQuotations.length === 0 ? (
                  <div className="py-10 text-center text-muted-foreground text-xs border border-dashed rounded-lg space-y-1.5">
                    <FileText className="h-8 w-8 mx-auto opacity-40 text-blue-400" />
                    <p className="font-medium text-foreground">
                      Tidak ada Penawaran Disetujui yang belum diterbitkan nota
                    </p>
                    <p className="text-muted-foreground">
                      Hanya penawaran berstatus &quot;Disetujui&quot; dan belum dikonversi (is_converted = false) yang ditampilkan untuk mencegah penagihan ganda.
                    </p>
                  </div>
                ) : (
                  filteredApprovedQuotations.map((quote) => {
                    const isServiceQuote =
                      quote.quotation_type === "service" ||
                      Boolean(quote.ticket_id) ||
                      /^ZS\/OFF-SVC/i.test(quote.quotation_number || "");
                    return (
                      <div
                        key={quote.id}
                        className="p-3 rounded-lg border border-border/80 hover:border-blue-500/60 hover:bg-blue-500/5 transition-all text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-blue-400 text-sm">
                              {quote.quotation_number}
                            </span>
                            {isServiceQuote ? (
                              <Badge className="text-[10px] bg-blue-600/20 text-blue-400 border border-blue-500/40 px-1.5 py-0">
                                Jasa / Servis (-SVC)
                              </Badge>
                            ) : (
                              <Badge className="text-[10px] bg-emerald-600/20 text-emerald-400 border border-emerald-500/40 px-1.5 py-0">
                                Penjualan Barang (-BRG)
                              </Badge>
                            )}
                            {quote.is_tax_active && (
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                                {quote.tax_type || "Pajak"} {quote.tax_rate}%
                              </Badge>
                            )}
                          </div>

                          <div className="font-semibold text-foreground text-xs">
                            {quote.customer_company
                              ? `${quote.customer_company} (UP: ${quote.customer_name})`
                              : quote.customer_name}
                            {quote.customer_phone ? ` • ${quote.customer_phone}` : ""}
                          </div>

                          <div className="text-muted-foreground text-[11px] flex items-center gap-2 flex-wrap">
                            <span>{quote.items?.length || 0} Item</span>
                            {quote.device_info && <span>• {quote.device_info}</span>}
                            <span>• {safeFormatDatePrint(quote.date || quote.created_at, "dd MMM yyyy")}</span>
                            <span className="font-mono font-bold text-emerald-400">
                              • {formatRupiah(quote.grand_total)}
                            </span>
                          </div>
                        </div>

                        <Button
                          size="sm"
                          onClick={() =>
                            void applyQuotationToCart(quote, { preserveEntryTab: true })
                          }
                          className="bg-blue-600 hover:bg-blue-700 text-white text-xs shrink-0 gap-1.5 font-semibold h-8"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Tarik Data Ini</span>
                        </Button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button variant="outline" size="sm" onClick={() => setQuotationModalOpen(false)}>
                Tutup
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* DIALOG: CETAK STRUK A6 / INVOICE A4 / SURAT JALAN A4 */}
        <ReceiptPreviewDialog
          invoice={printedInvoice}
          onClose={() => setPrintedInvoice(null)}
          showManagementLink
          initialDocMode={printedDocMode}
          financeSettings={financeSettings}
        />

        {/* DIALOG: PREVIEW & CETAK SURAT PENAWARAN A4 */}
        <QuotationPreviewDialog
          quotation={previewQuotation}
          settings={financeSettings}
          onClose={() => setPreviewQuotation(null)}
          onOpenSignatureSettings={() => setSignatureModalOpen(true)}
          showManagementLink
        />

        {/* DIALOG: TTD DIGITAL & REKENING */}
        <SignaturePadDialog
          open={signatureModalOpen}
          onOpenChange={setSignatureModalOpen}
          settings={financeSettings}
          userId={user?.id}
          onSaved={(updated) => {
            setFinanceSettings(updated);
            if (previewQuotation) {
              setPreviewQuotation((prev) =>
                prev
                  ? {
                    ...prev,
                    digital_signature_url: updated.digital_signature_url,
                    signer_name: updated.signer_name,
                  }
                  : null
              );
            }
          }}
        />
      </div>
    </DashboardLayout>
  );
}
