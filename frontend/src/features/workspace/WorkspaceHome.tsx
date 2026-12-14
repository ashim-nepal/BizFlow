import { ArrowRight, Building2, ShieldCheck, Sparkles } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { AppShell } from "@/components/layout/AppShell";
import { useMe } from "@/features/auth/hooks";
import { CreateOrganization } from "@/features/workspace/CreateOrganization";
import { setOrganizationId } from "@/lib/api";
import { usePageTitle } from "@/lib/usePageTitle";

export function WorkspaceHome() {
  usePageTitle("Workspace — BizFlow");
  const { data } = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = data?.user;
  const org = data?.active_organization;
  const memberships = data?.memberships ?? [];
  const isSuperadmin = user?.platform_role === "superadmin";
  const canCreateWorkspace =
    user?.platform_role === "superadmin" || user?.platform_role === "admin";

  const openDashboard = (organizationId: string) => {
    setOrganizationId(organizationId);
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    navigate("/dashboard");
  };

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
              {(isSuperadmin || user?.platform_role === "admin") && (
                <Link to="/admin">
                  <Button
                    icon={<ShieldCheck className="size-4" aria-hidden />}
                    iconPosition="right"
                  >
                    {isSuperadmin ? "Superadmin console" : "Admin portal"}
                  </Button>
                </Link>
              )}
              <Link to="/dashboard">
                <Button
                  variant="outline"
                  className="border-white/15 bg-white/5 text-white hover:border-white/30 hover:bg-white/10"
                  icon={<Sparkles className="size-4 text-brand-300" aria-hidden />}
                >
                  Dashboard
                </Button>
              </Link>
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
          <CardTitle className="mt-4">Your workspaces</CardTitle>
          <CardDescription>
            {memberships.length > 0
              ? "Switch anytime from the top bar, or open one directly."
              : canCreateWorkspace
                ? "You have no workspace yet — create your first one below."
                : "You are not in a workspace yet. Ask a platform admin or superadmin to add you to one."}
          </CardDescription>
          {memberships.length > 0 && (
            <ul className="mt-4 space-y-2">
              {memberships.map((membership) => (
                <li
                  key={membership.organization_id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-800">
                      {membership.organization_name}
                    </span>
                    <span className="block text-xs text-slate-400">
                      {membership.organization_slug}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <Badge variant={membership.role === "owner" ? "brand" : "neutral"}>
                      {membership.role}
                    </Badge>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openDashboard(membership.organization_id)}
                    >
                      Open
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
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

      {canCreateWorkspace && (
        <section className="mt-6 max-w-xl">
          <CreateOrganization onCreated={() => navigate("/dashboard")} />
        </section>
      )}
    </AppShell>
  );
}

export default WorkspaceHome;
