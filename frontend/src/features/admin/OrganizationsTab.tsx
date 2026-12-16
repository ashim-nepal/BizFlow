import { Building2, ChevronLeft, ChevronRight, Eye, Search, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { PageLoading } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/toast-context";
import {
  useAddAdminOrgMember,
  useAdminOrganization,
  useAdminOrganizations,
  useAdminUsers,
  useDeleteOrganization,
  useRemoveAdminOrgMember,
} from "@/features/admin/hooks";
import { ExportMenu } from "@/features/admin/ExportMenu";
import { useMe } from "@/features/auth/hooks";
import { CreateOrganization } from "@/features/workspace/CreateOrganization";
import { errorMessage } from "@/lib/errors";
import { logError } from "@/lib/logger";
import { useDebouncedValue } from "@/lib/useDebouncedValue";
import type { AdminOrg, AdminOrgQuery } from "@/lib/types";

const PAGE_SIZE = 20;

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString();
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString();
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
  return formatDate(value);
}

/** Full workspace view (T-273): creator, owner, members, tenant counts, activity. */
function OrgDetailDialog({
  orgId,
  onClose,
}: {
  orgId: string | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const detail = useAdminOrganization(orgId);
  const org = detail.data;
  const users = useAdminUsers({ page: 1, page_size: 100, is_active: true });
  const addMember = useAddAdminOrgMember();
  const removeMember = useRemoveAdminOrgMember();
  const [userId, setUserId] = useState("");

  const memberIds = new Set((org?.members ?? []).filter((m) => m.status === "active").map((m) => m.user_id));
  const availableUsers = (users.data?.items ?? []).filter((u) => !memberIds.has(u.id));

  const onAdd = async () => {
    if (!orgId || !userId) return;
    try {
      await addMember.mutateAsync({ orgId, user_id: userId, role: "member" });
      setUserId("");
      toast.success("User assigned to workspace.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const onRemove = async (memberUserId: string, name: string) => {
    if (!orgId) return;
    try {
      await removeMember.mutateAsync({ orgId, userId: memberUserId });
      toast.success(`${name} removed from workspace.`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <Dialog
      open={orgId !== null}
      onClose={onClose}
      title={org ? org.name : "Workspace"}
      description={org ? org.slug : undefined}
      size="lg"
      footer={
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      }
    >
      {detail.isLoading ? (
        <p className="py-8 text-center text-sm text-slate-400">Loading workspace.</p>
      ) : detail.isError || !org ? (
        <Alert variant="error">Couldn't load this workspace. Refresh and try again.</Alert>
      ) : (
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Created by</dt>
              <dd className="mt-0.5 font-medium text-slate-800">
                {org.created_by_name ?? org.created_by_email ?? "-"}
              </dd>
              {org.created_by_email && org.created_by_name && (
                <dd className="text-xs text-slate-500">{org.created_by_email}</dd>
              )}
            </div>
            <div>
              <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Created</dt>
              <dd className="mt-0.5 font-medium text-slate-800">{formatDateTime(org.created_at)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Owner</dt>
              <dd className="mt-0.5 font-medium text-slate-800">{org.owner_email ?? "-"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Members</dt>
              <dd className="mt-0.5 font-medium text-slate-800">{org.member_count}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Projects</dt>
              <dd className="mt-0.5 font-medium text-slate-800">{org.project_count}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Customers / Invoices / Tasks</dt>
              <dd className="mt-0.5 font-medium text-slate-800">
                {org.customer_count} / {org.invoice_count} / {org.task_count}
              </dd>
            </div>
          </dl>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <p className="text-sm font-semibold text-slate-800">Assign user to this workspace</p>
            <p className="mt-0.5 text-xs text-slate-500">Add an existing active user as a workspace member.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">User</span>
                <select value={userId} onChange={(e) => setUserId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100">
                  <option value="">Select user</option>
                  {availableUsers.map((u) => <option key={u.id} value={u.id}>{u.full_name} ({u.email})</option>)}
                </select>
              </label>
              <div className="self-end">
                <Button onClick={onAdd} loading={addMember.isPending} disabled={!userId}>Assign as member</Button>
              </div>
            </div>
            {availableUsers.length === 0 && <p className="mt-2 text-xs text-slate-500">All active users are already in this workspace.</p>}
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold text-slate-800">Members ({org.members.length})</p>
            {org.members.length === 0 ? (
              <p className="text-sm text-slate-400">No members yet.</p>
            ) : (
              <div className="nice-scroll max-h-64 overflow-y-auto rounded-lg border border-slate-100">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/80 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                      <th className="px-4 py-2">Member</th>
                      <th className="px-4 py-2">Role</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2">Joined</th>
                      <th className="px-4 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {org.members.map((member) => (
                      <tr key={member.user_id}>
                        <td className="px-4 py-2">
                          <p className="font-medium text-slate-800">{member.full_name}</p>
                          <p className="text-xs text-slate-500">{member.email}</p>
                        </td>
                        <td className="px-4 py-2">
                          <Badge variant={member.role === "owner" ? "brand" : "neutral"}>
                            {member.role}
                          </Badge>
                        </td>
                        <td className="px-4 py-2">
                          <Badge variant={member.status === "active" ? "success" : "danger"} dot>
                            {member.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-2 text-xs text-slate-500">
                          {formatDate(member.created_at)}
                        </td>
                        <td className="px-4 py-2 text-right">
                          {member.status === "active" && (
                            <Button size="sm" variant="ghost" loading={removeMember.isPending} onClick={() => onRemove(member.user_id, member.full_name)}>Remove</Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold text-slate-800">Recent activity</p>
            {org.recent_activity.length === 0 ? (
              <p className="text-sm text-slate-400">No recorded activity yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {org.recent_activity.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-3 text-xs">
                    <span className="min-w-0 truncate text-slate-700">
                      {entry.action.replace(/_/g, " ")}
                      {entry.actor_email && (
                        <span className="text-slate-400"> - {entry.actor_email}</span>
                      )}
                    </span>
                    <span className="shrink-0 text-slate-400">{relativeTime(entry.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function OrganizationsTab() {
  const toast = useToast();
  const me = useMe();
  const isSuperadmin = me.data?.user.platform_role === "superadmin";
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  // Admin filter (T-366): superadmins narrow the directory to one admin's
  // workspaces; "all" (default) lists everything in scope.
  const [adminId, setAdminId] = useState("all");
  const adminUsers = useAdminUsers({ platform_role: "admin", is_active: true, page: 1, page_size: 100 });
  const cascadeAdmins = useMemo(() => {
    const fetched = (adminUsers.data?.items ?? [])
      .filter((a) => a.id !== me.data?.user.id)
      .map((a) => ({ id: a.id, label: `${a.full_name} — ${a.email}` }));
    const self = me.data?.user
      ? [{ id: me.data.user.id, label: `${me.data.user.full_name} (you)` }]
      : [];
    return [...self, ...fetched];
  }, [adminUsers.data?.items, me.data]);
  const [deleteTarget, setDeleteTarget] = useState<AdminOrg | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  // Live search (T-338): typing updates results automatically (debounced).
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300);
  const [prevDebounced, setPrevDebounced] = useState(debouncedSearch);
  if (debouncedSearch !== prevDebounced) {
    setPrevDebounced(debouncedSearch);
    setQ(debouncedSearch);
    setPage(1);
  }

  const params = useMemo<AdminOrgQuery>(
    () => ({
      q: q || undefined,
      admin_user_id: adminId !== "all" ? adminId : undefined,
      page,
      page_size: PAGE_SIZE,
    }),
    [q, page, adminId],
  );

  const list = useAdminOrganizations(params);
  const deleteOrg = useDeleteOrganization();

  const onSearch = (event: FormEvent) => {
    event.preventDefault(); // live search handles updates; Enter just submits
  };

  const onDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteOrg.mutateAsync(deleteTarget.id);
      toast.success(`${deleteTarget.name} deleted`);
      setDeleteTarget(null);
    } catch (error) {
      logError("admin:delete-organization", error, { id: deleteTarget.id });
      toast.error(errorMessage(error));
    }
  };

  if (list.isLoading) return <PageLoading />;

  const total = list.data?.total ?? 0;
  const items = list.data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(page * PAGE_SIZE, total);

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">Workspaces</h2>
            <p className="text-sm text-slate-500">
              Every organization on the platform, including demo workspaces.
            </p>
          </div>
          <ExportMenu
            resource="organizations"
            label="Export"
            filters={{ q }}
          />
        </div>
      </div>

      <CreateOrganization compact />

      <Card>
        <form onSubmit={onSearch} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Input
            containerClassName="flex-1"
            label="Search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search by workspace name or slug"
            icon={<Search className="size-4" aria-hidden />}
          />
          {isSuperadmin && (
            <Select
              label="Admin user"
              value={adminId}
              onChange={(e) => {
                setAdminId(e.target.value);
                setPage(1);
              }}
              containerClassName="w-64"
            >
              <option value="all">All admins</option>
              {cascadeAdmins.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </Select>
          )}
        </form>
      </Card>

      {list.isError && (
        <Alert variant="error">Couldn't load workspaces. Refresh and try again.</Alert>
      )}

      <Card padded={false} className="overflow-hidden">
        <div className="nice-scroll overflow-x-auto">
          <table className="w-full min-w-[1080px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <th className="px-5 py-3">Workspace</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Created by</th>
                <th className="px-4 py-3">Owner</th>
                <th className="px-4 py-3">Members</th>
                <th className="px-4 py-3">Projects</th>
                <th className="px-4 py-3">Customers</th>
                <th className="px-4 py-3">Invoices</th>
                <th className="px-4 py-3">Tasks</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((org) => (
                <tr key={org.id} className="transition-colors hover:bg-slate-50/60">
                  <td className="px-5 py-3.5">
                    <button
                      type="button"
                      onClick={() => setDetailId(org.id)}
                      className="flex items-center gap-2.5 text-left"
                      title="View workspace details"
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                        <Building2 className="size-4" aria-hidden />
                      </span>
                      <span>
                        <span className="block font-semibold text-slate-900 hover:text-brand-700">
                          {org.name}
                        </span>
                        <span className="block font-mono text-xs text-slate-500">{org.slug}</span>
                      </span>
                    </button>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex flex-wrap gap-1.5">
                      {org.is_demo ? (
                        <Badge variant="warning">Demo</Badge>
                      ) : (
                        <Badge variant="neutral">Permanent</Badge>
                      )}
                      {org.archived_at && <Badge variant="danger">Archived</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    {org.created_by_name || org.created_by_email ? (
                      <>
                        <p className="text-slate-700">{org.created_by_name ?? "—"}</p>
                        {org.created_by_name && org.created_by_email && (
                          <p className="text-xs text-slate-400">{org.created_by_email}</p>
                        )}
                      </>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-slate-600">{org.owner_email ?? "—"}</td>
                  <td className="px-4 py-3.5 text-slate-700">{org.member_count}</td>
                  <td className="px-4 py-3.5 text-slate-700">{org.project_count}</td>
                  <td className="px-4 py-3.5 text-slate-700">{org.customer_count}</td>
                  <td className="px-4 py-3.5 text-slate-700">{org.invoice_count}</td>
                  <td className="px-4 py-3.5 text-slate-700">{org.task_count}</td>
                  <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-500">
                    {formatDate(org.created_at)}
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDetailId(org.id)}
                        aria-label={`View ${org.name}`}
                        title="View workspace details"
                        icon={<Eye className="size-4" aria-hidden />}
                      />
                      {isSuperadmin && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleteTarget(org)}
                          aria-label={`Delete ${org.name}`}
                          title="Delete workspace"
                          icon={<Trash2 className="size-4 text-red-500" aria-hidden />}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-5 py-10 text-center text-sm text-slate-500">
                    No workspaces match this search.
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
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              icon={<ChevronRight className="size-3.5" aria-hidden />}
              iconPosition="right"
            >
              Next
            </Button>
          </div>
        </div>
      </Card>

      <Dialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Delete workspace?"
        description={deleteTarget?.name}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleteOrg.isPending}
              onClick={onDelete}
              icon={<Trash2 className="size-4" aria-hidden />}
            >
              Delete workspace
            </Button>
          </>
        }
      >
        <Alert variant="error" title="All tenant data will be destroyed">
          This permanently deletes every customer, project, task and invoice in{" "}
          <strong>{deleteTarget?.name}</strong>, along with all memberships. User accounts are kept.
        </Alert>
      </Dialog>

      <OrgDetailDialog orgId={detailId} onClose={() => setDetailId(null)} />
    </div>
  );
}
