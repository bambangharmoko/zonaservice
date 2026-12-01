import { useState, useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import {
  financeService,
  FinanceProduct,
  FinanceInvoice,
  FinanceInvoiceItem,
  TicketSparepart,
} from "@/services/financeService";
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Printer,
  Receipt,
  RotateCcw,
  CheckCircle,
  XCircle,
  DollarSign,
  User,
  Phone,
  CreditCard,
  QrCode,
  Banknote,
  Package,
  Layers,
  History,
  AlertCircle,
  Wrench,
  X,
  Laptop,
  Check,
  Tag,
  Info,
  MessageCircle,
  FileDown,
  Image as ImageIcon,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { QRCodeSVG } from "qrcode.react";
import {
  generateReceiptPngBlob,
  generateReceiptA6PdfBlob,
  downloadBlob,
  formatWhatsAppReceiptText,
} from "@/utils/receiptGenerator";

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

function formatRupiahHelper(val: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val || 0);
}

// ─────────────────────────────────────────────────────────────
// OFFICIAL A6 RECEIPT DOCUMENT VIEW (105 mm x 148 mm)
// ─────────────────────────────────────────────────────────────
function ReceiptDocumentViewA6({ invoice }: { invoice: FinanceInvoice }) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const trackingUrl = invoice.ticket_number
    ? `${origin}/track/${invoice.ticket_number}`
    : "https://wa.me/6285183267911";

  return (
    <div className="font-mono text-black text-[9px] leading-snug w-full max-w-[360px] mx-auto p-1 bg-white select-text">
      {/* Kop Toko Resmi */}
      <div className="flex items-center justify-between pb-1.5 border-b border-dashed border-black gap-2">
        <div className="w-11 h-11 flex items-center justify-center shrink-0">
          <QRCodeSVG
            value="https://wa.me/6285183267911"
            size={42}
            bgColor="#ffffff"
            fgColor="#000000"
            level="M"
          />
        </div>
        <div className="text-center flex-1">
          <h1 className="font-extrabold text-[12px] tracking-wider uppercase leading-tight text-black">
            ZONA SERVICE
          </h1>
          <p className="text-[8px] font-semibold text-neutral-800">
            Spesialis Laptop, Komputer & Suku Cadang
          </p>
          <p className="text-[7.5px] text-neutral-600 mt-0.5 leading-tight">
            Jl. Karya Mukti II No 28 RT 26, Balikpapan
          </p>
          <p className="text-[7.5px] font-bold text-neutral-800">
            Telp / WA: 0851-8326-7911
          </p>
        </div>
        <div className="w-11 h-11 flex items-center justify-center shrink-0">
          <QRCodeSVG
            value={trackingUrl}
            size={42}
            bgColor="#ffffff"
            fgColor="#000000"
            level="M"
          />
        </div>
      </div>

      {/* Judul & Nomor Nota */}
      <div className="text-center py-1 border-b border-dashed border-black">
        <p className="font-bold uppercase text-[9.5px] tracking-wide">
          NOTA TRANSAKSI / STRUK PEMBAYARAN
        </p>
        <p className="font-bold text-[9.5px] mt-0.5">
          NO: {invoice.invoice_number}
        </p>
      </div>

      {/* Metadata Transaksi */}
      <div className="py-1 border-b border-dashed border-black text-[8.5px] space-y-0.5">
        <div className="flex justify-between">
          <span className="text-neutral-600">Tanggal:</span>
          <span className="font-semibold">
            {format(parseISO(invoice.date || invoice.created_at), "dd/MM/yyyy HH:mm")}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-neutral-600">Pelanggan:</span>
          <span className="font-bold text-black">{invoice.customer_name}</span>
        </div>
        {invoice.ticket_number && (
          <div className="flex justify-between font-bold">
            <span className="text-neutral-600">Ref. Tiket Servis:</span>
            <span>#{invoice.ticket_number}</span>
          </div>
        )}
        {invoice.device_info && (
          <div className="flex justify-between">
            <span className="text-neutral-600">Perangkat:</span>
            <span className="font-medium text-right max-w-[200px] truncate">{invoice.device_info}</span>
          </div>
        )}
        <div className="flex justify-between">
          <span className="text-neutral-600">Kasir / Admin:</span>
          <span>{invoice.author_name || "Finance"}</span>
        </div>
        {invoice.status === "void" && (
          <div className="p-0.5 text-center font-bold text-red-600 border border-red-600 mt-1">
            *** NOTA TELAH DIBATALKAN (VOID) ***
          </div>
        )}
      </div>

      {/* Rincian Item (Itemized List) */}
      <div className="py-1 border-b border-dashed border-black space-y-1">
        <div className="flex justify-between font-bold text-[8px] uppercase border-b border-neutral-300 pb-0.5">
          <span>Deskripsi Item</span>
          <span>Jumlah (Rp)</span>
        </div>
        {(invoice.items || []).map((item, idx) => (
          <div key={idx} className="space-y-0.5 text-[8.5px]">
            <div className="font-semibold flex justify-between">
              <span>{item.product_name}</span>
              {item.is_from_ticket && (
                <span className="text-[7.5px] font-normal italic">[Sparepart Servis]</span>
              )}
            </div>
            <div className="flex justify-between text-neutral-600 text-[8px]">
              <span>
                {item.quantity} x {formatRupiahHelper(item.selling_price)}
              </span>
              <span className="font-semibold text-black">{formatRupiahHelper(item.subtotal)}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Perhitungan Pembayaran */}
      <div className="py-1 border-b border-dashed border-black text-[8.5px] space-y-0.5">
        <div className="flex justify-between text-neutral-600">
          <span>Subtotal:</span>
          <span>{formatRupiahHelper(invoice.subtotal)}</span>
        </div>
        {invoice.total_discount > 0 && (
          <div className="flex justify-between text-neutral-800">
            <span>Diskon:</span>
            <span>-{formatRupiahHelper(invoice.total_discount)}</span>
          </div>
        )}
        <div className="flex justify-between font-extrabold text-[10px] pt-0.5 border-t border-neutral-300 text-black">
          <span>TOTAL AKHIR:</span>
          <span>{formatRupiahHelper(invoice.grand_total)}</span>
        </div>
        <div className="flex justify-between text-neutral-600 pt-0.5">
          <span>Bayar ({invoice.payment_method}):</span>
          <span>{formatRupiahHelper(invoice.amount_paid)}</span>
        </div>
        {invoice.change_amount > 0 && (
          <div className="flex justify-between text-neutral-600">
            <span>Kembalian:</span>
            <span className="font-semibold">{formatRupiahHelper(invoice.change_amount)}</span>
          </div>
        )}
      </div>

      {/* Masa Garansi Servis */}
      <div className="py-1 border-b border-dashed border-black text-[8px] space-y-0.5 bg-neutral-50 px-1">
        <div className="flex justify-between font-bold">
          <span>Masa Garansi Servis:</span>
          <span>
            {invoice.warranty_duration && invoice.warranty_duration > 0
              ? `${invoice.warranty_duration} Hari Kalender`
              : "Tanpa Garansi"}
          </span>
        </div>
        {invoice.warranty_duration && invoice.warranty_duration > 0 && invoice.warranty_end_date && (
          <div className="flex justify-between text-neutral-700">
            <span>Berlaku Hingga:</span>
            <span className="font-semibold">
              {format(parseISO(invoice.warranty_end_date), "dd MMMM yyyy", { locale: idLocale })}
            </span>
          </div>
        )}
        {invoice.warranty_notes && (
          <p className="text-[7.5px] text-neutral-600 italic mt-0.5">
            Ketentuan: {invoice.warranty_notes}
          </p>
        )}
      </div>

      {/* Syarat & Ketentuan Singkat Toko */}
      <div className="py-1 border-b border-dashed border-black text-[7.5px] text-neutral-600 leading-tight space-y-0.5">
        <p className="font-semibold text-black">Ketentuan Transaksi & Garansi:</p>
        <p>1. Simpan nota struk ini sebagai bukti sah klaim garansi servis.</p>
        <p>2. Garansi tidak berlaku bila segel rusak, human error, atau cairan.</p>
        <p>3. Barang retail yang dibeli tidak dapat ditukar kecuali bergaransi.</p>
      </div>

      {/* Footer & Tanda Tangan */}
      <div className="pt-1.5 text-center text-[7.5px] text-neutral-600 space-y-1">
        <p className="font-semibold text-black text-[8px]">
          Terima kasih atas kunjungan & kepercayaan Anda!
        </p>
        <p>Scan QR code di atas untuk cek garansi/tiket atau hubungi WhatsApp.</p>
        <div className="flex justify-between pt-2 px-3 text-center text-[7.5px]">
          <div>
            <p className="pb-5">Pelanggan,</p>
            <p className="font-semibold">( {invoice.customer_name} )</p>
          </div>
          <div>
            <p className="pb-5">Hormat Kami,</p>
            <p className="font-semibold">( Zona Service )</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function FinancePOS() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryInvoiceId = searchParams.get("invoiceId");
  const [activeTab, setActiveTab] = useState<"pos" | "history">("pos");
  const [products, setProducts] = useState<FinanceProduct[]>([]);
  const [invoices, setInvoices] = useState<FinanceInvoice[]>([]);
  const [searchProduct, setSearchProduct] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Semua");
  const [cart, setCart] = useState<CartItem[]>([]);

  // Service Ticket Integration State
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null);
  const [selectedTicketWarranty, setSelectedTicketWarranty] = useState<{ duration: number; notes: string }>({ duration: 0, notes: "" });
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [unbilledTickets, setUnbilledTickets] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [ticketSearch, setTicketSearch] = useState("");

  // Checkout states
  const [customerName, setCustomerName] = useState("Umum");
  const [customerPhone, setCustomerPhone] = useState("");
  const [discountType, setDiscountType] = useState<"fixed" | "percent">("fixed");
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<"Tunai" | "Transfer" | "QRIS">("Tunai");
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Dialog states
  const [printedInvoice, setPrintedInvoice] = useState<FinanceInvoice | null>(null);
  const [exportingType, setExportingType] = useState<"pdf" | "photo" | "whatsapp" | null>(null);
  const [selectedInvoice, setSelectedInvoice] = useState<FinanceInvoice | null>(null);
  const [voidTarget, setVoidTarget] = useState<FinanceInvoice | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidLoading, setVoidLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState("");

  const printAreaRef = useRef<HTMLDivElement>(null);

  const loadData = async () => {
    try {
      const [prodData, invData] = await Promise.all([
        financeService.getProducts(),
        financeService.getInvoices(),
      ]);
      setProducts(prodData);
      setInvoices(invData);
    } catch (err) {
      console.error("Failed to load POS data:", err);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Auto-open receipt preview when navigated from Unified Search (?invoiceId=...)
  useEffect(() => {
    if (!queryInvoiceId || invoices.length === 0) return;
    const match = invoices.find(
      (inv) => inv.id === queryInvoiceId || inv.invoice_number === queryInvoiceId
    );
    if (match) {
      setActiveTab("history");
      setPrintedInvoice(match);
      const next = new URLSearchParams(searchParams);
      next.delete("invoiceId");
      setSearchParams(next, { replace: true });
    }
  }, [queryInvoiceId, invoices]);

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

  // Select a service ticket to bill
  const handleSelectTicket = (order: any) => {
    setSelectedTicket(order);
    setTicketModalOpen(false);

    // Auto-fill customer info
    if (order.customer_name) setCustomerName(order.customer_name);
    if (order.customer_phone) setCustomerPhone(order.customer_phone);

    const checks = (order.unit_checks || {}) as Record<string, any>;
    const parts = (checks._used_spareparts || []) as TicketSparepart[];
    const techActionNote = checks._technician_action_note || "";
    const techLaborCost = Number(checks._service_labor_cost ?? order.estimated_cost ?? order.final_cost ?? 0);
    const deviceName = [order.device_type, order.device_brand, order.device_model]
      .filter(Boolean)
      .join(" ");

    // Simpan masa garansi tiket yang ditentukan teknisi
    const dur = typeof order.warranty_duration === "number"
      ? order.warranty_duration
      : Number(checks._warranty_duration ?? 0);
    const wNotes = order.warranty_notes || checks._warranty_notes || "";
    setSelectedTicketWarranty({ duration: dur, notes: wNotes });

    const newTicketItems: CartItem[] = [];

    // 1. Service Labor item (HPP = Rp 0, selling price editable)
    const laborTitle = techActionNote
      ? `Jasa Servis: ${techActionNote}`
      : `Jasa Servis - Tiket #${order.ticket_number}${deviceName ? ` (${deviceName})` : ""}`;

    newTicketItems.push({
      id: `labor-${order.id}`,
      product_name: laborTitle,
      purchase_price: 0, // PRD: Jasa murni HPP = Rp 0
      selling_price: techLaborCost > 0 ? techLaborCost : 0,
      quantity: 1,
      is_service_labor: true,
    });

    // 2. Spareparts recorded by technician (is_from_ticket: true)
    parts.forEach((p) => {
      newTicketItems.push({
        id: `part-${p.id}`,
        product_id: p.product_id,
        product_name: p.product_name,
        sku: p.sku,
        purchase_price: p.purchase_price,
        selling_price: p.selling_price,
        quantity: p.quantity,
        is_from_ticket: true,
      });
    });

    // Keep retail items if already present in cart
    const existingRetailItems = cart.filter((item) => !item.is_service_labor && !item.is_from_ticket);
    setCart([...newTicketItems, ...existingRetailItems]);

    toast.success(`Tiket #${order.ticket_number} berhasil dimuat ke kasir!`);
  };

  // Detach selected ticket
  const handleDetachTicket = () => {
    setSelectedTicket(null);
    setSelectedTicketWarranty({ duration: 0, notes: "" });
    setCart(cart.filter((item) => !item.is_service_labor && !item.is_from_ticket));
    toast.info("Tiket servis dilepas dari kasir");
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
    setCustomerName("Umum");
    setCustomerPhone("");
    setDiscountValue(0);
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

  const grandTotal = Math.max(0, subtotal - discountAmount);
  const changeAmount = paymentMethod === "Tunai" ? Math.max(0, amountPaid - grandTotal) : 0;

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
        : null;

      const newInvoice = await financeService.createInvoice({
        customer_name: customerName,
        customer_phone: customerPhone,
        ticket_id: selectedTicket ? selectedTicket.id : null,
        ticket_number: selectedTicket ? selectedTicket.ticket_number : null,
        device_info: deviceName,
        warranty_duration: selectedTicket ? selectedTicketWarranty.duration : null,
        warranty_notes: selectedTicket ? selectedTicketWarranty.notes : null,
        items: cart.map((item) => ({
          product_id: item.product_id || null,
          product_name: item.product_name,
          purchase_price: item.purchase_price,
          selling_price: item.selling_price,
          quantity: item.quantity,
          is_from_ticket: !!item.is_from_ticket,
        })),
        discount_type: discountType,
        discount_value: discountValue,
        payment_method: paymentMethod,
        amount_paid: paymentMethod === "Tunai" ? amountPaid : grandTotal,
        notes: notes || (selectedTicket ? `Tiket Servis #${selectedTicket.ticket_number}` : undefined),
      });

      toast.success(`Nota ${newInvoice.invoice_number} berhasil dibuat!`);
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

  // Handle Void
  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    setVoidLoading(true);
    try {
      await financeService.voidInvoice(voidTarget.id, voidReason);
      toast.success(`Nota ${voidTarget.invoice_number} berhasil dibatalkan. Stok barang telah dikembalikan!`);
      setVoidTarget(null);
      setVoidReason("");
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Gagal membatalkan nota");
    } finally {
      setVoidLoading(false);
    }
  };

  // Print A6 Receipt using isolated hidden iframe (guarantees A6 paper size & avoids modal traps)
  const handlePrint = (targetInvoice?: FinanceInvoice) => {
    const inv = targetInvoice || printedInvoice;
    if (!inv) return;

    const safeTitle = `Nota-${sanitizeFilename(inv.invoice_number)}`;
    const prevTitle = document.title;
    document.title = safeTitle;

    const printNode = document.getElementById("printable-receipt-a6");
    if (!printNode) {
      window.print();
      document.title = prevTitle;
      return;
    }

    const iframe = document.createElement("iframe");
    iframe.id = "receipt-print-frame";
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.visibility = "hidden";
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      window.print();
      document.title = prevTitle;
      return;
    }

    let styles = "";
    document.querySelectorAll('link[rel="stylesheet"], style').forEach((el) => {
      styles += el.outerHTML;
    });

    doc.open();
    doc.write(`
      <!DOCTYPE html>
      <html lang="id">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>${safeTitle}</title>
          ${styles}
          <style>
            @page {
              size: 105mm 148mm;
              margin: 4mm 5mm 4mm 5mm;
            }
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              background-color: #ffffff !important;
              color: #000000 !important;
              font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            * {
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
              box-sizing: border-box;
            }
            #receipt-a6-sheet {
              width: 100% !important;
              max-width: 95mm !important;
              margin: 0 auto !important;
              padding: 0 !important;
              background: #ffffff !important;
              color: #000000 !important;
              font-size: 9px !important;
              line-height: 1.35 !important;
            }
            #receipt-a6-sheet > div {
              box-shadow: none !important;
              border: none !important;
              padding: 0 !important;
              margin: 0 !important;
              min-height: 0 !important;
              max-width: 100% !important;
            }
          </style>
        </head>
        <body>
          <div id="receipt-a6-sheet">
            ${printNode.innerHTML}
          </div>
        </body>
      </html>
    `);
    doc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.error("Print iframe failed, fallback to window.print():", err);
        window.print();
      } finally {
        setTimeout(() => {
          document.title = prevTitle;
          try {
            document.body.removeChild(iframe);
          } catch {}
        }, 1500);
      }
    }, 250);
  };

  const sanitizeFilename = (val: string) =>
    (val || "").replace(/[\\/:*?"<>|]/g, "-");

  // Direct download A6 PDF (105mm x 148mm)
  const handleDownloadA6Pdf = async (targetInvoice?: FinanceInvoice) => {
    const inv = targetInvoice || printedInvoice;
    if (!inv) return;
    setExportingType("pdf");
    try {
      const pdfBlob = await generateReceiptA6PdfBlob(inv, printAreaRef.current);
      downloadBlob(pdfBlob, `Nota-${sanitizeFilename(inv.invoice_number)}-A6.pdf`);
      toast.success("PDF Nota ukuran A6 (105×148mm) berhasil diunduh!");
    } catch (err) {
      console.error("Failed to generate A6 PDF:", err);
      toast.error("Gagal membuat PDF ukuran A6. Silakan coba lagi.");
    } finally {
      setExportingType(null);
    }
  };

  // Direct download PNG Receipt Photo
  const handleDownloadReceiptPhoto = async (targetInvoice?: FinanceInvoice) => {
    const inv = targetInvoice || printedInvoice;
    if (!inv) return;
    setExportingType("photo");
    try {
      const pngBlob = await generateReceiptPngBlob(inv, printAreaRef.current);
      downloadBlob(pngBlob, `Struk-${sanitizeFilename(inv.invoice_number)}.png`);
      toast.success("Foto struk berhasil diunduh!");
    } catch (err) {
      console.error("Failed to generate receipt photo:", err);
      toast.error("Gagal membuat gambar struk.");
    } finally {
      setExportingType(null);
    }
  };

  // WhatsApp receipt share WITH receipt photo attachment (Web Share API on mobile + download/clipboard fallback on desktop)
  const sendInvoiceWhatsApp = async (inv: FinanceInvoice) => {
    setExportingType("whatsapp");
    try {
      const pngBlob = await generateReceiptPngBlob(inv, printAreaRef.current);
      const waText = formatWhatsAppReceiptText(inv);
      const fileName = `Struk-${sanitizeFilename(inv.invoice_number)}.png`;
      const receiptFile = new File([pngBlob], fileName, { type: "image/png" });

      const cleanPhone = (inv.customer_phone || "").replace(/\D/g, "");
      const formattedPhone = cleanPhone.startsWith("0")
        ? `62${cleanPhone.slice(1)}`
        : cleanPhone;

      // Mobile / Supported Web Share API with file attachment
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [receiptFile] })
      ) {
        // Copy text to clipboard as backup in case target app drops text when receiving image
        try {
          await navigator.clipboard?.writeText(waText);
        } catch {}

        try {
          await navigator.share({
            files: [receiptFile],
            title: `Struk Nota ${inv.invoice_number}`,
            text: waText,
          });
          toast.success("Foto struk & detail transaksi siap dikirim via WhatsApp!");
          return;
        } catch (shareErr: any) {
          if (shareErr?.name === "AbortError") {
            return; // User cancelled share sheet
          }
          console.warn("Web Share failed, falling back to download + wa.me:", shareErr);
        }
      }

      // Desktop / Fallback flow: download image, copy image to clipboard (for Ctrl+V), and open wa.me
      downloadBlob(pngBlob, fileName);

      let copiedImage = false;
      try {
        if (navigator.clipboard && typeof ClipboardItem !== "undefined") {
          await navigator.clipboard.write([
            new ClipboardItem({ "image/png": pngBlob }),
          ]);
          copiedImage = true;
        }
      } catch {}

      const encodedMsg = encodeURIComponent(waText);
      const waUrl = formattedPhone
        ? `https://wa.me/${formattedPhone}?text=${encodedMsg}`
        : `https://wa.me/?text=${encodedMsg}`;

      window.open(waUrl, "_blank");

      toast.success(
        copiedImage
          ? "Foto struk diunduh & disalin ke clipboard! Tekan Ctrl+V (atau lampirkan file) di chat WhatsApp."
          : "Foto struk otomatis diunduh! Silakan lampirkan foto struk tersebut ke chat WhatsApp pelanggan."
      );
    } catch (err) {
      console.error("Failed to share receipt via WhatsApp:", err);
      toast.error("Gagal menyiapkan foto struk untuk WhatsApp.");
    } finally {
      setExportingType(null);
    }
  };

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(val || 0);
  };

  // Filter history
  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      const matchSearch =
        inv.invoice_number.toLowerCase().includes(historySearch.toLowerCase()) ||
        inv.customer_name.toLowerCase().includes(historySearch.toLowerCase()) ||
        (inv.ticket_number && inv.ticket_number.toLowerCase().includes(historySearch.toLowerCase()));
      return matchSearch;
    });
  }, [invoices, historySearch]);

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
        {/* Printable Receipt (Only visible when printing with browser Ctrl+P) */}
        {printedInvoice && (
          <>
            <style type="text/css" media="print">
              {`@page { size: 105mm 148mm; margin: 4mm 5mm; }`}
            </style>
            <div className="hidden print:block text-black bg-white w-full p-0 m-0">
              <ReceiptDocumentViewA6 invoice={printedInvoice} />
            </div>
          </>
        )}
        {/* Top Header & Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Kasir & Buat Nota</h1>
            <p className="text-sm text-muted-foreground">
              Antarmuka transaksi kasir cepat (Point of Sale) & penarikan nota tiket servis
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Quick Action: Ambil dari Tiket Servis */}
            <Button
              onClick={handleOpenTicketModal}
              className="bg-purple-600 hover:bg-purple-700 text-white text-xs h-9 gap-1.5 shadow-sm font-semibold"
            >
              <Wrench className="h-4 w-4" />
              <span>Pilih dari Tiket Servis</span>
            </Button>

            <div className="flex items-center p-1 bg-muted rounded-lg border border-border text-xs font-medium">
              <button
                onClick={() => setActiveTab("pos")}
                className={`px-3 py-1.5 rounded-md transition-all flex items-center gap-1.5 ${
                  activeTab === "pos"
                    ? "bg-emerald-600 text-white shadow-sm font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Receipt className="h-4 w-4" />
                <span>Kasir (POS)</span>
              </button>
              <button
                onClick={() => setActiveTab("history")}
                className={`px-3 py-1.5 rounded-md transition-all flex items-center gap-1.5 ${
                  activeTab === "history"
                    ? "bg-emerald-600 text-white shadow-sm font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <History className="h-4 w-4" />
                <span>Riwayat Nota ({invoices.length})</span>
              </button>
            </div>
          </div>
        </div>

        {/* TAB 1: KASIR / POS */}
        {activeTab === "pos" && (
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
                      className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border ${
                        selectedCategory === cat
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
                      className={`relative p-3 rounded-xl border transition-all text-left flex flex-col justify-between ${
                        isOutOfStock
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
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              prod.stock <= prod.min_stock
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
                <CardHeader className="p-4 pb-2 border-b border-border/60 flex flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Receipt className="h-4 w-4 text-emerald-400" />
                    <CardTitle className="text-base font-bold">Keranjang Nota</CardTitle>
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
                </CardHeader>

                <CardContent className="p-4 space-y-3.5">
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
                    <div className="py-8 text-center text-muted-foreground border border-dashed rounded-lg space-y-2">
                      <Package className="h-8 w-8 mx-auto opacity-40" />
                      <p className="text-xs">
                        Klik barang di sebelah kiri untuk penjualan retail, atau tarik data dari tiket servis
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleOpenTicketModal}
                        className="text-xs gap-1.5 text-purple-400 border-purple-500/30 hover:bg-purple-500/10"
                      >
                        <Wrench className="h-3.5 w-3.5" />
                        <span>Pilih Tiket Servis</span>
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {cart.map((item) => (
                        <div
                          key={item.id}
                          className={`p-2.5 rounded-lg border text-xs space-y-1.5 transition-all ${
                            item.is_service_labor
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

                  {/* Customer Information Form */}
                  <div className="space-y-2 pt-2 border-t border-border/60">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1 mb-1">
                          <User className="h-3 w-3" /> Pelanggan
                        </label>
                        <Input
                          placeholder="Nama Pelanggan (Umum)"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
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
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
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
                            className={`px-2 py-0.5 rounded ${
                              discountType === "fixed" ? "bg-background font-bold shadow-sm" : "text-muted-foreground"
                            }`}
                          >
                            Rp
                          </button>
                          <button
                            type="button"
                            onClick={() => setDiscountType("percent")}
                            className={`px-2 py-0.5 rounded ${
                              discountType === "percent" ? "bg-background font-bold shadow-sm" : "text-muted-foreground"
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
                          className={`py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 border transition-all ${
                            paymentMethod === "Tunai"
                              ? "bg-emerald-600/15 border-emerald-500 text-emerald-400 font-bold"
                              : "border-border text-muted-foreground hover:bg-muted"
                          }`}
                        >
                          <Banknote className="h-3.5 w-3.5" /> Tunai
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentMethod("Transfer")}
                          className={`py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 border transition-all ${
                            paymentMethod === "Transfer"
                              ? "bg-emerald-600/15 border-emerald-500 text-emerald-400 font-bold"
                              : "border-border text-muted-foreground hover:bg-muted"
                          }`}
                        >
                          <CreditCard className="h-3.5 w-3.5" /> Transfer
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentMethod("QRIS")}
                          className={`py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 border transition-all ${
                            paymentMethod === "QRIS"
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
                            className={`font-bold ${
                              amountPaid >= grandTotal ? "text-emerald-400" : "text-rose-400"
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
                    <div className="flex justify-between items-center gap-2 text-sm sm:text-base font-extrabold pt-2 border-t text-foreground min-w-0">
                      <span>Grand Total</span>
                      <span className="text-emerald-400 font-mono truncate" title={formatRupiah(grandTotal)}>{formatRupiah(grandTotal)}</span>
                    </div>
                  </div>

                  {/* Submit Button */}
                  <Button
                    onClick={handleCheckout}
                    disabled={cart.length === 0 || submitting || (paymentMethod === "Tunai" && amountPaid < grandTotal)}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-11 text-sm shadow-md transition-all gap-2"
                  >
                    <CheckCircle className="h-4 w-4" />
                    <span>{submitting ? "Memproses Transaksi..." : "Selesaikan & Cetak Nota"}</span>
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* TAB 2: RIWAYAT NOTA & VOID */}
        {activeTab === "history" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3 justify-between items-start sm:items-center">
              <div className="relative w-full sm:w-80">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cari no. nota, pelanggan, atau tiket..."
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  className="pl-9 h-9"
                />
              </div>
            </div>

            <Card className="border-border/60">
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-muted/60 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border">
                      <tr>
                        <th className="py-3 px-4">Nomor Nota</th>
                        <th className="py-3 px-4">Tanggal & Waktu</th>
                        <th className="py-3 px-4">Pelanggan & Unit</th>
                        <th className="py-3 px-4">Metode</th>
                        <th className="py-3 px-4 text-right">Total</th>
                        <th className="py-3 px-4 text-center">Status</th>
                        <th className="py-3 px-4 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {filteredInvoices.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-muted-foreground">
                            Belum ada riwayat nota transaksi
                          </td>
                        </tr>
                      ) : (
                        filteredInvoices.map((inv) => (
                          <tr key={inv.id} className="hover:bg-muted/20 transition-colors">
                            <td className="py-3 px-4">
                              <p className="font-mono font-bold text-emerald-400">
                                {inv.invoice_number}
                              </p>
                              {inv.ticket_number ? (
                                <Badge variant="outline" className="text-[9px] px-1 py-0 border-purple-500/40 text-purple-400 bg-purple-500/10 mt-0.5">
                                  Tiket #{inv.ticket_number}
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[9px] px-1 py-0 text-muted-foreground border-border mt-0.5">
                                  Retail
                                </Badge>
                              )}
                            </td>
                            <td className="py-3 px-4 text-muted-foreground">
                              {format(parseISO(inv.date || inv.created_at), "dd MMM yyyy, HH:mm", {
                                locale: idLocale,
                              })}
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-medium text-foreground">{inv.customer_name}</p>
                              {inv.device_info && (
                                <p className="text-[10px] text-muted-foreground truncate">{inv.device_info}</p>
                              )}
                              {inv.customer_phone && !inv.device_info && (
                                <p className="text-[10px] text-muted-foreground">{inv.customer_phone}</p>
                              )}
                            </td>
                            <td className="py-3 px-4 font-medium">{inv.payment_method}</td>
                            <td className="py-3 px-4 text-right font-bold text-foreground">
                              {formatRupiah(inv.grand_total)}
                            </td>
                            <td className="py-3 px-4 text-center">
                              {inv.status === "paid" ? (
                                <Badge className="bg-emerald-600/20 text-emerald-400 border-emerald-500/30 text-[10px]">
                                  Lunas
                                </Badge>
                              ) : (
                                <Badge className="bg-rose-500/20 text-rose-400 border-rose-500/30 text-[10px]" title={inv.void_reason || ""}>
                                  Dibatalkan (Void)
                                </Badge>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setPrintedInvoice(inv)}
                                  className="h-7 px-2 text-xs gap-1"
                                  title="Lihat Struk, Simpan PDF A6 & Kirim WhatsApp"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                  <span>Struk / PDF</span>
                                </Button>
                                {inv.status === "paid" && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setVoidTarget(inv)}
                                    className="h-7 px-2 text-xs gap-1 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border-rose-500/30"
                                    title="Batalkan Nota & Kembalikan Stok"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    <span>Void</span>
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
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
                    const parts = (checks._used_spareparts || []) as TicketSparepart[];
                    const techActionNote = checks._technician_action_note || "";
                    const laborCost = Number(checks._service_labor_cost ?? ticket.estimated_cost ?? ticket.final_cost ?? 0);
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
                          {(techActionNote || parts.length > 0 || laborCost > 0 || ticket.warranty_duration || checks._warranty_duration) && (
                            <div className="pt-1.5 flex items-center gap-2 flex-wrap text-[11px]">
                              {techActionNote && (
                                <span className="bg-muted px-2 py-0.5 rounded text-foreground font-medium">
                                  Tindakan: {techActionNote}
                                </span>
                              )}
                              {parts.length > 0 && (
                                <Badge variant="outline" className="text-[10px] border-cyan-500/40 text-cyan-300 bg-cyan-500/10">
                                  {parts.length} Sparepart Terpasang
                                </Badge>
                              )}
                              {laborCost > 0 && (
                                <span className="text-emerald-400 font-bold">
                                  Estimasi Jasa: {formatRupiah(laborCost)}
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

        {/* DIALOG: CETAK STRUK / NOTA FORMAT A6 */}
        <Dialog open={!!printedInvoice} onOpenChange={(open) => !open && setPrintedInvoice(null)}>
          <DialogContent className="w-[96vw] max-w-lg max-h-[92vh] flex flex-col p-0 overflow-hidden bg-background">
            <DialogHeader className="p-3.5 sm:p-4 pr-10 border-b bg-muted/20">
              <DialogTitle className="flex items-center gap-2 text-base font-bold">
                <Printer className="h-5 w-5 text-emerald-500 shrink-0" />
                <span>Struk Nota Transaksi</span>
              </DialogTitle>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <Badge variant="outline" className="text-[10px] bg-emerald-500/10 text-emerald-500 border-emerald-500/30">
                  Kertas A6 (105 × 148 mm)
                </Badge>
                <span className="text-xs font-mono text-muted-foreground font-semibold">
                  {printedInvoice?.invoice_number}
                </span>
              </div>
            </DialogHeader>

            {/* Quick Info Banner */}
            <div className="px-3.5 py-2 bg-blue-500/10 border-b border-blue-500/20 text-[11px] text-blue-600 dark:text-blue-300 flex items-start gap-2">
              <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                Gunakan <strong>Simpan PDF (A6)</strong> untuk langsung unduh file PDF ukuran A6 tanpa setting kertas browser, atau <strong>WA + Foto</strong> untuk kirim struk gambar ke pelanggan.
              </span>
            </div>

            {/* A6 Paper Canvas Preview Container */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-muted/30 flex justify-center">
              {printedInvoice && (
                <div
                  id="printable-receipt-a6"
                  ref={printAreaRef}
                  className="bg-white text-black w-full max-w-[360px] shadow-md rounded border border-neutral-300 p-3.5 sm:p-4 font-mono text-xs h-fit"
                >
                  <ReceiptDocumentViewA6 invoice={printedInvoice} />
                </div>
              )}
            </div>

            <DialogFooter className="p-3 border-t bg-muted/20 flex-col gap-2 sm:gap-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={exportingType !== null}
                  onClick={() => handleDownloadA6Pdf()}
                  className="h-9 text-xs gap-1.5 border-blue-500/40 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10"
                  title="Langsung unduh file PDF ukuran A6 (105 x 148 mm)"
                >
                  {exportingType === "pdf" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  ) : (
                    <FileDown className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="truncate">Simpan PDF A6</span>
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  disabled={exportingType !== null}
                  onClick={() => handleDownloadReceiptPhoto()}
                  className="h-9 text-xs gap-1.5 border-purple-500/40 text-purple-600 dark:text-purple-400 hover:bg-purple-500/10"
                  title="Unduh Foto / Gambar Struk (PNG)"
                >
                  {exportingType === "photo" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  ) : (
                    <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="truncate">Foto Struk</span>
                </Button>

                <Button
                  size="sm"
                  disabled={exportingType !== null}
                  onClick={() => printedInvoice && sendInvoiceWhatsApp(printedInvoice)}
                  className="h-9 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                  title="Bagikan Foto Struk + Rincian via WhatsApp"
                >
                  {exportingType === "whatsapp" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  ) : (
                    <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="truncate">WA + Foto</span>
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  disabled={exportingType !== null}
                  onClick={() => handlePrint()}
                  className="h-9 text-xs gap-1.5 font-semibold"
                  title="Cetak lewat printer / dialog browser (Ukuran A6)"
                >
                  <Printer className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Cetak A6</span>
                </Button>
              </div>

              <Button
                variant="ghost"
                size="sm"
                className="w-full h-8 text-xs text-muted-foreground"
                onClick={() => setPrintedInvoice(null)}
              >
                Tutup
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* DIALOG: KONFIRMASI VOID (BATALKAN NOTA) */}
        <AlertDialog open={!!voidTarget} onOpenChange={(open) => !open && setVoidTarget(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="text-rose-400 flex items-center gap-2">
                <AlertCircle className="h-5 w-5" />
                Batalkan Nota (Void)
              </AlertDialogTitle>
              <AlertDialogDescription className="space-y-2 pt-2">
                <p>
                  Anda akan membatalkan nota <strong>{voidTarget?.invoice_number}</strong> senilai{" "}
                  <strong>{formatRupiah(voidTarget?.grand_total || 0)}</strong>.
                </p>
                <p className="text-xs text-muted-foreground">
                  ⚠️ <strong>Efek Pembatalan:</strong> Nota tidak akan dihapus permanen agar nomor urut
                  tetap rapi, status nota diubah menjadi <em>Void</em>, dikeluarkan dari perhitungan omzet & laba, dan{" "}
                  <strong>stok barang retail dalam nota ini akan otomatis dikembalikan ke inventaris</strong>. Jika nota ini berasal dari tiket servis, status penagihan tiket akan dikembalikan agar dapat diproses ulang.
                </p>
                <div className="pt-2">
                  <label className="text-xs font-medium text-foreground block mb-1">
                    Alasan Pembatalan:
                  </label>
                  <Input
                    placeholder="Contoh: Pelanggan salah pilih barang / salah input kasir"
                    value={voidReason}
                    onChange={(e) => setVoidReason(e.target.value)}
                    className="text-xs"
                  />
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={voidLoading}>Batal</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleConfirmVoid}
                disabled={voidLoading}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {voidLoading ? "Memproses..." : "Ya, Batalkan Nota"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </DashboardLayout>
  );
}
