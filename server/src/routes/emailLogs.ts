/* eslint-disable @typescript-eslint/no-explicit-any */
import { Elysia, t } from "elysia";
import { getAuthUser, isApprovedStaff } from "../auth";
import { isValidUuid } from "../cmsSanitize";
import { sql } from "../db";
import { retryEmailLog } from "../emailNotifications";

function errorResponse(set: any, status: number, code: string, message: string) {
  set.status = status;
  return { data: null, error: { message, code, status } };
}

function publicEmailLog(row: Record<string, any>) {
  return {
    id: row.id,
    order_id: row.order_id,
    ticket_number: row.ticket_number,
    recipient: row.recipient,
    email_type: row.email_type,
    status_key: row.status_key,
    subject: row.subject,
    status: row.status,
    provider: row.provider,
    attempts: row.attempts,
    last_error: row.last_error,
    sent_at: row.sent_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export const emailLogRoutes = new Elysia()
  .get(
    "/api/v1/email-logs",
    async ({ query, request, set }: any) => {
      const user = await getAuthUser(request);
      if (!user) return errorResponse(set, 401, "UNAUTHENTICATED", "Sesi login tidak ditemukan");
      if (!isApprovedStaff(user)) {
        return errorResponse(set, 403, "FORBIDDEN", "Hanya staff terverifikasi yang dapat melihat log email");
      }

      const orderId = String(query?.order_id || "").trim();
      if (orderId && !isValidUuid(orderId)) {
        return errorResponse(set, 400, "BAD_REQUEST", "order_id tidak valid");
      }
      const limitRaw = Number.parseInt(String(query?.limit || "50"), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, limitRaw)) : 50;

      const rows = await sql<any[]>`
        SELECT id, order_id, ticket_number, recipient, email_type, status_key,
               subject, status, provider, attempts, last_error, sent_at, created_at, updated_at
        FROM public.email_logs
        ${orderId ? sql`WHERE order_id = ${orderId}` : sql``}
        ORDER BY created_at DESC
        LIMIT ${limit}
      `;
      return { data: { items: rows.map(publicEmailLog) }, error: null };
    },
    {
      query: t.Object({
        order_id: t.Optional(t.String()),
        limit: t.Optional(t.String()),
      }),
      detail: {
        tags: ["Email"],
        summary: "List customer ticket email notification logs (approved staff)",
      },
    }
  )
  .post(
    "/api/v1/email-logs/:id/retry",
    async ({ params, request, set }: any) => {
      const user = await getAuthUser(request);
      if (!user) return errorResponse(set, 401, "UNAUTHENTICATED", "Sesi login tidak ditemukan");
      if (!isApprovedStaff(user)) {
        return errorResponse(set, 403, "FORBIDDEN", "Hanya staff terverifikasi yang dapat mengirim ulang email");
      }
      const id = String(params.id || "").trim();
      if (!isValidUuid(id)) {
        return errorResponse(set, 400, "BAD_REQUEST", "ID log email tidak valid");
      }

      const result = await retryEmailLog(id);
      if (!result.ok) {
        if (result.reason === "not_found") {
          return errorResponse(set, 404, "NOT_FOUND", "Log email tidak ditemukan");
        }
        return errorResponse(set, 409, "EMAIL_NOT_RETRYABLE", "Email tidak dapat dikirim ulang pada status saat ini");
      }
      const item = publicEmailLog(result.item as unknown as Record<string, any>);
      return { data: { item }, error: null };
    },
    {
      params: t.Object({ id: t.String() }),
      detail: {
        tags: ["Email"],
        summary: "Retry sending a customer ticket email notification (approved staff)",
      },
    }
  );
