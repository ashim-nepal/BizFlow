import { useMemo, useState } from "react";
import { CheckCheck, Megaphone, Reply, Send } from "lucide-react";

import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/toast-context";
import { useMe } from "@/features/auth/hooks";
import { useAdminNotices, useAdminOrganizations, useAdminProjects, useAdminUsers, useCreateAdminNotice, useMarkAdminNoticeRead } from "@/features/admin/hooks";
import { useReplyNotice, useUnreadCount } from "@/features/notices/hooks";
import { errorMessage } from "@/lib/errors";

type NoticeBox = "all" | "sent" | "received";

export function NoticesTab() {
  const { data: me } = useMe();
  const toast = useToast();
  const isSuperadmin = me?.user.platform_role === "superadmin";
  const [orgId, setOrgId] = useState(me?.active_organization?.organization_id ?? "");
  const orgs = useAdminOrganizations({ page: 1, page_size: 100 });
  const projects = useAdminProjects(orgId || undefined);
  const users = useAdminUsers({ page: 1, page_size: 100, is_active: true });
  const [box, setBox] = useState<NoticeBox>("all");
  const notices = useAdminNotices(orgId || undefined, box);
  const unread = useUnreadCount();
  const markRead = useMarkAdminNoticeRead();
  const replyNotice = useReplyNotice();
  const createNotice = useCreateAdminNotice();
  const [replyTarget, setReplyTarget] = useState<{ id: string; title: string; body: string } | null>(null);
  const [replyBody, setReplyBody] = useState("");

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
    (audience === "all_users" || audience === "all_admins" || Boolean(effectiveOrg));

  const onSend = async () => {
    try {
      const res = await createNotice.mutateAsync({
        kind,
        title,
        body,
        audience_type: audience,
        organization_id: audience === "all_users" || audience === "all_admins" ? undefined : (effectiveOrg || undefined),
        project_id: audience === "project" ? (projectId || undefined) : undefined,
        user_ids: audience === "selected_users" ? selectedUserIds : [],
      });
      setTitle(""); setBody(""); setProjectId(""); setSelectedUserIds([]);
      const count = (res as { recipient_count?: number })?.recipient_count;
      toast.success(`${kind === "letter" ? "Letter" : "Notice"} sent${typeof count === "number" ? ` to ${count} recipient(s)` : ""}.`);
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const onSendReply = async () => {
    if (!replyTarget || !replyBody.trim()) return;
    try {
      await replyNotice.mutateAsync({ noticeId: replyTarget.id, body: replyBody.trim() });
      toast.success("Reply sent.");
      setReplyBody("");
      setReplyTarget(null);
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
                {isSuperadmin && <option value="all_admins">All admins only</option>}
                <option value="workspace">All users in workspace</option>
                <option value="project">Project users</option>
                <option value="selected_users">Selected users</option>
              </Select>
            </div>
            {audience !== "all_users" && audience !== "all_admins" && (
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
                <div className="nice-scroll max-h-52 overflow-auto rounded-lg border border-slate-200 p-2">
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
            {!isSuperadmin && <Alert variant="info">Platform admins can send to workspaces/projects/users inside their own workspaces. "All users" and "All admins" are superadmin-only.</Alert>}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Messages</CardTitle>
              <CardDescription>Sent and received notices in this workspace.</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {(unread.data?.count ?? 0) > 0 && (
                <Badge variant="danger">{unread.data?.count} unread</Badge>
              )}
              <Badge variant="brand">{notices.data?.length ?? 0}</Badge>
            </div>
          </div>
          <div className="mt-3 flex gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: "all", label: "All" },
                { id: "sent", label: "Sent" },
                { id: "received", label: "Received" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setBox(item.id)}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  box === item.id
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <ul className="mt-3 space-y-2">
            {(notices.data ?? []).map((n) => {
              const mineUnread = box === "received" && !n.read_at;
              return (
                <li
                  key={n.id}
                  className={`rounded-lg border px-3 py-2 ${
                    mineUnread ? "border-brand-200 bg-brand-50/40" : "border-slate-100"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 font-medium text-slate-800">
                        <Megaphone className="size-4 shrink-0 text-slate-400" />
                        {n.title}
                        {mineUnread && <Badge variant="danger">new</Badge>}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {n.kind} · {n.audience_type.replace(/_/g, " ")} · {n.recipient_count}{" "}
                        recipients{n.from_name ? ` · from ${n.from_name}` : ""}
                        {n.organization_name ? ` · ${n.organization_name}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {box !== "received" && (
                        <span className="text-[11px] font-medium text-slate-500">
                          read {n.read_count}/{n.recipient_count}
                        </span>
                      )}
                      {box === "received" && n.read_at && (
                        <span className="text-[11px] text-slate-400">
                          read {new Date(n.read_at).toLocaleDateString()}
                        </span>
                      )}
                      {mineUnread && (
                        <Button
                          variant="outline"
                          size="sm"
                          loading={markRead.isPending}
                          onClick={() =>
                            markRead.mutate(n.id, {
                              onError: (e) => toast.error(errorMessage(e)),
                              onSuccess: () => toast.success("Marked as read."),
                            })
                          }
                          icon={<CheckCheck className="size-3.5" aria-hidden />}
                        >
                          Mark read
                        </Button>
                      )}
                      {box === "received" && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setReplyTarget(n)}
                          icon={<Reply className="size-3.5" aria-hidden />}
                        >
                          Reply
                        </Button>
                      )}
                      <span className="text-[11px] text-slate-400">
                        {new Date(n.created_at).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-3 text-sm whitespace-pre-wrap text-slate-600">
                    {n.body}
                  </p>
                </li>
              );
            })}
            {(notices.data ?? []).length === 0 && (
              <p className="py-6 text-center text-sm text-slate-400">
                {box === "received" ? "Nothing received yet." : "No notices yet."}
              </p>
            )}
          </ul>
        </Card>
      </div>

      <Dialog
        open={Boolean(replyTarget)}
        onClose={() => setReplyTarget(null)}
        title="Reply"
        description={replyTarget ? `Re: ${replyTarget.title}` : undefined}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setReplyTarget(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => void onSendReply()}
              loading={replyNotice.isPending}
              disabled={!replyBody.trim()}
              icon={<Send className="size-4" aria-hidden />}
            >
              Send reply
            </Button>
          </>
        }
      >
        {replyTarget && (
          <div className="space-y-3">
            <blockquote className="line-clamp-3 rounded-lg border-l-4 border-brand-300 bg-slate-50 px-3 py-2 text-sm whitespace-pre-wrap text-slate-500">
              {replyTarget.body}
            </blockquote>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Your reply</span>
              <textarea
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                rows={5}
                autoFocus
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                placeholder="Write your reply…"
              />
            </label>
          </div>
        )}
      </Dialog>
    </div>
  );
}

export default NoticesTab;
