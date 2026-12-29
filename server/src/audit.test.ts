import { beforeEach, describe, expect, test } from "bun:test";
import {
  AUDIT_GET_SPAM_THRESHOLD,
  AUDIT_GET_SPAM_WINDOW_MS,
  getAuditSpamTrackerSize,
  isAuditIgnoredPath,
  isSensitiveAuditKey,
  resetAuditSpamTracker,
  runAuditSafely,
  sanitizeAuditData,
  statusCodeFromSet,
  trackGetRequest,
} from "./audit";

describe("audit sanitization", () => {
  test("redacts nested sensitive keys while preserving non-sensitive fields", () => {
    const sanitized = sanitizeAuditData({
      email: "owner@example.com",
      password: "SuperSecret2027!!",
      profile: {
        full_name: "Owner",
        new_password: "another",
        password_hash: "$2b$10$abc",
        shipping_address: "Jl. Merdeka 1",
      },
      nested: [{ access_token: "access-123", refresh_token: "refresh-123", note: "ok" }],
      headers: { authorization: "Bearer abc", cookie: "sid=1" },
      otp_code: "123456",
      api_key: "key-123",
    }) as Record<string, unknown>;
    const profile = sanitized.profile as Record<string, unknown>;
    const nested = sanitized.nested as Array<Record<string, unknown>>;
    const headers = sanitized.headers as Record<string, unknown>;

    expect(sanitized.email).toBe("owner@example.com");
    expect(sanitized.password).toBe("[REDACTED]");
    expect(profile.full_name).toBe("Owner");
    expect(profile.new_password).toBe("[REDACTED]");
    expect(profile.password_hash).toBe("[REDACTED]");
    expect(profile.shipping_address).toBe("Jl. Merdeka 1");
    expect(nested[0].access_token).toBe("[REDACTED]");
    expect(nested[0].refresh_token).toBe("[REDACTED]");
    expect(nested[0].note).toBe("ok");
    expect(headers.authorization).toBe("[REDACTED]");
    expect(headers.cookie).toBe("[REDACTED]");
    expect(sanitized.otp_code).toBe("[REDACTED]");
    expect(sanitized.api_key).toBe("[REDACTED]");
  });

  test("sensitive key matching avoids over-redacting unrelated words", () => {
    expect(isSensitiveAuditKey("password")).toBe(true);
    expect(isSensitiveAuditKey("refresh_token")).toBe(true);
    expect(isSensitiveAuditKey("pin")).toBe(true);
    expect(isSensitiveAuditKey("otp_hash")).toBe(true);
    expect(isSensitiveAuditKey("shipping_address")).toBe(false);
    expect(isSensitiveAuditKey("pinned")).toBe(false);
    expect(isSensitiveAuditKey("image_hash")).toBe(false);
  });

  test("redacts URLSearchParams, FormData and truncates oversized values", () => {
    const query = sanitizeAuditData(
      new URLSearchParams({ q: "service", token: "secret-token" })
    ) as Record<string, unknown>;
    expect(query).toEqual({ q: "service", token: "[REDACTED]" });

    const form = new FormData();
    form.set("title", "Foto");
    form.set("password", "secret");
    form.set("file", new File(["abc"], "photo.jpg", { type: "image/jpeg" }));
    const sanitizedForm = sanitizeAuditData(form) as Record<string, unknown>;
    const uploadedFile = sanitizedForm.file as Record<string, unknown>;
    expect(sanitizedForm.title).toBe("Foto");
    expect(sanitizedForm.password).toBe("[REDACTED]");
    expect(uploadedFile.filename).toBe("photo.jpg");
    expect(uploadedFile.type).toBe("image/jpeg");

    const long = "a".repeat(2500);
    const truncated = sanitizeAuditData(long) as string;
    expect(truncated.length).toBeLessThan(2100);
    expect(truncated.endsWith("[TRUNCATED]")).toBe(true);
  });

  test("handles circular references and oversized arrays without hanging", () => {
    const node: Record<string, unknown> = { name: "root" };
    node.self = node;
    const circular = sanitizeAuditData(node) as Record<string, unknown>;
    expect(circular.name).toBe("root");
    expect(circular.self).toBe("[CIRCULAR]");

    const list = sanitizeAuditData(Array.from({ length: 45 }, (_, i) => i)) as unknown[];
    expect(list.length).toBe(41);
    expect(list[40]).toBe("[TRUNCATED]");
  });
});

describe("audit GET spam detection", () => {
  beforeEach(() => {
    resetAuditSpamTracker();
  });

  test("tracks sliding window and flags only after more than 5 GETs in 10 seconds", () => {
    const key = "user-1";
    const start = 1_000_000;
    for (let i = 1; i <= AUDIT_GET_SPAM_THRESHOLD; i += 1) {
      expect(trackGetRequest(key, start + i)).toBe(i);
    }
    expect(trackGetRequest(key, start + 6)).toBe(AUDIT_GET_SPAM_THRESHOLD + 1);

    // Window slides: requests older than 10s are dropped.
    const later = start + 6 + AUDIT_GET_SPAM_WINDOW_MS + 1;
    expect(trackGetRequest(key, later)).toBe(1);
  });

  test("buckets are independent per caller", () => {
    for (let i = 0; i < AUDIT_GET_SPAM_THRESHOLD; i += 1) {
      trackGetRequest("user-1", 10_000 + i);
    }
    expect(trackGetRequest("user-2", 10_100)).toBe(1);
    expect(trackGetRequest("user-1", 10_100)).toBe(AUDIT_GET_SPAM_THRESHOLD + 1);
  });

  test("caps tracked buckets under high-cardinality traffic", () => {
    for (let i = 0; i < 6_000; i += 1) {
      trackGetRequest(`caller-${i}`, 50_000 + i);
    }
    expect(getAuditSpamTrackerSize()).toBeLessThanOrEqual(5000);
    expect(trackGetRequest("caller-5999", 56_100)).toBe(2);
  });
});

describe("audit helpers", () => {
  test("ignores noisy health endpoint paths", () => {
    expect(isAuditIgnoredPath("/api/v1/health")).toBe(true);
    expect(isAuditIgnoredPath("/api/v1/health/")).toBe(true);
    expect(isAuditIgnoredPath("/api/v1/health/details")).toBe(false);
    expect(isAuditIgnoredPath("/api/v1/audit-logs")).toBe(false);
  });

  test("normalizes status codes from Elysia response context", () => {
    expect(statusCodeFromSet({ status: 201 })).toBe(201);
    expect(statusCodeFromSet({ status: "404" })).toBe(404);
    expect(statusCodeFromSet(undefined)).toBe(200);
  });

  test("runAuditSafely swallows logging failures and reports them", async () => {
    const errors: unknown[] = [];
    await expect(
      runAuditSafely(async () => {
        throw new Error("db unavailable");
      }, (err) => errors.push(err))
    ).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe("db unavailable");

    let ran = false;
    await runAuditSafely(async () => {
      ran = true;
    });
    expect(ran).toBe(true);
  });
});
