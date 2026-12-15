/** Shared API types mirroring the backend response schemas. */

export type PlatformRole = "superadmin" | "admin" | "user";
export type MembershipRole = "owner" | "admin" | "member";

export interface User {
  id: string;
  email: string;
  full_name: string;
  platform_role: PlatformRole;
  is_demo: boolean;
  demo_type: string | null;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
}

export interface Membership {
  organization_id: string;
  organization_name: string;
  organization_slug: string;
  role: MembershipRole;
  status: string;
}

export interface AuthContext {
  user: User;
  memberships: Membership[];
  active_organization: Membership | null;
}

export interface SessionInfo {
  id: string;
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
  ip: string | null;
  user_agent: string | null;
  current: boolean;
}

export interface AdminInfo {
  id: string;
  email: string;
  full_name: string;
  platform_role: PlatformRole;
  is_active: boolean;
  created_at: string;
  deactivated_at: string | null;
  last_login_at: string | null;
}

export interface AdminStats {
  users_total: number;
  users_active: number;
  organizations_total: number;
  admins_total: number;
  sessions_active: number;
  demos_active: number;
  demos_expired_unswept: number;
}

export interface AdminDemoConfig {
  enabled: boolean;
  ttl_minutes: number;
  max_active: number;
  max_per_ip_per_hour: number;
  self_signup_mode: string;
}

export interface TempPasswordResult {
  user: AdminInfo;
  temp_password: string;
}

export interface AdminMembership {
  organization_id: string;
  organization_name: string;
  organization_slug: string;
  role: MembershipRole;
  status: string;
}

export interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  platform_role: PlatformRole;
  is_active: boolean;
  is_demo: boolean;
  demo_type: string | null;
  expires_at: string | null;
  created_at: string;
  deactivated_at: string | null;
  last_login_at: string | null;
  memberships: AdminMembership[];
}

export interface AdminUserDetail extends AdminUser {
  active_sessions: number;
}

export interface AdminUserList {
  items: AdminUser[];
  total: number;
  page: number;
  page_size: number;
}

export interface AdminUserQuery {
  q?: string;
  platform_role?: PlatformRole;
  is_demo?: boolean;
  is_active?: boolean;
  page?: number;
  page_size?: number;
}

export interface AdminUserCreateInput {
  email: string;
  full_name: string;
  platform_role?: PlatformRole;
  password?: string;
  organization_id?: string | null;
  membership_role?: MembershipRole;
}

export interface AdminUserCreated {
  user: AdminUser;
  temp_password: string | null;
  generated_password: boolean;
  membership_role: string | null;
}

export interface AdminUserUpdateInput {
  full_name?: string;
  platform_role?: PlatformRole;
  is_active?: boolean;
  extend_demo_minutes?: number;
}

export interface AdminPasswordResetResult {
  user: AdminUser;
  temp_password: string;
  self_reset: boolean;
}

export interface RevokeSessionsResult {
  revoked: number;
}

export interface AdminOrg {
  id: string;
  name: string;
  slug: string;
  is_demo: boolean;
  member_count: number;
  created_at: string;
  archived_at: string | null;
  created_by_id: string | null;
  created_by_email: string | null;
  created_by_name: string | null;
  owner_email: string | null;
  project_count: number;
  customer_count: number;
  invoice_count: number;
  task_count: number;
}

export interface AdminOrgMember {
  user_id: string;
  email: string;
  full_name: string;
  platform_role: string;
  role: string;
  status: string;
  created_at: string;
}

export interface AdminActivityEntry {
  id: string;
  action: string;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_name: string | null;
  organization_id: string | null;
  organization_name: string | null;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
  metadata: Record<string, unknown> | null;
}

export interface AdminActivityList {
  items: AdminActivityEntry[];
  total: number;
  page: number;
  page_size: number;
}

export interface AdminActivityQuery {
  q?: string;
  action?: string;
  organization_id?: string;
  actor_user_id?: string;
  days?: number;
  page?: number;
  page_size?: number;
}

export interface AdminOrgDetail extends AdminOrg {
  members: AdminOrgMember[];
  recent_activity: AdminActivityEntry[];
}

export interface AdminOrgList {
  items: AdminOrg[];
  total: number;
  page: number;
  page_size: number;
}

export interface AdminOrgQuery {
  q?: string;
  page?: number;
  page_size?: number;
}

export interface AdminDemoConfigUpdateInput {
  ttl_minutes?: number;
  max_active?: number;
  apply_to_active?: boolean;
}

export interface AdminDemoPurgeResult {
  purged: number;
}

export interface SuperadminPasswordChangeInput {
  current_password: string;
  current_password_confirm: string;
  new_password: string;
  new_password_confirm: string;
  new_password_confirm_2: string;
}

export interface CsrfResponse {
  token: string;
}

/** Public-lite demo capability (T-237) — used by landing/login CTAs. */
export interface PublicDemoConfig {
  enabled: boolean;
  ttl_minutes: number;
  max_active: number;
  slots_free: boolean;
  retry_after_seconds: number | null;
}

// --------------------------------------------------------------------------
// Admin analytics + export (T-270, T-271)
// --------------------------------------------------------------------------

export interface AdminKpi {
  key: string;
  label: string;
  value: number;
  previous: number;
  /** Percent change vs the previous period; null when not meaningful. */
  delta_pct: number | null;
  hint: string | null;
}

export interface AdminTimeseriesPoint {
  date: string;
  new_users: number;
  new_orgs: number;
  new_sessions: number;
  new_demos: number;
}

export interface AdminBreakdownItem {
  label: string;
  value: number;
  pct: number;
}

export interface AdminActivityItem {
  id: string;
  action: string;
  actor_email: string | null;
  actor_name: string | null;
  target_type: string | null;
  created_at: string;
  summary: string | null;
}

export interface AdminAnalytics {
  generated_at: string;
  period_days: number;
  kpis: AdminKpi[];
  timeseries: AdminTimeseriesPoint[];
  users_by_role: AdminBreakdownItem[];
  users_by_status: AdminBreakdownItem[];
  orgs_by_type: AdminBreakdownItem[];
  membership_roles: AdminBreakdownItem[];
  top_actions: AdminBreakdownItem[];
  recent_activity: AdminActivityItem[];
  demo: AdminBreakdownItem | null;
}

export type ExportResource =
  | "users"
  | "organizations"
  | "activity"
  | "stats"
  | "analytics";
export type ExportFormat = "csv" | "json" | "xlsx" | "pdf";

export interface ExportQuery {
  resource: ExportResource;
  format: ExportFormat;
  q?: string;
  platform_role?: string;
  is_demo?: boolean;
  is_active?: boolean;
  days?: number;
  action?: string;
}

// --------------------------------------------------------------------------
// Org dashboard summary (T-253)
// --------------------------------------------------------------------------

export interface DistributionItem {
  label: string;
  value: number;
}

export interface DashboardTaskItem {
  id: string;
  title: string;
  status: string;
  due_date: string | null;
  priority: string;
  completed: boolean;
}

export interface DashboardActivityItem {
  id: string;
  action: string;
  actor_email: string | null;
  target_type: string | null;
  created_at: string;
  summary: string | null;
}

export interface DashboardSummary {
  organization_id: string;
  organization_name: string;
  generated_at: string;
  projects_total: number;
  tasks_open: number;
  tasks_overdue: number;
  tasks_due_soon: number;
  customers_total: number;
  invoices_pending: number;
  invoices_overdue: number;
  project_status_distribution: DistributionItem[];
  task_status_distribution: DistributionItem[];
  due_soon_tasks: DashboardTaskItem[];
  overdue_tasks: DashboardTaskItem[];
  recent_activity: DashboardActivityItem[];
}

// --------------------------------------------------------------------------
// Organizations + memberships (T-240 – T-242)
// --------------------------------------------------------------------------

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  is_demo: boolean;
  created_at: string;
  role: string | null;
  status: string | null;
  member_count: number;
}

export interface CurrentOrganization {
  organization_id: string;
  organization_name: string;
  organization_slug: string;
  is_demo: boolean;
  role: string;
  status: string;
}

export interface OrgMember {
  user_id: string;
  email: string;
  full_name: string;
  role: string;
  status: string;
  created_at: string;
}
  // --------------------------------------------------------------------------
  // Admin management (projects/tasks/notices)
  // --------------------------------------------------------------------------

  export interface AdminCustomer {
    id: string;
    organization_id: string;
    name: string;
    email: string | null;
    company: string | null;
    created_at: string;
  }

  export interface AdminProject {
    id: string;
    organization_id: string;
    organization_name: string | null;
    customer_id: string | null;
    customer_name: string | null;
    name: string;
    description: string | null;
    status: string;
    start_date: string | null;
    due_date: string | null;
    created_at: string;
    archived_at: string | null;
    is_active: boolean;
    task_count: number;
    member_count: number;
  }

  export interface AdminProjectMember {
    user_id: string;
    email: string;
    full_name: string;
    role: string;
  }

  export interface AdminTask {
    id: string;
    organization_id: string;
    organization_name: string | null;
    project_id: string | null;
    project_name: string | null;
    assignee_id: string | null;
    assignee_name: string | null;
    title: string;
    description: string | null;
    status: string;
    priority: string;
    due_date: string | null;
    created_at: string;
  }

  export interface AdminNotice {
    id: string;
    organization_id: string | null;
    organization_name: string | null;
    project_id: string | null;
    project_name: string | null;
    kind: string;
    title: string;
    body: string;
    audience_type: string;
    recipient_count: number;
    created_by_email: string | null;
    created_at: string;
  }
