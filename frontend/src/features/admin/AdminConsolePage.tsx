import {
  Activity,
  BriefcaseBusiness,
  Building2,
  KeyRound,
  Megaphone,
  Receipt,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";

import { PageLoading, AppShell } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/toast-context";
import { AccountSecurityTab } from "@/features/admin/AccountSecurityTab";
import { ActivityTab } from "@/features/admin/ActivityTab";
import { DemoTab } from "@/features/admin/DemoTab";
import {
  useAdmins,
  useCreateAdmin,
  useResetAdminPassword,
  useUpdateAdmin,
} from "@/features/admin/hooks";
import { ManagementTab } from "@/features/admin/ManagementTab";
import { BillingTab } from "@/features/admin/BillingTab";
import { NoticesTab } from "@/features/admin/NoticesTab";
import { useUnreadCount } from "@/features/notices/hooks";
import { OverviewTab } from "@/features/admin/OverviewTab";
import { OrgOverviewTab } from "@/features/admin/OrgOverviewTab";
import { OrganizationsTab } from "@/features/admin/OrganizationsTab";
import { SecurityTab } from "@/features/admin/SecurityTab";
import { TempPasswordDialog } from "@/features/admin/TempPasswordDialog";
import { UsersTab } from "@/features/admin/UsersTab";
import { useMe } from "@/features/auth/hooks";
import { errorMessage } from "@/lib/errors";
import { logError } from "@/lib/logger";
import type { AdminInfo, TempPasswordResult } from "@/lib/types";
import { usePageTitle } from "@/lib/usePageTitle";

type TabId = "overview" | "users" | "admins" | "organizations" | "management" | "billing" | "notices" | "activity" | "demo" | "security";

interface TabDef {
  id: TabId;
  label: string;
  icon: typeof Users;
  /** Superadmin-only areas stay hidden for platform admins (T-272). */
  superadminOnly?: boolean;
}

const TABS: TabDef[] = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "users", label: "Users", icon: Users },
  { id: "admins", label: "Administrators", icon: ShieldCheck, superadminOnly: true },
  { id: "organizations", label: "Workspaces", icon: Building2 },
  { id: "management", label: "Projects & tasks", icon: BriefcaseBusiness },
  { id: "billing", label: "Billing & collections", icon: Receipt },
  { id: "notices", label: "Notices & letters", icon: Megaphone },
  { id: "activity", label: "Activity logs", icon: ScrollText },
  { id: "demo", label: "Demo & signup", icon: Sparkles, superadminOnly: true },
  { id: "security", label: "Security", icon: KeyRound },
];

const createAdminSchema = z.object({
  full_name: z.string().min(2, "Enter a full name").max(255),
  email: z.email({ message: "Enter a valid email address" }),
});
type CreateAdminValues = z.infer<typeof createAdminSchema>;

/* -------------------------------------------------------------------------- */
/* Administrators tab                                                         */
/* -------------------------------------------------------------------------- */

function AdministratorsTab() {
  const toast = useToast();
  const admins = useAdmins();
  const createAdmin = useCreateAdmin();
  const updateAdmin = useUpdateAdmin();
  const resetPassword = useResetAdminPassword();

  const [createOpen, setCreateOpen] = useState(false);
  const [tempResult, setTempResult] = useState<TempPasswordResult | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<AdminInfo | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    reset: resetForm,
    formState: { errors },
  } = useForm<CreateAdminValues>({
    resolver: zodResolver(createAdminSchema),
    defaultValues: { full_name: "", email: "" },
  });

  const onCreate = async (values: CreateAdminValues) => {
    try {
      const result = await createAdmin.mutateAsync(values);
      setCreateOpen(false);
      resetForm();
      setTempResult(result);
      toast.success(`Administrator ${result.user.email} created`);
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  };

  const onToggleActive = async (admin: AdminInfo) => {
    try {
      await updateAdmin.mutateAsync({ id: admin.id, is_active: !admin.is_active });
      toast.success(
        admin.is_active
          ? `${admin.email} deactivated — their sessions were revoked`
          : `${admin.email} reactivated`,
      );
      setConfirmTarget(null);
    } catch (error) {
      logError("admin:toggle-active", error, { id: admin.id });
      toast.error(errorMessage(error));
    }
  };

  const onResetPassword = async (admin: AdminInfo) => {
    try {
      const result = await resetPassword.mutateAsync(admin.id);
      setConfirmTarget(null);
      setTempResult(result);
    } catch (error) {
      logError("admin:reset-password", error, { id: admin.id });
      toast.error(errorMessage(error));
    }
  };

  if (admins.isLoading) return <PageLoading />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">
            Platform administrators
          </h2>
          <p className="text-sm text-slate-500">
            Admins manage accounts and provisioning across every workspace.
          </p>
        </div>
        <Button
          onClick={() => setCreateOpen(true)}
          icon={<UserPlus className="size-4" aria-hidden />}
        >
          Create administrator
        </Button>
      </div>

      {admins.isError && (
        <Alert variant="error">Couldn't load administrators. Refresh and try again.</Alert>
      )}

      <Card padded={false} className="overflow-hidden">
        <div className="nice-scroll overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <th className="px-5 py-3">Administrator</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3">Last sign-in</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {admins.data?.map((admin) => (
                <tr key={admin.id} className="transition-colors hover:bg-slate-50/60">
                  <td className="px-5 py-3.5">
                    <p className="font-semibold text-slate-900">{admin.full_name}</p>
                    <p className="text-xs text-slate-500">{admin.email}</p>
                  </td>
                  <td className="px-4 py-3.5">
                    <Badge variant={admin.platform_role === "superadmin" ? "purple" : "brand"}>
                      {admin.platform_role === "superadmin" ? "Superadmin" : "Admin"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3.5">
                    <Badge variant={admin.is_active ? "success" : "danger"} dot>
                      {admin.is_active ? "Active" : "Deactivated"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-slate-500">
                    {new Date(admin.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-slate-500">
                    {admin.last_login_at
                      ? new Date(admin.last_login_at).toLocaleString()
                      : "Never"}
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirmTarget(admin)}
                        icon={<RefreshCw className="size-3.5" aria-hidden />}
                        title="Reset password"
                      >
                        Reset
                      </Button>
                      <Button
                        size="sm"
                        variant={admin.is_active ? "danger" : "outline"}
                        onClick={() => setConfirmTarget(admin)}
                        icon={
                          admin.is_active ? (
                            <UserX className="size-3.5" aria-hidden />
                          ) : (
                            <UserCheck className="size-3.5" aria-hidden />
                          )
                        }
                      >
                        {admin.is_active ? "Deactivate" : "Reactivate"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {admins.data?.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-sm text-slate-500">
                    No administrator accounts yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Create dialog */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create administrator"
        description="They'll receive a temporary password you can copy once."
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmit(onCreate)}
              loading={createAdmin.isPending}
              icon={<UserPlus className="size-4" aria-hidden />}
            >
              Create
            </Button>
          </>
        }
      >
        <form onSubmit={handleSubmit(onCreate)} className="space-y-4">
          {errors.root?.message && <Alert variant="error">{errors.root.message}</Alert>}
          <Input
            {...register("full_name")}
            label="Full name"
            placeholder="Jane Admin"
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
          {/* Enter-to-submit support without a visible duplicate button */}
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>
      </Dialog>

      {/* Confirm activate/deactivate/reset */}
      <Dialog
        open={confirmTarget !== null}
        onClose={() => setConfirmTarget(null)}
        title={
          confirmTarget?.is_active
            ? "Reset or deactivate?"
            : "Reactivate administrator?"
        }
        description={confirmTarget?.email}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmTarget(null)}>
              Cancel
            </Button>
            {confirmTarget?.is_active ? (
              <>
                <Button
                  variant="outline"
                  loading={resetPassword.isPending}
                  onClick={() => confirmTarget && onResetPassword(confirmTarget)}
                  icon={<KeyRound className="size-4" aria-hidden />}
                >
                  Reset password
                </Button>
                <Button
                  variant="danger"
                  loading={updateAdmin.isPending}
                  onClick={() => confirmTarget && onToggleActive(confirmTarget)}
                  icon={<UserX className="size-4" aria-hidden />}
                >
                  Deactivate
                </Button>
              </>
            ) : (
              <Button
                loading={updateAdmin.isPending}
                onClick={() => confirmTarget && onToggleActive(confirmTarget)}
                icon={<UserCheck className="size-4" aria-hidden />}
              >
                Reactivate
              </Button>
            )}
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">
          {confirmTarget?.is_active ? (
            <>
              <strong>Deactivating</strong> revokes every active session and blocks sign-in until
              reactivated. <strong>Resetting the password</strong> also revokes all sessions and
              issues a new temporary password.
            </>
          ) : (
            "The administrator will be able to sign in with their current password again."
          )}
        </p>
      </Dialog>

      <TempPasswordDialog
        email={tempResult?.user.email ?? null}
        password={tempResult?.temp_password ?? null}
        onClose={() => setTempResult(null)}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */

export function AdminConsolePage() {
  usePageTitle("Admin console — BizFlow");
  const { data } = useMe();
  const isSuperadmin = data?.user.platform_role === "superadmin";
  const [tab, setTab] = useState<TabId>("overview");
  const { data: unread } = useUnreadCount();
  const unreadCount = unread?.count ?? 0;
  const visibleTabs = TABS.filter((item) => !item.superadminOnly || isSuperadmin);

  return (
    <AppShell
      title={isSuperadmin ? "Superadmin console" : "Admin console"}
      subtitle={isSuperadmin ? "Platform-wide administration" : "Platform operations"}
    >
      <div className="mb-6 flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 card-shadow">
        {visibleTabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "flex items-center gap-2 rounded-lg bg-ink-900 px-4 py-2 text-sm font-semibold text-white shadow-md transition-all"
                  : "flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
              }
            >
              <item.icon className="size-4" aria-hidden />
              {item.label}
              {item.id === "notices" && unreadCount > 0 && (
                <span
                  className="ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white"
                  aria-label={`${unreadCount} unread`}
                >
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="animate-fade-in" key={tab}>
        {tab === "overview" &&
          (isSuperadmin ? <OverviewTab /> : <OrgOverviewTab />)}
        {tab === "users" && <UsersTab />}
        {tab === "admins" && isSuperadmin && <AdministratorsTab />}
        {tab === "organizations" && <OrganizationsTab />}
        {tab === "management" && <ManagementTab />}
        {tab === "billing" && <BillingTab />}
        {tab === "notices" && <NoticesTab />}
        {tab === "activity" && <ActivityTab />}
        {tab === "demo" && isSuperadmin && <DemoTab />}
        {tab === "security" &&
          (isSuperadmin ? <SecurityTab /> : <AccountSecurityTab />)}
      </div>
    </AppShell>
  );
}

export default AdminConsolePage;
