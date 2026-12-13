/**
 * Shared client-side security utilities for ZONTRA.
 * Note: Server-side RLS, Edge Function JWT checks, and Storage bucket policies
 * remain the authoritative security boundary.
 */

export const SAFE_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const SAFE_IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp"] as const;

export const BLOCKED_DANGEROUS_EXTENSIONS = [
  "svg",
  "svgz",
  "html",
  "htm",
  "xhtml",
  "js",
  "mjs",
  "cjs",
  "jsx",
  "tsx",
  "exe",
  "bat",
  "cmd",
  "sh",
  "php",
  "py",
  "ps1",
  "dll",
  "msi",
] as const;

export const MAX_SAFE_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Strictly validates image uploads to prevent Stored XSS (.svg/.html/.js) and oversized payloads.
 */
export function validateSafeImageFile(
  file: File,
  maxBytes: number = MAX_SAFE_IMAGE_SIZE_BYTES
): string | null {
  if (!file || file.size <= 0) {
    return "File gambar kosong atau tidak valid.";
  }

  if (file.size > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    return `Ukuran gambar maksimal ${maxMb} MB.`;
  }

  const ext = file.name.split(".").pop()?.toLowerCase().trim() || "";
  if (
    BLOCKED_DANGEROUS_EXTENSIONS.includes(
      ext as (typeof BLOCKED_DANGEROUS_EXTENSIONS)[number]
    )
  ) {
    return "Tipe file berbahaya (.svg/.html/.js/.exe) ditolak demi keamanan.";
  }

  const mime = (file.type || "").toLowerCase().trim();
  if (
    mime.includes("svg") ||
    mime.includes("html") ||
    mime.includes("javascript") ||
    mime.includes("ecmascript")
  ) {
    return "File SVG/HTML/Script tidak diizinkan.";
  }

  if (
    !SAFE_IMAGE_MIME_TYPES.includes(
      mime as (typeof SAFE_IMAGE_MIME_TYPES)[number]
    )
  ) {
    return "Format file tidak didukung. Gunakan JPG, PNG, atau WEBP.";
  }

  if (
    ext &&
    !SAFE_IMAGE_EXTENSIONS.includes(ext as (typeof SAFE_IMAGE_EXTENSIONS)[number])
  ) {
    return "Ekstensi file harus .jpg, .jpeg, .png, atau .webp.";
  }

  return null;
}

/**
 * Strips null bytes and unsafe ASCII control characters from user-supplied text.
 */
export function sanitizePlainText(value: string, maxLen = 4000): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLen);
}

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_LOCKOUT_MS = 60_000;

interface RateLimitRecord {
  attempts: number[];
  lockedUntil: number;
}

function readRateLimitRecord(key: string): RateLimitRecord {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { attempts: [], lockedUntil: 0 };
    const parsed = JSON.parse(raw);
    return {
      attempts: Array.isArray(parsed?.attempts)
        ? parsed.attempts.filter((n: unknown) => typeof n === "number")
        : [],
      lockedUntil: typeof parsed?.lockedUntil === "number" ? parsed.lockedUntil : 0,
    };
  } catch {
    return { attempts: [], lockedUntil: 0 };
  }
}

function writeRateLimitRecord(key: string, record: RateLimitRecord): void {
  try {
    localStorage.setItem(key, JSON.stringify(record));
  } catch {
    // ignore storage quota errors
  }
}

export function getRateLimitStatus(scope: string): {
  blocked: boolean;
  remainingSeconds: number;
  attemptsRemaining: number;
} {
  const key = `zontra_rl_${scope}`;
  const now = Date.now();
  const record = readRateLimitRecord(key);

  if (record.lockedUntil > now) {
    return {
      blocked: true,
      remainingSeconds: Math.max(1, Math.ceil((record.lockedUntil - now) / 1000)),
      attemptsRemaining: 0,
    };
  }

  const recent = record.attempts.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length !== record.attempts.length || record.lockedUntil > 0) {
    writeRateLimitRecord(key, { attempts: recent, lockedUntil: 0 });
  }

  return {
    blocked: false,
    remainingSeconds: 0,
    attemptsRemaining: Math.max(0, RATE_LIMIT_MAX_ATTEMPTS - recent.length),
  };
}

export function recordRateLimitFailure(scope: string): {
  blocked: boolean;
  remainingSeconds: number;
  attemptsRemaining: number;
} {
  const key = `zontra_rl_${scope}`;
  const now = Date.now();
  const record = readRateLimitRecord(key);

  if (record.lockedUntil > now) {
    return {
      blocked: true,
      remainingSeconds: Math.max(1, Math.ceil((record.lockedUntil - now) / 1000)),
      attemptsRemaining: 0,
    };
  }

  const recent = record.attempts.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  recent.push(now);

  if (recent.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    const lockedUntil = now + RATE_LIMIT_LOCKOUT_MS;
    writeRateLimitRecord(key, { attempts: recent, lockedUntil });
    return {
      blocked: true,
      remainingSeconds: Math.ceil(RATE_LIMIT_LOCKOUT_MS / 1000),
      attemptsRemaining: 0,
    };
  }

  writeRateLimitRecord(key, { attempts: recent, lockedUntil: 0 });
  return {
    blocked: false,
    remainingSeconds: 0,
    attemptsRemaining: Math.max(0, RATE_LIMIT_MAX_ATTEMPTS - recent.length),
  };
}

export function resetRateLimit(scope: string): void {
  try {
    localStorage.removeItem(`zontra_rl_${scope}`);
  } catch {
    // ignore
  }
}
