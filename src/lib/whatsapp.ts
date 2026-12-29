import { getPublicUrl } from "@/lib/appUrls";

/**
 * Utility to launch WhatsApp cleanly (encoded exactly ONCE) + generate
 * status-aware customer chat templates and deduplicated unit names.
 */

function toSafeText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) {
    return value.map((v) => toSafeText(v)).filter(Boolean).join(", ");
  }
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "")
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join(", ");
  }
  return String(value).trim();
}

/**
 * Normalizes raw message text so accidental single-layer pre-encoding cannot
 * produce double-encoded `%20` / `%0A` strings inside WhatsApp.
 */
export function normalizeWhatsAppRawText(text: string = ""): string {
  const raw = String(text ?? "");
  if (!raw) return "";
  const looksPreEncoded =
    !/[\s\n]/.test(raw) && /%(?:20|0A|2C|3A|2F|F0)/i.test(raw);
  if (looksPreEncoded) {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

export function formatWhatsAppPhoneNumber(phone: string): string {
  const cleanPhone = String(phone || "").replace(/\D/g, "");
  if (!cleanPhone) return "";
  return cleanPhone.startsWith("0") ? "62" + cleanPhone.slice(1) : cleanPhone;
}

export function buildWhatsAppSendUrls(phone: string, text: string = ""): {
  formattedPhone: string;
  rawText: string;
  nativeAppUrl: string;
  webFallbackUrl: string;
  waMeUrl: string;
} {
  const formattedPhone = formatWhatsAppPhoneNumber(phone);
  const rawText = normalizeWhatsAppRawText(text);
  const encodedText = encodeURIComponent(rawText);

  return {
    formattedPhone,
    rawText,
    nativeAppUrl: `whatsapp://send?phone=${formattedPhone}&text=${encodedText}`,
    webFallbackUrl: `https://web.whatsapp.com/send?phone=${formattedPhone}&text=${encodedText}`,
    waMeUrl: `https://wa.me/${formattedPhone}?text=${encodedText}`,
  };
}

/**
 * Joins brand and model cleanly without repeating identical tokens (e.g. "Asus" + "Asus" -> "Asus",
 * or "Asus" + "Asus ROG Strix" -> "Asus ROG Strix").
 */
export function formatDeviceUnitName(
  brand?: unknown,
  model?: unknown,
  deviceType?: unknown
): string {
  const cleanBrand = toSafeText(brand);
  const cleanModel = toSafeText(model);
  const cleanType = toSafeText(deviceType);

  if (cleanBrand && cleanModel) {
    const lowBrand = cleanBrand.toLowerCase();
    const lowModel = cleanModel.toLowerCase();
    if (lowModel === lowBrand) return cleanBrand;
    if (
      lowModel.startsWith(`${lowBrand} `) ||
      lowModel.startsWith(`${lowBrand}-`) ||
      lowModel.startsWith(`${lowBrand}/`)
    ) {
      return cleanModel;
    }
    return `${cleanBrand} ${cleanModel}`;
  }

  return cleanBrand || cleanModel || cleanType || "-";
}

export interface WhatsAppTicketInput {
  ticket_number?: string | null;
  customer_name?: string | null;
  status?: string | null;
  created_at?: string | null;
  service_type?: string | null;
  device_brand?: string | null;
  device_model?: string | null;
  device_type?: string | null;
  unit_condition?: unknown;
  unit_accessories?: unknown;
  estimated_cost?: number | null;
  final_cost?: number | null;
  cancellation_reason?: string | null;
  cancel_reason?: string | null;
  approval_token?: string | null;
  warranty_duration?: number | null;
  warranty_unit?: string | null;
  warranty_expiry?: string | null;
  damage_description?: string | null;
  problem_explanation?: string | null;
  unit_checks?: Record<string, any> | null;
}

export interface WhatsAppEstimateItemInput {
  product_name: string;
  quantity?: number;
  selling_price?: number;
  status?: string | null;
}

export function buildServiceWhatsAppMessage(
  order: WhatsAppTicketInput,
  options: {
    origin?: string;
    ticketSpareparts?: WhatsAppEstimateItemInput[];
  } = {}
): string {
  const origin = (
    options.origin ??
    (typeof window !== "undefined" ? getPublicUrl("/") : "https://zonaservice.id/")
  ).replace(/\/+$/, "");
  const ticketNo = toSafeText(order.ticket_number) || "-";
  const customerName = toSafeText(order.customer_name) || "Pelanggan";
  const statusRaw = toSafeText(order.status) || "-";
  const statusKey = statusRaw.toLowerCase();
  const unitName = formatDeviceUnitName(order.device_brand, order.device_model, order.device_type);
  const trackUrl = `${origin}/track/${ticketNo}`;
  const approvalUrl = order.approval_token
    ? `${trackUrl}?token=${encodeURIComponent(order.approval_token)}`
    : trackUrl;

  const entryDate = (() => {
    if (!order.created_at) return "-";
    const d = new Date(order.created_at);
    return Number.isNaN(d.getTime()) ? String(order.created_at) : d.toLocaleDateString("id-ID");
  })();

  const checks = (order.unit_checks || {}) as Record<string, any>;
  const sparepartsSource: WhatsAppEstimateItemInput[] =
    options.ticketSpareparts ||
    (Array.isArray(checks._used_spareparts) ? checks._used_spareparts : []);
  const activeParts = sparepartsSource.filter((p) => p && p.status !== "cancelled");
  const partsTotal = activeParts.reduce(
    (sum, p) => sum + Number(p.selling_price || 0) * Math.max(1, Number(p.quantity || 1)),
    0
  );
  const legacyLabor = Number(checks._service_labor_cost || 0);
  const totalCost =
    Number(order.final_cost || 0) > 0
      ? Number(order.final_cost)
      : activeParts.length > 0
        ? partsTotal + legacyLabor
        : Number(order.estimated_cost ?? legacyLabor ?? 0);

  const partsSummary = activeParts
    .map((p) => `• ${p.product_name} (${Math.max(1, Number(p.quantity || 1))}x)`)
    .join("\n");
  const actionNote = toSafeText(checks._technician_action_note);

  // 1. Diterima (Penerimaan awal lengkap)
  if (statusKey === "diterima") {
    return [
      `Halo *${customerName}*, terima kasih telah mempercayakan perbaikan unit Anda di *Zona Service*. Berikut adalah rangkuman detail tiket penerimaan servis Anda:`,
      "",
      `🧾 *Nomor Tiket:* ${ticketNo}`,
      `📅 *Tanggal Masuk:* ${entryDate}`,
      `🔧 *Tipe Servis:* ${toSafeText(order.service_type) || "-"}`,
      `💻 *Unit:* ${unitName}`,
      `⚠️ *Kondisi Unit:* ${toSafeText(order.unit_condition) || "-"}`,
      `🎒 *Kelengkapan:* ${toSafeText(order.unit_accessories) || "-"}`,
      `📌 *Status Saat Ini:* ${statusRaw}`,
      "",
      `🔍 *Pantau Status Servis Real-Time:*`,
      `👉 ${trackUrl}`,
      "",
      `Kami akan segera menginformasikan hasil pengecekan lebih lanjut. Terima kasih! 🙏`,
    ].join("\n");
  }

  // 2. Diagnosa
  if (statusKey === "diagnosa") {
    return [
      `Halo *${customerName}*, kami informasikan bahwa unit Anda saat ini sedang dalam tahap *pemeriksaan / diagnosa* oleh teknisi kami.`,
      "",
      `🧾 *Nomor Tiket:* ${ticketNo}`,
      `💻 *Unit:* ${unitName}`,
      `📌 *Status Saat Ini:* ${statusRaw}`,
      "",
      `Hasil pengecekan dan estimasi biaya perbaikan akan segera kami informasikan setelah diagnosa selesai.`,
      `🔍 *Pantau Status Servis:* ${trackUrl}`,
    ].join("\n");
  }

  // 3. Menunggu Persetujuan Pelanggan
  if (statusKey === "menunggu persetujuan pelanggan") {
    const lines = [
      `Halo *${customerName}*, proses diagnosa untuk unit Anda telah selesai. Berikut rincian estimasi tindakan perbaikan dan biayanya untuk dapat Anda konfirmasi:`,
      "",
      `🧾 *Nomor Tiket:* ${ticketNo}`,
      `💻 *Unit:* ${unitName}`,
      `📌 *Status Saat Ini:* ${statusRaw}`,
    ];
    if (partsSummary) {
      lines.push("", `🛠️ *Rincian Tindakan / Sparepart:*`, partsSummary);
    } else if (actionNote) {
      lines.push(`🛠️ *Tindakan Perbaikan:* ${actionNote}`);
    }
    if (totalCost > 0) {
      lines.push(`💰 *Estimasi Total Biaya:* Rp ${totalCost.toLocaleString("id-ID")}`);
    }
    lines.push(
      "",
      `Silakan tinjau dan berikan persetujuan agar pengerjaan dapat langsung kami lanjutkan melalui link berikut:`,
      `👉 ${approvalUrl}`,
      "",
      `Terima kasih atas konfirmasinya! 🙏`
    );
    return lines.join("\n");
  }

  // 4. Disetujui Pelanggan
  if (statusKey === "disetujui pelanggan") {
    return [
      `Halo *${customerName}*, konfirmasi persetujuan perbaikan Anda telah kami terima. Unit Anda sedang kami siapkan dan jadwalkan untuk masuk tahap pengerjaan oleh teknisi.`,
      "",
      `🧾 *Nomor Tiket:* ${ticketNo}`,
      `💻 *Unit:* ${unitName}`,
      `📌 *Status Saat Ini:* ${statusRaw}`,
      "",
      `🔍 *Pantau Progres Pengerjaan:* ${trackUrl}`,
      `Terima kasih! 🙏`,
    ].join("\n");
  }

  // 5. Menunggu Sparepart
  if (statusKey === "menunggu sparepart") {
    return [
      `Halo *${customerName}*, kami informasikan bahwa pengerjaan unit Anda saat ini berstatus *Menunggu Sparepart* sambil menunggu ketersediaan/kedatangan suku cadang yang diperlukan.`,
      "",
      `🧾 *Nomor Tiket:* ${ticketNo}`,
      `💻 *Unit:* ${unitName}`,
      `📌 *Status Saat Ini:* ${statusRaw}`,
      "",
      `Tim kami akan segera mengabari begitu sparepart tiba dan perbaikan langsung dilanjutkan.`,
      `🔍 *Pantau Status Servis:* ${trackUrl}`,
    ].join("\n");
  }

  // 6. Perbaikan / Dalam Pengerjaan
  if (statusKey === "perbaikan" || statusKey === "dalam pengerjaan") {
    const lines = [
      `Halo *${customerName}*, unit Anda saat ini sedang dalam *proses perbaikan aktif* oleh teknisi *Zona Service*.`,
      "",
      `🧾 *Nomor Tiket:* ${ticketNo}`,
      `💻 *Unit:* ${unitName}`,
      `📌 *Status Saat Ini:* ${statusRaw}`,
    ];
    if (partsSummary) {
      lines.push("", `🛠️ *Tindakan / Komponen:*`, partsSummary);
    } else if (actionNote) {
      lines.push(`🛠️ *Tindakan:* ${actionNote}`);
    }
    lines.push("", `🔍 *Pantau Status Servis Real-Time:* ${trackUrl}`);
    return lines.join("\n");
  }

  // 7. Selesai (Perbaikan selesai & lolos Quality Control / QC, menuju Siap Diambil)
  if (statusKey === "selesai") {
    const lines = [
      `Halo *${customerName}*, perbaikan unit Anda di *Zona Service Balikpapan* telah *selesai* dan dinyatakan lolos pemeriksaan *Quality Control (QC)*.`,
      "",
      `🧾 *Nomor Tiket:* ${ticketNo}`,
      `💻 *Unit:* ${unitName}`,
      `📌 *Status Saat Ini:* ${statusRaw} (Lolos QC)`,
    ];
    if (partsSummary) {
      lines.push("", `🛠️ *Rincian Perbaikan:*`, partsSummary);
    } else if (actionNote) {
      lines.push(`🛠️ *Ringkasan Tindakan:* ${actionNote}`);
    }
    lines.push(
      "",
      `Tim kami sedang menyelesaikan pengecekan akhir & ketentuan garansi agar unit segera masuk tahap *Siap Diambil*.`,
      `🔍 *Pantau Status Servis:* ${trackUrl}`
    );
    return lines.join("\n");
  }

  // 8. Siap Diambil (Tahap Akhir — unit siap diambil / diserahkan)
  if (statusKey === "siap diambil" || statusKey === "siap_diambil") {
    const wDuration =
      typeof order.warranty_duration === "number"
        ? order.warranty_duration
        : typeof checks._warranty_duration === "number"
          ? checks._warranty_duration
          : null;
    const wUnit = order.warranty_unit || checks._warranty_unit || "hari";
    const wExpiry = order.warranty_expiry || checks._warranty_expiry || null;

    const lines = [
      `Halo *${customerName}*, kabar baik! Unit Anda telah memasuki tahap akhir *Siap Diambil* di *Zona Service Balikpapan*.`,
      "",
      `🧾 *Nomor Tiket:* ${ticketNo}`,
      `💻 *Unit:* ${unitName}`,
      `📌 *Status Saat Ini:* Siap Diambil`,
    ];
    if (partsSummary) {
      lines.push("", `🛠️ *Rincian Perbaikan:*`, partsSummary);
    } else if (actionNote) {
      lines.push(`🛠️ *Ringkasan Tindakan:* ${actionNote}`);
    }
    if (totalCost > 0) {
      lines.push(`💰 *Total Biaya Servis:* Rp ${totalCost.toLocaleString("id-ID")}`);
    }
    if (wDuration !== null) {
      lines.push(
        wDuration > 0
          ? `🛡️ *Garansi Servis:* ${wDuration} ${wUnit}${
              wExpiry ? ` (berlaku s/d ${new Date(wExpiry).toLocaleDateString("id-ID")})` : ""
            }`
          : `🛡️ *Garansi Servis:* Tanpa Garansi`
      );
    }
    lines.push("", `🔍 *Detail & Bukti Tiket:* ${trackUrl}`, `Unit sudah siap diambil, kami tunggu kedatangannya! 🙏`);
    return lines.join("\n");
  }

  // 8. Diambil / Close / Closed
  if (statusKey === "diambil" || statusKey === "close" || statusKey === "closed") {
    const wDuration =
      typeof order.warranty_duration === "number"
        ? order.warranty_duration
        : typeof checks._warranty_duration === "number"
          ? checks._warranty_duration
          : 0;
    const wUnit = order.warranty_unit || checks._warranty_unit || "hari";
    const wExpiry = order.warranty_expiry || checks._warranty_expiry || null;

    const lines = [
      `Halo *${customerName}*, terima kasih telah mengambil unit dan mempercayakan perbaikan kepada *Zona Service Balikpapan*.`,
      "",
      `🧾 *Nomor Tiket:* ${ticketNo}`,
      `💻 *Unit:* ${unitName}`,
      `📌 *Status:* ${statusRaw}`,
    ];
    if (wDuration > 0) {
      lines.push(
        `🛡️ *Info Garansi Servis:* ${wDuration} ${wUnit}${
          wExpiry ? ` (berlaku s/d ${new Date(wExpiry).toLocaleDateString("id-ID")})` : ""
        }`
      );
    }
    lines.push("", `🔍 *Detail Riwayat Tiket:* ${trackUrl}`, `Jika ada kendala kembali, silakan hubungi kami kapan saja. 🙏`);
    return lines.join("\n");
  }

  // 9. Cancel / Cancelled / Dibatalkan
  if (statusKey === "cancel" || statusKey === "cancelled" || statusKey === "dibatalkan") {
    const reason =
      toSafeText(order.cancellation_reason) ||
      toSafeText(order.cancel_reason) ||
      toSafeText(checks._cancellation_reason);

    const lines = [
      `Halo *${customerName}*, kami menginformasikan bahwa tiket servis Anda saat ini berstatus *Dibatalkan (${statusRaw})*.`,
      "",
      `🧾 *Nomor Tiket:* ${ticketNo}`,
      `💻 *Unit:* ${unitName}`,
    ];
    if (reason) {
      lines.push(`📝 *Keterangan:* ${reason}`);
    }
    lines.push(
      "",
      `Silakan mengambil unit Anda kembali di toko kami pada jam operasional.`,
      `🔍 *Detail Tiket:* ${trackUrl}`,
      `Terima kasih atas pengertiannya. 🙏`
    );
    return lines.join("\n");
  }

  // 10. Safe fallback for any other status
  return [
    `Halo *${customerName}*, berikut pembaruan informasi tiket servis Anda di *Zona Service*:`,
    "",
    `🧾 *Nomor Tiket:* ${ticketNo}`,
    `💻 *Unit:* ${unitName}`,
    `📌 *Status Saat Ini:* ${statusRaw}`,
    "",
    `🔍 *Pantau Status Servis:* ${trackUrl}`,
    `Terima kasih! 🙏`,
  ].join("\n");
}

export function openDirectWhatsApp(phone: string, text: string = "") {
  const { nativeAppUrl, webFallbackUrl } = buildWhatsAppSendUrls(phone, text);

  let appOpened = false;

  const handleBlur = () => {
    appOpened = true;
    cleanup();
  };

  const handleVisibilityChange = () => {
    if (document.hidden) {
      appOpened = true;
      cleanup();
    }
  };

  const cleanup = () => {
    window.removeEventListener("blur", handleBlur);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
  };

  window.addEventListener("blur", handleBlur);
  document.addEventListener("visibilitychange", handleVisibilityChange);

  // 1. Prioritize native WhatsApp Desktop / Mobile application
  try {
    const hiddenLink = document.createElement("a");
    hiddenLink.href = nativeAppUrl;
    hiddenLink.style.display = "none";
    document.body.appendChild(hiddenLink);
    hiddenLink.click();
    setTimeout(() => {
      if (document.body.contains(hiddenLink)) {
        document.body.removeChild(hiddenLink);
      }
    }, 500);
  } catch {
    try {
      window.location.assign(nativeAppUrl);
    } catch {
      window.location.href = nativeAppUrl;
    }
  }

  // 2. Fallback to WhatsApp Web if WhatsApp Desktop / App is not installed (window remains focused)
  setTimeout(() => {
    cleanup();
    if (!appOpened && !document.hidden) {
      window.open(webFallbackUrl, "_blank", "noopener,noreferrer");
    }
  }, 1600);
}

export function openDirectWhatsAppFromUrl(rawUrl: string, defaultPhone = "6285117081297") {
  let phone = defaultPhone;
  let text = "";

  try {
    const urlObj = new URL(
      rawUrl.startsWith("http") || rawUrl.startsWith("whatsapp:")
        ? rawUrl
        : `https://${rawUrl}`
    );
    const searchParams = urlObj.searchParams;
    text = searchParams.get("text") || "";

    if (urlObj.pathname) {
      const pathPhone = urlObj.pathname.replace(/\D/g, "");
      if (pathPhone && pathPhone.length >= 8) phone = pathPhone;
    }
    if (searchParams.get("phone")) {
      const qPhone = searchParams.get("phone")!.replace(/\D/g, "");
      if (qPhone && qPhone.length >= 8) phone = qPhone;
    }
  } catch {
    const phoneMatch = rawUrl.match(/(?:phone=|wa\.me\/|send\?phone=)(\d+)/);
    if (phoneMatch) phone = phoneMatch[1];
    const textMatch = rawUrl.match(/[?&]text=([^&]+)/);
    if (textMatch) {
      try {
        text = decodeURIComponent(textMatch[1]);
      } catch {
        text = textMatch[1];
      }
    }
  }

  openDirectWhatsApp(phone, text);
}
