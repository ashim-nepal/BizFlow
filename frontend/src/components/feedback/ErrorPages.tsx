import { Compass, Home, Lock } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { usePageTitle } from "@/lib/usePageTitle";

export function NotFoundPage() {
  usePageTitle("Page not found — BizFlow");
  const navigate = useNavigate();

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center card-shadow animate-slide-up">
        <img src="/appLogo/app-logo.png" alt="" className="mx-auto size-14" />
        <p className="mt-4 text-sm font-bold tracking-widest text-brand-600 uppercase">404</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
          We couldn't find that page
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500">
          The link may be outdated, or the page has moved. Head back to your workspace to keep
          working.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Button variant="outline" onClick={() => navigate(-1)} icon={<Compass className="size-4" aria-hidden />}>
            Go back
          </Button>
          <Link to="/">
            <Button icon={<Home className="size-4" aria-hidden />}>Workspace</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

export function ForbiddenPage() {
  usePageTitle("Access denied — BizFlow");

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center card-shadow animate-slide-up">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-amber-50">
          <Lock className="size-6 text-amber-600" aria-hidden />
        </div>
        <p className="mt-4 text-sm font-bold tracking-widest text-amber-600 uppercase">403</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
          You don't have access here
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500">
          This area is restricted to platform superadmins. If you think you need access, ask a
          superadmin to update your role.
        </p>
        <Link to="/" className="mt-6 inline-block">
          <Button>Back to workspace</Button>
        </Link>
      </div>
    </div>
  );
}
