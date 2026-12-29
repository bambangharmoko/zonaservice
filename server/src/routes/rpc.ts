/* eslint-disable @typescript-eslint/no-explicit-any */
import { Elysia, t } from "elysia";
import { getAuthUser, hasAnyRole, isApprovedStaff, type AuthUser } from "../auth";
import { withUserContext } from "../db";
import { checkRateLimit, clientKey } from "../rateLimit";

const PUBLIC_RPCS = new Set([
  "lookup_login_email",
  "get_public_order_by_ticket",
  "get_public_orders_by_phone",
  "get_public_orders_by_search",
  "get_public_updates_by_ticket",
  "get_public_photos_by_ticket",
  "verify_customer_approval_token",
  "submit_customer_ticket_decision",
  "increment_public_ad_metric",
]);

const STAFF_RPCS = new Set([
  "get_staff_identities",
  "search_customers",
  "upsert_saved_customer",
  "sync_and_list_finance_employees",
]);

const OWNER_RPCS = new Set(["owner_promote_user_role", "update_closed_ticket_warranty"]);

const FINANCE_RPCS = new Set(["sync_and_list_finance_employees"]);

const SET_RETURNING_RPCS = new Set([
  "get_staff_identities",
  "get_public_order_by_ticket",
  "get_public_orders_by_phone",
  "get_public_orders_by_search",
  "get_public_photos_by_ticket",
  "get_public_updates_by_ticket",
  "search_customers",
  "sync_and_list_finance_employees",
]);

const VOID_RPCS = new Set(["increment_public_ad_metric"]);

const IDENT_RE = /^[a-z_][a-z0-9_]*$/;

export function canCallRpc(user: AuthUser | null, name: string): { ok: boolean; message?: string; status?: number } {
  if (PUBLIC_RPCS.has(name)) return { ok: true };
  if (!user) return { ok: false, status: 401, message: "Sesi login tidak ditemukan" };
  if (!isApprovedStaff(user)) return { ok: false, status: 403, message: "Akun belum disetujui" };
  if (OWNER_RPCS.has(name)) {
    if (!hasAnyRole(user, ["owner"])) return { ok: false, status: 403, message: "Hanya Owner yang dapat melakukan aksi ini" };
    return { ok: true };
  }
  if (FINANCE_RPCS.has(name)) {
    if (!hasAnyRole(user, ["owner", "finance"])) return { ok: false, status: 403, message: "Hanya Owner/Finance yang dapat melakukan aksi ini" };
    return { ok: true };
  }
  if (STAFF_RPCS.has(name)) return { ok: true };
  return { ok: false, status: 404, message: `Fungsi tidak ditemukan: ${name}` };
}

export const rpcRoutes = new Elysia().post(
  "/api/v1/rpc/:name",
  async ({ params, body, request, set }: any) => {
    const name = String(params.name || "");
    const user = await getAuthUser(request);
    try {
      if (!IDENT_RE.test(name)) throw Object.assign(new Error("Nama fungsi tidak valid"), { status: 400, code: "BAD_REQUEST" });
      if (!user) {
        const pubLimit = checkRateLimit(`public-rpc:${clientKey(request)}`, 120, 60_000);
        if (!pubLimit.allowed) {
          set.status = 429;
          return { data: null, error: { message: "Terlalu banyak permintaan. Coba lagi nanti.", code: "RATE_LIMITED", status: 429 } };
        }
      }
      const access = canCallRpc(user, name);
      if (!access.ok) {
        set.status = access.status || 403;
        return { data: null, error: { message: access.message, code: "FORBIDDEN", status: access.status || 403 } };
      }
      const args = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
      const keys = Object.keys(args);
      const values: unknown[] = [];
      const paramsSql = keys
        .map((k) => {
          if (!IDENT_RE.test(k)) throw Object.assign(new Error(`Argumen tidak valid: ${k}`), { status: 400, code: "BAD_REQUEST" });
          values.push(args[k]);
          return `"${k}" => $${values.length}`;
        })
        .join(", ");
      const query = `SELECT * FROM public.${name}(${paramsSql})`;
      const result = await withUserContext(user?.id ?? null, async (tx) => {
        return (await tx.unsafe(query, values as any[])) as any[];
      });
      const rows = Array.from(result);
      if (VOID_RPCS.has(name)) return { data: null, error: null };
      if (SET_RETURNING_RPCS.has(name)) return { data: rows, error: null };
      if (rows.length === 0) return { data: null, error: null };
      const keysOut = Object.keys(rows[0]);
      if (keysOut.length === 1) return { data: rows[0][keysOut[0]], error: null };
      return { data: rows[0], error: null };
    } catch (err: any) {
      const status = err?.status || (err?.code === "42501" ? 403 : err?.code === "P0002" ? 404 : 400);
      set.status = status;
      return {
        data: null,
        error: {
          message: err?.message || "RPC gagal",
          code: err?.code || "RPC_ERROR",
          status,
        },
      };
    }
  },
  {
    body: t.Any(),
    detail: { tags: ["RPC"], summary: "Call whitelisted PostgreSQL functions" },
  }
);
