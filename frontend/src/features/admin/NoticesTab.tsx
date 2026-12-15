import { useMemo, useState } from "react";
import { Megaphone, Send } from "lucide-react";

import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/toast-context";
import { useMe } from "@/features/auth/hooks";
import { useAdminNotices, useAdminOrganizations, useAdminProjects, useAdminUsers, useCreateAdminNotice } from "@/features/admin/hooks";
import { errorMessage } from "@/lib/errors";

export function NoticesTab() {
  const { data: me } = useMe();
  const toast = useToast();
  const isSuperadmin = me?.user.platform_role === "superadmin";
  const [orgId, setOrgId] = useState(me?.active_organization?.organization_id ?? "");
  const orgs = useAdminOrganizations({ page: 1, page_size: 100 });
  const projects = useAdminProjects(orgId || undefined);
  const users = useAdminUsers({ page: 1, page_size: 100, is_active: true });
  const notices = useAdminNotices(orgId || undefined);
  const createNotice = useCreateAdminNotice();

  const [kind, setKind] = useState("notice");
  const [audience, setAudience] = useState("workspace");
  const [projectId, setProjectId] = useState("");
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [userFilter, setUserFilter] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  const workspaceOptions = useMemo(() => {
    if (isSuperadmin) return orgs.data?.items ?? [];
    return (me?.memberships ?? []).map((m) => ({ id: m.organization_id, name: m.organization_name }));
  }, [isSuperadmin, orgs.data?.items, me?.memberships]);
  const effectiveOrg = orgId || workspaceOptions[0]?.id || "";


  const availableUsers = useMemo(() => {
    const items = users.data?.items ?? [];
    const q = userFilter.trim().toLowerCase();
    if (!q) return items;
    return items.filter((u) => u.full_name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
  }, [users.data?.items, userFilter]);

  const toggleUser = (id: string) => {
    setSelectedUserIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };
  const allVisibleSelected = availableUsers.length > 0 && availableUsers.every((u) => selectedUserIds.includes(u.id));
  const toggleAllVisible = () => {
    if (allVisibleSelected) {
      const visible = new Set(availableUsers.map((u) => u.id));
      setSelectedUserIds((prev) => prev.filter((id) => !visible.has(id)));
    } else {
      setSelectedUserIds((prev) => Array.from(new Set([...prev, ...availableUsers.map((u) => u.id)])));
    }
  };

  const canSend =
    title.trim().length >= 2 &&
    body.trim().length >= 2 &&
    (audience !== "selected_users" || selectedUserIds.length > 0) &&
    (audience !== "project" || Boolean(projectId)) &&
    (audience === "all_users" || Boolean(effectiveOrg));

  const onSend = async () => {
    try {
      const res = await createNotice.mutateAsync({
        kind,
        title,
        body,
        audience_type: audience,
        organization_id: audience === "all_users" ? undefined : (effectiveOrg || undefined),
        project_id: audience === "project" ? (projectId || undefined) : undefined,
        user_ids: audience === "selected_users" ? selectedUserIds : [],
      });
      setTitle(""); setBody(""); setProjectId(""); setSelectedUserIds([]);
      const count = (res as { recipient_count?: number })?.recipient_count;
      toast.success(`${kind === "letter" ? "Letter" : "Notice"} sent${typeof count === "number" ? ` to ${count} recipient(s)` : ""}.`);
    } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">Notices & letters</h2>
        <p className="text-sm text-slate-500">Send a notice or letter to all users, a workspace, a project, or selected users.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
        <Card>
          <CardTitle>Compose</CardTitle>
          <CardDescription>Recipients are resolved on the server and audited.</CardDescription>
          <div className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Select label="Type" value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="notice">Notice</option>
                <option value="letter">Letter</option>
              </Select>
              <Select label="Audience" value={audience} onChange={(e) => setAudience(e.target.value)}>
                {isSuperadmin && <option value="all_users">All users</option>}
                <option value="workspace">All users in workspace</option>
                <option value="project">Project users</option>
                <option value="selected_users">Selected users</option>
              </Select>
            </div>
            {audience !== "all_users" && (
              <Select label="Workspace" value={effectiveOrg} onChange={(e) => setOrgId(e.target.value)}>
                {workspaceOptions.length === 0 && <option value="">No workspace available</option>}
                {workspaceOptions.map((o: any) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </Select>
            )}
            {audience === "project" && (
              <Select label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Select project</option>
                {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            )}
            {audience === "selected_users" && (
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="block text-sm font-medium text-slate-700">Recipients ({selectedUserIds.length} selected)</span>
                  <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={toggleAllVisible}>
                    {allVisibleSelected ? "Clear visible" : "Select visible"}
                  </button>
                </div>
                <Input label="" placeholder="Filter users..." value={userFilter} onChange={(e) => setUserFilter(e.target.value)} containerClassName="mb-2" />
                <div className="max-h-52 overflow-auto rounded-lg border border-slate-200 p-2">
                  {availableUsers.length === 0 && <p className="px-2 py-3 text-sm text-slate-400">No users found.</p>}
                  {availableUsers.map((u) => {
                    const checked = selectedUserIds.includes(u.id);
                    return (
                      <label key={u.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-50">
                        <input type="checkbox" checked={checked} onChange={() => toggleUser(u.id)} className="size-4 rounded border-slate-300 text-brand-600" />
                        <span className="min-w-0 truncate text-slate-800">{u.full_name}</span>
                        <span className="min-w-0 truncate text-xs text-slate-500">{u.email}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
            <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Scheduled maintenance" />
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Message</span>
              <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={6} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100" placeholder="Write the notice or letter..." />
            </label>
            <Button onClick={onSend} loading={createNotice.isPending} disabled={!canSend} icon={<Send className="size-4" />}>
              Send {kind}
            </Button>
            {!isSuperadmin && <Alert variant="info">Platform admins can send to workspaces/projects/users inside their own workspaces. "All users" is superadmin-only.</Alert>}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-2">
            <div><CardTitle>Recent notices</CardTitle><CardDescription>Latest messages you can see.</CardDescription></div>
            <Badge variant="brand">{notices.data?.length ?? 0}</Badge>
          </div>
          <ul className="mt-3 space-y-2">
            {(notices.data ?? []).map((n) => (
              <li key={n.id} className="rounded-lg border border-slate-100 px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 flex items-center gap-2"><Megaphone className="size-4 text-slate-400" />{n.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{n.kind} · {n.audience_type.replace(/_/g, " ")} · {n.recipient_count} recipients{n.organization_name ? ` · ${n.organization_name}` : ""}</p>
                  </div>
                  <span className="shrink-0 text-[11px] text-slate-400">{new Date(n.created_at).toLocaleDateString()}</span>
                </div>
                <p className="mt-2 line-clamp-3 text-sm text-slate-600 whitespace-pre-wrap">{n.body}</p>
              </li>
            ))}
            {(notices.data ?? []).length === 0 && <p className="py-6 text-center text-sm text-slate-400">No notices sent yet.</p>}
          </ul>
        </Card>
      </div>
    </div>
  );
}

export default NoticesTab;
