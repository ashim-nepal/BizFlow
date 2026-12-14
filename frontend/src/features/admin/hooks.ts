import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { api } from "@/lib/api";
import type {
  AdminAnalytics,
  AdminDemoConfig,
  AdminDemoConfigUpdateInput,
  AdminDemoPurgeResult,
  AdminInfo,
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
  orgs: (params: AdminOrgQuery) => ["admin", "orgs", params] as const,
  analytics: (days: number) => ["admin", "analytics", days] as const,
};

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
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: adminKeys.admins });
      void qc.invalidateQueries({ queryKey: adminKeys.stats });
    },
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
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: adminKeys.admins });
      void qc.invalidateQueries({ queryKey: adminKeys.stats });
    },
  });
}

export function useResetAdminPassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<TempPasswordResult>(`/admin/admins/${id}/reset-password`);
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: adminKeys.admins });
    },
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
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
      void qc.invalidateQueries({ queryKey: adminKeys.stats });
      void qc.invalidateQueries({ queryKey: ["admin", "orgs"] });
    },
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
    onSuccess: (_data, variables) => {
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
      void qc.invalidateQueries({ queryKey: adminKeys.user(variables.id) });
      void qc.invalidateQueries({ queryKey: adminKeys.admins });
      void qc.invalidateQueries({ queryKey: adminKeys.stats });
    },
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
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
      void qc.invalidateQueries({ queryKey: adminKeys.stats });
      void qc.invalidateQueries({ queryKey: ["admin", "orgs"] });
    },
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
    onSuccess: (_data, id) => {
      void qc.invalidateQueries({ queryKey: adminKeys.user(id) });
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
    },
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
    onSuccess: (_data, id) => {
      void qc.invalidateQueries({ queryKey: adminKeys.user(id) });
      void qc.invalidateQueries({ queryKey: adminKeys.stats });
    },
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

export function useDeleteOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete<{ ok: boolean; deleted: string }>(
        `/admin/organizations/${id}`,
      );
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "orgs"] });
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
      void qc.invalidateQueries({ queryKey: adminKeys.stats });
    },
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
      void qc.invalidateQueries({ queryKey: adminKeys.demoConfig });
      void qc.invalidateQueries({ queryKey: ["auth", "demo-config"] });
      void qc.invalidateQueries({ queryKey: adminKeys.stats });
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
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: adminKeys.demoConfig });
      void qc.invalidateQueries({ queryKey: adminKeys.stats });
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
    },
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
