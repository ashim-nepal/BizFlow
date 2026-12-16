import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  /** compact variant for in-card empty states */
  compact?: boolean;
  className?: string;
}

/** Consistent empty state for lists and pages (T-305 / T-344). */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact,
  className,
}: EmptyStateProps) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact ? "gap-1.5 px-4 py-8" : "gap-2 px-6 py-14",
        className,
      )}
    >
      <div
        aria-hidden
        className={cn(
          "flex items-center justify-center rounded-full bg-slate-100 text-slate-400",
          compact ? "size-10" : "size-14",
        )}
      >
        {Icon && <Icon className={compact ? "size-5" : "size-7"} />}
      </div>
      <h3
        className={cn(
          "font-semibold text-slate-800",
          compact ? "text-sm" : "text-base",
        )}
      >
        {title}
      </h3>
      {description && (
        <p className={cn("max-w-sm text-slate-500", compact ? "text-xs" : "text-sm")}>
          {description}
        </p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
