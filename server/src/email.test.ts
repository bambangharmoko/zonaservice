import { describe, expect, test } from "bun:test";
import { buildOtpEmailContent, buildSmtpTransportOptions, escapeHtml } from "./email";

describe("OTP email helpers", () => {
  test("escapes HTML and renders the OTP email content", () => {
    expect(escapeHtml('<script>"&\'')).toBe("&lt;script&gt;&quot;&amp;&#39;");
    const content = buildOtpEmailContent("123456", "password_reset", "a<b>@example.com", 10);
    expect(content.subject).toBe("Kode OTP Reset Password - ZONTRA");
    expect(content.html).toContain("123456");
    expect(content.html).toContain("a&lt;b&gt;@example.com");
    expect(content.html).not.toContain("a<b>@example.com");
    expect(content.text).toContain("Email akun/form: a<b>@example.com");
  });

  test("builds SMTP transport options for STARTTLS and implicit TLS", () => {
    const starttls = buildSmtpTransportOptions({
      host: "stalwart",
      port: 587,
      secure: false,
      requireTls: true,
      user: "no-reply@zonaservice.id",
      pass: "secret",
      rejectUnauthorized: true,
    });
    expect(starttls.secure).toBe(false);
    expect(starttls.requireTLS).toBe(true);
    expect(starttls.auth).toEqual({ user: "no-reply@zonaservice.id", pass: "secret" });

    const implicitTls = buildSmtpTransportOptions({
      host: "stalwart",
      port: 465,
      secure: true,
      requireTls: true,
      user: "",
      pass: "",
      rejectUnauthorized: false,
    });
    expect(implicitTls.secure).toBe(true);
    expect(implicitTls.requireTLS).toBeUndefined();
    expect(implicitTls.auth).toBeUndefined();
    expect(implicitTls.tls.rejectUnauthorized).toBe(false);
  });
});
