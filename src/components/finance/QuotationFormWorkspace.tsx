import { useState, useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import {
  financeService,
  FinanceQuotation,
  FinanceProduct,
  FinanceSavedCustomer,
  FinanceSettings,
  TicketSparepart,
  isQuotationActive,
  resolvePrimaryRole,
} from "@/services/financeService";
import { useAuth } from "@/contexts/AuthContext";
import { useRealtimeSync } from "@/contexts/RealtimeProvider";
import {
  formatRupiah,
  getQuotationPaymentTerms,
} from "@/components/finance/QuotationPreviewDialog";
import { CustomerAutocompleteInput } from "@/components/finance/CustomerAutocompleteInput";
import { UnifiedInventoryModal } from "@/components/finance/UnifiedInventoryForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  Trash2,
  FileText,
  Package,
  Wrench,
  Users,
  Check,
  ShoppingCart,
  Percent,
  Info,
  ArrowRight,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

const UNIT_PRESETS = ["Pcs", "Unit", "Set", "Paket", "Box", "Roll", "Meter", "Jasa"];

interface QuotationItemDraft {
  product_id?: string | null;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  item_discount: number;
  is_sparepart?: boolean;
  status?: "approved" | "cancelled";
}

export interface QuotationFormWorkspaceProps {
  mode: "create" | "edit";
  editingQuotation?: FinanceQuotation | null;
  initialTicketId?: string | null;
  onClearInitialTicketId?: () => void;
  products: FinanceProduct[];
  savedCustomers: FinanceSavedCustomer[];
  quotations: FinanceQuotation[];
  financeSettings: FinanceSettings;
  onSaved: (savedQuote: FinanceQuotation, isEdit: boolean) => void;
  onExistingActiveQuotation?: (activeQuote: FinanceQuotation) => void;
  onCancel?: () => void;
  onCustomerSaved?: () => void;
}

export function QuotationFormWorkspace({
  mode,
  editingQuotation = null,
  initialTicketId = null,
  onClearInitialTicketId,
  products,
  savedCustomers,
  quotations,
  financeSettings,
  onSaved,
  onExistingActiveQuotation,
  onCancel,
  onCustomerSaved,
}: QuotationFormWorkspaceProps) {
  const { user, profile, roles } = useAuth();
  const isEdit = mode === "edit" && Boolean(editingQuotation);

  const [quotationType, setQuotationType] = useState<"service" | "goods">("service");

  // Tax Settings State (Default OFF)
  const [isTaxActive, setIsTaxActive] = useState(false);
  const [taxPreset, setTaxPreset] = useState<"PPN" | "PPh 23" | "PPh 21" | "Kustom">("PPN");
  const [customTaxName, setCustomTaxName] = useState("");
  const [taxRate, setTaxRate] = useState<number>(11);
  const [taxOperation, setTaxOperation] = useState<"add" | "deduct">("add");
  const [taxAmountManual, setTaxAmountManual] = useState<number>(0);
  const [isTaxManualOverride, setIsTaxManualOverride] = useState(false);

  // Service Ticket Selector
  const [ticketSelectorOpen, setTicketSelectorOpen] = useState(false);
  const [serviceOrders, setServiceOrders] = useState<any[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [ticketSearch, setTicketSearch] = useState("");
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null);

  // Goods Mode: Customer Autocomplete & Inventory Picker
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const [saveNewCustomer, setSaveNewCustomer] = useState(true);
  const [productSearch, setProductSearch] = useState("");
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [newProductModalOpen, setNewProductModalOpen] = useState(false);

  // Form Fields
  const [customerName, setCustomerName] = useState("");
  const [customerCompany, setCustomerCompany] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [deviceInfo, setDeviceInfo] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [accessories, setAccessories] = useState("");
  const [damageDesc, setDamageDesc] = useState("");
  const [techDiagnosis, setTechDiagnosis] = useState("");
  const [quotationItems, setQuotationItems] = useState<QuotationItemDraft[]>([]);
  const [discountType, setDiscountType] = useState<"fixed" | "percent">("fixed");
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [notes, setNotes] = useState("");
  const [savingQuotation, setSavingQuotation] = useState(false);

  const resetForm = (targetType: "service" | "goods" = "service") => {
    setQuotationType(targetType);
    setSelectedTicket(null);
    setSelectedCustomerId(null);
    setCustomerSearch("");
    setSaveNewCustomer(true);
    setCustomerName("");
    setCustomerCompany("");
    setCustomerPhone("");
    setCustomerEmail("");
    setCustomerAddress("");
    setDeviceInfo("");
    setSerialNumber("");
    setAccessories("");
    setDamageDesc("");
    setTechDiagnosis("");
    setQuotationItems([]);
    setDiscountType("fixed");
    setDiscountValue(0);
    setIsTaxActive(false);
    setTaxPreset("PPN");
    setCustomTaxName("");
    setTaxRate(11);
    setTaxOperation("add");
    setTaxAmountManual(0);
    setIsTaxManualOverride(false);
    setNotes("");
    setProductSearch("");
  };

  // Populate when editingQuotation changes
  useEffect(() => {
    if (!editingQuotation) {
      if (mode === "create") resetForm("service");
      return;
    }

    const qType: "service" | "goods" =
      editingQuotation.quotation_type === "goods" ||
      (!editingQuotation.ticket_id && !editingQuotation.ticket_number)
        ? "goods"
        : "service";
    setQuotationType(qType);
    setSelectedTicket(
      qType === "service"
        ? {
            id: editingQuotation.ticket_id,
            ticket_number: editingQuotation.ticket_number,
            customer_name: editingQuotation.customer_name,
            customer_phone: editingQuotation.customer_phone,
            device_type: editingQuotation.device_info,
            status: "Menunggu Persetujuan Pelanggan",
            created_at: editingQuotation.created_at,
          }
        : null
    );
    setCustomerName(editingQuotation.customer_name || "");
    setCustomerCompany(editingQuotation.customer_company || "");
    setCustomerPhone(editingQuotation.customer_phone || "");
    setCustomerEmail(editingQuotation.customer_email || "");
    setDeviceInfo(editingQuotation.device_info || "");
    setSerialNumber(editingQuotation.serial_number || "");
    setAccessories(editingQuotation.accessories || "");
    setDamageDesc(editingQuotation.damage_description || "");
    setTechDiagnosis(editingQuotation.technician_diagnosis || "");
    setQuotationItems(
      (editingQuotation.items || []).map((it) => ({
        product_id: it.product_id || null,
        description: it.description,
        quantity: it.quantity,
        unit: it.unit || (qType === "goods" ? "Pcs" : "Jasa"),
        unit_price: it.unit_price,
        item_discount: it.item_discount || 0,
        is_sparepart: it.is_sparepart,
        status: it.status === "cancelled" ? "cancelled" : "approved",
      }))
    );
    setDiscountType(editingQuotation.discount_type || "fixed");
    setDiscountValue(editingQuotation.discount_value || 0);

    const taxActive = Boolean(editingQuotation.is_tax_active);
    setIsTaxActive(taxActive);
    const tType = editingQuotation.tax_type || "PPN";
    if (tType === "PPN" || tType === "PPh 23" || tType === "PPh 21") {
      setTaxPreset(tType);
      setCustomTaxName("");
    } else {
      setTaxPreset("Kustom");
      setCustomTaxName(tType);
    }
    const tRate = Number(editingQuotation.tax_rate ?? (tType === "PPN" ? 11 : 2));
    setTaxRate(tRate);
    const netBeforeTax = Math.max(
      0,
      (editingQuotation.subtotal || 0) - (editingQuotation.total_discount || 0)
    );
    const isDeduct =
      (editingQuotation.tax_amount || 0) > 0 &&
      editingQuotation.grand_total < netBeforeTax;
    setTaxOperation(
      isDeduct || (/pph/i.test(tType) && editingQuotation.grand_total <= netBeforeTax)
        ? "deduct"
        : "add"
    );
    const savedTaxAmt = Number(editingQuotation.tax_amount || 0);
    setTaxAmountManual(savedTaxAmt);
    const autoExpected = Math.round((netBeforeTax * tRate) / 100);
    setIsTaxManualOverride(taxActive && savedTaxAmt !== autoExpected);

    setNotes(editingQuotation.notes || "");
  }, [editingQuotation, mode]);

  // Auto-select ticket if initialTicketId provided in create mode
  useEffect(() => {
    if (mode !== "create" || !initialTicketId) return;
    let active = true;
    (async () => {
      try {
        const orders = await financeService.getServiceOrdersForQuotation();
        if (!active) return;
        const match = orders.find(
          (o) => o.id === initialTicketId || o.ticket_number === initialTicketId
        );
        if (match) {
          if (match.has_active_quotation) {
            toast.warning(
              `Tiket #${match.ticket_number} sedang dalam proses penawaran aktif (${match.active_quotation?.quotation_number}).`
            );
            if (match.active_quotation) {
              onExistingActiveQuotation?.(match.active_quotation);
            }
          } else if (match.status !== "Menunggu Persetujuan Pelanggan") {
            toast.warning(
              `Tiket #${match.ticket_number} berstatus "${match.status}". Hanya tiket "Menunggu Persetujuan Pelanggan" yang dapat dibuatkan penawaran.`
            );
          } else {
            setQuotationType("service");
            handleSelectTicket(match, savedCustomers);
          }
        }
        onClearInitialTicketId?.();
      } catch (err) {
        console.error("Failed to preload ticket for quotation:", err);
      }
    })();
    return () => {
      active = false;
    };
  }, [initialTicketId, mode]);

  const handleOpenTicketSelector = async () => {
    setTicketSelectorOpen(true);
    setLoadingOrders(true);
    try {
      const orders = await financeService.getServiceOrdersForQuotation();
      setServiceOrders(orders);
    } catch (err) {
      console.error("Failed to load service orders:", err);
      toast.error("Gagal mengambil data tiket servis");
    } finally {
      setLoadingOrders(false);
    }
  };

  useRealtimeSync(
    ["service_orders", "finance_quotations"],
    () => {
      if (!ticketSelectorOpen) return;
      financeService
        .getServiceOrdersForQuotation()
        .then((orders) => setServiceOrders(orders))
        .catch(() => {});
    },
    { enabled: ticketSelectorOpen }
  );

  const handleSelectTicket = (
    order: any,
    customersPool: FinanceSavedCustomer[] = savedCustomers
  ) => {
    setSelectedTicket(order);
    setTicketSelectorOpen(false);

    const cleanTicketPhone = (order.customer_phone || "").replace(/\D/g, "");
    const matchedCust = customersPool.find((c) => {
      if (order.saved_customer_id && c.id === order.saved_customer_id) {
        return true;
      }
      const cleanDbPhone = (c.customer_phone || "").replace(/\D/g, "");
      return (
        (cleanTicketPhone && cleanDbPhone === cleanTicketPhone) ||
        c.customer_name.toLowerCase() === (order.customer_name || "").toLowerCase()
      );
    });

    const checks = (order.unit_checks || {}) as Record<string, any>;

    setCustomerName(order.customer_name || "");
    setCustomerPhone(order.customer_phone || "");
    setCustomerEmail(order.customer_email || matchedCust?.customer_email || "");
    setCustomerCompany(checks._customer_company || matchedCust?.nama_perusahaan || "");

    const dev = [order.device_type, order.device_brand, order.device_model]
      .filter(Boolean)
      .join(" ");
    setDeviceInfo(dev || order.device_type || "Perangkat Elektronik");
    setSerialNumber(order.serial_number || "");
    setAccessories(order.unit_accessories || "");
    setDamageDesc(order.damage_description || order.problem_explanation || "-");

    const actionNote = checks._technician_action_note || "";
    setTechDiagnosis(actionNote || "Pengecekan komponen & kelistrikan modul selesai.");

    const parts = ((checks._used_spareparts || []) as TicketSparepart[]).filter(
      (p) => p.status !== "cancelled"
    );
    const explicitLegacyLabor = Number(checks._service_labor_cost || 0);

    const initialItems: QuotationItemDraft[] = [];

    parts.forEach((p) => {
      const isServiceItem = Boolean(p.is_service || p.category === "Jasa");
      initialItems.push({
        product_id: p.product_id || null,
        description: isServiceItem ? p.product_name : `Penggantian ${p.product_name}`,
        quantity: p.quantity,
        unit: p.unit || (isServiceItem ? "Jasa" : "Pcs"),
        unit_price: p.selling_price,
        item_discount: 0,
        is_sparepart: !isServiceItem,
        status: "approved",
      });
    });

    if (explicitLegacyLabor > 0 || initialItems.length === 0) {
      const laborPrice =
        explicitLegacyLabor > 0
          ? explicitLegacyLabor
          : Number(order.estimated_cost || 0) > 0
            ? Number(order.estimated_cost || 0)
            : 150000;
      const laborTitle = actionNote
        ? `Jasa Perbaikan: ${actionNote}`
        : `Biaya Jasa Servis & Analisis Teknis`;
      initialItems.push({
        description: laborTitle,
        quantity: 1,
        unit: "Jasa",
        unit_price: laborPrice,
        item_discount: 0,
        is_sparepart: false,
      });
    }

    setQuotationItems(initialItems);
    setDiscountType("fixed");
    setDiscountValue(0);
    setNotes("");
  };

  const handleSelectSavedCustomer = (cust: FinanceSavedCustomer) => {
    setSelectedCustomerId(cust.id);
    setCustomerName(cust.customer_name || "");
    setCustomerCompany(cust.nama_perusahaan || "");
    setCustomerPhone(cust.customer_phone || "");
    setCustomerEmail(cust.customer_email || "");
    setCustomerAddress(cust.customer_address || "");
    setCustomerSearch(
      cust.nama_perusahaan
        ? `${cust.nama_perusahaan} (${cust.customer_name})`
        : cust.customer_name
    );
  };

  // Goods Mode: Select Product from Inventory
  const filteredInventoryProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q)
    );
  }, [products, productSearch]);

  const handleAddProductItem = (prod: FinanceProduct) => {
    setQuotationItems((prev) => {
      const existingIdx = prev.findIndex((it) => it.product_id === prod.id);
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          quantity: next[existingIdx].quantity + 1,
        };
        return next;
      }
      return [
        ...prev,
        {
          product_id: prod.id,
          description: prod.name,
          quantity: 1,
          unit: prod.unit || "Pcs",
          unit_price: prod.selling_price,
          item_discount: 0,
          is_sparepart: true,
        },
      ];
    });
    toast.success(`${prod.name} ditambahkan ke penawaran`);
  };

  const handleAddCustomItem = () => {
    setQuotationItems((prev) => [
      ...prev,
      {
        description: "",
        quantity: 1,
        unit: quotationType === "goods" ? "Pcs" : "Jasa",
        unit_price: 0,
        item_discount: 0,
        is_sparepart: false,
      },
    ]);
  };

  const handleRemoveItem = (index: number) => {
    setQuotationItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleItemChange = (
    index: number,
    field: keyof QuotationItemDraft,
    value: any
  ) => {
    setQuotationItems((prev) => {
      const next = [...prev];
      (next[index] as any)[field] = value;
      return next;
    });
  };

  const handleToggleItemStatus = (index: number) => {
    setQuotationItems((prev) =>
      prev.map((it, i) =>
        i === index
          ? { ...it, status: it.status === "cancelled" ? "approved" : "cancelled" }
          : it
      )
    );
  };

  const calcItemSubtotal = (it: QuotationItemDraft) => {
    const gross = (Number(it.unit_price) || 0) * (Number(it.quantity) || 1);
    const disc = Math.min(gross, Math.max(0, Number(it.item_discount) || 0));
    return Math.max(0, gross - disc);
  };

  const formSubtotal = useMemo(() => {
    return quotationItems
      .filter((it) => it.status !== "cancelled")
      .reduce((acc, it) => acc + calcItemSubtotal(it), 0);
  }, [quotationItems]);

  const formDiscount = useMemo(() => {
    if (discountType === "percent") {
      return Math.round((formSubtotal * (Number(discountValue) || 0)) / 100);
    }
    return Math.min(formSubtotal, Number(discountValue) || 0);
  }, [formSubtotal, discountType, discountValue]);

  const formNetAfterDiscount = Math.max(0, formSubtotal - formDiscount);

  const effectiveTaxType =
    taxPreset === "Kustom" ? customTaxName.trim() || "Pajak Lainnya" : taxPreset;

  const autoCalculatedTax = useMemo(() => {
    return Math.round((formNetAfterDiscount * (Number(taxRate) || 0)) / 100);
  }, [formNetAfterDiscount, taxRate]);

  const formTaxAmount = useMemo(() => {
    if (!isTaxActive) return 0;
    return isTaxManualOverride
      ? Math.max(0, Math.round(Number(taxAmountManual) || 0))
      : autoCalculatedTax;
  }, [isTaxActive, isTaxManualOverride, taxAmountManual, autoCalculatedTax]);

  const formGrandTotal = useMemo(() => {
    if (!isTaxActive) return formNetAfterDiscount;
    return taxOperation === "deduct"
      ? Math.max(0, formNetAfterDiscount - formTaxAmount)
      : formNetAfterDiscount + formTaxAmount;
  }, [isTaxActive, formNetAfterDiscount, taxOperation, formTaxAmount]);

  const handleToggleTax = (checked: boolean) => {
    setIsTaxActive(checked);
    if (checked && !isTaxManualOverride) {
      setTaxAmountManual(Math.round((formNetAfterDiscount * (Number(taxRate) || 0)) / 100));
    }
  };

  const handleSelectTaxPreset = (
    preset: "PPN" | "PPh 23" | "PPh 21" | "Kustom"
  ) => {
    setTaxPreset(preset);
    setIsTaxManualOverride(false);
    if (preset === "PPN") {
      setTaxRate(11);
      setTaxOperation("add");
    } else if (preset === "PPh 23") {
      setTaxRate(2);
      setTaxOperation("deduct");
    } else if (preset === "PPh 21") {
      setTaxRate(2.5);
      setTaxOperation("deduct");
    }
  };

  const handleTaxRateChange = (val: string) => {
    const parsed = Math.max(0, Number(val) || 0);
    setTaxRate(parsed);
    setIsTaxManualOverride(false);
    setTaxAmountManual(Math.round((formNetAfterDiscount * parsed) / 100));
  };

  const handleTaxManualAmountChange = (val: string) => {
    const parsed = Math.max(0, Number(val) || 0);
    setIsTaxManualOverride(true);
    setTaxAmountManual(parsed);
  };

  const handleSaveQuotation = async () => {
    if (!isEdit && quotationType === "service" && !selectedTicket) {
      toast.error("Pilih tiket servis terlebih dahulu!");
      return;
    }
    if (!customerName.trim() && !customerCompany.trim()) {
      toast.error("Isi Nama Perusahaan/Instansi atau Nama Pelanggan/PIC!");
      return;
    }
    if (quotationItems.length === 0) {
      toast.error(
        quotationType === "goods"
          ? "Tambahkan minimal 1 barang/item ke daftar penawaran!"
          : "Minimal harus ada 1 baris rincian biaya!"
      );
      return;
    }
    if (quotationItems.some((it) => !it.description.trim())) {
      toast.error("Semua deskripsi item/barang wajib diisi!");
      return;
    }

    setSavingQuotation(true);
    try {
      const resolvedCustomerName = customerName.trim() || customerCompany.trim();

      let resolvedCustomerId = selectedCustomerId;
      if (quotationType === "goods" && saveNewCustomer && customerPhone.trim()) {
        try {
          const synced = await financeService.upsertCustomerFromTransaction({
            customer_id: selectedCustomerId,
            customer_name: resolvedCustomerName,
            customer_company: customerCompany.trim() || null,
            customer_phone: customerPhone.trim(),
            customer_address: customerAddress.trim() || null,
            customer_email: customerEmail.trim() || null,
            created_by: user?.id || null,
          });
          if (synced?.id) {
            resolvedCustomerId = synced.id;
          }
          onCustomerSaved?.();
        } catch (err) {
          console.warn("Optional customer upsert failed:", err);
        }
      }

      const mappedItems = await Promise.all(
        quotationItems.map(async (it) => {
          let resolvedProductId = it.product_id || null;
          const trimmedDesc = it.description.trim();

          // Mandatory Auto-Sync: any manual item entered in Goods Quotation without a Master Inventory link
          // is automatically created in finance_products with stock = 0 (or Jasa if unit === "Jasa").
          if (
            quotationType === "goods" &&
            !resolvedProductId &&
            trimmedDesc &&
            it.status !== "cancelled"
          ) {
            const existingByName = products.find(
              (p) => p.name.toLowerCase() === trimmedDesc.toLowerCase()
            );
            if (existingByName) {
              resolvedProductId = existingByName.id;
            } else {
              try {
                const isSvcUnit = (it.unit || "").trim().toLowerCase() === "jasa";
                const autoCreated = await financeService.createProduct({
                  sku: null,
                  name: trimmedDesc,
                  category: isSvcUnit ? "Jasa" : "Sparepart",
                  purchase_price: 0,
                  selling_price: Number(it.unit_price) || 0,
                  stock: 0,
                  min_stock: isSvcUnit ? 0 : 2,
                  unit: it.unit.trim() || (isSvcUnit ? "Jasa" : "Pcs"),
                  is_service: isSvcUnit,
                  description: "Auto-sync dari Form Penawaran Barang",
                });
                resolvedProductId = autoCreated.id;
              } catch (syncErr) {
                console.warn("Auto-sync product on quotation save warning:", syncErr);
              }
            }
          }

          return {
            product_id: resolvedProductId,
            description: trimmedDesc,
            quantity: Number(it.quantity) || 1,
            unit: it.unit.trim() || "Pcs",
            unit_price: Number(it.unit_price) || 0,
            item_discount: Number(it.item_discount) || 0,
            is_sparepart: Boolean(it.is_sparepart),
            status: (it.status === "cancelled" ? "cancelled" : "approved") as
              | "approved"
              | "cancelled",
          };
        })
      );

      let savedQuote: FinanceQuotation;
      if (isEdit && editingQuotation) {
        savedQuote = await financeService.updateQuotation(editingQuotation.id, {
          customer_name: resolvedCustomerName,
          customer_company: customerCompany.trim() || null,
          customer_phone: customerPhone.trim(),
          customer_email: customerEmail.trim() || null,
          device_info:
            quotationType === "service"
              ? deviceInfo.trim()
              : "Pengadaan Barang & Komponen",
          serial_number:
            quotationType === "service" ? serialNumber.trim() || null : null,
          accessories:
            quotationType === "service" ? accessories.trim() || null : null,
          damage_description:
            quotationType === "service" ? damageDesc.trim() || null : null,
          technician_diagnosis:
            quotationType === "service" ? techDiagnosis.trim() || null : null,
          items: mappedItems,
          discount_type: discountType,
          discount_value: Number(discountValue) || 0,
          is_tax_active: isTaxActive,
          tax_type: isTaxActive ? effectiveTaxType : null,
          tax_rate: isTaxActive ? Number(taxRate) || 0 : 0,
          tax_amount: isTaxActive ? formTaxAmount : 0,
          tax_operation: taxOperation,
          notes: notes.trim() || null,
        });
        toast.success(
          `Surat Penawaran ${savedQuote.quotation_number} berhasil diperbarui!`
        );
      } else {
        const activeFullName =
          profile?.full_name?.trim() ||
          profile?.username?.trim() ||
          user?.email?.split("@")[0] ||
          financeSettings.signer_name ||
          "Petugas";
        const activeRole = resolvePrimaryRole(roles, profile?.requested_role);

        savedQuote = await financeService.createQuotation({
          quotation_type: quotationType,
          ticket_id: quotationType === "service" ? selectedTicket?.id : null,
          ticket_number:
            quotationType === "service" ? selectedTicket?.ticket_number : null,
          customer_id: resolvedCustomerId || null,
          customer_name: resolvedCustomerName,
          customer_company: customerCompany.trim() || null,
          customer_phone: customerPhone.trim(),
          customer_email: customerEmail.trim() || null,
          device_info:
            quotationType === "service"
              ? deviceInfo.trim()
              : "Pengadaan Barang & Komponen",
          serial_number:
            quotationType === "service" ? serialNumber.trim() || null : null,
          accessories:
            quotationType === "service" ? accessories.trim() || null : null,
          damage_description:
            quotationType === "service" ? damageDesc.trim() || null : null,
          technician_diagnosis:
            quotationType === "service" ? techDiagnosis.trim() || null : null,
          digital_signature_url: financeSettings.digital_signature_url || null,
          signer_name: activeFullName,
          signer_role: activeRole,
          items: mappedItems,
          discount_type: discountType,
          discount_value: Number(discountValue) || 0,
          is_tax_active: isTaxActive,
          tax_type: isTaxActive ? effectiveTaxType : null,
          tax_rate: isTaxActive ? Number(taxRate) || 0 : 0,
          tax_amount: isTaxActive ? formTaxAmount : 0,
          tax_operation: taxOperation,
          notes: notes.trim() || null,
          created_by: user?.id,
          author_name: activeFullName,
        });
        toast.success(
          `Surat Penawaran ${savedQuote.quotation_number} berhasil diterbitkan!`
        );
        resetForm("service");
      }

      onSaved(savedQuote, isEdit);
    } catch (err: any) {
      console.error("Failed to save quotation:", err);
      toast.error(err?.message || "Gagal menyimpan surat penawaran");
    } finally {
      setSavingQuotation(false);
    }
  };

  const formBody = (
    <div className="space-y-4 text-xs">
      {/* Toggle Switch: Penawaran Servis vs Penawaran Barang */}
      {!isEdit && (
        <div className="space-y-1.5">
          <label className="font-semibold text-foreground block">
            Pilih Tipe Penawaran:
          </label>
          <div className="grid grid-cols-2 p-1 bg-muted rounded-lg border gap-1">
            <button
              type="button"
              onClick={() => {
                if (quotationType !== "service") resetForm("service");
              }}
              className={`py-2 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                quotationType === "service"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Wrench className="h-4 w-4 shrink-0" />
              <span>Penawaran Tiket Servis (ZS/OFF-SVC)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (quotationType !== "goods") resetForm("goods");
              }}
              className={`py-2 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                quotationType === "goods"
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Package className="h-4 w-4 shrink-0" />
              <span>Penawaran Barang / Corporate (ZS/OFF-BRG)</span>
            </button>
          </div>
        </div>
      )}

      {/* Kop Surat Toko & Info Pembayaran Ringkas */}
      <div className="p-3 rounded-lg bg-muted/40 border space-y-1">
        <div className="flex items-center justify-between flex-wrap gap-1">
          <span className="font-bold text-foreground">
            Zona Service Balikpapan (Kop Surat & Rekening Otomatis)
          </span>
          <Badge
            variant="outline"
            className="text-[10px] bg-primary/5 text-primary border-primary/20"
          >
            {financeSettings.bank_name} {financeSettings.bank_account_number} (
            {financeSettings.bank_account_holder})
          </Badge>
        </div>
        <p className="text-muted-foreground text-[11px]">
          Jalan Karya Mukti II No 28 RT 26 • WA: +62 851-1708-1297 • Email: zonaservicebalikpapan@gmail.com
        </p>
        <p className="text-[11px] text-muted-foreground">
          Kode Otomatis:{" "}
          <span className="font-mono font-semibold text-foreground">
            {quotationType === "goods"
              ? "ZS/OFF-BRG/DDMMYYYY/XXXX"
              : "ZS/OFF-SVC/DDMMYYYY/XXXX"}
          </span>{" "}
          • Masa Berlaku: 14 Hari Kalender
        </p>
      </div>

      {/* MODE 1: PENAWARAN TIKET SERVIS */}
      {quotationType === "service" && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="font-semibold text-foreground flex items-center gap-1.5">
              <span>1. Tiket Servis Acuan</span>
              <span className="text-destructive">*</span>
            </label>
            {!isEdit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs gap-1"
                onClick={handleOpenTicketSelector}
              >
                <Search className="h-3 w-3" />
                {selectedTicket ? "Ganti Tiket" : "Pilih Tiket Servis"}
              </Button>
            )}
          </div>

          {selectedTicket ? (
            <div className="p-3 rounded-lg border border-primary/30 bg-primary/5 space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-primary font-mono text-sm">
                    #{selectedTicket.ticket_number}
                  </span>
                  <Badge variant="secondary" className="text-[10px]">
                    {selectedTicket.status}
                  </Badge>
                </div>
                <span className="text-[11px] text-muted-foreground">
                  {new Date(selectedTicket.created_at).toLocaleDateString("id-ID")}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] pt-1">
                <div>
                  <span className="text-muted-foreground">Pelanggan:</span>{" "}
                  <span className="font-medium text-foreground">
                    {selectedTicket.customer_name}
                  </span>{" "}
                  ({selectedTicket.customer_phone})
                </div>
                <div>
                  <span className="text-muted-foreground">Unit:</span>{" "}
                  <span className="font-medium text-foreground">
                    {selectedTicket.device_brand} {selectedTicket.device_model} (
                    {selectedTicket.device_type})
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div
              onClick={handleOpenTicketSelector}
              className="p-4 rounded-lg border border-dashed text-center cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-all text-muted-foreground"
            >
              <Search className="h-5 w-5 mx-auto mb-1 text-primary opacity-70" />
              <p className="font-medium">
                Klik di sini untuk memilih Tiket Servis
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                Hanya tiket berstatus{" "}
                <strong>"Menunggu Persetujuan Pelanggan"</strong> yang belum memiliki penawaran aktif.
              </p>
            </div>
          )}
        </div>
      )}

      {/* MODE 2: PENAWARAN BARANG (AUTOCOMPLETE PELANGGAN) */}
      {quotationType === "goods" && (
        <div className="space-y-2 p-3 rounded-lg border bg-emerald-500/5 border-emerald-500/20">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label className="font-semibold text-foreground flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-emerald-500" />
              <span>1. Cari Pelanggan / Instansi Tersimpan (Opsional)</span>
            </label>
            <Link
              to="/dashboard/finance/customers"
              className="text-[11px] text-primary hover:underline"
            >
              Kelola Data Pelanggan →
            </Link>
          </div>

          <CustomerAutocompleteInput
            value={customerSearch}
            onChange={(val) => setCustomerSearch(val)}
            selectedCustomerId={selectedCustomerId}
            onSelectCustomer={handleSelectSavedCustomer}
            onClearSelection={() => setSelectedCustomerId(null)}
            initialCustomers={savedCustomers}
            placeholder="Ketik min. 2 karakter: nama pelanggan, instansi, atau No. HP..."
            showSearchIcon
            className="h-8 text-xs bg-background"
          />
        </div>
      )}

      {/* Data Tujuan Surat */}
      {(quotationType === "goods" || selectedTicket) && (
        <div className="space-y-3 pt-2 border-t">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="font-semibold text-foreground">
              2. Data Tujuan Surat (Pelanggan / Instansi)
            </div>
            {quotationType === "goods" && !isEdit && (
              <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
                <Checkbox
                  checked={saveNewCustomer}
                  onCheckedChange={(v) => setSaveNewCustomer(Boolean(v))}
                />
                <span>Simpan ke daftar pelanggan</span>
              </label>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">
                Nama Perusahaan / Instansi{" "}
                {quotationType === "goods" ? "(Utama di PDF)" : "(Opsional)"}
              </label>
              <Input
                value={customerCompany}
                onChange={(e) => setCustomerCompany(e.target.value)}
                placeholder="Contoh: PT Nusantara Jaya / Dinas Pendidikan"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">
                Nama Pelanggan / UP (PIC)
              </label>
              <Input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Contoh: Bpk. Bambang / Bagian Pengadaan"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">
                Nomor Telepon / WhatsApp
              </label>
              <Input
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="08..."
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">
                Email Kontak (Opsional)
              </label>
              <Input
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="pengadaan@instansi.com"
                className="h-8 text-xs"
              />
            </div>
            {quotationType === "goods" && (
              <div className="space-y-1 sm:col-span-2">
                <label className="text-[11px] text-muted-foreground">
                  Alamat Lengkap (Untuk Database Pelanggan &amp; Surat Jalan)
                </label>
                <Input
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  placeholder="Jl. ... Balikpapan"
                  className="h-8 text-xs"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Identitas Unit & Diagnosa (Khusus Servis) */}
      {quotationType === "service" && selectedTicket && (
        <div className="space-y-3 pt-2 border-t">
          <div className="font-semibold text-foreground">
            3. Identitas Unit & Temuan Diagnosa
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">
                Tipe & Model Perangkat
              </label>
              <Input
                value={deviceInfo}
                onChange={(e) => setDeviceInfo(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">
                Nomor Seri (SN) / IMEI
              </label>
              <Input
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                placeholder="Tidak ada / SN..."
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label className="text-[11px] text-muted-foreground">
                Keluhan & Masalah Unit
              </label>
              <Input
                value={damageDesc}
                onChange={(e) => setDamageDesc(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label className="text-[11px] text-muted-foreground">
                Hasil Pemeriksaan / Diagnosa Teknisi
              </label>
              <Textarea
                value={techDiagnosis}
                onChange={(e) => setTechDiagnosis(e.target.value)}
                placeholder="Hasil analisa teknisi terkait komponen yang rusak/perlu diganti..."
                className="min-h-[50px] text-xs"
              />
            </div>
          </div>
        </div>
      )}

      {/* Rincian Item & Pengaturan Pajak */}
      {(quotationType === "goods" || selectedTicket) && (
        <div className="space-y-3 pt-2 border-t">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="font-semibold text-foreground">
              {quotationType === "goods"
                ? "3. Rincian Penawaran Barang (Dari Stok / Custom)"
                : "4. Rincian Estimasi Biaya (Itemized Table)"}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {quotationType === "goods" && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                    onClick={() => setProductPickerOpen(true)}
                  >
                    <ShoppingCart className="h-3 w-3" /> Pilih dari Master Stok
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 text-xs bg-blue-600 hover:bg-blue-700 text-white gap-1"
                    onClick={() => setNewProductModalOpen(true)}
                  >
                    <Plus className="h-3 w-3" /> Input Barang / Jasa Baru
                  </Button>
                </>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={handleAddCustomItem}
              >
                <Plus className="h-3 w-3 mr-1" />{" "}
                {quotationType === "goods" ? "Baris Cepat" : "Tambah Baris Biaya"}
              </Button>
            </div>
          </div>

          {quotationItems.length === 0 ? (
            <div className="p-4 rounded-lg border border-dashed text-center text-muted-foreground space-y-2">
              <Package className="h-6 w-6 mx-auto opacity-50 text-emerald-500" />
              <p>Belum ada barang dipilih.</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => setProductPickerOpen(true)}
                >
                  Pilih dari Master Stok Barang
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 text-xs bg-blue-600 hover:bg-blue-700 text-white"
                  onClick={() => setNewProductModalOpen(true)}
                >
                  + Input Barang / Jasa Baru (Auto-Sync Stok)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={handleAddCustomItem}
                >
                  + Tulis Manual
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {quotationItems.map((item, idx) => {
                const isCancelled = item.status === "cancelled";
                return (
                <div
                  key={idx}
                  className={`p-2.5 rounded-lg border space-y-2 transition-colors ${
                    isCancelled ? "bg-rose-500/5 border-rose-500/30 opacity-75" : "bg-muted/30"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Input
                      placeholder="Nama barang atau deskripsi jasa..."
                      value={item.description}
                      disabled={isCancelled}
                      onChange={(e) =>
                        handleItemChange(idx, "description", e.target.value)
                      }
                      className={`h-8 text-xs flex-1 ${isCancelled ? "line-through text-muted-foreground" : ""}`}
                    />
                    {isCancelled && (
                      <Badge variant="destructive" className="text-[10px] shrink-0">
                        Dibatalkan
                      </Badge>
                    )}
                    <Button
                      type="button"
                      variant={isCancelled ? "outline" : "ghost"}
                      size="sm"
                      className={`h-8 px-2 text-[11px] shrink-0 gap-1 ${
                        isCancelled
                          ? "text-emerald-500 border-emerald-500/40 hover:bg-emerald-500/10"
                          : "text-amber-500 hover:bg-amber-500/10"
                      }`}
                      onClick={() => handleToggleItemStatus(idx)}
                      title={
                        isCancelled
                          ? "Aktifkan kembali item dalam penawaran"
                          : "Batalkan item secara parsial & hitung ulang total"
                      }
                    >
                      {isCancelled ? (
                        <>
                          <RotateCcw className="h-3 w-3" /> Aktifkan
                        </>
                      ) : (
                        <>
                          <XCircle className="h-3 w-3" /> Batalkan Item
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:bg-destructive/10 shrink-0"
                      onClick={() => handleRemoveItem(idx)}
                      disabled={
                        quotationType === "service" && quotationItems.length === 1
                      }
                      title="Hapus baris"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-center">
                    <div>
                      <label className="text-[10px] text-muted-foreground block mb-0.5">
                        Qty
                      </label>
                      <Input
                        type="number"
                        min={1}
                        value={item.quantity}
                        onChange={(e) =>
                          handleItemChange(
                            idx,
                            "quantity",
                            Math.max(1, Number(e.target.value) || 1)
                          )
                        }
                        className="h-7 text-xs text-center"
                      />
                    </div>

                    <div>
                      <label className="text-[10px] text-muted-foreground block mb-0.5">
                        Satuan
                      </label>
                      <Input
                        list="unit-presets-list"
                        value={item.unit}
                        onChange={(e) =>
                          handleItemChange(idx, "unit", e.target.value)
                        }
                        placeholder="Pcs / Unit"
                        className="h-7 text-xs"
                      />
                    </div>

                    <div>
                      <label className="text-[10px] text-muted-foreground block mb-0.5">
                        Harga Satuan (Rp)
                      </label>
                      <Input
                        type="number"
                        min={0}
                        value={item.unit_price}
                        onChange={(e) =>
                          handleItemChange(
                            idx,
                            "unit_price",
                            Number(e.target.value) || 0
                          )
                        }
                        className="h-7 text-xs text-right font-mono"
                      />
                    </div>

                    <div>
                      <label className="text-[10px] text-muted-foreground block mb-0.5">
                        Diskon Item (Rp)
                      </label>
                      <Input
                        type="number"
                        min={0}
                        value={item.item_discount || ""}
                        placeholder="0"
                        onChange={(e) =>
                          handleItemChange(
                            idx,
                            "item_discount",
                            Number(e.target.value) || 0
                          )
                        }
                        className="h-7 text-xs text-right font-mono"
                      />
                    </div>

                    <div className="col-span-2 sm:col-span-1 text-right">
                      <label className="text-[10px] text-muted-foreground block mb-0.5">
                        Total Item
                      </label>
                      <div
                        className={`font-mono text-xs font-bold h-7 flex items-center justify-end ${
                          isCancelled
                            ? "line-through text-muted-foreground"
                            : "text-foreground"
                        }`}
                      >
                        {formatRupiah(calcItemSubtotal(item))}
                      </div>
                    </div>
                  </div>
                </div>
                );
              })}

              <datalist id="unit-presets-list">
                {UNIT_PRESETS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
          )}

          {/* Pengaturan Pajak Opsional (PPN / PPh) */}
          <div className="p-3 rounded-lg border border-border/80 bg-background space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Percent className="h-4 w-4 text-primary shrink-0" />
                <div>
                  <Label
                    htmlFor={`quotation-tax-toggle-${mode}`}
                    className="text-xs font-semibold text-foreground cursor-pointer"
                  >
                    Aktifkan Pajak (PPN / PPh)
                  </Label>
                  <p className="text-[10.5px] text-muted-foreground">
                    Opsional — nonaktif secara default jika penawaran tanpa pajak
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Badge
                  variant={isTaxActive ? "default" : "secondary"}
                  className={`text-[10px] ${
                    isTaxActive
                      ? "bg-emerald-600 text-white"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {isTaxActive ? "ON" : "OFF"}
                </Badge>
                <Switch
                  id={`quotation-tax-toggle-${mode}`}
                  checked={isTaxActive}
                  onCheckedChange={handleToggleTax}
                />
              </div>
            </div>

            {isTaxActive && (
              <div className="pt-2.5 border-t border-border/60 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground block">
                      Jenis Pajak
                    </label>
                    <select
                      className="w-full h-8 text-xs border rounded px-2 bg-background"
                      value={taxPreset}
                      onChange={(e) =>
                        handleSelectTaxPreset(e.target.value as any)
                      }
                    >
                      <option value="PPN">PPN (Pertambahan Nilai)</option>
                      <option value="PPh 23">PPh 23 (Jasa / Pemotongan)</option>
                      <option value="PPh 21">PPh 21 (Perorangan / Jasa)</option>
                      <option value="Kustom">Kustom / Lainnya</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground block">
                      Pengaruh ke Grand Total
                    </label>
                    <select
                      className="w-full h-8 text-xs border rounded px-2 bg-background"
                      value={taxOperation}
                      onChange={(e) =>
                        setTaxOperation(e.target.value as "add" | "deduct")
                      }
                    >
                      <option value="add">Penambah Total (+)</option>
                      <option value="deduct">Pemotong / Deduction (-)</option>
                    </select>
                  </div>
                </div>

                {taxPreset === "Kustom" && (
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground block">
                      Nama Pajak Kustom
                    </label>
                    <Input
                      value={customTaxName}
                      onChange={(e) => setCustomTaxName(e.target.value)}
                      placeholder="Contoh: Pajak Daerah / PPN 12% / PPh Final"
                      className="h-8 text-xs"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground block">
                      Persentase Pajak (%)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      step="0.1"
                      value={taxRate}
                      onChange={(e) => handleTaxRateChange(e.target.value)}
                      placeholder="11"
                      className="h-8 text-xs font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[10.5px] font-medium text-muted-foreground">
                        Nominal Pajak (Rp) — Manual Overwrite
                      </label>
                      {isTaxManualOverride && (
                        <button
                          type="button"
                          className="text-[10px] text-primary hover:underline"
                          onClick={() => {
                            setIsTaxManualOverride(false);
                            setTaxAmountManual(autoCalculatedTax);
                          }}
                        >
                          Hitung Ulang (%)
                        </button>
                      )}
                    </div>
                    <Input
                      type="number"
                      min={0}
                      value={formTaxAmount}
                      onChange={(e) =>
                        handleTaxManualAmountChange(e.target.value)
                      }
                      className="h-8 text-xs font-mono text-right"
                    />
                  </div>
                </div>

                <p className="text-[10.5px] text-muted-foreground bg-muted/40 px-2.5 py-1.5 rounded">
                  {isTaxManualOverride ? (
                    <span>
                      Mode <strong>Manual Overwrite</strong> aktif: nominal pajak disesuaikan manual sebesar{" "}
                      <strong>{formatRupiah(formTaxAmount)}</strong>.
                    </span>
                  ) : (
                    <span>
                      Kalkulasi otomatis: {taxRate}% × {formatRupiah(formNetAfterDiscount)} ={" "}
                      <strong>{formatRupiah(formTaxAmount)}</strong>
                    </span>
                  )}
                </p>
              </div>
            )}
          </div>

          {/* Totals, Diskon Total & Pajak */}
          <div className="p-3 rounded-lg bg-muted/40 space-y-2">
            <div className="flex justify-between items-center text-xs">
              <span className="text-muted-foreground">Subtotal:</span>
              <span className="font-mono font-medium">
                {formatRupiah(formSubtotal)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 text-xs flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Diskon Total:</span>
                <select
                  className="h-7 text-xs border rounded px-1.5 bg-background"
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as any)}
                >
                  <option value="fixed">Nominal (Rp)</option>
                  <option value="percent">Persen (%)</option>
                </select>
                <Input
                  type="number"
                  min={0}
                  value={discountValue || ""}
                  onChange={(e) =>
                    setDiscountValue(Number(e.target.value) || 0)
                  }
                  placeholder="0"
                  className="h-7 w-24 text-xs font-mono"
                />
              </div>
              {formDiscount > 0 && (
                <span className="font-mono text-destructive">
                  -{formatRupiah(formDiscount)}
                </span>
              )}
            </div>

            {isTaxActive && (
              <div className="flex justify-between items-center text-xs pt-1 border-t border-border/50">
                <span className="text-foreground font-medium">
                  {effectiveTaxType}
                  {Number(taxRate) > 0 ? ` (${taxRate}%)` : ""}:
                </span>
                <span
                  className={`font-mono font-semibold ${
                    taxOperation === "deduct"
                      ? "text-amber-500"
                      : "text-emerald-500"
                  }`}
                >
                  {taxOperation === "deduct" ? "-" : "+"}
                  {formatRupiah(formTaxAmount)}
                </span>
              </div>
            )}

            <div className="flex justify-between items-center pt-2 border-t border-border font-bold text-sm">
              <span>Grand Total Penawaran:</span>
              <span className="font-mono text-primary text-base">
                {formatRupiah(formGrandTotal)}
              </span>
            </div>

            {/* Kondisional Preview Ketentuan DP 20% (> Rp 1.000.000) */}
            {(() => {
              const dpInfo = getQuotationPaymentTerms(formGrandTotal);
              if (dpInfo.requiresDp) {
                return (
                  <div className="p-2.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs space-y-1">
                    <div className="flex items-center justify-between font-bold text-amber-600 dark:text-amber-400">
                      <span>Ketentuan DP 20% (Total &gt; Rp 1.000.000):</span>
                      <span className="font-mono text-sm">
                        {formatRupiah(dpInfo.dpAmount)}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      {dpInfo.description}
                    </p>
                  </div>
                );
              }
              return (
                <div className="p-2 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-600 dark:text-emerald-400">
                  ✓ <strong>Bebas DP (Total ≤ Rp 1.000.000):</strong> {dpInfo.description}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Catatan Tambahan */}
      {(quotationType === "goods" || selectedTicket) && (
        <div className="space-y-1 pt-2 border-t">
          <label className="text-[11px] font-semibold text-foreground">
            Catatan Khusus Penawaran (Opsional)
          </label>
          <Input
            placeholder={
              quotationType === "goods"
                ? "Contoh: Harga sudah termasuk ongkos kirim area Balikpapan & garansi resmi..."
                : "Contoh: Estimasi pengerjaan 2 hari kerja setelah sparepart tiba..."
            }
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="h-8 text-xs"
          />
        </div>
      )}
    </div>
  );

  const actionFooter = (
    <div className="flex items-center justify-end gap-2 pt-3 border-t">
      {mode === "create" ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => resetForm(quotationType)}
          className="gap-1.5"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset Form
        </Button>
      ) : (
        onCancel && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Batal
          </Button>
        )
      )}

      <Button
        type="button"
        size="sm"
        className="gradient-primary gap-1.5"
        onClick={handleSaveQuotation}
        disabled={
          (!isEdit && quotationType === "service" && !selectedTicket) ||
          quotationItems.length === 0 ||
          savingQuotation
        }
      >
        <FileText className="h-4 w-4" />
        {savingQuotation
          ? "Menyimpan..."
          : isEdit
          ? "Simpan Perubahan & Preview A4"
          : "Terbitkan & Buka Preview PDF A4"}
      </Button>
    </div>
  );

  return (
    <>
      {mode === "create" ? (
        <Card className="border-border/70">
          <CardHeader className="py-3.5 px-5 border-b">
            <CardTitle className="flex items-center gap-2 text-base font-bold">
              <FileText className="h-5 w-5 text-primary" />
              Terbitkan Surat Penawaran Resmi Baru (Quotation)
            </CardTitle>
          </CardHeader>
          <CardContent className="p-5 space-y-4">
            {formBody}
            {actionFooter}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4 py-1">
          {formBody}
          {actionFooter}
        </div>
      )}

      {/* MODAL PICKER: PILIH BARANG DARI STOK INVENTARIS */}
      <Dialog open={productPickerOpen} onOpenChange={setProductPickerOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Package className="h-5 w-5 text-emerald-500" />
              Pilih Barang dari Master Stok Inventaris
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3 flex-1 overflow-hidden flex flex-col">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cari nama barang, SKU, atau kategori..."
                  className="pl-9 h-9 text-xs"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                />
              </div>
              <Button
                type="button"
                size="sm"
                className="h-9 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white shrink-0"
                onClick={() => {
                  setProductPickerOpen(false);
                  setNewProductModalOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Barang / Jasa Baru
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {filteredInventoryProducts.length === 0 ? (
                <div className="p-8 text-center text-xs text-muted-foreground">
                  Tidak ada barang ditemukan di stok inventaris.
                </div>
              ) : (
                filteredInventoryProducts.map((prod) => {
                  const existing = quotationItems.find(
                    (it) => it.product_id === prod.id
                  );
                  return (
                    <div
                      key={prod.id}
                      className="p-3 rounded-lg border bg-card hover:border-emerald-500/50 transition-all flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-xs text-foreground">
                            {prod.name}
                          </span>
                          {prod.sku && (
                            <Badge variant="outline" className="text-[10px] font-mono">
                              {prod.sku}
                            </Badge>
                          )}
                          <Badge variant="secondary" className="text-[10px]">
                            {prod.category}
                          </Badge>
                        </div>
                        <div className="text-[11px] text-muted-foreground flex items-center gap-3">
                          <span>
                            Stok:{" "}
                            <strong
                              className={
                                prod.stock > 0
                                  ? "text-foreground"
                                  : "text-amber-500"
                              }
                            >
                              {prod.stock} {prod.unit}
                            </strong>
                          </span>
                          <span>
                            Harga Jual:{" "}
                            <strong className="text-emerald-500 font-mono">
                              {formatRupiah(prod.selling_price)}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleAddProductItem(prod)}
                        className="h-8 text-xs gap-1 shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        {existing ? (
                          <>
                            <Check className="h-3.5 w-3.5" /> +1 ({existing.quantity})
                          </>
                        ) : (
                          <>
                            <Plus className="h-3.5 w-3.5" /> Tambah
                          </>
                        )}
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setProductPickerOpen(false)}>
              Selesai Memilih
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* UNIFIED INVENTORY MODAL: INPUT BARANG / JASA BARU ON-THE-FLY -> AUTO-SYNC KE STOK */}
      <UnifiedInventoryModal
        open={newProductModalOpen}
        onOpenChange={setNewProductModalOpen}
        mode="quotation_goods"
        onSuccess={(createdProd, qty) => {
          const isSvc = Boolean(createdProd.is_service || createdProd.category === "Jasa");
          setQuotationItems((prev) => [
            ...prev,
            {
              product_id: createdProd.id,
              description: createdProd.name,
              quantity: Math.max(1, Number(qty) || 1),
              unit: createdProd.unit || (isSvc ? "Jasa" : "Pcs"),
              unit_price: createdProd.selling_price,
              item_discount: 0,
              is_sparepart: !isSvc,
              status: "approved",
            },
          ]);
        }}
      />

      {/* MODAL PICKER: PILIH TIKET SERVIS */}
      <Dialog open={ticketSelectorOpen} onOpenChange={setTicketSelectorOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Search className="h-5 w-5 text-primary" />
              Pilih Tiket Servis untuk Surat Penawaran
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3 py-1 flex-1 overflow-hidden flex flex-col">
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-600 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <Info className="h-4 w-4 shrink-0" /> Ketentuan Pemilihan Tiket Servis:
              </p>
              <p className="text-[11px] leading-relaxed">
                Sesuai SOP resmi, Surat Penawaran Servis hanya dapat diterbitkan untuk
                tiket dengan status <strong>"Menunggu Persetujuan Pelanggan"</strong> yang
                belum memiliki penawaran aktif.
              </p>
            </div>

            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Ketik nomor tiket, nama pelanggan, atau tipe unit..."
                className="pl-9 h-9 text-xs"
                value={ticketSearch}
                onChange={(e) => setTicketSearch(e.target.value)}
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {loadingOrders ? (
                <div className="p-8 text-center text-xs text-muted-foreground">
                  Memuat data tiket servis...
                </div>
              ) : serviceOrders.length === 0 ? (
                <div className="p-8 text-center text-xs text-muted-foreground">
                  Tidak ada tiket servis ditemukan.
                </div>
              ) : (
                serviceOrders
                  .filter((o) => {
                    const q = ticketSearch.toLowerCase();
                    return (
                      o.ticket_number?.toLowerCase().includes(q) ||
                      o.customer_name?.toLowerCase().includes(q) ||
                      o.customer_phone?.toLowerCase().includes(q) ||
                      o.device_brand?.toLowerCase().includes(q) ||
                      o.device_model?.toLowerCase().includes(q)
                    );
                  })
                  .map((order) => {
                    const activeQuote =
                      order.active_quotation ||
                      quotations.find(
                        (q) =>
                          isQuotationActive(q) &&
                          (q.ticket_id === order.id ||
                            (order.ticket_number &&
                              q.ticket_number === order.ticket_number))
                      ) ||
                      null;
                    const hasActiveQuotation = Boolean(activeQuote);
                    const isSelectable =
                      order.status === "Menunggu Persetujuan Pelanggan" &&
                      !hasActiveQuotation;

                    return (
                      <div
                        key={order.id}
                        className={`p-3 rounded-lg border transition-all flex items-center justify-between gap-3 ${
                          isSelectable
                            ? "border-primary/40 bg-card hover:bg-primary/5 cursor-pointer shadow-sm"
                            : "border-border/40 bg-muted/30 opacity-60 cursor-not-allowed"
                        }`}
                        onClick={() => {
                          if (isSelectable) {
                            handleSelectTicket(order);
                          } else if (hasActiveQuotation) {
                            toast.warning(
                              `Tiket #${order.ticket_number} sedang dalam proses penawaran aktif (${activeQuote.quotation_number}). Penawaran baru hanya diizinkan bila penawaran sebelumnya ditolak/dibatalkan/expired.`
                            );
                          } else {
                            toast.warning(
                              `Tiket #${order.ticket_number} berstatus "${order.status}". Hanya tiket "Menunggu Persetujuan Pelanggan" yang dapat dibuatkan penawaran.`
                            );
                          }
                        }}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`font-mono font-bold text-sm ${
                                isSelectable
                                  ? "text-primary"
                                  : "text-muted-foreground"
                              }`}
                            >
                              #{order.ticket_number}
                            </span>
                            <Badge
                              variant={isSelectable ? "default" : "secondary"}
                              className={`text-[10px] ${
                                isSelectable
                                  ? "bg-amber-500 hover:bg-amber-600 text-white"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              {order.status}
                            </Badge>
                            {hasActiveQuotation && (
                              <Badge
                                variant="outline"
                                className="text-[10px] text-amber-600 border-amber-500/40 bg-amber-500/10 font-semibold"
                              >
                                Dalam Proses Penawaran Aktif (
                                {activeQuote.quotation_number})
                              </Badge>
                            )}
                            {isSelectable && (
                              <Badge
                                variant="outline"
                                className="text-[10px] text-success border-success/30 bg-success/5 font-semibold"
                              >
                                ✓ Siap Dibuat Penawaran
                              </Badge>
                            )}
                          </div>

                          <p className="text-xs font-medium text-foreground truncate">
                            {order.customer_name} ({order.customer_phone})
                          </p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {order.device_brand} {order.device_model} (
                            {order.device_type})
                            {order.damage_description &&
                              ` • ${order.damage_description}`}
                          </p>
                          {(() => {
                            const c = (order.unit_checks || {}) as Record<string, any>;
                            const usedParts = ((c._used_spareparts || []) as TicketSparepart[]).filter(
                              (p) => p.status !== "cancelled"
                            );
                            const partsTotal = usedParts.reduce(
                              (s, p) => s + Number(p.selling_price || 0) * Number(p.quantity || 1),
                              0
                            );
                            const explicitLegacyLabor = Number(c._service_labor_cost || 0);
                            const displayEst =
                              usedParts.length > 0
                                ? partsTotal + explicitLegacyLabor
                                : Number(order.estimated_cost || explicitLegacyLabor || 0);
                            if (usedParts.length === 0 && displayEst <= 0) {
                              return null;
                            }
                            return (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10.5px]">
                                {usedParts.length > 0 && (
                                  <Badge variant="outline" className="text-[10px]">
                                    {usedParts.length} Item Estimasi
                                  </Badge>
                                )}
                                {displayEst > 0 && (
                                  <span className="font-semibold text-emerald-500">
                                    Total Estimasi: {formatRupiah(displayEst)}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>

                        <div className="shrink-0">
                          {isSelectable ? (
                            <Button
                              size="sm"
                              className="gradient-primary h-8 text-xs gap-1"
                            >
                              Pilih Tiket <ArrowRight className="h-3 w-3" />
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled
                              className="h-8 text-xs opacity-50"
                            >
                              {hasActiveQuotation
                                ? "Penawaran Aktif"
                                : "Tidak Tersedia"}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setTicketSelectorOpen(false)}>
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
