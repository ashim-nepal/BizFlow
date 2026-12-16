import { ArrowRight, History } from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/cn";

export interface StatusLogEntry {
  id: string;
  from_status: string | null;
  to_status: string;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_name: string | null;
  note: string | null;
  created_at: string;
}

const STATUS_VARIANT: Record<
  string,
  "brand" | "success" | "warning" | "danger" | "neutral" | "purple"
> = {
  planned: "neutral",
  in_progress: "brand",
  on_hold: "warning",
  completed: "success",
  cancelled: "danger",
  archived: "purple",
  todo: "neutral",
  review: "warning",
  done: "success",
};

const FALLBACK_LABELS: Record<string, string> = {
  planned: "Planned",
  in_progress: "In progress",
  on_hold: "On hold",
  completed: "Completed",
  cancelled: "Cancelled",
  archived: "Archived",
  todo: "To do",
  review: "Review",
  done: "Done",
};

function statusLabel(status: string, labels: Record<string, string>): string {
  return (
    labels[status] ??
    FALLBACK_LABELS[status] ??
    status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ")
  );
}

function fmt(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

interface StatusTimelineProps {
  entries: StatusLogEntry[];
  /** Optional per-entity status labels (e.g. task statuses). */
  labels?: Record<string, string>;
  loading?: boolean;
  emptyHint?: string;
  className?: string;
}

/**
 * Status-change history trail for projects and tasks (T-368): every
 * transition with its actor, timestamp and optional note. Readable by all
 * workspace members; admin portal uses the same component.
 */
export function StatusTimeline({
  entries,
  labels = {},
  loading,
  emptyHint = "No status changes recorded yet.",
  className,
}: StatusTimelineProps) {
  if (loading) {
    return (
      <div className={cn("space-y-3", className)} aria-busy>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton circle className="size-2.5" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ))}
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <p className={cn("flex items-center gap-2 py-3 text-sm text-slate-400", className)}>
        <History className="size-4" aria-hidden />
        {emptyHint}
      </p>
    );
  }

  return (
    <ol className={cn("relative space-y-0", className)} aria-label="Status history">
      {entries.map((entry, index) => {
        const last = index === entries.length - 1;
        return (
          <li key={entry.id} className="relative flex gap-3 pb-4 last:pb-0">
            {!last && (
              <span
                aria-hidden
                className="absolute top-3.5 left-[4.5px] h-full w-px bg-slate-200"
              />
            )}
            <span
              aria-hidden
              className={cn(
                "mt-1.5 size-2.5 shrink-0 rounded-full ring-4",
                last ? "bg-brand-500 ring-brand-100" : "bg-slate-300 ring-slate-100",
              )}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {entry.from_status ? (
                  <>
                    <Badge variant={STATUS_VARIANT[entry.from_status] ?? "neutral"}>
                      {statusLabel(entry.from_status, labels)}
                    </Badge>
                    <ArrowRight className="size-3 text-slate-400" aria-hidden />
                  </>
                ) : (
                  <span className="text-xs font-medium text-slate-500">Created as</span>
                )}
                <Badge variant={STATUS_VARIANT[entry.to_status] ?? "neutral"}>
                  {statusLabel(entry.to_status, labels)}
                </Badge>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {entry.actor_name || entry.actor_email ? (
                  <>
                    by{" "}
                    <span className="font-medium text-slate-700">
                      {entry.actor_name ?? entry.actor_email}
                    </span>
                    {entry.actor_name && entry.actor_email ? ` (${entry.actor_email})` : null}
                  </>
                ) : (
                  <span className="italic">by system</span>
                )}
                {" · "}
                <time dateTime={entry.created_at}>{fmt(entry.created_at)}</time>
              </p>
              {entry.note && <p className="mt-1 text-xs text-slate-600">{entry.note}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
