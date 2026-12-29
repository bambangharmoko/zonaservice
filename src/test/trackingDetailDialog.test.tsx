import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mockRpc = vi.fn();

vi.mock("@/integrations/api/client", () => ({
  api: {
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => true,
}));

import { TrackingDetailDialog } from "@/components/landing/TrackingDetailDialog";

describe("TrackingDetailDialog mobile bottom sheet", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.mockImplementation((fn: string) => {
      if (fn === "get_public_order_by_ticket") {
        return Promise.resolve({
          data: [
            {
              id: "ord-1",
              ticket_number: "G26099",
              customer_name: "Budi Santoso",
              device_type: "Laptop",
              device_brand: "ASUS",
              device_model: "ROG",
              service_type: "Ganti Thermal Paste",
              unit_condition: "Baik",
              status: "Perbaikan",
              created_at: "2026-12-28T10:00:00Z",
            },
          ],
          error: null,
        });
      }
      if (fn === "get_public_updates_by_ticket") {
        return Promise.resolve({
          data: [
            {
              status: "Diterima",
              description: "Unit diterima",
              created_at: "2026-12-28T10:00:00Z",
              cancel_type: null,
            },
            {
              status: "Perbaikan",
              description: "Sedang dikerjakan",
              created_at: "2026-12-28T11:00:00Z",
              cancel_type: null,
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });
  });

  it("renders ticket trajectory inside the bottom sheet drawer", async () => {
    render(
      <MemoryRouter>
        <TrackingDetailDialog open ticketNumber="G26099" onOpenChange={vi.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByText("Detail Progres Servis")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("Riwayat Perjalanan Servis")).toBeInTheDocument();
      expect(screen.getByText("Sedang dikerjakan")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Bagikan Progres/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Lihat Detail/i })).toBeInTheDocument();
    });
  });
});
