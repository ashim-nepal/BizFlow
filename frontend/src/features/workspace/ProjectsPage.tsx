import { useState } from "react";
import { CalendarDays, Users } from "lucide-react";

import { AppShell, PageLoading } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { DueDateText, ProjectDurationText } from "@/components/ui/DueDate";
import { projectTiming } from "@/lib/dates";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/toast-context";
import {
  useAddNote,
  useMyProjects,
  useProjectMembers,
  useProjectNotes,
} from "@/features/workspace/hooks";
import { errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";
import type { UserProject } from "@/lib/types";

const PROJECT_BADGE: Record<string, "neutral" | "brand" | "success" | "warning" | "danger"> = {
  planned: "neutral",
  active: "brand",
  on_hold: "warning",
  completed: "success",
  cancelled: "danger",
};

function ProjectNotesPanel({ projectId }: { projectId: string }) {
  const notes = useProjectNotes(projectId);
  const addNote = useAddNote();
  const toast = useToast();
  const [body, setBody] = useState("");

  const onAdd = async () => {
    if (!body.trim()) return;
    try {
      await addNote.mutateAsync({ kind: "project", id: projectId, body: body.trim() });
      setBody("");
      toast.success("Note added.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="space-y-3">
      <span className="block text-sm font-semibold text-slate-700">Project notes</span>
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
          placeholder="Add a project note…"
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
        >
          Add
        </Button>
      </div>
    </div>
  );
}

function ProjectDetailDialog({
  project,
  onClose,
}: {
  project: UserProject | null;
  onClose: () => void;
}) {
  const members = useProjectMembers(project?.id ?? null);
  const pct =
    project && project.task_count > 0
      ? Math.round((project.tasks_done / project.task_count) * 100)
      : 0;
  const timing = project ? projectTiming(project.start_date, project.due_date, project.created_at) : null;

  return (
    <Dialog
      open={Boolean(project)}
      onClose={onClose}
      title={project?.name ?? "Project"}
      description={project?.description ?? undefined}
      size="lg"
      footer={
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      }
    >
      {project && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={PROJECT_BADGE[project.status] ?? "neutral"}>
              {project.status.replace(/_/g, " ")}
            </Badge>
            {project.my_role && <Badge variant="brand">your role: {project.my_role}</Badge>}
            {project.start_date && (
              <span className="text-xs text-slate-500">
                start {new Date(`${project.start_date}T00:00:00`).toLocaleDateString()}
              </span>
            )}
            {project.due_date && <DueDateText date={project.due_date} className="text-xs" />}
          </div>

          <div>
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-700">Progress</span>
              <span className="text-slate-500">
                {project.tasks_done}/{project.task_count} tasks ({pct}%)
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-brand-500 transition-all"
                style={{ width: `${pct}%` }}
                aria-hidden
              />
            </div>
          </div>

          {timing && project.due_date && (
            <div>
              <div className="flex items-center justify-between text-sm">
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
              <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                <span>
                  {project.start_date
                    ? `Started ${new Date(`${project.start_date}T00:00:00`).toLocaleDateString()}`
                    : "Started at creation"}
                </span>
                <span aria-hidden>→</span>
                <span>Due</span>
                <DueDateText date={project.due_date} />
              </p>
            </div>
          )}

          <div>
            <span className="block text-sm font-semibold text-slate-700">
              Members ({members.data?.length ?? project.member_count})
            </span>
            {members.isLoading ? (
              <p className="mt-2 text-sm text-slate-400">Loading members…</p>
            ) : (
              <ul className="mt-2 flex flex-wrap gap-2">
                {(members.data ?? []).map((m) => (
                  <li key={m.user_id}>
                    <Badge variant={m.role === "lead" ? "brand" : "neutral"}>
                      {m.full_name} · {m.role}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <ProjectNotesPanel projectId={project.id} />
        </div>
      )}
    </Dialog>
  );
}

export function ProjectsPage() {
  usePageTitle("Projects — BizFlow");
  const projects = useMyProjects();
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [detail, setDetail] = useState<UserProject | null>(null);

  if (projects.isLoading) {
    return (
      <AppShell title="Projects">
        <PageLoading />
      </AppShell>
    );
  }

  const searched = (projects.data ?? []).filter((p) =>
    q.trim() ? p.name.toLowerCase().includes(q.trim().toLowerCase()) : true,
  );
  const items =
    statusFilter === "all" ? searched : searched.filter((p) => p.status === statusFilter);
  const statuses = Array.from(new Set((projects.data ?? []).map((p) => p.status))).sort();

  return (
    <AppShell title="Projects">
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">Projects</h2>
          <p className="text-sm text-slate-500">
            Your workspace projects — progress, members and notes. Projects are created by
            admins.
          </p>
        </div>
        <Input
          label=""
          placeholder="Search projects…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          containerClassName="w-56"
          aria-label="Search projects"
        />
      </div>

      {statuses.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Project status filter">
          <button
            type="button"
            onClick={() => setStatusFilter("all")}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              statusFilter === "all"
                ? "bg-ink-900 text-white"
                : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
            }`}
          >
            All statuses
          </button>
          {statuses.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                statusFilter === status
                  ? "bg-ink-900 text-white"
                  : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
              }`}
            >
              {status.replace(/_/g, " ")}
            </button>
          ))}
        </div>
      )}

      {projects.isError && (
        <Alert variant="error">Couldn't load projects. Refresh and try again.</Alert>
      )}

      {items.length === 0 ? (
        <Card>
          <p className="py-10 text-center text-sm text-slate-400">
            No projects{q ? " match your search" : " yet"}.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((project) => {
            const pct =
              project.task_count > 0
                ? Math.round((project.tasks_done / project.task_count) * 100)
                : 0;
            return (
              <button key={project.id} type="button" onClick={() => setDetail(project)}>
                <Card className="h-full text-left transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="min-w-0 truncate">{project.name}</CardTitle>
                    <Badge variant={PROJECT_BADGE[project.status] ?? "neutral"}>
                      {project.status.replace(/_/g, " ")}
                    </Badge>
                  </div>
                  <CardDescription className="mt-1 line-clamp-2 min-h-10">
                    {project.description || "No description."}
                  </CardDescription>
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>
                        {project.tasks_done}/{project.task_count} tasks
                      </span>
                      <span>{pct}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-brand-500"
                        style={{ width: `${pct}%` }}
                        aria-hidden
                      />
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
                    <span className="flex items-center gap-1">
                      <Users className="size-3.5" aria-hidden />
                      {project.member_count} members
                    </span>
                    <span className="flex items-center gap-1">
                      <CalendarDays className="size-3.5" aria-hidden />
                      <ProjectDurationText
                        start={project.start_date}
                        due={project.due_date}
                        createdAt={project.created_at}
                      />
                    </span>
                  </div>
                </Card>
              </button>
            );
          })}
        </div>
      )}

      <ProjectDetailDialog project={detail} onClose={() => setDetail(null)} />
    </div>
    </AppShell>
  );
}

export default ProjectsPage;
