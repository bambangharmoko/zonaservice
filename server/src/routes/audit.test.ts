import { describe, expect, test } from "bun:test";
import {
  MAX_PAGE,
  MAX_SEARCH_LENGTH,
  parseAuditListQuery,
} from "./audit";
import { auditRoutes } from "./audit";

describe("parseAuditListQuery", () => {
  test("returns defaults and parses valid filters", () => {
    const defaults = parseAuditListQuery({});
    expect(defaults.error).toBeUndefined();
    expect(defaults.value).toMatchObject({
      page: 1,
      limit: 25,
      offset: 0,
      method: "",
      likeSearch: null,
      userIdFilter: null,
      statusCode: null,
      spamFilter: null,
      fromDate: null,
      toDate: null,
    });

    const parsed = parseAuditListQuery({
      page: "3",
      limit: "50",
      method: "post",
      q: "auth/login",
      user_id: "550e8400-e29b-41d4-a716-446655440000",
      status: "401",
      spam: "true",
      from: "2026-01-01T00:00:00.000Z",
      to: "2026-01-02T00:00:00.000Z",
    });
    expect(parsed.error).toBeUndefined();
    expect(parsed.value).toMatchObject({
      page: 3,
      limit: 50,
      offset: 100,
      method: "POST",
      likeSearch: "%auth/login%",
      userIdFilter: "550e8400-e29b-41d4-a716-446655440000",
      statusCode: 401,
      spamFilter: true,
    });
  });

  test("rejects malformed pagination and UUID filters instead of throwing 500", () => {
    expect(parseAuditListQuery({ user_id: "------------------------------------" }).error).toBe("user_id tidak valid");
    expect(parseAuditListQuery({ page: "999999999999999999999999" }).error).toBeDefined();
    expect(parseAuditListQuery({ page: "0" }).error).toBeDefined();
    expect(parseAuditListQuery({ page: String(MAX_PAGE + 1) }).error).toBeDefined();
    expect(parseAuditListQuery({ limit: "101" }).error).toBeDefined();
  });

  test("rejects invalid method, status, spam, date range, and oversized search", () => {
    expect(parseAuditListQuery({ method: "CONNECT" }).error).toBe("method tidak valid");
    expect(parseAuditListQuery({ status: "999" }).error).toBeDefined();
    expect(parseAuditListQuery({ status: "099" }).error).toBeDefined();
    expect(parseAuditListQuery({ spam: "yes-please" }).error).toBeDefined();
    expect(parseAuditListQuery({ from: "not-a-date" }).error).toBeDefined();
    expect(parseAuditListQuery({ to: "not-a-date" }).error).toBeDefined();
    expect(
      parseAuditListQuery({
        from: "2026-01-02T00:00:00.000Z",
        to: "2026-01-01T00:00:00.000Z",
      }).error
    ).toBeDefined();
    expect(parseAuditListQuery({ q: "x".repeat(MAX_SEARCH_LENGTH + 1) }).error).toBeDefined();
  });
});

describe("auditRoutes access control", () => {
  test("returns 401 UNAUTHENTICATED without a valid bearer token", async () => {
    const res = await auditRoutes.handle(new Request("http://localhost/api/v1/audit-logs"));
    expect(res.status).toBe(401);
    const body = (await res.json()) as { data: null; error: { code: string; status: number } };
    expect(body.data).toBeNull();
    expect(body.error.code).toBe("UNAUTHENTICATED");
    expect(body.error.status).toBe(401);
  });

  test("returns 401 for an invalid bearer token", async () => {
    const res = await auditRoutes.handle(
      new Request("http://localhost/api/v1/audit-logs", {
        headers: { Authorization: "Bearer not-a-real-token" },
      })
    );
    expect(res.status).toBe(401);
  });
});
