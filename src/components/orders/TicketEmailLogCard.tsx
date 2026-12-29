import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Clock, Loader2, Mail, RefreshCw, Send, SkipForward } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/integrations/api/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface EmailLogItem {
  id: string;
  order_id: string | null;
  ticket_number: string;
  recipient: string | null;
  email_type: string;
  status_key: string | null;
  subject: string;
  status: "pending" | "sending" | "sent" | "failed" | "skipped";
  provider: string | null;
  attempts: number;
  last_error: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

const STATUS_META: Record<
  EmailLogItem["status"],
  { label: string; className: string; icon: typeof Clock }
> = {
  pending: { label: "Menunggu", className: "border-amber-200 bg-amber-50 text-amber-700", icon: Clock },
  sending: { label: "Mengirim", className: "border-sky-200 bg-sky-50 text-sky-700", icon: Loader2 },
  sent: { label: "Terkirim", className: "border-emerald-200 bg-emerald-50 text-emerald-700", icon: CheckCircle2 },
  failed: { label: "Gagal", className: "border-rose-200 bg-rose-50 text-rose-700", icon: AlertCircle },
  skipped: { label: "Dilewati", className: "border-neutral-200 bg-neutral-100 text-neutral-600", icon: SkipForward },
};

function formatDateTime(value: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function TicketEmailLogCard({ orderId }: { orderId: string }) {
  const [items, setItems] = useState<EmailLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const loadLogs = useCallback(
    async (signal?: AbortSignal, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const { data, error: apiError } = await api.emailLogs.list(
          { order_id: orderId, limit: 50 },
          { signal }
        );
        if (signal?.aborted) return;
        if (apiError) {
          if (!silent) setError(apiError.message || "Gagal memuat log email");
          return;
        }
        const payload = data as { items?: EmailLogItem[] } | null;
        setItems(payload?.items || []);
        setError(null);
      } finally {
        if (!signal?.aborted && !silent) setLoading(false);
      }
    },
    [orderId]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadLogs(controller.signal);
    const timer = window.setInterval(() => {
      void loadLogs(controller.signal, true);
    }, 15000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [loadLogs, refreshToken]);

  const handleRetry = async (item: EmailLogItem) => {
    setRetryingId(item.id);
    try {
      const { data, error: apiError } = await api.emailLogs.retry(item.id);
      if (apiError) {
        toast.error(apiError.message || "Gagal mengirim ulang email");
        return;
      }
      const updated = (data as { item?: EmailLogItem } | null)?.item;
      if (updated) {
        setItems((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
        if (updated.status === "sent") toast.success("Email berhasil dikirim ulang.");
        else toast.error(updated.last_error || "Email gagal dikirim ulang.");
      } else {
        void loadLogs(undefined, true);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengirim ulang email");
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <Card className="print:hidden">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Mail className="h-4 w-4 text-[#EE543D]" />
          Notifikasi Email
        </CardTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setRefreshToken((v) => v + 1)}
          disabled={loading}
          className="h-8 rounded-lg text-xs"
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Memuat log email...
          </div>
        ) : error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
            {error}
          </div>
        ) : items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-muted/30 p-4 text-center text-xs text-muted-foreground">
            Belum ada notifikasi email untuk tiket ini.
          </p>
        ) : (
          <div className="space-y-2.5">
            {items.map((item) => {
              const meta = STATUS_META[item.status] || STATUS_META.pending;
              const StatusIcon = meta.icon;
              const canRetry = item.status === "failed" || item.status === "skipped";
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-border bg-[#FAFAFA] p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className={`gap-1 text-[10px] font-semibold ${meta.className}`}>
                          <StatusIcon className="h-3 w-3" />
                          {meta.label}
                        </Badge>
                        <span className="font-medium text-foreground">
                          {item.status_key || "Update Status"}
                        </span>
                        {item.provider && (
                          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                            via {item.provider}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate font-medium text-foreground" title={item.subject}>
                        {item.subject}
                      </p>
                      <p className="mt-0.5 truncate text-muted-foreground">
                        Tujuan: {item.recipient || "Email pelanggan belum diisi"}
                      </p>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        {formatDateTime(item.sent_at || item.created_at)} • Percobaan: {item.attempts}
                      </p>
                      {item.last_error && (
                        <p className="mt-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] text-rose-700 break-words">
                          {item.last_error}
                        </p>
                      )}
                    </div>
                    {canRetry && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={retryingId === item.id}
                        onClick={() => void handleRetry(item)}
                        className="h-8 shrink-0 rounded-lg text-xs"
                      >
                        {retryingId === item.id ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        Coba Lagi
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
