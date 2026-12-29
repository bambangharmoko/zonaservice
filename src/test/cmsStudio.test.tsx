import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import {
  clearLandingContentCache,
  mergeLandingPayload,
  useLandingContent,
} from "@/hooks/useLandingContent";
import {
  getCmsOverview,
  getCmsRevision,
  sanitizeClientUrl,
  slugifyClient,
  toDatetimeLocal,
} from "@/services/cms/cmsService";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { api } from "@/integrations/api/client";
import { CmsRoute } from "@/components/ProtectedRoute";
import BlogDetailPage from "@/pages/BlogDetail";
import LoginPage from "@/pages/Login";

const mockUseAuth = vi.fn();

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/components/ForgotPasswordDialog", () => ({
  ForgotPasswordDialog: () => <button type="button">Lupa Password?</button>,
}));

describe("ZONTRA CMS Studio & Redesign", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    clearLandingContentCache();
  });

  it("mergeLandingPayload overrides settings from CMS and rejects unsafe URLs", () => {
    const merged = mergeLandingPayload({
      settings: {
        hero_title: "Judul Baru dari CMS",
      },
      storeInfo: {
        whatsappUrl: "javascript:alert(1)",
      },
      navLinks: [
        {
          id: "n1",
          section: "nav_link",
          slug: "blog",
          title: "Blog",
          subtitle: null,
          body: null,
          image_url: null,
          image_alt: null,
          meta: { href: "/blog" },
          sort_order: 0,
          status: "published",
          published_at: null,
        },
        {
          id: "n2",
          section: "nav_link",
          slug: "bad",
          title: "Bad",
          subtitle: null,
          body: null,
          image_url: null,
          image_alt: null,
          meta: { href: "javascript:evil()" },
          sort_order: 1,
          status: "published",
          published_at: null,
        },
      ],
      workflowCards: [],
      faqs: [],
      featuredServices: [],
      costGuides: [],
    });

    expect(merged.isFromCms).toBe(true);
    expect(merged.settings.hero_title).toBe("Judul Baru dari CMS");
    expect(merged.storeInfo.whatsappUrl.startsWith("https://")).toBe(true);
    expect(merged.navLinks).toEqual([{ label: "Blog", href: "/blog" }]);
    // Empty CMS collections cleanly retain static defaults
    expect(merged.faqs.length).toBeGreaterThan(0);
    expect(merged.featuredServices.length).toBeGreaterThan(0);
  });

  it("sanitizeClientUrl and slugifyClient behave consistently", () => {
    expect(sanitizeClientUrl("https://zonaservice.id")).toBe("https://zonaservice.id");
    expect(sanitizeClientUrl("javascript:alert(1)")).toBe("");
    expect(slugifyClient("Panduan SSD NVMe 2026!")).toBe("panduan-ssd-nvme-2026");
  });

  it("CmsRoute allows owner/admin and redirects technician", () => {
    mockUseAuth.mockReturnValue({
      loading: false,
      hasRole: (r: string) => r === "technician",
    });

    const firstRender = render(
      <MemoryRouter initialEntries={["/dashboard/cms"]}>
        <Routes>
          <Route
            path="/dashboard/cms"
            element={
              <CmsRoute>
                <div>CMS Studio Secret</div>
              </CmsRoute>
            }
          />
          <Route path="/dashboard/orders" element={<div>Orders Fallback</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText("Orders Fallback")).toBeInTheDocument();
    firstRender.unmount();

    mockUseAuth.mockReturnValue({
      loading: false,
      hasRole: (r: string) => r === "admin",
    });

    render(
      <MemoryRouter initialEntries={["/dashboard/cms"]}>
        <Routes>
          <Route
            path="/dashboard/cms"
            element={
              <CmsRoute>
                <div>CMS Studio Secret</div>
              </CmsRoute>
            }
          />
          <Route path="/dashboard/orders" element={<div>Orders Fallback</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText("CMS Studio Secret")).toBeInTheDocument();
  });

  it("BlogDetailPage strips script tags via DOMPurify before rendering HTML", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            id: "post-1",
            title: "Tips Thermal Paste",
            slug: "tips-thermal-paste",
            excerpt: "Ringkasan artikel",
            content_html: '<script>window.__xss = true</script><p>Konten Aman</p>',
            cover_image_url: null,
            cover_image_alt: null,
            category_id: null,
            category_name: "Tips & Panduan",
            author_name: "Tim Zona Service",
            tags: ["laptop"],
            reading_time_minutes: 2,
            published_at: "2026-12-28T10:00:00Z",
          },
          error: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(
      <MemoryRouter initialEntries={["/blog/tips-thermal-paste"]}>
        <Routes>
          <Route path="/blog/:slug" element={<BlogDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Tips Thermal Paste")).toBeInTheDocument();
    });
    expect(screen.getByText("Konten Aman")).toBeInTheDocument();
    expect(document.querySelector("#root script, article script")).toBeNull();
    expect((window as unknown as { __xss?: boolean }).__xss).toBeUndefined();
  });

  it("LoginPage renders redesigned editorial layout with identifier & password fields", () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: /Login Staff/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Email atau Username/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Password$/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Login$/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Kembali ke Beranda/i })).toBeInTheDocument();
  });

  it("toDatetimeLocal formats ISO strings and safely ignores empty/invalid inputs", () => {
    expect(toDatetimeLocal(null)).toBe("");
    expect(toDatetimeLocal("not-a-date")).toBe("");
    expect(toDatetimeLocal("2026-12-29T04:05:00.000Z")).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  it("useLandingContent falls back to static defaults when CMS fetch fails", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("Network down"));
    const { result } = renderHook(() => useLandingContent());

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    });
    expect(result.current.isFromCms).toBe(false);
    expect(result.current.settings.hero_title).toContain("Lacak progres servis");
    expect(result.current.faqs.length).toBeGreaterThan(0);
  });

  it("cmsService retries admin request once after refreshing expired JWT on 401", async () => {
    const getSessionSpy = vi
      .spyOn(api.auth, "getSession")
      .mockResolvedValueOnce({
        data: { session: { access_token: "expired-token", refresh_token: "r1", user: { id: "u1" } } },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { session: { access_token: "fresh-token", refresh_token: "r2", user: { id: "u1" } } },
        error: null,
      });
    const refreshSpy = vi.spyOn(api.auth, "refreshSession").mockResolvedValueOnce({
      data: { session: { access_token: "fresh-token", refresh_token: "r2", user: { id: "u1" } } },
      error: null,
    });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: null, error: { message: "Expired", code: "UNAUTHENTICATED" } }), {
          status: 401,
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              blogCounts: { draft: 1, scheduled: 0, published: 2, archived: 0 },
              landingCounts: { draft: 0, scheduled: 0, published: 5, archived: 0 },
              mediaCount: 3,
              upcomingScheduled: [],
              recentRevisions: [],
            },
            error: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const overview = await getCmsOverview();
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(getSessionSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(overview.mediaCount).toBe(3);
  });

  it("useDebouncedValue delays rapid search changes and uses latest value", () => {
    vi.useFakeTimers();
    try {
      const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 300), {
        initialProps: { value: "a" },
      });
      expect(result.current).toBe("a");
      rerender({ value: "ab" });
      rerender({ value: "abc" });
      expect(result.current).toBe("a");
      act(() => {
        vi.advanceTimersByTime(299);
      });
      expect(result.current).toBe("a");
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(result.current).toBe("abc");
    } finally {
      vi.useRealTimers();
    }
  });

  it("getCmsRevision fetches a single snapshot endpoint", async () => {
    vi.spyOn(api.auth, "getSession").mockResolvedValue({
      data: { session: { access_token: "admin-token", refresh_token: "r", user: { id: "u1" } } },
      error: null,
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            id: "rev-1",
            entity_type: "blog_post",
            entity_id: "post-1",
            version_number: 3,
            snapshot: { title: "Versi Lama" },
            change_summary: "Test",
            created_at: "2026-12-29T00:00:00Z",
            author_name: "Admin",
          },
          error: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const revision = await getCmsRevision("rev-1");
    expect(String(fetchSpy.mock.calls[0][0])).toContain("/api/v1/cms/admin/revisions/rev-1");
    expect(revision.snapshot).toEqual({ title: "Versi Lama" });
  });
});
