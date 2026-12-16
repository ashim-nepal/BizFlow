import { Hourglass, Rocket } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { useDemoLogin, useLogout } from "@/features/auth/hooks";
import { errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";
import { useToast } from "@/components/ui/toast-context";

/** Friendly demo-expired screen with a restart CTA (T-331). */
export function DemoEndedPage() {
  usePageTitle("Demo ended — BizFlow");
  const navigate = useNavigate();
  const toast = useToast();
  const logout = useLogout();
  const demoLogin = useDemoLogin();

  const restart = async (type: "demo_admin" | "demo_user") => {
    try {
      // Clear the expired demo session first so the new one isn't rejected.
      await logout.mutateAsync().catch(() => undefined);
      await demoLogin.mutateAsync(type);
      navigate("/", { replace: true });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <main className="dark-panel flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl bg-white/95 p-8 text-center shadow-2xl">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-amber-100 text-amber-600" aria-hidden>
          <Hourglass className="size-7" />
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">Your demo ended</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500">
          Demo workspaces are temporary by design — just a sandbox to explore BizFlow. Your
          browser demo data has been wiped, and nothing was ever saved to the server.
        </p>
        <div className="mt-6 space-y-2.5">
          <Button
            size="lg"
            className="w-full"
            loading={demoLogin.isPending}
            onClick={() => void restart("demo_admin")}
            icon={<Rocket className="size-4" aria-hidden />}
          >
            Start a new Demo Admin session
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="w-full"
            loading={demoLogin.isPending}
            onClick={() => void restart("demo_user")}
          >
            Start a new Demo User session
          </Button>
          <Button
            variant="ghost"
            size="lg"
            className="w-full"
            onClick={() => {
              void logout.mutateAsync().catch(() => undefined).finally(() => navigate("/login", { replace: true }));
            }}
          >
            Sign in with a real account
          </Button>
        </div>
        <p className="mt-5 text-xs text-slate-400">
          Want your own workspace? <a href="/register" className="font-semibold text-brand-600 hover:text-brand-700">Create a free account</a>
        </p>
      </div>
    </main>
  );
}
