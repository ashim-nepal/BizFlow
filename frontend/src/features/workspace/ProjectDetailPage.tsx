import {
  Archive,
  ArrowLeft,
  Building2,
  History,
  ListTodo,
  MessageSquareText,
  Pencil,
  RotateCcw,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { AppShell } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DueDateText, ProjectDurationText } from "@/components/ui/DueDate";
import { EmptyState } from "@/components/ui/EmptyState";
import { Select } from "@/components/ui/Select";
import { Skeleton, SkeletonCards, SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/toast-context";
import { useMe } from "@/features/auth/hooks";
import { useCustomers } from "@/features/billing/hooks";
import type { DemoDataset } from "@/features/demo/demoStorage";
import { useDemoDataset } from "@/features/demo/DemoDataProvider";
import {
  PROJECT_BADGE,
  ProjectFormDialog,
  ProjectNotesPanel,
  getDemoCustomers,
  getDemoProjects,
} from "@/features/workspace/ProjectsPage";
import {
  useArchiveProject,
  useCanManageWorkspace,
  useProject,
  useProjectMembers,
  useProjectsPage,
  useProjectStatusLog,
  useUnarchiveProject,
  useUpdateTask,
  useWorkspaceTasks,
} from "@/features/workspace/hooks";
import { StatusTimeline } from "@/features/workspace/StatusTimeline";
import { projectTiming } from "@/lib/dates";
import { ApiError, errorMessage } from "@/lib/errors";
import type { UserProject, UserTask } from "@/lib/types";
import { usePageTitle } from "@/lib/usePageTitle";

const TASK_STATUS_LABELS: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  review: "Review",
  done: "Done",
  cancelled: "Cancelled",
};

const TASK_STATUS_BADGE: Record<string, "neutral" | "brand" | "warning" | "success" | "danger"> = {
  todo: "neutral",
  in_progress: "brand",
  review: "warning",
  done: "success",
  cancelled: "danger",
};

const PRIORITY_BADGE: Record<string, "neutral" | "brand" | "warning" | "danger"> = {
  low: "neutral",
  medium: "neutral",
  high: "warning",
  urgent: "danger",
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

interface DemoTaskFixture {
  id: string;
  project_id: string | null;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  assignee?: string | null;
  completed_at: string | null;
  created_at: string;
}

function mapDemoTasks(dataset: DemoDataset, project: UserProject): UserTask[] {
  return (dataset.tasks as unknown as DemoTaskFixture[])
    .filter((task) => task.project_id === project.id)
    .map((task) => ({
      id: task.id,
      organization_id: "demo",
      project_id: task.project_id,
      project_name: project.name,
      assignee_id: task.assignee ? `demo:${task.assignee}` : null,
      assignee_name: task.assignee ?? null,
      title: task.title,
      description: task.description,
      status: task.status,
      priority: task.priority,
      due_date: task.due_date,
      completed_at: task.completed_at,
      created_at: task.created_at,
      updated_at: task.created_at,
    }));
}

function BackLink() {
  return (
    <Link
      to="/projects"
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 transition-colors hover:text-brand-800"
    >
      <ArrowLeft className="size-4" aria-hidden />
      Back to projects
    </Link>
  );
}

export function ProjectDetailPage() {
  const params = useParams();
  const projectId = params.projectId ?? params.id ?? null;
  const navigate = useNavigate();
  const toast = useToast();
  const dataset = useDemoDataset();
  const isDemo = dataset !== null;
  const canManage = useCanManageWorkspace();
  const { data: me } = useMe();
  const myUserId = me?.user.id ?? null;

  const projectQuery = useProject(isDemo ? null : projectId);
  const projectErrorStatus =
    projectQuery.error instanceof ApiError ? projectQuery.error.status : null;
  const isNotFound = projectErrorStatus === 404;

  // The detail/members/notes endpoints 404 for archived projects (only the
  // unarchive endpoint accepts them), so resolve an archived project through
  // the include_archived list and render it read-only with a restore action.
  const archivedFallback = useProjectsPage({
    includeArchived: true,
    page: 1,
    pageSize: 200,
    enabled: !isDemo && Boolean(projectId) && isNotFound,
  });

  const demoProject = dataset && projectId ? getDemoProjects(dataset).find((p) => p.id === projectId) : undefined;
  const fallbackProject = isNotFound
    ? archivedFallback.data?.items.find((p) => p.id === projectId)
    : undefined;
  const project: UserProject | undefined = isDemo
    ? demoProject
    : (projectQuery.data ?? fallbackProject);
  const archived = Boolean(project?.archived_at);

  usePageTitle(project ? `${project.name} — BizFlow` : "Project — BizFlow");

  const membersQuery = useProjectMembers(!isDemo && project && !archived ? project.id : null);
  const statusLog = useProjectStatusLog(!isDemo && project ? project.id : null);
  const workspaceTasks = useWorkspaceTasks(200);
  const customersQuery = useCustomers();

  const updateTask = useUpdateTask();
  const archiveProject = useArchiveProject();
  const unarchiveProject = useUnarchiveProject();

  const [editOpen, setEditOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  const tasksForProject: UserTask[] =
    dataset && project
      ? mapDemoTasks(dataset, project)
      : (workspaceTasks.data ?? []).filter((task) => task.project_id === projectId);

  const customerOptions = dataset
    ? getDemoCustomers(dataset)
    : (customersQuery.data ?? []).map((c) => ({ id: c.id, name: c.name }));

  const pct =
    project && project.task_count > 0
      ? Math.round((project.tasks_done / project.task_count) * 100)
      : 0;
  const timing = project
    ? projectTiming(project.start_date, project.due_date, project.created_at)
    : null;

  const onTaskStatus = async (task: UserTask, next: string) => {
    try {
      await updateTask.mutateAsync({ id: task.id, values: { status: next } });
      toast.success(`"${task.title}" → ${TASK_STATUS_LABELS[next] ?? next}.`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onArchiveConfirm = async () => {
    if (!project) return;
    try {
      await archiveProject.mutateAsync(project.id);
      toast.success(`"${project.name}" archived.`);
      setArchiveConfirmOpen(false);
      navigate("/projects");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onUnarchive = async (id: string) => {
    try {
      await unarchiveProject.mutateAsync(id);
      toast.success("Project restored.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const canEditTask = (task: UserTask) =>
    !isDemo && (task.assignee_id === myUserId || canManage);

  // -- Loading -------------------------------------------------------------
  if (!isDemo && !project && (projectQuery.isLoading || (isNotFound && archivedFallback.isLoading))) {
    return (
      <AppShell title="Project">
        <div className="space-y-5" aria-busy="true">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-9 w-72 max-w-full" />
          <SkeletonCards count={3} />
        </div>
      </AppShell>
    );
  }

  // -- Not found / load error ----------------------------------------------
  if (!project) {
    return (
      <AppShell title="Project">
        <div className="space-y-4">
          <BackLink />
          <Alert
            variant="error"
            title={
              isDemo || isNotFound ? "Project not found" : "Couldn't load this project"
            }
          >
            {isDemo
              ? "This project isn't part of the demo dataset."
              : isNotFound
                ? "This project may have been archived or deleted, or you don't have access to it. If it was archived, a workspace owner or admin can restore it below."
                : "Something went wrong while loading this project. Refresh the page or try again."}
          </Alert>
          <div className="flex flex-wrap gap-2">
            {!isDemo && !isNotFound && (
              <Button variant="outline" onClick={() => void projectQuery.refetch()}>
                Retry
              </Button>
            )}
            {!isDemo && isNotFound && canManage && projectId && (
              <Button
                variant="outline"
                onClick={() => void onUnarchive(projectId)}
                loading={unarchiveProject.isPending}
                icon={<RotateCcw className="size-4" aria-hidden />}
              >
                Restore archived project
              </Button>
            )}
            <Button variant="ghost" onClick={() => navigate("/projects")}>
              View all projects
            </Button>
          </div>
        </div>
      </AppShell>
    );
  }

  const members = membersQuery.data ?? [];

  return (
    <AppShell title="Project">
      <div className="space-y-5">
        <BackLink />

        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold tracking-tight text-slate-900">{project.name}</h2>
              {isDemo && <Badge variant="purple">Demo data</Badge>}
              {archived && <Badge variant="neutral">Archived</Badge>}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge variant={PROJECT_BADGE[project.status] ?? "neutral"}>
                {project.status.replace(/_/g, " ")}
              </Badge>
              {project.my_role && <Badge variant="brand">your role: {project.my_role}</Badge>}
            </div>
            {project.description && (
              <p className="mt-2 max-w-3xl text-sm leading-relaxed whitespace-pre-wrap text-slate-600">
                {project.description}
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-slate-500">
              {(project.customer_name || project.customer_id) && (
                <span className="flex items-center gap-1.5">
                  <Building2 className="size-4 text-slate-400" aria-hidden />
                  {project.customer_id && project.customer_name ? (
                    <Link
                      to={`/customers/${project.customer_id}`}
                      className="font-medium text-brand-700 hover:text-brand-800 hover:underline"
                    >
                      {project.customer_name}
                    </Link>
                  ) : (
                    <span>{project.customer_name ?? "Customer"}</span>
                  )}
                </span>
              )}
              {project.start_date && (
                <span>
                  Started {new Date(`${project.start_date}T00:00:00`).toLocaleDateString()}
                </span>
              )}
              {project.due_date && (
                <span className="flex items-center gap-1.5">
                  Due <DueDateText date={project.due_date} />
                </span>
              )}
              <ProjectDurationText
                start={project.start_date}
                due={project.due_date}
                createdAt={project.created_at}
                className="text-sm text-slate-500"
              />
            </div>
            {!isDemo && !canManage && !archived && (
              <p className="mt-2 text-xs text-slate-400">
                Only workspace owners and admins can edit or archive projects. You can still add
                notes and update tasks assigned to you.
              </p>
            )}
          </div>

          {canManage && !isDemo && (
            <div className="flex shrink-0 flex-wrap gap-2">
              {archived ? (
                <Button
                  variant="outline"
                  onClick={() => void onUnarchive(project.id)}
                  loading={unarchiveProject.isPending}
                  icon={<RotateCcw className="size-4" aria-hidden />}
                >
                  Unarchive
                </Button>
              ) : (
                <>
                  <Button
                    variant="outline"
                    onClick={() => setEditOpen(true)}
                    icon={<Pencil className="size-4" aria-hidden />}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setArchiveConfirmOpen(true)}
                    icon={<Archive className="size-4" aria-hidden />}
                  >
                    Archive
                  </Button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Progress + timeline */}
        <Card>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Project progress</CardTitle>
            <span className="text-sm text-slate-500">
              {project.tasks_done}/{project.task_count} tasks ({pct}%)
            </span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-brand-500 transition-all"
              style={{ width: `${pct}%` }}
              aria-hidden
            />
          </div>
          {timing && project.due_date && (
            <div className="mt-5">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-medium text-slate-700">Timeline</span>
                <ProjectDurationText
                  start={project.start_date}
                  due={project.due_date}
                  createdAt={project.created_at}
                  className="text-xs text-slate-500"
                />
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-cyan-500 transition-all"
                  style={{ width: `${timing.pct}%` }}
                  aria-hidden
                />
              </div>
            </div>
          )}
        </Card>

        {/* Tasks */}
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Tasks</CardTitle>
              <CardDescription>
                {tasksForProject.length} {tasksForProject.length === 1 ? "task" : "tasks"} in this
                project
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/tasks?project=${project.id}`)}
              icon={<ListTodo className="size-4" aria-hidden />}
            >
              Open in Tasks
            </Button>
          </div>

          {!isDemo && workspaceTasks.isLoading ? (
            <div className="mt-4">
              <SkeletonRows rows={3} cols={3} />
            </div>
          ) : tasksForProject.length === 0 ? (
            <EmptyState
              compact
              icon={ListTodo}
              title="No tasks in this project yet"
              description="Tasks for this project will show up here. Create one from the Tasks page."
            />
          ) : (
            <ul className="mt-4 space-y-2">
              {tasksForProject.map((task) => (
                <li
                  key={task.id}
                  className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-100 px-3 py-2.5 transition-colors hover:border-slate-200 hover:bg-slate-50/60"
                >
                  <div className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-sm font-medium ${
                        task.status === "done" ? "text-slate-400 line-through" : "text-slate-800"
                      }`}
                    >
                      {task.title}
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      {task.assignee_name ?? "Unassigned"}
                      {task.due_date && (
                        <>
                          {" · "}
                          <DueDateText date={task.due_date} status={task.status} />
                        </>
                      )}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge variant={PRIORITY_BADGE[task.priority] ?? "neutral"}>
                      {task.priority}
                    </Badge>
                    {canEditTask(task) ? (
                      <Select
                        label=""
                        value={task.status}
                        onChange={(e) => void onTaskStatus(task, e.target.value)}
                        containerClassName="w-36"
                        aria-label={`Status for ${task.title}`}
                      >
                        {Object.entries(TASK_STATUS_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Badge variant={TASK_STATUS_BADGE[task.status] ?? "neutral"}>
                        {TASK_STATUS_LABELS[task.status] ?? task.status}
                      </Badge>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* Members */}
          <Card>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Members</CardTitle>
              {!isDemo && !archived && <Badge variant="brand">{members.length}</Badge>}
            </div>
            {isDemo ? (
              <EmptyState
                compact
                icon={Users}
                title="No member list in demo data"
                description="Demo fixtures don't include project members."
              />
            ) : archived ? (
              <p className="mt-3 flex items-start gap-2 rounded-lg border border-dashed border-slate-200 px-3 py-4 text-sm text-slate-400">
                <Archive className="mt-0.5 size-4 shrink-0" aria-hidden />
                This project is archived. Restore it to see its members and notes again.
              </p>
            ) : membersQuery.isLoading ? (
              <div className="mt-4">
                <SkeletonRows rows={3} cols={2} />
              </div>
            ) : members.length === 0 ? (
              <EmptyState compact icon={Users} title="No members yet" />
            ) : (
              <ul className="mt-4 space-y-3">
                {members.map((member) => (
                  <li key={member.user_id} className="flex items-center gap-3">
                    <span
                      className="brand-gradient flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                      aria-hidden
                    >
                      {initials(member.full_name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {member.full_name}
                      </p>
                      <p className="truncate text-xs text-slate-400">{member.email}</p>
                    </div>
                    <Badge variant={member.role === "lead" ? "brand" : "neutral"}>{member.role}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Notes */}
          <Card>
            {isDemo ? (
              <EmptyState
                compact
                icon={MessageSquareText}
                title="Notes aren't included in demo data"
                description="In a live workspace you can discuss this project here."
              />
            ) : archived ? (
              <div className="space-y-2">
                <span className="block text-sm font-semibold text-slate-700">Project notes</span>
                <p className="flex items-start gap-2 rounded-lg border border-dashed border-slate-200 px-3 py-4 text-sm text-slate-400">
                  <Archive className="mt-0.5 size-4 shrink-0" aria-hidden />
                  Notes are hidden while this project is archived.
                </p>
              </div>
            ) : (
              <ProjectNotesPanel projectId={project.id} />
            )}
          </Card>
        </div>

        {/* Status history (T-368) */}
        <Card>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Status history</CardTitle>
            {!isDemo && !statusLog.isLoading && (
              <Badge variant="neutral">{statusLog.data?.length ?? 0} changes</Badge>
            )}
          </div>
          <CardDescription>
            Every status change, who made it, and when.
          </CardDescription>
          {isDemo ? (
            <EmptyState
              compact
              icon={History}
              title="History isn't included in demo data"
              description="In a live workspace every project status change is recorded with who made it."
            />
          ) : (
            <StatusTimeline
              entries={statusLog.data ?? []}
              loading={statusLog.isLoading}
              className="mt-4"
            />
          )}
        </Card>

        {canManage && !isDemo && (
          <>
            <ProjectFormDialog
              open={editOpen}
              project={project}
              customers={customerOptions}
              onClose={() => setEditOpen(false)}
            />
            <ConfirmDialog
              open={archiveConfirmOpen}
              onClose={() => setArchiveConfirmOpen(false)}
              onConfirm={() => void onArchiveConfirm()}
              title="Archive this project?"
              description={`"${project.name}" will be hidden from the active project list. Its tasks, members and notes are kept — unarchive any time to bring it back.`}
              confirmLabel="Archive project"
              danger
              loading={archiveProject.isPending}
            />
          </>
        )}
      </div>
    </AppShell>
  );
}

export default ProjectDetailPage;
