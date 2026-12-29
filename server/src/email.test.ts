import { describe, expect, test } from "bun:test";
import { buildOtpEmailContent, buildSmtpTransportOptions, buildTicketProgressEmail, escapeHtml } from "./email";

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

  test("builds landing-styled ticket progress email with approval link", () => {
    const email = buildTicketProgressEmail(
      {
        ticket_number: "L26001",
        customer_name: "Jaki <Test>",
        status: "Menunggu Persetujuan Pelanggan",
        device_type: "Laptop",
        device_brand: "Asus",
        device_model: "TUF",
        service_type: "Install OS",
        approval_token: "tok_abc",
        estimated_cost: 100000,
        unit_checks: {
          _technician_action_note: "Install ulang sistem operasi",
          _used_spareparts: [{ product_name: "Lisensi Windows", quantity: 1, selling_price: 150000, status: "approved" }],
        },
      },
      "https://zonaservice.id"
    );
    expect(email.subject).toContain("Menunggu Persetujuan Servis L26001");
    expect(email.html).toContain("Zona<span style=\"color:#EE543D;\">Service</span>");
    expect(email.html).toContain("https://zonaservice.id/track/L26001?token=tok_abc");
    expect(email.html).toContain("Install ulang sistem operasi");
    expect(email.html).toContain("Lisensi Windows");
    expect(email.html).toContain("Jaki &lt;Test&gt;");
    expect(email.text).toContain("https://zonaservice.id/track/L26001?token=tok_abc");
  });
});
