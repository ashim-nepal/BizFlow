import { zodResolver } from "@hookform/resolvers/zod";
import {
  Archive,
  Building2,
  CalendarDays,
  FolderKanban,
  Plus,
  RotateCcw,
  Search,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";

import { AppShell } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { DueDateText, ProjectDurationText } from "@/components/ui/DueDate";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { SkeletonCards } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/toast-context";
import { useCustomers } from "@/features/billing/hooks";
import type { DemoDataset } from "@/features/demo/demoStorage";
import { useDemoDataset } from "@/features/demo/DemoDataProvider";
import {
  useAddNote,
  useArchiveProject,
  useCanManageWorkspace,
  useCreateProject,
  useProjectNotes,
  useProjectsPage,
  useUnarchiveProject,
  useUpdateProject,
  type ProjectCreateInput,
} from "@/features/workspace/hooks";
import { ApiError, errorMessage } from "@/lib/errors";
import type { UserProject } from "@/lib/types";
import { useDebouncedValue } from "@/lib/useDebouncedValue";
import { usePageTitle } from "@/lib/usePageTitle";
import { projectSchema, type ProjectValues } from "@/lib/validation";

const PAGE_SIZE = 20;

export const PROJECT_STATUS_OPTIONS = [
  { value: "planned", label: "Planned" },
  { value: "in_progress", label: "In progress" },
  { value: "on_hold", label: "On hold" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
] as const;

export const PROJECT_BADGE: Record<string, "neutral" | "brand" | "success" | "warning" | "danger"> = {
  planned: "neutral",
  in_progress: "brand",
  on_hold: "warning",
  completed: "success",
  cancelled: "danger",
};

function projectStatusValue(status: string): ProjectValues["status"] {
  return PROJECT_STATUS_OPTIONS.some((option) => option.value === status)
    ? (status as ProjectValues["status"])
    : "planned";
}

// ---------------------------------------------------------------------------
// Demo fixtures (T-333): mapped onto the API shapes so the same rendering
// path serves fixture and live data. Mutation controls stay hidden in demo.
// ---------------------------------------------------------------------------

interface DemoCustomerFixture {
  id: string;
  name: string;
}

interface DemoProjectFixture {
  id: string;
  customer_id: string | null;
  name: string;
  description: string | null;
  status: string;
  start_date: string | null;
  due_date: string | null;
  archived_at?: string | null;
  created_at: string;
}

interface DemoTaskFixtureRef {
  id: string;
  project_id: string | null;
  status: string;
}

export function getDemoCustomers(dataset: DemoDataset): { id: string; name: string }[] {
  return (dataset.customers as unknown as DemoCustomerFixture[]).map((c) => ({
    id: c.id,
    name: c.name,
  }));
}

export function getDemoProjects(dataset: DemoDataset): UserProject[] {
  const customers = new Map(getDemoCustomers(dataset).map((c) => [c.id, c.name]));
  const tasks = dataset.tasks as unknown as DemoTaskFixtureRef[];
  const counts = new Map<string, { total: number; done: number }>();
  for (const task of tasks) {
    if (!task.project_id) continue;
    const entry = counts.get(task.project_id) ?? { total: 0, done: 0 };
    entry.total += 1;
    if (task.status === "done") entry.done += 1;
    counts.set(task.project_id, entry);
  }
  return (dataset.projects as unknown as DemoProjectFixture[]).map((p) => ({
    id: p.id,
    organization_id: "demo",
    name: p.name,
    description: p.description,
    status: p.status,
    customer_id: p.customer_id,
    customer_name: p.customer_id ? (customers.get(p.customer_id) ?? null) : null,
    start_date: p.start_date,
    due_date: p.due_date,
    archived_at: p.archived_at ?? null,
    created_at: p.created_at,
    task_count: counts.get(p.id)?.total ?? 0,
    tasks_done: counts.get(p.id)?.done ?? 0,
    member_count: 0,
    my_role: null,
  }));
}

// ---------------------------------------------------------------------------
// Project notes (shared by the detail page)
// ---------------------------------------------------------------------------

export function ProjectNotesPanel({ projectId }: { projectId: string }) {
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

// ---------------------------------------------------------------------------
// Create / edit project dialog (T-323) — single home, reused by the project
// detail page. Customer "None" and blank dates become explicit nulls on
// PATCH so the backend clears those fields; 409 duplicate names surface as
// an inline field error.
// ---------------------------------------------------------------------------

export interface ProjectFormDialogProps {
  open: boolean;
  /** When set, the dialog edits this project; otherwise it creates one. */
  project?: UserProject | null;
  customers: { id: string; name: string }[];
  onClose: () => void;
  onSaved?: () => void;
}

const PROJECT_FORM_ID = "project-form";

export function ProjectFormDialog({
  open,
  project,
  customers,
  onClose,
  onSaved,
}: ProjectFormDialogProps) {
  const createProject = useCreateProject();
  const updateProject = useUpdateProject();
  const toast = useToast();
  const isEdit = Boolean(project);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<ProjectValues>({
    resolver: zodResolver(projectSchema),
    defaultValues: {
      name: "",
      description: "",
      status: "planned",
      customer_id: "",
      start_date: "",
      due_date: "",
    },
  });
  const saving = createProject.isPending || updateProject.isPending;

  // Reset only on the closed→open transition so a background refetch
  // (new project object identity) can't wipe in-progress typing.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    reset(
      project
        ? {
            name: project.name,
            description: project.description ?? "",
            status: projectStatusValue(project.status),
            customer_id: project.customer_id ?? "",
            start_date: project.start_date ?? "",
            due_date: project.due_date ?? "",
          }
        : {
            name: "",
            description: "",
            status: "planned",
            customer_id: "",
            start_date: "",
            due_date: "",
          },
    );
  }, [open, project, reset]);

  const onSubmit = async (values: ProjectValues) => {
    const payload: ProjectCreateInput = {
      name: values.name.trim(),
      description: values.description?.trim() || null,
      status: values.status,
      customer_id: values.customer_id?.trim() ? values.customer_id : null,
      start_date: values.start_date?.trim() || null,
      due_date: values.due_date?.trim() || null,
    };
    try {
      if (project) {
        await updateProject.mutateAsync({ id: project.id, values: payload });
        toast.success("Project updated.");
      } else {
        await createProject.mutateAsync(payload);
        toast.success("Project created.");
      }
      onClose();
      onSaved?.();
    } catch (e) {
      if (e instanceof ApiError && e.code === "PROJECT_NAME_EXISTS") {
        setError("name", {
          message: "A project with that name already exists in this workspace.",
        });
      } else {
        setError("root", { message: errorMessage(e) });
      }
      toast.error(errorMessage(e));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={isEdit ? "Edit project" : "New project"}
      description={
        isEdit
          ? "Update the project name, status, customer and dates."
          : "Projects are visible to everyone in this workspace."
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={PROJECT_FORM_ID} loading={saving}>
            {isEdit ? "Save changes" : "Create project"}
          </Button>
        </>
      }
    >
      <form id={PROJECT_FORM_ID} onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
        {errors.root?.message && (
          <Alert variant="error" onDismiss={() => setError("root", { message: "" })}>
            {errors.root.message}
          </Alert>
        )}
        <Input
          {...register("name")}
          label="Project name"
          placeholder="e.g. Website redesign"
          error={errors.name?.message}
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
          <Select label="Status" {...register("status")} error={errors.status?.message}>
            {PROJECT_STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <Select label="Customer" {...register("customer_id")} error={errors.customer_id?.message}>
            <option value="">None</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            {...register("start_date")}
            label="Start date"
            type="date"
            error={errors.start_date?.message}
          />
          <Input
            {...register("due_date")}
            label="Due date"
            type="date"
            error={errors.due_date?.message}
          />
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Projects list (T-323)
// ---------------------------------------------------------------------------

export function ProjectsPage() {
  usePageTitle("Projects — BizFlow");
  const navigate = useNavigate();
  const toast = useToast();
  const dataset = useDemoDataset();
  const isDemo = dataset !== null;
  const canManage = useCanManageWorkspace();

  const [searchInput, setSearchInput] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput, 300);
  const [statusFilter, setStatusFilter] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<UserProject | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<UserProject | null>(null);

  const archiveProject = useArchiveProject();
  const unarchiveProject = useUnarchiveProject();

  // Any filter change returns to the first page (handled in the filter
  // onChange handlers below rather than an effect).

  const projectsQuery = useProjectsPage({
    q: debouncedSearch || undefined,
    status: statusFilter || undefined,
    customerId: customerFilter || undefined,
    includeArchived,
    page,
    pageSize: PAGE_SIZE,
    enabled: !isDemo,
  });
  const customersQuery = useCustomers();

  const customerOptions = useMemo(
    () =>
      dataset
        ? getDemoCustomers(dataset)
        : (customersQuery.data ?? []).map((c) => ({ id: c.id, name: c.name })),
    [dataset, customersQuery.data],
  );

  const demoProjects = useMemo(() => (dataset ? getDemoProjects(dataset) : []), [dataset]);
  const demoFiltered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return demoProjects.filter(
      (p) =>
        (includeArchived || !p.archived_at) &&
        (!statusFilter || p.status === statusFilter) &&
        (!customerFilter || p.customer_id === customerFilter) &&
        (!q || p.name.toLowerCase().includes(q)),
    );
  }, [demoProjects, debouncedSearch, statusFilter, customerFilter, includeArchived]);

  const items = isDemo
    ? demoFiltered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    : (projectsQuery.data?.items ?? []);
  const total = isDemo ? demoFiltered.length : (projectsQuery.data?.total ?? items.length);
  const filtersActive = Boolean(
    debouncedSearch.trim() || statusFilter || customerFilter || includeArchived,
  );

  const onArchiveConfirm = async () => {
    if (!archiveTarget) return;
    try {
      await archiveProject.mutateAsync(archiveTarget.id);
      toast.success(`"${archiveTarget.name}" archived.`);
      setArchiveTarget(null);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onUnarchive = async (project: UserProject) => {
    try {
      await unarchiveProject.mutateAsync(project.id);
      toast.success(`"${project.name}" restored.`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (!isDemo && projectsQuery.isLoading) {
    return (
      <AppShell title="Projects">
        <div className="space-y-5">
          <SkeletonCards count={6} />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Projects">
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold tracking-tight text-slate-900">Projects</h2>
              {isDemo && <Badge variant="purple">Demo data</Badge>}
            </div>
            <p className="text-sm text-slate-500">
              {canManage && !isDemo
                ? "Workspace projects — create, edit and archive them, then open one for tasks, members and notes."
                : "Your workspace projects — open one for its tasks, members and notes."}
            </p>
          </div>
          {canManage && !isDemo && (
            <Button onClick={() => setCreateOpen(true)} icon={<Plus className="size-4" aria-hidden />}>
              New project
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 card-shadow">
          <Input
            label=""
            placeholder="Search projects…"
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setPage(1);
            }}
            containerClassName="min-w-52 flex-1"
            aria-label="Search projects"
            icon={<Search className="size-4" aria-hidden />}
          />
          <Select
            label=""
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            containerClassName="w-44"
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            {PROJECT_STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <Select
            label=""
            value={customerFilter}
            onChange={(e) => {
              setCustomerFilter(e.target.value);
              setPage(1);
            }}
            containerClassName="w-52"
            aria-label="Filter by customer"
          >
            <option value="">All customers</option>
            {customerOptions.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}
              </option>
            ))}
          </Select>
          <label className="flex h-11 cursor-pointer items-center gap-2 text-sm font-medium text-slate-600">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => {
                setIncludeArchived(e.target.checked);
                setPage(1);
              }}
              className="size-4 accent-brand-600"
            />
            Include archived
          </label>
        </div>

        {!isDemo && projectsQuery.isError && (
          <Alert variant="error">
            Couldn't load projects. Refresh and try again.
          </Alert>
        )}

        {items.length === 0 ? (
          <Card padded={false}>
            <EmptyState
              icon={FolderKanban}
              title={filtersActive ? "No projects match your filters" : "No projects yet"}
              description={
                filtersActive
                  ? "Try a different search or clear the filters."
                  : canManage && !isDemo
                    ? "Create your first project to start tracking tasks and progress."
                    : "Projects created by workspace owners and admins will appear here."
              }
              action={
                canManage && !isDemo && !filtersActive ? (
                  <Button onClick={() => setCreateOpen(true)} icon={<Plus className="size-4" aria-hidden />}>
                    New project
                  </Button>
                ) : undefined
              }
            />
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((project) => {
              const pct =
                project.task_count > 0
                  ? Math.round((project.tasks_done / project.task_count) * 100)
                  : 0;
              const archived = Boolean(project.archived_at);
              return (
                <Card
                  key={project.id}
                  className={`h-full transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md ${
                    archived ? "opacity-70 saturate-50" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => navigate(`/projects/${project.id}`)}
                      className="min-w-0 flex-1 text-left"
                      aria-label={`Open project ${project.name}`}
                    >
                      <span className="block truncate text-base font-semibold tracking-tight text-slate-900 hover:text-brand-700">
                        {project.name}
                      </span>
                    </button>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                      {archived && <Badge variant="neutral">Archived</Badge>}
                      <Badge variant={PROJECT_BADGE[project.status] ?? "neutral"}>
                        {project.status.replace(/_/g, " ")}
                      </Badge>
                    </div>
                  </div>
                  <CardDescription className="mt-1 line-clamp-2 min-h-10">
                    {project.description || "No description."}
                  </CardDescription>
                  {project.customer_name && (
                    <p className="mt-2 flex items-center gap-1.5 truncate text-xs text-slate-500">
                      <Building2 className="size-3.5 shrink-0" aria-hidden />
                      <span className="truncate">{project.customer_name}</span>
                    </p>
                  )}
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
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                    {!isDemo ? (
                      <span className="flex items-center gap-1">
                        <Users className="size-3.5" aria-hidden />
                        {project.member_count} members
                      </span>
                    ) : (
                      <span aria-hidden />
                    )}
                    <span className="flex items-center gap-1">
                      <CalendarDays className="size-3.5" aria-hidden />
                      <ProjectDurationText
                        start={project.start_date}
                        due={project.due_date}
                        createdAt={project.created_at}
                      />
                    </span>
                  </div>
                  {project.due_date && (
                    <p className="mt-1 text-xs">
                      <DueDateText date={project.due_date} className="text-xs" />
                    </p>
                  )}
                  {!isDemo && (
                    <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => navigate(`/projects/${project.id}`)}
                      >
                        Open details
                      </Button>
                      {canManage &&
                        (archived ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void onUnarchive(project)}
                            loading={unarchiveProject.isPending}
                            icon={<RotateCcw className="size-3.5" aria-hidden />}
                          >
                            Unarchive
                          </Button>
                        ) : (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setEditingProject(project)}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setArchiveTarget(project)}
                              icon={<Archive className="size-3.5" aria-hidden />}
                            >
                              Archive
                            </Button>
                          </>
                        ))}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}

        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />

        {!isDemo && (
          <>
            <ProjectFormDialog
              open={createOpen || Boolean(editingProject)}
              project={editingProject}
              customers={customerOptions}
              onClose={() => {
                setCreateOpen(false);
                setEditingProject(null);
              }}
            />
            <ConfirmDialog
              open={Boolean(archiveTarget)}
              onClose={() => setArchiveTarget(null)}
              onConfirm={() => void onArchiveConfirm()}
              title="Archive this project?"
              description={`"${archiveTarget?.name ?? ""}" will be hidden from the active project list. Its tasks, members and notes are kept — unarchive any time to bring it back.`}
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

export default ProjectsPage;
