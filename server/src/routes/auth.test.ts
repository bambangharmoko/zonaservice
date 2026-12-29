import { describe, expect, test } from "bun:test";
import { authRoutes } from "./auth";

describe("authRoutes public registration policy", () => {
  test("self-registration is disabled with 403 REGISTRATION_DISABLED", async () => {
    const res = await authRoutes.handle(
      new Request("http://localhost/api/v1/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "self@example.com",
          username: "selfuser",
          full_name: "Self User",
          password: "password123",
        }),
      })
    );
    expect(res.status).toBe(403);
    const body = (await res.json()) as { data: null; error: { code: string; status: number } };
    expect(body.data).toBeNull();
    expect(body.error.code).toBe("REGISTRATION_DISABLED");
    expect(body.error.status).toBe(403);
  });

  test("owner create-user endpoint requires authentication", async () => {
    const res = await authRoutes.handle(
      new Request("http://localhost/api/v1/auth/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "staff@example.com",
          username: "staffuser",
          full_name: "Staff User",
          password: "password123",
          role: "technician",
        }),
      })
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("UNAUTHENTICATED");
  });
});
