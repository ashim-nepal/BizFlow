# BizFlow — Development Tasks

> Master task list for completing the BizFlow MVP as defined in
> [`../README.md`](../README.md), [`MASTER_WORKFLOW.md`](MASTER_WORKFLOW.md),
> and [`DEMO_ACCOUNTS.md`](DEMO_ACCOUNTS.md).
>
> **ID scheme:** `T-1xx` Foundation/DB, `T-2xx` Backend core & domain APIs,
> `T-3xx` Frontend, `T-4xx` Testing/QA/hardening/release.
> **Status tracking:** see [`TaskStatus.md`](TaskStatus.md).
> **Rule:** a task is done only when implemented, verified (test or manual
> evidence), and security/tenant rules are respected.

## How to use

- Work in dependency order inside each phase; phases overlap where noted.
- Keep each task small enough for one focused session/commit.
- Any schema change requires an Alembic migration (never manual prod drift).
- Every protected endpoint must enforce session + org scope + role + object
  ownership (README §10).
- Demo code stays isolated (`backend/app/modules/demo/`, `frontend/src/features/demo/`,
  `frontend/src/marketing/`) per the removal playbook.

---

## Phase 1 — Foundation, Configuration, and Database (T-100–T-149)

### 1.1 Repository & environment

- [x] **T-100** Create/confirm mono-repo structure (`backend/`, `frontend/`, `docs/`, `screenshots/`); keep `.gitignore` covering `.env`, venv, node_modules, build artifacts, certs/secrets.
- [x] **T-101** Add root/project `.env.example` files (backend + frontend) with all required vars (`APP_ENV`, `DATABASE_URL`, `SECRET_KEY`, `FRONTEND_URL`, `CORS_ORIGINS`, session/cookie settings, `DEMO_*`, `SUPERADMIN_*`, `SELF_SIGNUP_MODE`, `REDIS_URL`); commit examples only.
- [x] **T-102** Remove/rotate committed secrets (`privateNotes.txt` DB URL, any real `.env` values); add `privateNotes.txt`/cert handling policy to `.gitignore` and document secret rotation.
- [x] **T-103** Backend config module (`app/core/config.py`) using pydantic-settings; validate required env vars at startup; separate dev/prod defaults.
- [x] **T-104** Frontend env config (`VITE_API_URL`, `VITE_DEMO_MODE`, app name) and typed config helper.
- [x] **T-105** Pin backend dependencies (`requirements.txt` / `pyproject`) including FastAPI, uvicorn, SQLAlchemy, Alembic, psycopg, pydantic-settings, argon2-cffi/passlib[argon2], python-multipart, httpx/pytest, reportlab, slowapi/limiter (or chosen rate-limit lib), email-validator.
- [x] **T-106** Pin frontend dependencies (React, Router, TanStack Query, RHF, Zod, Tailwind, Recharts, Lucide, axios/fetch wrapper) and verify build scripts.
- [ ] **T-107** Docker/dev compose (optional but recommended): PostgreSQL + backend + frontend + Redis (for rate limits) with healthchecks.

### 1.2 Database & migrations

- [x] **T-110** Finalize PostgreSQL connection layer (`app/core/database.py`): engine, SessionLocal, `get_db` dependency, connection pooling, UTC timezone handling.
- [x] **T-111** Initialize Alembic (`alembic init`), wire `env.py` to app metadata and `DATABASE_URL`, configure migration naming convention.
- [x] **T-112** Design and create `users` table/model: id (UUID), email (unique, normalized), full_name, password_hash, platform_role (`superadmin|admin|user`), is_demo, demo_type, expires_at, is_active, created_by, deactivated_at, timestamps (UTC).
- [x] **T-113** Design and create `organizations` table/model: id, name, slug (unique), is_demo, created_by, timestamps, soft-delete/archive fields as needed.
- [x] **T-114** Design and create `memberships` table/model: id, organization_id FK, user_id FK, role (`owner|admin|member`), status, invited_by, timestamps; unique `(organization_id, user_id)`; indexes.
- [x] **T-115** Design and create `sessions` table/model: id, user_id FK, token_hash (unique), created_at, expires_at, revoked_at, last_used_at, ip/user_agent (minimal).
- [x] **T-116** Design and create `invitations` table/model: id, organization_id FK, email, role, token_hash, invited_by, expires_at, accepted_at, revoked_at, timestamps.
- [x] **T-117** Design and create `customers` table/model: id, organization_id FK, name, email, phone, company, notes, status/archived_at, created_by, timestamps; org-scoped indexes.
- [x] **T-118** Design and create `projects` table/model: id, organization_id FK, customer_id FK (same-org), name, description, status, start_date, due_date, created_by, archived_at, timestamps.
- [x] **T-119** Design and create `tasks` table/model: id, organization_id FK, project_id FK (same-org), assignee_id FK nullable (same-org member), title, description, status, priority, due_date, completed_at, created_by, timestamps.
- [x] **T-120** Design and create `invoices` table/model: id, organization_id FK, customer_id FK (same-org), invoice_number (unique per org), issue_date, due_date, status, currency, subtotal, total, notes, created_by, timestamps.
- [x] **T-121** Design and create `invoice_items` table/model: id, invoice_id FK, organization_id FK, description, quantity, unit_price (NUMERIC), line_total (NUMERIC), sort_order.
- [x] **T-122** Design and create `audit_logs` table/model: id, organization_id FK nullable (platform events), actor_user_id FK nullable, action, target_type, target_id, metadata JSON (safe only), created_at (UTC); append-only.
- [x] **T-123** Design and create `export_jobs` table/model: id, organization_id FK nullable, requested_by FK, scope (`user|organization`), status, file_path/storage_key, expires_at, created_at, completed_at.
- [x] **T-124** Add composite/tenant-safety constraints where practical (e.g., project.customer same org, task.project same org, task.assignee same org) via FK strategy or service-level invariant checks + DB constraints.
- [x] **T-125** Add indexes for hot paths: users(email), users(is_demo,expires_at) partial, sessions(token_hash,expires_at), memberships(org,user), customers(org,name), projects(org,status), tasks(org,status,due_date,assignee_id), invoices(org,status,invoice_number).
- [x] **T-126** Generate and review initial Alembic migration; apply on clean DB; verify downgrade/upgrade path.
- [x] **T-127** Add seed/CLI command `python -m app.cli seed-superadmin` (idempotent, reads SUPERADMIN_* env).

---

## Phase 2 — Backend Core, Auth, RBAC, and Platform (T-200–T-279)

### 2.1 Core backend plumbing

- [x] **T-200** App factory/main wiring: routers v1 prefix `/api/v1`, exception handlers, CORS from config, request ID/logging middleware (no secrets).
- [x] **T-201** Standard error schema and handlers (validation 422, auth 401, forbidden 403, not found 404, conflict 409, rate limit 429, 500 safe message).
- [x] **T-202** Pydantic base schemas/config (from_attributes, strict input models, explicit response models, no password/token/hash exposure).
- [x] **T-203** Security utilities: Argon2id hash/verify, secure random token generator, SHA-256 token hashing, constant-time comparisons where relevant.
- [x] **T-204** Session service: create session (raw token -> hashed DB row + cookie), validate session, revoke session, revoke all user sessions, expiry handling.
- [x] **T-205** Auth dependencies: `get_current_user` (session cookie -> user), reject expired/revoked sessions, lazy demo-expiry enforcement hook.
- [x] **T-206** Organization context dependency: resolve active org (membership-verified), reject missing/invalid membership.
- [x] **T-207** Authorization dependencies/helpers: `require_roles(...)`, `require_superadmin`, owner/admin/member policy checks, final-owner protection.
- [x] **T-208** Audit service helper: write structured audit events (action, actor, org, target, safe metadata) used by all mutating flows.
- [x] **T-209** Rate limiting setup (login/register/recovery/invitations/demo-create/sensitive ops) with Redis-ready backend and local fallback.
- [x] **T-210** CSRF protection for cookie-authenticated state-changing requests (token strategy + origin checks) and frontend integration contract.

### 2.2 Authentication & account lifecycle

- [x] **T-211** `POST /auth/register` (mode-aware: demo-mode behavior per spec / normal invite-open per SELF_SIGNUP_MODE), validate input, hash password, create user, audit.
- [x] **T-212** `POST /auth/login` (email+password), verify Argon2id, issue session cookie, rotate on login, audit; safe errors.
- [x] **T-213** `POST /auth/logout` revoke current session and clear cookie.
- [x] **T-214** `GET /auth/me` return current user profile + platform_role + is_demo/demo_type/expires_at + active org context summary.
- [x] **T-215** `GET /auth/sessions` list current user's active sessions; `DELETE /auth/sessions/{id}` revoke one session (owner-only).
- [x] **T-216** Password recovery request endpoint (rate-limited, generic response) issuing short-lived single-use hashed token.
- [x] **T-217** Password reset confirm endpoint (token verify, set new hash, revoke sessions/tokens appropriately, audit).
- [x] **T-218** Password change endpoint (authenticated, current-password check, rotate sessions).

### 2.3 Superadmin & provisioning (permanent chain)

- [x] **T-220** Superadmin guard + `/api/v1/admin` router.
- [x] **T-221** `POST /admin/admins` create platform admin (permanent), temp password/copy-ready response, audit `ADMIN_CREATED`.
- [x] **T-222** `GET /admin/admins` list admins (status, created, last login metadata).
- [x] **T-223** `PATCH /admin/admins/{id}` activate/deactivate; deactivation revokes sessions; audit.
- [x] **T-224** Admin reset-password endpoint/action (superadmin only) with session revocation.
- [x] **T-225** `GET /admin/stats` platform counters (users, orgs, active demos, expired-unswept demos).
- [x] **T-226** `GET /admin/demo-config` effective demo settings; `PATCH /admin/demo-config` runtime TTL/cap overrides persisted in `platform_settings` (env remains boot default).
- [x] **T-227** Admin/superadmin provision-user flow: create permanent user in org (or invite) with `created_by` linkage; audit `USER_PROVISIONED`.
- [x] **T-228** Full user directory: paginated/searchable list with role/type/status filters, user detail, create any role, update name/role/status/demo expiry, delete any account (self/last-superadmin protected), reset password (including self), revoke sessions; audit every mutation.
- [x] **T-229** Organization directory: paginated/searchable list with member counts; destructive workspace delete cascades tenant data in FK order and detaches export jobs; audit `ADMIN_ORGANIZATION_DELETED`.
- [x] **T-238** Runtime demo controls: superadmin-editable TTL (30–120 min in UI) and concurrency cap, optional re-timing of live demos (`apply_to_active`), and force-purge of all demo accounts; effective settings cached per process.
- [x] **T-239** Superadmin self password change with deliberate friction (current password twice, new password three times), full session revocation plus fresh cookie, and `SUPERADMIN_PASSWORD_CHANGED` audit.

### 2.4 Demo system (removable module)

- [x] **T-230** `app/modules/demo/` package: config guard, router, service, schemas (no seeding module — showcase data is frontend fixtures per `DEMO_ACCOUNTS.md` §4).
- [x] **T-231** `POST /auth/demo` (flag-gated, rate-limited) create demo user + demo org + membership + session only (≈4 rows, **no DB seed data**); enforce `DEMO_MAX_ACTIVE=50` slot cap under advisory lock (503 `DEMO_SLOTS_FULL` + `Retry-After`); cookie Max-Age capped to `expires_at`; return expiry.
- [x] **T-232** Frontend demo fixture data sets (`frontend/src/features/demo/fixtures/demo_admin.json` / `demo_user.json`) — realistic but synthetic; loaded client-side on demo start, **never sent to or stored in the DB**.
- [x] **T-233** Lazy demo-expiry check in auth dependency (expired -> revoke/purge -> `401 DEMO_EXPIRED`).
- [x] **T-234** Background sweeper task (lifespan asyncio, **10-min interval**) + shared `purge_expired_demos()` service — set-based batch delete (sessions → memberships → demo orgs → users), no row-by-row loop.
- [x] **T-235** Internal/CLI purge trigger (`python -m app.cli purge-demo`, optional protected endpoint) for cron environments.
- [x] **T-236** Audit events `DEMO_ACCOUNT_CREATED` / `DEMO_ACCOUNT_PURGED` with safe metadata (no secrets/PII).
- [x] **T-237** `GET /auth/demo-config` public-lite endpoint (`enabled`, `ttl_minutes`, `max_active`, `slots_free`, `retry_after_seconds`) with 30s in-process cache; landing/login use it to disable demo buttons when all 50 slots are taken.

### 2.5 Organizations, members, invitations

- [x] **T-240** `POST /organizations` create organization; creator becomes owner membership; audit.
- [x] **T-241** `GET /organizations/current` and org switching rules (only verified memberships).
- [x] **T-242** `GET /members` list org members (role, status, user info) scoped to current org.
- [x] **T-243** Membership role update endpoint with policy checks and final-owner protection; platform admins are view-only for member roles (403 on role change, role controls hidden in `/team`).
- [x] **T-244** `POST /invitations` create hashed, expiring, single-use invitation; rate-limit; audit.
- [x] **T-245** `POST /invitations/accept` validate token (not expired/used/revoked), create/attach membership, mark used; audit.
- [x] **T-246** Invitation list/revoke/resend flows (owner/admin only).

### 2.6 Domain APIs (tenant-scoped)

- [x] **T-250** Customers API: list (search/filter/paginate), create, get, patch, archive; org-scoped; audit create/archive.
- [x] **T-251** Projects API: list/filter/paginate, create, get, patch/archive; customer same-org validation; audit.
- [x] **T-252** Tasks API: list/filter (status/assignee/priority/due/overdue), create, get, patch/status update; project+assignee same-org validation; audit. Delivered for regular users by T-345 (member portal scopes/status/search) and T-347 (completion notifications surfaced in the inbox).
- [x] **T-253** Dashboard summary API: real DB aggregates (active projects, open/overdue tasks, customers, pending/unpaid invoices, due soon, project status distribution, recent activity) all org-scoped.
- [x] **T-254** Invoices API: list/create/get/update status; line items; backend Decimal totals; unique invoice number per org; same-org customer validation; audit. Delivered in `billing.py` (T-350).
- [x] **T-255** Invoice PDF generation/download endpoint (ReportLab) with authz + org scope + safe content-type/filename; admin-portal equivalent `GET /admin/billing/invoices/{id}/pdf`; detail + PDF show initiator and marked-complete-by.
- [x] **T-256** Activity API: paginated org-scoped audit log feed with safe filters.
- [x] **T-257** Privacy export API: request/produce user- or org-scoped export (authorized), protected file access, expiry/retention metadata, audit.
- [x] **T-258** Privacy deletion request API: confirm, revoke sessions, handle ownership constraints, soft-delete/anonymize or purge demo data, audit.

### 2.7 Cross-cutting backend hardening

- [x] **T-260** Input validation & mass-assignment protection across all schemas/endpoints.
- [x] **T-261** Ensure all tenant-owned queries include verified `organization_id`; add repository/helpers to prevent ID-only fetches.
- [x] **T-262** Pagination defaults/max limits for all list endpoints.
- [x] **T-263** Security headers middleware (CSP-compatible baseline, X-Content-Type-Options, frame/refs policies as appropriate).
- [x] **T-264** Logging/audit redaction review (no passwords, tokens, secrets, raw DB errors).
- [x] **T-265** File/storage handling for exports/PDFs (private path, no guessable public URLs, cleanup policy).
- [x] **T-270** Superadmin analytics API: `GET /admin/analytics?days=7|30|90` returning KPIs with previous-period deltas (total users/workspaces/admins, new users/workspaces/sign-ins/audit events), a daily timeseries (new users / new workspaces / sign-ins / new demos), breakdowns (users by role/status, workspaces by type, workspace roles, top audit actions), a recent activity feed, and the demo-capacity gauge — all from one service (`app/services/analytics.py`) shared with the export builders so the UI and files cannot drift.
- [x] **T-271** Multi-format admin data export: `GET /admin/export?resource=users|organizations|activity|stats|analytics&format=csv|json|xlsx|pdf` with the same filters as the list endpoints (search, role, demo/status), 30/min rate limit, `ADMIN_DATA_EXPORTED` audit, `Content-Disposition` attachment, utf-8-sig CSV, openpyxl-styled XLSX, and a ReportLab PDF; rows capped at 50,000 (`openpyxl` added to `backend/requirements.txt`).
- [x] **T-272** Admin portal access tiers: `platform_role=admin` gets day-to-day operations (stats/analytics/exports, user directory, standard-user creation, updates, password resets + session revocation for non-superadmins, workspace directory); superadmin-only remains for admin management, user/workspace deletion, demo controls and the superadmin password flow. Platform admins can never modify superadmin accounts or grant admin/superadmin roles (`SUPERADMIN_PROTECTED` / `INSUFFICIENT_ROLE`).
- [x] **T-273** Workspace directory enrichment + detail: list rows carry creator (id/email/name), owner email, active member count, and project/customer/invoice/task counts; `GET /admin/organizations/{id}` adds the full member roster and recent org activity.
- [x] **T-274** Admin activity logs: `GET /admin/activity` (platform-wide, filterable by search/action/workspace/actor/days, paginated) and `GET /admin/users/{id}/activity` (per-user audit trail).
- [x] **T-275** Admin portal tenant scoping: platform admins (`admin`) operate only inside their own active workspaces — user list/detail/activity/create/update/reset/revoke scoped to shared-workspace users (404 out-of-scope), workspace list/detail scoped to memberships, activity feed = own-workspace events + own actions, stats counters scoped to member set, exports scoped to the same rows (platform `stats`/`analytics` exports + `GET /admin/analytics` superadmin-only). Superadmins remain platform-wide.

---

## Phase 3 — Frontend (T-300–T-379)

### 3.1 App shell & shared infrastructure

- [x] **T-300** Frontend project cleanup: remove Vite demo boilerplate, set app fonts/theme tokens, Tailwind setup, base layout styles.
- [x] **T-301** API client (`lib/api`) with base URL, credentials/cookies, JSON handling, 401/403/429/DEMO_EXPIRED handling, CSRF token/header plumbing.
- [x] **T-302** TanStack Query provider + query keys + mutation defaults/toast invalidation patterns.
- [x] **T-303** Router setup (public, auth, app-protected, superadmin-protected) with guards and redirects.
- [x] **T-304** Auth context/hooks (`useMe`, login/logout/register/demo actions) and protected route components.
- [x] **T-305** Shared UI kit: Button, Input, Select, Dialog/Modal, Table, Badge, Card, Skeleton, EmptyState, Toast, ConfirmDialog, Pagination.
- [x] **T-306** App layout: responsive sidebar/topbar, mobile nav, org/user menu, logout, demo countdown slot.
- [x] **T-307** Global UX states: loading, error boundary/page, 404, 403/unauthorized, demo-expired screen.

### 3.2 Public & auth pages

- [x] **T-310** Landing page (single-page) per MASTER_WORKFLOW §7: nav, hero, social proof, features grid, how-it-works, security, testimonials, final CTA, footer; responsive + accessible.
- [x] **T-311** Landing CTA wiring: "Try as Demo Admin/User" -> demo API -> app redirect; hide when demo mode off; disabled state "All 50 demo spots are taken — free in ~X min" when `demo-config.slots_free=false` (re-check every 30–60s).
- [x] **T-312** Login page: email/password form, validation, error states, demo quick-sign-in buttons (flag-gated), link to forgot/reset.
- [x] **T-313** Register/invite acceptance pages (mode-aware) with validation and safe error handling.
- [x] **T-314** Forgot-password and reset-password pages.

### 3.3 Workspace pages

- [x] **T-320** Dashboard page: metric cards, charts, recent activity, due-soon/overdue widgets, empty states.
- [x] **T-321** Customers list page: table, search/filter/pagination, create/edit dialog, archive action.
- [x] **T-322** Customer detail page: profile, related projects/invoices, actions.
- [x] **T-323** Projects list/detail pages: filters, create/edit, archive, linked customer, status.
- [x] **T-324** Tasks page(s): list/board view, filters, create/edit, assignee/priority/due, overdue indicators, status updates.
- [x] **T-325** Invoices list/detail/create pages: line-item editor, totals preview (server authoritative), status actions, PDF download.
- [x] **T-326** Team page: members table, role management, invite form, pending invitations/revoke/resend.
- [x] **T-327** Activity page: paginated timeline/feed with filters.
- [x] **T-328** Settings pages: profile, organization, security (password + sessions), privacy (export/delete with confirmations).

### 3.4 Admin & demo UX

- [x] **T-330** Superadmin console `/admin`: overview stats, full user directory (create/edit/delete/reset/revoke), administrators tab, workspaces tab with destructive delete, editable demo settings (TTL/cap/purge), and security tab for self password change.
- [x] **T-331** Fixed-position demo countdown timer (top bar, `z-50`, app-shell offset via `--demo-banner-h` so it never overlaps content; amber ≤5min, red ≤1min) + `useDemoSession` hook; on expiry wipe browser demo storage and redirect to friendly demo-ended screen with restart CTA.
- [x] **T-332** Frontend feature flags/guards for demo mode (`VITE_DEMO_MODE` + backend capability) so demo UI disappears cleanly when disabled.
- [x] **T-333** Demo data layer: `demoStorage.ts` (namespaced `bizflow:demo:<orgId>` localStorage/IndexedDB, size caps 1MB JSON / 2MB file / 10MB total, quota fallback, wipe helpers) + `DemoDataProvider` that swaps the API data layer only when `me.is_demo`; fixture load on demo start.
- [x] **T-334** Premium admin Overview dashboard (frontend): period selector (7/30/90 days), KPI cards with delta pills vs the previous period, recharts area chart (new users vs sign-ins), donut (users by role), bar chart (workspace/demo growth), top-action bars, breakdown lists, demo capacity gauge, recent activity feed, and export menu (stats/analytics/activity × csv/json/xlsx/pdf).
- [x] **T-335** Export UI: `ExportMenu` dropdown in the admin Overview and on the Users/Workspaces tabs, carrying the current filters (search, role, demo/status) into the same exports.
- [x] **T-336** Admin portal completion (frontend): platform-admin route access (`RequirePlatformAdmin`), role-aware tabs/actions (Administrators + Demo tabs and destructive buttons superadmin-only; standard password-change tab for admins), enriched Workspaces table with creator/owner/counts + detail dialog (members, recent activity), per-user activity feed in the manage dialog, and a dedicated Activity logs tab with filters/pagination/export.
- [x] **T-337** Admin workspace overview UI: platform admins get a graphical workspace dashboard (same KPI/chart/list/activity language as the superadmin Overview) driven by the org dashboard API for the selected workspace they belong to, with a workspace selector tied to the shared `X-Organization-Id` store; create-user dialog requires picking one of the admin's workspaces.
- [x] **T-338** Live search + instant refresh: search bars (Users, Workspaces, Activity logs) update results automatically as you type (300 ms debounce, page resets to 1, no Apply button); every admin mutation invalidates the whole `["admin"]` query tree so lists/details/activity/analytics refresh instantly after create/update/delete (incl. workspace creation from any surface); QueryClient defaults tightened (`staleTime` 10s, refetch on window focus).
- [x] **T-339** Admin workspace operations + notices (admin portal slice): admin-scoped customers/projects/tasks/notices endpoints and portal tabs; workspace member add/remove with member-only assignment; project member/task assignee restricted to active workspace members; project name unique per workspace; superadmin-only project delete. Tenant-facing remainders: T-250/T-251 depth (archive/pagination/member project writes), T-255 (PDF), T-256–T-258; member customers/projects shipped in T-345/T-350.
- [x] **T-345** Member workflow API: regular-user endpoints for tasks (`GET/POST /api/v1/tasks`, `GET/PATCH /tasks/{id}` with scope mine/projects/workspace, status + text search), projects (list/detail/members), workspace members list, and notes on tasks and projects (single-target XOR check); assignee defaults to self and must be an active workspace member; audited.
- [x] **T-346** Inbox + read receipts: personal notices inbox (`GET /api/v1/notices?box=inbox|sent&unread`, unread-count, mark-read, mark-all-read) and compose to workspace / project / selected users with in-app letters; `notice_recipients.read_at` + partial unread index (migration `f7a8b9c0d1e2`, also adds the `notes` table).
- [x] **T-347** Task completion notifications: moving a task to `done` (or reopening) fans out an in-app notice ("Task completed:"/"Task reopened:") to active workspace owners/admins plus project leads, excluding the actor, audited as `TASK_STATUS_NOTICE`; admin task updates notify too and `completed_at` is maintained on every transition.
- [x] **T-348** Regular-user portal UI: Tasks page (create, inline status select, complete/reopen quick actions, task notes), Inbox page (received/sent tabs, unread filter + badge, mark-read/mark-all, compose), Projects page (read-only progress, members, notes), Dashboard "My work" tab (`GET /dashboard/me`), AppShell primary nav with unread badge, and WorkspaceHome quick links.
- [x] **T-349** Admin inbox integration: admin notices gain All/Sent/Received box filter with per-message read counts, received-item unread state + mark-read, and a live unread badge on the Notices tab; Management tab shows task `completed_at`.
- [x] **T-350** Payments + collections API: `payments` table (migration `a1b2c3d4e5f6`); record money received against sent/overdue invoices (amount validated against balance, partial payments supported, auto-paid at zero balance); collections summary per currency (billed/collected/outstanding/overdue) + recent payments; lazy sent→overdue sync keeps dashboard counts honest.
- [x] **T-351** Invoices & collections UI: `/invoices` page with collection KPI cards, status chips + search, create dialog (customer select or quick-add, line-item editor with live total preview, server-authoritative totals), detail dialog (items, totals, payments, record-payment form, mark-sent/void), recent-payments tab; nav tab + org-scoped billing hooks.
- [x] **T-352** Notice/letter replies: recipients can reply (`POST /notices/{id}/reply`, `notices.in_reply_to_id`), delivery to the original sender with `Re:` threading + `NOTICE_REPLIED` audit; Reply actions in the member inbox and admin Received box.
- [x] **T-353** Admin task deadlines: due-date (deadline) input on admin task create/edit dialogs (clears with empty date), persisted via existing `due_date` fields; overdue tasks highlighted rose in the admin task list.
- [x] **T-354** Deadline visibility + project duration: shared `DueDateText`/`ProjectDurationText` (red when overdue or due within 3 days, amber within a week) on member tasks, task detail, dashboards, admin overview, admin management, and project cards; project duration (total/elapsed/remaining + timeline bar) on member project cards/detail and admin rows; admin project create/edit start+due dates with one-click extend (+7d/+30d) and shorten (−7d) actions; admin project/task update validators accept explicit-null clears.
- [x] **T-355** Landing workspace selection + refresh: admin/superadmin landing dashboards share one workspace selection (`WorkspaceContext`, org-scoped `["dashboard", orgId]` keys, in sync with the AppShell switcher); OrgOverviewTab shows the selector (multi-workspace admins) plus a Refresh button (refetch + spin state); superadmin Overview gets a "Workspace view" scope picker — All workspaces keeps platform analytics (with Refresh), picking a workspace swaps in that workspace's dashboard with its own refresh.
- [x] **T-356** Invoice project link + deposit transaction IDs: `invoices.project_id` (same-org validated, shown everywhere incl. collections), `deposit/transaction ID` required on every payment (schema + UI), payments record who recorded them; statuses `submitted`/`closed`/`incomplete` added (migration `c8d9e0f1a2b3`).
- [x] **T-357** Submission locking + admin decisions: creator marks pending or complete — complete requires a deposit transaction ID on a recorded payment (422 otherwise) and a two-step warning, then locks the invoice for the creator (422 on edits); only admins can move submitted → closed (green) or incomplete (red, creator can fix + resubmit); closed/void locked for everyone; payments still recordable while pending/submitted.
- [x] **T-358** Status audit log + admin collections: append-only `invoice_status_logs` (every transition incl. auto-paid/overdue, with actor + note) visible in invoice detail; admin Billing tab — gross collection across scoped workspaces (all for superadmin), by-workspace and by-project breakdowns with drill-down filters, invoice list/detail with deposits + history, close/incomplete decisions with notes.
- [x] **T-359** Scrollable modals with pinned close: shared `Dialog` is now a viewport-capped flex column (`max-h-[92dvh]`) — header with the × close button and footer stay pinned (shrink-0) while only the body scrolls (`overflow-y-auto overscroll-contain`); thin custom scrollbars (`.nice-scroll`) on dialog bodies, member/recipient pickers, activity feeds, and table wrappers system-wide.
- [x] **T-360** Choose invoice status at creation: create dialog gains an Initial status selector (Draft / Pending / Overdue / Paid / Complete); backend accepts it (`InvoiceCreateIn.status`), normalizes pending↔overdue against the due date immediately, records a full payment atomically when created as Paid or Complete (deposit txn ID required for both), and logs the creation trail; admin-only outcomes (closed/incomplete) are not selectable by creators.
- [x] **T-361** Status-friendly sorting + real-world transaction types: all eight statuses (Draft/Pending/Overdue/Paid/Submitted/Closed/Incomplete/Void) filterable on member + admin invoice lists with sort options (newest/oldest, due soonest/latest, amount high/low) on both APIs; payment methods renamed to real-world channels — cash deposit, online bank transfer, card, cheque, mobile wallet/UPI, other — with human labels in every payments view (legacy values still render sensibly).
- [x] **T-362** Superadmin void-invoice deletion + universal confirmations: `DELETE /admin/billing/invoices/{id}` (superadmin-only, void invoices only, cascades items/payments/logs, `INVOICE_DELETED` audit); shared `ConfirmDialog` now guards every invoice status change and deletion for all users — member mark-pending/void (complete keeps its double warning), admin close/incomplete/reopen/void, and the superadmin permanent-delete action.
- [x] **T-363** Superadmin landing admin→workspace cascade: Overview toolbar now selects an **admin user first** (platform admins, active), which enables the **Workspace** select scoped to that admin's active memberships; picking a workspace pins it and shows its dashboard (own refresh), picking another admin resets the workspace step, and the platform-wide analytics stay the default "All admins" landing. Platform-admin landing unchanged (own-workspace selection + refresh).
- [x] **T-364** Cascade moved to the top navigation bar (landing portal): for superadmins the **Admin → Workspace** cascade now lives in the AppShell header on landing-portal pages (home/dashboard/tasks/inbox/…), driving the shared workspace selection so the landing shows that admin's workspace; hidden inside `/admin` routes (console keeps its own selectors), and the in-page OverviewTab toolbar is removed (platform analytics + Refresh remain). Non-superadmins keep the direct workspace switcher.
- [x] **T-365** Admin-cascade filtering inside the control portal: Management and Billing tabs prefix their scopes with an **Admin user** select (superadmins; defaults All admins → All workspaces → All projects → All tasks) — workspaces then list only that admin's, projects/tasks/billing scope server-side via `admin_user_id` (intersected with the actor's scope, foreign admins can't leak); tasks gain an All-projects filter using the existing server-side `project_id` param. Platform admins see no admin select (own workspaces only).
- [x] **T-366** Workspace-directory admin filter + all-admins notices: `GET /admin/organizations?admin_user_id=` (intersected with actor scope, 404 for unknown admins) backs a superadmin-only **Admin user** filter on the Workspaces tab (All admins default); admin notices gain an **All admins only** audience (`all_admins`, superadmin-only, recipients = active platform admins) beside All users.
- [x] **T-367** Kind-aware compose audiences (member inbox): **Notices** are group announcements (Everyone in workspace / A project team only); **Letters** can target Selected people (picker shown only for letters). Switching type to Notice while Selected people is chosen falls back to the workspace audience; Type select carries guidance hints. Backend unchanged (kind/audience remain independent at the API).
- [x] **T-368** Project & task status history: append-only `project_status_logs` / `task_status_logs` (migration `a9b0c1d2e3f4`) recording every create/status/archive/restore transition with actor (SET NULL on user deletion); `GET /projects/{id}/status-log` + `GET /tasks/{id}/status-log` readable by every workspace member (and `/admin/...` equivalents for the admin portal); `StatusTimeline` UI in project detail, task detail and admin Management history dialogs.

### 3.5 Frontend quality

- [x] **T-340** Form validation schemas (Zod) aligned with backend constraints.
- [x] **T-341** Accessibility pass: labels, focus, keyboard nav, dialog semantics, contrast, semantic headings.
- [x] **T-342** Responsive pass for landing + all core app pages (360/768/1280).
- [x] **T-343** Performance pass: code-split routes, optimize images/assets, avoid unnecessary re-renders.
- [x] **T-344** UX polish: consistent empty/loading/error states, toast messages, confirm destructive actions.

---

## Phase 4 — Testing, Security, Deployment, Docs (T-400–T-449)

### 4.1 Automated tests

- [ ] **T-400** Test infrastructure: pytest config, test DB settings, fixtures/factories, FastAPI test client, auth helpers.
- [ ] **T-401** Auth tests: register/login/logout/me, password hashing, invalid creds, session cookie behavior.
- [ ] **T-402** Session tests: expiry, revocation, list/revoke own sessions, unauthorized access.
- [ ] **T-403** RBAC tests: owner/admin/member restrictions; final-owner protection.
- [ ] **T-404** Tenant isolation tests (IDOR/BOLA): customers/projects/tasks/invoices/activity/export cannot cross orgs.
- [ ] **T-405** Organization/membership/invitation tests: create org, invite, accept, expired/reused token, role changes.
- [ ] **T-406** Customers/projects/tasks API tests: CRUD, validation, same-org linkage, overdue behavior.
- [ ] **T-407** Invoice tests: Decimal totals, status transitions, numbering uniqueness, PDF authz.
- [ ] **T-408** Dashboard/activity tests: org-scoped aggregates and feed correctness.
- [ ] **T-409** Privacy tests: export scope enforcement, deletion flow, session revocation.
- [ ] **T-410** Demo tests: create demo (both flavors, ~4 DB rows, zero showcase rows), flag-off 404, expiry 401 DEMO_EXPIRED, sweeper batch purge, 50-slot cap (51st → 503 + Retry-After, slot frees after TTL), rate limit, demo-config cache, no platform-role escalation.
- [ ] **T-411** Superadmin tests: non-superadmin 403 on all admin endpoints; provisioning creates permanent users.
- [~] **T-412** Rate-limit tests: login/recovery/invite/demo-create limits.

### 4.2 Security & quality checks

- [~] **T-420** CSRF/origin/CORS verification for cookie auth flows.
- [ ] **T-421** Secret/logging review (no secrets/tokens/password hashes in logs, responses, audit metadata).
- [ ] **T-422** Dependency and static checks: `ruff`, `bandit`, `pip-audit`, `npm audit` (or documented exceptions), frontend lint/build.
- [ ] **T-423** Migration/DB integrity review: constraints, indexes, downgrade safety notes.
- [ ] **T-424** Manual security smoke test: IDOR attempts, role escalation, expired demo, revoked session, CSRF missing token.

### 4.3 Deployment & release

- [ ] **T-430** Production config hardening: HTTPS, secure cookies, CORS allowlist, secret manager/env, trusted proxy settings.
- [ ] **T-431** Deployment setup (frontend host + backend host + managed Postgres + Redis optional) and env wiring.
- [ ] **T-432** Backup/restore and export-retention notes; verify health checks.
- [ ] **T-433** CI workflow: run backend tests/lint + frontend build/tests on PR.
- [ ] **T-434** Release checklist run: README §22 + MASTER_WORKFLOW §14 DoD verified.
- [ ] **T-435** Screenshots/demo script for portfolio (landing, login demo, dashboard, CRM flow, invoice PDF, admin console).

### 4.4 Documentation

- [x] **T-440** Update README with actual setup/run commands, env vars, and implemented endpoints. Done: current-status block + Quick start section (backend/frontend commands, key env vars, implemented surface).
- [ ] **T-441** Create/complete `docs/ARCHITECTURE.md` (actual module layout, request lifecycle, tenancy model).
- [ ] **T-442** Create/complete `docs/SECURITY.md` (auth, sessions, CSRF, RBAC, tenant isolation, rate limits, demo isolation).
- [ ] **T-443** Create/complete `docs/DATABASE.md` (ERD, constraints, indexes, migration workflow).
- [ ] **T-444** Create/complete `docs/API.md` (endpoint catalog, auth requirements, request/response examples).
- [ ] **T-445** Create/complete `docs/DEVELOPMENT.md` (local setup, test commands, coding conventions, troubleshooting).
- [~] **T-446** Keep `docs/Tasks.md` and `docs/TaskStatus.md` current as implementation progresses. (Ongoing duty — reconciled through T-344; Phase 3 complete.)

---

## Definition of task completion

A task may be marked complete only when:

1. Code/config is implemented (or doc delivered for doc tasks).
2. Relevant tests pass, or a manual verification note is recorded.
3. No tenant-isolation/security regression is introduced.
4. Docs/status are updated.

