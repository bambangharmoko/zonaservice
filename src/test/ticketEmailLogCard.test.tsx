import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockList = vi.fn();
const mockRetry = vi.fn();
const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();

vi.mock("@/integrations/api/client", () => ({
  api: {
    emailLogs: {
      list: (...args: unknown[]) => mockList(...args),
      retry: (...args: unknown[]) => mockRetry(...args),
    },
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

import { TicketEmailLogCard } from "@/components/orders/TicketEmailLogCard";

const failedLog = {
  id: "11111111-1111-4111-8111-111111111111",
  order_id: "22222222-2222-4222-8222-222222222222",
  ticket_number: "L26001",
  recipient: "jaki@example.com",
  email_type: "ticket_status",
  status_key: "Menunggu Persetujuan Pelanggan",
  subject: "Menunggu Persetujuan Servis L26001 - Zona Service",
  status: "failed",
  provider: null,
  attempts: 1,
  last_error: "SMTP timeout",
  sent_at: null,
  created_at: "2026-12-30T01:00:00Z",
  updated_at: "2026-12-30T01:00:00Z",
};

describe("TicketEmailLogCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ data: { items: [failedLog] }, error: null });
    mockRetry.mockResolvedValue({
      data: { item: { ...failedLog, status: "sent", provider: "smtp", last_error: null, sent_at: "2026-12-30T01:02:00Z" } },
      error: null,
    });
  });

  it("shows error state instead of an infinite spinner when loading fails", async () => {
    mockList.mockResolvedValueOnce({ data: null, error: { message: "Akses ditolak", status: 403 } });
    render(<TicketEmailLogCard orderId="22222222-2222-4222-8222-222222222222" />);

    expect(await screen.findByText("Akses ditolak")).toBeInTheDocument();
    expect(screen.queryByText("Memuat log email...")).toBeNull();
  });

  it("lists email logs and retries failed delivery", async () => {
    render(<TicketEmailLogCard orderId="22222222-2222-4222-8222-222222222222" />);

    expect(await screen.findByText(/Menunggu Persetujuan Pelanggan/)).toBeInTheDocument();
    expect(screen.getByText("SMTP timeout")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Coba Lagi/i }));

    await waitFor(() => {
      expect(mockRetry).toHaveBeenCalledWith(failedLog.id);
    });
    expect(await screen.findByText("Terkirim")).toBeInTheDocument();
    expect(mockToastSuccess).toHaveBeenCalledWith("Email berhasil dikirim ulang.");
  });
});
