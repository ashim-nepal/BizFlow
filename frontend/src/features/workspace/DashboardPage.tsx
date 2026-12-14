import {
  ArrowDownRight,
  CalendarClock,
  Clock,
  ListTodo,
  Users,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { PageLoading } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { useMe } from "@/features/auth/hooks";
import { CreateOrganization } from "@/features/workspace/CreateOrganization";
import { api, setOrganizationId } from "@/lib/api";
import { ApiError } from "@/lib/errors";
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
            {item.due_date && (
              <span>{new Date(`${item.due_date}T00:00:00`).toLocaleDateString()}</span>
            )}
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
  const queryClient = useQueryClient();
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
    setOrganizationId(organizationId);
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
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

export function DashboardPage() {
  const { data: me } = useMe();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["dashboard"],
    queryFn: async () => {
      const { data } = await api.get<DashboardSummary>("/dashboard", { silentError: true });
      return data;
    },
  });

  if (isLoading) return <PageLoading />;

  const code = error instanceof ApiError ? error.code : null;
  if (code && ORG_ERROR_CODES.has(code)) {
    const role = me?.user.platform_role;
    return (
      <NoWorkspaceState
        isSuperadmin={role === "superadmin"}
        canCreate={role === "superadmin" || role === "admin"}
      />
    );
  }

  if (isError || !data) {
    return (
      <Alert variant="error">Couldn't load the workspace dashboard. Refresh and try again.</Alert>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">
          {data.organization_name} dashboard
        </h2>
        <p className="text-sm text-slate-500">
          Workspace metrics, task health and recent activity.
        </p>
      </div>

      {/* Metric cards */}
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

      {/* Charts */}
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

      {/* Task lists */}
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

      {/* Recent activity */}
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

export default DashboardPage;
