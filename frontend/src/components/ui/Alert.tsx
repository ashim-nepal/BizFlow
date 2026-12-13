import { AlertCircle, CheckCircle2, Info, X, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

type AlertVariant = "error" | "success" | "warning" | "info";

interface AlertProps {
  variant?: AlertVariant;
  title?: string;
  children: ReactNode;
  onDismiss?: () => void;
  className?: string;
}

const STYLES: Record<AlertVariant, { wrap: string; icon: string; Icon: typeof Info }> = {
  error: {
    wrap: "border-red-200 bg-red-50 text-red-800",
    icon: "text-red-500",
    Icon: AlertCircle,
  },
  success: {
    wrap: "border-emerald-200 bg-emerald-50 text-emerald-800",
    icon: "text-emerald-500",
    Icon: CheckCircle2,
  },
  warning: {
    wrap: "border-amber-200 bg-amber-50 text-amber-800",
    icon: "text-amber-500",
    Icon: TriangleAlert,
  },
  info: {
    wrap: "border-brand-200 bg-brand-50 text-brand-800",
    icon: "text-brand-500",
    Icon: Info,
  },
};

export function Alert({ variant = "info", title, children, onDismiss, className }: AlertProps) {
  const { wrap, icon, Icon } = STYLES[variant];

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-lg border px-4 py-3 text-sm animate-fade-in",
        wrap,
        className,
      )}
    >
      <Icon className={cn("mt-0.5 size-4.5 shrink-0", icon)} aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <p className="mb-0.5 font-semibold">{title}</p>}
        <div className="leading-relaxed">{children}</div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="-mr-1 shrink-0 rounded p-1 opacity-60 transition-opacity hover:opacity-100"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
