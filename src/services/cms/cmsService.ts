import { api } from "@/integrations/api/client";
import type {
  CmsBlogCategory,
  CmsBlogPost,
  CmsEntityType,
  CmsLandingItem,
  CmsLandingSection,
  CmsMediaItem,
  CmsOverview,
  CmsPublicLandingPayload,
  CmsRevision,
  CmsRevisionSummary,
} from "./types";

export interface CmsRequestOptions {
  signal?: AbortSignal;
}

const API_BASE = String(import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

export function resolveCmsAssetUrl(path: string | null | undefined): string {
  const value = String(path || "").trim();
  if (!value) return "";
  if (value.startsWith("/uploads/") && API_BASE) {
    return `${API_BASE}${value}`;
  }
  return value;
}

export function sanitizeClientUrl(raw: string | null | undefined): string {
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

export function slugifyClient(input: string): string {
  return String(input || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export function toDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const sessionRes = await api.auth.getSession();
  const token = sessionRes?.data?.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function requestJson<T>(
  path: string,
  options: RequestInit & { auth?: boolean; timeoutMs?: number } = {},
  retryOn401 = true
): Promise<T> {
  const { auth = false, timeoutMs = 15000, headers: extraHeaders, signal: externalSignal, ...rest } = options;
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const authHeaders = auth ? await getAuthHeaders() : {};
    const isFormData = rest.body instanceof FormData;
    const res = await fetch(`${API_BASE}${path}`, {
      ...rest,
      signal: controller.signal,
      headers: {
        ...(isFormData ? {} : { "Content-Type": "application/json" }),
        ...authHeaders,
        ...(extraHeaders || {}),
      },
    });
    if (auth && res.status === 401 && retryOn401) {
      const refreshRes = await api.auth.refreshSession().catch(() => null);
      if (refreshRes?.data?.session?.access_token) {
        return requestJson<T>(path, options, false);
      }
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = json?.error?.message || `Permintaan gagal (${res.status})`;
      throw new Error(msg);
    }
    return (json?.data ?? null) as T;
  } finally {
    globalThis.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

// ─── Public Read API ────────────────────────────────────────────────────
export function fetchPublicLanding(signal?: AbortSignal) {
  return requestJson<CmsPublicLandingPayload>("/api/v1/cms/public/landing", {
    signal,
    timeoutMs: 5000,
  });
}

export function fetchPublicBlogList(
  params: {
    page?: number;
    limit?: number;
    category?: string;
    q?: string;
  },
  options?: CmsRequestOptions
) {
  const qs = new URLSearchParams();
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.category) qs.set("category", params.category);
  if (params.q) qs.set("q", params.q);
  const query = qs.toString();
  return requestJson<{
    items: CmsBlogPost[];
    total: number;
    page: number;
    limit: number;
    categories: CmsBlogCategory[];
  }>(`/api/v1/cms/public/blog${query ? `?${query}` : ""}`, { signal: options?.signal });
}

export function fetchPublicBlogPost(slug: string, options?: CmsRequestOptions) {
  return requestJson<CmsBlogPost>(`/api/v1/cms/public/blog/${encodeURIComponent(slug)}`, {
    signal: options?.signal,
  });
}

// ─── Admin Studio API ───────────────────────────────────────────────────
export function getCmsOverview(options?: CmsRequestOptions) {
  return requestJson<CmsOverview>("/api/v1/cms/admin/overview", {
    auth: true,
    signal: options?.signal,
  });
}

export function getCmsSetting<T = Record<string, unknown>>(
  key: "landing_settings" | "store_info",
  options?: CmsRequestOptions
) {
  return requestJson<{ key: string; data: T; updated_at: string | null }>(
    `/api/v1/cms/admin/settings/${key}`,
    { auth: true, signal: options?.signal }
  );
}

export function updateCmsSetting(
  key: "landing_settings" | "store_info",
  data: Record<string, unknown>,
  changeSummary?: string
) {
  return requestJson<{ key: string; data: Record<string, unknown>; updated_at: string }>(
    `/api/v1/cms/admin/settings/${key}`,
    {
      method: "PUT",
      auth: true,
      body: JSON.stringify({ data, change_summary: changeSummary }),
    }
  );
}

export function listLandingItems(section?: CmsLandingSection, options?: CmsRequestOptions) {
  const qs = section ? `?section=${encodeURIComponent(section)}` : "";
  return requestJson<CmsLandingItem[]>(`/api/v1/cms/admin/landing-items${qs}`, {
    auth: true,
    signal: options?.signal,
  });
}

export function createLandingItem(payload: Partial<CmsLandingItem> & { change_summary?: string }) {
  return requestJson<CmsLandingItem>("/api/v1/cms/admin/landing-items", {
    method: "POST",
    auth: true,
    body: JSON.stringify(payload),
  });
}

export function updateLandingItem(
  id: string,
  payload: Partial<CmsLandingItem> & { change_summary?: string }
) {
  return requestJson<CmsLandingItem>(`/api/v1/cms/admin/landing-items/${id}`, {
    method: "PATCH",
    auth: true,
    body: JSON.stringify(payload),
  });
}

export function deleteLandingItem(id: string) {
  return requestJson<{ id: string }>(`/api/v1/cms/admin/landing-items/${id}`, {
    method: "DELETE",
    auth: true,
  });
}

export function reorderCmsItems(params: {
  target: "landing_items" | "blog_categories";
  section?: CmsLandingSection;
  ids: string[];
}) {
  return requestJson<{ updated: number }>("/api/v1/cms/admin/reorder", {
    method: "POST",
    auth: true,
    body: JSON.stringify(params),
  });
}

export function listBlogPosts(
  params: { status?: string; category_id?: string; q?: string } = {},
  options?: CmsRequestOptions
) {
  const qs = new URLSearchParams();
  if (params.status) qs.set("status", params.status);
  if (params.category_id) qs.set("category_id", params.category_id);
  if (params.q) qs.set("q", params.q);
  const query = qs.toString();
  return requestJson<CmsBlogPost[]>(`/api/v1/cms/admin/blog/posts${query ? `?${query}` : ""}`, {
    auth: true,
    signal: options?.signal,
  });
}

export function getBlogPost(id: string, options?: CmsRequestOptions) {
  return requestJson<CmsBlogPost>(`/api/v1/cms/admin/blog/posts/${id}`, {
    auth: true,
    signal: options?.signal,
  });
}

export function createBlogPost(payload: Partial<CmsBlogPost> & { change_summary?: string }) {
  return requestJson<CmsBlogPost>("/api/v1/cms/admin/blog/posts", {
    method: "POST",
    auth: true,
    body: JSON.stringify(payload),
  });
}

export function updateBlogPost(
  id: string,
  payload: Partial<CmsBlogPost> & { change_summary?: string }
) {
  return requestJson<CmsBlogPost>(`/api/v1/cms/admin/blog/posts/${id}`, {
    method: "PATCH",
    auth: true,
    body: JSON.stringify(payload),
  });
}

export function deleteBlogPost(id: string) {
  return requestJson<{ id: string }>(`/api/v1/cms/admin/blog/posts/${id}`, {
    method: "DELETE",
    auth: true,
  });
}

export function listBlogCategories(options?: CmsRequestOptions) {
  return requestJson<CmsBlogCategory[]>("/api/v1/cms/admin/blog/categories", {
    auth: true,
    signal: options?.signal,
  });
}

export function createBlogCategory(payload: {
  name: string;
  slug?: string;
  description?: string;
}) {
  return requestJson<CmsBlogCategory>("/api/v1/cms/admin/blog/categories", {
    method: "POST",
    auth: true,
    body: JSON.stringify(payload),
  });
}

export function updateBlogCategory(
  id: string,
  payload: { name?: string; slug?: string; description?: string }
) {
  return requestJson<CmsBlogCategory>(`/api/v1/cms/admin/blog/categories/${id}`, {
    method: "PATCH",
    auth: true,
    body: JSON.stringify(payload),
  });
}

export function deleteBlogCategory(id: string) {
  return requestJson<{ id: string }>(`/api/v1/cms/admin/blog/categories/${id}`, {
    method: "DELETE",
    auth: true,
  });
}

export function listCmsMedia(
  params: { folder?: string; q?: string } = {},
  options?: CmsRequestOptions
) {
  const qs = new URLSearchParams();
  if (params.folder) qs.set("folder", params.folder);
  if (params.q) qs.set("q", params.q);
  const query = qs.toString();
  return requestJson<CmsMediaItem[]>(`/api/v1/cms/admin/media${query ? `?${query}` : ""}`, {
    auth: true,
    signal: options?.signal,
  });
}

export function uploadCmsMedia(formData: FormData, options?: CmsRequestOptions) {
  return requestJson<CmsMediaItem>("/api/v1/cms/admin/media", {
    method: "POST",
    auth: true,
    body: formData,
    timeoutMs: 30000,
    signal: options?.signal,
  });
}

export function updateCmsMedia(id: string, payload: { alt_text: string }) {
  return requestJson<CmsMediaItem>(`/api/v1/cms/admin/media/${id}`, {
    method: "PATCH",
    auth: true,
    body: JSON.stringify(payload),
  });
}

export function deleteCmsMedia(id: string) {
  return requestJson<{ id: string }>(`/api/v1/cms/admin/media/${id}`, {
    method: "DELETE",
    auth: true,
  });
}

export function listCmsRevisions(
  entityType: CmsEntityType,
  entityId: string,
  options?: CmsRequestOptions
) {
  const qs = new URLSearchParams({ entity_type: entityType, entity_id: entityId });
  return requestJson<CmsRevisionSummary[]>(`/api/v1/cms/admin/revisions?${qs.toString()}`, {
    auth: true,
    signal: options?.signal,
  });
}

export function getCmsRevision(revisionId: string, options?: CmsRequestOptions) {
  return requestJson<CmsRevision>(
    `/api/v1/cms/admin/revisions/${encodeURIComponent(revisionId)}`,
    { auth: true, signal: options?.signal }
  );
}

export function restoreCmsRevision(revisionId: string) {
  return requestJson<Record<string, unknown>>(
    `/api/v1/cms/admin/revisions/${revisionId}/restore`,
    {
      method: "POST",
      auth: true,
    }
  );
}
