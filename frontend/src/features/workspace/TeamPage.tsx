import { zodResolver } from "@hookform/resolvers/zod";
import {
  Check,
  Copy,
  MailPlus,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  UserRoundMinus,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";

import { AppShell } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/toast-context";
import { useMe } from "@/features/auth/hooks";
import { useDemoDataset } from "@/features/demo/DemoDataProvider";
import {
  useAddOrgMember,
  useCreateInvitation,
  useInvitations,
  useOrgMembers,
  useResendInvitation,
  useRevokeInvitation,
  useUpdateMember,
} from "@/features/workspace/team-hooks";
import { useActiveOrganizationId } from "@/features/workspace/WorkspaceContext";
import { emailSchema, invitationSchema, type InvitationValues } from "@/lib/validation";
import { errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";
import type { Invitation, OrgMember } from "@/lib/types";
import { z } from "zod";

const PAGE_SIZE = 20;

const ROLE_BADGE: Record<string, "purple" | "brand" | "neutral"> = {
  owner: "purple",
  admin: "brand",
  member: "neutral",
};

const STATUS_BADGE: Record<string, "success" | "warning" | "danger" | "neutral"> = {
  active: "success",
  suspended: "warning",
  removed: "danger",
};

const INVITE_STATUS_BADGE: Record<string, "warning" | "success" | "danger" | "neutral"> = {
  pending: "warning",
  accepted: "success",
  revoked: "danger",
  expired: "neutral",
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function Avatar({ name }: { name: string }) {
  return (
    <span
      className="brand-gradient flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow-md shadow-brand-600/25"
      aria-hidden
    >
      {initials(name) || "?"}
    </span>
  );
}

function RoleBadge({ role }: { role: string }) {
  return <Badge variant={ROLE_BADGE[role] ?? "neutral"}>{role}</Badge>;
}

/** Copy text with a textarea fallback for non-secure contexts. */
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    textarea.remove();
    return ok;
  }
}

function InviteLinkDialog({
  result,
  onClose,
}: {
  result: { invite_url: string; email: string } | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    if (!result) return;
    const ok = await copyToClipboard(result.invite_url);
    if (ok) {
      setCopied(true);
      toast.success("Invitation link copied.");
      setTimeout(() => setCopied(false), 2000);
    } else {
      toast.info("Copy didn't work automatically — select the link and copy it manually.");
    }
  };

  return (
    <Dialog
      open={Boolean(result)}
      onClose={() => {
        setCopied(false);
        onClose();
      }}
      title="Invitation link ready"
      description={
        result ? `Share this link with ${result.email}. It expires in 7 days.` : undefined
      }
      footer={
        result && (
          <>
            <Button
              variant="outline"
              onClick={() => {
                setCopied(false);
                onClose();
              }}
            >
              Done
            </Button>
            <Button onClick={() => void onCopy()} icon={copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}>
              {copied ? "Copied" : "Copy link"}
            </Button>
          </>
        )
      }
    >
      {result && (
        <div className="space-y-3">
          <Input
            label=""
            readOnly
            value={result.invite_url}
            onFocus={(e) => e.target.select()}
            aria-label="Invitation link"
          />
          <p className="text-xs text-slate-500">
            Anyone with this link can accept it once. Links are single-use — resend to
            issue a fresh one if it expires.
          </p>
        </div>
      )}
    </Dialog>
  );
}

const addMemberSchema = z.object({
  email: emailSchema,
  role: z.enum(["admin", "member"]),
});
type AddMemberValues = z.infer<typeof addMemberSchema>;

function AddMemberDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const addMember = useAddOrgMember();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AddMemberValues>({
    resolver: zodResolver(addMemberSchema),
    defaultValues: { email: "", role: "member" },
  });

  const onSubmit = async (values: AddMemberValues) => {
    try {
      await addMember.mutateAsync({ email: values.email, role: values.role });
      toast.success("Member added to the workspace.");
      reset();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add existing user"
      description="They must already have a BizFlow account. To invite someone new, use the invitation form instead."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="add-member-form"
            loading={addMember.isPending}
            icon={<UserPlus className="size-4" aria-hidden />}
          >
            Add member
          </Button>
        </>
      }
    >
      <form
        id="add-member-form"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        className="space-y-3"
      >
        <Input
          {...register("email")}
          label="Email address"
          type="email"
          placeholder="colleague@example.com"
          error={errors.email?.message}
          autoFocus
        />
        <Select {...register("role")} label="Workspace role" error={errors.role?.message}>
          <option value="member">Member</option>
          <option value="admin">Admin</option>
        </Select>
      </form>
    </Dialog>
  );
}

export function TeamPage() {
  usePageTitle("Team — BizFlow");
  const toast = useToast();
  const me = useMe();
  const orgId = useActiveOrganizationId();
  const demoDataset = useDemoDataset();
  const isDemo = Boolean(me.data?.user.is_demo) || demoDataset !== null;

  const [tab, setTab] = useState<"members" | "invitations">("members");
  const [memberPage, setMemberPage] = useState(1);
  const [inviteStatus, setInviteStatus] = useState("");
  const [invitePage, setInvitePage] = useState(1);
  const [addOpen, setAddOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<OrgMember | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<Invitation | null>(null);
  const [linkResult, setLinkResult] = useState<{
    invite_url: string;
    email: string;
  } | null>(null);

  const myMembership = useMemo(
    () => me.data?.memberships.find((m) => m.organization_id === orgId) ?? null,
    [me.data, orgId],
  );
  const isSuperadmin = me.data?.user.platform_role === "superadmin";
  const isPlatformAdmin = me.data?.user.platform_role === "admin";
  const myRole = myMembership?.role ?? (isSuperadmin ? "superadmin" : "member");
  const canManage = !isDemo && (myRole === "owner" || myRole === "admin" || isSuperadmin);
  // Platform admins can view roles but never change them (superadmin/owner power only).
  const canChangeRoles = canManage && !isPlatformAdmin;
  const myUserId = me.data?.user.id ?? null;

  const members = useOrgMembers({ page: memberPage, pageSize: PAGE_SIZE });
  const invitations = useInvitations({
    status: inviteStatus || undefined,
    page: invitePage,
    pageSize: PAGE_SIZE,
    enabled: canManage,
  });
  const updateMember = useUpdateMember();
  const createInvitation = useCreateInvitation();
  const resendInvitation = useResendInvitation();
  const revokeInvitation = useRevokeInvitation();

  const {
    register: registerInvite,
    handleSubmit: handleInviteSubmit,
    reset: resetInvite,
    formState: { errors: inviteErrors },
  } = useForm<InvitationValues>({
    resolver: zodResolver(invitationSchema),
    defaultValues: { email: "", role: "member", message: "" },
  });

  const onInvite = async (values: InvitationValues) => {
    try {
      const created = await createInvitation.mutateAsync({
        email: values.email,
        role: values.role,
        message: values.message?.trim() || undefined,
      });
      resetInvite();
      setLinkResult({ invite_url: created.invite_url, email: created.email });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onRoleChange = async (member: OrgMember, role: string) => {
    try {
      await updateMember.mutateAsync({
        userId: member.user_id,
        role: role as "admin" | "member",
      });
      toast.success(`${member.full_name} is now ${role === "admin" ? "an admin" : "a member"}.`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onRemove = async () => {
    if (!removeTarget) return;
    try {
      await updateMember.mutateAsync({ userId: removeTarget.user_id, status: "removed" });
      toast.success(`${removeTarget.full_name} was removed from the workspace.`);
      setRemoveTarget(null);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onResend = async (invitation: Invitation) => {
    try {
      const resent = await resendInvitation.mutateAsync(invitation.id);
      setLinkResult({ invite_url: resent.invite_url, email: resent.email });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onRevoke = async () => {
    if (!revokeTarget) return;
    try {
      await revokeInvitation.mutateAsync(revokeTarget.id);
      toast.success(`Invitation for ${revokeTarget.email} was revoked.`);
      setRevokeTarget(null);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const memberItems = members.data?.items ?? [];
  const memberTotal = members.data?.total ?? 0;
  const inviteItems = invitations.data?.items ?? [];
  const inviteTotal = invitations.data?.total ?? 0;

  return (
    <AppShell title="Team">
      <div className="space-y-5">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-900">
            Team
            {isDemo && <Badge variant="warning">Demo mode</Badge>}
          </h2>
          <p className="text-sm text-slate-500">
            Workspace members, roles and invitations for{" "}
            {myMembership?.organization_name ?? "this workspace"}.
          </p>
        </div>

        <div className="flex gap-1 rounded-lg bg-slate-100 p-1 sm:w-fit" role="tablist" aria-label="Team sections">
          {(
            [
              { id: "members", label: "Members", icon: Users },
              { id: "invitations", label: "Invitations", icon: MailPlus },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                tab === item.id
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <item.icon className="size-4" aria-hidden />
              {item.label}
            </button>
          ))}
        </div>

        {isDemo && (
          <Alert variant="warning" title="Demo workspace — read-only">
            This is a sandbox workspace, so members can't be added, removed or invited.
            The list below shows who belongs here. Sign up for a real account to manage a
            team.
          </Alert>
        )}

        {tab === "members" && (
          <Card padded={false} className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-3 sm:px-6">
              <div>
                <CardTitle>Members</CardTitle>
                <CardDescription>
                  {memberTotal} {memberTotal === 1 ? "member" : "members"} in this workspace
                </CardDescription>
              </div>
              {canManage && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setAddOpen(true)}
                  icon={<UserPlus className="size-3.5" aria-hidden />}
                >
                  Add existing user
                </Button>
              )}
            </div>

            {members.isLoading && !members.data ? (
              <div className="px-5 pb-5 sm:px-6">
                <SkeletonRows rows={5} cols={4} />
              </div>
            ) : members.isError ? (
              <div className="px-5 pb-6 sm:px-6">
                <Alert variant="error">Couldn't load members. Refresh and try again.</Alert>
              </div>
            ) : memberItems.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No members yet"
                description="Members will appear here once someone joins this workspace."
                compact
              />
            ) : (
              <div className="nice-scroll overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="border-y border-slate-100 bg-slate-50/80 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                      <th className="px-5 py-3">Member</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Joined</th>
                      {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {memberItems.map((member) => {
                      const isSelf = member.user_id === myUserId;
                      const isOwnerRow = member.role === "owner";
                      return (
                        <tr key={member.user_id} className="transition-colors hover:bg-slate-50/60">
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-3">
                              <Avatar name={member.full_name} />
                              <div className="min-w-0">
                                <p className="flex items-center gap-2 font-medium text-slate-800">
                                  <span className="truncate">{member.full_name}</span>
                                  {isSelf && <Badge variant="brand">You</Badge>}
                                </p>
                                <p className="truncate text-xs text-slate-500">{member.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {canChangeRoles && !isSelf && !isOwnerRow && member.status !== "removed" ? (
                              <Select
                                label=""
                                value={member.role === "admin" ? "admin" : "member"}
                                onChange={(e) => void onRoleChange(member, e.target.value)}
                                containerClassName="w-32"
                                aria-label={`Role for ${member.full_name}`}
                              >
                                <option value="member">Member</option>
                                <option value="admin">Admin</option>
                              </Select>
                            ) : (
                              <RoleBadge role={member.role} />
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant={STATUS_BADGE[member.status] ?? "neutral"}>
                              {member.status}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-500">
                            {new Date(member.created_at).toLocaleDateString()}
                          </td>
                          {canManage && (
                            <td className="px-4 py-3 text-right">
                              {!isSelf && member.status !== "removed" ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setRemoveTarget(member)}
                                  icon={<UserRoundMinus className="size-3.5" aria-hidden />}
                                >
                                  Remove
                                </Button>
                              ) : (
                                <span className="text-xs text-slate-400">
                                  {member.status === "removed" ? "Removed" : "—"}
                                </span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {!members.isLoading && memberTotal > 0 && (
              <div className="px-5 pb-4 sm:px-6">
                <Pagination
                  page={memberPage}
                  pageSize={PAGE_SIZE}
                  total={memberTotal}
                  onPageChange={setMemberPage}
                />
              </div>
            )}
          </Card>
        )}

        {tab === "invitations" && (
          <div className="space-y-4">
            {isDemo ? (
              <Card>
                <EmptyState
                  icon={MailPlus}
                  title="Invitations aren't available in demo mode"
                  description="Demo workspaces are sandboxes — inviting real people is disabled. Create a free account to invite your team."
                  compact
                />
              </Card>
            ) : !canManage ? (
              <Card>
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden />
                  <div>
                    <CardTitle>Invitations are managed by workspace admins</CardTitle>
                    <CardDescription>
                      Only owners and admins can invite people or see pending invitations.
                      Ask a workspace admin if you need an invite.
                    </CardDescription>
                  </div>
                </div>
              </Card>
            ) : (
              <>
                <Card>
                  <CardTitle>Invite someone by email</CardTitle>
                  <CardDescription>
                    We'll generate a single-use link you can share — it works whether or
                    not they already have an account.
                  </CardDescription>
                  <form
                    onSubmit={handleInviteSubmit(onInvite)}
                    noValidate
                    className="mt-4 space-y-3"
                  >
                    <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
                      <Input
                        {...registerInvite("email")}
                        label="Email address"
                        type="email"
                        placeholder="teammate@example.com"
                        error={inviteErrors.email?.message}
                      />
                      <Select
                        {...registerInvite("role")}
                        label="Workspace role"
                        error={inviteErrors.role?.message}
                      >
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                      </Select>
                    </div>
                    <Input
                      {...registerInvite("message")}
                      label="Message (optional)"
                      placeholder="A short note to include with the invite…"
                      error={inviteErrors.message?.message}
                      hint="Up to 500 characters."
                    />
                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        loading={createInvitation.isPending}
                        icon={<MailPlus className="size-4" aria-hidden />}
                      >
                        Create invitation
                      </Button>
                    </div>
                  </form>
                </Card>

                <Card padded={false} className="overflow-hidden">
                  <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-5 pb-3 sm:px-6">
                    <div>
                      <CardTitle>Invitations</CardTitle>
                      <CardDescription>
                        {inviteTotal} {inviteTotal === 1 ? "invitation" : "invitations"}
                      </CardDescription>
                    </div>
                    <Select
                      label="Status"
                      value={inviteStatus}
                      onChange={(e) => {
                        setInviteStatus(e.target.value);
                        setInvitePage(1);
                      }}
                      containerClassName="w-44"
                      aria-label="Filter invitations by status"
                    >
                      <option value="">All statuses</option>
                      <option value="pending">Pending</option>
                      <option value="accepted">Accepted</option>
                      <option value="revoked">Revoked</option>
                      <option value="expired">Expired</option>
                    </Select>
                  </div>

                  {invitations.isLoading && !invitations.data ? (
                    <div className="px-5 pb-5 sm:px-6">
                      <SkeletonRows rows={4} cols={4} />
                    </div>
                  ) : invitations.isError ? (
                    <div className="px-5 pb-6 sm:px-6">
                      <Alert variant="error">
                        Couldn't load invitations. Refresh and try again.
                      </Alert>
                    </div>
                  ) : inviteItems.length === 0 ? (
                    <EmptyState
                      icon={MailPlus}
                      title="No invitations match"
                      description="Invitations you send will show up here with their status."
                      compact
                    />
                  ) : (
                    <div className="nice-scroll overflow-x-auto">
                      <table className="w-full min-w-[720px] text-left text-sm">
                        <thead>
                          <tr className="border-y border-slate-100 bg-slate-50/80 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                            <th className="px-5 py-3">Email</th>
                            <th className="px-4 py-3">Role</th>
                            <th className="px-4 py-3">Invited by</th>
                            <th className="px-4 py-3">Expires</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {inviteItems.map((invitation) => (
                            <tr key={invitation.id} className="transition-colors hover:bg-slate-50/60">
                              <td className="px-5 py-3 font-medium text-slate-800">
                                {invitation.email}
                              </td>
                              <td className="px-4 py-3">
                                <RoleBadge role={invitation.role} />
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600">
                                {invitation.invited_by_email ?? "—"}
                              </td>
                              <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-500">
                                {new Date(invitation.expires_at).toLocaleDateString()}
                              </td>
                              <td className="px-4 py-3">
                                <Badge variant={INVITE_STATUS_BADGE[invitation.status] ?? "neutral"}>
                                  {invitation.status}
                                </Badge>
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex items-center justify-end gap-2">
                                  {invitation.status === "pending" && (
                                    <>
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        loading={resendInvitation.isPending}
                                        onClick={() => void onResend(invitation)}
                                        icon={<RefreshCw className="size-3.5" aria-hidden />}
                                      >
                                        Resend
                                      </Button>
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => setRevokeTarget(invitation)}
                                      >
                                        Revoke
                                      </Button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {!invitations.isLoading && inviteTotal > 0 && (
                    <div className="px-5 pb-4 sm:px-6">
                      <Pagination
                        page={invitePage}
                        pageSize={PAGE_SIZE}
                        total={inviteTotal}
                        onPageChange={setInvitePage}
                      />
                    </div>
                  )}
                </Card>
              </>
            )}
          </div>
        )}
      </div>

      <AddMemberDialog open={addOpen} onClose={() => setAddOpen(false)} />

      <InviteLinkDialog result={linkResult} onClose={() => setLinkResult(null)} />

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => void onRemove()}
        title="Remove member?"
        description={
          removeTarget
            ? `${removeTarget.full_name} (${removeTarget.email}) will lose access to this workspace immediately. Their account and history elsewhere are unaffected, and they can be re-added later.`
            : ""
        }
        confirmLabel="Remove member"
        danger
        loading={updateMember.isPending}
      />

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void onRevoke()}
        title="Revoke invitation?"
        description={
          revokeTarget
            ? `The pending invitation for ${revokeTarget.email} will stop working right away. You can resend a fresh link later if needed.`
            : ""
        }
        confirmLabel="Revoke invitation"
        danger
        loading={revokeInvitation.isPending}
      />
    </AppShell>
  );
}

export default TeamPage;
