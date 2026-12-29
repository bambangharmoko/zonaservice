import { createTransport, type Transporter } from "nodemailer";
import { config } from "./config";

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatRupiah(value: unknown): string {
  const num = Number(value || 0);
  return `Rp ${Math.max(0, num).toLocaleString("id-ID")}`;
}

const BRAND_CORAL = "#EE543D";
const BRAND_DARK = "#111318";
const BRAND_MUTED = "#737373";
const BRAND_SURFACE = "#F6F6F6";
const BRAND_BORDER = "#E7E5E4";

function renderEmailShell(options: {
  preheader?: string;
  badge?: string;
  title: string;
  subtitle?: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote?: string;
}): string {
  const preheader = escapeHtml(options.preheader || options.title);
  const badge = options.badge
    ? `<span style="display:inline-block;background:#FFF1EE;color:${BRAND_CORAL};font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:6px 12px;border-radius:999px;margin-bottom:14px;">${escapeHtml(options.badge)}</span>`
    : "";
  const subtitle = options.subtitle
    ? `<p style="margin:10px 0 0;font-size:14px;line-height:1.7;color:${BRAND_MUTED};">${options.subtitle}</p>`
    : "";
  const cta = options.ctaUrl
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 0;">
        <tr>
          <td align="center" style="border-radius:12px;background:${BRAND_CORAL};">
            <a href="${escapeHtml(options.ctaUrl)}" target="_blank" rel="noopener noreferrer" style="display:block;padding:14px 24px;border-radius:12px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;text-align:center;">${escapeHtml(options.ctaLabel || "Lihat Detail")}</a>
          </td>
        </tr>
      </table>
      <p style="margin:12px 0 0;font-size:11px;line-height:1.6;color:#A8A29E;word-break:break-all;">Jika tombol tidak berfungsi, salin dan buka tautan berikut:<br />${escapeHtml(options.ctaUrl)}</p>`
    : "";
  const footerNote = options.footerNote
    ? `<p style="margin:0 0 10px;font-size:12px;line-height:1.65;color:${BRAND_MUTED};">${escapeHtml(options.footerNote)}</p>`
    : "";

  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <meta name="color-scheme" content="light only" />
    <title>${escapeHtml(options.title)}</title>
  </head>
  <body style="margin:0;padding:0;background:${BRAND_SURFACE};font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#111111;-webkit-text-size-adjust:100%;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND_SURFACE};padding:28px 14px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid ${BRAND_BORDER};border-radius:24px;overflow:hidden;">
            <tr>
              <td style="background:${BRAND_DARK};padding:24px 28px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="font-size:22px;font-weight:800;color:#ffffff;letter-spacing:-.03em;line-height:1.2;">
                      Zona<span style="color:${BRAND_CORAL};">Service</span>
                    </td>
                    <td align="right" style="font-size:10px;font-weight:700;color:#A1A1AA;text-transform:uppercase;letter-spacing:.12em;white-space:nowrap;">
                      ZONTRA
                    </td>
                  </tr>
                  <tr>
                    <td colspan="2" style="padding-top:6px;font-size:11px;color:#A1A1AA;letter-spacing:.01em;">
                      Zona Tracking &amp; Real-Time Application
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:32px 28px 28px;">
                ${badge}
                <h1 style="margin:0;font-size:26px;line-height:1.25;letter-spacing:-.025em;color:#111111;font-weight:700;">${escapeHtml(options.title)}</h1>
                ${subtitle}
                ${options.bodyHtml}
                ${cta}
              </td>
            </tr>
            <tr>
              <td style="background:#FAFAFA;border-top:1px solid #F0F0F0;padding:20px 28px;">
                ${footerNote}
                <p style="margin:0;font-size:11px;line-height:1.7;color:#A8A29E;">
                  <strong style="color:#78716C;">Zona Service Balikpapan</strong><br />
                  Jalan Karya Mukti II No 28 RT 26, Balikpapan<br />
                  WhatsApp: +62 851-1708-1297 • Email: zonaservicebalikpapan@gmail.com
                </p>
              </td>
            </tr>
          </table>
          <p style="max-width:600px;margin:14px auto 0;font-size:10px;line-height:1.6;color:#A8A29E;text-align:center;">
            Email otomatis dari ZONTRA — Zona Tracking &amp; Real-Time Application. Mohon tidak membalas email ini.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildOtpEmailContent(
  otp: string,
  purpose: string,
  requestedEmail: string,
  ttlMinutes: number
) {
  const purposeLabel = purpose === "owner_register" ? "Registrasi Owner" : "Reset Password";
  const subject = `Kode OTP ${purposeLabel} - ZONTRA`;
  const html = renderEmailShell({
    preheader: `Kode OTP ${purposeLabel} Anda: ${otp}`,
    badge: "Verifikasi OTP",
    title: `Kode OTP ${purposeLabel}`,
    subtitle: "Gunakan kode berikut untuk melanjutkan proses keamanan akun Zona Service.",
    bodyHtml: `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;background:${BRAND_SURFACE};border:1px solid ${BRAND_BORDER};border-radius:16px;">
        <tr>
          <td style="padding:16px 18px;">
            <p style="margin:0 0 8px;font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${BRAND_MUTED};">Detail Permintaan</p>
            <p style="margin:0;font-size:13px;line-height:1.7;color:#111111;">Permintaan: <strong>${escapeHtml(purposeLabel)}</strong></p>
            <p style="margin:4px 0 0;font-size:13px;line-height:1.7;color:#111111;">Email akun/form: <strong>${escapeHtml(requestedEmail)}</strong></p>
          </td>
        </tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;background:${BRAND_DARK};border-radius:18px;">
        <tr>
          <td align="center" style="padding:24px 16px;">
            <p style="margin:0 0 10px;font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#A1A1AA;">Kode OTP</p>
            <span style="font-size:36px;line-height:1.2;font-weight:800;letter-spacing:10px;color:#ffffff;">${escapeHtml(otp)}</span>
          </td>
        </tr>
      </table>
      <p style="margin:0;font-size:13px;line-height:1.7;color:${BRAND_MUTED};">
        Kode berlaku <strong style="color:#111111;">${ttlMinutes} menit</strong> dan hanya boleh diberikan jika permintaan ini disetujui. Jangan bagikan kode ini kepada siapa pun.
      </p>`,
    footerNote: "Jika Anda tidak merasa melakukan permintaan ini, abaikan email ini.",
  });
  const text = [
    "Zona Service Balikpapan — ZONTRA",
    `Permintaan otorisasi: ${purposeLabel}`,
    `Email akun/form: ${requestedEmail}`,
    `Kode OTP: ${otp}`,
    `Kode berlaku ${ttlMinutes} menit.`,
  ].join("\n");
  return { subject, html, text };
}

export interface TicketEmailPayload {
  ticket_number?: string;
  customer_name?: string;
  customer_email?: string | null;
  device_type?: string;
  device_brand?: string;
  device_model?: string;
  service_type?: string;
  status?: string;
  created_at?: string | null;
  estimated_cost?: number | string | null;
  final_cost?: number | string | null;
  warranty_duration?: number | null;
  warranty_unit?: string | null;
  warranty_expiry?: string | null;
  approval_token?: string | null;
  unit_checks?: Record<string, unknown> | null;
}

const TICKET_STATUS_META: Record<string, { label: string; badge: string; color: string; message: string }> = {
  Diterima: {
    label: "Diterima",
    badge: "Antrean Servis",
    color: BRAND_CORAL,
    message: "Unit Anda telah kami terima dan masuk antrean servis. Kami akan mengabarkan perkembangan berikutnya.",
  },
  Diagnosa: {
    label: "Diagnosa",
    badge: "Pemeriksaan",
    color: "#D97706",
    message: "Unit Anda sedang dalam tahap pemeriksaan dan diagnosa oleh teknisi kami. Hasil pengecekan akan segera kami informasikan.",
  },
  "Menunggu Persetujuan Pelanggan": {
    label: "Menunggu Persetujuan",
    badge: "Butuh Konfirmasi",
    color: BRAND_CORAL,
    message: "Estimasi biaya perbaikan sudah siap. Mohon tinjau rincian berikut dan berikan konfirmasi persetujuan Anda agar pengerjaan dapat dilanjutkan.",
  },
  "Disetujui Pelanggan": {
    label: "Disetujui Pelanggan",
    badge: "Disetujui",
    color: "#059669",
    message: "Terima kasih, persetujuan Anda telah kami terima. Unit akan segera dijadwalkan untuk masuk tahap pengerjaan teknisi.",
  },
  "Menunggu Sparepart": {
    label: "Menunggu Sparepart",
    badge: "Menunggu Sparepart",
    color: "#D97706",
    message: "Pengerjaan unit Anda sedang menunggu ketersediaan sparepart. Kami akan segera mengabari begitu sparepart tersedia.",
  },
  Perbaikan: {
    label: "Sedang Diperbaiki",
    badge: "Dalam Pengerjaan",
    color: BRAND_CORAL,
    message: "Unit Anda sedang dalam proses perbaikan aktif oleh teknisi Zona Service. Kami akan mengabarkan perkembangan selanjutnya.",
  },
  Selesai: {
    label: "Selesai",
    badge: "Lolos QC",
    color: "#059669",
    message: "Perbaikan unit Anda telah selesai dan lolos pemeriksaan Quality Control. Unit akan segera masuk tahap siap diambil.",
  },
  "Siap diAmbil": {
    label: "Siap Diambil",
    badge: "Siap Diambil",
    color: "#059669",
    message: "Kabar baik! Unit Anda sudah siap diambil di Zona Service Balikpapan. Silakan bawa nota/tanda terima saat pengambilan.",
  },
  "Siap Diambil": {
    label: "Siap Diambil",
    badge: "Siap Diambil",
    color: "#059669",
    message: "Kabar baik! Unit Anda sudah siap diambil di Zona Service Balikpapan. Silakan bawa nota/tanda terima saat pengambilan.",
  },
  Close: {
    label: "Selesai & Diambil",
    badge: "Selesai",
    color: "#059669",
    message: "Unit Anda telah selesai diservis dan diambil. Terima kasih telah mempercayakan perbaikan kepada Zona Service Balikpapan.",
  },
  Closed: {
    label: "Selesai & Diambil",
    badge: "Selesai",
    color: "#059669",
    message: "Unit Anda telah selesai diservis dan diambil. Terima kasih telah mempercayakan perbaikan kepada Zona Service Balikpapan.",
  },
  Diambil: {
    label: "Selesai & Diambil",
    badge: "Selesai",
    color: "#059669",
    message: "Unit Anda telah selesai diservis dan diambil. Terima kasih telah mempercayakan perbaikan kepada Zona Service Balikpapan.",
  },
  Cancelled: {
    label: "Dibatalkan",
    badge: "Dibatalkan",
    color: "#DC2626",
    message: "Pengerjaan servis unit Anda dibatalkan. Silakan hubungi Admin Zona Service untuk informasi pengambilan unit.",
  },
};

function listTicketExtras(payload: TicketEmailPayload): { actionNote: string; parts: string[]; totalCost: number } {
  const checks = (payload.unit_checks || {}) as Record<string, unknown>;
  const rawParts = Array.isArray(checks._used_spareparts) ? checks._used_spareparts : [];
  const parts = rawParts
    .filter((part): part is Record<string, unknown> => Boolean(part) && typeof part === "object")
    .filter((part) => String(part.status || "approved") !== "cancelled")
    .map((part) => {
      const name = String(part.product_name || "Item").trim();
      const qty = Math.max(1, Number(part.quantity || 1));
      const price = Number(part.selling_price || 0);
      return `${name} (${qty}x${price > 0 ? ` @ ${formatRupiah(price)}` : ""})`;
    });
  const actionNote =
    typeof checks._technician_action_note === "string" ? checks._technician_action_note.trim() : "";
  const explicitTotal = Number(payload.final_cost || 0) > 0 ? Number(payload.final_cost) : Number(payload.estimated_cost || 0);
  return { actionNote, parts, totalCost: explicitTotal };
}

export function buildTicketProgressEmail(payload: TicketEmailPayload, origin: string = config.publicSiteUrl) {
  const ticket = String(payload.ticket_number || "-").trim().toUpperCase();
  const customerName = String(payload.customer_name || "Pelanggan").trim();
  const status = String(payload.status || "-").trim();
  const meta = TICKET_STATUS_META[status] || {
    label: status,
    badge: "Update Servis",
    color: BRAND_CORAL,
    message: `Status servis unit Anda saat ini: ${status}.`,
  };
  const baseUrl = String(origin || "https://zonaservice.id").replace(/\/+$/, "");
  const approvalToken = String(payload.approval_token || "").trim();
  const needsApproval = status === "Menunggu Persetujuan Pelanggan" && approvalToken.length > 0;
  const trackUrl = `${baseUrl}/track/${encodeURIComponent(ticket)}${needsApproval ? `?token=${encodeURIComponent(approvalToken)}` : ""}`;
  const subject = needsApproval
    ? `Menunggu Persetujuan Servis ${ticket} - Zona Service`
    : `Update Progres Servis ${ticket} - ${meta.label}`;
  const device = [payload.device_type, [payload.device_brand, payload.device_model].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(" — ");
  const extras = listTicketExtras(payload);
  const detailRows = [
    ["Nomor Tiket", ticket],
    ["Perangkat", device || "-"],
    ["Tipe Servis", payload.service_type || "-"],
    ...(status === "Siap diAmbil" && payload.warranty_duration != null
      ? [
          [
            "Garansi",
            Number(payload.warranty_duration) > 0
              ? `${payload.warranty_duration} ${payload.warranty_unit || "hari"}${
                  payload.warranty_expiry ? ` (s/d ${new Date(payload.warranty_expiry).toLocaleDateString("id-ID")})` : ""
                }`
              : "Tanpa Garansi",
          ],
        ]
      : []),
    ...(extras.totalCost > 0 ? [[needsApproval ? "Estimasi Biaya" : "Total Biaya", formatRupiah(extras.totalCost)]] : []),
  ];
  const rowsHtml = detailRows
    .map(
      ([label, value]) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #F0F0F0;font-size:12px;color:${BRAND_MUTED};width:42%;vertical-align:top;">${escapeHtml(label)}</td>
        <td style="padding:10px 0;border-bottom:1px solid #F0F0F0;font-size:12px;font-weight:700;color:#111111;text-align:right;vertical-align:top;">${escapeHtml(value)}</td>
      </tr>`
    )
    .join("");
  const extrasHtml =
    extras.actionNote || extras.parts.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;background:${BRAND_SURFACE};border:1px solid ${BRAND_BORDER};border-radius:16px;">
          <tr>
            <td style="padding:16px 18px;">
              ${
                extras.actionNote
                  ? `<p style="margin:0 0 8px;font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${BRAND_MUTED};">Tindakan Perbaikan</p>
                     <p style="margin:0;font-size:13px;line-height:1.65;color:#111111;">${escapeHtml(extras.actionNote)}</p>`
                  : ""
              }
              ${
                extras.parts.length > 0
                  ? `<p style="margin:${extras.actionNote ? "14px" : "0"} 0 6px;font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${BRAND_MUTED};">Rincian Komponen / Jasa</p>
                     <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.75;color:#111111;">${extras.parts
                       .map((part) => `<li>${escapeHtml(part)}</li>`)
                       .join("")}</ul>`
                  : ""
              }
            </td>
          </tr>
        </table>`
      : "";

  const html = renderEmailShell({
    preheader: `Update servis ${ticket}: ${meta.label}`,
    badge: meta.badge,
    title: "Update Progres Servis",
    subtitle: `Halo, <strong style="color:#111111;">${escapeHtml(customerName)}</strong> — berikut perkembangan terbaru unit Anda di Zona Service Balikpapan.`,
    bodyHtml: `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px;background:${BRAND_SURFACE};border:1px solid ${BRAND_BORDER};border-radius:16px;">
        <tr>
          <td style="padding:16px 18px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td style="padding-bottom:12px;">
                  <span style="font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${BRAND_MUTED};">Status Saat Ini</span>
                </td>
                <td align="right" style="padding-bottom:12px;">
                  <span style="display:inline-block;background:#ffffff;border:1px solid ${BRAND_BORDER};border-radius:999px;padding:6px 12px;font-size:12px;font-weight:700;color:${meta.color};">${escapeHtml(meta.label)}</span>
                </td>
              </tr>
            </table>
            <p style="margin:0 0 14px;font-size:13px;line-height:1.7;color:#111111;">${escapeHtml(meta.message)}</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rowsHtml}</table>
          </td>
        </tr>
      </table>
      ${extrasHtml}
      ${
        needsApproval
          ? `<p style="margin:20px 0 0;font-size:13px;line-height:1.7;color:${BRAND_MUTED};">Silakan klik tombol di bawah untuk menyetujui atau membatalkan perbaikan melalui halaman verifikasi resmi Zona Service.</p>`
          : `<p style="margin:20px 0 0;font-size:13px;line-height:1.7;color:${BRAND_MUTED};">Pantau progres servis unit Anda secara real-time melalui halaman pelacakan resmi Zona Service.</p>`
      }`,
    ctaLabel: needsApproval ? "Konfirmasi Persetujuan" : "Lihat Progres Servis",
    ctaUrl: trackUrl,
    footerNote: needsApproval
      ? "Tautan konfirmasi ini bersifat rahasia dan hanya berlaku untuk tiket Anda."
      : "Simpan email ini atau bagikan tautan pelacakan kepada keluarga Anda.",
  });

  const textLines = [
    "Zona Service Balikpapan — Update Progres Servis",
    `Halo, ${customerName}`,
    "",
    meta.message,
    "",
    ...detailRows.map(([label, value]) => `${label}: ${value}`),
    ...(extras.actionNote ? ["", `Tindakan: ${extras.actionNote}`] : []),
    ...(extras.parts.length ? [`Komponen/Jasa: ${extras.parts.join(", ")}`] : []),
    "",
    `${needsApproval ? "Konfirmasi persetujuan" : "Lihat progres servis"}: ${trackUrl}`,
  ];
  return { subject, html, text: textLines.join("\n") };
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

export interface OutgoingMail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export async function sendMail(message: OutgoingMail): Promise<{ provider: "smtp" | "resend" }> {
  const provider = getEmailProviderMode();

  if (provider === "smtp") {
    try {
      await getSmtpTransport().sendMail({
        from: config.smtpFrom,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
      });
      return { provider: "smtp" };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`Gagal mengirim email via SMTP: ${detail}`);
    }
  }

  if (provider === "resend") {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.resendApiKey}` },
      body: JSON.stringify({
        from: config.resendFrom,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    });
    if (!res.ok) {
      const detail = await res.text();
      console.error("[Email] Resend error:", detail);
      throw new Error(`Gagal mengirim email via Resend (${res.status})`);
    }
    return { provider: "resend" };
  }

  throw new Error("Konfigurasi email belum tersedia. Set SMTP_HOST atau RESEND_API_KEY.");
}

export async function sendOtpEmail(
  otp: string,
  purpose: string,
  requestedEmail: string,
  ttlMinutes: number
): Promise<void> {
  const content = buildOtpEmailContent(otp, purpose, requestedEmail, ttlMinutes);
  try {
    await sendMail({
      to: config.ownerAuthEmail,
      subject: content.subject,
      html: content.html,
      text: content.text,
    });
  } catch (err) {
    console.error("[OTP] email error:", err instanceof Error ? err.message : err);
    throw new Error("Gagal mengirim email OTP");
  }
}
