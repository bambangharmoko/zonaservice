import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import {
  buildServiceWhatsAppMessage,
  buildWhatsAppSendUrls,
  formatDeviceUnitName,
} from "@/lib/whatsapp";
import { OrderStockSearchModal } from "@/components/orders/OrderStockSearchModal";

describe("WhatsApp Formatting, Double-Encoding Fix & Status Templates", () => {
  it("deduplicates identical or prefix-matching device brand & model names", () => {
    expect(formatDeviceUnitName("Asus", "Asus")).toBe("Asus");
    expect(formatDeviceUnitName("Asus", "Asus ROG Strix G15")).toBe("Asus ROG Strix G15");
    expect(formatDeviceUnitName("Lenovo", "ThinkPad X1 Carbon")).toBe("Lenovo ThinkPad X1 Carbon");
    expect(formatDeviceUnitName("", "", "Printer Epson")).toBe("Printer Epson");
    expect(formatDeviceUnitName(null, null, null)).toBe("-");
  });

  it("encodes message text exactly once (no raw %20 or %0A after URL decode) and guards callers", () => {
    const rawMsg = buildServiceWhatsAppMessage(
      {
        ticket_number: "G26001",
        customer_name: "Bambang Harmoko",
        status: "Diterima",
        created_at: "2026-12-20T01:00:00Z",
        service_type: "Non Garansi",
        device_brand: "Asus",
        device_model: "Asus",
        unit_condition: "No Display",
        unit_accessories: "Unit + Charger",
      },
      { origin: "https://zonaservice.vercel.app" }
    );

    const { webFallbackUrl, nativeAppUrl } = buildWhatsAppSendUrls("085117081297", rawMsg);
    expect(nativeAppUrl.startsWith("whatsapp://send?phone=6285117081297&text=")).toBe(true);
    const decodedFromWeb = new URL(webFallbackUrl).searchParams.get("text")!;
    expect(decodedFromWeb).toBe(rawMsg);
    expect(decodedFromWeb).not.toContain("%20");
    expect(decodedFromWeb).not.toContain("%0A");
    expect(decodedFromWeb).toContain("💻 *Unit:* Asus\n");
    expect(decodedFromWeb).not.toContain("Asus Asus");

    // Ensure Orders.tsx and useOrderDetail.ts no longer double-encode sendWhatsApp messages
    const ordersSrc = fs.readFileSync(path.resolve(process.cwd(), "src/pages/Orders.tsx"), "utf8");
    const hookSrc = fs.readFileSync(path.resolve(process.cwd(), "src/hooks/useOrderDetail.ts"), "utf8");
    const sendOrdersBlock = ordersSrc.slice(
      ordersSrc.indexOf("const sendWhatsApp"),
      ordersSrc.indexOf("const toggleSelect")
    );
    const sendDetailBlock = hookSrc.slice(
      hookSrc.indexOf("const sendWhatsApp"),
      hookSrc.indexOf("const openNotepad")
    );
    expect(sendOrdersBlock).not.toContain("encodeURIComponent");
    expect(sendDetailBlock).not.toContain("encodeURIComponent");
  });

  it("generates status-specific WhatsApp messages across all ticket lifecycle states", () => {
    const base = {
      ticket_number: "K26015",
      customer_name: "Budi Santoso",
      created_at: "2026-12-20T01:00:00Z",
      device_brand: "HP",
      device_model: "Pavilion 14",
    };

    expect(buildServiceWhatsAppMessage({ ...base, status: "Diterima" })).toContain(
      "rangkuman detail tiket penerimaan servis"
    );
    expect(buildServiceWhatsAppMessage({ ...base, status: "Diterima" })).toContain(
      "http://localhost:8080/track/K26015"
    );
    expect(buildServiceWhatsAppMessage({ ...base, status: "Diagnosa" })).toContain(
      "pemeriksaan / diagnosa"
    );

    const waitingMsg = buildServiceWhatsAppMessage(
      {
        ...base,
        status: "Menunggu Persetujuan Pelanggan",
        approval_token: "tok-123",
      },
      {
        origin: "https://zonaservice.vercel.app",
        ticketSpareparts: [
          { product_name: "LCD FHD 14", quantity: 1, selling_price: 850000, status: "pending" },
        ],
      }
    );
    expect(waitingMsg).toContain("Estimasi Total Biaya");
    expect(waitingMsg).toContain("850.000");
    expect(waitingMsg).toContain("LCD FHD 14 (1x)");
    expect(waitingMsg).toContain("?token=tok-123");

    expect(buildServiceWhatsAppMessage({ ...base, status: "Disetujui Pelanggan" })).toContain(
      "persetujuan perbaikan Anda telah kami terima"
    );
    expect(buildServiceWhatsAppMessage({ ...base, status: "Menunggu Sparepart" })).toContain(
      "Menunggu Sparepart"
    );
    expect(buildServiceWhatsAppMessage({ ...base, status: "Perbaikan" })).toContain(
      "proses perbaikan aktif"
    );
    expect(
      buildServiceWhatsAppMessage({ ...base, status: "Siap Diambil", final_cost: 600000 })
    ).toContain("siap diambil");
    expect(
      buildServiceWhatsAppMessage({
        ...base,
        status: "Close",
        warranty_duration: 30,
        warranty_unit: "hari",
      })
    ).toContain("30 hari");
    expect(
      buildServiceWhatsAppMessage({
        ...base,
        status: "Cancelled",
        cancellation_reason: "Biaya terlalu tinggi",
      })
    ).toContain("Biaya terlalu tinggi");
    expect(buildServiceWhatsAppMessage({ ...base, status: "Status Kustom" })).toContain(
      "Status Saat Ini:* Status Kustom"
    );
  });
});

describe("OrderStockSearchModal Responsive Layout", () => {
  it("renders sticky search bar and responsive stock list with wrapping for long names", () => {
    const mockDetail: any = {
      addPartModalOpen: true,
      setAddPartModalOpen: vi.fn(),
      newPartModalOpen: false,
      setNewPartModalOpen: vi.fn(),
      stockSearchQuery: "",
      setStockSearchQuery: vi.fn(),
      stockSearchInputRef: { current: null },
      filteredInventoryItems: [
        {
          id: "prd-1",
          name: "Motherboard Replacement Module Laptop Gaming Series Ultra Panjang Tanpa Potong",
          sku: "SP-MB-001",
          category: "Sparepart",
          selling_price: 2500000,
          stock: 3,
          is_service: false,
        },
      ],
      ticketSpareparts: [],
      addingPartLoading: false,
      handlePickStockProduct: vi.fn(),
      handleAddNewCreatedProductToTicket: vi.fn(),
    };

    render(<OrderStockSearchModal detail={mockDetail} />);
    expect(screen.getByPlaceholderText(/Ketik nama sparepart/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Motherboard Replacement Module Laptop Gaming Series Ultra Panjang/i)
    ).toHaveClass("break-words");
    expect(screen.getByText("Stok: 3")).toBeInTheDocument();
  });
});
