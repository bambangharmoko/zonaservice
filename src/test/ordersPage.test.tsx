import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import OrdersPage from "@/pages/Orders";

const mockRows: any[] = [];

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1", email: "admin@zonaservice.local" },
    profile: { id: "user-1", full_name: "Admin Test", email: "admin@zonaservice.local" },
    hasRole: (role: string) => role === "admin",
    signOut: vi.fn(),
    loading: false,
    isApproved: true,
  }),
}));

vi.mock("@/contexts/RealtimeProvider", () => ({
  useRealtime: () => ({
    connectionStatus: "connected",
    lastEventAt: null,
    lastEventLabel: "",
  }),
}));

vi.mock("@/hooks/useStaffRealtimeNotifications", () => ({
  useStaffRealtimeNotifications: () => {},
}));

vi.mock("@/hooks/useReconnectableChannel", () => ({
  useReconnectableChannel: () => {},
}));

vi.mock("@/components/NotificationBell", () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

vi.mock("@/components/ProfileDialog", () => ({
  ProfileDialog: () => <div data-testid="profile-dialog" />,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const builder: any = {
        select: () => builder,
        is: () => builder,
        abortSignal: () => builder,
        eq: () => builder,
        order: () => Promise.resolve({ data: mockRows, error: null }),
      };
      return builder;
    },
  },
}));

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("OrdersPage Defensive Rendering", () => {
  beforeEach(() => {
    mockRows.length = 0;
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: createMemoryStorage(),
    });
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      value: createMemoryStorage(),
    });
  });

  it("renders cleanly without crashing on Printer multi-select, manual unit_checks, null/object fields, and corrupted sessionStorage", async () => {
    window.sessionStorage.setItem("orders_search", "null");
    window.sessionStorage.setItem("orders_page", "null");

    mockRows.push(
      {
        id: "1",
        ticket_number: "K26010",
        customer_name: "Budi Santoso",
        customer_phone: "08123456789",
        device_type: "Printer",
        device_brand: "Epson",
        device_model: "L3210",
        service_type: "Non Garansi",
        unit_condition: "Tinta Bocor, Problem Lainnya: Roller patah",
        unit_accessories: "Kabel power",
        unit_checks: { _manual_initial_check_only: true, "Nozzle test garis putus": true },
        status: "Diterima",
        created_at: "2026-12-15T10:00:00Z",
        updated_at: "2026-12-15T10:00:00Z",
        warranty_expiry: null,
        assigned_technician: null,
        is_picked_up: false,
      },
      {
        id: "2",
        ticket_number: null,
        customer_name: null,
        customer_phone: null,
        device_type: ["Monitor", "Kabel"] as any,
        device_brand: { name: "LG" } as any,
        device_model: null,
        service_type: null,
        unit_condition: ["Mati Total", "Engsel Problem"] as any,
        unit_accessories: null,
        unit_checks: "corrupted" as any,
        status: null as any,
        created_at: null,
        updated_at: null,
        warranty_expiry: "invalid-date",
        assigned_technician: null,
        is_picked_up: false,
      }
    );

    render(
      <ErrorBoundary>
        <MemoryRouter>
          <OrdersPage />
        </MemoryRouter>
      </ErrorBoundary>
    );

    await waitFor(() => {
      expect(screen.getByText("K26010")).toBeInTheDocument();
    });

    expect(screen.queryByText("Terjadi Kesalahan")).not.toBeInTheDocument();
    expect(screen.getByText(/Budi Santoso/)).toBeInTheDocument();
  });
});
