import { describe, it, expect } from "vitest";
import {
  getTicketSlaThresholdMs,
  isTicketOverdue,
  isWaitingCustomerApprovalStatus,
  SLA_HOURS_NORMAL,
  SLA_HOURS_WAITING_SPAREPART,
} from "@/lib/ticketRules";

describe("SLA Rules & Waiting Customer Approval Pause", () => {
  const HOUR_MS = 60 * 60 * 1000;
  const now = new Date("2026-12-14T12:00:00Z").getTime();

  it("uses 72 hours threshold for 'Menunggu Sparepart' and 24 hours for other statuses", () => {
    expect(getTicketSlaThresholdMs("Menunggu Sparepart")).toBe(
      SLA_HOURS_WAITING_SPAREPART * HOUR_MS
    );
    expect(getTicketSlaThresholdMs("Diagnosa")).toBe(SLA_HOURS_NORMAL * HOUR_MS);
    expect(getTicketSlaThresholdMs("Perbaikan")).toBe(SLA_HOURS_NORMAL * HOUR_MS);
  });

  it("never marks 'Menunggu Persetujuan Pelanggan' as overdue even after 7+ days", () => {
    const sevenDaysAgo = new Date(now - 7 * 24 * HOUR_MS).toISOString();
    expect(isWaitingCustomerApprovalStatus("Menunggu Persetujuan Pelanggan")).toBe(true);
    expect(
      isTicketOverdue(
        { status: "Menunggu Persetujuan Pelanggan", updated_at: sevenDaysAgo },
        now
      )
    ).toBe(false);
  });

  it("treats 'Menunggu Sparepart' as NOT overdue at 48 hours and overdue after 72 hours", () => {
    const hours48Ago = new Date(now - 48 * HOUR_MS).toISOString();
    const hours73Ago = new Date(now - 73 * HOUR_MS).toISOString();

    expect(
      isTicketOverdue({ status: "Menunggu Sparepart", updated_at: hours48Ago }, now)
    ).toBe(false);
    expect(
      isTicketOverdue({ status: "Menunggu Sparepart", updated_at: hours73Ago }, now)
    ).toBe(true);
  });

  it("marks 'Diagnosa', 'Disetujui Pelanggan', and 'Perbaikan' overdue strictly after 24 hours", () => {
    const hours23Ago = new Date(now - 23 * HOUR_MS).toISOString();
    const hours25Ago = new Date(now - 25 * HOUR_MS).toISOString();

    for (const status of ["Diagnosa", "Disetujui Pelanggan", "Perbaikan"]) {
      expect(isTicketOverdue({ status, updated_at: hours23Ago }, now)).toBe(false);
      expect(isTicketOverdue({ status, updated_at: hours25Ago }, now)).toBe(true);
    }
  });

  it("ignores terminal/non-technician statuses such as 'Close', 'Cancelled', and 'Siap diAmbil'", () => {
    const weekAgo = new Date(now - 168 * HOUR_MS).toISOString();
    for (const status of ["Diterima", "Selesai", "Siap diAmbil", "Close", "Cancelled"]) {
      expect(isTicketOverdue({ status, updated_at: weekAgo }, now)).toBe(false);
    }
  });
});
