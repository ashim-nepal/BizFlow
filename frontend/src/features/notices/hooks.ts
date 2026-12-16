import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useActiveOrganizationId } from "@/features/workspace/WorkspaceContext";
import { api } from "@/lib/api";
import type { NoticeQuery, NoticeSendInput, UnreadCount, UserNotice } from "@/lib/types";

/**
 * Keys are workspace-scoped (T-348) so inbox/unread state always belongs to
 * the selected workspace — switching workspace swaps slices, never mixes.
 */
export const noticeKeys = {
  inbox: (orgId: string | null, params: NoticeQuery) =>
    ["workflow", "notices", orgId ?? "", params] as const,
  unread: (orgId: string | null) =>
    ["workflow", "notices", orgId ?? "", "unread-count"] as const,
};

/** Notices + dashboard both surface inbox state — refresh both together. */
function invalidateNotices(qc: ReturnType<typeof useQueryClient>): void {
  void qc.invalidateQueries({ queryKey: ["workflow", "notices"] });
  void qc.invalidateQueries({ queryKey: ["workflow", "dashboard"] });
}

export function useNotices(params: NoticeQuery = {}) {
  const orgId = useActiveOrganizationId();
  const box = params.box ?? "inbox";
  return useQuery({
    queryKey: noticeKeys.inbox(orgId, { ...params, box }),
    queryFn: async () => {
      const { data } = await api.get<UserNotice[]>("/notices", {
        params: { box, unread: params.unread ? true : undefined },
      });
      return data;
    },
    enabled: Boolean(orgId),
  });
}

export function useUnreadCount() {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: noticeKeys.unread(orgId),
    queryFn: async () => {
      const { data } = await api.get<UnreadCount>("/notices/unread-count");
      return data;
    },
    enabled: Boolean(orgId),
    refetchInterval: 60_000,
  });
}

export function useMarkNoticeRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<UserNotice>(`/notices/${id}/read`);
      return data;
    },
    onSuccess: () => invalidateNotices(qc),
  });
}

export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post<UnreadCount>("/notices/read-all");
      return data;
    },
    onSuccess: () => invalidateNotices(qc),
  });
}

export function useSendNotice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: NoticeSendInput) => {
      const { data } = await api.post<UserNotice>("/notices", input);
      return data;
    },
    onSuccess: () => invalidateNotices(qc),
  });
}

/** Reply to a received notice/letter (T-352) — lands in the sender's inbox. */
export function useReplyNotice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { noticeId: string; body: string }) => {
      const { data } = await api.post<UserNotice>(`/notices/${input.noticeId}/reply`, {
        body: input.body,
      });
      return data;
    },
    onSuccess: () => {
      invalidateNotices(qc);
      // Admin received-box state refreshes too.
      void qc.invalidateQueries({ queryKey: ["admin", "notices"] });
    },
  });
}
