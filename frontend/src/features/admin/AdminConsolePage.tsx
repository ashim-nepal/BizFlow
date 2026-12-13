import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Building2,
  ClipboardCopy,
  KeyRound,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Timer,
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
import {
  useAdminDemoConfig,
  useAdmins,
  useAdminStats,
  useCreateAdmin,
  useResetAdminPassword,
  useUpdateAdmin,
} from "@/features/admin/hooks";
import { errorMessage } from "@/lib/errors";
import { logError } from "@/lib/logger";
import type { AdminInfo, TempPasswordResult } from "@/lib/types";
import { usePageTitle } from "@/lib/usePageTitle";

type TabId = "overview" | "admins" | "demo";

const TABS: { id: TabId; label: string; icon: typeof Users }[] = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "admins", label: "Administrators", icon: ShieldCheck },
  { id: "demo", label: "Demo & signup", icon: Sparkles },
];

const createAdminSchema = z.object({
  full_name: z.string().min(2, "Enter a full name").max(255),
  email: z.email({ message: "Enter a valid email address" }),
});
type CreateAdminValues = z.infer<typeof createAdminSchema>;

/* -------------------------------------------------------------------------- */
/* Stat cards                                                                 */
/* -------------------------------------------------------------------------- */

interface StatCardProps {
  label: string;
  value: number | undefined;
  hint: string;
  icon: typeof Users;
  tone: "brand" | "emerald" | "violet" | "amber" | "cyan" | "rose";
}

const TONES: Record<StatCardProps["tone"], { bg: string; fg: string }> = {
  brand: { bg: "bg-brand-50", fg: "text-brand-600" },
  emerald: { bg: "bg-emerald-50", fg: "text-emerald-600" },
  violet: { bg: "bg-violet-50", fg: "text-violet-600" },
  amber: { bg: "bg-amber-50", fg: "text-amber-600" },
  cyan: { bg: "bg-cyan-50", fg: "text-cyan-600" },
  rose: { bg: "bg-rose-50", fg: "text-rose-600" },
};

function StatCard({ label, value, hint, icon: Icon, tone }: StatCardProps) {
  const colors = TONES[tone];
  return (
    <Card className="transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
            {value ?? "—"}
          </p>
          <p className="mt-1 text-xs text-slate-400">{hint}</p>
        </div>
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${colors.bg}`}>
          <Icon className={`size-5 ${colors.fg}`} aria-hidden />
        </span>
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Temp password dialog (shown exactly once)                                  */
/* -------------------------------------------------------------------------- */

function TempPasswordDialog({
  result,
  onClose,
}: {
  result: TempPasswordResult | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  if (!result) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result.temp_password);
      setCopied(true);
      toast.success("Temporary password copied to clipboard");
      window.setTimeout(() => setCopied(false), 2500);
    } catch (error) {
      logError("admin:copy-password", error);
      toast.error("Couldn't access the clipboard — select and copy manually.");
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Temporary password created"
      description={`Sign-in details for ${result.user.email}`}
      footer={
        <Button onClick={onClose} variant={copied ? "primary" : "outline"}>
          {copied ? "Done" : "I've copied it"}
        </Button>
      }
    >
      <div className="space-y-4">
        <Alert variant="warning" title="Copy it now">
          This password is shown <strong>only once</strong>. Share it with the administrator over a
          secure channel and ask them to change it after first sign-in.
        </Alert>
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <code className="flex-1 font-mono text-sm font-semibold break-all text-slate-900 select-all">
            {result.temp_password}
          </code>
          <Button
            size="sm"
            variant="outline"
            onClick={copy}
            icon={<ClipboardCopy className="size-3.5" aria-hidden />}
          >
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <p className="text-xs text-slate-500">
          The account is active immediately. All of this user's sessions are revoked when you reset
          a password from this console.
        </p>
      </div>
    </Dialog>
  );
}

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
        <div className="overflow-x-auto">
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

      <TempPasswordDialog result={tempResult} onClose={() => setTempResult(null)} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Overview tab                                                               */
/* -------------------------------------------------------------------------- */

function OverviewTab() {
  const stats = useAdminStats();

  if (stats.isLoading) return <PageLoading />;
  if (stats.isError) {
    return <Alert variant="error">Couldn't load platform statistics. Refresh and try again.</Alert>;
  }

  const data = stats.data;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">Platform overview</h2>
        <p className="text-sm text-slate-500">Live counters across all workspaces.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total users"
          value={data?.users_total}
          hint={`${data?.users_active ?? 0} active`}
          icon={Users}
          tone="brand"
        />
        <StatCard
          label="Workspaces"
          value={data?.organizations_total}
          hint="Organizations on the platform"
          icon={Building2}
          tone="cyan"
        />
        <StatCard
          label="Administrators"
          value={data?.admins_total}
          hint="Platform-level admin accounts"
          icon={ShieldCheck}
          tone="violet"
        />
        <StatCard
          label="Active sessions"
          value={data?.sessions_active}
          hint="Live signed-in sessions"
          icon={Server}
          tone="emerald"
        />
        <StatCard
          label="Demos running"
          value={data?.demos_active}
          hint="Unexpired demo accounts"
          icon={Sparkles}
          tone="amber"
        />
        <StatCard
          label="Expired demos"
          value={data?.demos_expired_unswept}
          hint="Awaiting the sweeper task"
          icon={Timer}
          tone="rose"
        />
        <StatCard
          label="Active users"
          value={data?.users_active}
          hint="Not deactivated"
          icon={UserCheck}
          tone="emerald"
        />
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Demo & signup tab                                                          */
/* -------------------------------------------------------------------------- */

function DemoTab() {
  const config = useAdminDemoConfig();
  const qc = useQueryClient();

  if (config.isLoading) return <PageLoading />;
  if (config.isError || !config.data) {
    return <Alert variant="error">Couldn't load demo settings. Refresh and try again.</Alert>;
  }

  const data = config.data;
  const rows: Array<{ label: string; value: string }> = [
    { label: "Demo mode", value: data.enabled ? "Enabled" : "Disabled" },
    { label: "Demo session TTL", value: `${data.ttl_minutes} minutes` },
    { label: "Concurrent demo cap", value: `${data.max_active} active accounts` },
    { label: "Per-IP creation limit", value: `${data.max_per_ip_per_hour} per hour` },
    { label: "Self-signup mode", value: data.self_signup_mode },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">
            Demo &amp; signup settings
          </h2>
          <p className="text-sm text-slate-500">
            Effective values read from the server configuration (read-only in this build).
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void qc.invalidateQueries({ queryKey: ["admin", "demo-config"] })}
          icon={<RefreshCw className="size-3.5" aria-hidden />}
        >
          Refresh
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {rows.map((row) => (
          <Card key={row.label} className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-500">{row.label}</p>
              <p className="mt-1 text-lg font-semibold tracking-tight text-slate-900">
                {row.value}
              </p>
            </div>
          </Card>
        ))}
      </div>

      <Alert variant="info">
        Runtime toggles and the demo sweeper arrive with the demo-system task batch (T-230–T-237).
        Changing these values today requires updating <code className="font-mono">backend/.env</code>{" "}
        and restarting the API.
      </Alert>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

export function AdminConsolePage() {
  usePageTitle("Superadmin console — BizFlow");
  const [tab, setTab] = useState<TabId>("overview");

  return (
    <AppShell title="Superadmin console" subtitle="Platform-wide administration">
      <div className="mb-6 flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 card-shadow">
        {TABS.map((item) => {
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
            </button>
          );
        })}
      </div>

      <div className="animate-fade-in" key={tab}>
        {tab === "overview" && <OverviewTab />}
        {tab === "admins" && <AdministratorsTab />}
        {tab === "demo" && <DemoTab />}
      </div>
    </AppShell>
  );
}

export default AdminConsolePage;
