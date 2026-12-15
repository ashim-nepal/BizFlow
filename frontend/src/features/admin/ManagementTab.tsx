import { useMemo, useState } from "react";
import { BriefcaseBusiness, CheckSquare2, Pencil, Plus, UserPlus } from "lucide-react";

import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/toast-context";
import { useMe } from "@/features/auth/hooks";
import { useAdminOrgMembers, useAdminOrganizations, useAdminProjects, useAdminTasks, useAssignProjectMember, useCreateAdminProject, useCreateAdminTask, useDeleteAdminProject, useProjectMembers, useUpdateAdminProject, useUpdateAdminTask } from "@/features/admin/hooks";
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
  const [orgId, setOrgId] = useState(me?.active_organization?.organization_id ?? "");
  const orgs = useAdminOrganizations({ page: 1, page_size: 100 });
  const projects = useAdminProjects(orgId || undefined);
  const tasks = useAdminTasks(orgId || undefined);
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

  const [projectName, setProjectName] = useState("");
  const [projectDesc, setProjectDesc] = useState("");
  const [projectStatus, setProjectStatus] = useState("planned");

  const [taskTitle, setTaskTitle] = useState("");
  const [taskProject, setTaskProject] = useState("");
  const [taskAssignee, setTaskAssignee] = useState("");
  const [taskPriority, setTaskPriority] = useState("medium");
  const [taskStatus, setTaskStatus] = useState("todo");
  const [taskDesc, setTaskDesc] = useState("");

  const [assignProject, setAssignProject] = useState("");
  const [assignUser, setAssignUser] = useState("");

  const workspaceOptions = useMemo(() => {
    if (isSuperadmin) return orgs.data?.items ?? [];
    return (me?.memberships ?? []).map((m) => ({ id: m.organization_id, name: m.organization_name }));
  }, [isSuperadmin, orgs.data?.items, me?.memberships]);

  const effectiveOrg = orgId || workspaceOptions[0]?.id || "";

  const orgMembers = useAdminOrgMembers(effectiveOrg || null);
  const projectMembers = useProjectMembers(assignProject || null);
  const selectableUsers = useMemo(
    () => (orgMembers.data ?? []).filter((m) => m.status === "active"),
    [orgMembers.data],
  );

  const selectedWorkspaceName = workspaceOptions.find((o: any) => o.id === effectiveOrg)?.name ?? "Workspace";

  const resetProjectForm = () => { setProjectName(""); setProjectDesc(""); setProjectStatus("planned"); setEditProject(null); };
  const resetTaskForm = () => { setTaskTitle(""); setTaskProject(""); setTaskAssignee(""); setTaskPriority("medium"); setTaskStatus("todo"); setTaskDesc(""); setEditTask(null); };

  const openEditProject = (p: AdminProject) => {
    setEditProject(p);
    setProjectName(p.name);
    setProjectDesc(p.description ?? "");
    setProjectStatus(p.status);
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
    setTaskOpen(true);
  };

  const onSaveProject = async () => {
    try {
      if (editProject) {
        await updateProject.mutateAsync({ id: editProject.id, values: { name: projectName, description: projectDesc || undefined, status: projectStatus } });
        toast.success("Project updated.");
      } else {
        await createProject.mutateAsync({ organization_id: effectiveOrg, name: projectName, description: projectDesc || undefined, status: projectStatus });
        toast.success("Project created.");
      }
      setProjectOpen(false); resetProjectForm();
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const onSaveTask = async () => {
    try {
      if (editTask) {
        await updateTask.mutateAsync({ id: editTask.id, values: { title: taskTitle, project_id: taskProject || undefined, assignee_id: taskAssignee || undefined, clear_assignee: !taskAssignee, priority: taskPriority, status: taskStatus, description: taskDesc || undefined } });
        toast.success("Task updated.");
      } else {
        await createTask.mutateAsync({ organization_id: effectiveOrg, title: taskTitle, project_id: taskProject || undefined, assignee_id: taskAssignee || undefined, priority: taskPriority, status: taskStatus, description: taskDesc || undefined });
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
          <Select label="Workspace" value={effectiveOrg} onChange={(e) => setOrgId(e.target.value)} containerClassName="w-64">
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
                        {p.description && <p className="mt-1 text-xs text-slate-500 line-clamp-2">{p.description}</p>}
                      </div>
                      <div className="shrink-0">{statusBadge(p.status, p.is_active)}</div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => openEditProject(p)} icon={<Pencil className="size-3.5" />}>Edit</Button>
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
            <Badge variant="brand">{tasks.data?.length ?? 0}</Badge>
          </div>
          {tasks.isError && <Alert variant="error" className="mt-3">Couldn't load tasks.</Alert>}
          <ul className="mt-3 space-y-2">
            {(tasks.data ?? []).map((t) => (
              <li key={t.id} className="rounded-lg border border-slate-200 px-3 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 flex items-center gap-2"><CheckSquare2 className="size-4 text-slate-400" />{t.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{t.project_name ?? "No project"} · {t.assignee_name ?? "Unassigned"}{t.due_date ? ` · due ${t.due_date}` : ""}</p>
                    {t.description && <p className="mt-1 text-xs text-slate-500 line-clamp-2">{t.description}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">{statusBadge(t.status)}<Badge variant="neutral">{t.priority}</Badge></div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Select label="" value={t.status} onChange={(e) => updateTask.mutate({ id: t.id, values: { status: e.target.value } })} containerClassName="w-40">
                    {TASK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </Select>
                  <Button size="sm" variant="outline" onClick={() => openEditTask(t)} icon={<Pencil className="size-3.5" />}>Edit</Button>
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
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Status" value={taskStatus} onChange={(e) => setTaskStatus(e.target.value)}>
              {TASK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </Select>
            <Select label="Priority" value={taskPriority} onChange={(e) => setTaskPriority(e.target.value)}>
              <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
            </Select>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

export default ManagementTab;
