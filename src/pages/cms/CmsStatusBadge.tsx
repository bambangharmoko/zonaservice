import type { CmsStatus } from "@/services/cms/types";
import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<CmsStatus, { label: string; className: string }> = {
  published: {
    label: "Published",
    className: "bg-emerald-500/12 text-emerald-700 border-emerald-500/30",
  },
  scheduled: {
    label: "Scheduled",
    className: "bg-amber-500/12 text-amber-700 border-amber-500/30",
  },
  draft: {
    label: "Draft",
    className: "bg-neutral-200/70 text-neutral-700 border-neutral-300",
  },
  archived: {
    label: "Archived",
    className: "bg-red-500/10 text-red-700 border-red-500/25",
  },
};

export function CmsStatusBadge({ status }: { status?: CmsStatus }) {
  const safe = status && STATUS_STYLES[status] ? status : "draft";
  const cfg = STATUS_STYLES[safe];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
        cfg.className
      )}
    >
      {cfg.label}
    </span>
  );
}
