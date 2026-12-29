import { config } from "./config";

export const REFRESH_TOKEN_COOKIE = "zontra_refresh_token";
export const REFRESH_TOKEN_COOKIE_PATH = "/api/v1/auth";

function isHttpsRequest(request: Request): boolean {
  const forwarded = (request.headers.get("x-forwarded-proto") || "").split(",")[0]?.trim().toLowerCase();
  if (forwarded === "https") return true;
  const cfVisitor = request.headers.get("cf-visitor") || "";
  if (/"scheme"\s*:\s*"https"/i.test(cfVisitor)) return true;
  let host = "";
  try {
    host = new URL(request.url).hostname;
  } catch {
    // ignore invalid URL
  }
  if (!host) host = (request.headers.get("host") || "").split(":")[0];
  const normalizedHost = host.replace(/^\[|\]$/g, "").toLowerCase();
  // Production hosts are served over HTTPS (Cloudflare Tunnel/Caddy); localhost dev stays HTTP-friendly.
  if (
    normalizedHost &&
    normalizedHost !== "localhost" &&
    normalizedHost !== "127.0.0.1" &&
    normalizedHost !== "::1"
  ) {
    return true;
  }
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function getCookieValue(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") || "";
  if (!header) return null;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key !== name) continue;
    const raw = trimmed.slice(eq + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

function baseCookieAttributes(request: Request): string {
  const parts = [
    `Path=${REFRESH_TOKEN_COOKIE_PATH}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (isHttpsRequest(request)) parts.push("Secure");
  return parts.join("; ");
}

export function buildRefreshTokenCookie(
  token: string,
  request: Request,
  maxAgeSeconds: number = config.refreshTokenTtlSeconds
): string {
  const maxAge = Math.max(1, Math.floor(Number(maxAgeSeconds) || config.refreshTokenTtlSeconds));
  return `${REFRESH_TOKEN_COOKIE}=${encodeURIComponent(token)}; Max-Age=${maxAge}; ${baseCookieAttributes(request)}`;
}

export function buildClearRefreshTokenCookie(request: Request): string {
  return `${REFRESH_TOKEN_COOKIE}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; ${baseCookieAttributes(request)}`;
}
