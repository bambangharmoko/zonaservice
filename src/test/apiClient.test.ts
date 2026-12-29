import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/integrations/api/client";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("apiClient (self-hosted Bun + Elysia API)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    window.sessionStorage.clear();
    window.localStorage.clear();
    document.cookie = "zontra_staff_session=; Max-Age=0; Path=/";
  });

  afterEach(async () => {
    await api.auth.signOut();
    vi.unstubAllGlobals();
  });

  it("serializes table filters, orders, limit and single mode to /api/v1/db/:table/query", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: { id: "row-1" }, error: null }));

    const { data, error } = await api
      .from("service_orders")
      .select("id, ticket_number")
      .eq("status", "Perbaikan")
      .or("ticket_number.ilike.%A%,customer_name.ilike.%A%")
      .order("created_at", { ascending: false })
      .limit(1)
      .single();

    expect(error).toBeNull();
    expect(data).toEqual({ id: "row-1" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/api/v1/db/service_orders/query");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      action: "select",
      select: "id, ticket_number",
      limit: 1,
      single: "single",
      orders: [{ column: "created_at", ascending: false }],
    });
    expect(body.filters).toEqual([
      { column: "status", op: "eq", value: "Perbaikan" },
      { or: "ticket_number.ilike.%A%,customer_name.ilike.%A%" },
    ]);
  });

  it("sends insert with returning and maps mutation errors", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ data: null, error: { message: "duplicate key", code: "23505", status: 409 } }, 409)
    );

    const { data, error } = await api.from("saved_customers").insert([{ customer_name: "A" }]).select("*");
    expect(data).toBeNull();
    expect(error?.message).toBe("duplicate key");
    expect(error?.code).toBe("23505");
    expect(error?.status).toBe(409);
  });

  it("calls rpc and returns scalar/array data", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: "owner@test.local", error: null }));
    const res = await api.rpc("lookup_login_email", { _identifier: "owner" });
    expect(res).toEqual({ data: "owner@test.local", error: null });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ _identifier: "owner" });
  });

  it("logs in, stores session, attaches bearer token and clears on logout", async () => {
    const session = {
      access_token: "access-1",
      refresh_token: "refresh-1",
      expires_at: 9999999999,
      user: { id: "user-1", email: "owner@test.local" },
    };
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ data: { session }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: [], error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { success: true }, error: null }));

    const login = await api.auth.signInWithPassword({ email: "owner@test.local", password: "pw" });
    expect(login.error).toBeNull();
    expect(login.data?.session?.access_token).toBe("access-1");
    expect(window.localStorage.getItem("sb-zontra-auth-token")).toContain("access-1");
    expect(window.localStorage.getItem("sb-zontra-auth-token")).not.toContain("refresh-1");
    expect(document.cookie).toContain("zontra_staff_session=1");

    await api.from("profiles").select("id");
    const requestInit = fetchMock.mock.calls[1][1] as RequestInit;
    expect((requestInit.headers as Record<string, string>).Authorization).toBe("Bearer access-1");

    await api.auth.signOut();
    const status = await api.auth.getSession();
    expect(status.data.session).toBeNull();
    expect(window.localStorage.getItem("sb-zontra-auth-token")).toBeNull();
    expect(window.sessionStorage.getItem("sb-zontra-auth-token")).toBeNull();
    expect(document.cookie).not.toContain("zontra_staff_session=1");
  });

  it("deduplicates concurrent token refresh calls so rotation does not revoke the session", async () => {
    const oldSession = {
      access_token: "access-old",
      refresh_token: "refresh-old",
      expires_at: 1,
      user: { id: "user-1", email: "owner@test.local" },
    };
    const newSession = {
      access_token: "access-new",
      refresh_token: "refresh-new",
      expires_at: 9999999999,
      user: { id: "user-1", email: "owner@test.local" },
    };
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/login")) {
        return Promise.resolve(jsonResponse({ data: { session: oldSession }, error: null }));
      }
      if (url.includes("/api/v1/auth/refresh")) {
        return Promise.resolve(jsonResponse({ data: { session: newSession }, error: null }));
      }
      if (url.includes("/api/v1/db/profiles/query")) {
        const headers = (init?.headers || {}) as Record<string, string>;
        if (headers.Authorization === "Bearer access-new") {
          return Promise.resolve(jsonResponse({ data: [], error: null }));
        }
        return Promise.resolve(
          jsonResponse({ data: null, error: { message: "Sesi login tidak ditemukan", code: "UNAUTHENTICATED", status: 401 } }, 401)
        );
      }
      return Promise.resolve(jsonResponse({ data: {}, error: null }));
    });

    await api.auth.signInWithPassword({ email: "owner@test.local", password: "pw" });
    const [first, second] = await Promise.all([
      api.from("profiles").select("id"),
      api.from("profiles").select("id"),
    ]);

    expect(first.error).toBeNull();
    expect(second.error).toBeNull();
    const refreshCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes("/api/v1/auth/refresh"));
    expect(refreshCalls).toHaveLength(1);
    const { data } = await api.auth.getSession();
    expect(data.session?.access_token).toBe("access-new");
  });




  it("refreshes with the HttpOnly cookie when the stored session has no refresh_token", async () => {
    const initial = {
      access_token: "access-cookie-old",
      expires_at: 1,
      user: { id: "user-1", email: "owner@test.local" },
    };
    const refreshed = {
      access_token: "access-cookie-new",
      expires_at: 9999999999,
      user: { id: "user-1", email: "owner@test.local" },
    };
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/login")) {
        return Promise.resolve(jsonResponse({ data: { session: initial }, error: null }));
      }
      if (url.includes("/api/v1/auth/refresh")) {
        expect(init?.credentials).toBe("include");
        expect(JSON.parse(String(init?.body || "{}"))).toEqual({});
        return Promise.resolve(jsonResponse({ data: { session: refreshed }, error: null }));
      }
      if (url.includes("/api/v1/db/profiles/query")) {
        const headers = (init?.headers || {}) as Record<string, string>;
        return Promise.resolve(
          headers.Authorization === "Bearer access-cookie-new"
            ? jsonResponse({ data: [], error: null })
            : jsonResponse({ data: null, error: { message: "unauthorized", status: 401 } }, 401)
        );
      }
      return Promise.resolve(jsonResponse({ data: {}, error: null }));
    });

    await api.auth.signInWithPassword({ email: "owner@test.local", password: "pw" });
    const res = await api.from("profiles").select("id");
    expect(res.error).toBeNull();
    expect(window.localStorage.getItem("sb-zontra-auth-token")).not.toContain("refresh");
  });

  it("can recover a cookie-only session when no local session exists", async () => {
    const recovered = {
      access_token: "access-recovered",
      expires_at: 9999999999,
      user: { id: "user-1", email: "owner@test.local" },
    };
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/api/v1/auth/refresh")) {
        expect(init?.credentials).toBe("include");
        expect(JSON.parse(String(init?.body || "{}"))).toEqual({});
        return Promise.resolve(jsonResponse({ data: { session: recovered }, error: null }));
      }
      return Promise.resolve(jsonResponse({ data: {}, error: null }));
    });

    const result = await api.auth.refreshSession({ allowCookieOnly: true });
    expect(result.error).toBeNull();
    expect(result.data.session?.access_token).toBe("access-recovered");
    expect(window.localStorage.getItem("sb-zontra-auth-token")).toContain("access-recovered");
  });

  it("reconciles a session refreshed by another tab before calling /auth/refresh", async () => {
    const oldSession = {
      access_token: "access-old",
      refresh_token: "refresh-old",
      expires_at: 1,
      user: { id: "user-1", email: "owner@test.local" },
    };
    const newSession = {
      access_token: "access-new",
      refresh_token: "refresh-new",
      expires_at: 9999999999,
      user: { id: "user-1", email: "owner@test.local" },
    };
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/login")) {
        return Promise.resolve(jsonResponse({ data: { session: oldSession }, error: null }));
      }
      if (url.includes("/api/v1/auth/refresh")) {
        return Promise.resolve(jsonResponse({ data: null, error: { message: "should not refresh", status: 401 } }, 401));
      }
      if (url.includes("/api/v1/db/profiles/query")) {
        const headers = (init?.headers || {}) as Record<string, string>;
        return Promise.resolve(
          headers.Authorization === "Bearer access-new"
            ? jsonResponse({ data: [], error: null })
            : jsonResponse({ data: null, error: { message: "unauthorized", status: 401 } }, 401)
        );
      }
      return Promise.resolve(jsonResponse({ data: {}, error: null }));
    });

    await api.auth.signInWithPassword({ email: "owner@test.local", password: "pw" });
    // Simulate another tab rotating the shared localStorage session.
    window.localStorage.setItem("sb-zontra-auth-token", JSON.stringify(newSession));

    const result = await api.from("profiles").select("id");
    expect(result.error).toBeNull();
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes("/api/v1/auth/refresh"))
    ).toHaveLength(0);
    const { data } = await api.auth.getSession();
    expect(data.session?.access_token).toBe("access-new");
  });

  it("syncs the in-memory session when another tab fires a storage event", async () => {
    const newSession = {
      access_token: "access-storage",
      refresh_token: "refresh-storage",
      expires_at: 9999999999,
      user: { id: "user-2", email: "staff@test.local" },
    };
    window.localStorage.setItem("sb-zontra-auth-token", JSON.stringify(newSession));
    window.dispatchEvent(new StorageEvent("storage", { key: "sb-zontra-auth-token" }));
    const { data } = await api.auth.getSession();
    expect(data.session?.access_token).toBe("access-storage");
  });

  it("creates a staff account through the owner endpoint", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ data: { user: { id: "u-new", email: "staff@test.local", role: "technician" } }, error: null }, 201)
    );
    const res = await api.auth.createUser({
      email: "staff@test.local",
      username: "staff",
      full_name: "Staff User",
      password: "password123",
      role: "technician",
    });
    expect(res.error).toBeNull();
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/v1/auth/users");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      email: "staff@test.local",
      username: "staff",
      role: "technician",
    });
  });

  it("returns function error with context.json() for non-2xx responses", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Tiket tidak ditemukan" }, 404));
    const { data, error } = await api.functions.invoke("create-service-order", { body: { foo: "bar" } });
    expect(data).toBeNull();
    expect(error?.message).toBe("Tiket tidak ditemukan");
    expect(error?.status).toBe(404);
    await expect(error?.context?.json()).resolves.toEqual({ error: "Tiket tidak ditemukan" });
  });

  it("builds local upload public URLs and uploads multipart form data", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: { path: "unit-photos/order/a.jpg" }, error: null }));
    const bucket = api.storage.from("unit-photos");
    expect(bucket.getPublicUrl("order/a.jpg").data.publicUrl).toContain("/uploads/unit-photos/order/a.jpg");

    const file = new File(["abc"], "a.jpg", { type: "image/jpeg" });
    const res = await bucket.upload("order/a.jpg", file);
    expect(res.error).toBeNull();
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/v1/storage/unit-photos/order/a.jpg");
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
  });
});
