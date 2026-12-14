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
