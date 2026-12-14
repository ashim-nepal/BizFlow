import { ChevronDown, Download, FileSpreadsheet, FileJson, FileText, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/toast-context";
import { downloadExport } from "@/lib/download";
import { errorMessage } from "@/lib/errors";
import { logError } from "@/lib/logger";
import type { ExportFormat, ExportQuery, ExportResource } from "@/lib/types";

const FORMATS: {
  format: ExportFormat;
  label: string;
  hint: string;
  icon: typeof FileText;
}[] = [
  { format: "csv", label: "CSV", hint: "Spreadsheet, Excel-ready", icon: FileText },
  { format: "xlsx", label: "Excel", hint: "Styled workbook", icon: FileSpreadsheet },
  { format: "json", label: "JSON", hint: "For scripts & APIs", icon: FileJson },
  { format: "pdf", label: "PDF", hint: "Printable report", icon: FileText },
];

interface ExportMenuProps {
  resource: ExportResource;
  /** Extra query params (current filters, period, …). */
  filters?: Partial<ExportQuery>;
  label?: string;
  size?: "sm" | "md";
  variant?: "outline" | "ghost" | "secondary";
}

/**
 * Dropdown that downloads `resource` in any supported format, carrying the
 * caller's live filters so the file matches exactly what's on screen.
 */
export function ExportMenu({
  resource,
  filters,
  label = "Export",
  size = "sm",
  variant = "outline",
}: ExportMenuProps) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<ExportFormat | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const onPick = async (format: ExportFormat) => {
    setPending(format);
    try {
      const filename = await downloadExport({ resource, format, ...filters });
      toast.success(`Downloaded ${filename}`);
      setOpen(false);
    } catch (error) {
      logError("admin:export", error, { resource, format });
      toast.error(errorMessage(error));
    } finally {
      setPending(null);
    }
  };

  return (
    <div ref={containerRef} className="relative inline-block">
      <Button
        size={size}
        variant={variant}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        icon={
          pending ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <Download className="size-3.5" aria-hidden />
          )
        }
        iconPosition="left"
      >
        {label}
        <ChevronDown className="ml-1 size-3.5 opacity-60" aria-hidden />
      </Button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-2 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 animate-slide-up"
        >
          <p className="border-b border-slate-100 bg-slate-50/80 px-3.5 py-2 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
            Download as
          </p>
          <div className="p-1.5">
            {FORMATS.map((item) => (
              <button
                key={item.format}
                type="button"
                role="menuitem"
                disabled={pending !== null}
                onClick={() => void onPick(item.format)}
                className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-slate-100 disabled:opacity-50"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-600">
                  <item.icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-800">
                    {item.label}
                  </span>
                  <span className="block truncate text-xs text-slate-500">{item.hint}</span>
                </span>
                {pending === item.format && (
                  <Loader2 className="ml-auto size-4 shrink-0 animate-spin text-brand-600" aria-hidden />
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
