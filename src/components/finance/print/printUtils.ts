import { format, parseISO } from "date-fns";
import { id as idLocale } from "date-fns/locale";

export const STORE_INFO = {
  name: "ZONA SERVICE BALIKPAPAN",
  subtitle: "Spesialis Service Laptop, Komputer, Maintenance & Pengadaan Barang / Komponen",
  address: "Jl. Karya Mukti II No 28 RT 26, Balikpapan",
  phone: "0851-1708-1297",
  email: "zonaservicebalikpapan@gmail.com",
  whatsappUrl: "https://wa.me/6285117081297",
};

export function formatRupiahPrint(val: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val || 0);
}

export function safeFormatDatePrint(
  dateStr?: string | null,
  pattern = "dd MMMM yyyy"
): string {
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

export function sanitizePrintFilename(val: string): string {
  return (val || "").replace(/[\\/:*?"<>|]/g, "-");
}

/**
 * Resolves the active store signer name and role cleanly.
 */
export function resolvePrintSigner(
  profile?: { full_name?: string | null; username?: string | null; requested_role?: string | null } | null,
  roles?: string[],
  userEmail?: string | null,
  fallbackName?: string | null,
  fallbackTitle?: string | null
) {
  const activeName =
    profile?.full_name?.trim() ||
    profile?.username?.trim() ||
    userEmail?.split("@")[0] ||
    fallbackName ||
    "Bambang Harmoko";

  let activeRole = fallbackTitle || "Finance";
  if (roles?.includes("owner") || profile?.requested_role === "owner") {
    activeRole = "Owner";
  } else if (roles?.includes("finance") || profile?.requested_role === "finance") {
    activeRole = "Finance";
  } else if (roles?.includes("admin") || profile?.requested_role === "admin") {
    activeRole = "Admin";
  } else if (roles?.includes("technician") || profile?.requested_role === "technician") {
    activeRole = "Teknisi";
  }

  return { name: activeName, role: activeRole };
}

/**
 * Shared isolated iframe print helper that guarantees exact @page paper size (A6 or A4)
 * without modal overlay interference or blank extra pages.
 */
export function printDomElementInIframe(options: {
  elementId: string;
  documentTitle: string;
  pageCss: string;
  wrapperId: string;
  fontFamilyCss?: string;
  extraPrintCss?: string;
}) {
  const {
    elementId,
    documentTitle,
    pageCss,
    wrapperId,
    fontFamilyCss = 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    extraPrintCss = "",
  } = options;

  const safeTitle = sanitizePrintFilename(documentTitle);
  const prevTitle = document.title;
  document.title = safeTitle;

  const printNode = document.getElementById(elementId);
  if (!printNode) {
    window.print();
    document.title = prevTitle;
    return;
  }

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    window.print();
    document.title = prevTitle;
    return;
  }

  let styles = "";
  document.querySelectorAll('link[rel="stylesheet"], style').forEach((el) => {
    styles += el.outerHTML;
  });

  doc.open();
  doc.write(`
    <!DOCTYPE html>
    <html lang="id">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>${safeTitle}</title>
        ${styles}
        <style>
          ${pageCss}
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background-color: #ffffff !important;
            color: #000000 !important;
            font-family: ${fontFamilyCss} !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            box-sizing: border-box;
          }
          #${wrapperId} {
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
          }
          ${extraPrintCss}
        </style>
      </head>
      <body>
        <div id="${wrapperId}">
          ${printNode.innerHTML}
        </div>
      </body>
    </html>
  `);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (err) {
      console.error("Print iframe failed, fallback to window.print():", err);
      window.print();
    } finally {
      setTimeout(() => {
        document.title = prevTitle;
        try {
          document.body.removeChild(iframe);
        } catch {
          // ignore cleanup error
        }
      }, 1500);
    }
  };

  const imgs = Array.from(doc.querySelectorAll("img"));
  const imgPromises = imgs.map((img) => {
    if (img.complete) return Promise.resolve();
    return new Promise<void>((resolve) => {
      img.onload = () => resolve();
      img.onerror = () => resolve();
      setTimeout(resolve, 1500);
    });
  });

  setTimeout(() => {
    Promise.all(imgPromises).then(triggerPrint);
  }, 250);
}
