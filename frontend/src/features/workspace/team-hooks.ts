import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useActiveOrganizationId } from "@/features/workspace/WorkspaceContext";
import { api } from "@/lib/api";
import type {
  AccountDeleteResult,
  ActivityList,
  ExportJob,
  ExportList,
  InvitationCreateResult,
  InvitationList,
  OrgMember,
  SessionInfo,
} from "@/lib/types";

/**
 * Team / Activity / Settings hooks (T-326 – T-328).
 *
 * Query keys are workspace-scoped (`["team", …]`, `["activity", …]`) so a
 * workspace switch swaps to that workspace's cache slice, mirroring the
 * `workflow` keys in `hooks.ts`. Mutations invalidate the team tree and the
 * best-effort `["workflow"]` tree (project member lists / dashboard counts
 * read from there).
 */

export const teamKeys = {
  members: (orgId: string | null, page: number, pageSize: number) =>
    ["team", "members", orgId ?? "", page, pageSize] as const,
  invitations: (orgId: string | null, status: string, page: number, pageSize: number) =>
    ["team", "invitations", orgId ?? "", status, page, pageSize] as const,
  sessions: ["auth", "sessions"] as const,
  exports: ["privacy-exports"] as const,
  activity: (
    orgId: string | null,
    params: { q?: string; action?: string; days: number; page: number; pageSize: number },
  ) => ["activity", orgId ?? "", params] as const,
};

function invalidateTeam(qc: ReturnType<typeof useQueryClient>): void {
  void qc.invalidateQueries({ queryKey: ["team"] });
  // Project member lists + dashboard counts live under the workflow tree.
  void qc.invalidateQueries({ queryKey: ["workflow"] });
}

// ---------------------------------------------------------------------------
// Members (T-326)
// ---------------------------------------------------------------------------

export interface OrgMembersPage {
  items: OrgMember[];
  total: number;
}

/**
 * Members of the active workspace. The endpoint returns a bare array and
 * carries the total in the `X-Total-Count` header (bounded pagination).
 */
export function useOrgMembers(params: { page?: number; pageSize?: number } = {}) {
  const orgId = useActiveOrganizationId();
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;
  return useQuery({
    queryKey: teamKeys.members(orgId, page, pageSize),
    queryFn: async (): Promise<OrgMembersPage> => {
      const { data, headers } = await api.get<OrgMember[]>(
        "/organizations/current/members",
        { params: { page, page_size: pageSize } },
      );
      const total = Number(headers["x-total-count"] ?? data.length);
      return { items: data, total: Number.isFinite(total) ? total : data.length };
    },
    enabled: Boolean(orgId),
    placeholderData: (prev) => prev,
  });
}

export interface UpdateMemberInput {
  userId: string;
  /** `owner | admin | member` (owner is only assignable by an owner actor). */
  role?: "owner" | "admin" | "member";
  /** `active | suspended | removed` — mirrors MemberUpdateIn (organizations.py). */
  status?: "active" | "suspended" | "removed";
}

export function useUpdateMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, role, status }: UpdateMemberInput) => {
      const body: { role?: string; status?: string } = {};
      if (role !== undefined) body.role = role;
      if (status !== undefined) body.status = status;
      const { data } = await api.patch<OrgMember>(
        `/organizations/current/members/${userId}`,
        body,
      );
      return data;
    },
    onSuccess: () => invalidateTeam(qc),
  });
}

export interface AddOrgMemberInput {
  email?: string;
  userId?: string;
  role: "admin" | "member";
}

export function useAddOrgMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ email, userId, role }: AddOrgMemberInput) => {
      const { data } = await api.post<OrgMember>("/organizations/current/members", {
        email: email || undefined,
        user_id: userId || undefined,
        role,
      });
      return data;
    },
    onSuccess: () => invalidateTeam(qc),
  });
}

// ---------------------------------------------------------------------------
// Invitations (T-326)
// ---------------------------------------------------------------------------

export interface InvitationQuery {
  /** Omit for "all" — the backend accepts pending|accepted|revoked|expired. */
  status?: string;
  page?: number;
  pageSize?: number;
  /** Extra gate (e.g. only fetch for owner/admin actors). */
  enabled?: boolean;
}

export function useInvitations(params: InvitationQuery = {}) {
  const orgId = useActiveOrganizationId();
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;
  return useQuery({
    queryKey: teamKeys.invitations(orgId, params.status ?? "", page, pageSize),
    queryFn: async () => {
      const { data } = await api.get<InvitationList>("/invitations", {
        params: {
          status: params.status || undefined,
          page,
          page_size: pageSize,
        },
      });
      return data;
    },
    enabled: Boolean(orgId) && (params.enabled ?? true),
    placeholderData: (prev) => prev,
  });
}

export interface CreateInvitationInput {
  email: string;
  role: "admin" | "member";
  message?: string;
}

export function useCreateInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ email, role, message }: CreateInvitationInput) => {
      const { data } = await api.post<InvitationCreateResult>("/invitations", {
        email: email.trim().toLowerCase(),
        role,
        message: message?.trim() || undefined,
      });
      return data;
    },
    onSuccess: () => invalidateTeam(qc),
  });
}

export function useResendInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (invitationId: string) => {
      const { data } = await api.post<InvitationCreateResult>(
        `/invitations/${invitationId}/resend`,
      );
      return data;
    },
    onSuccess: () => invalidateTeam(qc),
  });
}

export function useRevokeInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (invitationId: string) => {
      await api.delete(`/invitations/${invitationId}`);
    },
    onSuccess: () => invalidateTeam(qc),
  });
}

// ---------------------------------------------------------------------------
// Activity (T-327)
// ---------------------------------------------------------------------------

export interface ActivityQueryInput {
  q?: string;
  /**
   * Backend `action` is an EXACT match (`AuditLog.action == action` in
   * activity.py) — the UI therefore offers a Select of known actions
   * rather than a free-text "contains" filter.
   */
  action?: string;
  days?: number;
  page?: number;
  pageSize?: number;
  /** Extra gate (e.g. demo users have no audit fixture). */
  enabled?: boolean;
}

export function useActivity(params: ActivityQueryInput = {}) {
  const orgId = useActiveOrganizationId();
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;
  const days = params.days ?? 30;
  const q = params.q?.trim() || undefined;
  const action = params.action?.trim() || undefined;
  return useQuery({
    queryKey: teamKeys.activity(orgId, { q, action, days, page, pageSize }),
    queryFn: async () => {
      const { data } = await api.get<ActivityList>("/activity", {
        params: { q, action, days, page, page_size: pageSize },
      });
      return data;
    },
    enabled: Boolean(orgId) && (params.enabled ?? true),
    placeholderData: (prev) => prev,
  });
}

// ---------------------------------------------------------------------------
// Sessions (T-328)
// ---------------------------------------------------------------------------

export function useSessions() {
  return useQuery({
    queryKey: teamKeys.sessions,
    queryFn: async () => {
      const { data } = await api.get<SessionInfo[]>("/auth/sessions");
      return data;
    },
  });
}

export interface RevokeSessionResult {
  ok: boolean;
  was_current: boolean;
}

export function useRevokeSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (sessionId: string) => {
      const { data } = await api.delete<RevokeSessionResult>(
        `/auth/sessions/${sessionId}`,
      );
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: teamKeys.sessions });
    },
  });
}

// ---------------------------------------------------------------------------
// Privacy: exports + account deletion (T-328)
// ---------------------------------------------------------------------------

export function useExportJobs() {
  return useQuery({
    queryKey: teamKeys.exports,
    queryFn: async () => {
      const { data } = await api.get<ExportList>("/privacy/exports");
      return data;
    },
  });
}

export function useRequestUserExport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post<ExportJob>("/privacy/export", {});
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: teamKeys.exports });
    },
  });
}

export function useRequestOrgExport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post<ExportJob>("/privacy/export/organization", {});
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: teamKeys.exports });
    },
  });
}

export function useDeleteAccount() {
  return useMutation({
    mutationFn: async (confirmEmail: string) => {
      const { data } = await api.post<AccountDeleteResult>("/privacy/delete", {
        confirm_email: confirmEmail.trim(),
      });
      return data;
    },
  });
}
