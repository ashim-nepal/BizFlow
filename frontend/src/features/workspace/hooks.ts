import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import { useActiveOrganizationId } from "@/features/workspace/WorkspaceContext";
import { api } from "@/lib/api";
import type {
  MyDashboardSummary,
  ProjectMember,
  TaskDetail,
  TaskNote,
  TaskQuery,
  UserProject,
  UserTask,
} from "@/lib/types";

/**
 * Every key carries the active workspace id (T-348): switching workspace
 * swaps to that workspace's cache slice — data from another workspace can
 * never bleed into the current dashboard/tasks/inbox.
 */
export const workflowKeys = {
  tasks: (orgId: string | null, params: TaskQuery) =>
    ["workflow", "tasks", orgId ?? "", params] as const,
  task: (orgId: string | null, id: string) => ["workflow", "task", orgId ?? "", id] as const,
  projects: (orgId: string | null, q: string) =>
    ["workflow", "projects", orgId ?? "", q] as const,
  project: (orgId: string | null, id: string) =>
    ["workflow", "project", orgId ?? "", id] as const,
  projectMembers: (orgId: string | null, id: string) =>
    ["workflow", "project-members", orgId ?? "", id] as const,
  workspaceMembers: (orgId: string | null) => ["workflow", "members", orgId ?? ""] as const,
  projectNotes: (orgId: string | null, id: string) =>
    ["workflow", "project-notes", orgId ?? "", id] as const,
  taskNotes: (orgId: string | null, id: string) =>
    ["workflow", "task-notes", orgId ?? "", id] as const,
  dashboard: (orgId: string | null) => ["workflow", "dashboard", orgId ?? ""] as const,
};

/**
 * Task/project/note mutations move counts, notes and dashboard tiles at once,
 * so every mutation refreshes the whole workflow tree (T-338 instant refresh).
 */
function invalidateWorkflow(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: ["workflow"] });
}

export function useMyTasks(params: TaskQuery = {}) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: workflowKeys.tasks(orgId, params),
    queryFn: async () => {
      const { data } = await api.get<UserTask[]>("/tasks", {
        params: {
          scope: params.scope ?? "mine",
          status: params.status || undefined,
          q: params.q || undefined,
        },
      });
      return data;
    },
    enabled: Boolean(orgId),
    placeholderData: (prev) => prev,
  });
}

export function useTask(id: string | null) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: workflowKeys.task(orgId, id ?? ""),
    queryFn: async () => {
      const { data } = await api.get<TaskDetail>(`/tasks/${id}`);
      return data;
    },
    enabled: Boolean(orgId && id),
  });
}

export function useCreateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: Record<string, unknown>) => {
      const { data } = await api.post<UserTask>("/tasks", input);
      return data;
    },
    onSuccess: () => invalidateWorkflow(qc),
  });
}

export function useUpdateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; values: Record<string, unknown> }) => {
      const { data } = await api.patch<UserTask>(`/tasks/${input.id}`, input.values);
      return data;
    },
    onSuccess: () => invalidateWorkflow(qc),
  });
}

export function useMyProjects(q = "") {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: workflowKeys.projects(orgId, q),
    queryFn: async () => {
      const { data } = await api.get<UserProject[]>("/projects", {
        params: q ? { q } : undefined,
      });
      return data;
    },
    enabled: Boolean(orgId),
  });
}

export function useWorkspaceMembers() {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: workflowKeys.workspaceMembers(orgId),
    queryFn: async () => {
      const { data } = await api.get<ProjectMember[]>("/members");
      return data;
    },
    enabled: Boolean(orgId),
  });
}

export function useProjectMembers(projectId: string | null) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: workflowKeys.projectMembers(orgId, projectId ?? ""),
    queryFn: async () => {
      const { data } = await api.get<ProjectMember[]>(`/projects/${projectId}/members`);
      return data;
    },
    enabled: Boolean(orgId && projectId),
  });
}

export function useProjectNotes(projectId: string | null) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: workflowKeys.projectNotes(orgId, projectId ?? ""),
    queryFn: async () => {
      const { data } = await api.get<TaskNote[]>(`/projects/${projectId}/notes`);
      return data;
    },
    enabled: Boolean(orgId && projectId),
  });
}

export function useTaskNotes(taskId: string | null) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: workflowKeys.taskNotes(orgId, taskId ?? ""),
    queryFn: async () => {
      const { data } = await api.get<TaskNote[]>(`/tasks/${taskId}/notes`);
      return data;
    },
    enabled: Boolean(orgId && taskId),
  });
}

export function useAddNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { kind: "task" | "project"; id: string; body: string }) => {
      const { data } = await api.post<TaskNote>(`/${input.kind}s/${input.id}/notes`, {
        body: input.body,
      });
      return data;
    },
    onSuccess: () => invalidateWorkflow(qc),
  });
}

export function useMyDashboard() {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: workflowKeys.dashboard(orgId),
    queryFn: async () => {
      const { data } = await api.get<MyDashboardSummary>("/dashboard/me");
      return data;
    },
    enabled: Boolean(orgId),
  });
}
