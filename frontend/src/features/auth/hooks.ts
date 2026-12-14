import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, getOrganizationId, resetCsrfToken, setOrganizationId } from "@/lib/api";
import { ApiError, errorMessage } from "@/lib/errors";
import type { AuthContext, PublicDemoConfig } from "@/lib/types";

export const authKeys = {
  me: ["auth", "me"] as const,
  demoConfig: ["auth", "demo-config"] as const,
};

async function fetchMe(): Promise<AuthContext | null> {
  try {
    const { data } = await api.get<AuthContext>("/auth/me", { silentError: true });
    return data;
  } catch (error) {
    // 401 simply means "not signed in" — not an error worth retrying/logging.
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export function useMe() {
  const query = useQuery({
    queryKey: authKeys.me,
    queryFn: fetchMe,
    staleTime: 60_000,
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status < 500) && failureCount < 2,
  });

  // Keep the X-Organization-Id selection in sync with the signed-in user's
  // verified memberships (T-241): default to the active (first) workspace,
  // drop a stale selection the user no longer belongs to. Superadmins may
  // keep any selected workspace (platform bypass on the backend).
  const me = query.data;
  useEffect(() => {
    if (!me) return;
    const ids = me.memberships.map((m) => m.organization_id);
    const current = getOrganizationId();
    const isSuperadmin = me.user.platform_role === "superadmin";
    if (current && !ids.includes(current) && !isSuperadmin) {
      setOrganizationId(me.active_organization?.organization_id ?? ids[0] ?? null);
    } else if (!current) {
      setOrganizationId(me.active_organization?.organization_id ?? ids[0] ?? null);
    }
  }, [me]);

  return query;
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { email: string; password: string }) => {
      const { data } = await api.post<AuthContext>("/auth/login", input);
      return data;
    },
    onSuccess: (data) => {
      qc.setQueryData(authKeys.me, data);
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await api.post("/auth/logout");
    },
    onSettled: () => {
      resetCsrfToken();
      setOrganizationId(null);
      qc.setQueryData(authKeys.me, null);
      qc.clear();
    },
  });
}

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { email: string; full_name: string; password: string }) => {
      const { data } = await api.post<AuthContext>("/auth/register", input);
      return data;
    },
    onSuccess: (data) => {
      qc.setQueryData(authKeys.me, data);
    },
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: async (input: { email: string }) => {
      const { data } = await api.post<{ ok: boolean; message: string; dev_reset_url?: string }>(
        "/auth/password/forgot",
        input,
      );
      return data;
    },
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: async (input: { token: string; new_password: string }) => {
      const { data } = await api.post<{ ok: boolean }>("/auth/password/reset", input);
      return data;
    },
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: async (input: { current_password: string; new_password: string }) => {
      const { data } = await api.post<{ ok: boolean }>("/auth/password/change", input);
      return data;
    },
  });
}

/**
 * Public-lite demo capability probe (T-237 contract). Succeeds silently
 * when the demo module isn't deployed — the login page then hides the
 * demo buttons instead of erroring.
 */
export function useDemoConfig() {
  return useQuery({
    queryKey: authKeys.demoConfig,
    queryFn: async (): Promise<PublicDemoConfig | null> => {
      try {
        const { data } = await api.get<PublicDemoConfig>("/auth/demo-config", { silentError: true });
        return data;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    staleTime: 30_000,
    refetchInterval: 45_000,
    retry: false,
  });
}

export function useDemoLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (type: "demo_admin" | "demo_user") => {
      const { data } = await api.post<AuthContext>("/auth/demo", { type });
      return data;
    },
    onSuccess: (data) => {
      qc.setQueryData(authKeys.me, data);
    },
  });
}

export function authErrorMessage(error: unknown): string {
  return errorMessage(error);
}
