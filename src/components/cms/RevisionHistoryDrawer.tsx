import { useCallback, useEffect, useRef, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { getCmsRevision, listCmsRevisions, restoreCmsRevision } from "@/services/cms/cmsService";
import { isAbortLikeError } from "@/lib/resilientFetch";
import type { CmsEntityType, CmsRevision, CmsRevisionSummary } from "@/services/cms/types";
import { History, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";

interface RevisionHistoryDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entityType: CmsEntityType;
  entityId: string | null;
  title?: string;
  onRestored: () => void;
}

export function RevisionHistoryDrawer({
  open,
  onOpenChange,
  entityType,
  entityId,
  title = "Riwayat Revisi",
  onRestored,
}: RevisionHistoryDrawerProps) {
  const [revisions, setRevisions] = useState<CmsRevisionSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<CmsRevision | null>(null);
  const [selectedLoading, setSelectedLoading] = useState(false);
  const [confirmRev, setConfirmRev] = useState<CmsRevisionSummary | null>(null);
  const [restoring, setRestoring] = useState(false);
  const snapshotRequestRef = useRef(0);
  const snapshotAbortRef = useRef<AbortController | null>(null);

  const loadSnapshot = useCallback(async (rev: CmsRevisionSummary) => {
    snapshotAbortRef.current?.abort();
    const controller = new AbortController();
    snapshotAbortRef.current = controller;
    const requestId = ++snapshotRequestRef.current;
    setSelectedLoading(true);
    try {
      const full = await getCmsRevision(rev.id, { signal: controller.signal });
      if (requestId === snapshotRequestRef.current) setSelected(full);
    } catch (err) {
      if (requestId === snapshotRequestRef.current && !isAbortLikeError(err)) {
        toast.error(err instanceof Error ? err.message : "Gagal memuat snapshot revisi");
      }
    } finally {
      if (snapshotAbortRef.current === controller) snapshotAbortRef.current = null;
      if (requestId === snapshotRequestRef.current) setSelectedLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !entityId) return;
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setSelected(null);
    listCmsRevisions(entityType, entityId, { signal: controller.signal })
      .then((data) => {
        if (!active) return;
        const list = data || [];
        setRevisions(list);
        if (list[0]) void loadSnapshot(list[0]);
      })
      .catch((err) => {
        if (active && !isAbortLikeError(err)) {
          toast.error(err instanceof Error ? err.message : "Gagal memuat riwayat revisi");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
      snapshotAbortRef.current?.abort();
      snapshotAbortRef.current = null;
      snapshotRequestRef.current += 1;
    };
  }, [open, entityType, entityId, loadSnapshot]);

  const handleRestore = async () => {
    if (!confirmRev) return;
    setRestoring(true);
    try {
      await restoreCmsRevision(confirmRev.id);
      toast.success(`Berhasil memulihkan ke versi #${confirmRev.version_number}`);
      setConfirmRev(null);
      onOpenChange(false);
      onRestored();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memulihkan revisi");
    } finally {
      setRestoring(false);
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full sm:max-w-xl flex flex-col">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-primary" />
              {title}
            </SheetTitle>
            <SheetDescription>
              Lihat snapshot tiap perubahan dan pulihkan ke versi sebelumnya dengan 1 klik (otomatis menyimpan revisi baru).
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto mt-4 space-y-4 pr-1">
            {loading ? (
              <div className="flex items-center justify-center h-40 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin mr-2" /> Memuat revisi...
              </div>
            ) : revisions.length === 0 ? (
              <div className="rounded-2xl bg-muted/60 p-6 text-center text-sm text-muted-foreground">
                Belum ada riwayat revisi tersimpan.
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  {revisions.map((rev, idx) => (
                    <div
                      key={rev.id}
                      onClick={() => void loadSnapshot(rev)}
                      className={`rounded-xl border p-3 cursor-pointer transition-colors ${
                        selected?.id === rev.id
                          ? "border-primary bg-primary/5"
                          : "border-border hover:bg-muted/30"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-foreground text-background shrink-0">
                            v{rev.version_number}
                          </span>
                          <span className="text-xs font-medium text-foreground truncate">
                            {rev.change_summary || "Perubahan konten"}
                          </span>
                        </div>
                        {idx > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmRev(rev);
                            }}
                            className="h-7 text-[11px] rounded-lg shrink-0"
                          >
                            <RotateCcw className="h-3 w-3 mr-1" />
                            Pulihkan
                          </Button>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1">
                        {new Date(rev.created_at).toLocaleString("id-ID")} •{" "}
                        {rev.author_name || "Admin"}
                      </p>
                    </div>
                  ))}
                </div>

                {selectedLoading ? (
                  <div className="rounded-xl border border-border bg-muted/30 p-3 flex items-center justify-center h-24 text-muted-foreground text-xs gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Memuat snapshot revisi...
                  </div>
                ) : selected ? (
                  <div className="rounded-xl border border-border bg-muted/30 p-3">
                    <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                      Snapshot Versi #{selected.version_number}
                    </p>
                    <pre className="text-[11px] font-mono text-foreground/80 whitespace-pre-wrap break-words max-h-64 overflow-auto">
                      {JSON.stringify(selected.snapshot, null, 2)}
                    </pre>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={Boolean(confirmRev)} onOpenChange={(o) => !o && setConfirmRev(null)}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Pulihkan versi #{confirmRev?.version_number}?</AlertDialogTitle>
            <AlertDialogDescription>
              Data saat ini akan digantikan oleh snapshot versi #{confirmRev?.version_number} dan dicatat sebagai revisi baru.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleRestore()}
              disabled={restoring}
              className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {restoring ? "Memulihkan..." : "Ya, Pulihkan"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
