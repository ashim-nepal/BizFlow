import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Mail, Send } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { z } from "zod";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { AuthShell } from "@/features/auth/AuthShell";
import { useForgotPassword } from "@/features/auth/hooks";
import { errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";

const forgotSchema = z.object({
  email: z.email({ message: "Enter a valid email address" }),
});

type ForgotValues = z.infer<typeof forgotSchema>;

export function ForgotPasswordPage() {
  usePageTitle("Forgot password — BizFlow");
  const forgot = useForgotPassword();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [devUrl, setDevUrl] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ForgotValues>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: "" },
  });

  const onSubmit = async (values: ForgotValues) => {
    try {
      const result = await forgot.mutateAsync(values);
      setSentTo(values.email);
      setDevUrl(result.dev_reset_url ?? null);
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  };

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

        {sentTo ? (
          <div className="space-y-4">
            <div className="flex size-12 items-center justify-center rounded-full bg-emerald-50">
              <Send className="size-5 text-emerald-600" aria-hidden />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Check your inbox
            </h1>
            <Alert variant="success">
              If an account exists for <strong>{sentTo}</strong>, we've sent a link to reset the
              password. The link expires in 30 minutes.
            </Alert>
            {devUrl && (
              <Alert variant="warning" title="Development mode">
                Email delivery isn't configured yet, so the reset link is shown here instead:{" "}
                <a
                  href={devUrl}
                  className="font-semibold underline break-all"
                  target="_blank"
                  rel="noreferrer"
                >
                  {devUrl}
                </a>
              </Alert>
            )}
            <Button variant="outline" className="w-full" onClick={() => setSentTo(null)}>
              Try another email
            </Button>
          </div>
        ) : (
          <>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Forgot your password?
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Enter your account email and we'll send you a secure reset link.
            </p>

            {errors.root?.message && (
              <div className="mt-4">
                <Alert variant="error" onDismiss={() => setError("root", { message: "" })}>
                  {errors.root.message}
                </Alert>
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 space-y-4">
              <Input
                {...register("email")}
                label="Email address"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@company.com"
                icon={<Mail className="size-4" aria-hidden />}
                error={errors.email?.message}
                autoFocus
              />
              <Button
                type="submit"
                size="lg"
                className="w-full"
                loading={forgot.isPending}
                icon={<Send className="size-4" aria-hidden />}
              >
                Send reset link
              </Button>
            </form>
          </>
        )}
      </Card>
    </AuthShell>
  );
}

export default ForgotPasswordPage;
