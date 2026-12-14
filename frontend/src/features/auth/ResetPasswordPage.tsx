import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { AuthShell } from "@/features/auth/AuthShell";
import { useResetPassword } from "@/features/auth/hooks";
import { errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";

const resetSchema = z
  .object({
    new_password: z.string().min(8, "Use at least 8 characters").max(128, "Password is too long"),
    confirm: z.string(),
  })
  .refine((values) => values.new_password === values.confirm, {
    message: "Passwords don't match",
    path: ["confirm"],
  });

type ResetValues = z.infer<typeof resetSchema>;

export function ResetPasswordPage() {
  usePageTitle("Reset password — BizFlow");
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const navigate = useNavigate();
  const reset = useResetPassword();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: { new_password: "", confirm: "" },
  });

  const onSubmit = async (values: ResetValues) => {
    try {
      await reset.mutateAsync({ token, new_password: values.new_password });
      navigate("/login?reason=reset", { replace: true });
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  };

  if (!token) {
    return (
      <AuthShell>
        <Card className="p-6 text-center sm:p-8">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-red-50">
            <KeyRound className="size-5 text-red-600" aria-hidden />
          </div>
          <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
            Missing reset token
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            This link is incomplete. Request a new password reset and use the latest email link.
          </p>
          <Button className="mt-5 w-full" onClick={() => navigate("/forgot-password")}>
            Request a new link
          </Button>
        </Card>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <Card className="p-6 sm:p-8">
        <Link
          to="/login"
          className="mb-5 inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 transition-colors hover:text-slate-700"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Back to sign in
        </Link>

        <div className="flex size-12 items-center justify-center rounded-full bg-brand-50">
          <Lock className="size-5 text-brand-600" aria-hidden />
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
          Set a new password
        </h1>
        <p className="mt-1.5 text-sm text-slate-500">
          Choose a strong password — all existing sessions will be signed out.
        </p>

        {errors.root?.message && (
          <div className="mt-4">
            <Alert variant="error" onDismiss={() => setError("root", { message: "" })}>
              {errors.root.message}
            </Alert>
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 space-y-4">
          <PasswordInput
            {...register("new_password")}
            label="New password"
            autoComplete="new-password"
            placeholder="At least 8 characters"
            error={errors.new_password?.message}
            hint="Minimum 8 characters."
            autoFocus
          />
          <PasswordInput
            {...register("confirm")}
            label="Confirm new password"
            autoComplete="new-password"
            placeholder="Repeat the new password"
            error={errors.confirm?.message}
          />
          <Button
            type="submit"
            size="lg"
            className="w-full"
            loading={reset.isPending}
            icon={<ShieldCheck className="size-4" aria-hidden />}
          >
            Update password
          </Button>
        </form>
      </Card>
    </AuthShell>
  );
}

export default ResetPasswordPage;
