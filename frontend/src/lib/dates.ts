/** Date-only helpers for deadlines, urgency colors, and project duration (T-354). */

export function parseDateOnly(value: string): Date {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function todayOnly(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Format a Date as a local YYYY-MM-DD string (timezone-safe). */
export function toDateOnly(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(dateValue: string, days: number): string {
  const d = parseDateOnly(dateValue);
  d.setDate(d.getDate() + days);
  return toDateOnly(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseDateOnly(to).getTime() - parseDateOnly(from).getTime()) / 86_400_000);
}

/** Whole days from today until the given date (negative = past). */
export function daysUntil(value: string): number {
  return Math.round((parseDateOnly(value).getTime() - todayOnly().getTime()) / 86_400_000);
}

export type DueUrgency = "overdue" | "critical" | "soon" | "normal";

/**
 * Deadline urgency (T-354): overdue = past due; critical = due within
 * 3 days (shown red everywhere); soon = due within a week (amber).
 * Completed/cancelled items never escalate.
 */
export function dueUrgency(value: string, status?: string): DueUrgency {
  if (status === "done" || status === "cancelled" || status === "completed" || status === "paid") {
    return "normal";
  }
  const days = daysUntil(value);
  if (days < 0) return "overdue";
  if (days <= 3) return "critical";
  if (days <= 7) return "soon";
  return "normal";
}

function fmt(value: string): string {
  return parseDateOnly(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

/** Compact deadline label: "Overdue · Feb 3", "Due today", "Due in 5d", or "Feb 20". */
export function dueLabel(value: string, status?: string): string {
  const urgency = dueUrgency(value, status);
  const days = daysUntil(value);
  if (urgency === "overdue") return `Overdue · ${fmt(value)}`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  if (days <= 7) return `Due in ${days}d`;
  return fmt(value);
}

export interface ProjectTiming {
  totalDays: number;
  elapsedDays: number;
  remainingDays: number;
  /** 0–100 share of the duration already elapsed. */
  pct: number;
}

/**
 * Project duration math (T-354): total window (start→due), elapsed so far,
 * and days remaining. Falls back to created_at when start_date is unset.
 */
export function projectTiming(
  start: string | null | undefined,
  due: string | null | undefined,
  createdAt?: string | null,
): ProjectTiming | null {
  const startDate = start ?? createdAt?.slice(0, 10) ?? null;
  if (!startDate || !due) return null;
  const totalDays = Math.max(1, daysBetween(startDate, due));
  const rawElapsed = daysBetween(startDate, toDateOnly(todayOnly()));
  const elapsedDays = Math.min(Math.max(rawElapsed, 0), totalDays);
  const remainingDays = daysBetween(toDateOnly(todayOnly()), due);
  return {
    totalDays,
    elapsedDays,
    remainingDays,
    pct: Math.round((elapsedDays / totalDays) * 100),
  };
}
