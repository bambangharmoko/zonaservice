import { describe, it, expect } from "vitest";
import {
  getTicketPendingQuotation,
  parseQuotationLockError,
} from "@/services/finance/shared";
import { canRoleOverrideTicketStatusDropdown } from "@/lib/ticketRules";
import type { FinanceQuotation } from "@/services/finance/shared";

const makeQuotation = (overrides: Partial<FinanceQuotation> = {}): FinanceQuotation => ({
  id: "q-1",
  quotation_number: "ZS/OFF-SVC/14122026/0001",
  quotation_type: "service",
  ticket_id: "t-1",
  ticket_number: "K26001",
  date: "2026-12-14",
  valid_until: "2099-12-31",
  customer_name: "Budi",
  customer_phone: "081234567890",
  items: [],
  device_info: "Asus ROG",
  subtotal: 500000,
  discount_type: "fixed",
  discount_value: 0,
  total_discount: 0,
  grand_total: 500000,
  status: "sent",
  created_at: "2026-12-14T00:00:00Z",
  updated_at: "2026-12-14T00:00:00Z",
  ...overrides,
});

describe("Quotation Lock & Owner Status Override Rules", () => {
  it("locks ticket status transitions when a quotation is active ('sent' or 'draft')", () => {
    const lock = getTicketPendingQuotation(
      { unit_checks: {} },
      [makeQuotation({ status: "sent" })]
    );
    expect(lock).not.toBeNull();
    expect(lock?.quotation_number).toBe("ZS/OFF-SVC/14122026/0001");

    // Even Owner dropdown override must remain locked during pending quotation
    expect(
      canRoleOverrideTicketStatusDropdown({
        isOwner: true,
        ticketStatus: "Menunggu Persetujuan Pelanggan",
        hasActivePendingQuotation: Boolean(lock),
      })
    ).toBe(false);
  });

  it("releases ticket lock once quotation is approved or rejected", () => {
    expect(
      getTicketPendingQuotation(
        { unit_checks: {} },
        [makeQuotation({ status: "approved" })]
      )
    ).toBeNull();

    expect(
      getTicketPendingQuotation(
        {
          unit_checks: {
            _is_quotation_locked: false,
            _latest_quotation: { id: "q-1", status: "sent" },
          },
        },
        [makeQuotation({ status: "rejected" })]
      )
    ).toBeNull();

    expect(
      canRoleOverrideTicketStatusDropdown({
        isOwner: true,
        ticketStatus: "Disetujui Pelanggan",
        hasActivePendingQuotation: false,
      })
    ).toBe(true);
  });

  it("denies Owner dropdown when ticket is Cancelled or user is not Owner", () => {
    expect(
      canRoleOverrideTicketStatusDropdown({
        isOwner: false,
        ticketStatus: "Perbaikan",
        hasActivePendingQuotation: false,
      })
    ).toBe(false);

    expect(
      canRoleOverrideTicketStatusDropdown({
        isOwner: true,
        ticketStatus: "Cancelled",
        hasActivePendingQuotation: false,
      })
    ).toBe(false);
  });

  it("parses PostgreSQL [QUOTATION_LOCK:...] trigger errors cleanly", () => {
    const parsed = parseQuotationLockError({
      message:
        "[QUOTATION_LOCK:ZS/OFF-SVC/14122026/0002] Tiket sedang dalam Pending Penawaran Resmi.",
    });
    expect(parsed?.quotationNumber).toBe("ZS/OFF-SVC/14122026/0002");
  });
});
