import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  Clock,
  Download,
  KeyRound,
  Minus,
  RotateCw,
  Server,
  ShieldCheck,
  Sparkles,
  Terminal,
  TrendingUp,
  UserPlus,
  Users,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { PageLoading } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ExportMenu } from "@/features/admin/ExportMenu";
import { useAdminAnalytics } from "@/features/admin/hooks";
import { cn } from "@/lib/cn";
import type { AdminBreakdownItem, AdminKpi } from "@/lib/types";

const PERIODS = [7, 30, 90] as const;
type Period = (typeof PERIODS)[number];

/* -------------------------------------------------------------------------- */
/* Chart palette                                                               */
/* -------------------------------------------------------------------------- */

const PALETTE = {
  brand: "#2563eb",
  cyan: "#22d3ee",
  indigo: "#6366f1",
  emerald: "#10b981",
  amber: "#f59e0b",
  rose: "#f43f5e",
  violet: "#8b5cf6",
  slate: "#94a3b8",
};

const ROLE_COLORS: Record<string, string> = {
  superadmin: PALETTE.violet,
  admin: PALETTE.indigo,
  user: PALETTE.brand,
};

const SERIES_COLORS = [PALETTE.brand, PALETTE.cyan, PALETTE.indigo, PALETTE.emerald];

/* -------------------------------------------------------------------------- */
/* KPI cards                                                                   */
/* -------------------------------------------------------------------------- */

const KPI_ICONS: Record<string, { icon: typeof Users; tone: string }> = {
  users_total: { icon: Users, tone: "bg-brand-50 text-brand-600" },
  new_users: { icon: UserPlus, tone: "bg-emerald-50 text-emerald-600" },
  orgs_total: { icon: Building2, tone: "bg-cyan-50 text-cyan-600" },
  new_orgs: { icon: Building2, tone: "bg-teal-50 text-teal-600" },
  sessions_active: { icon: Server, tone: "bg-indigo-50 text-indigo-600" },
  new_sessions: { icon: KeyRound, tone: "bg-blue-50 text-blue-600" },
  demos_active: { icon: Sparkles, tone: "bg-amber-50 text-amber-600" },
  audit_events: { icon: Terminal, tone: "bg-violet-50 text-violet-600" },
  admins_total: { icon: ShieldCheck, tone: "bg-purple-50 text-purple-600" },
};

function DeltaPill({ delta }: { delta: number | null }) {
  if (delta === null) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
        <Minus className="size-3" aria-hidden />
        —
      </span>
    );
  }
  const up = delta > 0;
  const flat = delta === 0;
  const tone = flat
    ? "bg-slate-100 text-slate-500"
    : up
      ? "bg-emerald-50 text-emerald-700"
      : "bg-rose-50 text-rose-700";
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}
      title={`vs previous period: ${delta > 0 ? "+" : ""}${delta}%`}
    >
      <Icon className="size-3" aria-hidden />
      {flat ? "0%" : `${Math.abs(delta)}%`}
    </span>
  );
}

function KpiCard({ kpi }: { kpi: AdminKpi }) {
  const meta = KPI_ICONS[kpi.key] ?? KPI_ICONS.users_total;
  const Icon = meta.icon;
  return (
    <Card className="group relative overflow-hidden transition-all hover:-translate-y-0.5 hover:shadow-lg">
      <div
        className="absolute inset-x-0 top-0 h-0.5 origin-left scale-x-0 bg-gradient-to-r from-brand-500 to-cyan-400 transition-transform duration-300 group-hover:scale-x-100"
        aria-hidden
      />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold tracking-wide text-slate-500 uppercase">
            {kpi.label}
          </p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {kpi.value.toLocaleString()}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <DeltaPill delta={kpi.delta_pct} />
            {kpi.hint && (
              <span className="truncate text-[11px] text-slate-400">{kpi.hint}</span>
            )}
          </div>
        </div>
        <span
          className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${meta.tone}`}
        >
          <Icon className="size-4.5" aria-hidden />
        </span>
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Chart primitives                                                            */
/* -------------------------------------------------------------------------- */

interface ChartPoint {
  label: string;
  [key: string]: string | number;
}

function ChartCard({
  title,
  description,
  children,
  action,
  className,
}: {
  title: string;
  description: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("flex min-h-[340px] flex-col", className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold tracking-tight text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">{description}</p>
        </div>
        {action}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </Card>
  );
}

function chartTooltipStyle(): React.CSSProperties {
  return {
    borderRadius: 12,
    border: "1px solid #e2e8f0",
    boxShadow: "0 8px 24px -8px rgba(15,23,42,0.18)",
    fontSize: 12,
    color: "#0f172a",
    padding: "8px 10px",
  };
}

function formatDay(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/* -------------------------------------------------------------------------- */
/* Breakdown list (horizontal bars)                                            */
/* -------------------------------------------------------------------------- */

function BreakdownBars({
  items,
  color = PALETTE.brand,
}: {
  items: AdminBreakdownItem[];
  color?: string;
}) {
  if (items.length === 0) {
    return <p className="py-8 text-center text-sm text-slate-400">No data yet.</p>;
  }
  const max = Math.max(...items.map((item) => item.value), 1);
  return (
    <ul className="space-y-3.5">
      {items.map((item) => (
        <li key={item.label}>
          <div className="mb-1 flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium text-slate-700">{item.label}</span>
            <span className="shrink-0 font-semibold text-slate-900 tabular-nums">
              {item.value.toLocaleString()}
              <span className="ml-1.5 font-normal text-slate-400">{item.pct}%</span>
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${Math.max((item.value / max) * 100, 2)}%`,
                background: `linear-gradient(90deg, ${color}, ${color}99)`,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* -------------------------------------------------------------------------- */
/* Demo capacity gauge                                                         */
/* -------------------------------------------------------------------------- */

function DemoCapacity({ demo }: { demo: AdminBreakdownItem | null }) {
  if (!demo) return null;
  const pct = Math.min(Math.max(demo.pct, 0), 100);
  const tone = pct >= 90 ? PALETTE.rose : pct >= 70 ? PALETTE.amber : PALETTE.emerald;
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
            <Sparkles className="size-4" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-semibold text-slate-900">Demo capacity</p>
            <p className="text-xs text-slate-500">{demo.value} slot(s) in use</p>
          </div>
        </div>
        <span className="text-2xl font-bold tabular-nums" style={{ color: tone }}>
          {pct}%
        </span>
      </div>
      <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{ width: `${pct}%`, background: tone }}
        />
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Activity feed                                                               */
/* -------------------------------------------------------------------------- */

interface ActivityRow {
  id: string;
  action: string;
  actor_email: string | null;
  actor_name: string | null;
  target_type: string | null;
  created_at: string;
  summary: string | null;
}

function actionTone(action: string): "brand" | "success" | "warning" | "danger" | "neutral" {
  if (action.includes("DELETED") || action.includes("REVOKED")) return "danger";
  if (action.includes("CREATED") || action.includes("EXPORTED")) return "success";
  if (action.includes("UPDATED") || action.includes("CHANGED")) return "brand";
  return "neutral";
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

function ActivityFeed({ items }: { items: ActivityRow[] }) {
  if (items.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-slate-400">No activity recorded yet.</p>
    );
  }
  return (
    <ol className="relative space-y-4 before:absolute before:top-1.5 before:bottom-1.5 before:left-[7px] before:w-px before:bg-slate-200">
      {items.map((item) => (
        <li key={item.id} className="relative pl-7">
          <span
            className="absolute top-1.5 left-0 size-3.5 rounded-full border-2 border-white bg-brand-500 ring-1 ring-brand-200"
            aria-hidden
          />
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={actionTone(item.action)}>
              {item.action.replace(/^ADMIN_|^SUPERADMIN_/, "").replaceAll("_", " ")}
            </Badge>
            <span className="text-xs text-slate-400">{relativeTime(item.created_at)}</span>
          </div>
          <p className="mt-1 text-sm text-slate-700">
            <span className="font-medium text-slate-900">
              {item.actor_name ?? item.actor_email ?? "system"}
            </span>
            {item.target_type && (
              <span className="text-slate-500"> → {item.target_type}</span>
            )}
          </p>
          {item.summary && (
            <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
              {item.summary}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

/* -------------------------------------------------------------------------- */
/* Overview tab                                                                */
/* -------------------------------------------------------------------------- */

export function OverviewTab() {
  const [days, setDays] = useState<Period>(30);
  const queryClient = useQueryClient();
  const analytics = useAdminAnalytics(days);

  const refreshPlatform = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin"] });
    void analytics.refetch();
  };

  if (analytics.isLoading) return <PageLoading />;
  if (analytics.isError) {
    return (
      <Alert variant="error">Couldn't load the dashboard. Refresh and try again.</Alert>
    );
  }

  const data = analytics.data;
  if (!data) return null;

  const timeseries: ChartPoint[] = data.timeseries.map((point) => ({
    label: point.date,
    "New users": point.new_users,
    "Sign-ins": point.new_sessions,
    "New workspaces": point.new_orgs,
    "New demos": point.new_demos,
  }));

  const roleData = data.users_by_role.map((item) => ({
    name: item.label,
    value: item.value,
  }));

  const actionData = data.top_actions.map((item) => ({
    name: item.label.replaceAll("_", " "),
    value: item.value,
  }));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">
            Platform overview
          </h2>
          <p className="text-sm text-slate-500">
            KPIs, growth trends and live activity — updated every minute.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={refreshPlatform}
            loading={analytics.isFetching}
            icon={<RotateCw className="size-3.5" aria-hidden />}
          >
            Refresh data
          </Button>
          <div
            role="group"
            aria-label="Reporting period"
            className="flex rounded-lg border border-slate-200 bg-white p-1"
          >
            {PERIODS.map((period) => (
              <button
                key={period}
                type="button"
                onClick={() => setDays(period)}
                aria-pressed={days === period}
                className={
                  days === period
                    ? "rounded-md bg-ink-900 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-all"
                    : "rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100"
                }
              >
                {period}d
              </button>
            ))}
          </div>
          <ExportMenu resource="stats" filters={{ days }} label="Stats" />
          <ExportMenu resource="analytics" filters={{ days }} label="Timeseries" />
          <ExportMenu resource="activity" filters={{ days }} label="Activity" />
        </div>
      </div>

      {/* KPI grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3">
        {data.kpis.map((kpi) => (
          <KpiCard key={kpi.key} kpi={kpi} />
        ))}
      </div>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          title="Growth trends"
          description={`New users vs sign-ins, last ${days} days`}
          className="lg:col-span-2"
        >
          <ResponsiveContainer width="100%" height={280}>
            <AreaChart data={timeseries} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id="fillUsers" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={PALETTE.brand} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={PALETTE.brand} stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="fillSessions" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={PALETTE.cyan} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={PALETTE.cyan} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="label"
                tickFormatter={formatDay}
                tick={{ fontSize: 11, fill: "#94a3b8" }}
                tickLine={false}
                axisLine={{ stroke: "#e2e8f0" }}
                minTickGap={28}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "#94a3b8" }}
                tickLine={false}
                axisLine={false}
                width={44}
              />
              <Tooltip
                contentStyle={chartTooltipStyle()}
                labelFormatter={(label) => formatDay(String(label))}
                cursor={{ stroke: "#cbd5e1", strokeDasharray: "3 3" }}
              />
              <Area
                type="monotone"
                dataKey="Sign-ins"
                stroke={PALETTE.cyan}
                strokeWidth={2}
                fill="url(#fillSessions)"
              />
              <Area
                type="monotone"
                dataKey="New users"
                stroke={PALETTE.brand}
                strokeWidth={2.5}
                fill="url(#fillUsers)"
              />
            </AreaChart>
          </ResponsiveContainer>
          <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full" style={{ background: PALETTE.brand }} />
              New users
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full" style={{ background: PALETTE.cyan }} />
              Sign-ins
            </span>
          </div>
        </ChartCard>

        <ChartCard title="Users by role" description="Platform role mix">
          <div className="flex h-full flex-col items-center justify-center">
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie
                  data={roleData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={54}
                  outerRadius={82}
                  paddingAngle={3}
                  stroke="none"
                >
                  {roleData.map((entry, index) => (
                    <Cell
                      key={entry.name}
                      fill={ROLE_COLORS[entry.name.toLowerCase()] ?? SERIES_COLORS[index % SERIES_COLORS.length]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={chartTooltipStyle()}
                  formatter={(value, name) => [Number(value).toLocaleString(), name]}
                />
              </PieChart>
            </ResponsiveContainer>
            <ul className="mt-1 w-full space-y-1.5">
              {data.users_by_role.map((item) => (
                <li key={item.label} className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-slate-600">
                    <span
                      className="size-2.5 rounded-full"
                      style={{
                        background: ROLE_COLORS[item.label.toLowerCase()] ?? PALETTE.slate,
                      }}
                    />
                    {item.label}
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {item.value.toLocaleString()}{" "}
                    <span className="font-normal text-slate-400">{item.pct}%</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          title="Workspace growth"
          description={`New workspaces per day, last ${days} days`}
          className="lg:col-span-2"
        >
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={timeseries} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
              <XAxis
                dataKey="label"
                tickFormatter={formatDay}
                tick={{ fontSize: 11, fill: "#94a3b8" }}
                tickLine={false}
                axisLine={{ stroke: "#e2e8f0" }}
                minTickGap={28}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "#94a3b8" }}
                tickLine={false}
                axisLine={false}
                width={44}
              />
              <Tooltip
                contentStyle={chartTooltipStyle()}
                labelFormatter={(label) => formatDay(String(label))}
                cursor={{ fill: "rgba(37,99,235,0.08)" }}
              />
              <Bar dataKey="New workspaces" fill={PALETTE.brand} radius={[4, 4, 0, 0]} />
              <Bar dataKey="New demos" fill={PALETTE.amber} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
          <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full" style={{ background: PALETTE.brand }} />
              Workspaces
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full" style={{ background: PALETTE.amber }} />
              Demo workspaces
            </span>
          </div>
        </ChartCard>

        <ChartCard title="Top actions" description={`Audit events, last ${days} days`}>
          {actionData.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">No audit events yet.</p>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={actionData} layout="vertical" margin={{ left: 4, right: 12 }}>
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: "#94a3b8" }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  tick={{ fontSize: 10, fill: "#64748b" }}
                  tickLine={false}
                  axisLine={false}
                  width={110}
                />
                <Tooltip
                  contentStyle={chartTooltipStyle()}
                  cursor={{ fill: "rgba(99,102,241,0.08)" }}
                />
                <Bar dataKey="value" fill={PALETTE.indigo} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      {/* Breakdowns + feed */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <h3 className="mb-4 text-sm font-semibold tracking-tight text-slate-900">
            Accounts by status
          </h3>
          <BreakdownBars items={data.users_by_status} color={PALETTE.emerald} />
          <h3 className="mt-6 mb-4 text-sm font-semibold tracking-tight text-slate-900">
            Workspaces by type
          </h3>
          <BreakdownBars items={data.orgs_by_type} color={PALETTE.cyan} />
        </Card>

        <Card>
          <h3 className="mb-4 text-sm font-semibold tracking-tight text-slate-900">
            Workspace roles
          </h3>
          <BreakdownBars items={data.membership_roles} color={PALETTE.violet} />
          <div className="mt-5">
            <DemoCapacity demo={data.demo} />
          </div>
        </Card>

        <Card>
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold tracking-tight text-slate-900">
                Recent activity
              </h3>
              <p className="text-xs text-slate-500">Latest platform audit events</p>
            </div>
            <Activity className="size-4 text-slate-400" aria-hidden />
          </div>
          <div className="nice-scroll max-h-[420px] overflow-y-auto pr-1">
            <ActivityFeed items={data.recent_activity} />
          </div>
        </Card>
      </div>

      <p className="flex items-center justify-end gap-1.5 text-xs text-slate-400">
        <Clock className="size-3.5" aria-hidden />
        Generated {new Date(data.generated_at).toLocaleString()} · period {days} days
        <TrendingUp className="ml-2 size-3.5" aria-hidden />
        <Download className="size-3.5" aria-hidden />
      </p>
    </div>
  );
}

export default OverviewTab;
