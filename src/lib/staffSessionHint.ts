/**
 * Non-sensitive cross-subdomain hint cookie used only to decide whether the public
 * tracking page should redirect a logged-in staff user to the admin dashboard.
 * The actual JWT/session remains in localStorage on the admin origin.
 */
export const STAFF_SESSION_HINT_COOKIE = "zontra_staff_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

function cookieAttributes(): string {
  const parts = ["Path=/", "SameSite=Lax"];
  if (typeof window !== "undefined") {
    const { hostname, protocol } = window.location;
    const isLocal =
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "[::1]" ||
      hostname === "::1";
    if (!isLocal) {
      const bareHost = hostname.replace(/^dashboard\./i, "").replace(/^www\./i, "");
      const segments = bareHost.split(".").filter(Boolean);
      if (segments.length >= 2) {
        parts.push(`Domain=.${segments.slice(-2).join(".")}`);
      }
    }
    if (protocol === "https:") parts.push("Secure");
  }
  return parts.join("; ");
}

export function setStaffSessionHintCookie(): void {
  if (typeof document === "undefined") return;
  document.cookie = `${STAFF_SESSION_HINT_COOKIE}=1; Max-Age=${MAX_AGE_SECONDS}; ${cookieAttributes()}`;
}

export function clearStaffSessionHintCookie(): void {
  if (typeof document === "undefined") return;
  document.cookie = `${STAFF_SESSION_HINT_COOKIE}=; Max-Age=0; ${cookieAttributes()}`;
}

export function hasStaffSessionHintCookie(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie
    .split(";")
    .some((part) => part.trim().startsWith(`${STAFF_SESSION_HINT_COOKIE}=`));
}
