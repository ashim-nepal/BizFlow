import { ArrowRight, Building2, ShieldCheck, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { AppShell } from "@/components/layout/AppShell";
import { useMe } from "@/features/auth/hooks";
import { usePageTitle } from "@/lib/usePageTitle";

export function WorkspaceHome() {
  usePageTitle("Workspace — BizFlow");
  const { data } = useMe();
  const user = data?.user;
  const org = data?.active_organization;
  const isSuperadmin = user?.platform_role === "superadmin";

  return (
    <AppShell title="Workspace" subtitle={org?.organization_name ?? "No workspace yet"}>
      <section className="relative overflow-hidden rounded-2xl bg-ink-950 px-6 py-8 text-white sm:px-10 sm:py-10">
        <div className="dark-grid absolute inset-0" aria-hidden />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Badge variant="brand" className="border-white/10 bg-white/10 text-brand-200 ring-white/20">
              {org?.organization_name ?? "Personal workspace"}
            </Badge>
            <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
              Welcome back, {user?.full_name.split(" ")[0] ?? "there"}.
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-300">
              Your BizFlow workspace is ready. The CRM, project and invoicing modules are coming
              online next — your account, sessions and security settings are already live.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              {isSuperadmin && (
                <Link to="/admin">
                  <Button
                    icon={<ShieldCheck className="size-4" aria-hidden />}
                    iconPosition="right"
                  >
                    Superadmin console
                  </Button>
                </Link>
              )}
              <Button
                variant="outline"
                className="border-white/15 bg-white/5 text-white hover:border-white/30 hover:bg-white/10"
                icon={<Sparkles className="size-4 text-brand-300" aria-hidden />}
                disabled
              >
                Dashboard coming soon
              </Button>
            </div>
          </div>
          <img
            src="/appLogo/app-logo.png"
            alt=""
            className="hidden size-28 opacity-90 drop-shadow-[0_0_30px_rgba(59,130,246,0.5)] sm:block"
          />
        </div>
      </section>

      <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <div className="flex size-10 items-center justify-center rounded-lg bg-brand-50">
            <Building2 className="size-5 text-brand-600" aria-hidden />
          </div>
          <CardTitle className="mt-4">{org?.organization_name ?? "Your workspace"}</CardTitle>
          <CardDescription>
            {org
              ? `Role: ${org.role} · slug: ${org.organization_slug}`
              : "Create or join an organization to start collaborating."}
          </CardDescription>
        </Card>
        <Card>
          <div className="flex size-10 items-center justify-center rounded-lg bg-emerald-50">
            <ShieldCheck className="size-5 text-emerald-600" aria-hidden />
          </div>
          <CardTitle className="mt-4">Account protected</CardTitle>
          <CardDescription>
            Argon2id password hashing, HttpOnly session cookies and CSRF-protected requests are
            active on your account.
          </CardDescription>
        </Card>
        <Card>
          <div className="flex size-10 items-center justify-center rounded-lg bg-violet-50">
            <ArrowRight className="size-5 text-violet-600" aria-hidden />
          </div>
          <CardTitle className="mt-4">What's next</CardTitle>
          <CardDescription>
            Customers, projects, tasks, invoices and activity feeds land with the next build
            phases.
          </CardDescription>
        </Card>
      </section>
    </AppShell>
  );
}

export default WorkspaceHome;
