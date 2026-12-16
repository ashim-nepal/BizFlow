import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import { api } from "@/lib/api";
import type {
  AdminActivityList,
  AdminActivityQuery,
  AdminAnalytics,
  AdminDemoConfig,
  AdminDemoConfigUpdateInput,
  AdminDemoPurgeResult,
  AdminInfo,
  AdminOrgDetail,
  AdminOrgList,
  AdminOrgQuery,
  AdminPasswordResetResult,
  AdminStats,
  AdminUser,
  AdminUserCreated,
  AdminUserCreateInput,
  AdminUserDetail,
  AdminUserList,
  AdminUserQuery,
  AdminUserUpdateInput,
  RevokeSessionsResult,
  SuperadminPasswordChangeInput,
  TempPasswordResult,
} from "@/lib/types";

export const adminKeys = {
  stats: ["admin", "stats"] as const,
  admins: ["admin", "admins"] as const,
  demoConfig: ["admin", "demo-config"] as const,
  users: (params: AdminUserQuery) => ["admin", "users", params] as const,
  user: (id: string) => ["admin", "user", id] as const,
  userActivity: (id: string, params: AdminActivityQuery) =>
    ["admin", "user-activity", id, params] as const,
  orgs: (params: AdminOrgQuery) => ["admin", "orgs", params] as const,
  org: (id: string) => ["admin", "org", id] as const,
  activity: (params: AdminActivityQuery) => ["admin", "activity", params] as const,
  analytics: (days: number) => ["admin", "analytics", days] as const,
};

/**
 * Instant refresh (T-338): every admin mutation invalidates the whole
 * admin query tree, so lists/details/activity/analytics update the moment
 * a create/update/delete completes — no manual page refresh needed.
 */
function invalidateAdmin(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: ["admin"] });
}

/** Dashboard KPIs / timeseries / breakdowns (T-270). */
export function useAdminAnalytics(days = 30) {
  return useQuery({
    queryKey: adminKeys.analytics(days),
    queryFn: async () => {
      const { data } = await api.get<AdminAnalytics>("/admin/analytics", {
        params: { days },
      });
      return data;
    },
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useAdminStats() {
  return useQuery({
    queryKey: adminKeys.stats,
    queryFn: async () => {
      const { data } = await api.get<AdminStats>("/admin/stats");
      return data;
    },
    refetchInterval: 30_000,
  });
}

export function useAdmins() {
  return useQuery({
    queryKey: adminKeys.admins,
    queryFn: async () => {
      const { data } = await api.get<AdminInfo[]>("/admin/admins");
      return data;
    },
  });
}

export function useAdminDemoConfig() {
  return useQuery({
    queryKey: adminKeys.demoConfig,
    queryFn: async () => {
      const { data } = await api.get<AdminDemoConfig>("/admin/demo-config");
      return data;
    },
  });
}

export function useCreateAdmin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { email: string; full_name: string }) => {
      const { data } = await api.post<TempPasswordResult>("/admin/admins", input);
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useUpdateAdmin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; is_active: boolean }) => {
      const { data } = await api.patch<AdminInfo>(`/admin/admins/${input.id}`, {
        is_active: input.is_active,
      });
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useResetAdminPassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<TempPasswordResult>(`/admin/admins/${id}/reset-password`);
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useAdminUsers(params: AdminUserQuery) {
  return useQuery({
    queryKey: adminKeys.users(params),
    queryFn: async () => {
      const { data } = await api.get<AdminUserList>("/admin/users", { params });
      return data;
    },
    placeholderData: keepPreviousData,
  });
}

export function useAdminUser(id: string | null) {
  return useQuery({
    queryKey: adminKeys.user(id ?? ""),
    queryFn: async () => {
      const { data } = await api.get<AdminUserDetail>(`/admin/users/${id}`);
      return data;
    },
    enabled: Boolean(id),
  });
}

export function useCreateAdminUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AdminUserCreateInput) => {
      const { data } = await api.post<AdminUserCreated>("/admin/users", input);
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useUpdateAdminUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; values: AdminUserUpdateInput }) => {
      const { data } = await api.patch<AdminUser>(
        `/admin/users/${input.id}`,
        input.values,
      );
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useDeleteAdminUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete<{ ok: boolean; deleted: string }>(
        `/admin/users/${id}`,
      );
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useResetUserPassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<AdminPasswordResetResult>(
        `/admin/users/${id}/reset-password`,
      );
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useRevokeUserSessions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<RevokeSessionsResult>(
        `/admin/users/${id}/revoke-sessions`,
      );
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useAdminOrganizations(params: AdminOrgQuery) {
  return useQuery({
    queryKey: adminKeys.orgs(params),
    queryFn: async () => {
      const { data } = await api.get<AdminOrgList>("/admin/organizations", { params });
      return data;
    },
    placeholderData: keepPreviousData,
  });
}

/** Workspace detail: creator, owner, members, counts, recent activity (T-273). */
export function useAdminOrganization(id: string | null) {
  return useQuery({
    queryKey: adminKeys.org(id ?? ""),
    queryFn: async () => {
      const { data } = await api.get<AdminOrgDetail>(`/admin/organizations/${id}`);
      return data;
    },
    enabled: Boolean(id),
  });
}

/** Platform-wide audit feed (T-274). */
export function useAdminActivity(params: AdminActivityQuery) {
  return useQuery({
    queryKey: adminKeys.activity(params),
    queryFn: async () => {
      const { data } = await api.get<AdminActivityList>("/admin/activity", { params });
      return data;
    },
    placeholderData: keepPreviousData,
  });
}

/** One user's audit trail (user logs, T-274). */
export function useUserActivity(id: string | null, params: AdminActivityQuery = {}) {
  return useQuery({
    queryKey: adminKeys.userActivity(id ?? "", params),
    queryFn: async () => {
      const { data } = await api.get<AdminActivityList>(`/admin/users/${id}/activity`, {
        params,
      });
      return data;
    },
    enabled: Boolean(id),
  });
}

export function useDeleteOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete<{ ok: boolean; deleted: string }>(
        `/admin/organizations/${id}`,
      );
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useUpdateDemoConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AdminDemoConfigUpdateInput) => {
      const { data } = await api.patch<AdminDemoConfig>("/admin/demo-config", input);
      return data;
    },
    onSuccess: () => {
      invalidateAdmin(qc);
      void qc.invalidateQueries({ queryKey: ["auth", "demo-config"] });
    },
  });
}

export function usePurgeDemos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post<AdminDemoPurgeResult>("/admin/demo/purge");
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useChangeSuperadminPassword() {
  return useMutation({
    mutationFn: async (input: SuperadminPasswordChangeInput) => {
      const { data } = await api.post<{ ok: boolean; sessions_revoked: number }>(
        "/admin/account/password",
        input,
      );
      return data;
    },
  });
}
export function useAdminCustomers(orgId?: string) {
  return useQuery({
    queryKey: ["admin", "customers", orgId ?? ""],
    queryFn: async () => {
      const { data } = await api.get<import("@/lib/types").AdminCustomer[]>("/admin/customers", {
        params: orgId ? { organization_id: orgId } : undefined,
      });
      return data;
    },
  });
}

export function useCreateAdminCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { organization_id: string; name: string; email?: string; company?: string }) => {
      const { data } = await api.post("/admin/customers", input);
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useAdminProjects(orgId?: string, adminUserId?: string) {
  return useQuery({
    queryKey: ["admin", "projects", orgId ?? "", adminUserId ?? ""],
    queryFn: async () => {
      const { data } = await api.get<import("@/lib/types").AdminProject[]>("/admin/projects", {
        params: {
          organization_id: orgId || undefined,
          admin_user_id: adminUserId || undefined,
        },
      });
      return data;
    },
  });
}

export function useCreateAdminProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: Record<string, unknown>) => {
      const { data } = await api.post("/admin/projects", input);
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useUpdateAdminProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; values: Record<string, unknown> }) => {
      const { data } = await api.patch(`/admin/projects/${input.id}`, input.values);
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useAssignProjectMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { projectId: string; user_id: string; role?: string }) => {
      const { data } = await api.post(`/admin/projects/${input.projectId}/members`, {
        user_id: input.user_id,
        role: input.role ?? "member",
      });
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useProjectMembers(projectId: string | null) {
  return useQuery({
    queryKey: ["admin", "project-members", projectId ?? ""],
    queryFn: async () => {
      const { data } = await api.get<import("@/lib/types").AdminProjectMember[]>(
        `/admin/projects/${projectId}/members`,
      );
      return data;
    },
    enabled: Boolean(projectId),
  });
}

export function useDeleteAdminProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete(`/admin/projects/${id}`);
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useAdminOrgMembers(orgId: string | null) {
  return useQuery({
    queryKey: ["admin", "org-members", orgId ?? ""],
    queryFn: async () => {
      const { data } = await api.get<import("@/lib/types").AdminOrgMember[]>(
        `/admin/organizations/${orgId}/members`,
      );
      return data;
    },
    enabled: Boolean(orgId),
  });
}

export function useAddAdminOrgMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { orgId: string; user_id: string; role: string }) => {
      const { data } = await api.post(`/admin/organizations/${input.orgId}/members`, { user_id: input.user_id, role: input.role });
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useRemoveAdminOrgMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { orgId: string; userId: string }) => {
      const { data } = await api.delete(`/admin/organizations/${input.orgId}/members/${input.userId}`);
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useAdminTasks(orgId?: string, projectId?: string, adminUserId?: string) {
  return useQuery({
    queryKey: ["admin", "tasks", orgId ?? "", projectId ?? "", adminUserId ?? ""],
    queryFn: async () => {
      const { data } = await api.get<import("@/lib/types").AdminTask[]>("/admin/tasks", {
        params: {
          organization_id: orgId || undefined,
          project_id: projectId || undefined,
          admin_user_id: adminUserId || undefined,
        },
      });
      return data;
    },
  });
}

/** Project status history for the admin portal (T-368). */
export function useAdminProjectStatusLog(projectId: string | null) {
  return useQuery({
    queryKey: ["admin", "project-status-log", projectId ?? ""],
    queryFn: async () => {
      const { data } = await api.get<import("@/lib/types").ProjectStatusLogEntry[]>(
        `/admin/projects/${projectId}/status-log`,
      );
      return data;
    },
    enabled: Boolean(projectId),
  });
}

/** Task status history for the admin portal (T-368). */
export function useAdminTaskStatusLog(taskId: string | null) {
  return useQuery({
    queryKey: ["admin", "task-status-log", taskId ?? ""],
    queryFn: async () => {
      const { data } = await api.get<import("@/lib/types").TaskStatusLogEntry[]>(
        `/admin/tasks/${taskId}/status-log`,
      );
      return data;
    },
    enabled: Boolean(taskId),
  });
}

export function useCreateAdminTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: Record<string, unknown>) => {
      const { data } = await api.post("/admin/tasks", input);
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useUpdateAdminTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; values: Record<string, unknown> }) => {
      const { data } = await api.patch(`/admin/tasks/${input.id}`, input.values);
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

export function useAdminNotices(orgId?: string, box: "all" | "sent" | "received" = "all") {
  return useQuery({
    queryKey: ["admin", "notices", orgId ?? "", box],
    queryFn: async () => {
      const { data } = await api.get<import("@/lib/types").AdminNotice[]>("/admin/notices", {
        params: { ...(orgId ? { organization_id: orgId } : {}), box },
      });
      return data;
    },
  });
}

/** Mark an admin's personal copy of a received notice as read (shared inbox). */
export function useMarkAdminNoticeRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<import("@/lib/types").UserNotice>(`/notices/${id}/read`);
      return data;
    },
    onSuccess: () => {
      invalidateAdmin(qc);
      void qc.invalidateQueries({ queryKey: ["workflow", "notices"] });
    },
  });
}

export function useCreateAdminNotice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: Record<string, unknown>) => {
      const { data } = await api.post("/admin/notices", input);
      return data;
    },
    onSuccess: () => invalidateAdmin(qc),
  });
}

// ---------------------------------------------------------------------------
// Admin billing / collections (T-358)
// ---------------------------------------------------------------------------

export interface AdminBillingParams {
  organization_id?: string;
  admin_user_id?: string;
  project_id?: string;
  status?: string;
  sort?: string;
  q?: string;
}

export function useAdminCollections(params: AdminBillingParams = {}) {
  return useQuery({
    queryKey: ["admin", "billing-collections", params],
    queryFn: async () => {
      const { data } = await api.get<import("@/lib/types").AdminCollections>(
        "/admin/billing/collections",
        {
          params: {
            organization_id: params.organization_id || undefined,
            admin_user_id: params.admin_user_id || undefined,
            project_id: params.project_id || undefined,
          },
        },
      );
      return data;
    },
  });
}

export function useAdminInvoices(params: AdminBillingParams = {}) {
  return useQuery({
    queryKey: ["admin", "billing-invoices", params],
    queryFn: async () => {
      const { data } = await api.get<import("@/lib/types").AdminInvoice[]>("/admin/billing/invoices", {
        params: {
          organization_id: params.organization_id || undefined,
          admin_user_id: params.admin_user_id || undefined,
          project_id: params.project_id || undefined,
          status: params.status || undefined,
          sort: params.sort || undefined,
          q: params.q || undefined,
        },
      });
      return data;
    },
    placeholderData: keepPreviousData,
  });
}

export function useAdminInvoice(id: string | null) {
  return useQuery({
    queryKey: ["admin", "billing-invoice", id ?? ""],
    queryFn: async () => {
      const { data } = await api.get<import("@/lib/types").AdminInvoiceDetail>(
        `/admin/billing/invoices/${id}`,
      );
      return data;
    },
    enabled: Boolean(id),
  });
}

export function useUpdateAdminInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; values: Record<string, unknown> }) => {
      const { data } = await api.patch<import("@/lib/types").AdminInvoice>(
        `/admin/billing/invoices/${input.id}`,
        input.values,
      );
      return data;
    },
    onSuccess: () => {
      invalidateAdmin(qc);
      // Member dashboards count pending/overdue invoices — refresh them too.
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      void qc.invalidateQueries({ queryKey: ["workflow", "dashboard"] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
    },
  });
}

/** Permanent delete of a VOID invoice — superadmin only (T-362). */
export function useDeleteAdminInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete<{ ok: boolean; deleted: string }>(
        `/admin/billing/invoices/${id}`,
      );
      return data;
    },
    onSuccess: () => {
      invalidateAdmin(qc);
      void qc.invalidateQueries({ queryKey: ["billing"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      void qc.invalidateQueries({ queryKey: ["workflow", "dashboard"] });
    },
  });
}
