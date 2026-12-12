import { format, parseISO } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import {
  FinanceInvoice,
  FinanceInvoiceItem,
  getInvoiceTransactionType,
} from "@/services/financeService";
import {
  STORE_INFO,
  paginateStrukA6Items,
} from "@/components/finance/print/PrintStrukA6Helper";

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
  } catch {
    // ignore parse failure
  }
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

async function resolveQrImages(containerElement?: HTMLElement | null) {
  const container =
    containerElement ||
    document.getElementById("printable-struk-a6") ||
    document.getElementById("printable-receipt-a6");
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
  return { leftQrImg, rightQrImg };
}

/**
 * Renders a single A6 page canvas (used both for paginated PDF A6 and single PNG receipt).
 * No signature slots are drawn (Struk A6 rule).
 */
async function renderA6PageCanvas(options: {
  invoice: FinanceInvoice;
  items: FinanceInvoiceItem[];
  pageNumber: number;
  totalPages: number;
  isFirstPage: boolean;
  isLastPage: boolean;
  leftQrImg: HTMLImageElement | null;
  rightQrImg: HTMLImageElement | null;
  fixedA6Height?: boolean;
}): Promise<HTMLCanvasElement> {
  const {
    invoice,
    items,
    pageNumber,
    totalPages,
    isFirstPage,
    isLastPage,
    leftQrImg,
    rightQrImg,
    fixedA6Height = false,
  } = options;

  const width = 600;
  const maxHeight = fixedA6Height ? 848 : 2800;
  const paddingX = 28;
  const usableWidth = width - paddingX * 2;
  const leftX = paddingX;
  const rightX = width - paddingX;
  const centerX = width / 2;

  const workCanvas = document.createElement("canvas");
  workCanvas.width = width;
  workCanvas.height = maxHeight;

  const ctx = workCanvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context not available");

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

  let curY = 22;

  if (isFirstPage) {
    const qrSize = 68;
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
    ctx.font = `bold 17px ${MONO_FONT}`;
    ctx.fillText(STORE_INFO.name, centerX, curY + 16);

    ctx.font = `10px ${MONO_FONT}`;
    ctx.fillStyle = "#333333";
    ctx.fillText(STORE_INFO.address, centerX, curY + 34);

    ctx.font = `bold 10px ${MONO_FONT}`;
    ctx.fillStyle = "#000000";
    ctx.fillText(`WA: ${STORE_INFO.phone}`, centerX, curY + 49);

    ctx.font = `9.5px ${MONO_FONT}`;
    ctx.fillStyle = "#555555";
    ctx.fillText(STORE_INFO.email, centerX, curY + 64);

    curY += 78;
    drawDashedLine(curY);
    curY += 15;

    const txBadge =
      getInvoiceTransactionType(invoice) === "jasa" ? "JASA" : "PENJUALAN";

    ctx.font = `bold 13px ${MONO_FONT}`;
    const titleStr = "STRUK NOTA TRANSAKSI";
    const titleW = ctx.measureText(titleStr).width;
    ctx.font = `bold 10px ${MONO_FONT}`;
    const badgeW = ctx.measureText(txBadge).width + 12;
    const totalTitleW = titleW + 8 + badgeW;
    const startTitleX = centerX - totalTitleW / 2;

    ctx.textAlign = "left";
    ctx.fillStyle = "#000000";
    ctx.font = `bold 13px ${MONO_FONT}`;
    ctx.fillText(titleStr, startTitleX, curY);

    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(startTitleX + titleW + 8, curY - 12, badgeW, 16);
    ctx.font = `bold 10px ${MONO_FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(txBadge, startTitleX + titleW + 8 + badgeW / 2, curY - 1);

    curY += 18;
    ctx.textAlign = "center";
    ctx.font = `bold 14px ${MONO_FONT}`;
    ctx.fillText(`NO: ${invoice.invoice_number}`, centerX, curY);

    curY += 11;
    drawDashedLine(curY);
    curY += 15;

    const drawMetaRow = (label: string, value: string, isBold = false) => {
      ctx.textAlign = "left";
      ctx.font = `11px ${MONO_FONT}`;
      ctx.fillStyle = "#555555";
      ctx.fillText(label, leftX, curY);

      ctx.textAlign = "right";
      ctx.font = `${isBold ? "bold " : ""}11px ${MONO_FONT}`;
      ctx.fillStyle = "#000000";

      let displayVal = value || "-";
      const maxValWidth = usableWidth - 135;
      while (ctx.measureText(displayVal).width > maxValWidth && displayVal.length > 5) {
        displayVal = displayVal.slice(0, -4) + "...";
      }
      ctx.fillText(displayVal, rightX, curY);
      curY += 17;
    };

    drawMetaRow(
      "Tanggal:",
      safeFormatDate(invoice.date || invoice.created_at, "dd/MM/yyyy HH:mm")
    );
    drawMetaRow(
      "Pelanggan:",
      invoice.customer_company &&
      invoice.customer_company.trim().toLowerCase() !==
        (invoice.customer_name || "").trim().toLowerCase()
        ? `${invoice.customer_name} (${invoice.customer_company})`
        : invoice.customer_name || invoice.customer_company,
      true
    );
    if (invoice.customer_phone) {
      drawMetaRow("No. HP/WA:", invoice.customer_phone);
    }
    if (invoice.quotation_number) {
      drawMetaRow("Ref. Penawaran:", invoice.quotation_number, true);
    }
    if (invoice.ticket_number) {
      drawMetaRow("Ref. Tiket:", `#${invoice.ticket_number}`, true);
    }
    if (invoice.device_info) {
      drawMetaRow("Perangkat:", invoice.device_info);
    }
    drawMetaRow("Kasir:", invoice.author_name || "Petugas", true);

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
    curY += 15;
  } else {
    ctx.textAlign = "left";
    ctx.font = `bold 11px ${MONO_FONT}`;
    ctx.fillStyle = "#000000";
    ctx.fillText(STORE_INFO.name, leftX, curY + 8);
    ctx.textAlign = "right";
    ctx.fillText(`${invoice.invoice_number} (Lanjutan)`, rightX, curY + 8);
    curY += 18;
    drawDashedLine(curY);
    curY += 15;
  }

  // RINCIAN ITEM
  ctx.textAlign = "left";
  ctx.font = `bold 10px ${MONO_FONT}`;
  ctx.fillStyle = "#000000";
  ctx.fillText("DESKRIPSI ITEM", leftX, curY);
  ctx.textAlign = "right";
  ctx.fillText("JUMLAH (RP)", rightX, curY);
  curY += 6;
  drawSolidLine(curY, "#dddddd");
  curY += 14;

  items.forEach((item) => {
    const tagText = item.is_from_ticket ? "[Servis]" : "";
    let tagW = 0;
    if (tagText) {
      ctx.font = `italic 9.5px ${MONO_FONT}`;
      tagW = ctx.measureText(tagText).width + 8;
    }

    ctx.textAlign = "left";
    ctx.font = `bold 11px ${MONO_FONT}`;
    ctx.fillStyle = "#000000";
    const wrappedNames = wrapText(ctx, item.product_name, usableWidth - tagW - 8);
    wrappedNames.forEach((n, idx) => {
      ctx.fillText(n, leftX, curY + idx * 14);
    });
    if (tagText) {
      ctx.textAlign = "right";
      ctx.font = `italic 9.5px ${MONO_FONT}`;
      ctx.fillStyle = "#333333";
      ctx.fillText(tagText, rightX, curY);
    }
    curY += wrappedNames.length * 14;

    ctx.textAlign = "left";
    ctx.font = `10px ${MONO_FONT}`;
    ctx.fillStyle = "#555555";
    ctx.fillText(
      `${item.quantity} ${item.unit || ""} x ${formatRupiah(item.selling_price)}`,
      leftX,
      curY
    );

    ctx.textAlign = "right";
    ctx.font = `bold 11px ${MONO_FONT}`;
    ctx.fillStyle = "#000000";
    ctx.fillText(formatRupiah(item.subtotal), rightX, curY);
    curY += 17;
  });

  if (!isLastPage) {
    ctx.textAlign = "right";
    ctx.font = `italic 10px ${MONO_FONT}`;
    ctx.fillStyle = "#555555";
    ctx.fillText(`...bersambung ke halaman ${pageNumber + 1}...`, rightX, curY + 6);
    curY += 20;
  }

  if (isLastPage) {
    drawDashedLine(curY);
    curY += 15;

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
      curY += fontSize + 7;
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
    curY += 13;
    drawCalcRow("TOTAL PEMBAYARAN:", formatRupiah(invoice.grand_total), true, 14);
    drawCalcRow(`Metode (${invoice.payment_method}):`, formatRupiah(invoice.amount_paid));
    if (invoice.change_amount > 0) {
      drawCalcRow("Kembalian:", formatRupiah(invoice.change_amount), true);
    }

    drawDashedLine(curY);
    curY += 14;

    // Masa Garansi ringkas (matching bg-neutral-50 panel in PrintStrukA6)
    const warrantyDuration = invoice.warranty_duration ?? 0;
    const warrantyText =
      warrantyDuration > 0 ? `${warrantyDuration} Hari Kalender` : "Tanpa Garansi";
    const noteLines = invoice.warranty_notes
      ? wrapText(ctx, `Ketentuan: ${invoice.warranty_notes}`, usableWidth - 12)
      : [];
    const boxHeight =
      20 +
      (warrantyDuration > 0 && invoice.warranty_end_date ? 15 : 0) +
      noteLines.length * 12;

    ctx.fillStyle = "#fafafa";
    ctx.fillRect(leftX, curY - 12, usableWidth, boxHeight);

    ctx.textAlign = "left";
    ctx.font = `bold 10.5px ${MONO_FONT}`;
    ctx.fillStyle = "#000000";
    ctx.fillText("Masa Garansi:", leftX + 6, curY);
    ctx.textAlign = "right";
    ctx.fillText(warrantyText, rightX - 6, curY);
    curY += 15;

    if (warrantyDuration > 0 && invoice.warranty_end_date) {
      ctx.textAlign = "left";
      ctx.font = `10px ${MONO_FONT}`;
      ctx.fillStyle = "#444444";
      ctx.fillText("Berlaku Hingga:", leftX + 6, curY);
      ctx.textAlign = "right";
      ctx.font = `bold 10px ${MONO_FONT}`;
      ctx.fillStyle = "#000000";
      ctx.fillText(
        safeFormatDate(invoice.warranty_end_date, "dd MMMM yyyy"),
        rightX - 6,
        curY
      );
      curY += 15;
    }

    if (noteLines.length > 0) {
      ctx.textAlign = "left";
      ctx.font = `italic 9.5px ${MONO_FONT}`;
      ctx.fillStyle = "#555555";
      noteLines.forEach((line) => {
        ctx.fillText(line, leftX + 6, curY);
        curY += 12;
      });
    }
    curY += 4;

    drawDashedLine(curY);
    curY += 14;

    ctx.textAlign = "left";
    ctx.font = `bold 10px ${MONO_FONT}`;
    ctx.fillStyle = "#000000";
    ctx.fillText("Ketentuan Transaksi & Garansi:", leftX, curY);
    curY += 13;

    const terms = [
      "1. Simpan struk ini sebagai bukti sah pembayaran & klaim garansi.",
      "2. Garansi batal bila segel rusak, jatuh, cairan, atau human error.",
    ];
    ctx.font = `9.5px ${MONO_FONT}`;
    ctx.fillStyle = "#555555";
    terms.forEach((t) => {
      wrapText(ctx, t, usableWidth).forEach((line) => {
        ctx.fillText(line, leftX, curY);
        curY += 12;
      });
    });

    curY += 8;
    ctx.textAlign = "center";
    ctx.font = `bold 10.5px ${MONO_FONT}`;
    ctx.fillStyle = "#000000";
    ctx.fillText("Terima kasih atas kepercayaan Anda!", centerX, curY);
    curY += 18;
  }

  const finalHeight = Math.max(848, Math.ceil(curY + 32));

  const finalCanvas = document.createElement("canvas");
  finalCanvas.width = width;
  finalCanvas.height = finalHeight;
  const finalCtx = finalCanvas.getContext("2d");
  if (!finalCtx) return workCanvas;

  finalCtx.fillStyle = "#ffffff";
  finalCtx.fillRect(0, 0, width, finalHeight);
  const copyHeight = Math.min(maxHeight, Math.ceil(curY + 4), finalHeight - 28);
  finalCtx.drawImage(
    workCanvas,
    0,
    0,
    width,
    copyHeight,
    0,
    0,
    width,
    copyHeight
  );

  // Page numbering footer at bottom-right corner
  const footerY = finalHeight - 12;
  finalCtx.strokeStyle = "#cccccc";
  finalCtx.lineWidth = 1;
  finalCtx.beginPath();
  finalCtx.moveTo(leftX, footerY - 14);
  finalCtx.lineTo(rightX, footerY - 14);
  finalCtx.stroke();

  finalCtx.textAlign = "left";
  finalCtx.font = `9.5px ${MONO_FONT}`;
  finalCtx.fillStyle = "#666666";
  finalCtx.fillText(invoice.invoice_number, leftX, footerY);

  finalCtx.textAlign = "right";
  finalCtx.font = `bold 10px ${MONO_FONT}`;
  finalCtx.fillStyle = "#000000";
  finalCtx.fillText(
    `Halaman ${pageNumber} dari ${totalPages} (${pageNumber}/${totalPages})`,
    rightX,
    footerY
  );

  return finalCanvas;
}

/**
 * Render complete single-canvas receipt PNG (no signature slots).
 */
export async function renderReceiptToCanvas(
  invoice: FinanceInvoice,
  containerElement?: HTMLElement | null
): Promise<HTMLCanvasElement> {
  const { leftQrImg, rightQrImg } = await resolveQrImages(containerElement);
  return renderA6PageCanvas({
    invoice,
    items: invoice.items || [],
    pageNumber: 1,
    totalPages: 1,
    isFirstPage: true,
    isLastPage: true,
    leftQrImg,
    rightQrImg,
    fixedA6Height: false,
  });
}

/**
 * Creates a multi-page ISO 32000-1 PDF formatted to exact A6 (105mm x 148mm)
 * supporting automatic page breakdown (1/2, 2/2, etc.).
 */
export function createMultiPageA6PdfFromJpegs(
  pages: Array<{ jpegBytes: Uint8Array; imgWidth: number; imgHeight: number }>
): Blob {
  // A6 dimensions in PDF points: 105mm x 148mm = 297.64 x 419.53 pt
  const pageW = 297.64;
  const pageH = 419.53;
  const marginX = 9.92;
  const marginY = 9.92;
  const maxDrawW = pageW - marginX * 2;
  const maxDrawH = pageH - marginY * 2;

  const enc = new TextEncoder();
  const header = new Uint8Array([
    0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a,
    0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a,
  ]);

  const chunks: Uint8Array[] = [header];
  const offsets: number[] = [0]; // index 0 = free object
  let curPos = header.length;

  const addChunk = (bytes: Uint8Array) => {
    chunks.push(bytes);
    curPos += bytes.length;
  };

  // Obj 1: Catalog
  offsets.push(curPos);
  addChunk(enc.encode("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"));

  // Obj 2: Pages (Kids start at obj 3, 3 objs per page: Page, Image, Contents)
  const kidRefs = pages.map((_, idx) => `${3 + idx * 3} 0 R`).join(" ");
  offsets.push(curPos);
  addChunk(
    enc.encode(`2 0 obj\n<< /Type /Pages /Kids [${kidRefs}] /Count ${pages.length} >>\nendobj\n`)
  );

  pages.forEach((p, idx) => {
    const pageObjNum = 3 + idx * 3;
    const imgObjNum = pageObjNum + 1;
    const contentObjNum = pageObjNum + 2;

    const scale = Math.min(maxDrawW / p.imgWidth, maxDrawH / p.imgHeight);
    const drawW = p.imgWidth * scale;
    const drawH = p.imgHeight * scale;
    const offsetX = (pageW - drawW) / 2;
    const offsetY = pageH - marginY - drawH;

    // Page object
    offsets.push(curPos);
    addChunk(
      enc.encode(
        `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(
          2
        )} ${pageH.toFixed(
          2
        )}] /Resources << /XObject << /Im1 ${imgObjNum} 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`
      )
    );

    // Image XObject
    offsets.push(curPos);
    addChunk(
      enc.encode(
        `${imgObjNum} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.imgWidth} /Height ${p.imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`
      )
    );
    addChunk(p.jpegBytes);
    addChunk(enc.encode("\nendstream\nendobj\n"));

    // Content stream
    const contentStr = `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${offsetX.toFixed(
      2
    )} ${offsetY.toFixed(2)} cm\n/Im1 Do\nQ\n`;
    const contentBytes = enc.encode(contentStr);
    offsets.push(curPos);
    addChunk(
      enc.encode(
        `${contentObjNum} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n${contentStr}endstream\nendobj\n`
      )
    );
  });

  const xrefStart = curPos;
  let xrefStr = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    xrefStr += `${offsets[i].toString().padStart(10, "0")} 00000 n \n`;
  }
  const xrefBytes = enc.encode(xrefStr);
  const trailerBytes = enc.encode(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
  );

  chunks.push(xrefBytes, trailerBytes);

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const merged = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }

  return new Blob([merged], { type: "application/pdf" });
}

export function createA6PdfFromJpeg(
  jpegBytes: Uint8Array,
  imgWidth: number,
  imgHeight: number
): Blob {
  return createMultiPageA6PdfFromJpegs([{ jpegBytes, imgWidth, imgHeight }]);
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
 * Generates an exact paginated A6 (105mm x 148mm) PDF Blob directly downloadable by browser.
 */
export async function generateReceiptA6PdfBlob(
  invoice: FinanceInvoice,
  containerElement?: HTMLElement | null
): Promise<Blob> {
  const { leftQrImg, rightQrImg } = await resolveQrImages(containerElement);
  const slices = paginateStrukA6Items(invoice.items || []);

  const renderedPages: Array<{
    jpegBytes: Uint8Array;
    imgWidth: number;
    imgHeight: number;
  }> = [];

  for (const slice of slices) {
    const canvas = await renderA6PageCanvas({
      invoice,
      items: slice.items,
      pageNumber: slice.pageNumber,
      totalPages: slice.totalPages,
      isFirstPage: slice.isFirstPage,
      isLastPage: slice.isLastPage,
      leftQrImg,
      rightQrImg,
      fixedA6Height: true,
    });
    const jpegBlob = await canvasToBlob(canvas, "image/jpeg", 0.95);
    const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
    renderedPages.push({
      jpegBytes,
      imgWidth: canvas.width,
      imgHeight: canvas.height,
    });
  }

  return createMultiPageA6PdfFromJpegs(renderedPages);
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
    `Terima kasih telah bertransaksi di *${STORE_INFO.name}*! 🙏\n\n` +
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
    `*${STORE_INFO.name}*\n` +
    `${STORE_INFO.address}\n` +
    `WhatsApp: ${STORE_INFO.phone}`
  );
}
