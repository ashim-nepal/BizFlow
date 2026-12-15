import { useState } from "react";
import {
  ArrowDownRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Inbox,
  ListTodo,
  NotebookPen,
  Users,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AppShell, PageLoading } from "@/components/layout/AppShell";
import { DueDateText } from "@/components/ui/DueDate";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { useMe } from "@/features/auth/hooks";
import { CreateOrganization } from "@/features/workspace/CreateOrganization";
import { useMyDashboard } from "@/features/workspace/hooks";
import { useActiveOrganizationId, useWorkspace } from "@/features/workspace/WorkspaceContext";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";
import type { DashboardSummary } from "@/lib/types";

const STATUS_COLORS: Record<string, string> = {
  planned: "#2563eb",
  in_progress: "#22d3ee",
  "in-progress": "#22d3ee",
  on_hold: "#f59e0b",
  completed: "#10b981",
  done: "#10b981",
  todo: "#94a3b8",
  review: "#6366f1",
  cancelled: "#f43f5e",
};

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number | null;
  hint: string;
  icon: typeof Users;
  tone: string;
}) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
            {label}
          </p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {value ?? "—"}
          </p>
          <p className="mt-1 text-xs text-slate-400">{hint}</p>
        </div>
        <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${tone}`}>
          <Icon className="size-4" aria-hidden />
        </span>
      </div>
    </Card>
  );
}

function relativeTime(value: string): string {
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(value).toLocaleDateString();
}

function TaskList({ items }: { items: { id: string; title: string; status: string; due_date: string | null }[] }) {
  if (items.length === 0) {
    return <p className="py-6 text-center text-sm text-slate-400">Nothing here.</p>;
  }
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li
          key={item.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2"
        >
          <span className="min-w-0 text-sm text-slate-800">{item.title}</span>
          <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
            {item.due_date && <DueDateText date={item.due_date} status={item.status} />}
            <Badge variant={item.status === "done" ? "success" : "neutral"}>{item.status}</Badge>
          </span>
        </li>
      ))}
    </ul>
  );
}

const ORG_ERROR_CODES = new Set(["ORG_REQUIRED", "NOT_A_MEMBER", "ORG_INVALID"]);

interface AdminOrgPickItem {
  id: string;
  name: string;
  slug: string;
}

/** Shown when the caller has no resolvable workspace (T-240/T-241 states). */
function NoWorkspaceState({ isSuperadmin, canCreate }: { isSuperadmin: boolean; canCreate: boolean }) {
  const { setSelectedOrganizationId } = useWorkspace();
  const { data: orgs } = useQuery({
    queryKey: ["admin", "organizations", "picker"],
    queryFn: async () => {
      const { data } = await api.get<{ items: AdminOrgPickItem[] }>("/admin/organizations", {
        params: { page_size: 100 },
        silentError: true,
      });
      return data.items;
    },
    enabled: isSuperadmin,
    retry: false,
  });

  const pick = (organizationId: string) => {
    // Org-scoped query keys pick up the new workspace automatically.
    setSelectedOrganizationId(organizationId);
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Card>
        <CardTitle>No workspace selected</CardTitle>
        <CardDescription>
          {isSuperadmin
            ? "Pick a workspace to open its dashboard, or create a new one below."
            : canCreate
              ? "Create a workspace to get started — you will be its owner."
              : "You are not a member of any workspace yet. Ask a platform admin or superadmin to add you to one, then refresh."}
        </CardDescription>
        {isSuperadmin && orgs && orgs.length > 0 && (
          <ul className="mt-4 space-y-2">
            {orgs.map((org) => (
              <li key={org.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-slate-800">{org.name}</span>
                  <span className="block text-xs text-slate-400">{org.slug}</span>
                </span>
                <Button variant="outline" size="sm" onClick={() => pick(org.id)}>
                  Open
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4">
          <Link to="/" className="text-sm font-medium text-brand-600 hover:text-brand-700">
            Back to workspace home
          </Link>
        </div>
      </Card>
      {canCreate && <CreateOrganization />}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* My work (personal) tab                                                      */
/* -------------------------------------------------------------------------- */

function MyWorkTab() {
  const { data, isLoading, isError } = useMyDashboard();

  if (isLoading) return <PageLoading />;
  if (isError || !data) {
    return (
      <Alert variant="error">Couldn't load your personal dashboard. Refresh and try again.</Alert>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Open tasks"
          value={data.my_tasks_open}
          hint="assigned to you"
          icon={ListTodo}
          tone="bg-brand-50 text-brand-600"
        />
        <StatCard
          label="Completed"
          value={data.my_tasks_done}
          hint="all time"
          icon={CheckCircle2}
          tone="bg-emerald-50 text-emerald-600"
        />
        <StatCard
          label="Overdue"
          value={data.my_tasks_overdue}
          hint="past due date"
          icon={ArrowDownRight}
          tone="bg-rose-50 text-rose-600"
        />
        <StatCard
          label="Due soon"
          value={data.my_tasks_due_soon}
          hint="next 7 days"
          icon={Clock}
          tone="bg-amber-50 text-amber-600"
        />
        <StatCard
          label="Unread notices"
          value={data.unread_notices}
          hint="in your inbox"
          icon={Inbox}
          tone="bg-violet-50 text-violet-600"
        />
        <StatCard
          label="My projects"
          value={data.my_projects_count}
          hint={`of ${data.workspace_projects_total} in workspace`}
          icon={CalendarClock}
          tone="bg-cyan-50 text-cyan-600"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>My tasks by status</CardTitle>
          <CardDescription>Where your {data.my_tasks_total} tasks stand.</CardDescription>
          <div className="mt-4 h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.my_task_status_distribution}>
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="value">
                  {data.my_task_status_distribution.map((entry) => (
                    <Cell key={entry.label} fill={STATUS_COLORS[entry.label] ?? "#94a3b8"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Recent notices</CardTitle>
              <CardDescription>Latest letters and notices for you.</CardDescription>
            </div>
            <Link to="/inbox">
              <Button variant="outline" size="sm" icon={<Inbox className="size-3.5" aria-hidden />}>
                Inbox
              </Button>
            </Link>
          </div>
          {data.recent_notices.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">No notices yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {data.recent_notices.map((notice) => (
                <li
                  key={notice.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-sm"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {!notice.read_at && (
                      <span className="size-2 shrink-0 rounded-full bg-brand-500" aria-hidden />
                    )}
                    <span className={`truncate ${notice.read_at ? "text-slate-600" : "font-semibold text-slate-900"}`}>
                      {notice.title}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-slate-400">
                    {relativeTime(notice.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Due soon</CardTitle>
          <CardDescription>Your tasks due in the next 7 days.</CardDescription>
          <div className="mt-3">
            <TaskList items={data.due_soon_tasks} />
          </div>
        </Card>
        <Card>
          <CardTitle>Overdue</CardTitle>
          <CardDescription>Your tasks past due.</CardDescription>
          <div className="mt-3">
            <TaskList items={data.overdue_tasks} />
          </div>
        </Card>
      </div>

      <Card>
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle>Recent notes</CardTitle>
            <CardDescription>Notes you and your team left on tasks and projects.</CardDescription>
          </div>
          <NotebookPen className="size-4 text-slate-300" aria-hidden />
        </div>
        {data.recent_notes.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">No notes yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {data.recent_notes.map((note) => (
              <li key={note.id} className="rounded-lg border border-slate-100 px-3 py-2">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span className="font-medium text-slate-600">{note.author_name ?? "Unknown"}</span>
                  <span>{relativeTime(note.created_at)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-slate-700">{note.body}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="flex flex-wrap gap-3">
        <Link to="/tasks">
          <Button icon={<ListTodo className="size-4" aria-hidden />}>Open tasks</Button>
        </Link>
        <Link to="/inbox">
          <Button variant="outline" icon={<Inbox className="size-4" aria-hidden />}>
            Open inbox
          </Button>
        </Link>
        <Link to="/projects">
          <Button variant="outline" icon={<CalendarClock className="size-4" aria-hidden />}>
            Open projects
          </Button>
        </Link>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Workspace (org) tab                                                         */
/* -------------------------------------------------------------------------- */

function WorkspaceTab({ data }: { data: DashboardSummary }) {
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Projects"
          value={data.projects_total}
          hint="active projects"
          icon={CalendarClock}
          tone="bg-brand-50 text-brand-600"
        />
        <StatCard
          label="Open tasks"
          value={data.tasks_open}
          hint="not done/cancelled"
          icon={ListTodo}
          tone="bg-indigo-50 text-indigo-600"
        />
        <StatCard
          label="Overdue tasks"
          value={data.tasks_overdue}
          hint="past due date"
          icon={ArrowDownRight}
          tone="bg-rose-50 text-rose-600"
        />
        <StatCard
          label="Due soon"
          value={data.tasks_due_soon}
          hint="next 7 days"
          icon={Clock}
          tone="bg-amber-50 text-amber-600"
        />
        <StatCard
          label="Customers"
          value={data.customers_total}
          hint="active customers"
          icon={Users}
          tone="bg-emerald-50 text-emerald-600"
        />
        <StatCard
          label="Pending invoices"
          value={data.invoices_pending}
          hint="draft/sent"
          icon={CalendarClock}
          tone="bg-cyan-50 text-cyan-600"
        />
        <StatCard
          label="Overdue invoices"
          value={data.invoices_overdue}
          hint="status overdue"
          icon={ArrowDownRight}
          tone="bg-rose-50 text-rose-600"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Projects by status</CardTitle>
          <CardDescription>Distribution of active projects.</CardDescription>
          <div className="mt-4 h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.project_status_distribution}>
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="value">
                  {data.project_status_distribution.map((entry) => (
                    <Cell key={entry.label} fill={STATUS_COLORS[entry.label] ?? "#94a3b8"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardTitle>Tasks by status</CardTitle>
          <CardDescription>Open tasks grouped by status.</CardDescription>
          <div className="mt-4 h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.task_status_distribution}>
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="value">
                  {data.task_status_distribution.map((entry) => (
                    <Cell key={entry.label} fill={STATUS_COLORS[entry.label] ?? "#94a3b8"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Due soon</CardTitle>
          <CardDescription>Tasks due in the next 7 days.</CardDescription>
          <div className="mt-3">
            <TaskList items={data.due_soon_tasks} />
          </div>
        </Card>
        <Card>
          <CardTitle>Overdue</CardTitle>
          <CardDescription>Tasks past due.</CardDescription>
          <div className="mt-3">
            <TaskList items={data.overdue_tasks} />
          </div>
        </Card>
      </div>

      <Card>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>Latest audit events in this workspace.</CardDescription>
        {data.recent_activity.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">No activity yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {data.recent_activity.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="min-w-0 text-slate-800">{item.action.replace(/_/g, " ")}</span>
                <span className="shrink-0 text-xs text-slate-400">{relativeTime(item.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

export function DashboardPage() {
  usePageTitle("Dashboard — BizFlow");
  const { data: me } = useMe();
  const orgId = useActiveOrganizationId();
  const [tab, setTab] = useState<"mine" | "workspace">("mine");
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["dashboard", orgId ?? ""],
    queryFn: async () => {
      const { data } = await api.get<DashboardSummary>("/dashboard", { silentError: true });
      return data;
    },
    enabled: Boolean(orgId),
  });

  const role = me?.user.platform_role;
  const noWorkspace = (
    <AppShell title="Dashboard">
      <NoWorkspaceState
        isSuperadmin={role === "superadmin"}
        canCreate={role === "superadmin" || role === "admin"}
      />
    </AppShell>
  );

  if (!orgId) {
    return me ? (
      noWorkspace
    ) : (
      <AppShell title="Dashboard">
        <PageLoading />
      </AppShell>
    );
  }

  const code = error instanceof ApiError ? error.code : null;
  if (code && ORG_ERROR_CODES.has(code)) return noWorkspace;

  if (isLoading) {
    return (
      <AppShell title="Dashboard">
        <PageLoading />
      </AppShell>
    );
  }
  if (isError || !data) {
    return (
      <AppShell title="Dashboard">
        <Alert variant="error">Couldn't load the workspace dashboard. Refresh and try again.</Alert>
      </AppShell>
    );
  }

  return (
    <AppShell title="Dashboard">
      <div className="space-y-5">
        <section className="relative overflow-hidden rounded-2xl bg-ink-950 px-6 py-6 text-white sm:px-8">
          <div className="dark-grid absolute inset-0" aria-hidden />
          <div className="relative flex flex-wrap items-end justify-between gap-4">
            <div>
              <Badge variant="brand" className="border-white/10 bg-white/10 text-brand-200 ring-white/20">
                {data.organization_name}
              </Badge>
              <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
                {tab === "mine" ? "Your work, at a glance" : "Workspace overview"}
              </h2>
              <p className="mt-1 max-w-xl text-sm text-slate-300">
                {tab === "mine"
                  ? "Your tasks, notices and recent notes in this workspace."
                  : "Workspace metrics, task health and recent activity."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/tasks">
                <Button icon={<ListTodo className="size-4" aria-hidden />}>Open tasks</Button>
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
        </section>

        <div className="flex justify-end">
          <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1 card-shadow">
            {(
              [
                { id: "mine", label: "My work" },
                { id: "workspace", label: "Workspace" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                aria-current={tab === item.id ? "page" : undefined}
                className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                  tab === item.id
                    ? "bg-ink-900 text-white shadow-md"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {tab === "mine" ? <MyWorkTab /> : <WorkspaceTab data={data} />}
      </div>
    </AppShell>
  );
}

export default DashboardPage;
