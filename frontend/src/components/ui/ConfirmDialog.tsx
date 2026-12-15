import { TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Danger actions (void/delete/incomplete) get the red confirm button. */
  danger?: boolean;
  loading?: boolean;
}

/**
 * Standard confirmation popup (T-362): every invoice status change and
 * deletion asks first, for member and admin users alike.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
  loading = false,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? "danger" : undefined} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        <TriangleAlert
          className={`size-8 shrink-0 ${danger ? "text-rose-500" : "text-amber-500"}`}
          aria-hidden
        />
        <p className="text-sm leading-relaxed text-slate-600">{description}</p>
      </div>
    </Dialog>
  );
}
