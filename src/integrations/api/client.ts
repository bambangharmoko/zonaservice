/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * ZONTRA self-hosted API client.
 * Drop-in replacement for the previous server client used by UI/services.
 * Backed by the Bun + Elysia API (`server/`) and PostgreSQL.
 */
import { pwaAuthStorageAdapter, isInstalledPWA } from "@/lib/pwaAuthStorage";
import { clearStaffSessionHintCookie, setStaffSessionHintCookie } from "@/lib/staffSessionHint";

export { isInstalledPWA, pwaAuthStorageAdapter };

const API_BASE = String(import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const SESSION_KEY = "sb-zontra-auth-token";

export interface ApiError {
  message: string;
  code?: string;
  status?: number;
  details?: string;
  context?: { json: () => Promise<any>; text: () => Promise<string>; status?: number };
}

export interface ApiSessionUser {
  id: string;
  email?: string;
  user_metadata?: Record<string, any>;
  aud?: string;
  role?: string;
  app_metadata?: Record<string, any>;
  identities?: any[];
}

export interface ApiSession {
  access_token: string;
  /** Legacy only: new sessions keep the refresh token in an HttpOnly cookie. */
  refresh_token?: string;
  expires_at?: number;
  expires_in?: number;
  token_type?: string;
  user: ApiSessionUser;
}

type AuthEvent = "INITIAL_SESSION" | "SIGNED_IN" | "SIGNED_OUT" | "TOKEN_REFRESHED" | "USER_UPDATED" | string;
type AuthListener = (event: AuthEvent, session: ApiSession | null) => void;

const authListeners = new Set<AuthListener>();

function apiUrl(path: string) {
  return `${API_BASE}${path}`;
}

function readStoredSession(): ApiSession | null {
  try {
    const raw = pwaAuthStorageAdapter.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.access_token && parsed?.user ? (parsed as ApiSession) : null;
  } catch {
    return null;
  }
}

let currentSession: ApiSession | null = readStoredSession();
if (currentSession?.user) setStaffSessionHintCookie();

// Keep this tab's in-memory session aligned with login/logout/rotation in other tabs.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== SESSION_KEY) return;
    const next = readStoredSession();
    currentSession = next;
    emitAuthEvent(next?.user ? "TOKEN_REFRESHED" : "SIGNED_OUT", next);
  });
}

function stripRefreshTokenForStorage(session: ApiSession): ApiSession {
  const { refresh_token: _legacyRefreshToken, ...safeSession } = session;
  return safeSession;
}

function persistSession(session: ApiSession | null) {
  currentSession = session;
  try {
    if (session) {
      pwaAuthStorageAdapter.setItem(SESSION_KEY, JSON.stringify(stripRefreshTokenForStorage(session)));
    } else {
      pwaAuthStorageAdapter.removeItem(SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
  if (session?.user) setStaffSessionHintCookie();
  else clearStaffSessionHintCookie();
}

function emitAuthEvent(event: AuthEvent, session: ApiSession | null) {
  authListeners.forEach((listener) => {
    try {
      listener(event, session);
    } catch (err) {
      console.warn("[Auth] listener error:", err);
    }
  });
}

function toApiError(body: any, status: number, fallback = "Request gagal"): ApiError {
  const err = body?.error;
  if (typeof err === "string") return { message: err, code: "API_ERROR", status };
  if (err && typeof err === "object") {
    return {
      message: err.message || fallback,
      code: err.code,
      status: err.status || status,
      details: err.details,
    };
  }
  return { message: body?.message || fallback, code: "API_ERROR", status };
}

async function authHeader(): Promise<Record<string, string>> {
  return currentSession?.access_token ? { Authorization: `Bearer ${currentSession.access_token}` } : {};
}

type RefreshSessionResult = {
  data: { session: ApiSession | null };
  error: ApiError | null;
};

let refreshInFlight: Promise<RefreshSessionResult> | null = null;

/**
 * Single-flight refresh: concurrent 401 retries / boot checks share one rotation request,
 * preventing refresh-token reuse races that revoke the session and force a re-login.
 */
type RefreshLockManager = {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
};

function withRefreshLock<T>(callback: () => Promise<T>): Promise<T> {
  const locks =
    typeof navigator !== "undefined"
      ? (navigator as Navigator & { locks?: RefreshLockManager }).locks
      : undefined;
  if (locks?.request) {
    return locks.request("zontra-auth-refresh", callback);
  }
  return callback();
}

function adoptNewerStoredSession(attemptedAccessToken: string | null): ApiSession | null {
  const latest = readStoredSession();
  if (
    latest?.user &&
    latest.access_token &&
    latest.access_token !== attemptedAccessToken
  ) {
    currentSession = latest;
    return latest;
  }
  return null;
}

function refreshSessionSingleFlight(allowCookieOnly = false): Promise<RefreshSessionResult> {
  if (refreshInFlight) return refreshInFlight;

  const storedSession = currentSession || readStoredSession();
  const legacyRefreshToken = storedSession?.refresh_token || null;
  const attemptedAccessToken = storedSession?.access_token || null;
  if (!storedSession?.user && !allowCookieOnly) {
    return Promise.resolve({
      data: { session: null },
      error: toApiError({ error: { message: "No active session" } }, 401),
    });
  }

  refreshInFlight = withRefreshLock(async (): Promise<RefreshSessionResult> => {
    // Another tab may have rotated the token while we waited for the cross-tab lock.
    const alreadyRotated = adoptNewerStoredSession(attemptedAccessToken);
    if (alreadyRotated) {
      return { data: { session: alreadyRotated }, error: null };
    }
    try {
      const res = await fetch(apiUrl("/api/v1/auth/refresh"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(legacyRefreshToken ? { refresh_token: legacyRefreshToken } : {}),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.data?.session) {
        const error = toApiError(body, res.status, "Gagal memperbarui sesi");
        if (res.status === 401 || res.status === 400) {
          // Never wipe a newer session written by another tab during the rotation.
          const newer = adoptNewerStoredSession(attemptedAccessToken);
          if (newer) return { data: { session: newer }, error: null };
          persistSession(null);
          emitAuthEvent("SIGNED_OUT", null);
        }
        return { data: { session: null }, error };
      }
      const session = body.data.session as ApiSession;
      persistSession(session);
      emitAuthEvent("TOKEN_REFRESHED", session);
      return { data: { session }, error: null };
    } catch (err: any) {
      return {
        data: { session: null },
        error: { message: err?.message || "Network error" } as ApiError,
      };
    }
  }).finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

async function tryRefreshSession(): Promise<boolean> {
  const result = await refreshSessionSingleFlight();
  return Boolean(result.data.session);
}

async function apiFetch(path: string, init: RequestInit = {}, retryOn401 = true): Promise<Response> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
    ...(await authHeader()),
  };
  let res: Response;
  try {
    res = await fetch(apiUrl(path), { ...init, headers, credentials: init.credentials ?? "include" });
  } catch (err: any) {
    if (init.signal?.aborted || err?.name === "AbortError") {
      throw Object.assign(new Error("Aborted"), { name: "AbortError" });
    }
    throw new Error(err?.message || "Failed to fetch");
  }
  if (
    res.status === 401 &&
    retryOn401 &&
    currentSession?.user &&
    !path.startsWith("/api/v1/auth/")
  ) {
    const refreshed = await tryRefreshSession();
    if (refreshed) return apiFetch(path, init, false);
  }
  return res;
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

const auth = {
  async getSession() {
    return { data: { session: currentSession }, error: null as ApiError | null };
  },

  async getUser() {
    if (!currentSession?.user) return { data: { user: null }, error: null as ApiError | null };
    return { data: { user: currentSession.user }, error: null as ApiError | null };
  },

  async refreshSession(options?: { allowCookieOnly?: boolean }) {
    return refreshSessionSingleFlight(Boolean(options?.allowCookieOnly));
  },

  async signInWithPassword({ email, password }: { email: string; password: string }) {
    try {
      const res = await apiFetch(
        "/api/v1/auth/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identifier: email, password }),
        },
        false
      );
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.data?.session) {
        return { data: { user: null, session: null }, error: toApiError(body, res.status, "Login gagal") };
      }
      const session = body.data.session as ApiSession;
      persistSession(session);
      emitAuthEvent("SIGNED_IN", session);
      return { data: { user: session.user, session }, error: null as ApiError | null };
    } catch (err: any) {
      return { data: { user: null, session: null }, error: { message: err?.message || "Failed to fetch" } as ApiError };
    }
  },

  async createUser(payload: {
    email: string;
    username: string;
    full_name: string;
    password: string;
    role: "owner" | "admin" | "technician" | "finance";
  }) {
    try {
      const res = await apiFetch("/api/v1/auth/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || body?.error) {
        return { data: null, error: toApiError(body, res.status, "Gagal membuat akun") };
      }
      return { data: body?.data ?? null, error: null as ApiError | null };
    } catch (err: any) {
      return { data: null, error: { message: err?.message || "Failed to fetch" } as ApiError };
    }
  },

  async signOut() {
    const refreshToken = currentSession?.refresh_token;
    try {
      await fetch(apiUrl("/api/v1/auth/logout"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify(refreshToken ? { refresh_token: refreshToken } : {}),
      });
    } catch {
      // ignore network error on logout
    }
    persistSession(null);
    closeRealtimeSocket();
    emitAuthEvent("SIGNED_OUT", null);
    return { error: null as ApiError | null };
  },

  async updateUser(attributes: { password?: string; data?: Record<string, unknown> }) {
    if (!attributes?.password) return { data: { user: currentSession?.user ?? null }, error: null as ApiError | null };
    try {
      const res = await apiFetch("/api/v1/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: attributes.password }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) return { data: { user: null }, error: toApiError(body, res.status, "Gagal memperbarui password") };
      if (currentSession) {
        currentSession = { ...currentSession, user: { ...currentSession.user, user_metadata: { ...currentSession.user.user_metadata, ...(attributes.data || {}) } } };
        persistSession(currentSession);
      }
      return { data: { user: currentSession?.user ?? null }, error: null as ApiError | null };
    } catch (err: any) {
      return { data: { user: null }, error: { message: err?.message || "Failed to fetch" } as ApiError };
    }
  },

  onAuthStateChange(callback: AuthListener) {
    authListeners.add(callback);
    window.setTimeout(() => {
      if (authListeners.has(callback)) {
        try {
          callback("INITIAL_SESSION", currentSession);
        } catch {
          // ignore listener errors
        }
      }
    }, 0);
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            authListeners.delete(callback);
          },
        },
      },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Database query builder compatible with existing server chains     */
/* ------------------------------------------------------------------ */

type Filter =
  | { column: string; op: string; value?: unknown }
  | { or: string };

function normalizeValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  return value;
}

class QueryBuilder implements PromiseLike<{ data: any; error: ApiError | null }> {
  private table: string;
  private action: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private selectStr = "*";
  private filters: Filter[] = [];
  private orders: { column: string; ascending?: boolean }[] = [];
  private limitValue: number | null = null;
  private singleMode: "single" | "maybeSingle" | null = null;
  private values: Record<string, unknown> | Record<string, unknown>[] | undefined;
  private onConflict: string | null = null;
  private returning: string | null = null;
  private abortSignalValue?: AbortSignal;

  constructor(table: string) {
    this.table = table;
  }

  select(columns = "*", _options?: unknown) {
    this.selectStr = columns || "*";
    if (this.action !== "select") this.returning = columns || "*";
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]) {
    this.action = "insert";
    this.values = values;
    return this;
  }

  update(values: Record<string, unknown>) {
    this.action = "update";
    this.values = values;
    return this;
  }

  upsert(values: Record<string, unknown> | Record<string, unknown>[], options?: { onConflict?: string }) {
    this.action = "upsert";
    this.values = values;
    this.onConflict = options?.onConflict || null;
    return this;
  }

  delete() {
    this.action = "delete";
    return this;
  }

  private addFilter(column: string, op: string, value?: unknown) {
    this.filters.push({ column, op, value: normalizeValue(value) });
    return this;
  }

  eq(column: string, value: unknown) {
    return this.addFilter(column, "eq", value);
  }
  neq(column: string, value: unknown) {
    return this.addFilter(column, "neq", value);
  }
  gt(column: string, value: unknown) {
    return this.addFilter(column, "gt", value);
  }
  gte(column: string, value: unknown) {
    return this.addFilter(column, "gte", value);
  }
  lt(column: string, value: unknown) {
    return this.addFilter(column, "lt", value);
  }
  lte(column: string, value: unknown) {
    return this.addFilter(column, "lte", value);
  }
  like(column: string, value: unknown) {
    return this.addFilter(column, "like", value);
  }
  ilike(column: string, value: unknown) {
    return this.addFilter(column, "ilike", value);
  }
  in(column: string, values: readonly unknown[]) {
    return this.addFilter(column, "in", Array.from(values || []).map(normalizeValue));
  }
  is(column: string, value: unknown) {
    return this.addFilter(column, "is", value);
  }
  contains(column: string, value: unknown) {
    return this.addFilter(column, "contains", value);
  }
  match(criteria: Record<string, unknown>) {
    Object.entries(criteria || {}).forEach(([column, value]) => this.addFilter(column, "eq", value));
    return this;
  }
  not(column: string, op: string, value: unknown) {
    if (op === "is") return this.addFilter(column, "not_is", value);
    if (op === "in") return this.addFilter(column, "in", (Array.isArray(value) ? value : []).map(normalizeValue));
    return this.addFilter(column, op, value);
  }
  or(expression: string) {
    this.filters.push({ or: expression });
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.orders.push({ column, ascending: options?.ascending !== false });
    return this;
  }
  limit(value: number) {
    this.limitValue = value;
    return this;
  }
  abortSignal(signal: AbortSignal) {
    this.abortSignalValue = signal;
    return this;
  }
  single() {
    this.singleMode = "single";
    return this;
  }
  maybeSingle() {
    this.singleMode = "maybeSingle";
    return this;
  }

  private async execute(): Promise<{ data: any; error: ApiError | null }> {
    const body = {
      action: this.action,
      select: this.selectStr,
      filters: this.filters,
      orders: this.orders,
      limit: this.limitValue,
      single: this.singleMode,
      values: this.values,
      onConflict: this.onConflict,
      returning: this.returning,
    };
    try {
      const res = await apiFetch(`/api/v1/db/${encodeURIComponent(this.table)}/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: this.abortSignalValue,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.error) {
        return { data: null, error: toApiError(json, res.status, "Query gagal") };
      }
      return { data: json?.data ?? null, error: null };
    } catch (err: any) {
      if (err?.name === "AbortError") {
        return { data: null, error: { message: "Aborted", name: "AbortError" } as any };
      }
      return { data: null, error: { message: err?.message || "Failed to fetch", code: "NETWORK" } };
    }
  }

  then<TResult1 = { data: any; error: ApiError | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: any; error: ApiError | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

/* ------------------------------------------------------------------ */
/* RPC                                                                 */
/* ------------------------------------------------------------------ */

async function rpc(name: string, args: Record<string, unknown> = {}) {
  try {
    const res = await apiFetch(`/api/v1/rpc/${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args || {}),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || json?.error) return { data: null, error: toApiError(json, res.status, `RPC ${name} gagal`) };
    return { data: json?.data ?? null, error: null as ApiError | null };
  } catch (err: any) {
    return { data: null, error: { message: err?.message || "Failed to fetch", code: "NETWORK" } as ApiError };
  }
}

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

function publicUrlFor(bucket: string, path: string) {
  const base = API_BASE || (typeof window !== "undefined" ? window.location.origin : "");
  const cleanPath = String(path || "").replace(/^\/+/, "");
  return `${base}/uploads/${bucket}/${cleanPath}`;
}

function storageFrom(bucket: string) {
  return {
    async upload(filePath: string, file: File | Blob, options?: { contentType?: string; upsert?: boolean; cacheControl?: string }) {
      try {
        const encodedPath = String(filePath || "")
          .split("/")
          .map((s) => encodeURIComponent(s))
          .join("/");
        const form = new FormData();
        const filename = (file as File)?.name || String(filePath).split("/").pop() || "file";
        form.append("file", file, filename);
        const res = await apiFetch(`/api/v1/storage/${bucket}/${encodedPath}`, {
          method: "POST",
          body: form,
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || json?.error) return { data: null, error: toApiError(json, res.status, "Upload gagal") };
        return { data: json.data, error: null as ApiError | null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || "Failed to fetch", code: "NETWORK" } as ApiError };
      }
    },

    async remove(paths: string[]) {
      try {
        const res = await apiFetch(`/api/v1/storage/${bucket}/remove`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ paths }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || json?.error) return { data: null, error: toApiError(json, res.status, "Hapus file gagal") };
        return { data: json.data, error: null as ApiError | null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || "Failed to fetch", code: "NETWORK" } as ApiError };
      }
    },

    async list(folder?: string) {
      try {
        const prefix = folder ? `?prefix=${encodeURIComponent(folder)}` : "";
        const res = await apiFetch(`/api/v1/storage/${bucket}/list${prefix}`);
        const json = await res.json().catch(() => null);
        if (!res.ok || json?.error) return { data: null, error: toApiError(json, res.status, "List file gagal") };
        return { data: json.data || [], error: null as ApiError | null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || "Failed to fetch", code: "NETWORK" } as ApiError };
      }
    },

    getPublicUrl(filePath: string) {
      return { data: { publicUrl: publicUrlFor(bucket, filePath) } };
    },
  };
}

/* ------------------------------------------------------------------ */
/* Functions (former server Edge Functions)                          */
/* ------------------------------------------------------------------ */

async function invokeFunction(name: string, options?: { body?: unknown; headers?: Record<string, string> }) {
  const body = options?.body === undefined ? {} : options.body;
  let res: Response;
  try {
    res = await apiFetch(`/api/v1/functions/${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(options?.headers || {}) },
      body: JSON.stringify(body),
    });
  } catch (err: any) {
    return { data: null, error: { message: err?.message || "Failed to fetch", code: "NETWORK" } as ApiError };
  }
  const raw = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      typeof raw?.error === "string"
        ? raw.error
        : raw?.error?.message || raw?.message || `Function ${name} gagal (HTTP ${res.status})`;
    const error: ApiError = {
      message,
      code: raw?.error?.code || `HTTP_${res.status}`,
      status: res.status,
      context: {
        status: res.status,
        json: async () => raw,
        text: async () => JSON.stringify(raw ?? ""),
      },
    };
    return { data: null, error };
  }
  return { data: raw, error: null as ApiError | null };
}

/* ------------------------------------------------------------------ */
/* Realtime WebSocket client (channel-compatible API)                  */
/* ------------------------------------------------------------------ */

interface PostgresChangeFilter {
  event?: string;
  schema?: string;
  table?: string;
  filter?: string;
}

type PostgresChangeCallback = (payload: {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  table: string;
  schema: string;
  new: Record<string, any>;
  old: Record<string, any>;
}) => void;

type BroadcastCallback = (payload: { event: string; payload: any }) => void;

interface PostgresHandler {
  type: "postgres_changes";
  filter: PostgresChangeFilter;
  callback: PostgresChangeCallback;
}
interface BroadcastHandler {
  type: "broadcast";
  filter: { event?: string };
  callback: BroadcastCallback;
}
type ChannelHandler = PostgresHandler | BroadcastHandler;

export class ApiRealtimeChannel {
  name: string;
  state: "closed" | "joining" | "joined" = "closed";
  private handlers: ChannelHandler[] = [];
  private statusCallback: ((status: string, err?: unknown) => void) | null = null;
  private subscribed = false;

  constructor(name: string) {
    this.name = name;
  }

  on(
    type: "postgres_changes" | "broadcast",
    filter: PostgresChangeFilter | { event?: string },
    callback: PostgresChangeCallback | BroadcastCallback
  ) {
    if (type === "postgres_changes") {
      this.handlers.push({ type, filter: filter as PostgresChangeFilter, callback: callback as PostgresChangeCallback });
    } else {
      this.handlers.push({ type, filter: filter as { event?: string }, callback: callback as BroadcastCallback });
    }
    return this;
  }

  subscribe(callback?: (status: string, err?: unknown) => void) {
    this.statusCallback = callback || null;
    this.subscribed = true;
    this.state = "joining";
    activeChannels.add(this);
    ensureRealtimeSocket();
    window.setTimeout(() => {
      if (!this.subscribed || !activeChannels.has(this)) return;
      this.state = "joined";
      try {
        this.statusCallback?.("SUBSCRIBED", null);
      } catch {
        // ignore
      }
    }, 0);
    return this;
  }

  async send(message: { type: string; event?: string; payload?: unknown }) {
    const payload = {
      type: "broadcast",
      channel: this.name,
      event: message.event || "",
      payload: message.payload ?? null,
    };
    const raw = JSON.stringify(payload);
    if (realtimeSocket && realtimeSocket.readyState === WebSocket.OPEN) {
      realtimeSocket.send(raw);
    } else {
      pendingSocketMessages.push(raw);
      ensureRealtimeSocket();
    }
  }

  unsubscribe() {
    this.subscribed = false;
    this.state = "closed";
    activeChannels.delete(this);
    if (activeChannels.size === 0) {
      closeRealtimeSocket();
    }
  }

  private emitClosed() {
    if (!this.subscribed) return;
    try {
      this.statusCallback?.("CLOSED", null);
    } catch {
      // ignore
    }
  }

  handleMessage(data: any) {
    if (!data || typeof data !== "object") return;
    if (data.type === "postgres_changes") {
      this.handlers.forEach((h) => {
        if (h.type !== "postgres_changes") return;
        const filter = h.filter || {};
        if (filter.table && filter.table !== data.table) return;
        if (filter.event && filter.event !== "*" && filter.event !== data.eventType) return;
        try {
          h.callback({
            eventType: data.eventType,
            table: data.table,
            schema: "public",
            new: data.new || {},
            old: data.old || {},
          });
        } catch (err) {
          console.warn("[Realtime] postgres_changes handler error:", err);
        }
      });
    } else if (data.type === "broadcast" && data.channel === this.name) {
      this.handlers.forEach((h) => {
        if (h.type !== "broadcast") return;
        if (h.filter?.event && h.filter.event !== data.event) return;
        try {
          h.callback({ event: data.event, payload: data.payload });
        } catch (err) {
          console.warn("[Realtime] broadcast handler error:", err);
        }
      });
    }
  }

  notifyClosed() {
    this.state = "closed";
    this.emitClosed();
  }
}

const activeChannels = new Set<ApiRealtimeChannel>();
let realtimeSocket: WebSocket | null = null;
let realtimeConnecting = false;
const pendingSocketMessages: string[] = [];

function realtimeUrl() {
  const base = API_BASE || (typeof window !== "undefined" ? window.location.origin : "");
  const wsBase = base.replace(/^http/i, "ws");
  const token = currentSession?.access_token;
  return `${wsBase}/ws${token ? `?token=${encodeURIComponent(token)}` : ""}`;
}

function ensureRealtimeSocket() {
  if (typeof window === "undefined" || !("WebSocket" in window)) return;
  if (realtimeSocket && (realtimeSocket.readyState === WebSocket.OPEN || realtimeSocket.readyState === WebSocket.CONNECTING)) return;
  if (realtimeConnecting) return;
  realtimeConnecting = true;
  try {
    const socket = new WebSocket(realtimeUrl());
    realtimeSocket = socket;
    socket.onopen = () => {
      realtimeConnecting = false;
      while (pendingSocketMessages.length > 0) {
        const msg = pendingSocketMessages.shift();
        if (msg) socket.send(msg);
      }
    };
    socket.onmessage = (event) => {
      let data: any;
      try {
        data = JSON.parse(String(event.data));
      } catch {
        return;
      }
      activeChannels.forEach((channel) => {
        if (channel.state === "joined" || channel.state === "joining") channel.handleMessage(data);
      });
    };
    socket.onerror = () => {
      realtimeConnecting = false;
    };
    socket.onclose = () => {
      realtimeConnecting = false;
      if (realtimeSocket === socket) realtimeSocket = null;
      activeChannels.forEach((channel) => channel.notifyClosed());
    };
  } catch {
    realtimeConnecting = false;
  }
}

function closeRealtimeSocket() {
  if (realtimeSocket) {
    try {
      realtimeSocket.close();
    } catch {
      // ignore
    }
    realtimeSocket = null;
  }
  activeChannels.forEach((channel) => {
    channel.unsubscribe();
  });
  activeChannels.clear();
  pendingSocketMessages.length = 0;
}

async function listAuditLogs(
  params: {
    page?: number;
    limit?: number;
    method?: string;
    q?: string;
    path?: string;
    user_id?: string;
    status?: number | string;
    spam?: boolean | string;
    from?: string;
    to?: string;
  } = {},
  options?: { signal?: AbortSignal }
) {
  try {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value === undefined || value === null || value === "") return;
      qs.set(key, String(value));
    });
    const query = qs.toString();
    const res = await apiFetch(`/api/v1/audit-logs${query ? `?${query}` : ""}`, {
      signal: options?.signal,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || json?.error) {
      return { data: null, error: toApiError(json, res.status, "Gagal memuat audit logs") };
    }
    return { data: json?.data ?? null, error: null as ApiError | null };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return { data: null, error: { message: "Aborted", name: "AbortError" } as any };
    }
    return { data: null, error: { message: err?.message || "Failed to fetch", code: "NETWORK" } as ApiError };
  }
}

async function listEmailLogs(
  params: { order_id?: string; limit?: number } = {},
  options?: { signal?: AbortSignal }
) {
  try {
    const qs = new URLSearchParams();
    if (params.order_id) qs.set("order_id", params.order_id);
    if (params.limit) qs.set("limit", String(params.limit));
    const query = qs.toString();
    const res = await apiFetch(`/api/v1/email-logs${query ? `?${query}` : ""}`, {
      signal: options?.signal,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || json?.error) {
      return { data: null, error: toApiError(json, res.status, "Gagal memuat log email") };
    }
    return { data: json?.data ?? null, error: null as ApiError | null };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return { data: null, error: { message: "Aborted", name: "AbortError" } as any };
    }
    return { data: null, error: { message: err?.message || "Failed to fetch", code: "NETWORK" } as ApiError };
  }
}

async function retryEmailLog(id: string) {
  try {
    const res = await apiFetch(`/api/v1/email-logs/${encodeURIComponent(id)}/retry`, {
      method: "POST",
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || json?.error) {
      return { data: null, error: toApiError(json, res.status, "Gagal mengirim ulang email") };
    }
    return { data: json?.data ?? null, error: null as ApiError | null };
  } catch (err: any) {
    return { data: null, error: { message: err?.message || "Failed to fetch", code: "NETWORK" } as ApiError };
  }
}

/* ------------------------------------------------------------------ */
/* Public client object                                                */
/* ------------------------------------------------------------------ */

export const api = {
  auth,
  auditLogs: {
    list: listAuditLogs,
  },
  emailLogs: {
    list: listEmailLogs,
    retry: retryEmailLog,
  },
  from(table: string) {
    return new QueryBuilder(table);
  },
  rpc,
  storage: {
    from: storageFrom,
  },
  functions: {
    invoke: invokeFunction,
  },
  channel(name: string) {
    return new ApiRealtimeChannel(name);
  },
  async removeChannel(channel: ApiRealtimeChannel | null | undefined) {
    try {
      channel?.unsubscribe();
    } catch {
      // ignore
    }
    return "ok";
  },
};

export const apiBaseUrl = API_BASE;
