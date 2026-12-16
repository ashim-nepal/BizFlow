import { zodResolver } from "@hookform/resolvers/zod";
import {
  ChevronLeft,
  ChevronRight,
  KeyRound,
  LogOut,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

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
  useAdminOrganizations,
  useAdminUser,
  useAdminUsers,
  useCreateAdminUser,
  useDeleteAdminUser,
  useRemoveAdminOrgMember,
  useResetUserPassword,
  useRevokeUserSessions,
  useUpdateAdminUser,
  useUserActivity,
} from "@/features/admin/hooks";
import { TempPasswordDialog } from "@/features/admin/TempPasswordDialog";
import { ExportMenu } from "@/features/admin/ExportMenu";
import { useLogout, useMe } from "@/features/auth/hooks";
import { errorMessage } from "@/lib/errors";
import { logError } from "@/lib/logger";
import { useDebouncedValue } from "@/lib/useDebouncedValue";
import type {
  AdminUser,
  AdminUserQuery,
  AdminUserUpdateInput,
  Membership,
  PlatformRole,
} from "@/lib/types";

const PAGE_SIZE = 20;

const createUserSchema = z.object({
  full_name: z.string().min(2, "Enter a full name").max(255),
  email: z.email({ message: "Enter a valid email address" }),
  password: z
    .string()
    .max(128)
    .refine((value) => value.length === 0 || value.length >= 8, "Use at least 8 characters."),
});
type CreateUserValues = z.infer<typeof createUserSchema>;

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString() : "—";
}

function formatDateTime(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "Never";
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

function roleBadge(role: PlatformRole) {
  if (role === "superadmin") return <Badge variant="purple">Superadmin</Badge>;
  if (role === "admin") return <Badge variant="brand">Admin</Badge>;
  return <Badge variant="neutral">User</Badge>;
}

interface TempState {
  email: string;
  password: string;
  selfReset: boolean;
}

/* -------------------------------------------------------------------------- */
/* Create dialog                                                              */
/* -------------------------------------------------------------------------- */

function CreateUserDialog({
  open,
  canEscalate,
  workspaces,
  onClose,
  onCreated,
}: {
  open: boolean;
  /** False for platform admins — they may only create standard users (T-272). */
  canEscalate: boolean;
  /** The caller's own workspaces (admins must enroll new users into one, T-275). */
  workspaces: Membership[];
  onClose: () => void;
  onCreated: (result: { email: string; password: string | null }) => void;
}) {
  const toast = useToast();
  const createUser = useCreateAdminUser();
  const [role, setRole] = useState<PlatformRole>("user");
  const [orgId, setOrgId] = useState("");
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<CreateUserValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { full_name: "", email: "", password: "" },
  });

  const onSubmit = async (values: CreateUserValues) => {
    try {
      const result = await createUser.mutateAsync({
        full_name: values.full_name,
        email: values.email,
        platform_role: role,
        password: values.password ? values.password : undefined,
        organization_id: canEscalate ? undefined : orgId || undefined,
      });
      onClose();
      reset();
      setRole("user");
      setOrgId("");
      onCreated({ email: result.user.email, password: result.temp_password });
      toast.success(`${result.user.email} created`);
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create a user"
      description="Create a permanent account on the platform."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
            <Button
              onClick={handleSubmit(onSubmit)}
              loading={createUser.isPending}
              disabled={!canEscalate && (!orgId || workspaces.length === 0)}
              icon={<Plus className="size-4" aria-hidden />}
            >
              Create user
            </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {errors.root?.message && <Alert variant="error">{errors.root.message}</Alert>}
        <Input
          {...register("full_name")}
          label="Full name"
          placeholder="Jane Doe"
          error={errors.full_name?.message}
          autoFocus
        />
        <Input
          {...register("email")}
          label="Email address"
          type="email"
          inputMode="email"
          placeholder="jane@company.com"
          error={errors.email?.message}
        />
        {!canEscalate && (
          <Select
            label="Workspace"
            value={orgId}
            onChange={(event) => setOrgId(event.target.value)}
            hint="Initial workspace only. More can be added from Manage user."
          >
            <option value="">Choose a workspace…</option>
            {workspaces.map((workspace) => (
              <option key={workspace.organization_id} value={workspace.organization_id}>
                {workspace.organization_name}
              </option>
            ))}
          </Select>
        )}
        <Select
          label="Platform role"
          value={role}
          onChange={(event) => setRole(event.target.value as PlatformRole)}
        >
          <option value="user">User</option>
          {canEscalate && (
            <>
              <option value="admin">Administrator</option>
              <option value="superadmin">Superadmin</option>
            </>
          )}
        </Select>
        <Input
          {...register("password")}
          label="Initial password (optional)"
          type="password"
          placeholder="Leave blank to generate one"
          hint="Leave blank and we'll generate a one-time temporary password."
          error={errors.password?.message}
        />
        <Alert variant="info">
          Standard users get a personal workspace automatically.
          {canEscalate
            ? " Administrators and superadmins are platform-level accounts without a workspace."
            : " Platform admins can only create standard user accounts; administrator roles are granted by a superadmin."}
        </Alert>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* Manage dialog                                                              */
/* -------------------------------------------------------------------------- */

function ManageUserDialog({
  user,
  isSelf,
  canManageSuperadmin,
  onClose,
}: {
  user: AdminUser;
  isSelf: boolean;
  /** False for platform admins viewing a superadmin account (T-272). */
  canManageSuperadmin: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const updateUser = useUpdateAdminUser();
  const revokeSessions = useRevokeUserSessions();
  const activity = useUserActivity(user.id, { days: 90, page: 1, page_size: 10 });
  const locked = !canManageSuperadmin && user.platform_role === "superadmin";

  const [fullName, setFullName] = useState(user.full_name);
  const [role, setRole] = useState<PlatformRole>(user.platform_role);
  const [active, setActive] = useState(user.is_active);
  const [extend, setExtend] = useState("");
  const [error, setError] = useState<string | null>(null);
  const detail = useAdminUser(user.id);
  const orgs = useAdminOrganizations({ page: 1, page_size: 100 });
  const addWorkspace = useAddAdminOrgMember();
  const removeWorkspace = useRemoveAdminOrgMember();
  const [workspaceId, setWorkspaceId] = useState("");
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const memberships = detail.data?.memberships ?? user.memberships;
  const activeWorkspaceIds = new Set(
    memberships.filter((m) => m.status === "active").map((m) => m.organization_id),
  );
  const workspaceOptions = (orgs.data?.items ?? []).filter(
    (org) => !org.archived_at && !activeWorkspaceIds.has(org.id),
  );

  const onAddWorkspace = async () => {
    if (!workspaceId) return;
    setWorkspaceError(null);
    try {
      await addWorkspace.mutateAsync({ orgId: workspaceId, user_id: user.id, role: "member" });
      setWorkspaceId("");
      await detail.refetch();
      toast.success(`${user.full_name} can now access that workspace.`);
    } catch (err) {
      setWorkspaceError(errorMessage(err));
    }
  };

  const onRemoveWorkspace = async (orgId: string, orgName: string) => {
    setWorkspaceError(null);
    try {
      await removeWorkspace.mutateAsync({ orgId, userId: user.id });
      await detail.refetch();
      toast.success(`${user.full_name} removed from ${orgName}.`);
    } catch (err) {
      setWorkspaceError(errorMessage(err));
    }
  };

  const save = async () => {
    setError(null);
    if (fullName.trim().length < 2) {
      setError("Enter a full name with at least 2 characters.");
      return;
    }
    const values: AdminUserUpdateInput = {
      full_name: fullName.trim(),
      platform_role: role,
      is_active: active,
    };
    const minutes = Number(extend);
    if (user.is_demo && extend.trim() !== "") {
      if (!Number.isFinite(minutes) || minutes < 1) {
        setError("Demo extension must be a positive number of minutes.");
        return;
      }
      values.extend_demo_minutes = Math.round(minutes);
    }
    try {
      await updateUser.mutateAsync({ id: user.id, values });
      toast.success(`${user.email} updated`);
      onClose();
    } catch (err) {
      logError("admin:update-user", err, { id: user.id });
      setError(errorMessage(err));
    }
  };

  const onRevoke = async () => {
    try {
      const result = await revokeSessions.mutateAsync(user.id);
      toast.success(
        result.revoked === 0
          ? "No active sessions to revoke"
          : `Revoked ${result.revoked} session${result.revoked === 1 ? "" : "s"}`,
      );
    } catch (err) {
      logError("admin:revoke-sessions", err, { id: user.id });
      toast.error(errorMessage(err));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Manage user"
      description={user.email}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="outline"
            onClick={onRevoke}
            loading={revokeSessions.isPending}
            disabled={isSelf || locked}
            title={isSelf ? "Revoking your own sessions signs you out" : undefined}
            icon={<LogOut className="size-4" aria-hidden />}
          >
            Revoke sessions
          </Button>
          <Button onClick={save} loading={updateUser.isPending} disabled={locked}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert variant="error">{error}</Alert>}
        {locked && (
          <Alert variant="info">
            This is a superadmin account. Only a superadmin can change it — you can still review
            its activity below.
          </Alert>
        )}
        <Input
          label="Full name"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          disabled={locked}
        />
        <Select
          label="Platform role"
          value={role}
          onChange={(event) => setRole(event.target.value as PlatformRole)}
          disabled={isSelf || locked}
          hint={
            isSelf
              ? "You can't change your own platform role."
              : locked
                ? "Superadmin accounts are managed by a superadmin."
                : undefined
          }
        >
          <option value="user">User</option>
          {canManageSuperadmin && (
            <>
              <option value="admin">Administrator</option>
              <option value="superadmin">Superadmin</option>
            </>
          )}
        </Select>
        <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700">
          <input
            type="checkbox"
            checked={active}
            onChange={(event) => setActive(event.target.checked)}
            disabled={isSelf || locked}
            className="size-4 rounded border-slate-300 accent-brand-600"
          />
          Account is active
          {isSelf && <span className="text-xs font-normal text-slate-400">(you)</span>}
        </label>

        <div className="space-y-3 border-t border-slate-100 pt-4">
          <div>
            <p className="text-sm font-semibold text-slate-800">Workspace access</p>
            <p className="text-xs text-slate-500">
              Users can be active in multiple workspaces. New memberships are assigned the member role.
            </p>
          </div>
          {workspaceError && <Alert variant="error">{workspaceError}</Alert>}
          {memberships.length === 0 && (
            <p className="text-xs text-slate-400">This user has no workspace memberships.</p>
          )}
          <div className="nice-scroll max-h-44 space-y-1.5 overflow-y-auto">
            {memberships.map((membership) => (
              <div
                key={membership.organization_id}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-800">
                    {membership.organization_name}
                  </p>
                  <p className="text-xs text-slate-500">
                    {membership.role} · {membership.status}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant={membership.status === "active" ? "success" : "danger"} dot>
                    {membership.status}
                  </Badge>
                  {membership.status === "active" && membership.role !== "owner" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={locked}
                      loading={removeWorkspace.isPending}
                      onClick={() =>
                        onRemoveWorkspace(membership.organization_id, membership.organization_name)
                      }
                    >
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {!locked && (
            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <Select
                label="Add workspace"
                value={workspaceId}
                onChange={(event) => setWorkspaceId(event.target.value)}
                hint={workspaceOptions.length === 0 ? "No more available workspaces." : undefined}
              >
                <option value="">Select workspace</option>
                {workspaceOptions.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </Select>
              <div className="self-end">
                <Button
                  onClick={onAddWorkspace}
                  disabled={!workspaceId}
                  loading={addWorkspace.isPending}
                >
                  Add as member
                </Button>
              </div>
            </div>
          )}
        </div>

        {user.is_demo && (
          <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-800">
              <Sparkles className="size-4" aria-hidden />
              Demo account
            </div>
            <p className="text-xs text-amber-700">
              Access expires {formatDateTime(user.expires_at)}. Extending resets the expiry from
              now.
            </p>
            <Input
              label="Extend access by (minutes)"
              type="number"
              min={1}
              max={1440}
              placeholder="e.g. 40"
              value={extend}
              onChange={(event) => setExtend(event.target.value)}
            />
          </div>
        )}
        <div className="space-y-2 border-t border-slate-100 pt-4">
          <p className="text-sm font-semibold text-slate-800">Recent activity</p>
          {activity.isLoading ? (
            <p className="text-xs text-slate-400">Loading logs…</p>
          ) : (activity.data?.items.length ?? 0) === 0 ? (
            <p className="text-xs text-slate-400">No recorded activity in the last 90 days.</p>
          ) : (
            <ul className="nice-scroll max-h-44 space-y-1.5 overflow-y-auto pr-1">
              {activity.data?.items.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-3 text-xs">
                  <span className="min-w-0 truncate text-slate-700">
                    {entry.action.replace(/_/g, " ")}
                    {entry.organization_name && (
                      <span className="text-slate-400"> · {entry.organization_name}</span>
                    )}
                  </span>
                  <span className="shrink-0 text-slate-400">{relativeTime(entry.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* Users tab                                                                  */
/* -------------------------------------------------------------------------- */

export function UsersTab() {
  const toast = useToast();
  const me = useMe();
  const selfId = me.data?.user.id;
  const isSuperadmin = me.data?.user.platform_role === "superadmin";
  const logout = useLogout();
  const [now] = useState(() => Date.now());

  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [roleFilter, setRoleFilter] = useState<"" | PlatformRole>("");
  const [demoFilter, setDemoFilter] = useState<"" | "yes" | "no">("");
  const [statusFilter, setStatusFilter] = useState<"" | "active" | "inactive">("");
  const [page, setPage] = useState(1);

  // Live search (T-338): typing updates results automatically (debounced).
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300);
  const [prevDebounced, setPrevDebounced] = useState(debouncedSearch);
  if (debouncedSearch !== prevDebounced) {
    setPrevDebounced(debouncedSearch);
    setQ(debouncedSearch);
    setPage(1);
  }

  const params = useMemo<AdminUserQuery>(
    () => ({
      q: q || undefined,
      platform_role: roleFilter || undefined,
      is_demo: demoFilter === "" ? undefined : demoFilter === "yes",
      is_active: statusFilter === "" ? undefined : statusFilter === "active",
      page,
      page_size: PAGE_SIZE,
    }),
    [q, roleFilter, demoFilter, statusFilter, page],
  );

  const list = useAdminUsers(params);
  const deleteUser = useDeleteAdminUser();
  const resetPassword = useResetUserPassword();

  const [createOpen, setCreateOpen] = useState(false);
  const [manageTarget, setManageTarget] = useState<AdminUser | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);
  const [temp, setTemp] = useState<TempState | null>(null);

  const onSearch = (event: FormEvent) => {
    event.preventDefault(); // live search handles updates; Enter just submits
  };

  const onReset = async () => {
    if (!resetTarget) return;
    try {
      const result = await resetPassword.mutateAsync(resetTarget.id);
      setResetTarget(null);
      setTemp({
        email: result.user.email,
        password: result.temp_password,
        selfReset: result.self_reset,
      });
      if (!result.self_reset) {
        toast.success(`Password reset for ${result.user.email}`);
      }
    } catch (error) {
      logError("admin:reset-user-password", error, { id: resetTarget.id });
      toast.error(errorMessage(error));
    }
  };

  const onDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteUser.mutateAsync(deleteTarget.id);
      toast.success(`${deleteTarget.email} deleted`);
      setDeleteTarget(null);
    } catch (error) {
      logError("admin:delete-user", error, { id: deleteTarget.id });
      toast.error(errorMessage(error));
    }
  };

  const closeTemp = () => {
    const wasSelfReset = temp?.selfReset ?? false;
    setTemp(null);
    if (wasSelfReset) {
      logout.mutate();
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">All users</h2>
          <p className="text-sm text-slate-500">
            {isSuperadmin
              ? "Every account on the platform — users, administrators, superadmins and demos."
              : "Users enrolled in your workspaces."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportMenu
            resource="users"
            label="Export"
            filters={{
              q,
              platform_role: roleFilter || undefined,
              is_demo: demoFilter === "yes" ? true : demoFilter === "no" ? false : undefined,
              is_active: statusFilter === "active" ? true : statusFilter === "inactive" ? false : undefined,
            }}
          />
          <Button
            onClick={() => setCreateOpen(true)}
            icon={<Plus className="size-4" aria-hidden />}
          >
            Create user
          </Button>
        </div>
      </div>

      <Card>
        <form onSubmit={onSearch} className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <Input
            containerClassName="flex-1"
            label="Search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search by name or email"
            icon={<Search className="size-4" aria-hidden />}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Select
              label="Role"
              value={roleFilter}
              onChange={(event) => {
                setRoleFilter(event.target.value as "" | PlatformRole);
                setPage(1);
              }}
            >
              <option value="">Any role</option>
              <option value="user">User</option>
              <option value="admin">Admin</option>
              <option value="superadmin">Superadmin</option>
            </Select>
            <Select
              label="Account type"
              value={demoFilter}
              onChange={(event) => {
                setDemoFilter(event.target.value as "" | "yes" | "no");
                setPage(1);
              }}
            >
              <option value="">All accounts</option>
              <option value="no">Permanent</option>
              <option value="yes">Demo</option>
            </Select>
            <Select
              label="Status"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as "" | "active" | "inactive");
                setPage(1);
              }}
            >
              <option value="">Any status</option>
              <option value="active">Active</option>
              <option value="inactive">Deactivated</option>
            </Select>
          </div>
        </form>
      </Card>

      {list.isError && (
        <Alert variant="error">Couldn't load users. Refresh and try again.</Alert>
      )}

      <Card padded={false} className="overflow-hidden">
        <div className="nice-scroll overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <th className="px-5 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Workspaces</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3">Last sign-in</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((user) => {
                const isSelf = user.id === selfId;
                const expired =
                  user.is_demo && user.expires_at
                    ? new Date(user.expires_at).getTime() <= now
                    : false;
                const firstMembership = user.memberships[0];
                return (
                  <tr key={user.id} className="transition-colors hover:bg-slate-50/60">
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-semibold text-slate-900">{user.full_name}</p>
                        {isSelf && <Badge variant="brand">You</Badge>}
                        {user.is_demo && <Badge variant="warning">Demo</Badge>}
                      </div>
                      <p className="text-xs text-slate-500">{user.email}</p>
                      {user.is_demo && (
                        <p className="mt-0.5 text-xs text-amber-700">
                          {expired ? "Expired" : "Expires"} {formatDateTime(user.expires_at)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5">{roleBadge(user.platform_role)}</td>
                    <td className="px-4 py-3.5">
                      {firstMembership ? (
                        <div>
                          <p className="text-slate-700">{firstMembership.organization_name}</p>
                          {user.memberships.length > 1 && (
                            <p className="text-xs text-slate-400">
                              +{user.memberships.length - 1} more
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">No workspace</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge variant={user.is_active ? "success" : "danger"} dot>
                        {user.is_active ? "Active" : "Deactivated"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">
                      {formatDate(user.created_at)}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">
                      {formatDateTime(user.last_login_at)}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setManageTarget(user)}
                          aria-label={`Manage ${user.email}`}
                          title="Manage user"
                          icon={<Pencil className="size-4" aria-hidden />}
                        />
                        {isSuperadmin || user.platform_role !== "superadmin" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setResetTarget(user)}
                            aria-label={`Reset password for ${user.email}`}
                            title="Reset password"
                            icon={<KeyRound className="size-4" aria-hidden />}
                          />
                        ) : null}
                        {isSuperadmin && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDeleteTarget(user)}
                            disabled={isSelf}
                            aria-label={`Delete ${user.email}`}
                            title={isSelf ? "You can't delete your own account" : "Delete user"}
                            icon={<Trash2 className="size-4 text-red-500" aria-hidden />}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {items.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-500">
                    No users match these filters.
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

      <CreateUserDialog
        open={createOpen}
        canEscalate={isSuperadmin}
        workspaces={me.data?.memberships ?? []}
        onClose={() => setCreateOpen(false)}
        onCreated={({ email, password }) => {
          if (password) {
            setTemp({ email, password, selfReset: false });
          }
        }}
      />

      {manageTarget && (
        <ManageUserDialog
          key={manageTarget.id}
          user={manageTarget}
          isSelf={manageTarget.id === selfId}
          canManageSuperadmin={isSuperadmin}
          onClose={() => setManageTarget(null)}
        />
      )}

      <Dialog
        open={resetTarget !== null}
        onClose={() => setResetTarget(null)}
        title="Reset password?"
        description={resetTarget?.email}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setResetTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={resetPassword.isPending}
              onClick={onReset}
              icon={<KeyRound className="size-4" aria-hidden />}
            >
              Reset password
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">
          A new temporary password will be generated and shown once. Every session for this account
          is revoked immediately.
          {resetTarget?.id === selfId && (
            <span className="mt-2 block font-semibold text-red-600">
              This is your own account — you will be signed out.
            </span>
          )}
        </p>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Delete user?"
        description={deleteTarget?.email}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleteUser.isPending}
              onClick={onDelete}
              icon={<Trash2 className="size-4" aria-hidden />}
            >
              Delete user
            </Button>
          </>
        }
      >
        <Alert variant="error" title="This cannot be undone">
          The account, its sessions and its workspace memberships are removed permanently. Workspace
          data owned by the organization is not deleted.
        </Alert>
      </Dialog>

      {temp && (
        <TempPasswordDialog
          email={temp.email}
          password={temp.password}
          onClose={closeTemp}
          title={temp.selfReset ? "Your password was reset" : "Temporary password created"}
          note={
            temp.selfReset
              ? "You have been signed out of all sessions. Copy this password, then sign in again."
              : undefined
          }
        />
      )}
    </div>
  );
}
