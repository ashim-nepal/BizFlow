import {
  ArrowDownRight,
  ArrowRight,
  Building2,
  FolderKanban,
  Inbox,
  ListTodo,
  Receipt,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { AppShell } from "@/components/layout/AppShell";
import { useMe } from "@/features/auth/hooks";
import { useUnreadCount } from "@/features/notices/hooks";
import { CreateOrganization } from "@/features/workspace/CreateOrganization";
import { useMyDashboard } from "@/features/workspace/hooks";
import { useWorkspace } from "@/features/workspace/WorkspaceContext";
import { usePageTitle } from "@/lib/usePageTitle";

export function WorkspaceHome() {
  usePageTitle("Workspace — BizFlow");
  const { data } = useMe();
  const myDashboard = useMyDashboard();
  const unread = useUnreadCount();
  const { setSelectedOrganizationId } = useWorkspace();
  const navigate = useNavigate();
  const user = data?.user;
  const org = data?.active_organization;
  const memberships = data?.memberships ?? [];
  const isSuperadmin = user?.platform_role === "superadmin";
  const canCreateWorkspace =
    user?.platform_role === "superadmin" || user?.platform_role === "admin";

  const openDashboard = (organizationId: string) => {
    setSelectedOrganizationId(organizationId);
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
              Your BizFlow workspace is ready. Track your tasks, read letters and notices from
              your team, and follow project progress — your account, sessions and security
              settings are already live.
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
              <Link to="/tasks">
                <Button
                  variant="outline"
                  className="border-white/15 bg-white/5 text-white hover:border-white/30 hover:bg-white/10"
                  icon={<ListTodo className="size-4 text-brand-300" aria-hidden />}
                >
                  My tasks
                </Button>
              </Link>
              <Link to="/inbox">
                <Button
                  variant="outline"
                  className="border-white/15 bg-white/5 text-white hover:border-white/30 hover:bg-white/10"
                  icon={<Inbox className="size-4 text-brand-300" aria-hidden />}
                >
                  Inbox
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

      {myDashboard.data && (
        <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="At a glance">
          {[
            {
              label: "Open tasks",
              value: myDashboard.data.my_tasks_open,
              hint: "assigned to you",
              to: "/tasks",
              icon: ListTodo,
              tone: "bg-brand-50 text-brand-600",
            },
            {
              label: "Overdue",
              value: myDashboard.data.my_tasks_overdue,
              hint: "past due date",
              to: "/tasks",
              icon: ArrowDownRight,
              tone: "bg-rose-50 text-rose-600",
            },
            {
              label: "Unread notices",
              value: unread.data?.count ?? myDashboard.data.unread_notices,
              hint: "in your inbox",
              to: "/inbox",
              icon: Inbox,
              tone: "bg-violet-50 text-violet-600",
            },
            {
              label: "My projects",
              value: myDashboard.data.my_projects_count,
              hint: `of ${myDashboard.data.workspace_projects_total} in workspace`,
              to: "/projects",
              icon: FolderKanban,
              tone: "bg-cyan-50 text-cyan-600",
            },
          ].map((s) => (
            <Link key={s.label} to={s.to}>
              <Card className="h-full transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                      {s.label}
                    </p>
                    <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                      {s.value}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">{s.hint}</p>
                  </div>
                  <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${s.tone}`}>
                    <s.icon className="size-4" aria-hidden />
                  </span>
                </div>
              </Card>
            </Link>
          ))}
        </section>
      )}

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
          <CardTitle className="mt-4">Jump back in</CardTitle>
          <CardDescription>
            Pick up where you left off — your personal work lives in tasks, inbox and projects.
          </CardDescription>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/tasks">
              <Button variant="outline" size="sm" icon={<ListTodo className="size-3.5" aria-hidden />}>
                Tasks
              </Button>
            </Link>
            <Link to="/inbox">
              <Button variant="outline" size="sm" icon={<Inbox className="size-3.5" aria-hidden />}>
                Inbox
              </Button>
            </Link>
            <Link to="/projects">
              <Button variant="outline" size="sm" icon={<Building2 className="size-3.5" aria-hidden />}>
                Projects
              </Button>
            </Link>
            <Link to="/invoices">
              <Button variant="outline" size="sm" icon={<Receipt className="size-3.5" aria-hidden />}>
                Invoices
              </Button>
            </Link>
          </div>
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
