import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getCmsOverview } from "@/services/cms/cmsService";
import type { CmsOverview as CmsOverviewData } from "@/services/cms/types";
import {
  CalendarClock,
  FileText,
  Globe,
  History,
  Image as ImageIcon,
  Loader2,
  PenSquare,
  Plus,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { isAbortLikeError } from "@/lib/resilientFetch";
import { useAbortableLoader } from "@/hooks/useAbortableLoader";

export default function CmsOverview() {
  const navigate = useNavigate();
  const [data, setData] = useState<CmsOverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const res = await getCmsOverview({ signal });
      if (signal?.aborted) return;
      setData(res);
    } catch (err) {
      if (signal?.aborted || isAbortLikeError(err)) return;
      toast.error(err instanceof Error ? err.message : "Gagal memuat ringkasan CMS");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useAbortableLoader((signal) => load(signal), {
    key: "cms-overview",
    onStart: () => setLoading(true),
    onFinally: () => setLoading(false),
  });

  const statCards = [
    {
      label: "Artikel Published",
      value: data?.blogCounts.published ?? 0,
      sub: `${data?.blogCounts.draft ?? 0} draft • ${data?.blogCounts.scheduled ?? 0} terjadwal`,
      icon: FileText,
      accent: "bg-emerald-500/10 text-emerald-700",
    },
    {
      label: "Item Landing Aktif",
      value: data?.landingCounts.published ?? 0,
      sub: `${data?.landingCounts.draft ?? 0} draft • ${data?.landingCounts.scheduled ?? 0} terjadwal`,
      icon: Globe,
      accent: "bg-primary/10 text-primary",
    },
    {
      label: "Antrean Terjadwal",
      value: (data?.blogCounts.scheduled ?? 0) + (data?.landingCounts.scheduled ?? 0),
      sub: "Publikasi otomatis per menit",
      icon: CalendarClock,
      accent: "bg-amber-500/10 text-amber-700",
    },
    {
      label: "Media WebP Library",
      value: data?.mediaCount ?? 0,
      sub: "Gambar terkompresi siap pakai",
      icon: ImageIcon,
      accent: "bg-secondary text-foreground",
    },
  ];

  return (
    <DashboardLayout>
      <div className="max-w-[1200px] mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[11px] font-semibold text-primary">
              <PenSquare className="h-3 w-3" /> ZONTRA CMS Studio
            </span>
            <h1 className="text-2xl sm:text-[28px] font-semibold text-foreground tracking-[-0.02em] mt-2">
              Kelola Landing Page &amp; Blog
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              Edit teks, gambar WebP, urutan item drag-and-drop, jadwal tayang, dan riwayat revisi tanpa mengubah kode.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void load()} className="rounded-xl">
              <RefreshCw className="h-4 w-4 mr-1.5" /> Muat Ulang
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("/dashboard/cms/landing")}
              className="rounded-xl"
            >
              <Globe className="h-4 w-4 mr-1.5" /> Edit Landing Page
            </Button>
            <Button
              size="sm"
              onClick={() => navigate("/dashboard/cms/blog/new")}
              className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              <Plus className="h-4 w-4 mr-1.5" /> Artikel Baru
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center h-40 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin mr-2" /> Memuat CMS Studio...
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {statCards.map((card) => (
                <Card key={card.label} className="rounded-2xl border-border shadow-none">
                  <CardContent className="p-5 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">{card.label}</p>
                      <p className="text-3xl font-semibold text-foreground mt-1 tabular-nums">
                        {card.value}
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-1">{card.sub}</p>
                    </div>
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${card.accent}`}>
                      <card.icon className="h-5 w-5" />
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <Card className="rounded-2xl border-border shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    <CalendarClock className="h-4 w-4 text-amber-600" />
                    Jadwal Publikasi Mendatang
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {!data?.upcomingScheduled.length ? (
                    <p className="text-sm text-muted-foreground py-4 text-center rounded-xl bg-muted/60">
                      Belum ada konten yang dijadwalkan.
                    </p>
                  ) : (
                    data.upcomingScheduled.map((item) => (
                      <button
                        key={`${item.entity_type}-${item.id}`}
                        type="button"
                        onClick={() =>
                          navigate(
                            item.entity_type === "blog_post"
                              ? `/dashboard/cms/blog/${item.id}`
                              : "/dashboard/cms/landing"
                          )
                        }
                        className="w-full text-left flex items-center justify-between gap-3 p-3 rounded-xl bg-muted/60 hover:bg-muted transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">{item.title}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {item.entity_type === "blog_post" ? "Artikel Blog" : "Item Landing"} •{" "}
                            {new Date(item.published_at).toLocaleString("id-ID")}
                          </p>
                        </div>
                        <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 shrink-0">
                          Scheduled
                        </span>
                      </button>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card className="rounded-2xl border-border shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    <History className="h-4 w-4 text-primary" />
                    Aktivitas &amp; Revisi Terbaru
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {!data?.recentRevisions.length ? (
                    <p className="text-sm text-muted-foreground py-4 text-center rounded-xl bg-muted/60">
                      Belum ada riwayat perubahan CMS.
                    </p>
                  ) : (
                    data.recentRevisions.map((rev) => (
                      <div
                        key={rev.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-muted/60"
                      >
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-medium text-foreground truncate">
                            {rev.change_summary || "Perubahan konten"}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {rev.author_name || "Admin"} •{" "}
                            {new Date(rev.created_at).toLocaleString("id-ID")}
                          </p>
                        </div>
                        <span className="inline-flex items-center rounded-full bg-foreground text-background px-2 py-0.5 text-[10px] font-semibold shrink-0">
                          v{rev.version_number}
                        </span>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
