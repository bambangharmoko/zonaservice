import { describe, expect, test } from "bun:test";
import { emailLogRoutes } from "./emailLogs";

describe("emailLogRoutes access control", () => {
  test("returns 401 without a bearer token", async () => {
    const res = await emailLogRoutes.handle(new Request("http://localhost/api/v1/email-logs?order_id=invalid"));
    expect(res.status).toBe(401);
    const body = (await res.json()) as { data: null; error: { code: string } };
    expect(body.error.code).toBe("UNAUTHENTICATED");
  });
});
