import {
  ArrowDownRight,
  CalendarClock,
  Clock,
  FileWarning,
  ListTodo,
  ReceiptText,
  RotateCw,
  Users,
} from "lucide-react";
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

import { PageLoading } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { DueDateText } from "@/components/ui/DueDate";
import { Select } from "@/components/ui/Select";
import { useMe } from "@/features/auth/hooks";
import { CreateOrganization } from "@/features/workspace/CreateOrganization";
import { useActiveOrganizationId, useWorkspace } from "@/features/workspace/WorkspaceContext";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/errors";
import type { DashboardSummary } from "@/lib/types";

const STATUS_COLORS: Record<string, string> = {
  planned: "#2563eb",
  in_progress: "#22d3ee",
  on_hold: "#f59e0b",
  completed: "#10b981",
  done: "#10b981",
  todo: "#94a3b8",
  review: "#6366f1",
  cancelled: "#f43f5e",
};

const ORG_ERROR_CODES = new Set(["ORG_REQUIRED", "NOT_A_MEMBER", "ORG_INVALID"]);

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

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  hint: string;
  icon: typeof Users;
  tone: string;
}) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {value}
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

function DistributionChart({
  title,
  description,
  data,
}: {
  title: string;
  description: string;
  data: { label: string; value: number }[];
}) {
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <CardDescription>{description}</CardDescription>
      {data.length === 0 ? (
        <p className="flex h-[220px] items-center justify-center text-sm text-slate-400">
          No records yet.
        </p>
      ) : (
        <div className="mt-4 h-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                {data.map((entry) => (
                  <Cell key={entry.label} fill={STATUS_COLORS[entry.label] ?? "#94a3b8"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

interface TaskRow {
  id: string;
  title: string;
  status: string;
  due_date: string | null;
}

function TaskListCard({
  title,
  description,
  items,
  emptyText,
}: {
  title: string;
  description: string;
  items: TaskRow[];
  emptyText: string;
}) {
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <CardDescription>{description}</CardDescription>
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-400">{emptyText}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2"
            >
              <span className="min-w-0 text-sm text-slate-800">{item.title}</span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                {item.due_date && <DueDateText date={item.due_date} status={item.status} />}
                <Badge variant="neutral">{item.status}</Badge>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/**
 * Workspace dashboard (T-275/T-337, T-355): graphical dashboard for the
 * selected workspace. Platform admins follow the shared workspace selection
 * (AppShell switcher / context); superadmins may pin any workspace via
 * `fixedOrganizationId` (OverviewTab scope picker). The query is keyed by
 * workspace so switching swaps data cleanly, and Refresh refetches on demand.
 */
export function OrgOverviewTab({ fixedOrganizationId }: { fixedOrganizationId?: string } = {}) {
  const { data: me } = useMe();
  const { setSelectedOrganizationId } = useWorkspace();
  const contextOrgId = useActiveOrganizationId();
  const memberships = me?.memberships ?? [];

  const selectedId =
    fixedOrganizationId ?? contextOrgId ?? memberships[0]?.organization_id ?? null;

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ["dashboard", selectedId ?? ""],
    queryFn: async () => {
      const { data } = await api.get<DashboardSummary>("/dashboard", { silentError: true });
      return data;
    },
    enabled: Boolean(selectedId),
    retry: false,
  });

  const switchWorkspace = (organizationId: string) => {
    setSelectedOrganizationId(organizationId);
  };

  if (!me) return <PageLoading />;

  if (!fixedOrganizationId && memberships.length === 0) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <Card>
          <CardTitle>No workspace yet</CardTitle>
          <CardDescription>
            You are not a member of any workspace. Create one below — you will be its owner — or
            ask a superadmin to add you to an existing workspace.
          </CardDescription>
        </Card>
        <CreateOrganization />
      </div>
    );
  }

  if (isLoading) return <PageLoading />;

  const code = error instanceof ApiError ? error.code : null;
  if (isError || !data) {
    if (code && ORG_ERROR_CODES.has(code)) {
      return (
        <Alert variant="error">
          The selected workspace is unavailable. Pick another workspace above, or refresh the page.
        </Alert>
      );
    }
    return <Alert variant="error">Couldn't load this workspace's dashboard. Refresh and try again.</Alert>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">
            {data.organization_name}
          </h2>
          <p className="text-sm text-slate-500">
            Workspace dashboard · updated {relativeTime(data.generated_at)}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {!fixedOrganizationId && memberships.length > 1 && (
            <Select
              label="Workspace"
              value={selectedId ?? data.organization_id}
              onChange={(event) => switchWorkspace(event.target.value)}
              containerClassName="w-64"
            >
              {memberships.map((membership) => (
                <option key={membership.organization_id} value={membership.organization_id}>
                  {membership.organization_name}
                </option>
              ))}
            </Select>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            loading={isFetching}
            icon={<RotateCw className="size-3.5" aria-hidden />}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Projects" value={data.projects_total} hint="active projects" icon={CalendarClock} tone="bg-brand-50 text-brand-600" />
        <StatCard label="Open tasks" value={data.tasks_open} hint="not done/cancelled" icon={ListTodo} tone="bg-indigo-50 text-indigo-600" />
        <StatCard label="Overdue tasks" value={data.tasks_overdue} hint="past due date" icon={ArrowDownRight} tone="bg-rose-50 text-rose-600" />
        <StatCard label="Due soon" value={data.tasks_due_soon} hint="next 7 days" icon={Clock} tone="bg-amber-50 text-amber-600" />
        <StatCard label="Customers" value={data.customers_total} hint="active customers" icon={Users} tone="bg-emerald-50 text-emerald-600" />
        <StatCard label="Pending invoices" value={data.invoices_pending} hint="draft/sent" icon={ReceiptText} tone="bg-cyan-50 text-cyan-600" />
        <StatCard label="Overdue invoices" value={data.invoices_overdue} hint="status overdue" icon={FileWarning} tone="bg-rose-50 text-rose-600" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <DistributionChart
          title="Projects by status"
          description="Distribution of active projects."
          data={data.project_status_distribution}
        />
        <DistributionChart
          title="Tasks by status"
          description="Open tasks grouped by status."
          data={data.task_status_distribution}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <TaskListCard
          title="Due soon"
          description="Tasks due in the next 7 days."
          items={data.due_soon_tasks}
          emptyText="Nothing due soon."
        />
        <TaskListCard
          title="Overdue"
          description="Tasks past due."
          items={data.overdue_tasks}
          emptyText="Nothing overdue."
        />
      </div>

      <Card>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>Latest events in this workspace.</CardDescription>
        {data.recent_activity.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">No activity yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {data.recent_activity.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="min-w-0 text-slate-800">
                  {item.action.replace(/_/g, " ")}
                  {item.actor_email && (
                    <span className="text-slate-400"> · {item.actor_email}</span>
                  )}
                </span>
                <span className="shrink-0 text-xs text-slate-400">
                  {relativeTime(item.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default OrgOverviewTab;
