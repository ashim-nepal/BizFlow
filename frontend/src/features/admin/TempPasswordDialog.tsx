import { ClipboardCopy } from "lucide-react";
import { useState } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/toast-context";
import { logError } from "@/lib/logger";

export interface TempPasswordDialogProps {
  email: string | null;
  password: string | null;
  onClose: () => void;
  title?: string;
  note?: string;
}

export function TempPasswordDialog({
  email,
  password,
  onClose,
  title = "Temporary password created",
  note = "The account is active immediately. Sessions for this user are revoked whenever a password is reset from this console.",
}: TempPasswordDialogProps) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  if (!email || !password) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      toast.success("Temporary password copied to clipboard");
      window.setTimeout(() => setCopied(false), 2500);
    } catch (error) {
      logError("admin:copy-password", error);
      toast.error("Couldn't access the clipboard — select and copy manually.");
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      description={`Sign-in details for ${email}`}
      footer={
        <Button onClick={onClose} variant={copied ? "primary" : "outline"}>
          {copied ? "Done" : "I've copied it"}
        </Button>
      }
    >
      <div className="space-y-4">
        <Alert variant="warning" title="Copy it now">
          This password is shown <strong>only once</strong>. Share it over a secure channel and ask
          the user to change it after first sign-in.
        </Alert>
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <code className="flex-1 font-mono text-sm font-semibold break-all text-slate-900 select-all">
            {password}
          </code>
          <Button
            size="sm"
            variant="outline"
            onClick={copy}
            icon={<ClipboardCopy className="size-3.5" aria-hidden />}
          >
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <p className="text-xs text-slate-500">{note}</p>
      </div>
    </Dialog>
  );
}
