import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ToastContext, type ToastApi, type ToastVariant } from "@/components/ui/toast-context";
import { cn } from "@/lib/cn";
import { logError } from "@/lib/logger";

interface ToastItem {
  id: number;
  variant: ToastVariant;
  message: string;
}

const ICONS: Record<ToastVariant, { Icon: typeof Info; className: string }> = {
  success: { Icon: CheckCircle2, className: "text-emerald-500" },
  error: { Icon: AlertCircle, className: "text-red-500" },
  info: { Icon: Info, className: "text-brand-500" },
};

const BORDER: Record<ToastVariant, string> = {
  success: "border-emerald-200",
  error: "border-red-200",
  info: "border-brand-200",
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (variant: ToastVariant, message: string) => {
      const id = nextId.current++;
      setToasts((list) => [...list.slice(-3), { id, variant, message }]);
      window.setTimeout(() => dismiss(id), variant === "error" ? 7000 : 4500);
      if (variant === "error") logError("toast", undefined, { message });
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (m) => push("success", m),
      error: (m) => push("error", m),
      info: (m) => push("info", m),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed top-4 right-4 z-[70] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
      >
        {toasts.map((toast) => {
          const { Icon, className } = ICONS[toast.variant];
          return (
            <div
              key={toast.id}
              role={toast.variant === "error" ? "alert" : "status"}
              className={cn(
                "pointer-events-auto flex items-start gap-3 rounded-lg border bg-white px-4 py-3 text-sm shadow-xl animate-slide-in-right",
                BORDER[toast.variant],
              )}
            >
              <Icon className={cn("mt-0.5 size-4 shrink-0", className)} aria-hidden />
              <p className="flex-1 leading-relaxed text-slate-700">{toast.message}</p>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Dismiss notification"
                className="shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-600"
              >
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
