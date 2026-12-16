import { zodResolver } from "@hookform/resolvers/zod";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FolderKanban,
  LayoutGrid,
  List,
  ListTodo,
  MessageSquarePlus,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useSearchParams } from "react-router-dom";
import { z } from "zod";

import { AppShell } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { DueDateText } from "@/components/ui/DueDate";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/toast-context";
import { useMe } from "@/features/auth/hooks";
import type { DemoDataset } from "@/features/demo/demoStorage";
import { useDemoDataset } from "@/features/demo/DemoDataProvider";
import {
  useAddNote,
  useCanManageWorkspace,
  useCreateTask,
  useMyProjects,
  useMyTasks,
  useTaskNotes,
  useTaskStatusLog,
  useUpdateTask,
  useWorkspaceMembers,
} from "@/features/workspace/hooks";
import { StatusTimeline } from "@/features/workspace/StatusTimeline";
import { dueUrgency } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import type { ProjectMember, UserTask } from "@/lib/types";
import { useDebouncedValue } from "@/lib/useDebouncedValue";
import { usePageTitle } from "@/lib/usePageTitle";
import { taskSchema } from "@/lib/validation";

const TASK_STATUSES = ["todo", "in_progress", "review", "done", "cancelled"] as const;
type TaskStatus = (typeof TASK_STATUSES)[number];

const STATUS_LABELS: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  review: "Review",
  done: "Done",
  cancelled: "Cancelled",
};

const STATUS_BADGE: Record<string, "neutral" | "brand" | "warning" | "success" | "danger"> = {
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

const PRIORITY_OPTIONS = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
] as const;

const BOARD_COLUMNS: { id: TaskStatus; label: string }[] = [
  { id: "todo", label: "To do" },
  { id: "in_progress", label: "In progress" },
  { id: "review", label: "Review" },
  { id: "done", label: "Done" },
];

const UNASSIGNED_FILTER = "__unassigned__";

function statusBadge(status: string) {
  return (
    <Badge variant={STATUS_BADGE[status] ?? "neutral"}>{STATUS_LABELS[status] ?? status}</Badge>
  );
}

function isOverdue(task: UserTask): boolean {
  return Boolean(task.due_date) && dueUrgency(task.due_date as string, task.status) === "overdue";
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

// ---------------------------------------------------------------------------
// Demo fixtures (T-333): task fixtures carry an assignee *name*; synthesize
// a stable assignee id from it so the assignee filter works like live data.
// ---------------------------------------------------------------------------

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

interface DemoProjectFixtureRef {
  id: string;
  name: string;
}

function mapDemoTasks(dataset: DemoDataset): UserTask[] {
  const projectNames = new Map(
    (dataset.projects as unknown as DemoProjectFixtureRef[]).map((p) => [p.id, p.name]),
  );
  return (dataset.tasks as unknown as DemoTaskFixture[]).map((task) => ({
    id: task.id,
    organization_id: "demo",
    project_id: task.project_id,
    project_name: task.project_id ? (projectNames.get(task.project_id) ?? null) : null,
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

function demoMembersFromTasks(tasks: UserTask[]): ProjectMember[] {
  const seen = new Map<string, ProjectMember>();
  for (const task of tasks) {
    if (task.assignee_id && task.assignee_name && !seen.has(task.assignee_id)) {
      seen.set(task.assignee_id, {
        user_id: task.assignee_id,
        email: "",
        full_name: task.assignee_name,
        role: "member",
      });
    }
  }
  return [...seen.values()].sort((a, b) => a.full_name.localeCompare(b.full_name));
}

// ---------------------------------------------------------------------------
// Notes + detail dialog (preserved behavior; read-only in demo mode or when
// the current user may not update the task — assignee or workspace admin).
// ---------------------------------------------------------------------------

function TaskNotesPanel({ taskId }: { taskId: string }) {
  const notes = useTaskNotes(taskId);
  const addNote = useAddNote();
  const toast = useToast();
  const [body, setBody] = useState("");

  const onAdd = async () => {
    if (!body.trim()) return;
    try {
      await addNote.mutateAsync({ kind: "task", id: taskId, body: body.trim() });
      setBody("");
      toast.success("Note added.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <span className="block text-sm font-semibold text-slate-700">Notes</span>
        <span className="text-xs text-slate-500">Updates visible to your workspace.</span>
      </div>
      {notes.isLoading ? (
        <p className="text-sm text-slate-400">Loading notes…</p>
      ) : (notes.data ?? []).length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-sm text-slate-400">
          No notes yet.
        </p>
      ) : (
        <ul className="space-y-2">
          {(notes.data ?? []).map((note) => (
            <li key={note.id} className="rounded-lg border border-slate-100 px-3 py-2">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span className="font-medium text-slate-600">{note.author_name ?? "Unknown"}</span>
                <span>{new Date(note.created_at).toLocaleString()}</span>
              </div>
              <p className="mt-1 text-sm whitespace-pre-wrap text-slate-700">{note.body}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          label=""
          placeholder="Add a note…"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && body.trim()) void onAdd();
          }}
          containerClassName="flex-1"
        />
        <Button
          variant="outline"
          onClick={() => void onAdd()}
          loading={addNote.isPending}
          disabled={!body.trim()}
          icon={<MessageSquarePlus className="size-4" aria-hidden />}
        >
          Add
        </Button>
      </div>
    </div>
  );
}

function TaskDetailDialog({
  task,
  onClose,
  canUpdate,
  readOnly,
}: {
  task: UserTask | null;
  onClose: () => void;
  canUpdate: boolean;
  readOnly: boolean;
}) {
  const updateTask = useUpdateTask();
  const toast = useToast();
  const statusLog = useTaskStatusLog(!readOnly && task ? task.id : null);

  const onStatus = async (status: string) => {
    if (!task || !canUpdate) return;
    try {
      await updateTask.mutateAsync({ id: task.id, values: { status } });
      toast.success(`Moved to ${STATUS_LABELS[status] ?? status}.`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <Dialog
      open={Boolean(task)}
      onClose={onClose}
      title={task?.title ?? "Task"}
      description={
        task
          ? [
              task.project_name ?? "No project",
              task.assignee_name ? `assigned to ${task.assignee_name}` : "unassigned",
            ]
              .filter(Boolean)
              .join(" · ")
          : undefined
      }
      size="lg"
      footer={
        task && (
          <>
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            {canUpdate && !readOnly && (
              <Select
                label=""
                value={task.status}
                onChange={(e) => void onStatus(e.target.value)}
                containerClassName="w-44"
                aria-label="Task status"
              >
                {TASK_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {STATUS_LABELS[value]}
                  </option>
                ))}
              </Select>
            )}
          </>
        )
      }
    >
      {task && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {statusBadge(task.status)}
            <Badge variant={PRIORITY_BADGE[task.priority] ?? "neutral"}>{task.priority}</Badge>
            {task.due_date && (
              <DueDateText date={task.due_date} status={task.status} className="text-sm" />
            )}
            {isOverdue(task) && <Badge variant="danger">Overdue</Badge>}
            {task.completed_at && (
              <Badge variant="success">
                completed {new Date(task.completed_at).toLocaleString()}
              </Badge>
            )}
          </div>
          <p className="text-sm leading-relaxed text-slate-600 whitespace-pre-wrap">
            {task.description || "No description."}
          </p>
          {readOnly ? (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-sm text-slate-400">
              Notes are disabled in demo data.
            </p>
          ) : (
            <TaskNotesPanel taskId={task.id} />
          )}
          <div className="border-t border-slate-100 pt-4">
            <span className="block text-sm font-semibold text-slate-700">Status history</span>
            {readOnly ? (
              <p className="mt-2 rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-sm text-slate-400">
                History is disabled in demo data.
              </p>
            ) : (
              <StatusTimeline
                entries={statusLog.data ?? []}
                loading={statusLog.isLoading}
                labels={STATUS_LABELS}
                className="mt-3"
              />
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Create task dialog (T-324): shared task schema extended with the assignee
// (defaults to the current user) and an initial status.
// ---------------------------------------------------------------------------

const taskFormSchema = taskSchema.extend({
  assignee_id: z.string().optional(),
  status: z.enum(TASK_STATUSES).optional(),
});

type TaskFormValues = z.infer<typeof taskFormSchema>;
const TASK_FORM_ID = "task-form";

function CreateTaskDialog({
  open,
  onClose,
  projects,
  members,
  myUserId,
}: {
  open: boolean;
  onClose: () => void;
  projects: { id: string; name: string }[];
  members: ProjectMember[];
  myUserId: string | null;
}) {
  const createTask = useCreateTask();
  const toast = useToast();

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<TaskFormValues>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: {
      title: "",
      description: "",
      project_id: "",
      assignee_id: "",
      priority: "medium",
      due_date: "",
      status: "todo",
    },
  });

  // Reset only on the closed→open transition so late-arriving profile data
  // can't wipe in-progress typing.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    reset({
      title: "",
      description: "",
      project_id: "",
      assignee_id: myUserId ?? "",
      priority: "medium",
      due_date: "",
      status: "todo",
    });
  }, [open, myUserId, reset]);

  const onSubmit = async (values: TaskFormValues) => {
    try {
      await createTask.mutateAsync({
        title: values.title.trim(),
        description: values.description?.trim() || undefined,
        project_id: values.project_id || undefined,
        assignee_id: values.assignee_id || undefined,
        priority: values.priority,
        status: values.status ?? "todo",
        due_date: values.due_date || undefined,
      });
      toast.success("Task created.");
      onClose();
    } catch (e) {
      setError("root", { message: errorMessage(e) });
      toast.error(errorMessage(e));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New task"
      description="Tasks are assigned to you by default — pick a teammate to hand one over."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={createTask.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={TASK_FORM_ID} loading={createTask.isPending}>
            Create task
          </Button>
        </>
      }
    >
      <form id={TASK_FORM_ID} onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
        {errors.root?.message && (
          <Alert variant="error" onDismiss={() => setError("root", { message: "" })}>
            {errors.root.message}
          </Alert>
        )}
        <Input
          {...register("title")}
          label="Title"
          placeholder="e.g. Follow up with Acme"
          error={errors.title?.message}
          autoFocus
        />
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Description</span>
          <textarea
            {...register("description")}
            rows={3}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            placeholder="Optional details…"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Project" {...register("project_id")} error={errors.project_id?.message}>
            <option value="">No project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select label="Assignee" {...register("assignee_id")} error={errors.assignee_id?.message}>
            <option value="">Assign to me</option>
            {members.map((member) => (
              <option key={member.user_id} value={member.user_id}>
                {member.user_id === myUserId ? `${member.full_name} (you)` : member.full_name}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Select label="Priority" {...register("priority")} error={errors.priority?.message}>
            {PRIORITY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <Select label="Status" {...register("status")} error={errors.status?.message}>
            {TASK_STATUSES.map((value) => (
              <option key={value} value={value}>
                {STATUS_LABELS[value]}
              </option>
            ))}
          </Select>
          <Input label="Due date" type="date" {...register("due_date")} error={errors.due_date?.message} />
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Board card
// ---------------------------------------------------------------------------

function TaskBoardCard({
  task,
  canUpdate,
  onOpen,
  onStatusChange,
}: {
  task: UserTask;
  canUpdate: boolean;
  onOpen: (task: UserTask) => void;
  onStatusChange: (task: UserTask, next: string) => void;
}) {
  return (
    <article className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition-colors hover:border-brand-300">
      <button type="button" onClick={() => onOpen(task)} className="w-full text-left">
        <span
          className={`block text-sm font-medium ${
            task.status === "done" ? "text-slate-400 line-through" : "text-slate-800"
          }`}
        >
          {task.title}
        </span>
      </button>
      {task.description && (
        <p className="mt-1 line-clamp-2 text-xs text-slate-500">{task.description}</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Badge variant={PRIORITY_BADGE[task.priority] ?? "neutral"}>{task.priority}</Badge>
        {!canUpdate && statusBadge(task.status)}
        {isOverdue(task) && <Badge variant="danger">Overdue</Badge>}
      </div>
      <div className="mt-2 space-y-1 text-xs text-slate-500">
        <p className="flex items-center gap-1.5">
          <FolderKanban className="size-3.5 shrink-0 text-slate-400" aria-hidden />
          <span className="truncate">{task.project_name ?? "No project"}</span>
        </p>
        <p className="flex items-center gap-1.5">
          {task.assignee_name ? (
            <>
              <span
                className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[9px] font-bold text-brand-700"
                aria-hidden
              >
                {initials(task.assignee_name)}
              </span>
              <span className="truncate">{task.assignee_name}</span>
            </>
          ) : (
            <span className="text-slate-400">Unassigned</span>
          )}
        </p>
        {task.due_date ? (
          <p>
            <DueDateText date={task.due_date} status={task.status} className="text-xs" />
          </p>
        ) : (
          <p className="text-slate-400">No due date</p>
        )}
      </div>
      {canUpdate && (
        <div className="mt-3">
          <Select
            label=""
            value={task.status}
            onChange={(e) => onStatusChange(task, e.target.value)}
            className="h-9 text-xs"
            aria-label={`Move ${task.title} to a different status`}
          >
            {TASK_STATUSES.map((value) => (
              <option key={value} value={value}>
                {STATUS_LABELS[value]}
              </option>
            ))}
          </Select>
        </div>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------
// Tasks page (T-324)
// ---------------------------------------------------------------------------

type TaskScope = "mine" | "projects" | "workspace";

export function TasksPage() {
  usePageTitle("Tasks — BizFlow");
  const [searchParams] = useSearchParams();
  const projectParam = searchParams.get("project");

  const initialScope = ((): TaskScope => {
    const scopeParam = searchParams.get("scope");
    if (scopeParam === "mine" || scopeParam === "projects" || scopeParam === "workspace") {
      return scopeParam;
    }
    return projectParam ? "workspace" : "mine";
  })();
  const statusParam = searchParams.get("status");
  const initialStatus: TaskStatus | "" =
    statusParam && (TASK_STATUSES as readonly string[]).includes(statusParam)
      ? (statusParam as TaskStatus)
      : "";

  const [scope, setScope] = useState<TaskScope>(initialScope);
  const [statusFilter, setStatusFilter] = useState<string>(initialStatus);
  const [priorityFilter, setPriorityFilter] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [projectFilter, setProjectFilter] = useState(projectParam ?? "");
  const [qInput, setQInput] = useState(searchParams.get("q") ?? "");
  const debouncedQ = useDebouncedValue(qInput, 300);
  const [view, setView] = useState<"list" | "board">("list");
  const [showCancelled, setShowCancelled] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  useEffect(() => {
    if (projectParam !== null) setProjectFilter(projectParam);
  }, [projectParam]);

  const dataset = useDemoDataset();
  const isDemo = dataset !== null;
  const { data: me } = useMe();
  const myUserId = me?.user.id ?? null;
  const canManageWorkspace = useCanManageWorkspace();

  // Search runs server-side (`q`); status/priority/assignee/project are
  // client-side filters over the loaded rows (the API has no such params).
  const tasksQuery = useMyTasks({ scope, q: debouncedQ || undefined });
  const projectsQuery = useMyProjects();
  const membersQuery = useWorkspaceMembers();
  const updateTask = useUpdateTask();
  const toast = useToast();

  const demoTasks = useMemo(() => (dataset ? mapDemoTasks(dataset) : []), [dataset]);

  const scopedItems = useMemo(() => {
    if (dataset) {
      const q = debouncedQ.trim().toLowerCase();
      return demoTasks.filter((task) => {
        if (scope === "mine" && !task.assignee_id) return false;
        if (scope === "projects" && !task.project_id) return false;
        if (q && !task.title.toLowerCase().includes(q)) return false;
        return true;
      });
    }
    return tasksQuery.data ?? [];
  }, [dataset, demoTasks, scope, debouncedQ, tasksQuery.data]);

  const filtered = scopedItems.filter(
    (task) =>
      (!statusFilter || task.status === statusFilter) &&
      (!priorityFilter || task.priority === priorityFilter) &&
      (!assigneeFilter ||
        (assigneeFilter === UNASSIGNED_FILTER
          ? !task.assignee_id
          : task.assignee_id === assigneeFilter)) &&
      (!projectFilter || task.project_id === projectFilter),
  );

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const task of scopedItems) counts[task.status] = (counts[task.status] ?? 0) + 1;
    return counts;
  }, [scopedItems]);

  const overdueCount = filtered.filter(isOverdue).length;
  const filtersActive = Boolean(statusFilter || priorityFilter || assigneeFilter || projectFilter);

  const projectOptions = dataset
    ? (dataset.projects as unknown as DemoProjectFixtureRef[]).map((p) => ({ id: p.id, name: p.name }))
    : (projectsQuery.data ?? []).map((p) => ({ id: p.id, name: p.name }));
  const memberOptions: ProjectMember[] = dataset
    ? demoMembersFromTasks(demoTasks)
    : (membersQuery.data ?? []);

  const canUpdateTask = (task: UserTask) =>
    !isDemo && (task.assignee_id === myUserId || canManageWorkspace);

  const detailTask = scopedItems.find((task) => task.id === detailId) ?? null;

  const onQuickStatus = async (task: UserTask, next: string) => {
    if (isDemo || !canUpdateTask(task)) return;
    try {
      await updateTask.mutateAsync({ id: task.id, values: { status: next } });
      toast.success(`"${task.title}" → ${STATUS_LABELS[next] ?? next}.`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const clearFilters = () => {
    setStatusFilter("");
    setPriorityFilter("");
    setAssigneeFilter("");
    setProjectFilter("");
  };

  if (!isDemo && tasksQuery.isLoading) {
    return (
      <AppShell title="Tasks">
        <SkeletonRows rows={6} cols={4} />
      </AppShell>
    );
  }

  const cancelledTasks = filtered.filter((task) => task.status === "cancelled");

  return (
    <AppShell title="Tasks">
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold tracking-tight text-slate-900">Tasks</h2>
              {isDemo && <Badge variant="purple">Demo data</Badge>}
              {overdueCount > 0 && (
                <Badge variant="danger" dot>
                  {overdueCount} overdue
                </Badge>
              )}
            </div>
            <p className="text-sm text-slate-500">
              Create tasks, update status, and leave notes — completing a task notifies workspace
              admins.
            </p>
          </div>
          {!isDemo && (
            <Button
              onClick={() => setCreateOpen(true)}
              icon={<Plus className="size-4" aria-hidden />}
            >
              New task
            </Button>
          )}
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3 card-shadow">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Task scope">
              {(
                [
                  { id: "mine", label: "Assigned to me" },
                  { id: "projects", label: "My projects" },
                  { id: "workspace", label: "Whole workspace" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={scope === item.id}
                  onClick={() => setScope(item.id)}
                  className={`rounded-md px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                    scope === item.id
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <Input
              label=""
              placeholder="Search titles…"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              containerClassName="min-w-52 flex-1"
              aria-label="Search tasks"
              icon={<Search className="size-4" aria-hidden />}
            />
            <div
              className="flex gap-1 rounded-lg bg-slate-100 p-1"
              role="group"
              aria-label="Task view"
            >
              <button
                type="button"
                aria-pressed={view === "list"}
                onClick={() => setView("list")}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                  view === "list"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                <List className="size-4" aria-hidden />
                List
              </button>
              <button
                type="button"
                aria-pressed={view === "board"}
                onClick={() => setView("board")}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                  view === "board"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                <LayoutGrid className="size-4" aria-hidden />
                Board
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
            <div className="flex flex-wrap gap-1.5 pt-1.5" aria-label="Status filter">
              <button
                type="button"
                onClick={() => setStatusFilter("")}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  statusFilter === ""
                    ? "bg-ink-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                All <span className="opacity-70">({scopedItems.length})</span>
              </button>
              {TASK_STATUSES.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setStatusFilter(value)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    statusFilter === value
                      ? "bg-ink-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {STATUS_LABELS[value]}{" "}
                  <span className="opacity-70">({statusCounts[value] ?? 0})</span>
                </button>
              ))}
            </div>
            <Select
              label=""
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              containerClassName="w-40"
              aria-label="Filter by priority"
            >
              <option value="">All priorities</option>
              {PRIORITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <Select
              label=""
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              containerClassName="w-48"
              aria-label="Filter by assignee"
            >
              <option value="">All assignees</option>
              <option value={UNASSIGNED_FILTER}>Unassigned</option>
              {memberOptions.map((member) => (
                <option key={member.user_id} value={member.user_id}>
                  {member.full_name}
                </option>
              ))}
            </Select>
            <Select
              label=""
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              containerClassName="w-48"
              aria-label="Filter by project"
            >
              <option value="">All projects</option>
              {projectOptions.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </Select>
            {filtersActive && (
              <Button
                variant="ghost"
                size="sm"
                onClick={clearFilters}
                className="mt-1.5"
                icon={<X className="size-3.5" aria-hidden />}
              >
                Clear filters
              </Button>
            )}
          </div>
        </div>

        {!isDemo && tasksQuery.isError && (
          <Alert variant="error">Couldn't load tasks. Refresh and try again.</Alert>
        )}

        {view === "list" ? (
          <Card>
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle>Tasks</CardTitle>
                <CardDescription>
                  {filtered.length} matching {filtered.length === 1 ? "task" : "tasks"}
                  {overdueCount > 0 && (
                    <span className="font-semibold text-rose-600"> · {overdueCount} overdue</span>
                  )}
                </CardDescription>
              </div>
              <Badge variant="brand">{filtered.length}</Badge>
            </div>
            {filtered.length === 0 ? (
              <EmptyState
                icon={ListTodo}
                title={filtersActive || debouncedQ ? "No tasks match your filters" : "No tasks here yet"}
                description={
                  filtersActive || debouncedQ
                    ? "Try clearing a filter or two."
                    : isDemo
                      ? "Nothing to show for this scope in the demo data."
                      : "Create your first task to get started."
                }
                action={
                  !isDemo && !filtersActive && !debouncedQ ? (
                    <Button
                      onClick={() => setCreateOpen(true)}
                      icon={<Plus className="size-4" aria-hidden />}
                    >
                      New task
                    </Button>
                  ) : filtersActive ? (
                    <Button variant="outline" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <ul className="mt-4 space-y-2">
                {filtered.map((task) => {
                  const overdue = isOverdue(task);
                  const editable = canUpdateTask(task);
                  return (
                    <li
                      key={task.id}
                      className={`flex flex-wrap items-center gap-3 rounded-lg border border-slate-100 px-3 py-2.5 transition-colors hover:border-slate-200 hover:bg-slate-50/60 ${
                        overdue ? "border-l-4 border-l-rose-400 bg-rose-50/50" : ""
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setDetailId(task.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <span
                          className={`block truncate text-sm font-medium ${
                            task.status === "done" ? "text-slate-400 line-through" : "text-slate-800"
                          }`}
                        >
                          {task.title}
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-500">
                          {task.project_name ?? "No project"}
                          {task.assignee_name && ` · ${task.assignee_name}`}
                          {task.due_date && (
                            <>
                              {" · "}
                              <DueDateText date={task.due_date} status={task.status} />
                            </>
                          )}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge variant={PRIORITY_BADGE[task.priority] ?? "neutral"}>
                          {task.priority}
                        </Badge>
                        {statusBadge(task.status)}
                        {editable && (
                          <>
                            <Select
                              label=""
                              value={task.status}
                              onChange={(e) => void onQuickStatus(task, e.target.value)}
                              containerClassName="w-36"
                              aria-label={`Status for ${task.title}`}
                            >
                              {TASK_STATUSES.map((value) => (
                                <option key={value} value={value}>
                                  {STATUS_LABELS[value]}
                                </option>
                              ))}
                            </Select>
                            {task.status !== "done" && task.status !== "cancelled" && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void onQuickStatus(task, "done")}
                                icon={<CheckCircle2 className="size-3.5" aria-hidden />}
                              >
                                Complete
                              </Button>
                            )}
                            {(task.status === "done" || task.status === "cancelled") && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void onQuickStatus(task, "todo")}
                                icon={<RotateCcw className="size-3.5" aria-hidden />}
                              >
                                Reopen
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        ) : (
          <div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {BOARD_COLUMNS.map((column) => {
                const columnTasks = filtered.filter((task) => task.status === column.id);
                return (
                  <section
                    key={column.id}
                    aria-label={column.label}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <div className="flex items-center justify-between gap-2 px-1">
                      <h3 className="text-sm font-semibold text-slate-700">{column.label}</h3>
                      <Badge variant="neutral">{columnTasks.length}</Badge>
                    </div>
                    <div className="mt-3 space-y-2">
                      {columnTasks.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                          No tasks
                        </p>
                      ) : (
                        columnTasks.map((task) => (
                          <TaskBoardCard
                            key={task.id}
                            task={task}
                            canUpdate={canUpdateTask(task)}
                            onOpen={(t) => setDetailId(t.id)}
                            onStatusChange={onQuickStatus}
                          />
                        ))
                      )}
                    </div>
                  </section>
                );
              })}
            </div>

            <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => setShowCancelled((open) => !open)}
                aria-expanded={showCancelled}
                className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-slate-50"
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-slate-600">
                  Cancelled
                  <Badge variant="neutral">{cancelledTasks.length}</Badge>
                </span>
                {showCancelled ? (
                  <ChevronDown className="size-4 text-slate-400" aria-hidden />
                ) : (
                  <ChevronRight className="size-4 text-slate-400" aria-hidden />
                )}
              </button>
              {showCancelled && (
                <div className="grid gap-3 border-t border-slate-100 p-3 sm:grid-cols-2 lg:grid-cols-3">
                  {cancelledTasks.length === 0 ? (
                    <p className="text-sm text-slate-400 sm:col-span-2 lg:col-span-3">
                      No cancelled tasks.
                    </p>
                  ) : (
                    cancelledTasks.map((task) => (
                      <TaskBoardCard
                        key={task.id}
                        task={task}
                        canUpdate={canUpdateTask(task)}
                        onOpen={(t) => setDetailId(t.id)}
                        onStatusChange={onQuickStatus}
                      />
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {!isDemo && (
          <CreateTaskDialog
            open={createOpen}
            onClose={() => setCreateOpen(false)}
            projects={projectOptions}
            members={memberOptions}
            myUserId={myUserId}
          />
        )}
        <TaskDetailDialog
          task={detailTask}
          canUpdate={detailTask ? canUpdateTask(detailTask) : false}
          readOnly={isDemo}
          onClose={() => setDetailId(null)}
        />
      </div>
    </AppShell>
  );
}

export default TasksPage;
