import { KeyRound } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/toast-context";
import { useChangePassword } from "@/features/auth/hooks";
import { errorMessage } from "@/lib/errors";

/**
 * Standard self password change for platform admins (T-272 tier UI).
 * Superadmins use the dedicated 2×old/3×new flow in SecurityTab instead.
 */
export function AccountSecurityTab() {
  const toast = useToast();
  const changePassword = useChangePassword();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (next.length < 8) {
      setError("Use at least 8 characters for the new password.");
      return;
    }
    if (next !== confirm) {
      setError("The two new-password entries do not match.");
      return;
    }
    if (next === current) {
      setError("The new password must differ from the current password.");
      return;
    }
    try {
      await changePassword.mutateAsync({ current_password: current, new_password: next });
      toast.success("Password changed — other sessions were signed out.");
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div className="max-w-xl space-y-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">Security</h2>
        <p className="text-sm text-slate-500">Update the password for your admin account.</p>
      </div>
      <Card>
        <div className="flex size-10 items-center justify-center rounded-lg bg-brand-50">
          <KeyRound className="size-5 text-brand-600" aria-hidden />
        </div>
        <CardTitle className="mt-4">Change your password</CardTitle>
        <CardDescription>
          Your current sessions stay signed in; every other session is revoked.
        </CardDescription>
        <form onSubmit={onSubmit} className="mt-4 space-y-4">
          {error && <Alert variant="error">{error}</Alert>}
          <Input
            label="Current password"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            required
          />
          <Input
            label="New password"
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            hint="At least 8 characters."
            required
          />
          <Input
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            required
          />
          <Button type="submit" loading={changePassword.isPending}>
            Change password
          </Button>
        </form>
      </Card>
    </div>
  );
}

export default AccountSecurityTab;
