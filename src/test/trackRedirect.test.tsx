import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mockRedirectToAdmin = vi.fn();
const mockGetSession = vi.fn();
const mockRpc = vi.fn();
let hintCookiePresent = false;

vi.mock("@/lib/appUrls", async () => {
  const actual = await vi.importActual<typeof import("@/lib/appUrls")>("@/lib/appUrls");
  return {
    ...actual,
    redirectToAdmin: (...args: unknown[]) => mockRedirectToAdmin(...args),
  };
});

vi.mock("@/lib/staffSessionHint", () => ({
  hasStaffSessionHintCookie: () => hintCookiePresent,
}));

vi.mock("@/integrations/api/client", () => ({
  api: {
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
    },
    rpc: (...args: unknown[]) => mockRpc(...args),
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
    })),
    removeChannel: vi.fn(),
  },
}));

vi.mock("@/hooks/useReconnectableChannel", () => ({
  useReconnectableChannel: vi.fn(),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useParams: () => ({ ticketId: "l26001" }),
    useSearchParams: () => [new URLSearchParams(), vi.fn()],
  };
});

import TrackPage from "@/pages/Track";

function renderTrack() {
  return render(
    <MemoryRouter initialEntries={["/track/l26001"]}>
      <TrackPage />
    </MemoryRouter>
  );
}

describe("TrackPage staff redirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hintCookiePresent = false;
    mockGetSession.mockResolvedValue({ data: { session: null } });
    mockRpc.mockResolvedValue({ data: [], error: null });
  });

  it("redirects to the admin order page when the shared staff hint cookie is present", async () => {
    hintCookiePresent = true;
    renderTrack();
    await waitFor(() => {
      expect(mockRedirectToAdmin).toHaveBeenCalledWith("/dashboard/orders/L26001");
    });
  });

  it("stays on public tracking when there is no staff session", async () => {
    renderTrack();
    await waitFor(() => expect(mockGetSession).toHaveBeenCalled());
    expect(mockRedirectToAdmin).not.toHaveBeenCalled();
  });

  it("redirects when a same-origin session exists without the hint cookie", async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: "token", user: { id: "staff-1" } } },
    });
    renderTrack();
    await waitFor(() => {
      expect(mockRedirectToAdmin).toHaveBeenCalledWith("/dashboard/orders/L26001");
    });
  });
});
