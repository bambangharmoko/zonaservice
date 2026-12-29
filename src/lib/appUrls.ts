/**
 * URL helpers for the separated public site (zonaservice.id) and admin dashboard
 * (dashboard.zonaservice.id / separate admin port).
 */
const ADMIN_URL_OVERRIDE = String(import.meta.env.VITE_ADMIN_URL || "").replace(/\/+$/, "");

export function getAdminUrl(path = "/"): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  if (ADMIN_URL_OVERRIDE) return `${ADMIN_URL_OVERRIDE}${normalizedPath}`;
  if (typeof window === "undefined") return normalizedPath;

  const { protocol, hostname, port } = window.location;
  const portSuffix = port ? `:${port}` : "";

  if (hostname.startsWith("dashboard.")) {
    return `${protocol}//${hostname}${portSuffix}${normalizedPath}`;
  }

  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]") {
    const adminPort = (import.meta.env.VITE_ADMIN_PORT as string | undefined) || "8081";
    return `${protocol}//${hostname}:${adminPort}${normalizedPath}`;
  }

  const bareHost = hostname.replace(/^www\./i, "");
  return `${protocol}//dashboard.${bareHost}${portSuffix}${normalizedPath}`;
}

export function redirectToAdmin(path = "/"): void {
  if (typeof window === "undefined") return;
  window.location.replace(getAdminUrl(path));
}

const PUBLIC_URL_OVERRIDE = String(import.meta.env.VITE_PUBLIC_URL || "").replace(/\/+$/, "");

export function getPublicUrl(path = "/"): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  if (PUBLIC_URL_OVERRIDE) return `${PUBLIC_URL_OVERRIDE}${normalizedPath}`;
  if (typeof window === "undefined") return normalizedPath;

  const { protocol, hostname, port } = window.location;
  const portSuffix = port ? `:${port}` : "";

  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]") {
    const publicPort = (import.meta.env.VITE_PUBLIC_PORT as string | undefined) || "8080";
    return `${protocol}//${hostname}:${publicPort}${normalizedPath}`;
  }

  const bareHost = hostname.replace(/^dashboard\./i, "");
  return `${protocol}//${bareHost}${portSuffix}${normalizedPath}`;
}

export function isAdminOrigin(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const admin = new URL(getAdminUrl("/"), window.location.origin);
    return admin.origin === window.location.origin;
  } catch {
    return false;
  }
}
