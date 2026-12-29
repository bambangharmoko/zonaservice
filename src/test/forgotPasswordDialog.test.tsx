import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockInvoke = vi.fn();
const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();

vi.mock("@/integrations/api/client", () => ({
  api: {
    functions: {
      invoke: (...args: unknown[]) => mockInvoke(...args),
    },
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

import { ForgotPasswordDialog } from "@/components/ForgotPasswordDialog";

describe("ForgotPasswordDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockResolvedValue({ data: { success: true }, error: null });
  });

  it("shows check Spam guidance after OTP request succeeds", async () => {
    render(<ForgotPasswordDialog />);
    fireEvent.click(screen.getByText("Lupa Password?"));
    fireEvent.change(screen.getByPlaceholderText("email@contoh.com"), {
      target: { value: "owner@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Kirim Permintaan OTP/i }));

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("send-otp", {
        body: { action: "request", purpose: "password_reset", email: "owner@example.com" },
      });
    });
    expect(await screen.findByText(/Spam \/ Junk/i)).toBeInTheDocument();
    expect(mockToastSuccess).toHaveBeenCalledWith(
      expect.stringContaining("folder Spam")
    );
  });
});
