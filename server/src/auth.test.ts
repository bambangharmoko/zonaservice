import { describe, expect, test } from "bun:test";
import { buildSessionCookieAndBody, hashOtp, hashPassword, signAccessToken, toSessionResponse, verifyAccessToken, verifyPassword } from "./auth";

describe("auth helpers", () => {
  test("hashes and verifies passwords", async () => {
    const hash = await hashPassword("secret-password");
    expect(hash).not.toBe("secret-password");
    expect(await verifyPassword("secret-password", hash)).toBe(true);
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
    expect(await verifyPassword("anything", "")).toBe(false);
  });

  test("OTP hash stays compatible with public.hash_otp SQL", () => {
    expect(hashOtp("123456")).toBe("49ae68396e254b4af59b86503f951e5a");
    expect(hashOtp("123456")).not.toBe(hashOtp("654321"));
  });

  test("signs and verifies access tokens", async () => {
    const { token, exp } = await signAccessToken("11111111-1111-4111-8111-111111111111");
    expect(exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
    const verified = await verifyAccessToken(token);
    expect(verified?.id).toBe("11111111-1111-4111-8111-111111111111");
    expect(await verifyAccessToken(`${token}tampered`)).toBeNull();
  });

  test("strips refresh_token from public session responses", () => {
    const session = toSessionResponse({
      access_token: "access-token",
      refresh_token: "refresh-secret",
      token_type: "bearer",
      expires_in: 3600,
      expires_at: 9999999999,
      user: {
        id: "u1",
        email: "owner@test.local",
        user_metadata: {},
        aud: "authenticated",
        role: "authenticated",
        app_metadata: { provider: "email" },
      },
    });
    expect(session.access_token).toBe("access-token");
    expect("refresh_token" in session).toBe(false);
  });

  test("builds a refresh cookie and sanitized session response together", () => {
    const result = buildSessionCookieAndBody(
      {
        access_token: "access-token",
        refresh_token: "refresh-secret",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: 9999999999,
        user: {
          id: "u1",
          email: "owner@test.local",
          user_metadata: {},
          aud: "authenticated",
          role: "authenticated",
          app_metadata: { provider: "email" },
        },
      },
      new Request("https://dashboard.zonaservice.id/api/v1/auth/login")
    );
    expect(result.setCookie).toContain("zontra_refresh_token=refresh-secret");
    expect(result.setCookie).toContain("HttpOnly");
    expect(result.setCookie).toContain("; Secure");
    expect("refresh_token" in result.body.data.session).toBe(false);
    expect(result.body.data.session.access_token).toBe("access-token");
  });
});
