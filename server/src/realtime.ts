/* eslint-disable @typescript-eslint/no-explicit-any */
import { sql } from "./db";
import { getUserById, verifyAccessToken, type AuthUser } from "./auth";

interface RealtimeClient {
  user: AuthUser | null;
  send: (data: string) => void;
}

const clients = new Set<RealtimeClient>();
const STAFF_ONLY_TABLES = new Set([
  "internal_notes",
  "saved_customers",
  "profiles",
  "user_roles",
  "notifications",
  "finance_products",
  "finance_stock_logs",
  "finance_invoices",
  "finance_invoice_items",
  "finance_expenses",
  "finance_quotations",
  "finance_quotation_items",
  "finance_settings",
  "finance_delivery_orders",
  "finance_employees",
  "finance_payroll_entries",
]);

export async function resolveRealtimeUser(token: string | null | undefined): Promise<AuthUser | null> {
  if (!token) return null;
  const verified = await verifyAccessToken(token);
  if (!verified) return null;
  return getUserById(sql, verified.id);
}

export function registerRealtimeClient(client: RealtimeClient) {
  clients.add(client);
}

export function unregisterRealtimeClient(client: RealtimeClient) {
  clients.delete(client);
}

export function publishTableChange(
  table: string,
  eventType: string,
  id: string | null,
  userId?: string | null
) {
  const payload = JSON.stringify({
    type: "postgres_changes",
    table,
    eventType,
    new: id ? { id } : {},
    old: id ? { id } : {},
  });
  for (const client of clients) {
    const isStaff = Boolean(client.user?.isApproved);
    if (STAFF_ONLY_TABLES.has(table) && !isStaff) continue;
    if (table === "notifications") {
      if (!client.user || !userId || client.user.id !== userId) continue;
    }
    try {
      client.send(payload);
    } catch {
      clients.delete(client);
    }
  }
}

export function publishBroadcast(channel: string, event: string, payload?: unknown) {
  const message = JSON.stringify({ type: "broadcast", channel, event, payload });
  for (const client of clients) {
    try {
      client.send(message);
    } catch {
      clients.delete(client);
    }
  }
}

export function handleClientMessage(client: RealtimeClient, raw: unknown) {
  let data: any;
  try {
    data = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return;
  }
  if (!data || typeof data !== "object") return;
  if (data.type === "broadcast") {
    const channel = typeof data.channel === "string" ? data.channel : "";
    const event = typeof data.event === "string" ? data.event : "";
    if (!channel || !event) return;
    const message = JSON.stringify({ type: "broadcast", channel, event, payload: data.payload ?? null });
    for (const c of clients) {
      if (c === client) continue;
      try {
        c.send(message);
      } catch {
        clients.delete(c);
      }
    }
  }
}

export async function startDbListener() {
  await sql.listen("zontra_events", (payload: string) => {
    try {
      const data = JSON.parse(payload);
      if (data?.table) {
        publishTableChange(data.table, data.eventType || "UPDATE", data.id || null, data.user_id || null);
      }
    } catch (err) {
      console.warn("[Realtime] Gagal parse payload NOTIFY:", err);
    }
  });
  console.info("[Realtime] LISTEN zontra_events aktif");
}
