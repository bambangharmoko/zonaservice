import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  ReactNode,
} from "react";
import type { ApiRealtimeChannel as RealtimeChannel } from "@/integrations/api/client";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/integrations/api/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";

export type RealtimeTable =
  | "service_orders"
  | "service_updates"
  | "internal_notes"
  | "finance_quotations"
  | "finance_quotation_items"
  | "finance_invoices"
  | "finance_invoice_items"
  | "finance_products"
  | "finance_stock_logs"
  | "finance_expenses"
  | "finance_employees"
  | "finance_payroll_entries"
  | "finance_settings"
  | "finance_delivery_orders"
  | "saved_customers"
  | "public_ads"
  | "profiles"
  | "user_roles";

export type RealtimeConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected";

export interface RealtimeEvent {
  table: RealtimeTable;
  eventType: "INSERT" | "UPDATE" | "DELETE";
  newRow: Record<string, unknown> | null;
  oldRow: Record<string, unknown> | null;
  timestamp: number;
}

type SubscriberCallback = (event: RealtimeEvent) => void;

interface SubscriberEntry {
  tables: Set<RealtimeTable>;
  callback: SubscriberCallback;
}

interface RealtimeContextType {
  connectionStatus: RealtimeConnectionStatus;
  lastEventAt: number | null;
  lastEventLabel: string | null;
  subscribe: (tables: RealtimeTable[], callback: SubscriberCallback) => () => void;
}

const WATCHED_TABLES: RealtimeTable[] = [
  "service_orders",
  "service_updates",
  "internal_notes",
  "finance_quotations",
  "finance_quotation_items",
  "finance_invoices",
  "finance_invoice_items",
  "finance_products",
  "finance_stock_logs",
  "finance_expenses",
  "finance_employees",
  "finance_payroll_entries",
  "finance_settings",
  "finance_delivery_orders",
  "saved_customers",
  "public_ads",
  "profiles",
  "user_roles",
];

const TABLE_LABELS: Record<RealtimeTable, string> = {
  service_orders: "Tiket Servis",
  service_updates: "Riwayat Servis",
  internal_notes: "Catatan Internal",
  finance_quotations: "Surat Penawaran",
  finance_quotation_items: "Item Penawaran",
  finance_invoices: "Struk / Nota",
  finance_invoice_items: "Item Struk",
  finance_products: "Stok Barang",
  finance_stock_logs: "Mutasi Stok",
  finance_expenses: "Pengeluaran",
  finance_employees: "Data Karyawan",
  finance_payroll_entries: "Penggajian Karyawan",
  finance_settings: "Pengaturan Finance",
  finance_delivery_orders: "Surat Jalan",
  saved_customers: "Pelanggan",
  public_ads: "Iklan Publik",
  profiles: "Akun Pengguna",
  user_roles: "Role Pengguna",
};

const RealtimeContext = createContext<RealtimeContextType>({
  connectionStatus: "disconnected",
  lastEventAt: null,
  lastEventLabel: null,
  subscribe: () => () => {},
});

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user, session, loading: authLoading, isAuthInitialized, isApproved, hasRole } = useAuth();
  const queryClient = useQueryClient();

  const [connectionStatus, setConnectionStatus] =
    useState<RealtimeConnectionStatus>("disconnected");
  const [lastEventAt, setLastEventAt] = useState<number | null>(null);
  const [lastEventLabel, setLastEventLabel] = useState<string | null>(null);

  const subscribersRef = useRef<Set<SubscriberEntry>>(new Set());
  const channelRef = useRef<RealtimeChannel | null>(null);
  const retryRef = useRef<number | null>(null);
  const debounceReconnectRef = useRef<number | null>(null);
  const lastReconnectAtRef = useRef<number>(0);
  const lastSoftSyncAtRef = useRef<number>(0);
  const recentToastsRef = useRef<Map<string, number>>(new Map());
  const invalidateTimerRef = useRef<number | null>(null);

  const canSubscribeFinance = hasRole("owner") || hasRole("finance") || hasRole("admin");

  const subscribe = useCallback(
    (tables: RealtimeTable[], callback: SubscriberCallback) => {
      const entry: SubscriberEntry = {
        tables: new Set(tables),
        callback,
      };
      subscribersRef.current.add(entry);
      return () => {
        subscribersRef.current.delete(entry);
      };
    },
    []
  );

  const notifySubscribers = useCallback(
    (event: RealtimeEvent) => {
      setLastEventAt(event.timestamp);
      setLastEventLabel(TABLE_LABELS[event.table] || event.table);

      // Schedule React Query cache invalidation (debounced 150ms for multi-row inserts)
      if (invalidateTimerRef.current) {
        window.clearTimeout(invalidateTimerRef.current);
      }
      invalidateTimerRef.current = window.setTimeout(() => {
        queryClient.invalidateQueries();
      }, 150);

      // Broadcast to internal React subscribers
      subscribersRef.current.forEach((entry) => {
        if (entry.tables.has(event.table)) {
          try {
            entry.callback(event);
          } catch (err) {
            console.warn("[Realtime] Subscriber callback error:", err);
          }
        }
      });

      // Broadcast DOM CustomEvent for decoupled listeners
      window.dispatchEvent(
        new CustomEvent("zs-realtime-sync", {
          detail: event,
        })
      );
    },
    [queryClient]
  );

  const emitRealtimeToast = useCallback(
    (event: RealtimeEvent) => {
      const now = Date.now();
      // Cleanup expired dedup entries
      for (const [k, ts] of recentToastsRef.current.entries()) {
        if (now - ts > 5000) recentToastsRef.current.delete(k);
      }

      const row = event.newRow || event.oldRow || {};
      const oldRow = event.oldRow || {};
      const rowId = row.id || "";

      const fireOnce = (
        key: string,
        type: "info" | "success" | "warning",
        message: string
      ) => {
        if (recentToastsRef.current.has(key)) return;
        recentToastsRef.current.set(key, now);
        if (type === "success") toast.success(message, { id: key });
        else if (type === "warning") toast.warning(message, { id: key });
        else toast.info(message, { id: key });
      };

      if (event.table === "finance_invoices" && canSubscribeFinance) {
        const invNo = row.invoice_number || "ZS/INV";
        if (event.eventType === "INSERT") {
          fireOnce(
            `inv-new-${rowId || invNo}`,
            "info",
            `Struk #${invNo} baru saja diterbitkan.`
          );
        } else if (
          event.eventType === "UPDATE" &&
          row.status === "void" &&
          oldRow.status !== "void"
        ) {
          fireOnce(
            `inv-void-${rowId || invNo}`,
            "warning",
            `Struk #${invNo} telah di-Void / dibatalkan.`
          );
        }
      } else if (
        event.table === "finance_quotations" &&
        (canSubscribeFinance || hasRole("technician"))
      ) {
        const qNo = row.quotation_number || "ZS/OFF";
        if (event.eventType === "INSERT") {
          fireOnce(
            `quote-new-${rowId || qNo}`,
            "info",
            `Penawaran ${qNo} baru saja dibuat.`
          );
        } else if (event.eventType === "UPDATE" && row.status !== oldRow.status) {
          if (row.status === "approved") {
            fireOnce(
              `quote-acc-${rowId || qNo}`,
              "success",
              `Penawaran ${qNo} telah Disetujui!`
            );
          } else if (row.status === "rejected") {
            fireOnce(
              `quote-rej-${rowId || qNo}`,
              "info",
              `Penawaran ${qNo} ditandai Ditolak.`
            );
          } else if (row.status === "invoiced") {
            fireOnce(
              `quote-inv-${rowId || qNo}`,
              "info",
              `Penawaran ${qNo} telah diterbitkan menjadi Struk.`
            );
          }
        }
      } else if (event.table === "service_orders") {
        const ticketNo = row.ticket_number || "";
        if (event.eventType === "INSERT" && ticketNo) {
          fireOnce(
            `order-new-${rowId || ticketNo}`,
            "info",
            `Tiket servis baru #${ticketNo} telah masuk.`
          );
        } else if (
          event.eventType === "UPDATE" &&
          row.status === "Disetujui Pelanggan" &&
          oldRow.status !== "Disetujui Pelanggan"
        ) {
          fireOnce(
            `order-acc-${rowId || ticketNo}`,
            "success",
            `Tiket #${ticketNo} telah Disetujui Pelanggan! Siap dikerjakan.`
          );
        }
      }
    },
    [canSubscribeFinance, hasRole]
  );

  useEffect(() => {
    // Wait until auth hydration completes and valid access_token is loaded before opening WebSocket
    const enabled =
      isAuthInitialized &&
      !authLoading &&
      !!user &&
      !!session?.access_token &&
      isApproved;
    if (!enabled) {
      setConnectionStatus("disconnected");
      return;
    }

    let disposed = false;
    let retryAttempt = 0;

    const clearTimers = () => {
      if (retryRef.current) {
        window.clearTimeout(retryRef.current);
        retryRef.current = null;
      }
      if (debounceReconnectRef.current) {
        window.clearTimeout(debounceReconnectRef.current);
        debounceReconnectRef.current = null;
      }
    };

    const safeRemoveChannel = (ch: RealtimeChannel | null) => {
      if (!ch) return;
      try {
        void api.removeChannel(ch);
      } catch (err) {
        console.warn("[Realtime] Non-fatal removeChannel warning:", err);
      }
    };

    const scheduleBackoffRetry = () => {
      if (disposed) return;
      setConnectionStatus("reconnecting");
      retryAttempt += 1;
      const delayMs = Math.min(2000 * Math.pow(2, Math.min(retryAttempt - 1, 4)), 30000);
      if (retryRef.current) window.clearTimeout(retryRef.current);
      retryRef.current = window.setTimeout(() => connect(true), delayMs);
    };

    const broadcastSoftSync = () => {
      queryClient.invalidateQueries();
      subscribersRef.current.forEach((entry) => {
        try {
          entry.callback({
            table: "service_orders",
            eventType: "UPDATE",
            newRow: null,
            oldRow: null,
            timestamp: Date.now(),
          });
        } catch {
          // ignore reconnect sync errors
        }
      });
    };

    const connect = (isReconnect = false) => {
      if (disposed) return;
      clearTimers();

      safeRemoveChannel(channelRef.current);
      channelRef.current = null;

      setConnectionStatus(isReconnect ? "reconnecting" : "connecting");

      try {
        const channel = api.channel(`global-ws-sync-${user.id}`);

        WATCHED_TABLES.forEach((tableName) => {
          channel.on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: tableName,
            },
            (payload: {
              eventType?: string;
              new?: Record<string, unknown>;
              old?: Record<string, unknown>;
            }) => {
              const event: RealtimeEvent = {
                table: tableName,
                eventType: (payload.eventType || "UPDATE") as "INSERT" | "UPDATE" | "DELETE",
                newRow:
                  payload.new && Object.keys(payload.new).length > 0
                    ? payload.new
                    : null,
                oldRow:
                  payload.old && Object.keys(payload.old).length > 0
                    ? payload.old
                    : null,
                timestamp: Date.now(),
              };
              notifySubscribers(event);
              emitRealtimeToast(event);
            }
          );
        });

        channelRef.current = channel;

        channel.subscribe((status, err) => {
          if (disposed) return;
          if (err) {
            console.warn("[Realtime] Socket warning (swallowed):", status, err);
          }
          if (status === "SUBSCRIBED") {
            retryAttempt = 0;
            setConnectionStatus("connected");
            if (isReconnect) {
              broadcastSoftSync();
            }
            return;
          }
          if (
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT" ||
            status === "CLOSED"
          ) {
            scheduleBackoffRetry();
          }
        });
      } catch (err) {
        console.warn("[Realtime] Socket init failed cleanly (no crash):", err);
        scheduleBackoffRetry();
      }
    };

    const scheduleReconnect = (event?: Event) => {
      if (disposed) return;
      const now = Date.now();
      if (now - lastReconnectAtRef.current < 2000) return;
      lastReconnectAtRef.current = now;

      const currentState = (channelRef.current as unknown as { state?: string } | null)?.state;
      // Preserve live WebSocket if still joined; throttle soft cache sync to avoid refetch storms on every Alt+Tab
      if (currentState === "joined" || currentState === "joining") {
        setConnectionStatus("connected");
        if (event?.type === "online" || now - lastSoftSyncAtRef.current >= 15000) {
          lastSoftSyncAtRef.current = now;
          broadcastSoftSync();
        }
        return;
      }

      if (debounceReconnectRef.current) {
        window.clearTimeout(debounceReconnectRef.current);
      }
      debounceReconnectRef.current = window.setTimeout(() => connect(true), 300);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        scheduleReconnect();
      }
    };

    connect(false);
    window.addEventListener("focus", scheduleReconnect);
    window.addEventListener("online", scheduleReconnect);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      disposed = true;
      clearTimers();
      if (invalidateTimerRef.current) {
        window.clearTimeout(invalidateTimerRef.current);
        invalidateTimerRef.current = null;
      }
      window.removeEventListener("focus", scheduleReconnect);
      window.removeEventListener("online", scheduleReconnect);
      document.removeEventListener("visibilitychange", handleVisibility);
      safeRemoveChannel(channelRef.current);
      channelRef.current = null;
      setConnectionStatus("disconnected");
    };
  }, [authLoading, emitRealtimeToast, isApproved, isAuthInitialized, notifySubscribers, queryClient, session?.access_token, user]);

  const value = useMemo(
    () => ({
      connectionStatus,
      lastEventAt,
      lastEventLabel,
      subscribe,
    }),
    [connectionStatus, lastEventAt, lastEventLabel, subscribe]
  );

  return (
    <RealtimeContext.Provider value={value}>
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  return useContext(RealtimeContext);
}

/**
 * Subscribe a page/component to real-time Postgres WebSocket events for specific tables,
 * automatically debounced to handle multi-table transaction bursts cleanly without flicker.
 */
export function useRealtimeSync(
  tables: RealtimeTable[],
  onChange: (event: RealtimeEvent) => void,
  options?: { enabled?: boolean; debounceMs?: number }
) {
  const { subscribe } = useRealtime();
  const enabled = options?.enabled ?? true;
  const debounceMs = options?.debounceMs ?? 250;

  const callbackRef = useRef(onChange);
  const timerRef = useRef<number | null>(null);
  const tablesKey = tables.join(",");

  useEffect(() => {
    callbackRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!enabled) return;

    const tableList = (tablesKey ? tablesKey.split(",") : []) as RealtimeTable[];
    const unsubscribe = subscribe(tableList, (event) => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        callbackRef.current(event);
      }, debounceMs);
    });

    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      unsubscribe();
    };
  }, [debounceMs, enabled, subscribe, tablesKey]);
}
