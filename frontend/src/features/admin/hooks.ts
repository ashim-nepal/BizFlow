import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";
import type {
  AdminDemoConfig,
  AdminInfo,
  AdminStats,
  TempPasswordResult,
} from "@/lib/types";

export const adminKeys = {
  stats: ["admin", "stats"] as const,
  admins: ["admin", "admins"] as const,
  demoConfig: ["admin", "demo-config"] as const,
};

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
