/* eslint-disable @typescript-eslint/no-explicit-any */
import { Elysia, t } from "elysia";
import { getAuthUser } from "../auth";
import { withUserContext } from "../db";
import { assertTablePermission, PermissionError, type DbAction } from "../permissions";

const IDENT_RE = /^[a-z_][a-z0-9_]*$/;

export class QueryError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "BAD_REQUEST") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type Filter =
  | { column: string; op: string; value?: unknown }
  | { or: string };

export interface DbQueryBody {
  action: DbAction;
  select?: string;
  filters?: Filter[];
  orders?: { column: string; ascending?: boolean }[];
  limit?: number | null;
  single?: "single" | "maybeSingle" | null;
  values?: Record<string, unknown> | Record<string, unknown>[];
  onConflict?: string | null;
  returning?: string | null;
}

function quoteIdent(name: string): string {
  if (!IDENT_RE.test(name)) {
    throw new QueryError(`Identifier tidak valid: ${name}`);
  }
  return `"${name}"`;
}

function parseSelect(select: string | undefined | null): string {
  if (!select || select.trim() === "" || select.trim() === "*") return "*";
  const cols = select
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
  if (cols.length === 0) return "*";
  return cols.map((c) => (c === "*" ? "*" : quoteIdent(c))).join(", ");
}

function addParam(params: unknown[], value: unknown): string {
  params.push(value);
  return `$${params.length}`;
}

function conditionToSql(columnRaw: string, opRaw: string, value: unknown, params: unknown[]): string {
  const column = quoteIdent(columnRaw);
  const op = opRaw.toLowerCase();
  switch (op) {
    case "eq":
      if (value === null) return `${column} IS NULL`;
      return `${column} = ${addParam(params, value)}`;
    case "neq":
      if (value === null) return `${column} IS NOT NULL`;
      return `${column} <> ${addParam(params, value)}`;
    case "gt":
      return `${column} > ${addParam(params, value)}`;
    case "gte":
      return `${column} >= ${addParam(params, value)}`;
    case "lt":
      return `${column} < ${addParam(params, value)}`;
    case "lte":
      return `${column} <= ${addParam(params, value)}`;
    case "like":
      return `${column} LIKE ${addParam(params, value)}`;
    case "ilike":
      return `${column} ILIKE ${addParam(params, value)}`;
    case "in": {
      const arr = Array.isArray(value) ? value : [];
      if (arr.length === 0) return "FALSE";
      return `${column} IN (${arr.map((v) => addParam(params, v)).join(", ")})`;
    }
    case "is": {
      if (value === null || value === undefined) return `${column} IS NULL`;
      if (value === true) return `${column} IS TRUE`;
      if (value === false) return `${column} IS FALSE`;
      throw new QueryError(`Nilai operator is tidak didukung untuk kolom ${columnRaw}`);
    }
    case "not_is": {
      if (value === null || value === undefined) return `${column} IS NOT NULL`;
      if (value === true) return `${column} IS NOT TRUE`;
      if (value === false) return `${column} IS NOT FALSE`;
      throw new QueryError(`Nilai operator not.is tidak didukung untuk kolom ${columnRaw}`);
    }
    case "contains": {
      return `${column}::jsonb @> ${addParam(params, value)}::jsonb`;
    }
    default:
      throw new QueryError(`Operator filter tidak didukung: ${opRaw}`);
  }
}

function parseOrExpression(expr: string, params: unknown[]): string {
  const parts = expr
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) throw new QueryError("Ekspresi or kosong");
  const conds = parts.map((part) => {
    const firstDot = part.indexOf(".");
    if (firstDot < 0) throw new QueryError(`Ekspresi or tidak valid: ${part}`);
    const col = part.slice(0, firstDot);
    const rest = part.slice(firstDot + 1);
    const secondDot = rest.indexOf(".");
    if (secondDot < 0) throw new QueryError(`Ekspresi or tidak valid: ${part}`);
    const op = rest.slice(0, secondDot);
    const val = rest.slice(secondDot + 1);
    const sqlOp = op === "ilike" || op === "like" || op === "eq" || op === "neq" || op === "gt" || op === "gte" || op === "lt" || op === "lte" ? op : "ilike";
    return conditionToSql(col, sqlOp, val, params);
  });
  return `(${conds.join(" OR ")})`;
}

export function buildWhereSql(
  filters: Filter[] | undefined,
  params: unknown[],
  extra: { forceUserId?: string; forceProfileId?: string; forceActiveOnly?: boolean } = {}
): string {
  const clauses: string[] = [];
  if (extra.forceUserId) {
    clauses.push(`"user_id" = ${addParam(params, extra.forceUserId)}`);
  }
  if (extra.forceProfileId) {
    clauses.push(`"id" = ${addParam(params, extra.forceProfileId)}`);
  }
  if (extra.forceActiveOnly) {
    clauses.push(`"is_active" = TRUE`);
  }
  for (const f of filters || []) {
    if ("or" in f) {
      clauses.push(parseOrExpression(f.or, params));
    } else {
      clauses.push(conditionToSql(f.column, f.op, f.value, params));
    }
  }
  return clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
}

function normalizeValues(values: DbQueryBody["values"]): Record<string, unknown>[] {
  if (Array.isArray(values)) return values;
  if (values && typeof values === "object") return [values];
  return [];
}

function formatSingleResult(rows: any[], single?: string | null) {
  if (single === "single") {
    if (rows.length !== 1) {
      throw new QueryError("JSON object requested, multiple (or no) rows returned", 406, "PGRST116");
    }
    return rows[0];
  }
  if (single === "maybeSingle") {
    if (rows.length > 1) {
      throw new QueryError("JSON object requested, multiple (or no) rows returned", 406, "PGRST116");
    }
    return rows.length === 0 ? null : rows[0];
  }
  return rows;
}

export const dbRoutes = new Elysia().post(
  "/api/v1/db/:table/query",
  async ({ params, body, request, set }: any) => {
    const table = String(params.table || "");
    const user = await getAuthUser(request);
    const payload = body as DbQueryBody;
    const action = payload.action;
    try {
      if (!action) throw new QueryError("action wajib diisi");
      const extra = assertTablePermission(user, table, action);
      const tableSql = quoteIdent(table);

      return await withUserContext(user?.id ?? null, async (tx) => {
        if (action === "select") {
          const paramsList: unknown[] = [];
          const cols = parseSelect(payload.select);
          const where = buildWhereSql(payload.filters, paramsList, extra);
          const orders = (payload.orders || [])
            .map((o) => `${quoteIdent(o.column)} ${o.ascending === false ? "DESC" : "ASC"}`)
            .join(", ");
          const orderBy = orders ? ` ORDER BY ${orders}` : "";
          const limit =
            typeof payload.limit === "number" && Number.isFinite(payload.limit) && payload.limit >= 0
              ? ` LIMIT ${Math.floor(payload.limit)}`
              : "";
          const query = `SELECT ${cols} FROM ${tableSql} ${where}${orderBy}${limit}`;
          const rows = await tx.unsafe(query, paramsList as any[]);
          return { data: formatSingleResult(rows as any[], payload.single), error: null };
        }

        if (action === "insert" || action === "upsert") {
          const rows = normalizeValues(payload.values);
          if (rows.length === 0) throw new QueryError("values wajib diisi");
          const columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
          if (columns.length === 0) throw new QueryError("values wajib diisi");
          const paramsList: unknown[] = [];
          const tuples = rows.map((row) => {
            return `(${columns
              .map((col) => {
                quoteIdent(col);
                if (row[col] === undefined) return "DEFAULT";
                if (row[col] !== null && typeof row[col] === "object" && !(row[col] instanceof Date)) {
                  return `${addParam(paramsList, row[col])}::jsonb`;
                }
                return addParam(paramsList, row[col]);
              })
              .join(", ")})`;
          });
          let conflictSql = "";
          if (action === "upsert") {
            const conflictCols = (payload.onConflict || "")
              .split(",")
              .map((c) => c.trim())
              .filter(Boolean);
            if (conflictCols.length === 0) throw new QueryError("onConflict wajib diisi untuk upsert");
            conflictCols.forEach(quoteIdent);
            const nonConflict = columns.filter((c) => !conflictCols.includes(c));
            if (nonConflict.length > 0) {
              conflictSql = ` ON CONFLICT (${conflictCols.map(quoteIdent).join(", ")}) DO UPDATE SET ${nonConflict
                .map((c) => `${quoteIdent(c)} = EXCLUDED.${quoteIdent(c)}`)
                .join(", ")}`;
            } else {
              conflictSql = ` ON CONFLICT (${conflictCols.map(quoteIdent).join(", ")}) DO NOTHING`;
            }
          }
          const returning = payload.returning ? ` RETURNING ${parseSelect(payload.returning)}` : "";
          const query = `INSERT INTO ${tableSql} (${columns.map(quoteIdent).join(", ")}) VALUES ${tuples.join(
            ", "
          )}${conflictSql}${returning}`;
          const result = await tx.unsafe(query, paramsList as any[]);
          if (!payload.returning) return { data: null, error: null };
          return { data: formatSingleResult(Array.from(result as any[]), payload.single), error: null };
        }

        if (action === "update") {
          const values = normalizeValues(payload.values)[0] || {};
          const cols = Object.keys(values);
          if (cols.length === 0) throw new QueryError("values wajib diisi");
          const paramsList: unknown[] = [];
          const setSql = cols
            .map((col) => {
              const val = values[col];
              if (val !== null && typeof val === "object" && !(val instanceof Date)) {
                return `${quoteIdent(col)} = ${addParam(paramsList, val)}::jsonb`;
              }
              return `${quoteIdent(col)} = ${addParam(paramsList, val)}`;
            })
            .join(", ");
          const where = buildWhereSql(payload.filters, paramsList, extra);
          if (!where) throw new QueryError("Filter wajib untuk update");
          const returning = payload.returning ? ` RETURNING ${parseSelect(payload.returning)}` : "";
          const query = `UPDATE ${tableSql} SET ${setSql} ${where}${returning}`;
          const result = await tx.unsafe(query, paramsList as any[]);
          if (!payload.returning) return { data: null, error: null };
          return { data: formatSingleResult(Array.from(result as any[]), payload.single), error: null };
        }

        if (action === "delete") {
          const paramsList: unknown[] = [];
          const where = buildWhereSql(payload.filters, paramsList, extra);
          if (!where) throw new QueryError("Filter wajib untuk delete");
          const returning = payload.returning ? ` RETURNING ${parseSelect(payload.returning)}` : "";
          const query = `DELETE FROM ${tableSql} ${where}${returning}`;
          const result = await tx.unsafe(query, paramsList as any[]);
          if (!payload.returning) return { data: null, error: null };
          return { data: formatSingleResult(Array.from(result as any[]), payload.single), error: null };
        }

        throw new QueryError(`Aksi tidak didukung: ${action}`);
      });
    } catch (err: any) {
      if (err instanceof PermissionError || err instanceof QueryError) {
        set.status = err.status;
        return { data: null, error: { message: err.message, code: err.code, status: err.status } };
      }
      const status = err?.code === "23505" ? 409 : 400;
      set.status = status;
      return {
        data: null,
        error: {
          message: err?.message || "Query gagal",
          code: err?.code || "DB_ERROR",
          status,
          details: err?.detail,
        },
      };
    }
  },
  {
    body: t.Any(),
    detail: { tags: ["Database"], summary: "Generic table query (compatibility layer for UI services)" },
  }
);
