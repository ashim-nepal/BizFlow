import { useState } from "react";
import { CheckCircle2, MessageSquarePlus, Plus, RotateCcw } from "lucide-react";

import { AppShell, PageLoading } from "@/components/layout/AppShell";
import { DueDateText } from "@/components/ui/DueDate";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/toast-context";
import { errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";
import type { UserTask } from "@/lib/types";
import {
  useAddNote,
  useCreateTask,
  useMyProjects,
  useMyTasks,
  useTaskNotes,
  useUpdateTask,
} from "@/features/workspace/hooks";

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

function statusBadge(status: string) {
  return <Badge variant={STATUS_BADGE[status] ?? "neutral"}>{STATUS_LABELS[status] ?? status}</Badge>;
}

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

function TaskDetailDialog({ task, onClose }: { task: UserTask | null; onClose: () => void }) {
  const updateTask = useUpdateTask();
  const toast = useToast();

  const onStatus = async (status: string) => {
    if (!task) return;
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
            <Select
              label=""
              value={task.status}
              onChange={(e) => void onStatus(e.target.value)}
              containerClassName="w-44"
            >
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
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
            {task.completed_at && (
              <Badge variant="success">
                completed {new Date(task.completed_at).toLocaleString()}
              </Badge>
            )}
          </div>
          <p className="text-sm leading-relaxed text-slate-600 whitespace-pre-wrap">
            {task.description || "No description."}
          </p>
          <TaskNotesPanel taskId={task.id} />
        </div>
      )}
    </Dialog>
  );
}

function CreateTaskDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const createTask = useCreateTask();
  const projects = useMyProjects();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [projectId, setProjectId] = useState("");
  const [priority, setPriority] = useState("medium");
  const [dueDate, setDueDate] = useState("");

  const reset = () => {
    setTitle("");
    setDescription("");
    setProjectId("");
    setPriority("medium");
    setDueDate("");
  };

  const onSave = async () => {
    try {
      await createTask.mutateAsync({
        title: title.trim(),
        description: description.trim() || undefined,
        project_id: projectId || undefined,
        priority,
        due_date: dueDate || undefined,
      });
      toast.success("Task created.");
      reset();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New task"
      description="Tasks are assigned to you by default."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => void onSave()}
            loading={createTask.isPending}
            disabled={title.trim().length < 2}
          >
            Create
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Input
          label="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Follow up with Acme"
        />
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Description</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            placeholder="Optional details…"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <Select label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">No project</option>
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </Select>
          <Input
            label="Due date"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </div>
      </div>
    </Dialog>
  );
}

export function TasksPage() {
  usePageTitle("Tasks — BizFlow");
  const [scope, setScope] = useState<"mine" | "projects" | "workspace">("mine");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<UserTask | null>(null);

  const tasks = useMyTasks({ scope, status: status || undefined, q: q || undefined });
  const updateTask = useUpdateTask();
  const toast = useToast();

  const onQuickStatus = async (task: UserTask, next: string) => {
    try {
      await updateTask.mutateAsync({ id: task.id, values: { status: next } });
      toast.success(`"${task.title}" → ${STATUS_LABELS[next] ?? next}.`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (tasks.isLoading) {
    return (
      <AppShell title="Tasks">
        <PageLoading />
      </AppShell>
    );
  }

  const items = tasks.data ?? [];

  return (
    <AppShell title="Tasks">
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">My tasks</h2>
          <p className="text-sm text-slate-500">
            Create tasks, update status, and leave notes — completing a task notifies workspace
            admins.
          </p>
        </div>
        <Button
          onClick={() => setCreateOpen(true)}
          icon={<Plus className="size-4" aria-hidden />}
        >
          New task
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 card-shadow">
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
        <div className="flex flex-wrap gap-1.5" aria-label="Status filter">
          <button
            type="button"
            onClick={() => setStatus("")}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              status === ""
                ? "bg-ink-900 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            Any status
          </button>
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setStatus(value)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                status === value
                  ? "bg-ink-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <Input
          label=""
          placeholder="Search titles…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          containerClassName="min-w-52 flex-1"
          aria-label="Search tasks"
        />
      </div>

      {tasks.isError && (
        <Alert variant="error">Couldn't load tasks. Refresh and try again.</Alert>
      )}

      <Card>
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle>Tasks</CardTitle>
            <CardDescription>
              {items.length} matching {items.length === 1 ? "task" : "tasks"}
            </CardDescription>
          </div>
          <Badge variant="brand">{items.length}</Badge>
        </div>
        {items.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-400">
            Nothing here yet — create your first task.
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {items.map((task) => (
              <li
                key={task.id}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-100 px-3 py-2.5 transition-colors hover:border-slate-200 hover:bg-slate-50/60"
              >
                <button
                  type="button"
                  onClick={() => setDetail(task)}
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
                    {scope !== "mine" && task.assignee_name && ` · ${task.assignee_name}`}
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
                  <Select
                    label=""
                    value={task.status}
                    onChange={(e) => void onQuickStatus(task, e.target.value)}
                    containerClassName="w-36"
                    aria-label={`Status for ${task.title}`}
                  >
                    {Object.entries(STATUS_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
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
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <CreateTaskDialog open={createOpen} onClose={() => setCreateOpen(false)} />
      <TaskDetailDialog task={detail} onClose={() => setDetail(null)} />
    </div>
    </AppShell>
  );
}

export default TasksPage;
