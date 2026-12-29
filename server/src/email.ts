import { createTransport, type Transporter } from "nodemailer";
import { config } from "./config";

export function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildOtpEmailContent(
  otp: string,
  purpose: string,
  requestedEmail: string,
  ttlMinutes: number
) {
  const purposeLabel = purpose === "owner_register" ? "Registrasi Owner" : "Reset Password";
  const subject = `Kode OTP ${purposeLabel} - ZONTRA`;
  const html = `<div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #111827;">
        <h2 style="color: #2563EB; margin: 0 0 16px;">ZONTRA — Zona Service Balikpapan</h2>
        <p>Permintaan otorisasi: <strong>${purposeLabel}</strong></p>
        <p>Email akun/form: <strong>${escapeHtml(requestedEmail)}</strong></p>
        <div style="background:#eff6ff;padding:22px;text-align:center;border-radius:8px;margin:22px 0;border:1px solid #bfdbfe;">
          <span style="font-size:32px;font-weight:700;letter-spacing:8px;color:#2563EB;">${escapeHtml(otp)}</span>
        </div>
        <p style="color:#4b5563;font-size:14px;">Kode berlaku ${ttlMinutes} menit dan hanya boleh diberikan jika permintaan ini disetujui.</p>
      </div>`;
  const text = [
    "ZONTRA — Zona Service Balikpapan",
    `Permintaan otorisasi: ${purposeLabel}`,
    `Email akun/form: ${requestedEmail}`,
    `Kode OTP: ${otp}`,
    `Kode berlaku ${ttlMinutes} menit.`,
  ].join("\n");
  return { subject, html, text };
}

export function getEmailProviderMode(): "smtp" | "resend" | "none" {
  if (config.smtpHost) return "smtp";
  if (config.resendApiKey) return "resend";
  return "none";
}

export function buildSmtpTransportOptions(options: {
  host: string;
  port: number;
  secure: boolean;
  requireTls: boolean;
  user: string;
  pass: string;
  rejectUnauthorized: boolean;
}) {
  return {
    host: options.host,
    port: options.port,
    secure: options.secure,
    requireTLS: options.secure ? undefined : options.requireTls,
    auth: options.user ? { user: options.user, pass: options.pass } : undefined,
    tls: { rejectUnauthorized: options.rejectUnauthorized },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  };
}

let smtpTransport: Transporter | null = null;

function getSmtpTransport(): Transporter {
  if (!smtpTransport) {
    smtpTransport = createTransport(
      buildSmtpTransportOptions({
        host: config.smtpHost,
        port: config.smtpPort,
        secure: config.smtpSecure,
        requireTls: config.smtpRequireTls,
        user: config.smtpUser,
        pass: config.smtpPass,
        rejectUnauthorized: config.smtpRejectUnauthorized,
      })
    );
  }
  return smtpTransport;
}

export async function sendOtpEmail(
  otp: string,
  purpose: string,
  requestedEmail: string,
  ttlMinutes: number
): Promise<void> {
  const content = buildOtpEmailContent(otp, purpose, requestedEmail, ttlMinutes);
  const provider = getEmailProviderMode();

  if (provider === "smtp") {
    try {
      await getSmtpTransport().sendMail({
        from: config.smtpFrom,
        to: config.ownerAuthEmail,
        subject: content.subject,
        html: content.html,
        text: content.text,
      });
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[OTP] SMTP error:", message);
      throw new Error("Gagal mengirim email OTP via SMTP");
    }
  }

  if (provider === "resend") {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.resendApiKey}` },
      body: JSON.stringify({
        from: config.resendFrom,
        to: [config.ownerAuthEmail],
        subject: content.subject,
        html: content.html,
        text: content.text,
      }),
    });
    if (!res.ok) {
      console.error("[OTP] Resend error:", await res.text());
      throw new Error("Gagal mengirim email OTP");
    }
    return;
  }

  throw new Error("Konfigurasi email belum tersedia. Set SMTP_HOST atau RESEND_API_KEY.");
}
