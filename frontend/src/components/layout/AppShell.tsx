import {
  FolderKanban,
  History,
  Home,
  Inbox,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Receipt,
  Settings,
  ShieldCheck,
  Users,
  UsersRound,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { env } from "@/config/env";
import { useLogout, useMe } from "@/features/auth/hooks";
import { useAdminUsers } from "@/features/admin/hooks";
import { useUnreadCount } from "@/features/notices/hooks";
import { useActiveOrganizationId, useWorkspace } from "@/features/workspace/WorkspaceContext";
import { cn } from "@/lib/cn";

const ROLE_BADGE = {
  superadmin: { label: "Superadmin", variant: "purple" as const },
  admin: { label: "Platform admin", variant: "brand" as const },
  user: { label: "Member", variant: "neutral" as const },
};

const NAV_ITEMS = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, end: false },
  { to: "/tasks", label: "Tasks", icon: ListTodo, end: false },
  { to: "/projects", label: "Projects", icon: FolderKanban, end: false },
  { to: "/customers", label: "Customers", icon: Users, end: false },
  { to: "/invoices", label: "Invoices", icon: Receipt, end: false },
  { to: "/inbox", label: "Inbox", icon: Inbox, end: false, badge: true },
  { to: "/team", label: "Team", icon: UsersRound, end: false },
  { to: "/activity", label: "Activity", icon: History, end: false },
  { to: "/settings", label: "Settings", icon: Settings, end: false },
];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

interface CascadeAdmin {
  id: string;
  label: string;
  memberships: { organization_id: string; organization_name: string; status: string }[];
}

/**
 * Superadmin landing cascade (T-364): pick an admin user in the top nav,
 * then one of that admin's workspaces — the landing portal (home/dashboard)
 * then shows that workspace. Rendered outside the /admin console only.
 */
function SuperadminWorkspaceCascade() {
  const { data } = useMe();
  const { setSelectedOrganizationId } = useWorkspace();
  const activeOrgId = useActiveOrganizationId();
  const [adminId, setAdminId] = useState("");
  const adminUsers = useAdminUsers({ platform_role: "admin", is_active: true, page: 1, page_size: 100 });

  const me = data?.user;
  const myMemberships = (data?.memberships ?? []).map((m) => ({
    organization_id: m.organization_id,
    organization_name: m.organization_name,
    status: m.status,
  }));
  const fetched: CascadeAdmin[] = (adminUsers.data?.items ?? [])
    .filter((a) => a.id !== me?.id)
    .map((a) => ({
      id: a.id,
      label: `${a.full_name} — ${a.email}`,
      memberships: (a.memberships ?? []).map((m) => ({
        organization_id: m.organization_id,
        organization_name: m.organization_name,
        status: m.status,
      })),
    }));
  const admins: CascadeAdmin[] = [
    ...(me ? [{ id: me.id, label: `${me.full_name} (you)`, memberships: myMemberships }] : []),
    ...fetched,
  ];
  const selectedAdmin = admins.find((a) => a.id === adminId) ?? null;
  const workspaces = (selectedAdmin?.memberships ?? []).filter((m) => m.status === "active");
  const workspaceValue = workspaces.some((w) => w.organization_id === activeOrgId)
    ? (activeOrgId ?? "")
    : "";

  const selectClass =
    "h-9 max-w-36 rounded-lg border border-slate-200 bg-white px-2 text-sm font-medium text-slate-800 sm:max-w-48 disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="flex items-center gap-2">
      <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
        <span className="hidden lg:inline">Admin</span>
        <select
          aria-label="Select admin user"
          className={selectClass}
          value={adminId}
          onChange={(e) => {
            setAdminId(e.target.value);
            // Workspace must be re-picked for the new admin (cascade).
            setSelectedOrganizationId(null);
          }}
        >
          <option value="">Select admin…</option>
          {admins.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
        <span className="hidden lg:inline">Workspace</span>
        <select
          aria-label="Select workspace"
          className={selectClass}
          value={workspaceValue}
          disabled={!adminId}
          onChange={(e) => {
            if (e.target.value) setSelectedOrganizationId(e.target.value);
          }}
        >
          <option value="">{adminId ? "Select workspace…" : "Pick admin first"}</option>
          {workspaces.map((w) => (
            <option key={w.organization_id} value={w.organization_id}>
              {w.organization_name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

interface AppShellProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
}

/** Authenticated top bar shared by workspace + admin pages (T-348). */
export function AppShell({ children, title, subtitle, actions }: AppShellProps) {
  const { data } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const location = useLocation();
  const { setSelectedOrganizationId } = useWorkspace();
  const activeOrgId = useActiveOrganizationId();
  const { data: unread } = useUnreadCount();
  const unreadCount = unread?.count ?? 0;

  const user = data?.user;
  const role = user ? ROLE_BADGE[user.platform_role] : null;
  const memberships = data?.memberships ?? [];
  const activeMembership = memberships.find((m) => m.organization_id === activeOrgId);
  const isPlatformStaff = user?.platform_role === "admin" || user?.platform_role === "superadmin";
  const isSuperadmin = user?.platform_role === "superadmin";
  const onAdminRoute = location.pathname.startsWith("/admin");

  const onSwitchOrg = (organizationId: string) => {
    // Org-scoped query keys swap slices automatically — no manual invalidation.
    setSelectedOrganizationId(organizationId);
  };

  const onLogout = async () => {
    await logout.mutateAsync();
    navigate("/login?reason=logout", { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50" style={{ paddingTop: "var(--demo-banner-h, 0px)" }}>
      <header className="sticky top-[var(--demo-banner-h,0px)] z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link to="/" aria-label={`${env.appName} home`} className="shrink-0">
              <img src="/appLogo/app-full-logo.png" alt={env.appName} className="h-8 w-auto" />
            </Link>
            {title && (
              <div className="hidden items-center gap-3 border-l border-slate-200 pl-6 md:flex">
                <div>
                  <p className="text-sm leading-tight font-semibold text-slate-900">{title}</p>
                  {(subtitle ?? activeMembership?.organization_name) && (
                    <p className="text-xs leading-tight text-slate-500">
                      {subtitle ?? activeMembership?.organization_name}
                    </p>
                  )}
                </div>
              </div>
            )}
            {isSuperadmin && !onAdminRoute ? (
              <SuperadminWorkspaceCascade />
            ) : memberships.length > 1 ? (
              <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <span className="hidden sm:inline">Workspace</span>
                <select
                  aria-label="Switch workspace"
                  className="h-9 max-w-44 rounded-lg border border-slate-200 bg-white px-2 text-sm font-medium text-slate-800 sm:max-w-56"
                  value={activeOrgId ?? ""}
                  onChange={(event) => onSwitchOrg(event.target.value)}
                >
                  {memberships.map((membership) => (
                    <option key={membership.organization_id} value={membership.organization_id}>
                      {membership.organization_name}
                    </option>
                  ))}
                </select>
              </label>
            ) : memberships.length === 1 ? (
              <span className="hidden max-w-48 truncate text-xs font-medium text-slate-500 sm:inline">
                {memberships[0].organization_name}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-3">
            {actions}
            {user && (
              <div className="hidden items-center gap-3 sm:flex">
                <div className="text-right">
                  <p className="max-w-[180px] truncate text-sm leading-tight font-semibold text-slate-800">
                    {user.full_name}
                  </p>
                  {role && (
                    <Badge variant={role.variant} className="mt-0.5">
                      {role.label}
                    </Badge>
                  )}
                </div>
                <div
                  className="brand-gradient flex size-9 items-center justify-center rounded-full text-sm font-bold text-white shadow-md shadow-brand-600/25"
                  aria-hidden
                >
                  {initials(user.full_name)}
                </div>
              </div>
            )}
            <Button
              variant="outline"
              size="sm"
              loading={logout.isPending}
              onClick={onLogout}
              icon={<LogOut className="size-3.5" aria-hidden />}
            >
              Sign out
            </Button>
          </div>
        </div>

        {!onAdminRoute && (
          <div className="mx-auto max-w-6xl px-4 pb-3 sm:px-6">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-1.5 card-shadow">
              <nav className="nice-scroll flex gap-1 overflow-x-auto" aria-label="Primary">
                {NAV_ITEMS.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn(
                        "flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition-all",
                        isActive
                          ? "bg-ink-900 text-white shadow-md"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                      )
                    }
                  >
                    <item.icon className="size-4" aria-hidden />
                    {item.label}
                    {item.badge && unreadCount > 0 && (
                      <span
                        className="inline-flex min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white"
                        aria-label={`${unreadCount} unread`}
                      >
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </span>
                    )}
                  </NavLink>
                ))}
              </nav>
              <div className="flex shrink-0 items-center gap-3">
                {activeMembership && (
                  <span className="hidden max-w-40 truncate text-xs font-medium text-slate-400 xl:inline">
                    {activeMembership.organization_name}
                  </span>
                )}
                {isPlatformStaff && (
                  <Link
                    to="/admin"
                    className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
                  >
                    <ShieldCheck className="size-3.5" aria-hidden />
                    Admin portal
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      <main
        className={cn(
          "mx-auto max-w-6xl px-4 sm:px-6",
          onAdminRoute ? "py-8" : "py-6",
        )}
      >
        {children}
      </main>
    </div>
  );
}

export function PageLoading() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <Spinner className="size-7 text-brand-500" label="Loading" />
    </div>
  );
}
