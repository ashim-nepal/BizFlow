import { LogOut } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { env } from "@/config/env";
import { useLogout, useMe } from "@/features/auth/hooks";
import { getOrganizationId, setOrganizationId } from "@/lib/api";

const ROLE_BADGE = {
  superadmin: { label: "Superadmin", variant: "purple" as const },
  admin: { label: "Platform admin", variant: "brand" as const },
  user: { label: "Member", variant: "neutral" as const },
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

interface AppShellProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
}

/** Authenticated top bar shared by workspace + admin pages. */
export function AppShell({ children, title, subtitle, actions }: AppShellProps) {
  const { data } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const user = data?.user;
  const role = user ? ROLE_BADGE[user.platform_role] : null;
  const memberships = data?.memberships ?? [];
  const activeOrgId =
    getOrganizationId() ?? data?.active_organization?.organization_id ?? memberships[0]?.organization_id;

  const onSwitchOrg = (organizationId: string) => {
    setOrganizationId(organizationId);
    // Org-scoped queries must refetch against the newly selected workspace.
    void queryClient.invalidateQueries();
  };

  const onLogout = async () => {
    await logout.mutateAsync();
    navigate("/login?reason=logout", { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link to="/" aria-label={`${env.appName} home`} className="shrink-0">
              <img src="/appLogo/app-full-logo.png" alt={env.appName} className="h-8 w-auto" />
            </Link>
            {title && (
              <div className="hidden items-center gap-3 border-l border-slate-200 pl-6 md:flex">
                <div>
                  <p className="text-sm leading-tight font-semibold text-slate-900">{title}</p>
                  {subtitle && (
                    <p className="text-xs leading-tight text-slate-500">{subtitle}</p>
                  )}
                </div>
              </div>
            )}
            {memberships.length > 1 && (
              <label className="hidden items-center gap-2 text-xs font-medium text-slate-500 sm:flex">
                Workspace
                <select
                  aria-label="Switch workspace"
                  className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm font-medium text-slate-800"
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
            )}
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
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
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
