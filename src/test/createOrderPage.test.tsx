import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import CreateOrderPage from "@/pages/CreateOrder";

const mockCustomers: any[] = [];

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1", email: "admin@zonaservice.local" },
    profile: { full_name: "Admin Test", email: "admin@zonaservice.local", is_approved: true, requested_role: "admin", username: "admin" },
    hasRole: (role: string) => role === "admin",
    signOut: vi.fn(),
    loading: false,
    isAuthInitialized: true,
    isApproved: true,
  }),
}));

vi.mock("@/components/DashboardLayout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="dashboard-layout">{children}</div>
  ),
}));

vi.mock("@/components/BarcodeScanner", () => ({
  BarcodeScanner: () => null,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const builder: any = {
        select: () => builder,
        is: () => builder,
        eq: () => builder,
        order: () => builder,
        limit: () => Promise.resolve({ data: mockCustomers, error: null }),
        then: (resolve: any) => Promise.resolve({ data: mockCustomers, error: null }).then(resolve),
      };
      return builder;
    },
    functions: {
      invoke: vi.fn().mockResolvedValue({ data: null, error: null }),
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

describe("CreateOrderPage Crash Prevention & Step 4 Flows", () => {
  beforeEach(() => {
    mockCustomers.length = 0;
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: createMemoryStorage(),
    });
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      value: createMemoryStorage(),
    });
    if (!HTMLElement.prototype.hasPointerCapture) {
      HTMLElement.prototype.hasPointerCapture = () => false;
    }
    if (!HTMLElement.prototype.scrollIntoView) {
      HTMLElement.prototype.scrollIntoView = () => {};
    }
  });

  it("renders cleanly on initial empty mount without triggering ErrorBoundary", async () => {
    render(
      <MemoryRouter>
        <ErrorBoundary>
          <CreateOrderPage />
        </ErrorBoundary>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Step 1 — Tipe Servis/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Terjadi Kesalahan/i)).not.toBeInTheDocument();
  });

  it("recovers safely from legacy or malformed localStorage drafts missing unitConditions/photos", async () => {
    window.localStorage.setItem(
      "super_komputer_create_order_form",
      JSON.stringify({
        serviceType: "Non Garansi",
        customerName: "Budi",
        customerPhone: "081234567890",
        deviceType: "Laptop",
        deviceBrand: "ASUS",
        deviceModel: "ROG",
        unitCondition: "Mati Total, LCD Problem",
        unitChecks: null,
        installServices: null,
      })
    );
    window.localStorage.setItem("super_komputer_create_order_step", "4");
    window.localStorage.setItem(
      "super_komputer_create_order_pending_units",
      JSON.stringify([
        {
          serviceType: "Non Garansi",
          deviceType: "Laptop",
          deviceBrand: "Lenovo",
          deviceModel: "ThinkPad",
          devicePassword: "",
          unitCondition: "No Display",
          problemExplanation: "",
          damageDescription: "Tidak tampil",
          unitAccessories: "Charger",
          unitChecks: {},
          otherCheck: "",
          notes: "",
          serialNumber: "",
          installServices: [],
          selectedOs: "",
          otherOs: "",
          driverDetails: "",
          softwareType: "",
          additionalSoftware: "",
          hardwareDetails: "",
        },
      ])
    );

    render(
      <MemoryRouter>
        <ErrorBoundary>
          <CreateOrderPage />
        </ErrorBoundary>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Step 4 —/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/2 kondisi dipilih: Mati Total, LCD Problem/i)).toBeInTheDocument();
    expect(screen.queryByText(/Terjadi Kesalahan/i)).not.toBeInTheDocument();
  });

  it("supports multi-select Kondisi Unit, Printer Problem Lainnya, and Lainnya manual inputs in Step 4", async () => {
    window.localStorage.setItem(
      "super_komputer_create_order_form",
      JSON.stringify({
        serviceType: "Non Garansi",
        customerName: "Ani",
        customerPhone: "081234567890",
        deviceType: "Printer",
        deviceBrand: "Epson",
        deviceModel: "L3210",
        unitConditions: ["Tinta Bocor", "Problem Lainnya"],
        unitCondition: "Tinta Bocor, Problem Lainnya",
      })
    );
    window.localStorage.setItem("super_komputer_create_order_step", "4");

    const { unmount } = render(
      <MemoryRouter>
        <ErrorBoundary>
          <CreateOrderPage />
        </ErrorBoundary>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Penjelasan Masalah Printer \(Lainnya\) \*/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/2 kondisi dipilih: Tinta Bocor, Problem Lainnya/i)).toBeInTheDocument();
    unmount();

    // Verify category "Lainnya" manual inputs also render without crashing
    window.localStorage.setItem(
      "super_komputer_create_order_form",
      JSON.stringify({
        serviceType: "Non Garansi",
        customerName: "Ani",
        customerPhone: "081234567890",
        deviceType: "Lainnya",
        deviceTypeOther: "Proyektor",
        deviceBrand: "BenQ",
        deviceModel: "MS550",
        unitConditions: [],
        unitCondition: "",
      })
    );
    window.localStorage.setItem("super_komputer_create_order_step", "4");

    render(
      <MemoryRouter>
        <ErrorBoundary>
          <CreateOrderPage />
        </ErrorBoundary>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/Tuliskan kondisi unit secara manual/i)).toBeInTheDocument();
    });
    expect(screen.getByPlaceholderText(/Tuliskan hasil pengecekan awal unit secara manual/i)).toBeInTheDocument();
    expect(screen.getByText(/Penjelasan Masalah Unit \*/i)).toBeInTheDocument();
    expect(screen.queryByText(/Terjadi Kesalahan/i)).not.toBeInTheDocument();
  });

  it("navigates Step 1 -> Step 2 without ErrorBoundary crash", async () => {
    render(
      <MemoryRouter>
        <ErrorBoundary>
          <CreateOrderPage />
        </ErrorBoundary>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByText("Non Garansi"));
    fireEvent.click(screen.getByRole("button", { name: /Lanjut/i }));

    await waitFor(() => {
      expect(screen.getByText(/Step 2 —/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Terjadi Kesalahan/i)).not.toBeInTheDocument();
  });
});
