import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import { useMe } from "@/features/auth/hooks";
import { useActiveOrganizationId } from "@/features/workspace/WorkspaceContext";
import { api } from "@/lib/api";
import type {
  MembershipRole,
  MyDashboardSummary,
  ProjectMember,
  ProjectStatusLogEntry,
  TaskDetail,
  TaskNote,
  TaskQuery,
  TaskStatusLogEntry,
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
  projectStatusLog: (orgId: string | null, id: string) =>
    ["workflow", "project-status-log", orgId ?? "", id] as const,
  taskStatusLog: (orgId: string | null, id: string) =>
    ["workflow", "task-status-log", orgId ?? "", id] as const,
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

// ---------------------------------------------------------------------------
// Project management + paged list (T-323) and workspace role helpers.
// Keys stay under the ["workflow"] prefix so the shared invalidation above
// refreshes every project/task/dashboard slice after a mutation. The paged
// list uses its own sub-key because `useMyProjects` (kept untouched for its
// existing consumers) carries no filters/pagination.
// ---------------------------------------------------------------------------

export interface ProjectsPageParams {
  q?: string;
  status?: string;
  customerId?: string;
  includeArchived?: boolean;
  page?: number;
  pageSize?: number;
  /** Pass false to skip the request entirely (e.g. demo fixture mode). */
  enabled?: boolean;
}

export interface ProjectsPageResult {
  items: UserProject[];
  total: number;
}

export interface ProjectCreateInput {
  name: string;
  description?: string | null;
  status?: string;
  customer_id?: string | null;
  start_date?: string | null;
  due_date?: string | null;
}

/** Partial update — explicit nulls clear the customer link and dates. */
export interface ProjectUpdateInput {
  name?: string;
  description?: string | null;
  status?: string;
  customer_id?: string | null;
  start_date?: string | null;
  due_date?: string | null;
}

export function useProjectsPage(params: ProjectsPageParams = {}) {
  const orgId = useActiveOrganizationId();
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;
  return useQuery<ProjectsPageResult>({
    queryKey: ["workflow", "projects-page", orgId ?? "", params] as const,
    queryFn: async () => {
      const { data, headers } = await api.get<UserProject[]>("/projects", {
        params: {
          q: params.q?.trim() ? params.q.trim() : undefined,
          status: params.status || undefined,
          customer_id: params.customerId || undefined,
          include_archived: params.includeArchived ? true : undefined,
          page,
          page_size: pageSize,
        },
      });
      const total = Number(headers["x-total-count"] ?? data.length);
      return { items: data, total: Number.isFinite(total) ? total : data.length };
    },
    enabled: Boolean(orgId) && params.enabled !== false,
    placeholderData: (prev) => prev,
  });
}

export function useProject(id: string | null) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: workflowKeys.project(orgId, id ?? ""),
    queryFn: async () => {
      const { data } = await api.get<UserProject>(`/projects/${id}`);
      return data;
    },
    enabled: Boolean(orgId && id),
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ProjectCreateInput) => {
      const { data } = await api.post<UserProject>("/projects", input);
      return data;
    },
    onSuccess: () => invalidateWorkflow(qc),
  });
}

export function useUpdateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; values: ProjectUpdateInput }) => {
      const { data } = await api.patch<UserProject>(`/projects/${input.id}`, input.values);
      return data;
    },
    onSuccess: () => invalidateWorkflow(qc),
  });
}

export function useArchiveProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (projectId: string) => {
      const { data } = await api.post<UserProject>(`/projects/${projectId}/archive`);
      return data;
    },
    onSuccess: () => invalidateWorkflow(qc),
  });
}

export function useUnarchiveProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (projectId: string) => {
      const { data } = await api.post<UserProject>(`/projects/${projectId}/unarchive`);
      return data;
    },
    onSuccess: () => invalidateWorkflow(qc),
  });
}

/**
 * Whole-workspace task list with an explicit limit (backend caps at 200).
 * The project detail page filters this client-side by `project_id` because
 * the tasks endpoint has no per-project scope. The limit rides along in the
 * params key so it never collides with `useMyTasks` slices.
 */
export function useWorkspaceTasks(limit = 200) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: [
      "workflow",
      "tasks",
      orgId ?? "",
      { scope: "workspace", limit },
    ] as const,
    queryFn: async () => {
      const { data } = await api.get<UserTask[]>("/tasks", {
        params: { scope: "workspace", limit },
      });
      return data;
    },
    enabled: Boolean(orgId),
    placeholderData: (prev) => prev,
  });
}

/**
 * Current user's role in the active workspace (owner|admin|member) — the
 * gate for project create/edit/archive and task reassignment controls.
 * Derived from the auth context memberships, mirroring the backend
 * `require_org_roles` check (superadmins bypass it platform-wide).
 */
export function useCurrentWorkspaceRole(): MembershipRole | null {
  const orgId = useActiveOrganizationId();
  const { data } = useMe();
  if (!data || !orgId) return null;
  return data.memberships.find((m) => m.organization_id === orgId)?.role ?? null;
}

export function useCanManageWorkspace(): boolean {
  const { data } = useMe();
  const role = useCurrentWorkspaceRole();
  if (data?.user.platform_role === "superadmin") return true;
  return role === "owner" || role === "admin";
}

/** Project status history - every member can follow who changed what (T-368). */
export function useProjectStatusLog(projectId: string | null) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: workflowKeys.projectStatusLog(orgId, projectId ?? ""),
    queryFn: async () => {
      const { data } = await api.get<ProjectStatusLogEntry[]>(
        `/projects/${projectId}/status-log`,
      );
      return data;
    },
    enabled: Boolean(orgId && projectId),
  });
}

/** Task status history - every member can follow who changed what (T-368). */
export function useTaskStatusLog(taskId: string | null) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: workflowKeys.taskStatusLog(orgId, taskId ?? ""),
    queryFn: async () => {
      const { data } = await api.get<TaskStatusLogEntry[]>(`/tasks/${taskId}/status-log`);
      return data;
    },
    enabled: Boolean(orgId && taskId),
  });
}