import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";

import { ErrorBoundary } from "@/components/feedback/ErrorBoundary";
import { ForbiddenPage, NotFoundPage } from "@/components/feedback/ErrorPages";
import { ToastProvider } from "@/components/ui/Toast";
import { AdminConsolePage } from "@/features/admin/AdminConsolePage";
import { RedirectIfAuthed, RequireAuth, RequirePlatformAdmin } from "@/features/auth/guards";
import { ForgotPasswordPage } from "@/features/auth/ForgotPasswordPage";
import { LoginPage } from "@/features/auth/LoginPage";
import { RegisterPage } from "@/features/auth/RegisterPage";
import { ResetPasswordPage } from "@/features/auth/ResetPasswordPage";
import { WorkspaceHome } from "@/features/workspace/WorkspaceHome";
import { DashboardPage } from "@/features/workspace/DashboardPage";
import { InboxPage } from "@/features/workspace/InboxPage";
import { InvoicesPage } from "@/features/workspace/InvoicesPage";
import { ProjectsPage } from "@/features/workspace/ProjectsPage";
import { TasksPage } from "@/features/workspace/TasksPage";
import { WorkspaceProvider } from "@/features/workspace/WorkspaceContext";
import { ApiError } from "@/lib/errors";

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

export function AppRouter() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ErrorBoundary>
          <BrowserRouter>
            <WorkspaceProvider>
              <Routes>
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
                <Route path="/" element={<WorkspaceHome />} />
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/tasks" element={<TasksPage />} />
                <Route path="/invoices" element={<InvoicesPage />} />
                <Route path="/inbox" element={<InboxPage />} />
                <Route path="/projects" element={<ProjectsPage />} />
              </Route>

              {/* Admin portal (platform admins + superadmins; sensitive actions superadmin-only) */}
              <Route element={<RequirePlatformAdmin />}>
                <Route path="/admin" element={<AdminConsolePage />} />
              </Route>

              {/* Explicit error pages */}
              <Route path="/forbidden" element={<ForbiddenPage />} />
              <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </WorkspaceProvider>
          </BrowserRouter>
        </ErrorBoundary>
      </ToastProvider>
    </QueryClientProvider>
  );
}
