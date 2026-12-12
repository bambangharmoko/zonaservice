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
 * Collects all active stylesheet CSS text synchronously for same-origin sheets
 * and falls back to <link> tags for cross-origin sheets so the print iframe
 * renders 100% deterministically with identical styles to the preview.
 */
function collectDocumentStylesHtml(): string {
  const chunks: string[] = [];

  try {
    Array.from(document.styleSheets).forEach((sheet) => {
      try {
        const rules = sheet.cssRules;
        if (rules && rules.length > 0) {
          let cssText = "";
          for (let i = 0; i < rules.length; i++) {
            cssText += `${rules[i].cssText}\n`;
          }
          chunks.push(`<style data-cloned-sheet="true">${cssText}</style>`);
          return;
        }
      } catch {
        // Cross-origin stylesheet (e.g. Google Fonts) - keep via <link> below
      }

      if (sheet.href) {
        chunks.push(`<link rel="stylesheet" href="${sheet.href}" />`);
      }
    });
  } catch {
    // Fallback if styleSheets enumeration fails
    document.querySelectorAll('link[rel="stylesheet"], style').forEach((el) => {
      chunks.push(el.outerHTML);
    });
  }

  return chunks.join("\n");
}

/**
 * Shared isolated iframe print helper that guarantees exact @page paper size (A6 or A4)
 * and identical WYSIWYG layout to the on-screen preview without modal overlay interference.
 */
export function printDomElementInIframe(options: {
  elementId: string;
  documentTitle: string;
  pageCss: string;
  wrapperId: string;
  paperWidthCss?: string;
  fontFamilyCss?: string;
  extraPrintCss?: string;
}) {
  const {
    elementId,
    documentTitle,
    pageCss,
    wrapperId,
    paperWidthCss = "210mm",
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

  // Size iframe to actual paper width (not 0x0) so layout and breakpoints never collapse
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.left = "-99999px";
  iframe.style.top = "0";
  iframe.style.width = paperWidthCss;
  iframe.style.height = "100vh";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    try {
      document.body.removeChild(iframe);
    } catch {}
    window.print();
    document.title = prevTitle;
    return;
  }

  const styles = collectDocumentStylesHtml();
  const baseHref =
    typeof window !== "undefined" ? `${window.location.origin}/` : "/";

  doc.open();
  doc.write(`
    <!DOCTYPE html>
    <html lang="id" style="color-scheme: light;">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <base href="${baseHref}" />
        <title>${safeTitle}</title>
        ${styles}
        <style>
          ${pageCss}
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            background-color: #ffffff !important;
            color: #000000 !important;
            font-family: ${fontFamilyCss} !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            color-adjust: exact !important;
          }
          * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            color-adjust: exact !important;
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
          #${wrapperId} > #${elementId} {
            width: 100% !important;
            max-width: 100% !important;
            min-height: 0 !important;
            margin: 0 !important;
            box-shadow: none !important;
            border-radius: 0 !important;
          }
          ${extraPrintCss}
        </style>
      </head>
      <body>
        <div id="${wrapperId}">
          ${printNode.outerHTML}
        </div>
      </body>
    </html>
  `);
  doc.close();

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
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

  const linkPromises = Array.from(
    doc.querySelectorAll('link[rel="stylesheet"]')
  ).map((link) => {
    const l = link as HTMLLinkElement;
    if (l.sheet) return Promise.resolve();
    return new Promise<void>((resolve) => {
      l.onload = () => resolve();
      l.onerror = () => resolve();
      setTimeout(resolve, 1500);
    });
  });

  const imgPromises = Array.from(doc.querySelectorAll("img")).map((img) => {
    if (img.complete) return Promise.resolve();
    return new Promise<void>((resolve) => {
      img.onload = () => resolve();
      img.onerror = () => resolve();
      setTimeout(resolve, 1500);
    });
  });

  const fontPromise =
    doc.fonts && typeof doc.fonts.ready?.then === "function"
      ? doc.fonts.ready.catch(() => undefined)
      : Promise.resolve();

  Promise.all([...linkPromises, ...imgPromises, fontPromise]).then(() => {
    requestAnimationFrame(() => {
      setTimeout(triggerPrint, 80);
    });
  });
}
