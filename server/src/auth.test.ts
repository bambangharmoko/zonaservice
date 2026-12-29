import { describe, expect, test } from "bun:test";
import { hashOtp, hashPassword, signAccessToken, verifyAccessToken, verifyPassword } from "./auth";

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


});
