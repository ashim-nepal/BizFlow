import { ChevronLeft, ChevronRight, ScrollText, Search } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { PageLoading } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { ExportMenu } from "@/features/admin/ExportMenu";
import { useAdminActivity, useAdminOrganizations } from "@/features/admin/hooks";
import type { AdminActivityQuery } from "@/lib/types";
import { useDebouncedValue } from "@/lib/useDebouncedValue";

const PAGE_SIZE = 20;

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

/** Platform audit feed (T-274): who did what, across every workspace. */
export function ActivityTab() {
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [orgFilter, setOrgFilter] = useState("");
  const [days, setDays] = useState(30);
  const [page, setPage] = useState(1);

  // Live search (T-338): typing updates results automatically (debounced).
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300);
  const [prevDebounced, setPrevDebounced] = useState(debouncedSearch);
  if (debouncedSearch !== prevDebounced) {
    setPrevDebounced(debouncedSearch);
    setQ(debouncedSearch);
    setPage(1);
  }

  const orgs = useAdminOrganizations({ page: 1, page_size: 100 });

  const params = useMemo<AdminActivityQuery>(
    () => ({
      q: q || undefined,
      organization_id: orgFilter || undefined,
      days,
      page,
      page_size: PAGE_SIZE,
    }),
    [q, orgFilter, days, page],
  );

  const list = useAdminActivity(params);

  const onSearch = (event: FormEvent) => {
    event.preventDefault(); // live search handles updates; Enter just submits
  };

  if (list.isLoading && !list.data) return <PageLoading />;

  const total = list.data?.total ?? 0;
  const items = list.data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(page * PAGE_SIZE, total);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">Activity logs</h2>
          <p className="text-sm text-slate-500">
            Every recorded platform action — sign-ins, account changes, workspace events and more.
          </p>
        </div>
        <ExportMenu resource="activity" label="Export" filters={{ days }} />
      </div>

      <Card>
        <form onSubmit={onSearch} className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <Input
            containerClassName="flex-1"
            label="Search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search by action or actor email (e.g. USER_LOGIN, jane@…)"
            icon={<Search className="size-4" aria-hidden />}
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Workspace"
              value={orgFilter}
              onChange={(event) => {
                setOrgFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All workspaces</option>
              {(orgs.data?.items ?? []).map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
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
        </form>
      </Card>

      {list.isError && (
        <Alert variant="error">Couldn't load activity logs. Refresh and try again.</Alert>
      )}

      <Card padded={false} className="overflow-hidden">
        <div className="nice-scroll overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <th className="px-5 py-3">When</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Workspace</th>
                <th className="px-4 py-3">Target</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((entry) => (
                <tr key={entry.id} className="transition-colors hover:bg-slate-50/60">
                  <td className="px-5 py-3.5 whitespace-nowrap text-xs text-slate-500">
                    {relativeTime(entry.created_at)}
                    <span className="block text-slate-400">
                      {new Date(entry.created_at).toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    {entry.actor_email ? (
                      <>
                        <p className="font-medium text-slate-800">
                          {entry.actor_name ?? entry.actor_email}
                        </p>
                        <p className="text-xs text-slate-500">{entry.actor_email}</p>
                      </>
                    ) : (
                      <span className="text-xs text-slate-400">System</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    <Badge variant="neutral">{entry.action.replace(/_/g, " ")}</Badge>
                  </td>
                  <td className="px-4 py-3.5 text-slate-700">
                    {entry.organization_name ?? <span className="text-xs text-slate-400">Platform</span>}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-slate-500">
                    {entry.target_type ? entry.target_type.replace(/_/g, " ") : "—"}
                  </td>
                </tr>
              ))}
              {items.length === 0 && !list.isLoading && (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500">
                    <ScrollText className="mx-auto mb-2 size-5 text-slate-300" aria-hidden />
                    No activity matches these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
          <span>
            Showing {rangeStart}–{rangeEnd} of {total}
            {list.isFetching && <span className="ml-2 text-slate-400">Refreshing…</span>}
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1 || list.isFetching}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              icon={<ChevronLeft className="size-3.5" aria-hidden />}
            >
              Previous
            </Button>
            <span className="px-1 font-medium text-slate-600">
              Page {page} of {totalPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= totalPages || list.isFetching}
              onClick={() => setPage(Math.min(page + 1, totalPages))}
              icon={<ChevronRight className="size-3.5" aria-hidden />}
              iconPosition="right"
            >
              Next
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

export default ActivityTab;
