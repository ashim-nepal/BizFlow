import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";

import { ErrorBoundary } from "@/components/feedback/ErrorBoundary";
import { ForbiddenPage, NotFoundPage } from "@/components/feedback/ErrorPages";
import { Spinner } from "@/components/ui/Spinner";
import { ToastProvider } from "@/components/ui/Toast";
import { useMe } from "@/features/auth/hooks";
import { InvitePage } from "@/features/auth/InvitePage";
import { RedirectIfAuthed, RequireAuth, RequirePlatformAdmin } from "@/features/auth/guards";
import { ForgotPasswordPage } from "@/features/auth/ForgotPasswordPage";
import { LoginPage } from "@/features/auth/LoginPage";
import { RegisterPage } from "@/features/auth/RegisterPage";
import { ResetPasswordPage } from "@/features/auth/ResetPasswordPage";
import { DemoBanner } from "@/features/demo/DemoBanner";
import { DemoDataProvider } from "@/features/demo/DemoDataProvider";
import { DemoEndedPage } from "@/features/demo/DemoEndedPage";
import { WorkspaceHome } from "@/features/workspace/WorkspaceHome";
import { DashboardPage } from "@/features/workspace/DashboardPage";
import { InboxPage } from "@/features/workspace/InboxPage";
import { ProjectsPage } from "@/features/workspace/ProjectsPage";
import { TasksPage } from "@/features/workspace/TasksPage";
import { WorkspaceProvider } from "@/features/workspace/WorkspaceContext";
import { ApiError } from "@/lib/errors";

// Code-split heavy/secondary pages (T-343): admin console pulls recharts,
// invoices are large, and marketing/home modules are not needed upfront.
const LandingPage = lazy(() => import("@/features/marketing/LandingPage"));
const InvoicesPage = lazy(() => import("@/features/workspace/InvoicesPage"));
const AdminConsolePage = lazy(() => import("@/features/admin/AdminConsolePage"));
const CustomersPage = lazy(() => import("@/features/workspace/CustomersPage"));
const CustomerDetailPage = lazy(() => import("@/features/workspace/CustomerDetailPage"));
const ProjectDetailPage = lazy(() => import("@/features/workspace/ProjectDetailPage"));
const TeamPage = lazy(() => import("@/features/workspace/TeamPage"));
const ActivityPage = lazy(() => import("@/features/workspace/ActivityPage"));
const SettingsPage = lazy(() => import("@/features/workspace/SettingsPage"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Never retry client errors (401/403/404/409/422) — only transient failures.
      retry: (failureCount, error) =>
        !(error instanceof ApiError && error.status > 0 && error.status < 500) && failureCount < 2,
      // Quick refresh (T-338): short staleness + refetch on window focus so
      // lists never show stale data; mutations additionally invalidate.
      refetchOnWindowFocus: true,
      staleTime: 10_000,
    },
    mutations: { retry: false },
  },
});

function RouteFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <Spinner className="size-7 text-brand-500" label="Loading page" />
    </div>
  );
}

/**
 * Auth-aware root (T-310): signed-out visitors get the marketing landing
 * page; signed-in users get their workspace home. Keeps every existing
 * post-auth `navigate("/")` correct.
 */
function RootPage() {
  const { data, isLoading } = useMe();
  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Spinner className="size-7 text-brand-500" label="Loading BizFlow" />
      </div>
    );
  }
  return data ? <WorkspaceHome /> : <LandingPage />;
}

export function AppRouter() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ErrorBoundary>
          <BrowserRouter>
            <WorkspaceProvider>
              <DemoDataProvider>
                <DemoBanner />
                <Suspense fallback={<RouteFallback />}>
                  <Routes>
                    {/* Landing (public) / workspace home (authed) — T-310 */}
                    <Route path="/" element={<RootPage />} />
                    <Route path="/invite/:token" element={<InvitePage />} />
                    <Route path="/demo-ended" element={<DemoEndedPage />} />

                    {/* Public auth pages */}
                    <Route
                      path="/login"
                      element={
                        <RedirectIfAuthed>
                          <LoginPage />
                        </RedirectIfAuthed>
                      }
                    />
                    <Route
                      path="/register"
                      element={
                        <RedirectIfAuthed>
                          <RegisterPage />
                        </RedirectIfAuthed>
                      }
                    />
                    <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                    <Route path="/reset-password" element={<ResetPasswordPage />} />

                    {/* Authenticated workspace */}
                    <Route element={<RequireAuth />}>
                      <Route path="/dashboard" element={<DashboardPage />} />
                      <Route path="/tasks" element={<TasksPage />} />
                      <Route path="/customers" element={<CustomersPage />} />
                      <Route path="/customers/:customerId" element={<CustomerDetailPage />} />
                      <Route path="/invoices" element={<InvoicesPage />} />
                      <Route path="/inbox" element={<InboxPage />} />
                      <Route path="/projects" element={<ProjectsPage />} />
                      <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
                      <Route path="/team" element={<TeamPage />} />
                      <Route path="/activity" element={<ActivityPage />} />
                      <Route path="/settings" element={<SettingsPage />} />
                    </Route>

                    {/* Admin portal (platform admins + superadmins; sensitive actions superadmin-only) */}
                    <Route element={<RequirePlatformAdmin />}>
                      <Route path="/admin" element={<AdminConsolePage />} />
                    </Route>

                    {/* Explicit error pages */}
                    <Route path="/forbidden" element={<ForbiddenPage />} />
                    <Route path="*" element={<NotFoundPage />} />
                  </Routes>
                </Suspense>
              </DemoDataProvider>
            </WorkspaceProvider>
          </BrowserRouter>
        </ErrorBoundary>
      </ToastProvider>
    </QueryClientProvider>
  );
}
