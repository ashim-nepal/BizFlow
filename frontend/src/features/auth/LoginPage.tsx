import { zodResolver } from "@hookform/resolvers/zod";
import {
  Activity,
  ArrowRight,
  FileText,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { env } from "@/config/env";
import { useDemoConfig, useDemoLogin, useLogin } from "@/features/auth/hooks";
import { errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";

const loginSchema = z.object({
  email: z.email({ message: "Enter a valid email address" }),
  password: z.string().min(1, "Enter your password"),
});

type LoginValues = z.infer<typeof loginSchema>;

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "Security-first by design",
    text: "Argon2id passwords, revocable server-side sessions and CSRF-protected requests.",
  },
  {
    icon: Users,
    title: "Role-aware workspaces",
    text: "Owner, admin and member policies with strict tenant isolation on every query.",
  },
  {
    icon: FileText,
    title: "Invoices that add up",
    text: "Line-item billing with server-calculated totals and one-click PDF export.",
  },
  {
    icon: Activity,
    title: "Full audit trail",
    text: "Every critical action is recorded in an append-only activity feed.",
  },
] as const;

const REASON_MESSAGES: Record<string, { variant: "success" | "info"; text: string }> = {
  registered: { variant: "success", text: "Your account is ready — sign in to get started." },
  reset: { variant: "success", text: "Password updated. Sign in with your new password." },
  demo_expired: { variant: "info", text: "Your demo session expired. Start a fresh one any time." },
  logout: { variant: "info", text: "You've been signed out securely." },
  deleted: { variant: "info", text: "Your account has been deleted. Thanks for trying BizFlow." },
  "session-revoked": { variant: "info", text: "That session was revoked. Sign in again to continue." },
  "invite-accepted": { variant: "success", text: "Welcome aboard — you joined the workspace." },
};

export function LoginPage() {
  usePageTitle("Sign in — BizFlow");
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const login = useLogin();
  const demoConfig = useDemoConfig();
  const demoLogin = useDemoLogin();

  const reason = searchParams.get("reason");
  const reasonMessage = reason ? REASON_MESSAGES[reason] : undefined;
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = async (values: LoginValues) => {
    try {
      await login.mutateAsync(values);
      navigate(from, { replace: true });
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  };

  const startDemo = async (type: "demo_admin" | "demo_user") => {
    try {
      await demoLogin.mutateAsync(type);
      navigate("/", { replace: true });
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  };

  const showDemo = env.demoMode && Boolean(demoConfig.data?.enabled);
  const rootError = errors.root?.message;

  return (
    <div className="min-h-screen bg-white lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* ---------------------------------------------------------------- */}
      {/* Brand panel                                                       */}
      {/* ---------------------------------------------------------------- */}
      <aside className="dark-panel relative hidden overflow-hidden px-10 py-9 text-white lg:flex lg:flex-col lg:justify-between xl:px-14">
        <div className="dark-grid absolute inset-0" aria-hidden />

        <header className="relative flex items-center gap-3">
          <img src="/appLogo/app-logo.png" alt="" className="size-11 drop-shadow-[0_0_18px_rgba(59,130,246,0.45)]" />
          <span className="text-2xl font-bold tracking-tight">
            Biz<span className="text-brand-400">Flow</span>
          </span>
        </header>

        <div className="relative max-w-lg">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-slate-300 uppercase backdrop-blur">
            <span className="glow-dot size-1.5 rounded-full bg-emerald-400" aria-hidden />
            Security-first business platform
          </span>

          <h1 className="mt-6 text-4xl leading-[1.08] font-bold tracking-tight xl:text-[44px]">
            Run your business,
            <br />
            <span className="brand-text-gradient">not your spreadsheets.</span>
          </h1>

          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-slate-300/90">
            Customers, projects, tasks and invoicing in one encrypted workspace — built for teams
            that take access control seriously.
          </p>

          <ul className="mt-8 space-y-4">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="flex gap-3.5">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.06]">
                  <feature.icon className="size-4.5 text-brand-300" aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">{feature.title}</p>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-slate-400">{feature.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <footer className="relative flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="size-3.5" aria-hidden />
            TLS-encrypted transport
          </span>
          <span aria-hidden>·</span>
          <span>Multi-tenant isolation</span>
          <span aria-hidden>·</span>
          <span>Append-only audit logs</span>
        </footer>
      </aside>

      {/* ---------------------------------------------------------------- */}
      {/* Form panel                                                       */}
      {/* ---------------------------------------------------------------- */}
      <main className="flex min-h-screen flex-col bg-white">
        <div className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
          <img src="/appLogo/app-full-logo.png" alt="BizFlow" className="h-9 w-auto" />
          <Link
            to="/register"
            className="text-sm font-semibold text-brand-600 transition-colors hover:text-brand-700"
          >
            Create account
          </Link>
        </div>

        <div className="flex flex-1 items-center justify-center px-6 pb-14 sm:px-10">
          <div className="w-full max-w-[400px] animate-slide-up">
            <div className="mb-7 lg:hidden">
              <img src="/appLogo/app-logo.png" alt="" className="size-12" />
            </div>

            <h2 className="text-[26px] leading-tight font-bold tracking-tight text-slate-900">
              Welcome back
            </h2>
            <p className="mt-1.5 text-sm text-slate-500">
              Sign in to continue to your BizFlow workspace.
            </p>

            <div className="mt-5 space-y-3">
              {reasonMessage && (
                <Alert variant={reasonMessage.variant}>{reasonMessage.text}</Alert>
              )}
              {rootError && (
                <Alert variant="error" onDismiss={() => setError("root", { message: "" })}>
                  {rootError}
                </Alert>
              )}
            </div>

            <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-5 space-y-4">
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
              <div>
                <PasswordInput
                  {...register("password")}
                  label="Password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  icon={<Lock className="size-4" aria-hidden />}
                  error={errors.password?.message}
                />
                <div className="mt-2 flex justify-end">
                  <Link
                    to="/forgot-password"
                    className="text-sm font-semibold text-brand-600 transition-colors hover:text-brand-700"
                  >
                    Forgot password?
                  </Link>
                </div>
              </div>

              <Button
                type="submit"
                size="lg"
                className="w-full"
                loading={login.isPending}
                icon={<ArrowRight className="size-4" aria-hidden />}
                iconPosition="right"
              >
                Sign in
              </Button>
            </form>

            {showDemo && (
              <>
                <div className="relative my-6" aria-hidden>
                  <div className="absolute inset-0 flex items-center">
                    <div className="h-px w-full bg-slate-200" />
                  </div>
                  <div className="relative flex justify-center">
                    <span className="bg-white px-3 text-xs font-medium tracking-wide text-slate-400 uppercase">
                      or try it instantly
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <Button
                    variant="outline"
                    className="w-full"
                    loading={demoLogin.isPending}
                    icon={<Sparkles className="size-4 text-brand-500" aria-hidden />}
                    onClick={() => startDemo("demo_admin")}
                  >
                    Continue as Demo Admin
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full"
                    loading={demoLogin.isPending}
                    onClick={() => startDemo("demo_user")}
                  >
                    Continue as Demo User
                  </Button>
                  <p className="text-center text-xs text-slate-400">
                    {demoConfig.data?.slots_free === false
                      ? "All demo spots are taken right now — try again in a few minutes."
                      : `No signup needed · ${demoConfig.data?.ttl_minutes ?? 40}-minute sandbox`}
                  </p>
                </div>
              </>
            )}

            <p className="mt-8 text-center text-sm text-slate-500">
              New to BizFlow?{" "}
              <Link
                to="/register"
                className="font-semibold text-brand-600 transition-colors hover:text-brand-700"
              >
                Create an account
              </Link>
            </p>

            <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-slate-400">
              <ShieldCheck className="size-3.5" aria-hidden />
              Protected by enterprise-grade session security
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

export default LoginPage;
