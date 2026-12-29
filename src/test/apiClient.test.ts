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

    await api.from("profiles").select("id");
    const requestInit = fetchMock.mock.calls[1][1] as RequestInit;
    expect((requestInit.headers as Record<string, string>).Authorization).toBe("Bearer access-1");

    await api.auth.signOut();
    const status = await api.auth.getSession();
    expect(status.data.session).toBeNull();
    expect(window.sessionStorage.getItem("sb-zontra-auth-token")).toBeNull();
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
