import {
  Activity,
  Building2,
  CreditCard,
  Download,
  FolderKanban,
  KeyRound,
  ListTodo,
  LogIn,
  LogOut,
  Mail,
  MonitorSmartphone,
  Receipt,
  Search,
  ScrollText,
  Trash2,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { AppShell } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useMe } from "@/features/auth/hooks";
import { useDemoDataset } from "@/features/demo/DemoDataProvider";
import { useActivity } from "@/features/workspace/team-hooks";
import { useDebouncedValue } from "@/lib/useDebouncedValue";
import { usePageTitle } from "@/lib/usePageTitle";


const PAGE_SIZE = 20;

/** Known audit actions — the backend `action` filter is an exact match. */
const ACTION_OPTIONS: { value: string; label: string }[] = [
  { value: "USER_LOGIN", label: "Signed in" },
  { value: "USER_LOGOUT", label: "Signed out" },
  { value: "USER_REGISTERED", label: "Registered" },
  { value: "PASSWORD_CHANGED", label: "Password changed" },
  { value: "PASSWORD_RESET_REQUESTED", label: "Password reset requested" },
  { value: "PASSWORD_RESET_COMPLETED", label: "Password reset completed" },
  { value: "SESSION_REVOKED", label: "Session revoked" },
  { value: "ORGANIZATION_CREATED", label: "Workspace created" },
  { value: "MEMBER_ADDED", label: "Member added" },
  { value: "MEMBER_UPDATED", label: "Member updated" },
  { value: "INVITATION_CREATED", label: "Invitation created" },
  { value: "INVITATION_ACCEPTED", label: "Invitation accepted" },
  { value: "INVITATION_RESENT", label: "Invitation resent" },
  { value: "INVITATION_REVOKED", label: "Invitation revoked" },
  { value: "ACCOUNT_DELETED", label: "Account deleted" },
];

function humanizeAction(action: string): string {
  return action.replace(/_/g, " ").toLowerCase();
}

function actionIcon(action: string): LucideIcon {
  if (action.startsWith("USER_LOGIN")) return LogIn;
  if (action.startsWith("USER_LOGOUT")) return LogOut;
  if (action.startsWith("USER_REGISTERED")) return UserPlus;
  if (action.startsWith("PASSWORD")) return KeyRound;
  if (action.startsWith("SESSION")) return MonitorSmartphone;
  if (action.startsWith("ORGANIZATION")) return Building2;
  if (action.startsWith("INVITATION")) return Mail;
  if (action.startsWith("MEMBER")) return Users;
  if (action.startsWith("ACCOUNT")) return Trash2;
  if (action.startsWith("TASK")) return ListTodo;
  if (action.startsWith("PROJECT")) return FolderKanban;
  if (action.startsWith("PAYMENT")) return CreditCard;
  if (action.startsWith("INVOICE")) return Receipt;
  if (action.startsWith("EXPORT") || action.startsWith("PRIVACY")) return Download;
  return Activity;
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

export function ActivityPage() {
  usePageTitle("Activity — BizFlow");
  const me = useMe();
  const demoDataset = useDemoDataset();
  const isDemo = Boolean(me.data?.user.is_demo) || demoDataset !== null;

  const [searchInput, setSearchInput] = useState("");
  const [days, setDays] = useState(30);
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);

  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300);
  const [prevDebounced, setPrevDebounced] = useState(debouncedSearch);
  if (debouncedSearch !== prevDebounced) {
    setPrevDebounced(debouncedSearch);
    setPage(1);
  }

  const activity = useActivity({
    q: debouncedSearch || undefined,
    action: action || undefined,
    days,
    page,
    pageSize: PAGE_SIZE,
    enabled: !isDemo,
  });

  const items = activity.data?.items ?? [];
  const total = activity.data?.total ?? 0;

  return (
    <AppShell title="Activity">
      <div className="space-y-5">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-900">
            Activity
            {isDemo && <Badge variant="warning">Demo mode</Badge>}
          </h2>
          <p className="text-sm text-slate-500">
            A timeline of sign-ins, changes and workspace events in your workspaces.
          </p>
        </div>

        {isDemo ? (
          <Card>
            <EmptyState
              icon={ScrollText}
              title="No activity feed in demo mode"
              description="The demo sandbox doesn't record a real audit trail, so there's nothing to show here yet. Activity appears in real workspaces once teammates start signing in and making changes."
            />
          </Card>
        ) : (
          <>
            <Card>
              <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
                <Input
                  containerClassName="flex-1"
                  label="Search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search by action or actor email (e.g. MEMBER_ADDED, jane@…)"
                  icon={<Search className="size-4" aria-hidden />}
                  aria-label="Search activity"
                />
                <div className="grid grid-cols-2 gap-3">
                  <Select
                    label="Action"
                    value={action}
                    onChange={(event) => {
                      setAction(event.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">All actions</option>
                    {ACTION_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                  <Select
                    label="Period"
                    value={String(days)}
                    onChange={(event) => {
                      setDays(Number(event.target.value));
                      setPage(1);
                    }}
                  >
                    <option value="7">Last 7 days</option>
                    <option value="30">Last 30 days</option>
                    <option value="90">Last 90 days</option>
                    <option value="365">Last year</option>
                  </Select>
                </div>
              </div>
            </Card>

            {activity.isError && (
              <Alert variant="error">Couldn't load activity. Refresh and try again.</Alert>
            )}

            {activity.isLoading && !activity.data ? (
              <SkeletonRows rows={6} cols={3} />
            ) : items.length === 0 ? (
              <Card>
                <EmptyState
                  icon={ScrollText}
                  title="No activity matches these filters"
                  description="Try a wider date range or clear the search."
                  compact
                />
              </Card>
            ) : (
              <Card padded={false} className="overflow-hidden">
                <ol className="divide-y divide-slate-100">
                  {items.map((entry) => {
                    const Icon = actionIcon(entry.action);
                    return (
                      <li key={entry.id} className="flex gap-3 px-5 py-3.5 transition-colors hover:bg-slate-50/60 sm:px-6">
                        <span
                          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500"
                          aria-hidden
                        >
                          <Icon className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-slate-700">
                            <span className="font-medium text-slate-900">
                              {entry.actor_name ?? entry.actor_email ?? "System"}
                            </span>{" "}
                            {humanizeAction(entry.action)}
                            {entry.target_type && (
                              <span className="text-slate-500">
                                {" "}
                                · {entry.target_type.replace(/_/g, " ")}
                              </span>
                            )}
                            {entry.organization_name && (
                              <span className="text-slate-500"> · {entry.organization_name}</span>
                            )}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-400">
                            {entry.actor_email && entry.actor_name ? `${entry.actor_email} · ` : ""}
                            {relativeTime(entry.created_at)} ·{" "}
                            {new Date(entry.created_at).toLocaleString()}
                          </p>
                        </div>
                        <Badge variant="neutral" className="hidden shrink-0 self-start sm:inline-flex">
                          {entry.action}
                        </Badge>
                      </li>
                    );
                  })}
                </ol>
                <div className="px-5 pb-4 sm:px-6">
                  <Pagination
                    page={page}
                    pageSize={PAGE_SIZE}
                    total={total}
                    onPageChange={setPage}
                  />
                  {activity.isFetching && (
                    <p className="pt-1 text-xs text-slate-400" aria-live="polite">
                      Refreshing…
                    </p>
                  )}
                </div>
              </Card>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

export default ActivityPage;
