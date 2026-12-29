/* eslint-disable @typescript-eslint/no-explicit-any */
import { Elysia, t } from "elysia";
import { getAuthUser, hasAnyRole, isApprovedStaff } from "../auth";
import { isValidUuid } from "../cmsSanitize";
import { sql } from "../db";

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE = 10_000;
export const MAX_SEARCH_LENGTH = 200;
const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

export interface AuditListQuery {
  page: number;
  limit: number;
  offset: number;
  method: string;
  likeSearch: string | null;
  userIdFilter: string | null;
  statusCode: number | null;
  spamFilter: boolean | null;
  fromDate: string | null;
  toDate: string | null;
}

export type AuditListQueryResult = { value: AuditListQuery; error?: never } | { value?: never; error: string };

function rawString(value: unknown): string {
  return value === undefined || value === null ? "" : String(value).trim();
}

/**
 * Parses and validates audit list filters. Invalid values produce a 400 BAD_REQUEST
 * instead of reaching Postgres (where malformed UUIDs/offsets would throw 500s).
 */
export function parseAuditListQuery(query: Record<string, unknown> | undefined | null): AuditListQueryResult {
  const input = query || {};
  const pageRaw = rawString(input.page);
  const limitRaw = rawString(input.limit);
  const method = rawString(input.method).toUpperCase();
  const search = rawString(input.path) || rawString(input.q);
  const userId = rawString(input.user_id);
  const statusRaw = rawString(input.status);
  const spamRaw = rawString(input.spam).toLowerCase();
  const fromRaw = rawString(input.from);
  const toRaw = rawString(input.to);

  let page = 1;
  if (pageRaw) {
    if (!/^\d+$/.test(pageRaw)) return { error: "page harus berupa angka bulat positif" };
    page = Number(pageRaw);
    if (!Number.isSafeInteger(page) || page < 1 || page > MAX_PAGE) {
      return { error: `page harus antara 1 dan ${MAX_PAGE}` };
    }
  }

  let limit = DEFAULT_PAGE_SIZE;
  if (limitRaw) {
    if (!/^\d+$/.test(limitRaw)) return { error: "limit harus berupa angka bulat positif" };
    limit = Number(limitRaw);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
      return { error: `limit harus antara 1 dan ${MAX_PAGE_SIZE}` };
    }
  }

  if (method && !ALLOWED_METHODS.has(method)) {
    return { error: "method tidak valid" };
  }
  if (search.length > MAX_SEARCH_LENGTH) {
    return { error: `pencarian maksimal ${MAX_SEARCH_LENGTH} karakter` };
  }
  if (userId && !isValidUuid(userId)) {
    return { error: "user_id tidak valid" };
  }

  let statusCode: number | null = null;
  if (statusRaw) {
    if (!/^[1-5]\d{2}$/.test(statusRaw)) return { error: "status harus berupa kode HTTP 100-599" };
    statusCode = Number(statusRaw);
  }

  let spamFilter: boolean | null = null;
  if (spamRaw) {
    if (spamRaw === "true" || spamRaw === "1") spamFilter = true;
    else if (spamRaw === "false" || spamRaw === "0") spamFilter = false;
    else return { error: "spam harus bernilai true atau false" };
  }

  let fromDate: string | null = null;
  if (fromRaw) {
    const date = new Date(fromRaw);
    if (Number.isNaN(date.getTime())) return { error: "from tidak valid" };
    fromDate = date.toISOString();
  }

  let toDate: string | null = null;
  if (toRaw) {
    const date = new Date(toRaw);
    if (Number.isNaN(date.getTime())) return { error: "to tidak valid" };
    toDate = date.toISOString();
  }
  if (fromDate && toDate && fromDate > toDate) {
    return { error: "from harus sebelum atau sama dengan to" };
  }

  return {
    value: {
      page,
      limit,
      offset: (page - 1) * limit,
      method,
      likeSearch: search ? `%${search}%` : null,
      userIdFilter: userId || null,
      statusCode,
      spamFilter,
      fromDate,
      toDate,
    },
  };
}

function buildAuditFiltersSql(filters: AuditListQuery) {
  const { method, likeSearch, userIdFilter, statusCode, spamFilter, fromDate, toDate } = filters;
  return sql`
    WHERE TRUE
      ${method ? sql`AND method = ${method}` : sql``}
      ${likeSearch ? sql`AND (path ILIKE ${likeSearch} OR action ILIKE ${likeSearch})` : sql``}
      ${userIdFilter ? sql`AND user_id = ${userIdFilter}` : sql``}
      ${statusCode !== null ? sql`AND status_code = ${statusCode}` : sql``}
      ${spamFilter !== null ? sql`AND spam = ${spamFilter}` : sql``}
      ${fromDate ? sql`AND occurred_at >= ${fromDate}` : sql``}
      ${toDate ? sql`AND occurred_at <= ${toDate}` : sql``}
  `;
}

function errorResponse(set: any, status: number, code: string, message: string) {
  set.status = status;
  return { data: null, error: { message, code, status } };
}

export const auditRoutes = new Elysia().get(
  "/api/v1/audit-logs",
  async ({ query, request, set }: any) => {
    const user = await getAuthUser(request);
    if (!user) return errorResponse(set, 401, "UNAUTHENTICATED", "Sesi login tidak ditemukan");
    if (!isApprovedStaff(user) || !hasAnyRole(user, ["owner"])) {
      return errorResponse(set, 403, "FORBIDDEN", "Hanya Owner yang dapat melihat audit logs");
    }

    const parsed = parseAuditListQuery(query);
    if (!parsed.value) {
      return errorResponse(set, 400, "BAD_REQUEST", parsed.error || "Parameter tidak valid");
    }
    const { page, limit, offset } = parsed.value;

    const [items, countRows] = await Promise.all([
      sql<any[]>`
        SELECT id, occurred_at, user_id, actor_email, actor_name, actor_roles,
               method, path, route_pattern, action, status_code, duration_ms,
               ip_address, user_agent, query, params, request_body, spam, request_count
        FROM public.audit_logs
        ${buildAuditFiltersSql(parsed.value)}
        ORDER BY occurred_at DESC, id DESC
        LIMIT ${limit} OFFSET ${offset}
      `,
      sql<{ total: number }[]>`
        SELECT COUNT(*)::int AS total
        FROM public.audit_logs
        ${buildAuditFiltersSql(parsed.value)}
      `,
    ]);

    return {
      data: {
        items,
        total: countRows[0]?.total ?? 0,
        page,
        limit,
      },
      error: null,
    };
  },
  {
    query: t.Object({
      page: t.Optional(t.Numeric({ minimum: 1, maximum: MAX_PAGE })),
      limit: t.Optional(t.Numeric({ minimum: 1, maximum: MAX_PAGE_SIZE })),
      method: t.Optional(t.String()),
      q: t.Optional(t.String({ maxLength: MAX_SEARCH_LENGTH })),
      path: t.Optional(t.String({ maxLength: MAX_SEARCH_LENGTH })),
      user_id: t.Optional(t.String()),
      status: t.Optional(t.Numeric({ minimum: 100, maximum: 599 })),
      spam: t.Optional(t.BooleanString()),
      from: t.Optional(t.String()),
      to: t.Optional(t.String()),
    }),
    detail: {
      tags: ["Audit"],
      summary: "List audit logs (Owner only)",
    },
  }
);
