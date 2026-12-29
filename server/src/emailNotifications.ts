import type { JSONValue } from "postgres";
import { sql, type Db } from "./db";
import { buildTicketProgressEmail, sendMail, type TicketEmailPayload } from "./email";

export interface EmailLogRow {
  id: string;
  order_id: string | null;
  ticket_number: string;
  recipient: string | null;
  email_type: string;
  status_key: string | null;
  subject: string;
  payload: TicketEmailPayload;
  status: "pending" | "sending" | "sent" | "failed" | "skipped";
  provider: string | null;
  attempts: number;
  last_error: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

function emailLogColumns() {
  return sql`
    id, order_id, ticket_number, recipient, email_type, status_key, subject,
    payload, status, provider, attempts, last_error, sent_at, created_at, updated_at
  `;
}

const STALE_SENDING_RECOVERY_SQL = sql`
  UPDATE public.email_logs
  SET status = 'pending',
      last_error = COALESCE(last_error, 'Recovered stale sending state'),
      updated_at = NOW()
  WHERE status = 'sending' AND updated_at < NOW() - INTERVAL '5 minutes'
`;

async function deliverClaimedEmail(row: EmailLogRow): Promise<EmailLogRow> {
  const content = buildTicketProgressEmail(row.payload || {});
  try {
    if (!row.recipient) throw new Error("Email pelanggan belum diisi");
    const result = await sendMail({
      to: row.recipient,
      subject: content.subject,
      html: content.html,
      text: content.text,
    });
    const [updated] = await sql<EmailLogRow[]>`
      UPDATE public.email_logs
      SET status = 'sent', subject = ${content.subject}, provider = ${result.provider},
          last_error = NULL, sent_at = NOW(), updated_at = NOW()
      WHERE id = ${row.id}
      RETURNING ${emailLogColumns()}
    `;
    return updated || { ...row, status: "sent", subject: content.subject, provider: result.provider };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[EmailQueue] send failed:", row.id, message);
    const [updated] = await sql<EmailLogRow[]>`
      UPDATE public.email_logs
      SET status = 'failed', subject = ${content.subject},
          last_error = ${message.slice(0, 1000)}, updated_at = NOW()
      WHERE id = ${row.id}
      RETURNING ${emailLogColumns()}
    `;
    return updated || { ...row, status: "failed", subject: content.subject, last_error: message.slice(0, 1000) };
  }
}

export async function processEmailQueue(limit = 10): Promise<{ processed: number; sent: number; failed: number }> {
  await sql`${STALE_SENDING_RECOVERY_SQL}`;

  const batchSize = Math.min(50, Math.max(1, Math.floor(limit)));
  const rows = await sql<EmailLogRow[]>`
    UPDATE public.email_logs
    SET status = 'sending', attempts = attempts + 1, updated_at = NOW()
    WHERE id IN (
      SELECT id FROM public.email_logs
      WHERE status = 'pending'
      ORDER BY created_at ASC
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING ${emailLogColumns()}
  `;

  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    const delivered = await deliverClaimedEmail(row);
    if (delivered.status === "sent") sent += 1;
    else failed += 1;
  }
  return { processed: rows.length, sent, failed };
}

export type RetryEmailResult =
  | { ok: true; item: EmailLogRow }
  | { ok: false; reason: "not_found" | "not_retryable" };

export async function retryEmailLog(id: string): Promise<RetryEmailResult> {
  const [existing] = await sql<EmailLogRow[]>`
    SELECT ${emailLogColumns()} FROM public.email_logs WHERE id = ${id} LIMIT 1
  `;
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.status === "pending" || existing.status === "sending" || existing.status === "sent") {
    return { ok: false, reason: "not_retryable" };
  }

  let recipient = existing.recipient?.trim() || null;
  let payload = existing.payload || {};
  if (!recipient && existing.order_id) {
    const [order] = await sql<{ customer_email: string | null }[]>`
      SELECT customer_email FROM public.service_orders WHERE id = ${existing.order_id} LIMIT 1
    `;
    const currentEmail = order?.customer_email?.trim() || null;
    if (currentEmail) {
      recipient = currentEmail;
      payload = { ...payload, customer_email: currentEmail };
    }
  }

  // Atomic claim: concurrent retries/worker can never claim and send the same log twice.
  const [claimed] = await sql<EmailLogRow[]>`
    UPDATE public.email_logs
    SET status = 'sending', attempts = attempts + 1, last_error = NULL, updated_at = NOW(),
        recipient = ${recipient},
        payload = ${sql.json(payload as unknown as JSONValue)}
    WHERE id = ${id} AND status IN ('failed', 'skipped')
    RETURNING ${emailLogColumns()}
  `;
  if (!claimed) {
    const [exists] = await sql`SELECT 1 FROM public.email_logs WHERE id = ${id} LIMIT 1`;
    return { ok: false, reason: exists ? "not_retryable" : "not_found" };
  }

  const updated = await deliverClaimedEmail(claimed);
  return { ok: true, item: updated };
}

export async function purgeOldEmailLogs(
  db: Db,
  retentionDays: number,
  batchSize = 5000
): Promise<number> {
  const days = Math.max(1, Math.floor(Number(retentionDays) || 180));
  const limit = Math.min(50_000, Math.max(1, Math.floor(Number(batchSize) || 5000)));
  const result = await db`
    DELETE FROM public.email_logs
    WHERE id IN (
      SELECT id FROM public.email_logs
      WHERE created_at < NOW() - make_interval(days => ${days})
        AND status <> 'sending'
      ORDER BY created_at ASC
      LIMIT ${limit}
    )
  `;
  return Number(result.count || 0);
}
