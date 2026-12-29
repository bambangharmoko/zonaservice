import { describe, expect, test } from "bun:test";
import {
  buildClearRefreshTokenCookie,
  buildRefreshTokenCookie,
  getCookieValue,
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE_PATH,
} from "./authCookies";

describe("refresh token HttpOnly cookie helpers", () => {
  test("builds an HttpOnly cookie and only sets Secure on HTTPS requests", () => {
    const httpReq = new Request("http://localhost/api/v1/auth/login");
    const httpCookie = buildRefreshTokenCookie("tok_abc", httpReq, 3600);
    expect(httpCookie).toContain(`${REFRESH_TOKEN_COOKIE}=tok_abc`);
    expect(httpCookie).toContain("HttpOnly");
    expect(httpCookie).toContain("SameSite=Lax");
    expect(httpCookie).toContain(`Path=${REFRESH_TOKEN_COOKIE_PATH}`);
    expect(httpCookie).toContain("Max-Age=3600");
    expect(httpCookie).not.toContain("Secure");

    const httpsReq = new Request("http://api.local/api/v1/auth/login", {
      headers: { "x-forwarded-proto": "https" },
    });
    expect(buildRefreshTokenCookie("tok_https", httpsReq, 60)).toContain("; Secure");

    const productionHostReq = new Request("http://dashboard.zonaservice.id/api/v1/auth/login");
    expect(buildRefreshTokenCookie("tok_prod", productionHostReq, 60)).toContain("; Secure");

    const cfVisitorReq = new Request("http://localhost/api/v1/auth/login", {
      headers: { "cf-visitor": '{"scheme":"https"}' },
    });
    expect(buildRefreshTokenCookie("tok_cf", cfVisitorReq, 60)).toContain("; Secure");
  });

  test("clears the cookie with Max-Age=0", () => {
    const cookie = buildClearRefreshTokenCookie(new Request("https://api.local/api/v1/auth/logout"));
    expect(cookie).toContain(`${REFRESH_TOKEN_COOKIE}=;`);
    expect(cookie).toContain("Max-Age=0");
    expect(cookie).toContain("HttpOnly");
  });

  test("reads the cookie value from a multi-cookie header", () => {
    const req = new Request("http://localhost/api/v1/auth/refresh", {
      headers: { cookie: `theme=dark; ${REFRESH_TOKEN_COOKIE}=abc%2F123; other=1` },
    });
    expect(getCookieValue(req, REFRESH_TOKEN_COOKIE)).toBe("abc/123");
    expect(getCookieValue(req, "missing")).toBeNull();
    expect(getCookieValue(new Request("http://localhost/"), REFRESH_TOKEN_COOKIE)).toBeNull();
  });
});
