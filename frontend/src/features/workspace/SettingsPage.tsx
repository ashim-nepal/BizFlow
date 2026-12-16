import { zodResolver } from "@hookform/resolvers/zod";
import {
  Building2,
  Check,
  Copy,
  Download,
  KeyRound,
  Laptop,
  MonitorSmartphone,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";

import { AppShell } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/toast-context";
import { useChangePassword, useLogout, useMe } from "@/features/auth/hooks";
import { useDemoDataset } from "@/features/demo/DemoDataProvider";
import {
  useDeleteAccount,
  useExportJobs,
  useOrgMembers,
  useRequestOrgExport,
  useRequestUserExport,
  useRevokeSession,
  useSessions,
} from "@/features/workspace/team-hooks";
import { useActiveOrganizationId } from "@/features/workspace/WorkspaceContext";
import { downloadFile } from "@/lib/download";
import { errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";
import { changePasswordSchema, type ChangePasswordValues } from "@/lib/validation";
import type { ExportJob, SessionInfo } from "@/lib/types";
import { cn } from "@/lib/cn";

type SettingsTab = "profile" | "organization" | "security" | "privacy";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "profile", label: "Profile" },
  { id: "organization", label: "Organization" },
  { id: "security", label: "Security" },
  { id: "privacy", label: "Privacy" },
];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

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

/** The backend download_url is an absolute `/api/v1/...` path, while the api
 * client baseURL already ends in `/api/v1` — strip the prefix so axios
 * doesn't double it. */
function downloadPath(url: string): string {
  return url.replace(/^\/api\/v1(?=\/)/, "");
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString();
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

function ProfilePanel() {
  const me = useMe();
  const demoDataset = useDemoDataset();
  const user = me.data?.user;

  if (!user) {
    return (
      <Card>
        <p className="text-sm text-slate-500">Loading your profile…</p>
      </Card>
    );
  }

  const platformRole =
    user.platform_role === "superadmin"
      ? "Superadmin"
      : user.platform_role === "admin"
        ? "Platform admin"
        : "Member";

  return (
    <Card>
      <div className="flex items-center gap-4">
        <span
          className="brand-gradient flex size-14 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white shadow-md shadow-brand-600/25"
          aria-hidden
        >
          {initials(user.full_name) || "?"}
        </span>
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-slate-900">{user.full_name}</h3>
          <p className="truncate text-sm text-slate-500">{user.email}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <Badge variant={user.platform_role === "superadmin" ? "purple" : user.platform_role === "admin" ? "brand" : "neutral"}>
              {platformRole}
            </Badge>
            {user.is_demo || demoDataset ? (
              <Badge variant="warning">Demo account</Badge>
            ) : (
              <Badge variant="success">Standard account</Badge>
            )}
          </div>
        </div>
      </div>

      <dl className="mt-6 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Full name</dt>
          <dd className="mt-1 text-sm font-medium text-slate-800">{user.full_name}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Email</dt>
          <dd className="mt-1 text-sm font-medium text-slate-800">{user.email}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Account type</dt>
          <dd className="mt-1 text-sm font-medium text-slate-800">
            {user.is_demo ? "Demo sandbox" : "Permanent account"}
            {user.is_demo && user.expires_at && (
              <span className="block text-xs font-normal text-slate-500">
                Expires {formatDateTime(user.expires_at)}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Member since</dt>
          <dd className="mt-1 text-sm font-medium text-slate-800">
            {new Date(user.created_at).toLocaleDateString()}
          </dd>
        </div>
      </dl>

      <p className="mt-5 text-xs text-slate-400">
        Profile details are managed by your workspace admin.
      </p>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Organization
// ---------------------------------------------------------------------------

function OrganizationPanel() {
  const me = useMe();
  const toast = useToast();
  const orgId = useActiveOrganizationId();
  const members = useOrgMembers({ page: 1, pageSize: 1 });
  const [copied, setCopied] = useState(false);

  const memberships = me.data?.memberships ?? [];
  const active = memberships.find((m) => m.organization_id === orgId) ?? me.data?.active_organization ?? null;
  const memberCount = members.data?.total;

  const onCopyId = async () => {
    if (!orgId) return;
    const ok = await copyToClipboard(orgId);
    if (ok) {
      setCopied(true);
      toast.success("Workspace ID copied.");
      setTimeout(() => setCopied(false), 2000);
    } else {
      toast.info("Select the ID and copy it manually.");
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>Active workspace</CardTitle>
        <CardDescription>
          Workspace details are read-only here. To switch workspaces, use the selector in
          the header.
        </CardDescription>
        {active ? (
          <dl className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Name</dt>
              <dd className="mt-1 text-sm font-medium text-slate-800">{active.organization_name}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Slug</dt>
              <dd className="mt-1 font-mono text-sm text-slate-800">{active.organization_slug}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Your role</dt>
              <dd className="mt-1">
                <Badge
                  variant={
                    active.role === "owner"
                      ? "purple"
                      : active.role === "admin"
                        ? "brand"
                        : "neutral"
                  }
                >
                  {active.role}
                </Badge>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Members</dt>
              <dd className="mt-1 text-sm font-medium text-slate-800">
                {memberCount === undefined ? "…" : `${memberCount} ${memberCount === 1 ? "member" : "members"}`}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Workspace ID</dt>
              <dd className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700 ring-1 ring-slate-200 ring-inset">
                  {orgId ?? "—"}
                </code>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void onCopyId()}
                  disabled={!orgId}
                  icon={copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                >
                  {copied ? "Copied" : "Copy"}
                </Button>
              </dd>
            </div>
          </dl>
        ) : (
          <p className="mt-4 text-sm text-slate-500">No active workspace selected.</p>
        )}
      </Card>

      {memberships.length > 1 && (
        <Card>
          <CardTitle>Your workspaces</CardTitle>
          <CardDescription>Switch between them from the header selector.</CardDescription>
          <ul className="mt-4 divide-y divide-slate-100">
            {memberships.map((membership) => {
              const isActive = membership.organization_id === orgId;
              return (
                <li key={membership.organization_id} className="flex flex-wrap items-center gap-3 py-3">
                  <Building2 className="size-4 shrink-0 text-slate-400" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-800">
                      {membership.organization_name}
                    </p>
                    <p className="truncate font-mono text-xs text-slate-400">
                      {membership.organization_slug}
                    </p>
                  </div>
                  <Badge
                    variant={
                      membership.role === "owner"
                        ? "purple"
                        : membership.role === "admin"
                          ? "brand"
                          : "neutral"
                    }
                  >
                    {membership.role}
                  </Badge>
                  {isActive && <Badge variant="success">Active</Badge>}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Security
// ---------------------------------------------------------------------------

function deviceIcon(userAgent: string | null): typeof Laptop {
  if (!userAgent) return Laptop;
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|android|mobile/.test(ua)) return Smartphone;
  if (/tablet/.test(ua)) return MonitorSmartphone;
  return Laptop;
}

function SecurityPanel() {
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const changePassword = useChangePassword();
  const sessions = useSessions();
  const revokeSession = useRevokeSession();
  const [revokeTarget, setRevokeTarget] = useState<SessionInfo | null>(null);
  const [rootError, setRootError] = useState("");

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { current_password: "", new_password: "", confirm: "" },
  });

  const onChangePassword = async (values: ChangePasswordValues) => {
    setRootError("");
    try {
      await changePassword.mutateAsync({
        current_password: values.current_password,
        new_password: values.new_password,
      });
      toast.success("Password changed. All other sessions were signed out.");
      reset();
      void queryClient.invalidateQueries({ queryKey: ["auth", "sessions"] });
    } catch (e) {
      setRootError(errorMessage(e));
    }
  };

  const onRevoke = async () => {
    if (!revokeTarget) return;
    try {
      const result = await revokeSession.mutateAsync(revokeTarget.id);
      setRevokeTarget(null);
      if (result.was_current) {
        toast.info("This session was revoked. Please sign in again.");
        navigate("/login?reason=session-revoked", { replace: true });
      } else {
        toast.success("Session revoked.");
      }
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const sessionItems = sessions.data ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>Change password</CardTitle>
        <CardDescription>
          Changing your password signs out every other session. This device stays signed in.
        </CardDescription>
        {rootError && (
          <div className="mt-4">
            <Alert variant="error" onDismiss={() => setRootError("")}>
              {rootError}
            </Alert>
          </div>
        )}
        <form onSubmit={handleSubmit(onChangePassword)} noValidate className="mt-4 space-y-3">
          <PasswordInput
            {...register("current_password")}
            label="Current password"
            autoComplete="current-password"
            error={errors.current_password?.message}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <PasswordInput
              {...register("new_password")}
              label="New password"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              error={errors.new_password?.message}
              hint="Minimum 8 characters."
            />
            <PasswordInput
              {...register("confirm")}
              label="Confirm new password"
              autoComplete="new-password"
              error={errors.confirm?.message}
            />
          </div>
          <div className="flex justify-end">
            <Button
              type="submit"
              loading={changePassword.isPending}
              icon={<KeyRound className="size-4" aria-hidden />}
            >
              Update password
            </Button>
          </div>
        </form>
      </Card>

      <Card padded={false} className="overflow-hidden">
        <div className="px-5 pt-5 pb-2 sm:px-6">
          <CardTitle>Active sessions</CardTitle>
          <CardDescription>
            Devices currently signed in to your account. Revoke any you don't recognise.
          </CardDescription>
        </div>
        {sessions.isLoading && !sessions.data ? (
          <div className="px-5 pb-5 sm:px-6">
            <SkeletonRows rows={3} cols={3} />
          </div>
        ) : sessions.isError ? (
          <div className="px-5 pb-6 sm:px-6">
            <Alert variant="error">Couldn't load sessions. Refresh and try again.</Alert>
          </div>
        ) : sessionItems.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title="No active sessions"
            description="Sessions will appear here after you sign in."
            compact
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {sessionItems.map((session) => {
              const Icon = deviceIcon(session.user_agent);
              return (
                <li key={session.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5 sm:px-6">
                  <span
                    className="flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500"
                    aria-hidden
                  >
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-medium text-slate-800">
                      <span className="max-w-64 truncate sm:max-w-md" title={session.user_agent ?? undefined}>
                        {session.user_agent ?? "Unknown device"}
                      </span>
                      {session.current && <Badge variant="brand">Current session</Badge>}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {session.ip ?? "Unknown IP"} · created {formatDateTime(session.created_at)}
                      {session.last_used_at && <> · last used {formatDateTime(session.last_used_at)}</>}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRevokeTarget(session)}
                  >
                    Revoke
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void onRevoke()}
        title={revokeTarget?.current ? "Revoke this session?" : "Revoke session?"}
        description={
          revokeTarget?.current
            ? "This is the device you're using right now. Revoking it signs you out immediately."
            : "That device will be signed out immediately. This can't be undone — they'll need to sign in again."
        }
        confirmLabel="Revoke session"
        danger
        loading={revokeSession.isPending}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Privacy
// ---------------------------------------------------------------------------

const EXPORT_STATUS_BADGE: Record<string, "success" | "warning" | "danger" | "neutral"> = {
  completed: "success",
  pending: "warning",
  processing: "warning",
  expired: "danger",
  failed: "danger",
};

function PrivacyPanel() {
  const me = useMe();
  const toast = useToast();
  const navigate = useNavigate();
  const orgId = useActiveOrganizationId();
  const demoDataset = useDemoDataset();
  const logout = useLogout();
  const isDemo = Boolean(me.data?.user.is_demo) || demoDataset !== null;

  const exports = useExportJobs();
  const requestUserExport = useRequestUserExport();
  const requestOrgExport = useRequestOrgExport();
  const deleteAccount = useDeleteAccount();

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const myMembership = useMemo(
    () => me.data?.memberships.find((m) => m.organization_id === orgId) ?? null,
    [me.data, orgId],
  );
  const isSuperadmin = me.data?.user.platform_role === "superadmin";
  const canOrgExport =
    !isDemo &&
    (myMembership?.role === "owner" ||
      myMembership?.role === "admin" ||
      isSuperadmin);
  const myEmail = me.data?.user.email ?? "";
  const emailMatches =
    confirmEmail.trim().toLowerCase() === myEmail.toLowerCase() && myEmail.length > 0;

  const onRequestUserExport = async () => {
    try {
      await requestUserExport.mutateAsync();
      toast.success("Your data export is being prepared — download it below when ready.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onRequestOrgExport = async () => {
    try {
      await requestOrgExport.mutateAsync();
      toast.success("Workspace export requested — download it below when ready.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onDownload = async (job: ExportJob) => {
    if (!job.download_url) return;
    setDownloadingId(job.id);
    try {
      await downloadFile(
        downloadPath(job.download_url),
        `bizflow-export-${job.scope}.json`,
      );
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setDownloadingId(null);
    }
  };

  const onDeleteConfirmed = async () => {
    setDeleteError("");
    try {
      const result = await deleteAccount.mutateAsync(myEmail);
      setDeleteOpen(false);
      if (result.mode === "demo_purged") {
        toast.success("Demo account deleted.");
      } else {
        toast.success("Your account has been deleted.");
      }
      try {
        await logout.mutateAsync();
      } catch {
        /* session may already be gone — navigation still proceeds */
      }
      navigate("/login?reason=deleted", { replace: true });
    } catch (e) {
      setDeleteError(errorMessage(e));
    }
  };

  const onDeleteSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!emailMatches) {
      setDeleteError("Type your account email exactly to continue.");
      return;
    }
    setDeleteError("");
    setDeleteOpen(true);
  };

  const jobs = exports.data?.items ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>Download your data</CardTitle>
        <CardDescription>
          Exports are generated as a JSON file you can download for safekeeping. Links
          expire after a while — request a fresh export if yours has lapsed.
        </CardDescription>
        {isDemo && (
          <div className="mt-4">
            <Alert variant="warning" title="Demo mode">
              Data exports aren't available for demo accounts — the sandbox expires
              automatically and everything in it is discarded.
            </Alert>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            variant="outline"
            loading={requestUserExport.isPending}
            disabled={isDemo}
            onClick={() => void onRequestUserExport()}
            icon={<Download className="size-4" aria-hidden />}
          >
            Download my data
          </Button>
          {canOrgExport && (
            <Button
              variant="outline"
              loading={requestOrgExport.isPending}
              disabled={isDemo}
              onClick={() => void onRequestOrgExport()}
              icon={<Building2 className="size-4" aria-hidden />}
            >
              Download workspace data
            </Button>
          )}
        </div>
      </Card>

      <Card padded={false} className="overflow-hidden">
        <div className="px-5 pt-5 pb-2 sm:px-6">
          <CardTitle>Export history</CardTitle>
          <CardDescription>Exports you've requested in this account.</CardDescription>
        </div>
        {exports.isLoading && !exports.data ? (
          <div className="px-5 pb-5 sm:px-6">
            <SkeletonRows rows={3} cols={4} />
          </div>
        ) : exports.isError ? (
          <div className="px-5 pb-6 sm:px-6">
            <Alert variant="error">Couldn't load export history. Refresh and try again.</Alert>
          </div>
        ) : jobs.length === 0 ? (
          <EmptyState
            icon={Download}
            title="No exports yet"
            description="Request an export above and it will appear here."
            compact
          />
        ) : (
          <div className="nice-scroll overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-y border-slate-100 bg-slate-50/80 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  <th className="px-5 py-3">Scope</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3">Expires</th>
                  <th className="px-4 py-3 text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((job) => (
                  <tr key={job.id} className="transition-colors hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-medium text-slate-800">
                      {job.scope === "organization" ? "Workspace" : "My data"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={EXPORT_STATUS_BADGE[job.status] ?? "neutral"}>
                        {job.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-500">
                      {formatDateTime(job.created_at)}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-500">
                      {formatDateTime(job.expires_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {job.download_url ? (
                        <Button
                          variant="outline"
                          size="sm"
                          loading={downloadingId === job.id}
                          onClick={() => void onDownload(job)}
                          icon={<Download className="size-3.5" aria-hidden />}
                        >
                          Download
                        </Button>
                      ) : (
                        <span className="text-xs text-slate-400">Unavailable</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="border-red-200">
        <div className="flex items-start gap-3">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-red-500" aria-hidden />
          <div>
            <CardTitle className="text-red-700">Danger zone — delete account</CardTitle>
            <CardDescription>
              Deleting your account anonymises your permanent account (your name and email
              are scrubbed, sessions ended, workspace memberships released) or purges a
              demo sandbox outright. This can't be undone.
            </CardDescription>
          </div>
        </div>

        <Alert variant="warning" className="mt-4">
          If you're the only owner of a workspace, deletion is refused until you transfer
          ownership — promote another owner first. The server allows only a few attempts
          per minute, so take care before submitting.
        </Alert>

        {isDemo ? (
          <div className="mt-4">
            <Alert variant="info" title="Demo accounts expire automatically">
              There's nothing to delete manually — this sandbox is wiped when it expires.
            </Alert>
          </div>
        ) : (
          <form onSubmit={onDeleteSubmit} noValidate className="mt-4 space-y-3">
            <Input
              label="Type your account email to confirm"
              type="email"
              value={confirmEmail}
              onChange={(e) => {
                setConfirmEmail(e.target.value);
                setDeleteError("");
              }}
              placeholder={myEmail}
              hint={myEmail ? `Account email: ${myEmail}` : undefined}
              error={
                confirmEmail && !emailMatches
                  ? "This doesn't match your account email yet."
                  : undefined
              }
              autoComplete="off"
            />
            {deleteError && <Alert variant="error">{deleteError}</Alert>}
            <div className="flex justify-end">
              <Button
                type="submit"
                variant="danger"
                disabled={!emailMatches || deleteAccount.isPending}
                loading={deleteAccount.isPending}
              >
                Delete my account…
              </Button>
            </div>
          </form>
        )}
      </Card>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void onDeleteConfirmed()}
        title="Permanently delete your account?"
        description="This anonymises your account and ends all sessions. Workspaces you own may block deletion if you're their last owner. This action cannot be undone."
        confirmLabel="Yes, delete my account"
        danger
        loading={deleteAccount.isPending}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function SettingsPage() {
  usePageTitle("Settings — BizFlow");
  const [tab, setTab] = useState<SettingsTab>("profile");

  return (
    <AppShell title="Settings">
      <div className="space-y-5">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">Settings</h2>
          <p className="text-sm text-slate-500">
            Your profile, workspace, security and privacy controls.
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
          <nav
            aria-label="Settings sections"
            className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 card-shadow lg:flex-col lg:items-stretch lg:self-start"
          >
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors",
                  tab === item.id
                    ? "bg-ink-900 text-white shadow-md"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                )}
              >
                {item.id === "profile" && <UserRound className="size-4" aria-hidden />}
                {item.id === "organization" && <Building2 className="size-4" aria-hidden />}
                {item.id === "security" && <ShieldCheck className="size-4" aria-hidden />}
                {item.id === "privacy" && <Download className="size-4" aria-hidden />}
                {item.label}
              </button>
            ))}
          </nav>

          <div>
            {tab === "profile" && <ProfilePanel />}
            {tab === "organization" && <OrganizationPanel />}
            {tab === "security" && <SecurityPanel />}
            {tab === "privacy" && <PrivacyPanel />}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export default SettingsPage;
