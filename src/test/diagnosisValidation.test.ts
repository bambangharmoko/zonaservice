import { describe, it, expect } from "vitest";
import { validateDiagnosisItems } from "@/lib/ticketRules";

describe("Post-Diagnosis Mandatory Estimation Validation", () => {
  it("blocks leaving 'Diagnosa' to target statuses when estimation list is empty", () => {
    for (const nextStatus of [
      "Menunggu Persetujuan Pelanggan",
      "Menunggu Sparepart",
      "Perbaikan",
    ]) {
      const res = validateDiagnosisItems("Diagnosa", nextStatus, []);
      expect(res.valid).toBe(false);
      expect(res.message).toContain("Wajib mengisi minimal 1 item");
    }
  });

  it("blocks leaving 'Diagnosa' if only cancelled or empty-named items exist", () => {
    const res = validateDiagnosisItems("Diagnosa", "Perbaikan", [
      { name: "SSD NVMe 512GB", qty: 1, price: 650000, status: "cancelled" },
      { name: "   ", qty: 1, price: 50000, status: "approved" },
      { name: "Jasa Cleaning", qty: 0, price: 50000, status: "approved" },
    ]);
    expect(res.valid).toBe(false);
  });

  it("allows leaving 'Diagnosa' when at least 1 active valid sparepart or service item exists", () => {
    const resZeroFreeService = validateDiagnosisItems("Diagnosa", "Perbaikan", [
      { name: "Pengecekan & Cleaning", qty: 1, price: 0, status: "approved" },
    ]);
    expect(resZeroFreeService.valid).toBe(true);

    const resWithCancelledAndActive = validateDiagnosisItems(
      "Diagnosa",
      "Menunggu Persetujuan Pelanggan",
      [
        { name: "Baterai Laptop", qty: 1, price: 450000, status: "cancelled" },
        { name: "Jasa Solder IC", qty: 1, price: 250000, status: "approved" },
      ]
    );
    expect(resWithCancelledAndActive.valid).toBe(true);
  });

  it("does not enforce diagnosis guard on unrelated transitions", () => {
    expect(validateDiagnosisItems("Diterima", "Diagnosa", []).valid).toBe(true);
    expect(validateDiagnosisItems("Diagnosa", "Cancelled", []).valid).toBe(true);
    expect(validateDiagnosisItems("Perbaikan", "Selesai", []).valid).toBe(true);
  });
});
