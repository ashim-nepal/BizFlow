import { useMemo, useState } from "react";
import { BriefcaseBusiness, CalendarMinus, CalendarPlus, CheckSquare2, History, Pencil, Plus, UserPlus } from "lucide-react";

import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { DueDateText, ProjectDurationText } from "@/components/ui/DueDate";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/toast-context";
import { useMe } from "@/features/auth/hooks";
import { useAdminOrgMembers, useAdminOrganizations, useAdminProjectStatusLog, useAdminProjects, useAdminTaskStatusLog, useAdminTasks, useAdminUsers, useAssignProjectMember, useCreateAdminProject, useCreateAdminTask, useDeleteAdminProject, useProjectMembers, useUpdateAdminProject, useUpdateAdminTask } from "@/features/admin/hooks";
import { StatusTimeline } from "@/features/workspace/StatusTimeline";
import { addDays, daysBetween } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import type { AdminProject, AdminTask } from "@/lib/types";

const PROJECT_STATUSES = [
  { value: "planned", label: "Planned" },
  { value: "in_progress", label: "In progress" },
  { value: "on_hold", label: "On hold" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
] as const;

const TASK_STATUSES = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "review", label: "Review" },
  { value: "done", label: "Done" },
  { value: "cancelled", label: "Cancelled" },
] as const;

function statusBadge(status: string, active = true) {
  if (!active) return <Badge variant="danger">Disabled</Badge>;
  if (status === "completed" || status === "done") return <Badge variant="success">{status.replace(/_/g, " ")}</Badge>;
  if (status === "in_progress" || status === "review") return <Badge variant="brand">{status.replace(/_/g, " ")}</Badge>;
  if (status === "cancelled" || status === "on_hold") return <Badge variant="warning">{status.replace(/_/g, " ")}</Badge>;
  return <Badge variant="neutral">{status.replace(/_/g, " ")}</Badge>;
}

export function ManagementTab() {
  const { data: me } = useMe();
  const toast = useToast();
  const isSuperadmin = me?.user.platform_role === "superadmin";
  // Scope cascade (T-365): admin (superadmins) -> workspace -> project/tasks.
  // Defaults are "all" at every level.
  const [adminId, setAdminId] = useState<string>("all");
  const [orgId, setOrgId] = useState<string>("all");
  const [taskProjectFilter, setTaskProjectFilter] = useState<string>("all");
  const orgs = useAdminOrganizations({ page: 1, page_size: 100 });
  const adminUsers = useAdminUsers(
    { platform_role: "admin", is_active: true, page: 1, page_size: 100 },
  );
  const projects = useAdminProjects(
    orgId !== "all" ? orgId : undefined,
    adminId !== "all" ? adminId : undefined,
  );
  const tasks = useAdminTasks(
    orgId !== "all" ? orgId : undefined,
    taskProjectFilter !== "all" ? taskProjectFilter : undefined,
    adminId !== "all" ? adminId : undefined,
  );
  const createProject = useCreateAdminProject();
  const createTask = useCreateAdminTask();
  const updateTask = useUpdateAdminTask();
  const updateProject = useUpdateAdminProject();
  const deleteProject = useDeleteAdminProject();
  const assignMember = useAssignProjectMember();

  const [projectOpen, setProjectOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [editProject, setEditProject] = useState<AdminProject | null>(null);
  const [editTask, setEditTask] = useState<AdminTask | null>(null);
  // Status history (T-368): one shared dialog for projects and tasks.
  const [historyTarget, setHistoryTarget] = useState<
    { kind: "project" | "task"; id: string; name: string } | null
  >(null);
  const projectLog = useAdminProjectStatusLog(
    historyTarget?.kind === "project" ? historyTarget.id : null,
  );
  const taskLog = useAdminTaskStatusLog(
    historyTarget?.kind === "task" ? historyTarget.id : null,
  );
  const historyEntries = historyTarget?.kind === "project" ? projectLog : taskLog;

  const [projectName, setProjectName] = useState("");
  const [projectDesc, setProjectDesc] = useState("");
  const [projectStatus, setProjectStatus] = useState("planned");
  const [projectStart, setProjectStart] = useState("");
  const [projectDue, setProjectDue] = useState("");

  const [taskTitle, setTaskTitle] = useState("");
  const [taskProject, setTaskProject] = useState("");
  const [taskAssignee, setTaskAssignee] = useState("");
  const [taskPriority, setTaskPriority] = useState("medium");
  const [taskStatus, setTaskStatus] = useState("todo");
  const [taskDesc, setTaskDesc] = useState("");
  const [taskDueDate, setTaskDueDate] = useState("");

  const [assignProject, setAssignProject] = useState("");
  const [assignUser, setAssignUser] = useState("");

  // Admins available in the cascade (superadmin sees self + platform admins).
  const cascadeAdmins = useMemo(() => {
    const fetched = (adminUsers.data?.items ?? [])
      .filter((a) => a.id !== me?.user.id)
      .map((a) => ({ id: a.id, label: `${a.full_name} — ${a.email}`, memberships: a.memberships }));
    const self = me?.user
      ? [{ id: me.user.id, label: `${me.user.full_name} (you)`, memberships: me.memberships ?? [] }]
      : [];
    return [...self, ...fetched];
  }, [adminUsers.data?.items, me]);

  const workspaceOptions = useMemo(() => {
    if (isSuperadmin) {
      if (adminId !== "all") {
        const target = cascadeAdmins.find((a) => a.id === adminId);
        return (target?.memberships ?? [])
          .filter((m) => m.status === "active")
          .map((m) => ({ id: m.organization_id, name: m.organization_name }));
      }
      return orgs.data?.items ?? [];
    }
    return (me?.memberships ?? []).map((m) => ({ id: m.organization_id, name: m.organization_name }));
  }, [isSuperadmin, adminId, cascadeAdmins, orgs.data?.items, me?.memberships]);

  const effectiveOrg = orgId !== "all" ? orgId : workspaceOptions[0]?.id || "";

  const orgMembers = useAdminOrgMembers(effectiveOrg || null);
  const projectMembers = useProjectMembers(assignProject || null);
  const selectableUsers = useMemo(
    () => (orgMembers.data ?? []).filter((m) => m.status === "active"),
    [orgMembers.data],
  );

  const selectedWorkspaceName =
    orgId === "all"
      ? "all workspaces"
      : (workspaceOptions.find((o: any) => o.id === orgId)?.name ?? "Workspace");

  const resetProjectForm = () => { setProjectName(""); setProjectDesc(""); setProjectStatus("planned"); setProjectStart(""); setProjectDue(""); setEditProject(null); };
  const resetTaskForm = () => { setTaskTitle(""); setTaskProject(""); setTaskAssignee(""); setTaskPriority("medium"); setTaskStatus("todo"); setTaskDesc(""); setTaskDueDate(""); setEditTask(null); };

  const openEditProject = (p: AdminProject) => {
    setEditProject(p);
    setProjectName(p.name);
    setProjectDesc(p.description ?? "");
    setProjectStatus(p.status);
    setProjectStart(p.start_date ?? "");
    setProjectDue(p.due_date ?? "");
    setProjectOpen(true);
  };
  const openEditTask = (t: AdminTask) => {
    setEditTask(t);
    setTaskTitle(t.title);
    setTaskProject(t.project_id ?? "");
    setTaskAssignee(t.assignee_id ?? "");
    setTaskPriority(t.priority);
    setTaskStatus(t.status);
    setTaskDesc(t.description ?? "");
    setTaskDueDate(t.due_date ?? "");
    setTaskOpen(true);
  };

  const onSaveProject = async () => {
    try {
      if (editProject) {
        await updateProject.mutateAsync({ id: editProject.id, values: { name: projectName, description: projectDesc || undefined, status: projectStatus, start_date: projectStart || null, due_date: projectDue || null } });
        toast.success("Project updated.");
      } else {
        await createProject.mutateAsync({ organization_id: effectiveOrg, name: projectName, description: projectDesc || undefined, status: projectStatus, start_date: projectStart || undefined, due_date: projectDue || undefined });
        toast.success("Project created.");
      }
      setProjectOpen(false); resetProjectForm();
    } catch (e) { toast.error(errorMessage(e)); }
  };

  /** Flexibly extend/shorten a project deadline by whole days (T-354). */
  const adjustProjectDue = async (p: AdminProject, deltaDays: number) => {
    if (!p.due_date) return;
    const next = addDays(p.due_date, deltaDays);
    const start = p.start_date ?? p.created_at.slice(0, 10);
    if (daysBetween(start, next) < 1) {
      toast.error("Deadline can't be on or before the project start.");
      return;
    }
    try {
      await updateProject.mutateAsync({ id: p.id, values: { due_date: next } });
      toast.success(
        deltaDays > 0
          ? `Deadline extended by ${deltaDays} day(s) to ${next}.`
          : `Deadline shortened by ${Math.abs(deltaDays)} day(s) to ${next}.`,
      );
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const onSaveTask = async () => {
    try {
      if (editTask) {
        await updateTask.mutateAsync({ id: editTask.id, values: { title: taskTitle, project_id: taskProject || undefined, assignee_id: taskAssignee || undefined, clear_assignee: !taskAssignee, priority: taskPriority, status: taskStatus, description: taskDesc || undefined, due_date: taskDueDate || null } });
        toast.success("Task updated.");
      } else {
        await createTask.mutateAsync({ organization_id: effectiveOrg, title: taskTitle, project_id: taskProject || undefined, assignee_id: taskAssignee || undefined, priority: taskPriority, status: taskStatus, description: taskDesc || undefined, due_date: taskDueDate || undefined });
        toast.success("Task created.");
      }
      setTaskOpen(false); resetTaskForm();
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const onToggleProjectActive = async (p: AdminProject) => {
    try {
      await updateProject.mutateAsync({ id: p.id, values: { is_active: !p.is_active } });
      toast.success(p.is_active ? "Project disabled." : "Project enabled.");
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const onDeleteProject = async (p: AdminProject) => {
    if (!window.confirm(`Delete project "${p.name}"? This is permanent and only available to superadmins.`)) return;
    try {
      await deleteProject.mutateAsync(p.id);
      toast.success("Project deleted.");
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const onAssign = async () => {
    try {
      await assignMember.mutateAsync({ projectId: assignProject, user_id: assignUser, role: "member" });
      toast.success("User assigned to project.");
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const activeProjects = (projects.data ?? []).filter((p) => p.is_active);
  const inactiveProjects = (projects.data ?? []).filter((p) => !p.is_active);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">Projects & tasks</h2>
          <p className="text-sm text-slate-500">Manage projects and tasks for <span className="font-medium text-slate-700">{selectedWorkspaceName}</span>.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isSuperadmin && (
            <Select
              label="Admin user"
              value={adminId}
              onChange={(e) => {
                setAdminId(e.target.value);
                setOrgId("all");
                setTaskProjectFilter("all");
              }}
              containerClassName="w-64"
            >
              <option value="all">All admins</option>
              {cascadeAdmins.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </Select>
          )}
          <Select
            label="Workspace"
            value={orgId}
            onChange={(e) => {
              setOrgId(e.target.value);
              setTaskProjectFilter("all");
            }}
            containerClassName="w-64"
          >
            <option value="all">All workspaces</option>
            {workspaceOptions.map((o: any) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
          <div className="self-end"><Button onClick={() => { resetProjectForm(); setProjectOpen(true); }} icon={<Plus className="size-4" />}>New project</Button></div>
          <div className="self-end"><Button variant="outline" onClick={() => { resetTaskForm(); setTaskOpen(true); }} icon={<Plus className="size-4" />}>New task</Button></div>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between gap-2">
            <div><CardTitle>Projects</CardTitle><CardDescription>Edit details, change status, or disable without deleting.</CardDescription></div>
            <Badge variant="brand">{projects.data?.length ?? 0}</Badge>
          </div>
          {projects.isError && <Alert variant="error" className="mt-3">Couldn't load projects.</Alert>}
          <div className="mt-3 space-y-3">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Active ({activeProjects.length})</p>
              <ul className="space-y-2">
                {activeProjects.map((p) => (
                  <li key={p.id} className="rounded-lg border border-slate-200 px-3 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-800 flex items-center gap-2"><BriefcaseBusiness className="size-4 text-slate-400" />{p.name}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{p.task_count} tasks · {p.member_count} members{p.customer_name ? ` · ${p.customer_name}` : ""}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          <ProjectDurationText start={p.start_date} due={p.due_date} createdAt={p.created_at} className="text-slate-500" />
                        </p>
                        {p.description && <p className="mt-1 text-xs text-slate-500 line-clamp-2">{p.description}</p>}
                      </div>
                      <div className="shrink-0">{statusBadge(p.status, p.is_active)}</div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => openEditProject(p)} icon={<Pencil className="size-3.5" />}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => setHistoryTarget({ kind: "project", id: p.id, name: p.name })} icon={<History className="size-3.5" />}>History</Button>
                      {p.due_date && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => void adjustProjectDue(p, 7)} loading={updateProject.isPending} disabled={updateProject.isPending} icon={<CalendarPlus className="size-3.5" />}>Extend +7d</Button>
                          <Button size="sm" variant="outline" onClick={() => void adjustProjectDue(p, 30)} loading={updateProject.isPending} disabled={updateProject.isPending} icon={<CalendarPlus className="size-3.5" />}>Extend +30d</Button>
                          <Button size="sm" variant="ghost" onClick={() => void adjustProjectDue(p, -7)} loading={updateProject.isPending} disabled={updateProject.isPending} icon={<CalendarMinus className="size-3.5" />}>Shorten −7d</Button>
                        </>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => onToggleProjectActive(p)} loading={updateProject.isPending} disabled={updateProject.isPending}>Disable</Button>
                      {isSuperadmin && <Button size="sm" variant="danger" onClick={() => onDeleteProject(p)} loading={deleteProject.isPending}>Delete</Button>}
                    </div>
                  </li>
                ))}
                {activeProjects.length === 0 && <p className="py-4 text-center text-sm text-slate-400">No active projects.</p>}
              </ul>
            </div>
            {inactiveProjects.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Disabled ({inactiveProjects.length})</p>
                <ul className="space-y-2">
                  {inactiveProjects.map((p) => (
                    <li key={p.id} className="rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-3 opacity-90">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-700">{p.name}</p>
                          <p className="mt-0.5 text-xs text-slate-500">{p.task_count} tasks · {p.member_count} members</p>
                        </div>
                        {statusBadge(p.status, p.is_active)}
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => onToggleProjectActive(p)} loading={updateProject.isPending} disabled={updateProject.isPending}>Enable</Button>
                        <Button size="sm" variant="outline" onClick={() => openEditProject(p)} icon={<Pencil className="size-3.5" />}>Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => setHistoryTarget({ kind: "project", id: p.id, name: p.name })} icon={<History className="size-3.5" />}>History</Button>
                        {isSuperadmin && <Button size="sm" variant="danger" onClick={() => onDeleteProject(p)} loading={deleteProject.isPending}>Delete</Button>}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-2">
            <div><CardTitle>Tasks</CardTitle><CardDescription>Assign, update status, and edit task details.</CardDescription></div>
            <div className="flex items-center gap-2">
              <Select label="" value={taskProjectFilter} onChange={(e) => setTaskProjectFilter(e.target.value)} containerClassName="w-52" aria-label="Filter tasks by project">
                <option value="all">All projects</option>
                {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
              <Badge variant="brand">{tasks.data?.length ?? 0}</Badge>
            </div>
          </div>
          {tasks.isError && <Alert variant="error" className="mt-3">Couldn't load tasks.</Alert>}
          <ul className="mt-3 space-y-2">
            {(tasks.data ?? []).map((t) => (
              <li key={t.id} className="rounded-lg border border-slate-200 px-3 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 flex items-center gap-2"><CheckSquare2 className="size-4 text-slate-400" />{t.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{t.project_name ?? "No project"} · {t.assignee_name ?? "Unassigned"}{t.due_date && <> · <DueDateText date={t.due_date} status={t.status} /></>}{t.completed_at ? ` · completed ${new Date(t.completed_at).toLocaleString()}` : ""}</p>
                    {t.description && <p className="mt-1 text-xs text-slate-500 line-clamp-2">{t.description}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">{statusBadge(t.status)}<Badge variant="neutral">{t.priority}</Badge></div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Select label="" value={t.status} onChange={(e) => updateTask.mutate({ id: t.id, values: { status: e.target.value } })} containerClassName="w-40">
                    {TASK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </Select>
                  <Button size="sm" variant="outline" onClick={() => openEditTask(t)} icon={<Pencil className="size-3.5" />}>Edit</Button>
                  <Button size="sm" variant="ghost" onClick={() => setHistoryTarget({ kind: "task", id: t.id, name: t.title })} icon={<History className="size-3.5" />}>History</Button>
                </div>
              </li>
            ))}
            {(tasks.data ?? []).length === 0 && <p className="py-6 text-center text-sm text-slate-400">No tasks yet.</p>}
          </ul>
        </Card>
      </div>

      <Card>
        <CardTitle>Assign user to project</CardTitle>
        <CardDescription>Only active members of the selected workspace can be assigned to a project.</CardDescription>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Select label="Project" value={assignProject} onChange={(e) => { setAssignProject(e.target.value); setAssignUser(""); }}>
            <option value="">Select project</option>
            {activeProjects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Select label="User" value={assignUser} onChange={(e) => setAssignUser(e.target.value)} hint={selectableUsers.length === 0 ? "No active workspace members available." : undefined}>
            <option value="">Select user</option>
            {selectableUsers.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name} ({m.email})</option>)}
          </Select>
          <div className="self-end"><Button onClick={onAssign} loading={assignMember.isPending} disabled={!assignProject || !assignUser} icon={<UserPlus className="size-4" />}>Assign</Button></div>
        </div>
        {assignProject && (
          <div className="mt-4 border-t border-slate-100 pt-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Project members</p>
            {(projectMembers.data ?? []).length === 0 ? (
              <p className="mt-1 text-xs text-slate-400">No one assigned yet.</p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {(projectMembers.data ?? []).map((m) => (
                  <Badge key={m.user_id} variant="neutral">{m.full_name} · {m.role}</Badge>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>

      <Dialog open={projectOpen} onClose={() => { setProjectOpen(false); resetProjectForm(); }} title={editProject ? "Edit project" : "Create project"} description={editProject ? "Update project details or status." : "Project is created inside the selected workspace."} footer={<><Button variant="outline" onClick={() => { setProjectOpen(false); resetProjectForm(); }}>Cancel</Button><Button onClick={onSaveProject} loading={createProject.isPending || updateProject.isPending} disabled={!effectiveOrg || projectName.trim().length < 2}>{editProject ? "Save" : "Create"}</Button></>}>
        <div className="space-y-3">
          <Input label="Project name" value={projectName} onChange={(e) => setProjectName(e.target.value)} />
          <Input label="Description (optional)" value={projectDesc} onChange={(e) => setProjectDesc(e.target.value)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Start date" type="date" value={projectStart} onChange={(e) => setProjectStart(e.target.value)} />
            <Input label="Deadline (due date)" type="date" value={projectDue} onChange={(e) => setProjectDue(e.target.value)} />
          </div>
          <Select label="Status" value={projectStatus} onChange={(e) => setProjectStatus(e.target.value)}>
            {PROJECT_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </div>
      </Dialog>

      <Dialog open={taskOpen} onClose={() => { setTaskOpen(false); resetTaskForm(); }} title={editTask ? "Edit task" : "Create task"} description={editTask ? "Update assignment, status, or details." : "Create and optionally assign a task."} footer={<><Button variant="outline" onClick={() => { setTaskOpen(false); resetTaskForm(); }}>Cancel</Button><Button onClick={onSaveTask} loading={createTask.isPending || updateTask.isPending} disabled={!effectiveOrg || taskTitle.trim().length < 2}>{editTask ? "Save" : "Create"}</Button></>}>
        <div className="space-y-3">
          <Input label="Task title" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
          <Input label="Description (optional)" value={taskDesc} onChange={(e) => setTaskDesc(e.target.value)} />
          <Select label="Project (optional)" value={taskProject} onChange={(e) => setTaskProject(e.target.value)}>
            <option value="">No project</option>
            {activeProjects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Select label="Assignee (optional)" value={taskAssignee} onChange={(e) => setTaskAssignee(e.target.value)} hint={selectableUsers.length === 0 ? "No active workspace members available." : undefined}>
            <option value="">Unassigned</option>
            {selectableUsers.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}
          </Select>
          <div className="grid gap-3 sm:grid-cols-3">
            <Select label="Status" value={taskStatus} onChange={(e) => setTaskStatus(e.target.value)}>
              {TASK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </Select>
            <Select label="Priority" value={taskPriority} onChange={(e) => setTaskPriority(e.target.value)}>
              <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
            </Select>
            <Input label="Deadline (due date)" type="date" value={taskDueDate} onChange={(e) => setTaskDueDate(e.target.value)} />
          </div>
        </div>
      </Dialog>

      {/* Status history (T-368) - shared for projects and tasks */}
      <Dialog
        open={historyTarget !== null}
        onClose={() => setHistoryTarget(null)}
        title={historyTarget ? `${historyTarget.name} - status history` : "Status history"}
        description="Every status change with who made it and when."
        footer={<Button variant="outline" onClick={() => setHistoryTarget(null)}>Close</Button>}
      >
        <StatusTimeline
          entries={historyEntries.data ?? []}
          loading={historyEntries.isLoading}
          labels={
            historyTarget?.kind === "project"
              ? Object.fromEntries(PROJECT_STATUSES.map((s) => [s.value, s.label]))
              : Object.fromEntries(TASK_STATUSES.map((s) => [s.value, s.label]))
          }
        />
      </Dialog>
    </div>
  );
}

export default ManagementTab;
