import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import IndexPage from "@/pages/Index";

const mockNavigate = vi.fn();
const mockRpc = vi.fn();
const mockRedirectToAdmin = vi.fn();
const mockToastError = vi.fn();
const mockUseAuth = vi.fn();

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock("@/integrations/api/client", () => ({
  api: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
    })),
  },
}));

vi.mock("@/hooks/useReconnectableChannel", () => ({
  useReconnectableChannel: vi.fn(),
}));

vi.mock("@/lib/appUrls", async () => {
  const actual = await vi.importActual<typeof import("@/lib/appUrls")>("@/lib/appUrls");
  return {
    ...actual,
    redirectToAdmin: (...args: unknown[]) => mockRedirectToAdmin(...args),
  };
});

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

vi.mock("@/components/PublicAdPopupModal", () => ({
  PublicAdPopupModal: () => <div data-testid="public-ad-modal" />,
}));

const defaultAuth = {
  user: null,
  isAuthInitialized: true,
  loading: false,
  isApproved: false,
  hasRole: () => false,
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <IndexPage />
    </MemoryRouter>
  );
}

describe("IndexPage landing redesign", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue(defaultAuth);
    mockRpc.mockResolvedValue({ data: [], error: null });
    Element.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn();
  });

  it("renders hero headline, primary Lacak Service CTA, and all major editorial sections", () => {
    renderPage();

    expect(screen.getByRole("heading", { name: /Lacak progres servis unit/i })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Lacak Service$/i }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole("button", { name: /Login Staff/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Alur Servis di Zona Service/i)).toBeInTheDocument();
    expect(screen.getByText(/Ada Pertanyaan\?/i)).toBeInTheDocument();
    expect(screen.getByText(/Jaga Performa Perangkat/i)).toBeInTheDocument();
    expect(screen.getByText(/Panduan Estimasi/i)).toBeInTheDocument();
    expect(screen.getByText(/Jalan Karya Mukti II No 28 RT 26/i)).toBeInTheDocument();
    expect(screen.getByTestId("public-ad-modal")).toBeInTheDocument();
  });

  const ticketResult = {
    id: "ord-1",
    ticket_number: "G26099",
    customer_name: "Budi Santoso",
    status: "Perbaikan",
    device_type: "Laptop",
    device_brand: "ASUS ROG",
    service_type: "Ganti Thermal Paste",
    created_at: "2026-12-28T10:00:00Z",
  };

  it("searches ticket code inline without redirecting to /track page", async () => {
    mockRpc.mockResolvedValueOnce({ data: [ticketResult], error: null });
    renderPage();

    const input = screen.getByLabelText("Kode tiket, nomor WhatsApp, atau email");
    fireEvent.change(input, { target: { value: "g26099" } });
    fireEvent.click(screen.getAllByRole("button", { name: /^Lacak Service$/i })[0]);

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("get_public_orders_by_search", {
        _query: "g26099",
      });
    });
    expect(await screen.findByText("Hasil Pelacakan Tiket")).toBeInTheDocument();
    expect(screen.getByText("G26099")).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("queries get_public_orders_by_search and renders ticket results for phone input", async () => {
    mockRpc.mockResolvedValueOnce({ data: [ticketResult], error: null });
    renderPage();

    const input = screen.getByLabelText("Kode tiket, nomor WhatsApp, atau email");
    fireEvent.change(input, { target: { value: "085117081297" } });
    fireEvent.click(screen.getAllByRole("button", { name: /^Lacak Service$/i })[0]);

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("get_public_orders_by_search", {
        _query: "085117081297",
      });
    });

    expect(await screen.findByText("Hasil Pelacakan Tiket")).toBeInTheDocument();
    expect(screen.getByText("1 Tiket Ditemukan")).toBeInTheDocument();
    expect(screen.getByText("G26099")).toBeInTheDocument();
    expect(screen.getByText("Budi Santoso")).toBeInTheDocument();
  });

  it("queries get_public_orders_by_search for email input", async () => {
    mockRpc.mockResolvedValueOnce({ data: [ticketResult], error: null });
    renderPage();

    const input = screen.getByLabelText("Kode tiket, nomor WhatsApp, atau email");
    fireEvent.change(input, { target: { value: "budi@example.com" } });
    fireEvent.click(screen.getAllByRole("button", { name: /^Lacak Service$/i })[0]);

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("get_public_orders_by_search", {
        _query: "budi@example.com",
      });
    });
    expect(await screen.findByText("G26099")).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("opens ticket trajectory detail in a modal when a result card is clicked", async () => {
    mockRpc.mockImplementation((fn: string) => {
      if (fn === "get_public_orders_by_search") {
        return Promise.resolve({ data: [ticketResult], error: null });
      }
      if (fn === "get_public_order_by_ticket") {
        return Promise.resolve({
          data: [{ ...ticketResult, unit_condition: "Baik", notes: "Unit dicek teknisi" }],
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
              description: "Ganti thermal paste",
              created_at: "2026-12-28T12:00:00Z",
              cancel_type: null,
            },
          ],
          error: null,
        });
      }
      if (fn === "get_public_photos_by_ticket") {
        return Promise.resolve({ data: [], error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    renderPage();
    const input = screen.getByLabelText("Kode tiket, nomor WhatsApp, atau email");
    fireEvent.change(input, { target: { value: "budi@example.com" } });
    fireEvent.click(screen.getAllByRole("button", { name: /^Lacak Service$/i })[0]);

    fireEvent.click(await screen.findByText("G26099"));

    expect(await screen.findByText("Detail Progres Servis")).toBeInTheDocument();
    expect(screen.getByText("Riwayat Perjalanan Servis")).toBeInTheDocument();
    expect(screen.getByText("Ganti thermal paste")).toBeInTheDocument();
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("get_public_order_by_ticket", { _ticket: "G26099" });
      expect(mockRpc).toHaveBeenCalledWith("get_public_updates_by_ticket", { _ticket: "G26099" });
    });
    expect(mockNavigate).not.toHaveBeenCalled();

    const shareMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { configurable: true, writable: true, value: shareMock });
    try {
      fireEvent.click(screen.getByRole("button", { name: /Bagikan Progres/i }));
      await waitFor(() => {
        expect(shareMock).toHaveBeenCalledWith(
          expect.objectContaining({ url: "http://localhost:8080/track/G26099" })
        );
      });
    } finally {
      Object.defineProperty(navigator, "share", { configurable: true, writable: true, value: undefined });
    }

    fireEvent.click(screen.getByRole("button", { name: /Lihat Detail/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/track/G26099");
  });

  it("ignores whitespace-only submissions without calling RPC or navigating", () => {
    renderPage();

    const input = screen.getByLabelText("Kode tiket, nomor WhatsApp, atau email");
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.click(screen.getAllByRole("button", { name: /^Lacak Service$/i })[0]);

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("shows toast error and empty state when RPC fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { message: "Network failure" },
    });

    renderPage();

    const input = screen.getByLabelText("Kode tiket, nomor WhatsApp, atau email");
    fireEvent.change(input, { target: { value: "08123456789" } });
    fireEvent.click(screen.getAllByRole("button", { name: /^Lacak Service$/i })[0]);

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Gagal mencari tiket: Network failure");
    });
    expect(await screen.findByText("Tidak ada data tiket ditemukan")).toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  it("toggles FAQ accordion and opens WhatsApp support from question form", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);

    renderPage();

    const secondFaq = screen.getByRole("button", {
      name: /Bagaimana ketentuan garansi servis toko\?/i,
    });
    fireEvent.click(secondFaq);
    expect(secondFaq).toHaveAttribute("aria-expanded", "true");

    const textarea = screen.getByLabelText("Pertanyaan untuk admin Zona Service");
    fireEvent.change(textarea, { target: { value: "Berapa lama servis engsel?" } });
    fireEvent.click(screen.getByRole("button", { name: "Kirim" }));

    expect(openSpy).toHaveBeenCalledTimes(1);
    const [url, target, features] = openSpy.mock.calls[0];
    expect(String(url)).toContain("https://wa.me/6285117081297");
    expect(new URL(String(url)).searchParams.get("text")).toBe("Berapa lama servis engsel?");
    expect(target).toBe("_blank");
    expect(String(features)).toContain("noopener");
    openSpy.mockRestore();
  });

  it("rotates featured services carousel and expands selected cost guide row", () => {
    renderPage();

    const nextButtons = screen.getAllByRole("button", { name: "Layanan berikutnya" });
    fireEvent.click(nextButtons[0]);

    expect(
      screen.getByText(/Percepat booting dan multitasking dengan komponen original/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Upgrade SSD NVMe, RAM & Lisensi Windows Asli."));
    expect(
      screen.getByText(/Pilihan SSD NVMe & RAM original bergaransi resmi 3–5 tahun/i)
    ).toBeInTheDocument();
  });

  it("redirects approved staff users to /dashboard automatically", () => {
    mockUseAuth.mockReturnValue({
      user: { id: "staff-1" },
      isAuthInitialized: true,
      loading: false,
      isApproved: true,
      hasRole: (role: string) => role === "admin",
    });

    renderPage();

    expect(mockRedirectToAdmin).toHaveBeenCalledWith("/dashboard");
    expect(mockNavigate).not.toHaveBeenCalledWith("/dashboard", { replace: true });
  });
});
