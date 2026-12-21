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
  admin_user_id?: string;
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
    completed_at: string | null;
    created_at: string;
    updated_at: string | null;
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
    read_count: number;
    created_by_email: string | null;
    from_name: string | null;
    read_at: string | null;
    created_at: string;
  }

// --------------------------------------------------------------------------
// Member workflow portal (T-345 – T-349)
// --------------------------------------------------------------------------

export interface UserTask {
  id: string;
  organization_id: string;
  project_id: string | null;
  project_name: string | null;
  assignee_id: string | null;
  assignee_name: string | null;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface TaskDetail extends UserTask {
  note_count: number;
}

export interface TaskQuery {
  scope?: "mine" | "projects" | "workspace";
  status?: string;
  q?: string;
}

export interface UserProject {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  status: string;
  customer_id: string | null;
  customer_name: string | null;
  start_date: string | null;
  due_date: string | null;
  archived_at?: string | null;
  created_at: string;
  task_count: number;
  tasks_done: number;
  member_count: number;
  my_role: string | null;
}

export interface ProjectMember {
  user_id: string;
  email: string;
  full_name: string;
  role: string;
}

export interface TaskNote {
  id: string;
  task_id: string | null;
  project_id: string | null;
  body: string;
  author_id: string | null;
  author_name: string | null;
  author_email: string | null;
  created_at: string;
}

export interface UserNotice {
  id: string;
  kind: string;
  title: string;
  body: string;
  audience_type: string;
  organization_id: string | null;
  organization_name: string | null;
  project_id: string | null;
  project_name: string | null;
  from_user_id: string | null;
  from_name: string | null;
  from_email: string | null;
  recipient_count: number;
  read_count: number | null;
  created_at: string;
  read_at: string | null;
  in_reply_to_id: string | null;
}

export interface NoticeQuery {
  box?: "inbox" | "sent";
  unread?: boolean;
}

export interface NoticeSendInput {
  kind: "notice" | "letter";
  title: string;
  body: string;
  audience_type: "workspace" | "project" | "selected_users";
  project_id?: string | null;
  user_ids?: string[];
}

export interface UnreadCount {
  count: number;
}

export interface MyDashboardSummary {
  organization_id: string;
  organization_name: string;
  generated_at: string;
  my_tasks_total: number;
  my_tasks_open: number;
  my_tasks_done: number;
  my_tasks_overdue: number;
  my_tasks_due_soon: number;
  my_task_status_distribution: DistributionItem[];
  unread_notices: number;
  recent_notices: UserNotice[];
  due_soon_tasks: UserTask[];
  overdue_tasks: UserTask[];
  recent_notes: TaskNote[];
  my_projects_count: number;
  workspace_projects_total: number;
}

// --------------------------------------------------------------------------
// Billing: customers, invoices, payments, collections (T-254, T-350)
// Money fields arrive as Decimal strings ("250.50") — format via Number().
// --------------------------------------------------------------------------

export interface Customer {
  id: string;
  organization_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  notes: string | null;
  archived_at?: string | null;
  created_at: string;
}

/** Customer detail (T-250) — list row + related counts. */
export interface CustomerDetail extends Customer {
  project_count: number;
  invoice_count: number;
  open_invoice_count: number;
}

export interface CustomerCreateInput {
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  notes?: string | null;
}

export interface InvoiceItem {
  id: string;
  description: string;
  quantity: string;
  unit_price: string;
  line_total: string;
  sort_order: number;
}

export interface Invoice {
  id: string;
  organization_id: string;
  customer_id: string;
  customer_name: string | null;
  project_id: string | null;
  project_name: string | null;
  invoice_number: string;
  issue_date: string;
  due_date: string | null;
  status: string;
  currency: string;
  subtotal: string;
  total: string;
  amount_paid: string;
  balance: string;
  notes: string | null;
  created_by_email: string | null;
  created_by_name: string | null;
  completed_by_email: string | null;
  completed_by_name: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface InvoiceStatusLog {
  id: string;
  from_status: string | null;
  to_status: string;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_name: string | null;
  note: string | null;
  created_at: string;
}

export interface Payment {
  id: string;
  invoice_id: string;
  amount: string;
  method: string;
  reference: string | null;
  received_on: string;
  notes: string | null;
  created_at: string;
  created_by_email: string | null;
}

export interface RecentPayment extends Payment {
  invoice_number: string | null;
  customer_name: string | null;
}

export interface InvoiceDetail extends Invoice {
  items: InvoiceItem[];
  payments: Payment[];
  status_log: InvoiceStatusLog[];
}

export interface AdminInvoice extends Invoice {
  organization_name: string | null;
}

export interface AdminInvoiceDetail extends AdminInvoice {
  items: InvoiceItem[];
  payments: Payment[];
  status_log: InvoiceStatusLog[];
}

export interface InvoiceQuery {
  status?: string;
  customer_id?: string;
  project_id?: string;
  sort?: string;
  q?: string;
}

export interface CurrencyCollection {
  currency: string;
  billed: string;
  collected: string;
  outstanding: string;
  overdue_amount: string;
  overdue_count: number;
  open_count: number;
}

export interface CollectionsSummary {
  generated_at: string;
  by_currency: CurrencyCollection[];
  recent_payments: RecentPayment[];
}

// --------------------------------------------------------------------------
// Admin billing / collections (T-358)
// --------------------------------------------------------------------------

export interface OrgCollection {
  organization_id: string;
  organization_name: string | null;
  currency: string;
  billed: string;
  collected: string;
  outstanding: string;
  overdue_amount: string;
  overdue_count: number;
  open_count: number;
  invoice_count: number;
}

export interface ProjectCollection {
  project_id: string | null;
  project_name: string | null;
  organization_id: string | null;
  organization_name: string | null;
  currency: string;
  billed: string;
  collected: string;
  outstanding: string;
  invoice_count: number;
}

export interface AdminRecentPayment extends RecentPayment {
  organization_name: string | null;
  project_name: string | null;
}

export interface AdminCollections {
  generated_at: string;
  scope_organization_count: number;
  by_currency: CurrencyCollection[];
  by_org: OrgCollection[];
  by_project: ProjectCollection[];
  recent_payments: AdminRecentPayment[];
}

// ---------------------------------------------------------------------------
// Members, invitations, activity, privacy (T-243-T-258 / Phase 3 pages)
// ---------------------------------------------------------------------------

export interface Invitation {
  id: string;
  email: string;
  role: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  invited_by_id: string | null;
  invited_by_email: string | null;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
}

export interface InvitationCreateResult extends Invitation {
  token: string;
  invite_url: string;
}

export interface InvitationList {
  items: Invitation[];
  total: number;
  page: number;
  page_size: number;
}

export interface InvitationPreview {
  organization_name: string;
  email: string;
  role: string;
  status: string;
  expires_at: string;
  requires_registration: boolean;
}

export interface ActivityEntry {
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

export interface ActivityList {
  items: ActivityEntry[];
  total: number;
  page: number;
  page_size: number;
}

export interface ExportJob {
  id: string;
  scope: "user" | "organization";
  status: string;
  organization_id: string | null;
  created_at: string;
  expires_at: string | null;
  download_url: string | null;
}

export interface ExportList {
  items: ExportJob[];
  total: number;
}

export interface AccountDeleteResult {
  ok: boolean;
  mode: "demo_purged" | "account_anonymized";
}

/** One append-only status transition from a project's history trail (T-368). */
export interface ProjectStatusLogEntry {
  id: string;
  from_status: string | null;
  to_status: string;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_name: string | null;
  note: string | null;
  created_at: string;
}

/** One append-only status transition from a task's history trail (T-368). */
export interface TaskStatusLogEntry {
  id: string;
  from_status: string | null;
  to_status: string;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_name: string | null;
  note: string | null;
  created_at: string;
}
