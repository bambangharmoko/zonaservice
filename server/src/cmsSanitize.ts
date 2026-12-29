const ALLOWED_STATUSES = new Set(["draft", "scheduled", "published", "archived"]);
export type CmsStatus = "draft" | "scheduled" | "published" | "archived";

export function slugify(input: string): string {
  return String(input || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export function sanitizeCmsUrl(raw: string | null | undefined): string {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  if (value.startsWith("#")) return value;
  const lower = value.toLowerCase();
  if (
    lower.startsWith("https://") ||
    lower.startsWith("http://") ||
    lower.startsWith("mailto:") ||
    lower.startsWith("tel:")
  ) {
    return value;
  }
  return "";
}

const DANGEROUS_BLOCK_TAGS = [
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "form",
  "svg",
  "math",
  "meta",
  "base",
  "link",
  "input",
  "textarea",
  "button",
];

const TAG_STRIP_REGEXES = DANGEROUS_BLOCK_TAGS.map((tag) => ({
  pair: new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, "gi"),
  selfClosing: new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi"),
}));

/**
 * Strips dangerous tags (fixed-point loop to block nested bypasses), inline event handlers,
 * and unsafe URI/navigation attributes from rich HTML.
 * Pairs with client-side DOMPurify rendering for defense in depth.
 */
export function sanitizeCmsHtml(raw: string): string {
  let html = String(raw || "");
  let previous = "";
  let iterations = 0;

  while (html !== previous && iterations < 5) {
    previous = html;
    iterations += 1;
    for (const { pair, selfClosing } of TAG_STRIP_REGEXES) {
      html = html.replace(pair, "");
      html = html.replace(selfClosing, "");
    }
  }

  // Remove inline event handlers (onclick, onerror, onload, etc.) and high-risk attributes.
  html = html.replace(
    /\s+(?:on[a-z]+|srcdoc|formaction|xlink:href|srcset)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    ""
  );
  // Sanitize href / src attributes to reject javascript:, vbscript:, data: URIs.
  html = html.replace(
    /\s(href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (_match, attr: string, dq: string | undefined, sq: string | undefined, uq: string | undefined) => {
      const candidate = (dq ?? sq ?? uq ?? "").trim();
      const safe = sanitizeCmsUrl(candidate);
      if (!safe) return "";
      const escaped = safe.replace(/"/g, "&quot;");
      return ` ${attr.toLowerCase()}="${escaped}"`;
    }
  );
  return html.trim();
}

export function estimateReadingMinutes(content: string): number {
  const plain = String(content || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`~[\]()-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return 1;
  const words = plain.split(" ").filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

export interface PublishLifecycleResult {
  status: CmsStatus;
  publishedAt: string | null;
}

export function validatePublishLifecycle(
  rawStatus: string | undefined | null,
  rawPublishedAt: string | undefined | null
): { ok: true; value: PublishLifecycleResult } | { ok: false; error: string } {
  const status = String(rawStatus || "draft").toLowerCase().trim();
  if (!ALLOWED_STATUSES.has(status)) {
    return { ok: false, error: `Status tidak valid: ${rawStatus}` };
  }

  let parsedDate: Date | null = null;
  if (rawPublishedAt !== undefined && rawPublishedAt !== null && String(rawPublishedAt).trim() !== "") {
    const d = new Date(String(rawPublishedAt));
    if (Number.isNaN(d.getTime())) {
      return { ok: false, error: "Format tanggal publikasi (published_at) tidak valid" };
    }
    parsedDate = d;
  }

  if (status === "scheduled" && !parsedDate) {
    return { ok: false, error: "Status 'scheduled' wajib menyertakan tanggal publikasi (published_at)" };
  }

  if (status === "published" && !parsedDate) {
    parsedDate = new Date();
  }

  return {
    ok: true,
    value: {
      status: status as CmsStatus,
      publishedAt: parsedDate ? parsedDate.toISOString() : null,
    },
  };
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(id: string): boolean {
  return UUID_RE.test(String(id || "").trim());
}

export function sanitizeFolderName(raw: string | undefined | null): string {
  const cleaned = String(raw || "general")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]/g, "");
  return cleaned || "general";
}
