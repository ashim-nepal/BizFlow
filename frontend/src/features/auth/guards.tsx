import { Navigate, Outlet, useLocation } from "react-router-dom";

import { Spinner } from "@/components/ui/Spinner";
import { useMe } from "@/features/auth/hooks";

function FullScreenLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50">
      <Spinner className="size-7 text-brand-500" label="Loading your workspace" />
    </div>
  );
}

/** Blocks unauthenticated access; remembers where the user wanted to go. */
export function RequireAuth() {
  const { data, isLoading, isError } = useMe();
  const location = useLocation();

  if (isLoading) return <FullScreenLoader />;
  if (isError) return <Navigate to="/login" replace />;
  if (!data) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

/** Superadmin-only area — regular users see the 403 page. */
export function RequireSuperadmin() {
  const { data, isLoading, isError } = useMe();

  if (isLoading) return <FullScreenLoader />;
  if (isError || !data) return <Navigate to="/login" replace />;
  if (data.user.platform_role !== "superadmin") return <Navigate to="/forbidden" replace />;
  return <Outlet />;
}

/** Platform-admin area (admin + superadmin) — the admin portal (T-272). */
export function RequirePlatformAdmin() {
  const { data, isLoading, isError } = useMe();

  if (isLoading) return <FullScreenLoader />;
  if (isError || !data) return <Navigate to="/login" replace />;
  if (data.user.platform_role !== "admin" && data.user.platform_role !== "superadmin") {
    return <Navigate to="/forbidden" replace />;
  }
  return <Outlet />;
}

/** Keeps signed-in users off the login/register pages. */
export function RedirectIfAuthed({ children }: { children: React.ReactNode }) {
  const { data, isLoading } = useMe();

  if (isLoading) return <FullScreenLoader />;
  if (data) return <Navigate to="/" replace />;
  return <>{children}</>;
}
