import { Building2, ChevronLeft, ChevronRight, Search, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { PageLoading } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/toast-context";
import { useAdminOrganizations, useDeleteOrganization } from "@/features/admin/hooks";
import { ExportMenu } from "@/features/admin/ExportMenu";
import { CreateOrganization } from "@/features/workspace/CreateOrganization";
import { errorMessage } from "@/lib/errors";
import { logError } from "@/lib/logger";
import type { AdminOrg, AdminOrgQuery } from "@/lib/types";

const PAGE_SIZE = 20;

export function OrganizationsTab() {
  const toast = useToast();
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState<AdminOrg | null>(null);

  const params = useMemo<AdminOrgQuery>(
    () => ({ q: q || undefined, page, page_size: PAGE_SIZE }),
    [q, page],
  );

  const list = useAdminOrganizations(params);
  const deleteOrg = useDeleteOrganization();

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setQ(searchInput.trim());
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
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
      </Card>

      {list.isError && (
        <Alert variant="error">Couldn't load workspaces. Refresh and try again.</Alert>
      )}

      <Card padded={false} className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <th className="px-5 py-3">Workspace</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Members</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((org) => (
                <tr key={org.id} className="transition-colors hover:bg-slate-50/60">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                        <Building2 className="size-4" aria-hidden />
                      </span>
                      <div>
                        <p className="font-semibold text-slate-900">{org.name}</p>
                        <p className="font-mono text-xs text-slate-500">{org.slug}</p>
                      </div>
                    </div>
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
                  <td className="px-4 py-3.5 text-slate-700">{org.member_count}</td>
                  <td className="px-4 py-3.5 text-xs text-slate-500">
                    {new Date(org.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDeleteTarget(org)}
                      aria-label={`Delete ${org.name}`}
                      title="Delete workspace"
                      icon={<Trash2 className="size-4 text-red-500" aria-hidden />}
                    />
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500">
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
    </div>
  );
}
