import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound, ShieldCheck } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { useToast } from "@/components/ui/toast-context";
import { useChangeSuperadminPassword } from "@/features/admin/hooks";
import { errorMessage } from "@/lib/errors";
import { logError } from "@/lib/logger";

const passwordSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password.").max(128),
    current_password_confirm: z.string().min(1, "Repeat your current password.").max(128),
    new_password: z
      .string()
      .min(8, "Use at least 8 characters.")
      .max(128, "Use at most 128 characters."),
    new_password_confirm: z.string().min(8, "Repeat the new password.").max(128),
    new_password_confirm_2: z.string().min(8, "Repeat the new password again.").max(128),
  })
  .refine((values) => values.current_password === values.current_password_confirm, {
    message: "The two current-password entries do not match.",
    path: ["current_password_confirm"],
  })
  .refine(
    (values) =>
      values.new_password === values.new_password_confirm &&
      values.new_password === values.new_password_confirm_2,
    {
      message: "The three new-password entries do not match.",
      path: ["new_password_confirm_2"],
    },
  )
  .refine((values) => values.new_password !== values.current_password, {
    message: "The new password must differ from the current password.",
    path: ["new_password"],
  });

type PasswordValues = z.infer<typeof passwordSchema>;

export function SecurityTab() {
  const toast = useToast();
  const change = useChangeSuperadminPassword();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: {
      current_password: "",
      current_password_confirm: "",
      new_password: "",
      new_password_confirm: "",
      new_password_confirm_2: "",
    },
  });

  const onSubmit = async (values: PasswordValues) => {
    try {
      const result = await change.mutateAsync(values);
      reset();
      toast.success(
        result.sessions_revoked > 0
          ? `Password changed — ${result.sessions_revoked} other session${result.sessions_revoked === 1 ? "" : "s"} signed out`
          : "Password changed successfully",
      );
    } catch (error) {
      logError("admin:change-password", error);
      setError("root", { message: errorMessage(error) });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">
          Superadmin security
        </h2>
        <p className="text-sm text-slate-500">
          Change the password for your superadmin account. This is deliberately high-friction.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
            <div className="flex items-center gap-2">
              <span className="flex size-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                <KeyRound className="size-4.5" aria-hidden />
              </span>
              <div>
                <h3 className="font-semibold tracking-tight text-slate-900">Change password</h3>
                <p className="text-xs text-slate-500">
                  Enter your current password twice and the new password three times.
                </p>
              </div>
            </div>

            {errors.root?.message && <Alert variant="error">{errors.root.message}</Alert>}

            <div className="space-y-4 rounded-lg border border-slate-200 p-4">
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Current password
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <PasswordInput
                  {...register("current_password")}
                  label="Current password"
                  autoComplete="current-password"
                  error={errors.current_password?.message}
                />
                <PasswordInput
                  {...register("current_password_confirm")}
                  label="Confirm current password"
                  autoComplete="current-password"
                  error={errors.current_password_confirm?.message}
                />
              </div>
            </div>

            <div className="space-y-4 rounded-lg border border-slate-200 p-4">
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                New password
              </p>
              <PasswordInput
                {...register("new_password")}
                label="New password"
                autoComplete="new-password"
                error={errors.new_password?.message}
                hint="At least 8 characters."
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <PasswordInput
                  {...register("new_password_confirm")}
                  label="Confirm new password"
                  autoComplete="new-password"
                  error={errors.new_password_confirm?.message}
                />
                <PasswordInput
                  {...register("new_password_confirm_2")}
                  label="Confirm new password again"
                  autoComplete="new-password"
                  error={errors.new_password_confirm_2?.message}
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                loading={change.isPending}
                icon={<KeyRound className="size-4" aria-hidden />}
              >
                Change password
              </Button>
            </div>
          </form>
        </Card>

        <Card className="space-y-3 self-start">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-emerald-600" aria-hidden />
            <h3 className="font-semibold tracking-tight text-slate-900">What happens</h3>
          </div>
          <ul className="space-y-2 text-sm text-slate-600">
            <li>Every other session for your account is signed out immediately.</li>
            <li>This device stays signed in with a freshly issued session.</li>
            <li>The change is written to the platform audit log.</li>
          </ul>
          <Alert variant="warning">
            All five fields are required and must match in groups — two for the old password, three
            for the new one.
          </Alert>
        </Card>
      </div>
    </div>
  );
}
