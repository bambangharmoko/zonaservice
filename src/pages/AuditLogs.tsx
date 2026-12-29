import { useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { api } from "@/integrations/api/client";
import { useAbortableLoader } from "@/hooks/useAbortableLoader";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { Eye, Loader2, RefreshCw, Search, ShieldAlert } from "lucide-react";

interface AuditLogRow {
  id: string;
  occurred_at: string;
  user_id: string | null;
  actor_email: string | null;
  actor_name: string | null;
  actor_roles: string[] | null;
  method: string;
  path: string;
  route_pattern: string | null;
  action: string;
  status_code: number | null;
  duration_ms: number | null;
  ip_address: string | null;
  user_agent: string | null;
  query: Record<string, unknown> | null;
  params: Record<string, unknown> | null;
  request_body: unknown;
  spam: boolean;
  request_count: number | null;
}

const PAGE_SIZE = 25;
const METHOD_OPTIONS = ["", "GET", "POST", "PUT", "PATCH", "DELETE"];

export default function AuditLogsPage() {
  const [items, setItems] = useState<AuditLogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [method, setMethod] = useState("");
  const [search, setSearch] = useState("");
  const [spamOnly, setSpamOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshToken, setRefreshToken] = useState(0);
  const [detailTarget, setDetailTarget] = useState<AuditLogRow | null>(null);

  const debouncedSearch = useDebouncedValue(search, 300);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  useAbortableLoader(
    async (signal) => {
      const { data, error } = await api.auditLogs.list(
        {
          page,
          limit: PAGE_SIZE,
          method: method || undefined,
          q: debouncedSearch.trim() || undefined,
          spam: spamOnly ? "true" : undefined,
        },
        { signal }
      );
      if (signal.aborted) return;
      if (error) {
        if ((error as { name?: string }).name === "AbortError") return;
        throw new Error(error.message);
      }
      const payload = data as { items?: AuditLogRow[]; total?: number } | null;
      setItems(payload?.items || []);
      setTotal(payload?.total || 0);
    },
    {
      key: `${page}|${PAGE_SIZE}|${method}|${debouncedSearch}|${spamOnly}|${refreshToken}`,
      onStart: () => setLoading(true),
      onError: (err) => toast.error(err instanceof Error ? err.message : "Gagal memuat audit logs"),
      onFinally: () => setLoading(false),
    }
  );

  const formatDate = (value: string) => {
    try {
      return format(new Date(value), "dd MMM yyyy, HH:mm:ss", { locale: idLocale });
    } catch {
      return value;
    }
  };

  const statusClass = (status: number | null) => {
    if (!status) return "bg-neutral-100 text-neutral-700";
    if (status >= 500) return "bg-red-100 text-red-700";
    if (status >= 400) return "bg-amber-100 text-amber-800";
    return "bg-emerald-100 text-emerald-700";
  };

  return (
    <DashboardLayout>
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-[#111111] tracking-[-0.02em]">Audit Logs</h1>
            <p className="text-xs sm:text-sm text-[#737373] mt-0.5">
              Jejak aksi pengguna: semua aksi non-GET dicatat; GET hanya dicatat jika lebih dari 5x dalam 10 detik. Data sensitif disamarkan.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRefreshToken((v) => v + 1)}
            className="rounded-xl"
          >
            <RefreshCw className="h-4 w-4 mr-1.5" /> Muat Ulang
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari path atau aksi..."
              className="pl-9 rounded-xl bg-white"
            />
          </div>
          <Select
            value={method || "ALL"}
            onValueChange={(value) => {
              setMethod(value === "ALL" ? "" : value);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-[150px] rounded-xl bg-white">
              <SelectValue placeholder="Semua Method" />
            </SelectTrigger>
            <SelectContent>
              {METHOD_OPTIONS.map((m) => (
                <SelectItem key={m || "ALL"} value={m || "ALL"}>
                  {m || "Semua Method"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 px-3 py-2 rounded-xl border border-neutral-200 bg-white cursor-pointer">
            <Checkbox
              checked={spamOnly}
              onCheckedChange={(checked) => {
                setSpamOnly(!!checked);
                setPage(1);
              }}
            />
            <ShieldAlert className="h-3.5 w-3.5 text-amber-600" /> Hanya Spam GET
          </label>
          <span className="text-xs text-neutral-500 ml-auto">Total: {total}</span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center h-48 text-neutral-500">
            <Loader2 className="h-5 w-5 animate-spin mr-2" /> Memuat audit logs...
          </div>
        ) : items.length === 0 ? (
          <Card className="rounded-2xl border-neutral-200/80 shadow-none">
            <CardContent className="p-10 text-center text-sm text-neutral-500">
              Belum ada audit log untuk filter ini.
            </CardContent>
          </Card>
        ) : (
          <Card className="rounded-2xl border-neutral-200/80 shadow-none overflow-hidden">
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-neutral-50 border-b border-neutral-200 text-left uppercase text-[10px] tracking-wider text-neutral-500">
                    <th className="px-3 py-2.5">Waktu</th>
                    <th className="px-3 py-2.5">Aktor</th>
                    <th className="px-3 py-2.5">Method</th>
                    <th className="px-3 py-2.5">Aksi / Path</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Durasi</th>
                    <th className="px-3 py-2.5">IP</th>
                    <th className="px-3 py-2.5">Tanda</th>
                    <th className="px-3 py-2.5"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {items.map((row) => (
                    <tr key={row.id} className={row.spam ? "bg-amber-50/60" : "bg-white"}>
                      <td className="px-3 py-2.5 whitespace-nowrap text-neutral-600">
                        {formatDate(row.occurred_at)}
                      </td>
                      <td className="px-3 py-2.5 max-w-[180px]">
                        <p className="font-medium text-[#111111] truncate">
                          {row.actor_name || row.actor_email || "Anonim/Public"}
                        </p>
                        <p className="text-[10px] text-neutral-500 truncate">{row.actor_email || row.user_id || "-"}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {row.method}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 max-w-[300px]">
                        <p className="font-medium text-[#111111] truncate" title={row.action}>
                          {row.action}
                        </p>
                        <p className="text-[10px] text-neutral-500 font-mono truncate" title={row.path}>
                          {row.path}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${statusClass(
                            row.status_code
                          )}`}
                        >
                          {row.status_code ?? "-"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-neutral-600">
                        {row.duration_ms != null ? `${row.duration_ms} ms` : "-"}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-neutral-600">
                        {row.ip_address || "-"}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.spam ? (
                          <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 text-[10px]">
                            SPAM GET ×{row.request_count ?? ""}
                          </Badge>
                        ) : (
                          <span className="text-[10px] text-neutral-400">-</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 rounded-lg"
                          onClick={() => setDetailTarget(row)}
                          title="Lihat detail"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Sebelumnya
            </Button>
            <span className="text-xs text-neutral-500 px-2">
              Halaman {page} / {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Berikutnya
            </Button>
          </div>
        )}
      </div>

      <Dialog open={Boolean(detailTarget)} onOpenChange={(open) => !open && setDetailTarget(null)}>
        <DialogContent className="sm:max-w-2xl rounded-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">Detail Audit Log</DialogTitle>
          </DialogHeader>
          {detailTarget && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-[110px_1fr] gap-2">
                <span className="text-neutral-500">Waktu</span>
                <span>{formatDate(detailTarget.occurred_at)}</span>
                <span className="text-neutral-500">Aksi</span>
                <span className="font-mono break-all">{detailTarget.action}</span>
                <span className="text-neutral-500">Status</span>
                <span>{detailTarget.status_code ?? "-"}</span>
                <span className="text-neutral-500">Path Pattern</span>
                <span className="font-mono break-all">{detailTarget.route_pattern || "-"}</span>
                <span className="text-neutral-500">IP / UA</span>
                <span className="break-all">{detailTarget.ip_address || "-"} • {detailTarget.user_agent || "-"}</span>
                <span className="text-neutral-500">Roles</span>
                <span>{(detailTarget.actor_roles || []).join(", ") || "-"}</span>
              </div>
              {(
                [
                  ["Query (tersanitasi)", detailTarget.query],
                  ["Params (tersanitasi)", detailTarget.params],
                  ["Request Body (tersanitasi)", detailTarget.request_body],
                ] as Array<[string, unknown]>
              ).map(([label, value]) => (
                <div key={String(label)}>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 mb-1">
                    {label}
                  </p>
                  <pre className="rounded-xl bg-neutral-50 border border-neutral-200 p-3 text-[11px] font-mono whitespace-pre-wrap break-words max-h-56 overflow-auto">
                    {JSON.stringify(value ?? null, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
