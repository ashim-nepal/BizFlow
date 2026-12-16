import { cn } from "@/lib/cn";
import { dueLabel, dueUrgency, projectTiming } from "@/lib/dates";

/**
 * Deadline text with urgency coloring (T-354): red when overdue or due
 * within 3 days, amber within a week, neutral otherwise. Renders nothing
 * when there is no due date.
 */
export function DueDateText({
  date,
  status,
  className,
}: {
  date: string | null | undefined;
  status?: string;
  className?: string;
}) {
  if (!date) return null;
  const urgency = dueUrgency(date, status);
  return (
    <span
      className={cn(
        urgency === "overdue" || urgency === "critical"
          ? "font-semibold text-rose-600"
          : urgency === "soon"
            ? "font-medium text-amber-600"
            : "text-slate-500",
        className,
      )}
    >
      {dueLabel(date, status)}
    </span>
  );
}

/** "45d total · 12d left" with the remaining-days part colored by urgency. */
export function ProjectDurationText({
  start,
  due,
  createdAt,
  className,
}: {
  start: string | null | undefined;
  due: string | null | undefined;
  createdAt?: string | null;
  className?: string;
}) {
  const timing = projectTiming(start, due, createdAt);
  if (!timing || !due) {
    return due ? (
      <span className={className}>
        due <DueDateText date={due} />
      </span>
    ) : (
      <span className={cn("text-amber-600", className)}>no deadline set</span>
    );
  }
  const urgency = dueUrgency(due);
  const remaining =
    timing.remainingDays < 0
      ? `${Math.abs(timing.remainingDays)}d overdue`
      : timing.remainingDays === 0
        ? "due today"
        : `${timing.remainingDays}d left`;
  return (
    <span className={className}>
      {timing.totalDays}d total ·{" "}
      <span
        className={cn(
          urgency === "overdue" || urgency === "critical"
            ? "font-semibold text-rose-600"
            : urgency === "soon"
              ? "font-medium text-amber-600"
              : "text-slate-600",
        )}
      >
        {remaining}
      </span>
    </span>
  );
}
