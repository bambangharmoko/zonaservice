import { format, parseISO } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { FinanceInvoice } from "@/services/financeService";

const MONO_FONT =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';

function formatRupiah(val: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val || 0);
}

function safeFormatDate(dateStr?: string | null, pattern = "dd/MM/yyyy HH:mm"): string {
  if (!dateStr) return "-";
  try {
    const parsed = parseISO(dateStr);
    if (!Number.isNaN(parsed.getTime())) {
      return format(parsed, pattern, { locale: idLocale });
    }
    const d = new Date(dateStr);
    if (!Number.isNaN(d.getTime())) {
      return format(d, pattern, { locale: idLocale });
    }
  } catch {}
  return dateStr;
}

function svgToImage(svg: SVGElement): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    try {
      const serializer = new XMLSerializer();
      let source = serializer.serializeToString(svg);
      if (!source.match(/^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)) {
        source = source.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
      }
      const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = (e) => {
        URL.revokeObjectURL(url);
        reject(e);
      };
      img.src = url;
    } catch (e) {
      reject(e);
    }
  });
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = (text || "").split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let currentLine = words[0];

  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    const width = ctx.measureText(currentLine + " " + word).width;
    if (width <= maxWidth) {
      currentLine += " " + word;
    } else {
      lines.push(currentLine);
      currentLine = word;
    }
  }
  if (currentLine) {
    lines.push(currentLine);
  }
  return lines;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: "image/png" | "image/jpeg",
  quality = 0.95
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error(`Gagal mengonversi kanvas ke ${type}`));
      },
      type,
      quality
    );
  });
}

/**
 * Render the official A6 receipt directly onto an HTML5 canvas element.
 * Draws onto an expandable workspace canvas, then crops cleanly to exact content height
 * with minimum A6 proportion (600 x 848 px) so nothing is ever clipped.
 */
export async function renderReceiptToCanvas(
  invoice: FinanceInvoice,
  containerElement?: HTMLElement | null
): Promise<HTMLCanvasElement> {
  const width = 600;
  const maxHeight = 2800;
  const paddingX = 28;
  const usableWidth = width - paddingX * 2;
  const leftX = paddingX;
  const rightX = width - paddingX;
  const centerX = width / 2;

  const workCanvas = document.createElement("canvas");
  workCanvas.width = width;
  workCanvas.height = maxHeight;

  const ctx = workCanvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context not available");
  }

  // Pure white background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, maxHeight);

  const drawDashedLine = (yPos: number) => {
    ctx.save();
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(leftX, yPos + 0.5);
    ctx.lineTo(rightX, yPos + 0.5);
    ctx.stroke();
    ctx.restore();
  };

  const drawSolidLine = (yPos: number, strokeColor = "#cccccc") => {
    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(leftX, yPos + 0.5);
    ctx.lineTo(rightX, yPos + 0.5);
    ctx.stroke();
    ctx.restore();
  };

  let curY = 24;

  // 1. KOP TOKO RESMI & QR CODES
  const container = containerElement || document.getElementById("printable-receipt-a6");
  let leftQrImg: HTMLImageElement | null = null;
  let rightQrImg: HTMLImageElement | null = null;

  if (container) {
    const svgs = container.querySelectorAll("svg");
    if (svgs.length >= 2) {
      try {
        leftQrImg = await svgToImage(svgs[0] as SVGElement);
        rightQrImg = await svgToImage(svgs[1] as SVGElement);
      } catch (err) {
        console.warn("Could not convert QR SVGs to images, drawing fallback", err);
      }
    }
  }

  const qrSize = 72;
  if (leftQrImg) {
    ctx.drawImage(leftQrImg, leftX, curY, qrSize, qrSize);
  } else {
    ctx.strokeStyle = "#888888";
    ctx.strokeRect(leftX, curY, qrSize, qrSize);
    ctx.font = `9px ${MONO_FONT}`;
    ctx.fillStyle = "#555555";
    ctx.textAlign = "center";
    ctx.fillText("QR WA", leftX + qrSize / 2, curY + qrSize / 2 + 3);
  }

  if (rightQrImg) {
    ctx.drawImage(rightQrImg, rightX - qrSize, curY, qrSize, qrSize);
  } else {
    ctx.strokeStyle = "#888888";
    ctx.strokeRect(rightX - qrSize, curY, qrSize, qrSize);
    ctx.font = `9px ${MONO_FONT}`;
    ctx.fillStyle = "#555555";
    ctx.textAlign = "center";
    ctx.fillText("QR TIKET", rightX - qrSize / 2, curY + qrSize / 2 + 3);
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#000000";
  ctx.font = `bold 20px ${MONO_FONT}`;
  ctx.fillText("ZONA SERVICE", centerX, curY + 18);

  ctx.font = `11px ${MONO_FONT}`;
  ctx.fillStyle = "#222222";
  ctx.fillText("Spesialis Laptop, Komputer & Suku Cadang", centerX, curY + 36);

  ctx.font = `10px ${MONO_FONT}`;
  ctx.fillStyle = "#444444";
  ctx.fillText("Jl. Karya Mukti II No 28 RT 26, Balikpapan", centerX, curY + 52);

  ctx.font = `bold 10px ${MONO_FONT}`;
  ctx.fillStyle = "#000000";
  ctx.fillText("Telp / WA: 0851-1708-1297", centerX, curY + 68);

  curY += 84;
  drawDashedLine(curY);
  curY += 16;

  // 2. JUDUL NOTA & NOMOR
  ctx.textAlign = "center";
  ctx.fillStyle = "#000000";
  ctx.font = `bold 13px ${MONO_FONT}`;
  ctx.fillText("NOTA TRANSAKSI / STRUK PEMBAYARAN", centerX, curY);
  curY += 18;
  ctx.font = `bold 14px ${MONO_FONT}`;
  ctx.fillText(`NO: ${invoice.invoice_number}`, centerX, curY);

  curY += 12;
  drawDashedLine(curY);
  curY += 16;

  // 3. METADATA TRANSAKSI
  const drawMetaRow = (label: string, value: string, isBold = false) => {
    ctx.textAlign = "left";
    ctx.font = `11px ${MONO_FONT}`;
    ctx.fillStyle = "#555555";
    ctx.fillText(label, leftX, curY);

    ctx.textAlign = "right";
    ctx.font = `${isBold ? "bold " : ""}11px ${MONO_FONT}`;
    ctx.fillStyle = "#000000";

    let displayVal = value || "-";
    const maxValWidth = usableWidth - 140;
    while (ctx.measureText(displayVal).width > maxValWidth && displayVal.length > 5) {
      displayVal = displayVal.slice(0, -4) + "...";
    }
    ctx.fillText(displayVal, rightX, curY);
    curY += 18;
  };

  const invoiceDateStr = safeFormatDate(
    invoice.date || invoice.created_at,
    "dd/MM/yyyy HH:mm"
  );
  drawMetaRow("Tanggal:", invoiceDateStr);
  drawMetaRow(
    "Pelanggan:",
    invoice.customer_company
      ? `${invoice.customer_name} (${invoice.customer_company})`
      : invoice.customer_name,
    true
  );

  if (invoice.quotation_number) {
    drawMetaRow("Ref. Penawaran:", invoice.quotation_number, true);
  }
  if (invoice.ticket_number) {
    drawMetaRow("Ref. Tiket Servis:", `#${invoice.ticket_number}`, true);
  }
  if (invoice.device_info) {
    drawMetaRow("Perangkat:", invoice.device_info);
  }
  const cashierName =
    (invoice as FinanceInvoice & { author_name?: string | null }).author_name ||
    "Petugas";
  drawMetaRow("Kasir / Petugas:", cashierName);

  if (invoice.status === "void") {
    curY += 4;
    ctx.fillStyle = "#fff1f2";
    ctx.fillRect(leftX, curY - 12, usableWidth, 24);
    ctx.strokeStyle = "#e11d48";
    ctx.strokeRect(leftX, curY - 12, usableWidth, 24);
    ctx.fillStyle = "#e11d48";
    ctx.font = `bold 11px ${MONO_FONT}`;
    ctx.textAlign = "center";
    ctx.fillText("*** NOTA TELAH DIBATALKAN (VOID) ***", centerX, curY + 4);
    curY += 24;
  }

  drawDashedLine(curY);
  curY += 16;

  // 4. RINCIAN ITEM
  ctx.textAlign = "left";
  ctx.font = `bold 10px ${MONO_FONT}`;
  ctx.fillStyle = "#000000";
  ctx.fillText("DESKRIPSI ITEM", leftX, curY);
  ctx.textAlign = "right";
  ctx.fillText("JUMLAH (RP)", rightX, curY);
  curY += 6;
  drawSolidLine(curY, "#dddddd");
  curY += 14;

  (invoice.items || []).forEach((item) => {
    ctx.textAlign = "left";
    ctx.font = `bold 11px ${MONO_FONT}`;
    ctx.fillStyle = "#000000";
    const nameLine = item.is_from_ticket
      ? `${item.product_name} [Sparepart Servis]`
      : item.product_name;

    const wrappedNames = wrapText(ctx, nameLine, usableWidth - 12);
    wrappedNames.forEach((n, idx) => {
      ctx.fillText(n, leftX, curY + idx * 14);
    });
    curY += wrappedNames.length * 14;

    ctx.textAlign = "left";
    ctx.font = `10px ${MONO_FONT}`;
    ctx.fillStyle = "#555555";
    ctx.fillText(`${item.quantity} x ${formatRupiah(item.selling_price)}`, leftX, curY);

    ctx.textAlign = "right";
    ctx.font = `bold 11px ${MONO_FONT}`;
    ctx.fillStyle = "#000000";
    ctx.fillText(formatRupiah(item.subtotal), rightX, curY);
    curY += 18;
  });

  drawDashedLine(curY);
  curY += 16;

  // 5. PERHITUNGAN PEMBAYARAN
  const drawCalcRow = (
    label: string,
    value: string,
    isBold = false,
    fontSize = 11,
    color = "#000000"
  ) => {
    ctx.textAlign = "left";
    ctx.font = `${isBold ? "bold " : ""}${fontSize}px ${MONO_FONT}`;
    ctx.fillStyle = isBold ? "#000000" : "#555555";
    ctx.fillText(label, leftX, curY);

    ctx.textAlign = "right";
    ctx.font = `${isBold ? "bold " : ""}${fontSize}px ${MONO_FONT}`;
    ctx.fillStyle = color;
    ctx.fillText(value, rightX, curY);
    curY += fontSize + 8;
  };

  drawCalcRow("Subtotal:", formatRupiah(invoice.subtotal));
  if (invoice.total_discount > 0) {
    drawCalcRow("Diskon:", `-${formatRupiah(invoice.total_discount)}`, false, 11, "#b91c1c");
  }
  if (invoice.is_tax_active && (invoice.tax_amount || 0) > 0) {
    const isDeductTax = invoice.tax_operation === "deduct";
    drawCalcRow(
      `${invoice.tax_type || "Pajak"} (${invoice.tax_rate || 0}%):`,
      `${isDeductTax ? "-" : "+"}${formatRupiah(invoice.tax_amount || 0)}`,
      false,
      11,
      isDeductTax ? "#b91c1c" : "#1d4ed8"
    );
  }

  drawSolidLine(curY - 2, "#000000");
  curY += 14;
  drawCalcRow("TOTAL AKHIR:", formatRupiah(invoice.grand_total), true, 15);
  drawCalcRow(`Bayar (${invoice.payment_method}):`, formatRupiah(invoice.amount_paid));
  if (invoice.change_amount > 0) {
    drawCalcRow("Kembalian:", formatRupiah(invoice.change_amount), true);
  }

  drawDashedLine(curY);
  curY += 16;

  // 6. MASA GARANSI SERVIS
  const warrantyDuration = invoice.warranty_duration ?? 0;
  const warrantyText =
    warrantyDuration > 0 ? `${warrantyDuration} Hari Kalender` : "Tanpa Garansi";

  ctx.font = `italic 9.5px ${MONO_FONT}`;
  const wrappedWarrantyNotes = invoice.warranty_notes
    ? wrapText(ctx, `Ketentuan: ${invoice.warranty_notes}`, usableWidth - 16)
    : [];

  let warrantyBoxHeight = 32;
  if (warrantyDuration > 0 && invoice.warranty_end_date) warrantyBoxHeight += 18;
  if (wrappedWarrantyNotes.length > 0) warrantyBoxHeight += wrappedWarrantyNotes.length * 13 + 6;

  const warrantyBoxTop = curY - 8;
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(leftX, warrantyBoxTop, usableWidth, warrantyBoxHeight);
  ctx.strokeStyle = "#e2e8f0";
  ctx.strokeRect(leftX, warrantyBoxTop, usableWidth, warrantyBoxHeight);

  ctx.textAlign = "left";
  ctx.font = `bold 10.5px ${MONO_FONT}`;
  ctx.fillStyle = "#000000";
  ctx.fillText("Masa Garansi Servis:", leftX + 8, curY + 6);

  ctx.textAlign = "right";
  ctx.fillText(warrantyText, rightX - 8, curY + 6);
  curY += 20;

  if (warrantyDuration > 0 && invoice.warranty_end_date) {
    ctx.textAlign = "left";
    ctx.font = `10px ${MONO_FONT}`;
    ctx.fillStyle = "#444444";
    ctx.fillText("Berlaku Hingga:", leftX + 8, curY + 4);

    ctx.textAlign = "right";
    ctx.font = `bold 10px ${MONO_FONT}`;
    ctx.fillStyle = "#000000";
    ctx.fillText(
      safeFormatDate(invoice.warranty_end_date, "dd MMMM yyyy"),
      rightX - 8,
      curY + 4
    );
    curY += 18;
  }

  if (wrappedWarrantyNotes.length > 0) {
    ctx.textAlign = "left";
    ctx.font = `italic 9.5px ${MONO_FONT}`;
    ctx.fillStyle = "#666666";
    wrappedWarrantyNotes.forEach((line, idx) => {
      ctx.fillText(line, leftX + 8, curY + 2 + idx * 13);
    });
    curY += wrappedWarrantyNotes.length * 13 + 4;
  }

  curY = warrantyBoxTop + warrantyBoxHeight + 12;
  drawDashedLine(curY);
  curY += 16;

  // 7. SYARAT & KETENTUAN TRANSAKSI
  ctx.textAlign = "left";
  ctx.font = `bold 10px ${MONO_FONT}`;
  ctx.fillStyle = "#000000";
  ctx.fillText("Ketentuan Transaksi & Garansi:", leftX, curY);
  curY += 15;

  const terms = [
    "1. Simpan nota struk ini sebagai bukti sah klaim garansi servis.",
    "2. Garansi tidak berlaku bila segel rusak, human error, atau cairan.",
    "3. Barang retail yang dibeli tidak dapat ditukar kecuali bergaransi.",
  ];
  ctx.font = `9.5px ${MONO_FONT}`;
  ctx.fillStyle = "#555555";
  terms.forEach((t) => {
    const wrapped = wrapText(ctx, t, usableWidth);
    wrapped.forEach((line) => {
      ctx.fillText(line, leftX, curY);
      curY += 13;
    });
  });
  curY += 10;

  // 8. FOOTER & TANDA TANGAN
  ctx.textAlign = "center";
  ctx.font = `bold 10.5px ${MONO_FONT}`;
  ctx.fillStyle = "#000000";
  ctx.fillText("Terima kasih atas kunjungan & kepercayaan Anda!", centerX, curY);
  curY += 14;

  ctx.font = `9px ${MONO_FONT}`;
  ctx.fillStyle = "#666666";
  ctx.fillText(
    "Scan QR code di atas untuk cek garansi/tiket atau hubungi WhatsApp.",
    centerX,
    curY
  );
  curY += 26;

  const sigCol1X = leftX + 85;
  const sigCol2X = rightX - 85;

  ctx.textAlign = "center";
  ctx.font = `10px ${MONO_FONT}`;
  ctx.fillStyle = "#555555";
  ctx.fillText("Pelanggan,", sigCol1X, curY);
  ctx.fillText("Hormat Kami,", sigCol2X, curY);
  curY += 42;

  let shortCustomerName = invoice.customer_name || "Pelanggan";
  if (shortCustomerName.length > 22) {
    shortCustomerName = shortCustomerName.slice(0, 19) + "...";
  }

  ctx.font = `bold 10px ${MONO_FONT}`;
  ctx.fillStyle = "#000000";
  ctx.fillText(`( ${shortCustomerName} )`, sigCol1X, curY);
  ctx.fillText("( Zona Service )", sigCol2X, curY);
  curY += 24;

  // Crop cleanly to exact content height (min 848px for A6 ratio)
  const finalHeight = Math.min(maxHeight, Math.max(848, Math.ceil(curY)));
  const finalCanvas = document.createElement("canvas");
  finalCanvas.width = width;
  finalCanvas.height = finalHeight;
  const finalCtx = finalCanvas.getContext("2d");
  if (!finalCtx) return workCanvas;

  finalCtx.fillStyle = "#ffffff";
  finalCtx.fillRect(0, 0, width, finalHeight);
  finalCtx.drawImage(workCanvas, 0, 0, width, finalHeight, 0, 0, width, finalHeight);

  return finalCanvas;
}

/**
 * Creates an authentic ISO 32000-1 PDF formatted to exact A6 (105mm x 148mm)
 * preserving image aspect ratio without stretching.
 */
export function createA6PdfFromJpeg(
  jpegBytes: Uint8Array,
  imgWidth: number,
  imgHeight: number
): Blob {
  // A6 dimensions in PDF points: 105mm x 148mm = 297.64 x 419.53 pt
  const pageW = 297.64;
  const pageH = 419.53;

  const marginX = 9.92; // 3.5mm
  const marginY = 9.92;
  const maxDrawW = pageW - marginX * 2;
  const maxDrawH = pageH - marginY * 2;

  const scale = Math.min(maxDrawW / imgWidth, maxDrawH / imgHeight);
  const drawW = imgWidth * scale;
  const drawH = imgHeight * scale;
  const offsetX = (pageW - drawW) / 2;
  const offsetY = pageH - marginY - drawH;

  const enc = new TextEncoder();

  // %PDF-1.4\n%<4 high-bit binary bytes>\n
  const header = new Uint8Array([
    0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a,
    0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a,
  ]);
  const obj1 = enc.encode("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  const obj2 = enc.encode("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
  const obj3 = enc.encode(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  const imgHeader = enc.encode(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  const imgFooter = enc.encode("\nendstream\nendobj\n");

  const contentStr = `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${offsetX.toFixed(2)} ${offsetY.toFixed(2)} cm\n/Im1 Do\nQ\n`;
  const contentBytes = enc.encode(contentStr);
  const obj5 = enc.encode(
    `5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n${contentStr}endstream\nendobj\n`
  );

  const offsets = [0];
  let pos = header.length;

  offsets.push(pos);
  pos += obj1.length;

  offsets.push(pos);
  pos += obj2.length;

  offsets.push(pos);
  pos += obj3.length;

  offsets.push(pos);
  pos += imgHeader.length + jpegBytes.length + imgFooter.length;

  offsets.push(pos);
  pos += obj5.length;

  let xrefStr = "xref\n0 6\n0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    xrefStr += `${offsets[i].toString().padStart(10, "0")} 00000 n \n`;
  }
  const xref = enc.encode(xrefStr);
  const trailer = enc.encode(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`);

  const totalLength = pos + xref.length + trailer.length;
  const merged = new Uint8Array(totalLength);
  let cur = 0;

  const append = (buf: Uint8Array) => {
    merged.set(buf, cur);
    cur += buf.length;
  };

  append(header);
  append(obj1);
  append(obj2);
  append(obj3);
  append(imgHeader);
  append(jpegBytes);
  append(imgFooter);
  append(obj5);
  append(xref);
  append(trailer);

  return new Blob([merged], { type: "application/pdf" });
}

/**
 * Generates crisp PNG photo Blob for receipt sharing/download.
 */
export async function generateReceiptPngBlob(
  invoice: FinanceInvoice,
  containerElement?: HTMLElement | null
): Promise<Blob> {
  const canvas = await renderReceiptToCanvas(invoice, containerElement);
  return canvasToBlob(canvas, "image/png", 1);
}

/**
 * Generates an exact A6 (105mm x 148mm) PDF Blob directly downloadable by browser.
 */
export async function generateReceiptA6PdfBlob(
  invoice: FinanceInvoice,
  containerElement?: HTMLElement | null
): Promise<Blob> {
  const canvas = await renderReceiptToCanvas(invoice, containerElement);
  const jpegBlob = await canvasToBlob(canvas, "image/jpeg", 0.95);
  const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
  return createA6PdfFromJpeg(jpegBytes, canvas.width, canvas.height);
}

/**
 * Triggers direct browser download for any Blob object.
 */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1000);
}

/**
 * Formats WhatsApp receipt message text.
 */
export function formatWhatsAppReceiptText(inv: FinanceInvoice): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const trackUrl = inv.ticket_number ? `${origin}/track/${inv.ticket_number}` : "";

  const itemsText = (inv.items || [])
    .map(
      (it) =>
        `• ${it.product_name}${it.is_from_ticket ? " _(Sparepart Servis)_" : ""} (${it.quantity}x @ ${formatRupiah(it.selling_price)}) = ${formatRupiah(it.subtotal)}`
    )
    .join("\n");

  const warrantyText =
    inv.warranty_duration && inv.warranty_duration > 0
      ? `\n🛡️ *Garansi Servis:* ${inv.warranty_duration} Hari (s/d ${safeFormatDate(
          inv.warranty_end_date,
          "dd MMMM yyyy"
        )})`
      : "";

  const trackText = trackUrl ? `\n🔍 *Lacak Status Tiket Servis:* ${trackUrl}` : "";
  const taxText =
    inv.is_tax_active && (inv.tax_amount || 0) > 0
      ? `🧾 *${inv.tax_type || "Pajak"} (${inv.tax_rate || 0}%):* ${
          inv.tax_operation === "deduct" ? "-" : "+"
        }${formatRupiah(inv.tax_amount || 0)}\n`
      : "";

  return (
    `Halo Bapak/Ibu *${inv.customer_name}*${
      inv.customer_company ? ` (${inv.customer_company})` : ""
    },\n\n` +
    `Terima kasih telah bertransaksi di *Zona Service Balikpapan*! 🙏\n\n` +
    `📄 *No. Nota:* ${inv.invoice_number}\n` +
    `📅 *Tanggal:* ${safeFormatDate(inv.date || inv.created_at, "dd/MM/yyyy HH:mm")}\n` +
    (inv.quotation_number ? `📋 *Ref. Penawaran:* ${inv.quotation_number}\n` : "") +
    (inv.ticket_number ? `🔖 *Ref. Tiket:* #${inv.ticket_number}\n` : "") +
    (inv.device_info ? `💻 *Perangkat:* ${inv.device_info}\n` : "") +
    `\n*Rincian Pembelian / Servis:*\n${itemsText}\n\n` +
    taxText +
    `💰 *Total:* ${formatRupiah(inv.grand_total)}\n` +
    `💳 *Pembayaran (${inv.payment_method}):* ${formatRupiah(inv.amount_paid)}\n` +
    (inv.change_amount > 0 ? `💵 *Kembalian:* ${formatRupiah(inv.change_amount)}\n` : "") +
    warrantyText +
    trackText +
    `\n\nSimpan foto struk & pesan ini sebagai bukti sah transaksi & klaim garansi Anda.\n\n` +
    `*Zona Service Balikpapan*\n` +
    `Jl. Karya Mukti II No 28 RT 26, Balikpapan\n` +
    `WhatsApp: 0851-1708-1297`
  );
}
