/* eslint-disable @typescript-eslint/no-explicit-any */
import { Elysia } from "elysia";
import { getBearerToken, verifyAccessToken } from "./auth";
import { isValidUuid } from "./cmsSanitize";
import { sql, type Db } from "./db";
import { clientKey } from "./rateLimit";

export const AUDIT_GET_SPAM_WINDOW_MS = 10_000;
export const AUDIT_GET_SPAM_THRESHOLD = 5;
export const AUDIT_IGNORED_PATHS = new Set(["/api/v1/health"]);
const MAX_AUDIT_STRING_LENGTH = 2000;
const MAX_AUDIT_DEPTH = 6;
const MAX_AUDIT_ARRAY_ITEMS = 40;
const MAX_AUDIT_OBJECT_KEYS = 100;
const MAX_AUDIT_BODY_BYTES = 20_000;

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|pwd|secret|token|otp|captcha|api[_-]?key|private[_-]?key|authorization|cookie|session|credential|passcode|signature)/i;
const SENSITIVE_BOUNDARY_PATTERN = /(^|[_-])pin($|[_-])/i;
const SENSITIVE_EXACT_KEYS = new Set(["hash"]);

export function isAuditIgnoredPath(path: string): boolean {
  const normalized = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  return AUDIT_IGNORED_PATHS.has(normalized);
}

export function isSensitiveAuditKey(key: string): boolean {
  const normalized = String(key || "");
  return (
    SENSITIVE_KEY_PATTERN.test(normalized) ||
    SENSITIVE_BOUNDARY_PATTERN.test(normalized) ||
    SENSITIVE_EXACT_KEYS.has(normalized.toLowerCase())
  );
}

const REDACTED = "[REDACTED]";
const TRUNCATED = "[TRUNCATED]";
const BINARY = "[BINARY]";

function truncateString(value: string): string {
  if (value.length <= MAX_AUDIT_STRING_LENGTH) return value;
  return `${value.slice(0, MAX_AUDIT_STRING_LENGTH)}…${TRUNCATED}`;
}

/**
 * Recursively redacts sensitive keys (password/token/OTP/etc.) and bounds depth/size
 * so audit rows never contain credentials or unbounded request payloads.
 */
export function sanitizeAuditData(value: unknown, depth = 0, seen?: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (depth > MAX_AUDIT_DEPTH) return TRUNCATED;

  if (typeof value === "string") return truncateString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol") return null;

  if (typeof File !== "undefined" && value instanceof File) {
    return { __file: TRUNCATED, filename: truncateString(value.name || "file"), type: value.type || null, size: value.size };
  }
  if (typeof Blob !== "undefined" && value instanceof Blob) {
    return { __blob: TRUNCATED, type: value.type || null, size: value.size };
  }
  if (typeof FormData !== "undefined" && value instanceof FormData) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of value.entries()) {
      if (isSensitiveAuditKey(key)) {
        out[key] = REDACTED;
        continue;
      }
      out[key] = sanitizeAuditData(entry, depth + 1, seen);
    }
    return out;
  }
  if (value instanceof URLSearchParams) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of value.entries()) {
      out[key] = isSensitiveAuditKey(key) ? REDACTED : truncateString(entry);
    }
    return out;
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return BINARY;

  if (typeof value === "object") {
    const weak = seen || new WeakSet<object>();
    if (weak.has(value as object)) return "[CIRCULAR]";
    weak.add(value as object);

    if (Array.isArray(value)) {
      const list = value.slice(0, MAX_AUDIT_ARRAY_ITEMS).map((item) => sanitizeAuditData(item, depth + 1, weak));
      if (value.length > MAX_AUDIT_ARRAY_ITEMS) list.push(TRUNCATED);
      weak.delete(value as object);
      return list;
    }

    const objectValue = value as Record<string, unknown>;
    const keys = Object.keys(objectValue);
    const out: Record<string, unknown> = {};
    for (const key of keys.slice(0, MAX_AUDIT_OBJECT_KEYS)) {
      if (isSensitiveAuditKey(key)) {
        out[key] = REDACTED;
      } else {
        out[key] = sanitizeAuditData(objectValue[key], depth + 1, weak);
      }
    }
    if (keys.length > MAX_AUDIT_OBJECT_KEYS) out.__truncated = TRUNCATED;
    weak.delete(value as object);
    return out;
  }

  return String(value);
}

function sanitizeJsonObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const sanitized = sanitizeAuditData(value);
  return sanitized && typeof sanitized === "object" && !Array.isArray(sanitized)
    ? (sanitized as Record<string, unknown>)
    : {};
}

function boundBodyForStorage(body: unknown): unknown {
  const sanitized = sanitizeAuditData(body ?? null);
  try {
    const serialized = JSON.stringify(sanitized);
    if (serialized && serialized.length > MAX_AUDIT_BODY_BYTES) {
      return { __truncated: TRUNCATED, size: serialized.length };
    }
  } catch {
    return null;
  }
  return sanitized;
}

// ─── GET spam detector (sliding window, per caller) ─────────────────────────
const MAX_AUDIT_SPAM_KEYS = 5000;
const AUDIT_PRUNE_INTERVAL = 250;
const getRequestBuckets = new Map<string, number[]>();
let auditPruneCounter = 0;

function pruneGetRequestBuckets(now: number): void {
  const cutoff = now - AUDIT_GET_SPAM_WINDOW_MS;
  for (const [bucketKey, timestamps] of getRequestBuckets.entries()) {
    if (!timestamps.some((timestamp) => timestamp > cutoff)) {
      getRequestBuckets.delete(bucketKey);
    }
  }
  while (getRequestBuckets.size > MAX_AUDIT_SPAM_KEYS) {
    const oldestKey = getRequestBuckets.keys().next().value;
    if (oldestKey === undefined) break;
    getRequestBuckets.delete(oldestKey);
  }
  auditPruneCounter = 0;
}

export function trackGetRequest(key: string, now = Date.now()): number {
  const cutoff = now - AUDIT_GET_SPAM_WINDOW_MS;
  const previous = getRequestBuckets.get(key);
  // Refresh insertion order so eviction under load drops the least recently used bucket.
  if (previous) getRequestBuckets.delete(key);
  const recent = (previous || []).filter((timestamp) => timestamp > cutoff);
  recent.push(now);
  // Keep at most 100 timestamps per key; spam entries only need the threshold count.
  if (recent.length > 100) recent.splice(0, recent.length - 100);
  getRequestBuckets.set(key, recent);

  auditPruneCounter += 1;
  if (auditPruneCounter >= AUDIT_PRUNE_INTERVAL || getRequestBuckets.size > MAX_AUDIT_SPAM_KEYS) {
    pruneGetRequestBuckets(now);
  }
  return recent.length;
}

export function getAuditSpamTrackerSize(): number {
  return getRequestBuckets.size;
}

export function resetAuditSpamTracker(): void {
  getRequestBuckets.clear();
  auditPruneCounter = 0;
}

const requestStartedAt = new WeakMap<Request, number>();

interface AuditContextLike {
  request: Request;
  body?: unknown;
  query?: Record<string, unknown>;
  params?: Record<string, unknown>;
  route?: string;
  path?: string;
  set?: { status?: number | string };
}

export function statusCodeFromSet(set: AuditContextLike["set"]): number {
  const raw = set?.status;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && /^\d{3}$/.test(raw)) return Number(raw);
  return 200;
}

/** Runs audit side-effects without ever letting a logging failure break the response. */
export async function runAuditSafely(
  fn: () => Promise<void>,
  onError: (err: unknown) => void = (err) => console.warn("[Audit] Failed to record audit log:", err)
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    onError(err);
  }
}

async function auditRequest(ctx: AuditContextLike): Promise<void> {
  const method = String(ctx.request.method || "GET").toUpperCase();
  if (method === "OPTIONS" || method === "HEAD") return;

  const url = new URL(ctx.request.url);
  const path = String(ctx.path || url.pathname || "/");
  if (!path.startsWith("/api/v1/") || isAuditIgnoredPath(path)) return;

  const token = getBearerToken(ctx.request);
  const verified = token ? await verifyAccessToken(token).catch(() => null) : null;
  const verifiedUserId = verified?.id && isValidUuid(verified.id) ? verified.id : null;

  let spam = false;
  let requestCount: number | null = null;
  if (method === "GET") {
    const actorKey = verifiedUserId || clientKey(ctx.request);
    requestCount = trackGetRequest(actorKey);
    if (requestCount <= AUDIT_GET_SPAM_THRESHOLD) return;
    spam = true;
  }

  const start = requestStartedAt.get(ctx.request);
  const durationMs = typeof start === "number" ? Math.max(0, Math.round(performance.now() - start)) : null;
  const routePattern = ctx.route || null;
  const action = `${method} ${routePattern || path}${spam ? " [SPAM]" : ""}`;
  const query = sanitizeJsonObject(ctx.query);
  const params = sanitizeJsonObject(ctx.params);
  const requestBody = boundBodyForStorage(ctx.body);
  const userAgent = (ctx.request.headers.get("user-agent") || "").slice(0, 500) || null;
  const statusCode = statusCodeFromSet(ctx.set);

  // Single statement resolves the actor snapshot and inserts the row. Left joins keep
  // audit events for deleted/missing users instead of failing the user_id FK.
  await sql`
    INSERT INTO public.audit_logs (
      user_id, actor_email, actor_name, actor_roles,
      method, path, route_pattern, action,
      status_code, duration_ms, ip_address, user_agent,
      query, params, request_body, spam, request_count, metadata
    )
    SELECT
      u.id,
      u.email,
      p.full_name,
      COALESCE(
        ARRAY(SELECT ur.role::text FROM public.user_roles ur WHERE ur.user_id = u.id),
        '{}'::text[]
      ),
      ${method},
      ${path.slice(0, 500)},
      ${routePattern ? routePattern.slice(0, 500) : null},
      ${action.slice(0, 700)},
      ${statusCode},
      ${durationMs},
      ${clientKey(ctx.request).slice(0, 100)},
      ${userAgent},
      ${sql.json(query as any)},
      ${sql.json(params as any)},
      ${requestBody === null ? null : sql.json(requestBody as any)},
      ${spam},
      ${requestCount},
      ${sql.json({})}
    FROM (SELECT ${verifiedUserId}::uuid AS id) AS subject
    LEFT JOIN public.users u ON u.id = subject.id
    LEFT JOIN public.profiles p ON p.id = u.id
  `;
}

export async function purgeOldAuditLogs(db: Db, retentionDays: number, batchSize = 5000): Promise<number> {
  const days = Math.max(1, Math.floor(Number(retentionDays) || 180));
  const limit = Math.min(50_000, Math.max(1, Math.floor(Number(batchSize) || 5000)));
  const result = await db`
    DELETE FROM public.audit_logs
    WHERE id IN (
      SELECT id FROM public.audit_logs
      WHERE occurred_at < NOW() - make_interval(days => ${days})
      ORDER BY occurred_at ASC
      LIMIT ${limit}
    )
  `;
  return Number(result.count || 0);
}

export const auditHooks = new Elysia({ name: "audit-hooks" })
  .onRequest(({ request }: any) => {
    requestStartedAt.set(request, performance.now());
  })
  .onAfterResponse({ as: "global" }, async (ctx: any) => {
    await runAuditSafely(() => auditRequest(ctx));
  });
