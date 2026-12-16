import { useState } from "react";
import { CheckCheck, Mail, MailOpen, Reply, Send, SquarePen } from "lucide-react";

import { AppShell, PageLoading } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/toast-context";
import { useMe } from "@/features/auth/hooks";
import {
  useMarkAllRead,
  useMarkNoticeRead,
  useNotices,
  useReplyNotice,
  useSendNotice,
  useUnreadCount,
} from "@/features/notices/hooks";
import { useMyProjects, useWorkspaceMembers } from "@/features/workspace/hooks";
import { errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";
import type { UserNotice } from "@/lib/types";

function ComposeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const sendNotice = useSendNotice();
  const projects = useMyProjects();
  const members = useWorkspaceMembers();
  const toast = useToast();

  const [kind, setKind] = useState<"notice" | "letter">("letter");
  const [audience, setAudience] = useState<"workspace" | "project" | "selected_users">("workspace");
  const [projectId, setProjectId] = useState("");
  const [userIds, setUserIds] = useState<string[]>([]);
  const [userFilter, setUserFilter] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  const availableMembers = (members.data ?? []).filter((m) => {
    const q = userFilter.trim().toLowerCase();
    if (!q) return true;
    return m.full_name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q);
  });

  const canSend =
    title.trim().length >= 2 &&
    body.trim().length >= 2 &&
    (audience !== "project" || Boolean(projectId)) &&
    (audience !== "selected_users" || userIds.length > 0);

  const onSend = async () => {
    try {
      const res = await sendNotice.mutateAsync({
        kind,
        title: title.trim(),
        body: body.trim(),
        audience_type: audience,
        project_id: audience === "project" ? projectId : null,
        user_ids: audience === "selected_users" ? userIds : [],
      });
      setTitle("");
      setBody("");
      setProjectId("");
      setUserIds([]);
      toast.success(
        `${kind === "letter" ? "Letter" : "Notice"} sent to ${res.recipient_count} recipient(s).`,
      );
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Compose"
      description="Letters and notices land in your workspace inbox with read receipts."
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => void onSend()}
            loading={sendNotice.isPending}
            disabled={!canSend}
            icon={<Send className="size-4" aria-hidden />}
          >
            Send
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Type"
            value={kind}
            onChange={(e) => {
              const next = e.target.value as typeof kind;
              setKind(next);
              // Notices are group announcements; only letters target
              // specific people (T-367). Fall back to the workspace audience.
              if (next === "notice" && audience === "selected_users") {
                setAudience("workspace");
              }
            }}
            hint={
              kind === "notice"
                ? "Announcements go to a whole workspace or project team."
                : "Personal messages can go to selected people."
            }
          >
            <option value="letter">Letter</option>
            <option value="notice">Notice</option>
          </Select>
          <Select
            label="Send to"
            value={audience}
            onChange={(e) => setAudience(e.target.value as typeof audience)}
          >
            <option value="workspace">Everyone in workspace</option>
            <option value="project">A project team</option>
            {kind === "letter" && <option value="selected_users">Selected people</option>}
          </Select>
        </div>
        {audience === "project" && (
          <Select label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Select project</option>
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        )}
        {audience === "selected_users" && (
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-slate-700">
                Recipients ({userIds.length} selected)
              </span>
              <button
                type="button"
                className="text-xs font-medium text-brand-700 hover:underline"
                onClick={() => setUserIds([])}
              >
                Clear
              </button>
            </div>
            <Input
              label=""
              placeholder="Filter people…"
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
              containerClassName="mb-2"
            />
            <div className="nice-scroll max-h-52 overflow-auto rounded-lg border border-slate-200 p-2">
              {availableMembers.length === 0 && (
                <p className="px-2 py-3 text-sm text-slate-400">No members found.</p>
              )}
              {availableMembers.map((m) => {
                const checked = userIds.includes(m.user_id);
                return (
                  <label
                    key={m.user_id}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setUserIds((prev) =>
                          prev.includes(m.user_id)
                            ? prev.filter((x) => x !== m.user_id)
                            : [...prev, m.user_id],
                        )
                      }
                      className="size-4 rounded border-slate-300 text-brand-600"
                    />
                    <span className="min-w-0 truncate text-slate-800">{m.full_name}</span>
                    <span className="min-w-0 truncate text-xs text-slate-500">{m.email}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
        <Input
          label="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Office closed Friday"
        />
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Message</span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={6}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            placeholder="Write your message…"
          />
        </label>
      </div>
    </Dialog>
  );
}

function NoticeRow({
  notice,
  box,
  onOpen,
}: {
  notice: UserNotice;
  box: "inbox" | "sent";
  onOpen: (notice: UserNotice) => void;
}) {
  const unread = box === "inbox" && !notice.read_at;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(notice)}
        className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
          unread
            ? "border-brand-200 bg-brand-50/40 hover:border-brand-300"
            : "border-slate-100 hover:border-slate-200 hover:bg-slate-50/60"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            {box === "inbox" &&
              (unread ? (
                <Mail className="size-4 shrink-0 text-brand-600" aria-hidden />
              ) : (
                <MailOpen className="size-4 shrink-0 text-slate-400" aria-hidden />
              ))}
            <span
              className={`truncate text-sm ${unread ? "font-semibold text-slate-900" : "font-medium text-slate-700"}`}
            >
              {notice.title}
            </span>
            <Badge variant={notice.kind === "letter" ? "purple" : "brand"}>{notice.kind}</Badge>
            {unread && <Badge variant="danger">new</Badge>}
          </div>
          <span className="shrink-0 text-xs text-slate-400">
            {new Date(notice.created_at).toLocaleString()}
          </span>
        </div>
        <p className="mt-1 line-clamp-2 text-sm text-slate-600 whitespace-pre-wrap">
          {notice.body}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span>
            {box === "sent"
              ? `To: ${notice.audience_type.replace(/_/g, " ")}${notice.organization_name ? ` · ${notice.organization_name}` : ""}`
              : `From: ${notice.from_name ?? "Workspace"}`}
          </span>
          {box === "sent" && (
            <span>
              read {notice.read_count ?? 0}/{notice.recipient_count}
            </span>
          )}
          {box === "inbox" && notice.read_at && <span>read {new Date(notice.read_at).toLocaleString()}</span>}
        </div>
      </button>
    </li>
  );
}

export function InboxPage() {
  usePageTitle("Inbox — BizFlow");
  const { data: me } = useMe();
  const [box, setBox] = useState<"inbox" | "sent">("inbox");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [kindFilter, setKindFilter] = useState<"all" | "letter" | "notice">("all");
  const [composeOpen, setComposeOpen] = useState(false);
  const [expanded, setExpanded] = useState<UserNotice | null>(null);
  const [replyTo, setReplyTo] = useState<UserNotice | null>(null);
  const [replyBody, setReplyBody] = useState("");

  const notices = useNotices({ box, unread: box === "inbox" && unreadOnly });
  const unread = useUnreadCount();
  const markRead = useMarkNoticeRead();
  const markAll = useMarkAllRead();
  const replyNotice = useReplyNotice();
  const toast = useToast();

  const onOpen = async (notice: UserNotice) => {
    setExpanded(notice);
    if (box === "inbox" && !notice.read_at) {
      try {
        await markRead.mutateAsync(notice.id);
      } catch (e) {
        toast.error(errorMessage(e));
      }
    }
  };

  const onSendReply = async () => {
    if (!replyTo || !replyBody.trim()) return;
    try {
      await replyNotice.mutateAsync({ noticeId: replyTo.id, body: replyBody.trim() });
      toast.success("Reply sent.");
      setReplyBody("");
      setReplyTo(null);
      setExpanded(null);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (notices.isLoading) {
    return (
      <AppShell title="Inbox">
        <PageLoading />
      </AppShell>
    );
  }

  const allItems = notices.data ?? [];
  const items =
    kindFilter === "all" ? allItems : allItems.filter((n) => n.kind === kindFilter);
  const count = unread.data?.count ?? 0;

  return (
    <AppShell title="Inbox">
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-900">
            Inbox
            {count > 0 && <Badge variant="danger">{count} unread</Badge>}
          </h2>
          <p className="text-sm text-slate-500">
            Letters and notices from your workspace, with read receipts.
          </p>
        </div>
        <div className="flex gap-2">
          {box === "inbox" && count > 0 && (
            <Button
              variant="outline"
              onClick={() =>
                markAll.mutate(undefined, {
                  onError: (e) => toast.error(errorMessage(e)),
                  onSuccess: () => toast.success("All notices marked read."),
                })
              }
              loading={markAll.isPending}
              icon={<CheckCheck className="size-4" aria-hidden />}
            >
              Mark all read
            </Button>
          )}
          <Button
            onClick={() => setComposeOpen(true)}
            icon={<SquarePen className="size-4" aria-hidden />}
          >
            Compose
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 card-shadow">
        <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
          {(["inbox", "sent"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setBox(value)}
              className={`rounded-md px-4 py-1.5 text-sm font-semibold capitalize transition-colors ${
                box === value
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              {value}
            </button>
          ))}
        </div>
        {box === "inbox" && (
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-600">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => setUnreadOnly(e.target.checked)}
              className="size-4 rounded border-slate-300 text-brand-600"
            />
            Unread only
          </label>
        )}
        <div className="flex flex-wrap gap-1.5" aria-label="Type filter">
          {(
            [
              { id: "all", label: "All types" },
              { id: "letter", label: "Letters" },
              { id: "notice", label: "Notices" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setKindFilter(item.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                kindFilter === item.id
                  ? "bg-ink-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {notices.isError && (
        <Alert variant="error">Couldn't load your inbox. Refresh and try again.</Alert>
      )}

      <Card>
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle>{box === "inbox" ? "Received" : "Sent"}</CardTitle>
            <CardDescription>
              {items.length} {items.length === 1 ? "message" : "messages"}
            </CardDescription>
          </div>
        </div>
        {items.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-400">
            {box === "inbox"
              ? "Your inbox is empty."
              : "You haven't sent anything yet."}
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {items.map((notice) => (
              <NoticeRow key={notice.id} notice={notice} box={box} onOpen={(n) => void onOpen(n)} />
            ))}
          </ul>
        )}
      </Card>

      <ComposeDialog open={composeOpen} onClose={() => setComposeOpen(false)} />

      <Dialog
        open={Boolean(expanded)}
        onClose={() => setExpanded(null)}
        title={expanded?.title ?? ""}
        description={
          expanded
            ? `${expanded.kind} · ${expanded.audience_type.replace(/_/g, " ")} · ${new Date(expanded.created_at).toLocaleString()}`
            : undefined
        }
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setExpanded(null)}>
              Close
            </Button>
            {expanded &&
              box === "inbox" &&
              expanded.from_user_id &&
              expanded.from_user_id !== me?.user.id && (
                <Button
                  onClick={() => setReplyTo(expanded)}
                  icon={<Reply className="size-4" aria-hidden />}
                >
                  Reply
                </Button>
              )}
          </>
        }
      >
        {expanded && (
          <div className="space-y-3">
            <p className="text-sm text-slate-500">
              From: <strong className="text-slate-700">{expanded.from_name ?? "Workspace"}</strong>
              {expanded.from_email ? ` · ${expanded.from_email}` : ""}
            </p>
            <p className="text-sm leading-relaxed whitespace-pre-wrap text-slate-700">
              {expanded.body}
            </p>
          </div>
        )}
      </Dialog>

      <Dialog
        open={Boolean(replyTo)}
        onClose={() => setReplyTo(null)}
        title={replyTo ? `Reply to ${replyTo.from_name ?? "sender"}` : "Reply"}
        description={replyTo ? `Re: ${replyTo.title}` : undefined}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setReplyTo(null)}>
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
        {replyTo && (
          <div className="space-y-3">
            <blockquote className="line-clamp-3 rounded-lg border-l-4 border-brand-300 bg-slate-50 px-3 py-2 text-sm whitespace-pre-wrap text-slate-500">
              {replyTo.body}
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
    </AppShell>
  );
}

export default InboxPage;
