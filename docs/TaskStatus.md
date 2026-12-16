# BizFlow — Task Status

> Progress tracker for [`Tasks.md`](Tasks.md). Update this file whenever a task
> starts or completes.

## Snapshot

- **Last updated:** 2026-12-15
- **Overall status:** Phases 1-3 substantially complete and smoke-verified end to end: auth/sessions/RBAC, org plumbing with multi-workspace selection, superadmin console (analytics, user/workspace control plane, demo tuning, exports), platform-admin portal (tenant scoping, projects/tasks, notices/letters, billing), member portal (tasks/deadlines, projects/durations, inbox + replies, customers), and the full billing lifecycle (invoices with project links, deposit payments with transaction IDs, admin close/incomplete decisions, status audit log, superadmin void deletion). Remaining work is concentrated in invoice PDF (T-255), activity/privacy APIs (T-256-T-258), frontend quality passes (T-340-T-344), the automated test suite (T-400s), hardening (T-260s), and deployment/docs polish (T-420s-T-440s).
- **Completed:** 116 / 184 tasks
- **In progress:** 7
- **Remaining:** 68
- **Blocked:** 0

## 2026-12-15 - Billing, collections, replies, admin deadlines

- Invoices API (T-254/T-350): `backend/app/api/v1/billing.py` + `schemas/billing.py` — org-scoped customers (list/create/patch), invoices (list with status filter incl. derived overdue, create with auto/unique number, get with items+payments, patch status/items-draft-only), server-authoritative Decimal totals via `quantity × unit_price`, same-org customer composite FK.
- Collections (T-350): new `payments` table (migration `a1b2c3d4e5f6`, applied) — record partial/full payments against sent/overdue invoices (overpay rejected, draft rejected, auto-paid at zero balance); `GET /collections/summary` per-currency billed/collected/outstanding/overdue + recent payments; lazy sent→overdue sync on read keeps org dashboard invoice counts correct. Audits: `INVOICE_CREATED`, `INVOICE_UPDATED`, `INVOICE_PAYMENT_RECORDED`, `CUSTOMER_CREATED/UPDATED`.
- Replies (T-352): `notices.in_reply_to_id` (same migration); `POST /api/v1/notices/{id}/reply` — recipients only (403 otherwise), delivers to original sender as `Re:` notice, marks original read, audits `NOTICE_REPLIED`. Reply dialogs in member inbox and admin Received box.
- Admin deadlines (T-353): due-date input on admin task create/edit (clearable), overdue tasks highlighted in Management tab.
- Invoices & collections UI (T-351): `/invoices` portal page (KPI cards, Invoices/Recent-payments tabs, status chips, search), create dialog with line-item editor + customer quick-add, detail dialog with record-payment form; AppShell "Invoices" nav tab; org-scoped `features/billing/hooks.ts`.
- Verified: 32-check billing/reply smoke ALL PASS (totals, duplicate number 409, draft-payment 422, partial→paid flow, overpay rejected, collections aggregates, overdue derivation, reply threading + non-recipient 403, admin task due_date round-trip) with full cleanup; backend restarted + `/health` healthy and new routes in OpenAPI; frontend lint clean (2 benign fast-refresh warnings) + build passes. T-254 complete; T-325 in progress (pages done, PDF pending T-255).
- Deadline visibility + project duration (T-354): shared `src/lib/dates.ts` + `DueDateText`/`ProjectDurationText` — **red when overdue or due within 3 days**, amber within a week — applied on member task rows/detail, both dashboards, admin OrgOverview, admin Management task rows, and project cards/detail. Projects show total/elapsed/remaining duration + timeline bar; admin project dialog gained start/deadline inputs and rows gained one-click **Extend +7d/+30d** and **Shorten −7d** actions (validated against the start date); admin project/task update validators now accept explicit-null clears (`model_fields_set`). Verified: duration smoke ALL PASS (create with dates, extend, shorten, clear) + workflow smoke regression ALL PASS; lint + build clean.
- Landing workspace selection + refresh (T-355): `OrgOverviewTab` now binds selection to `WorkspaceContext` (org-scoped `["dashboard", orgId]` key, always in sync with the AppShell switcher — the old parallel local-state/localStorage derivation removed) and gains a Refresh button (spin state while fetching); superadmin `OverviewTab` gains a "Workspace view" scope toolbar — All workspaces keeps platform analytics with a Refresh-data action, picking a workspace pins the header org and swaps in that workspace's dashboard (own refresh). Lint + build clean.
- Billing lifecycle hardening (T-356..T-358): migration `c8d9e0f1a2b3` (applied) adds invoice statuses `submitted`/`closed`/`incomplete`, `invoices.project_id`, and the append-only `invoice_status_logs` table. Every payment now requires a deposit transaction ID; invoices carry an optional same-org project shown in lists, detail, and collections. Creator flow: draft → pending → (double-warning) complete/submitted = locked for the creator (422 on edits/void), payments still recordable; admins alone decide submitted → **closed** (green ✓) or **incomplete** (red, creator fixes + resubmits); closed/void locked for everyone. Every transition (incl. auto-paid/auto-overdue) is logged with actor + optional note and shown in invoice detail (member + admin). New admin **Billing & collections** tab: gross billed/collected/outstanding/overdue across the actor's workspaces (platform-wide for superadmin), by-workspace and by-project breakdowns with drill-down, scoped invoice list/detail with deposits (txn IDs + recorder) and history, decision actions with notes; scope guard 403s foreign workspaces. Verified: 29-check lifecycle smoke ALL PASS (project link, txn required, lock after submit, admin incomplete→fix→resubmit→close, exact log sequence, org/project collection rows, foreign-org 403) with full cleanup; backend restarted + healthy; lint + build clean.
- Scrollable modals (T-359): shared `Dialog` rebuilt as a viewport-capped flex column (`max-h-[92dvh]`) — header (incl. × close) and footer pinned via `shrink-0`, body scrolls independently (`overflow-y-auto overscroll-contain`); new `.nice-scroll` thin-scrollbar utility applied to dialog bodies, recipient/member pickers, activity feeds, and table wrappers across admin + member portals. Lint + build clean.
- Initial status at invoice creation (T-360): create dialog gains an **Initial status** selector (Draft / Pending / Overdue / Paid / Complete) with per-status guidance; backend `InvoiceCreateIn.status` accepts the creator-side values only (closed/incomplete remain admin-only and are rejected), normalizes pending↔overdue against the due date at creation, and — for Paid — atomically records the full payment (deposit txn ID required, method/date captured), so created-as-paid invoices always reconcile (zero balance, payment + status-log rows present). Verified: 12-check create-status smoke ALL PASS (default draft, pending+past-due→overdue, overdue+future→pending, paid-without-txn 422, paid-with-txn reconciled, submitted locked, closed/incomplete rejected) with cleanup; backend restarted + healthy; lint + build clean.
- Status-friendly sorting + transaction types (T-361): all eight statuses are filterable (chips) on member and admin invoice lists, now with sort controls (Newest/Oldest, Due soonest/latest with nulls-last, Amount high/low) on both APIs (`?sort=`); payment methods renamed to real-world channels — cash deposit, online bank transfer, card, cheque, mobile wallet/UPI, other — with human labels in member + admin payment views and legacy values still rendering. Verified: 10-check sort/method smoke ALL PASS (six orderings member-side, admin amount sort, new methods accepted, legacy rejected) with cleanup; backend restarted + healthy; lint + build clean.
- Superadmin void deletion + universal confirmations (T-362): `DELETE /admin/billing/invoices/{id}` — superadmin-only (`require_superadmin`), void invoices only (422 otherwise), cascades items/payments/status-logs, audited as `INVOICE_DELETED`. New shared `ConfirmDialog` guards every invoice status change for all users: member mark-pending/void (complete keeps its double warning), admin close/incomplete/reopen/void, and superadmin permanent delete (delete button shown only on void invoices to superadmins). Verified: 5-check delete smoke ALL PASS (platform-admin 403, non-void 422, superadmin 200 + 404 after) with cleanup; backend restarted + healthy; lint + build clean.
- Superadmin landing cascade (T-363): Overview toolbar restructured to **Admin user → Workspace** — the workspace select stays disabled ("Select an admin user first") until an active platform admin is chosen, then lists only that admin's active workspaces; choosing one pins the org and shows its dashboard (with refresh), changing the admin resets the workspace step, and the platform-wide analytics remain the default "All admins" landing. Platform-admin landing unchanged. Lint + build clean.
- Cascade relocated to top nav (T-364): the Admin → Workspace cascade now lives in the **AppShell header** for superadmins on landing-portal pages (home/dashboard/tasks/inbox/projects/invoices) — pick an admin (you included), then one of their workspaces, and the landing portal shows that workspace; hidden on `/admin` routes (the console keeps its own selectors). The in-page OverviewTab toolbar is removed (platform analytics + Refresh button remain). Non-superadmins keep the direct membership switcher. Lint + build clean.
- Control-portal cascade filtering (T-365): **Management** and **Billing** tabs now lead with an **Admin user** select (superadmins only; you included) before Workspace/Project — defaults are All admins → All workspaces → All projects → All tasks, changing the admin resets workspace+project steps, and workspace options narrow to that admin's active memberships. Server-side, `admin_user_id` on `/admin/projects`, `/admin/tasks`, `/admin/billing/collections`, and `/admin/billing/invoices` intersects the target admin's workspaces with the actor's scope (unknown admin → 404; cross-admin intersection can't leak). Management tasks also gain an All-projects filter (existing server `project_id` param). Verified: 6-check cascade smoke ALL PASS (collections/projects/tasks scoped, unknown-admin 404, unscoped superadmin intact; cross-admin check skipped — single platform admin in dev DB); backend restarted + healthy; lint + build clean.
- Workspace-directory admin filter + all-admins notices (T-366): `GET /admin/organizations?admin_user_id=` filters the directory to one admin's active workspaces (intersected with actor scope; unknown admin → 404), exposed as a superadmin-only **Admin user** filter on the Workspaces tab (All admins default). Admin notices gain an **All admins only** audience (`all_admins`, superadmin-only in resolver + UI) resolving to active platform admins. Verified: 7-check smoke ALL PASS (superadmin sends to admins-only recipients, platform admin 403, org filter exact-match, unknown-admin 404, unfiltered intact) with cleanup; backend restarted + healthy; lint + build clean.
- Kind-aware compose audiences (T-367): member inbox compose now treats **notices as group announcements** (Everyone in workspace / A project team — no Selected people) and **letters as personal** (Selected people picker available); switching Type to Notice while Selected people is chosen falls back to the workspace audience, with guidance hints on the Type select. Frontend-only (API unchanged). Lint + build clean.
- Docs reconciliation (T-440/T-446): README refreshed with live status + Quick start (real backend/frontend commands, key env vars, implemented surface); Tasks.md/TaskStatus.md IDs and statuses fully aligned (116 done / 7 in progress / 61 remaining of 184), snapshot counts corrected, stale T-339 note and Overall-status paragraph refreshed.

## 2026-12-15 - Regular-user portal (tasks, inbox, projects)

- Member workflow API (T-345): `backend/app/api/v1/workflow.py` + `schemas/workflow.py` — task list (scope mine/projects/workspace, status, search), create/get/patch with self-assign default and active-member validation, project list/detail/members, workspace member list (`GET /members`), and notes on tasks/projects (new `notes` table, single-target XOR).
- Inbox + read receipts (T-346): `notice_recipients.read_at` + partial unread index and the `notes` table via migration `f7a8b9c0d1e2` (applied); inbox/sent boxes, unread filter + count, mark read/all; compose to workspace, project or selected users (`POST /api/v1/notices`).
- Completion notifications (T-347): `notify_task_status_change` fans out "Task completed:"/"Task reopened:" notices to workspace owners/admins + project leads (actor excluded) on both member and admin task updates; `TASK_STATUS_NOTICE` audit; `completed_at` maintained and exposed on admin tasks.
- Portal UI (T-348): `/tasks`, `/inbox`, `/projects` pages, Dashboard "My work" tab (`GET /dashboard/me`), AppShell nav with live unread badge, WorkspaceHome quick links; shared notice/task hooks invalidating the whole `["workflow"]` tree.
- Admin inbox integration (T-349): admin notices All/Sent/Received box filter with read counts, received unread + mark-read, unread badge on the Notices tab; Management tab shows `completed_at`.
- Verified: 39-check TestClient smoke (ALL PASS, incl. member-completes → admin-notified fan-out and admin received-box), backend restarted and `/health` healthy; frontend `npm run lint` + `npm run build` pass. T-252 marked complete (delivered via T-345/T-347).
- Portal hardening (navbar + workspace scoping): admin-style persistent tab bar in `AppShell` (Home/Dashboard/Tasks/Inbox/Projects with unread badge + Admin portal shortcut, hidden on admin routes), all member pages wrapped in `AppShell`, and a `WorkspaceContext` driving org-scoped query keys across dashboard/tasks/projects/inbox/notes — switching workspace swaps to that workspace's data only (no cross-workspace bleed), with Dashboard hero banner, Tasks scope tabs + status chips + overdue highlighting, Inbox type filter, Projects status filter, and WorkspaceHome at-a-glance stats. Lint + build pass.

## 2026-12-15 - Admin portal operations + notices slice

- Added admin-scoped workspace operations API (`/api/v1/admin/customers|projects|tasks|notices`, platform-admin scoped, audited, rate-limited) for creating/listing customers, projects, tasks, assigning project members, and sending in-app notices/letters by audience (`all_users` superadmin-only, workspace, project, selected users).
- Added `project_members`, `notices`, `notice_recipients` models + migrations `c4d5e6f7a8b9...` and `d5e6f7a8b9c0...` (dedupe/enforce unique project name per workspace, case/space-insensitive). Migrations applied to configured DB (`alembic upgrade head`).
- Extended admin portal UI: "Projects & tasks" split into clearer project/task sections with edit, status change, and disable/enable (no delete except superadmin delete endpoint); "Notices & letters" supports multi-user selection. Workspace details dialog now supports assigning existing users to a workspace and shows/removes members.
- Multi-workspace access: a user keeps the single initial workspace chosen at creation and can gain more active workspace memberships from Manage user; all new memberships are member-role. Project member and task assignee selection is restricted to active members of the project's workspace for both admins and superadmins, with migration `e6f7a8b9c0d1` cleaning legacy invalid assignments and workspace removal clearing project roles/task assignments in that workspace.
- Add-user-to-workspace 404 fixed: the running backend was stale (started without `--reload` before the new router existed); after restart, OpenAPI exposes `/api/v1/admin/organizations/{organization_id}/members`. Backend now returns a validation error for inactive users instead of a generic not-found.
- Remaining for full CRM/domain scope: tenant-facing customer/project/task/invoice CRUD APIs (T-250..T-258), invoice PDF/rendering (T-259+), and end-to-end runtime verification of the new admin endpoints/UI.

## Status legend

- `[x]` Complete (implemented + verified)
- `[~]` In progress
- `[ ]` Not started
- `[!]` Blocked (note blocker)

## Current evidence (already present in repo)

- FastAPI app scaffold with `/`, `/health`, `/health/db` (`backend/app/main.py`).
- SQLAlchemy engine/session scaffold (`backend/app/core/database.py`) with UTC-per-connection.
- Full 12-table schema + Alembic migration `13632c8a417e` applied to dev DB (models in `backend/app/models/`, migrations in `backend/migrations/`).
- `python -m app.cli seed-superadmin` (Argon2id) verified idempotent.
- React + Vite + TypeScript frontend scaffold (`frontend/src/App.tsx` connects to health endpoint).
- Master planning docs created: `README.md`, `docs/MASTER_WORKFLOW.md`, `docs/DEMO_ACCOUNTS.md`, `docs/Tasks.md`.
- Auth + superadmin API live: `/api/v1/auth/*` (csrf/register/login/logout/me/sessions/password flows) and `/api/v1/admin/*` — verified by a 49-check API smoke, an 8-check browser/CORS parity smoke, and audit/rate-limit checks; all smoke data cleaned from the dev DB.
- Security plumbing: CSRF middleware + readable cookie, slowapi rate limits (429 + Retry-After), request-ID logging, unified error envelope (`app/core/{csrf,errors,rate_limit,logging,security}.py`).
- Migrations `f7d21c9a4b83` (password_reset_tokens) and `b2c3d4e5f6a7` (`platform_settings`) applied; alembic head matches models (`alembic check` clean).
- Superadmin control plane extended (T-228/229/238/239): paginated user directory with filters and full CRUD, password reset/revoke for any account (self included, last-superadmin protected), workspace directory with cascade delete, runtime demo TTL/cap overrides persisted in `platform_settings` plus demo purge, and a 2×old/3×new superadmin password change. Verified by a 22-check admin smoke against the dev DB (all pass); console tabs for Users/Workspaces/Demo/Security built; `npm run build` + `npm run lint` pass.
- Admin analytics + export (T-270/T-271): `GET /admin/analytics?days=7|30|90` (KPIs with previous-period deltas, daily timeseries, breakdowns, recent activity feed, demo-capacity gauge) and `GET /admin/export?resource=users|organizations|activity|stats|analytics&format=csv|json|xlsx|pdf` (list-endpoint filters, 30/min limit, `ADMIN_DATA_EXPORTED` audit, utf-8-sig CSV / openpyxl XLSX / ReportLab PDF). 64-check smoke (all pass); premium Overview dashboard with recharts (T-334) and `ExportMenu` on Overview + Users/Workspaces tabs (T-335).
- Frontend auth flow: premium login, register, forgot/reset pages, superadmin console (`/admin`), app shell, error pages; `npm run build` and `npm run lint` pass; favicon/app logos wired in `index.html`.
- Demo system live and flag-gated (`backend/app/modules/demo/`): `POST /auth/demo` (40-min TTL, 50-slot advisory-lock cap with 503 `DEMO_SLOTS_FULL` + `Retry-After`, 5/hour per-IP `DEMO_RATE_LIMITED`, cookie Max-Age capped at 2400), `GET /auth/demo-config` (30 s in-process cache), lazy expiry in auth deps + login, 10-min lifespan sweeper, `python -m app.cli purge-demo`, audit events `DEMO_ACCOUNT_CREATED`/`DEMO_ACCOUNT_PURGED` with safe metadata. Verified: 31-check Server A smoke (ALL PASS), Server B slot-cap smoke (`DEMO_MAX_ACTIVE=1`: 2nd create → 503 + `Retry-After`, config `slots_free=false`), Server C flag-off smoke (`DEMO_MODE_ENABLED=false`: demo routes 404, `/admin/demo-config` still routed). Frontend fixtures in `frontend/src/features/demo/fixtures/`. Dev DB left with zero demo rows.
- Superadmin credential rotated on request (`backend/.env` `SUPERADMIN_*`, gitignored, not tracked); all pre-existing superadmin sessions revoked; `seed-superadmin` re-run remains idempotent.
- Org workspace dashboard (T-253/T-320): `GET /api/v1/dashboard` (org-scoped via `get_active_org` + `X-Organization-Id`) — project/customer totals, open/overdue/due-soon tasks, pending + overdue invoices, project/task status distributions, due-soon/overdue task lists, recent org activity (15). Frontend `DashboardPage` at `/dashboard` (metric cards, recharts status bars, due-soon/overdue lists, activity feed, empty states); WorkspaceHome links to it. Smoke-verified; `npm run build` + `npm run lint` pass.
- Org plumbing (T-206/T-240/T-241/T-242): `get_active_org` resolves header → membership, superadmin platform bypass (by header), or first-membership fallback (never grants access without membership/superadmin role); `POST /organizations` (platform admin/superadmin only, creator = owner, audited), `GET /organizations` (mine), `GET /organizations/current`, `GET /organizations/current/members`, `POST /organizations/current/members` (owner/admin or superadmin includes an existing user; 409 duplicate). Frontend sends `X-Organization-Id` (synced from `/auth/me`, switcher in AppShell, picker/create states on Dashboard + WorkspaceHome, create form in admin Workspaces tab). 21-check role smoke (superadmin/member/platform-admin/non-member) all pass; smoke orgs/users cleaned up.
- Admin portal tiers + logs (T-272–T-274/T-336): `/admin/*` router now platform-admin tier with per-endpoint superadmin locks (admin management, deletes, demo controls, superadmin password flow); escalation guards (`SUPERADMIN_PROTECTED`, role-grant checks). Workspace list enriched with creator/owner/counts; `GET /admin/organizations/{id}` detail (members + recent activity); `GET /admin/activity` + `GET /admin/users/{id}/activity`. Frontend: `RequirePlatformAdmin`, role-aware tabs (Activity logs tab; Administrators/Demo hidden for admins; standard change-password tab), enriched Workspaces table + detail dialog, user-logs in manage dialog. 35-check tier smoke (admin ops allowed, all escalation/destructive attempts 403, member blocked) passes; smoke data cleaned; `npm run build` + lint pass.
- Admin tenant scoping (T-275/T-337): platform admins are confined to their active workspaces everywhere — users list/detail/activity (non-disclosing 404 out-of-scope), workspace list/detail (404), activity feed (own-workspace events + own actions), stats (member-scoped counters), exports (row-scoped; platform stats/analytics + `GET /admin/analytics` superadmin-only), create-user requires enrolling into an own workspace. Frontend: graphical `OrgOverviewTab` (selected-workspace KPIs/charts/due-soon/overdue/activity via `/dashboard`, selector tied to the org store, create-workspace empty state) replaces the platform Overview for admins; create-user dialog gains a required workspace picker. 31-check scope smoke passes (in-scope 200s, out-of-scope 404/403s, zero activity leaks, superadmin unaffected); smoke data cleaned; build+lint clean.
- Live search + instant refresh (T-338): `useDebouncedValue` (300 ms) drives automatic search-as-you-type in Users/Workspaces/Activity (page auto-resets to 1; Apply/Search buttons removed); all admin mutations invalidate the `["admin"]` query tree via shared `invalidateAdmin()` so created/updated/deleted records appear immediately (workspace creation from any surface included — previously missed the admin orgs key); QueryClient defaults now `staleTime: 10s` + `refetchOnWindowFocus: true`. `npm run build` + lint clean (no warnings).

---

## Phase 1 — Foundation, Configuration, and Database (T-100–T-149)

| Task | Status | Notes |
|---|---|---|
| T-100 Repo structure | [x] | Confirmed mono-repo; added `screenshots/`; hardened root/backend/frontend `.gitignore` for env/venv/node/certs/secrets. |
| T-101 Env examples | [x] | Added `backend/.env.example` and `frontend/.env.example` with required app/db/security/demo/superadmin vars. |
| T-102 Secret cleanup/rotation | [x] | `privateNotes.txt` sanitized; secrets not tracked by git; `.env` ignored. **Action required:** rotate the previously exposed Aiven DB credential externally. |
| T-103 Backend config module | [x] | Added `app/core/config.py` (pydantic-settings), env validation, dev/prod guards, normalized DB URL/CORS helpers. |
| T-104 Frontend env config | [x] | Added typed `src/config/env.ts` and wired `App.tsx` + `.env`/example (`VITE_API_URL`, `VITE_APP_NAME`, `VITE_DEMO_MODE`). |
| T-105 Backend deps pinned | [x] | Installed missing planned deps (argon2-cffi, python-multipart, httpx, pytest/cov, reportlab, slowapi, email-validator) and froze `backend/requirements.txt`. |
| T-106 Frontend deps pinned | [x] | Added Tailwind v4 + `@tailwindcss/vite` + Recharts; verified `npm run build` passes. |
| T-107 Docker/dev compose | [ ] |  |
| T-110 DB connection layer | [x] | Engine/SessionLocal/get_db finalized; `SET TIME ZONE 'UTC'` on every connection; pool_pre_ping + SSL CA auto-detect retained. |
| T-111 Alembic init/config | [x] | `backend/alembic.ini` + `backend/migrations/`; `env.py` wired to `app.models.Base` metadata, settings-driven URL, app engine (SSL args); naming convention; `compare_type=True`. |
| T-112 users model/migration | [x] | In initial migration `13632c8a417e`; demo invariants as CHECKs (`demo_expiry`, `demo_type`, `demo_role`, `email_lowercase`); partial index `idx_users_demo_expiry`. |
| T-113 organizations model/migration | [x] | slug unique, `is_demo`, `created_by` SET NULL, `archived_at`. |
| T-114 memberships model/migration | [x] | unique `(organization_id, user_id)`, role/status enums, cascade FKs to org/user. |
| T-115 sessions model/migration | [x] | `token_hash` unique (covers token lookup), expires/revoked/last_used, ip/user_agent; indexes on `expires_at`, `user_id` — deliberate deviation from composite `(token_hash, expires_at)` in T-125 (redundant with the unique). |
| T-116 invitations model/migration | [x] | hashed token unique, expiry/accepted/revoked, index `(organization_id, email)` + `expires_at`. |
| T-117 customers model/migration | [x] | org-scoped; `(id, organization_id)` unique as composite-FK target. |
| T-118 projects model/migration | [x] | composite FK `fk_projects_customer_org` enforces customer same-org. |
| T-119 tasks model/migration | [x] | composite FK `fk_tasks_project_org` enforces project same-org; assignee FK + service-level same-org rule (documented: composite FK to memberships would block member removal). |
| T-120 invoices model/migration | [x] | unique `(organization_id, invoice_number)`, NUMERIC(14,2) + CHECK ≥ 0, customer same-org composite FK. |
| T-121 invoice_items model/migration | [x] | invoice same-org composite FK, quantity/unit_price/line_total CHECKs, `sort_order`. |
| T-122 audit_logs model/migration | [x] | Append-only; nullable org/actor SET NULL (survives org purge); `metadata` JSON column (ORM attr `event_metadata`); time/action indexes. |
| T-123 export_jobs model/migration | [x] | scope/status enums, private `file_path`, `expires_at` index for cleanup. |
| T-124 tenant-safety constraints | [x] | 4 composite FKs (projects→customers, tasks→projects, invoices→customers, invoice_items→invoices) verified by cross-tenant smoke test (insert rejected). |
| T-125 indexes | [x] | 40 indexes incl. partial demo expiry and hot-path composites; unique constraints cover `users(email)` and `sessions(token_hash)`. |
| T-126 initial migration applied | [x] | upgrade → downgrade → upgrade cycle verified on dev DB (enum types dropped in downgrade); `alembic check` reports no model/migration drift; constraint smoke tests pass. |
| T-127 seed-superadmin CLI | [x] | `python -m app.cli seed-superadmin` idempotent (creates or ensures role; never rotates existing password); Argon2id hashing in `app/core/security.py`. |

## Phase 2 — Backend Core, Auth, RBAC, and Platform (T-200–T-279)

| Task | Status | Notes |
|---|---|---|
| T-200 App wiring v1/CORS/logging | [x] | Wired in `app/main.py`: `/api/v1` router, CORS outermost, request-ID logging middleware, error handlers. |
| T-201 Error schema/handlers | [x] | `{error:{code,message,request_id,details}}` envelope; AppError/HTTPException/422/429(+Retry-After)/500 handlers in `app/core/errors.py`. |
| T-202 Pydantic base schemas | [x] | `app/schemas/{auth,admin}`: strict input models, explicit response models, `str` emails (no EmailStr re-validation), no secret exposure. |
| T-203 Security utilities | [x] | `app/core/security.py`: Argon2id hash/verify, token gen, SHA-256 token hashing, constant-time `tokens_equal`, `DUMMY_PASSWORD_HASH` timing equalization. |
| T-204 Session service | [x] | `app/services/sessions.py`: raw token -> SHA-256 DB row + HttpOnly cookie; revoke/all/expiry — smoke-verified (revoked id -> 401). |
| T-205 Auth dependencies | [x] | `get_auth_context`/`get_current_user`/`get_optional_auth` in `app/api/deps.py`; expired/revoked rejected; lazy demo-expiry hook present. |
| T-206 Org context dependency | [x] | `get_active_org` in `deps.py`: `X-Organization-Id` + active-membership verification; superadmin platform bypass by header (membership `None`); no-header fallback to first active membership; else 403 `ORG_REQUIRED`. `require_org_roles` bypasses for superadmins. Consumed by dashboard + organizations APIs. |
| T-207 RBAC dependencies | [x] | `require_superadmin` smoke-verified (403 non-superadmin); `require_platform_role`/`require_org_roles`/final-owner helpers in `deps.py`. |
| T-208 Audit service | [x] | `app/services/audit.py`; smoke verified USER_REGISTERED / ORGANIZATION_CREATED / USER_LOGIN / USER_LOGOUT rows written. |
| T-209 Rate limiting | [x] | slowapi limiter (Redis if `REDIS_URL`, in-memory fallback); smoke: 11th login -> 429 + Retry-After + `RATE_LIMITED`. |
| T-210 CSRF protection | [x] | `GET /auth/csrf` readable cookie + token; `CSRFMiddleware` constant-time match + Origin allowlist; smoke: allowed origin passes, evil origin 403. |
| T-211 Register endpoint | [x] | Mode-aware (`SELF_SIGNUP_MODE` invite_only/open), auto-provisions personal workspace; smoke-verified. |
| T-212 Login endpoint | [x] | Argon2id verify, session cookie issuance, audit; smoke-verified incl. wrong-password 401. |
| T-213 Logout endpoint | [x] | Revokes current session + clears cookie; smoke-verified. |
| T-214 /auth/me | [x] | Profile + platform_role + demo fields + active-org summary; smoke-verified. |
| T-215 Session list/revoke | [x] | List/revoke own sessions; smoke-verified (revoked session no longer authenticates). |
| T-216 Password recovery request | [x] | Rate-limited, generic response, single-use hashed token; smoke-verified. |
| T-217 Password reset confirm | [x] | Token verify, set new hash, revoke sessions, token single-use; smoke-verified. |
| T-218 Password change | [x] | Current-password check + session rotation; smoke-verified. |
| T-220 Superadmin guard/router | [x] | `/api/v1/admin` router guarded by `require_superadmin`; smoke-verified 403 for non-superadmin. |
| T-221 Create admin | [x] | Create admin, temp-password copy-ready response, audit ADMIN_CREATED; smoke-verified. |
| T-222 List admins | [x] | List admins with status/created/last-login; smoke-verified. |
| T-223 Activate/deactivate admin | [x] | Activate/deactivate; deactivation revokes sessions; smoke-verified. |
| T-224 Admin reset password | [x] | Superadmin reset-password with session revocation; smoke-verified. |
| T-225 Admin stats | [x] | Platform counters (users, orgs, active/expired-unswept demos); smoke-verified. |
| T-226 Demo config endpoint | [x] | `GET /admin/demo-config` plus `PATCH /admin/demo-config` runtime TTL/cap overrides in `platform_settings` (env remains boot default); smoke-verified. |
| T-227 Provision permanent user flow | [x] | Provision permanent user with `created_by` + audit USER_PROVISIONED; smoke-verified. |
| T-228 User directory + control | [x] | `GET/POST /admin/users`, `GET/PATCH/DELETE /admin/users/{id}`, reset-password + revoke-sessions; search/filter/pagination; any role creatable/deletable; self-delete/deactivate/role-change and last-superadmin demotion/deletion blocked; audits. 22-check smoke passes. |
| T-229 Workspace directory + delete | [x] | `GET /admin/organizations` (search/pagination/member counts) + `DELETE /admin/organizations/{id}` cascading invoice items → invoices → tasks → projects → customers → invitations → memberships, nulling export jobs; audit `ADMIN_ORGANIZATION_DELETED`. |
| T-238 Runtime demo controls | [x] | `platform_settings` JSON override (`demo`) for TTL/cap; `apply_to_active` re-times live demos; `POST /admin/demo/purge` force-deletes demos; public + admin config read effective values; UI constrains TTL to 30–120 min. |
| T-239 Superadmin password change | [x] | `POST /admin/account/password` validates 2× current + 3× new, rejects reuse, revokes all sessions, issues a fresh cookie, audits; UI form mirrors the confirmation rules. |
| T-230 Demo module scaffold | [x] | `app/modules/demo/{__init__,schemas,service,router}.py`; no DB seeding module (showcase data is client-side fixtures). |
| T-231 /auth/demo endpoint | [x] | Flag-gated; creates only ~4 identity rows (user/org/membership/session); 50-slot cap under `pg_advisory_xact_lock` with 503 `DEMO_SLOTS_FULL` + `Retry-After`; 5/hour per IP (`DEMO_RATE_LIMITED` 429); cookie Max-Age capped at 2400; returns AuthContext + organization + expiry. Server A + B smokes pass. |
| T-232 Demo fixtures (frontend) | [x] | `frontend/src/features/demo/fixtures/demo_admin.json` (5 customers / 3 projects / 8 tasks / 2 invoices) and `demo_user.json` (2/1/4/1), enum-aligned; consumed client-side by the T-333 demo data layer. |
| T-233 Lazy demo expiry | [x] | `get_auth_context` + login purge expired demos → 401 `DEMO_EXPIRED` (also when flag is off); smoke-verified purge of user/org/session + `DEMO_ACCOUNT_PURGED` audit. |
| T-234 Demo sweeper/purge | [x] | `_demo_sweeper` lifespan task (10-min `asyncio.to_thread` loop), shared set-based `purge_expired`; runs regardless of the flag; cancelled on shutdown. |
| T-235 CLI/cron purge trigger | [x] | `python -m app.cli purge-demo`; smoke-verified (purges exactly the expired accounts, leaves live ones). |
| T-236 Demo audit events | [x] | `DEMO_ACCOUNT_CREATED` / `DEMO_ACCOUNT_PURGED` with safe `{type}`/`{purged}` metadata, no secrets/PII; smoke-verified. |
| T-237 Public demo-config endpoint | [x] | `GET /auth/demo-config` (`enabled`, `ttl_minutes`, `max_active`, `slots_free`, `retry_after_seconds`), 30 s in-process cache, 30/min limit; full-slot state verified on Server B; 404 when flag off (Server C). |
| T-240 Create organization | [x] | `POST /organizations` gated to platform admin/superadmin (`require_platform_admin`, 10/min); slug uniquified; creator gets owner membership; `ORGANIZATION_CREATED` audit (source=api). Plain users get 403 (their personal workspace still auto-provisions on signup, T-211). |
| T-241 Current org/switching | [x] | `GET /organizations` (my active memberships + member counts), `GET /organizations/current` (header or fallback resolution; role `superadmin` on bypass). Switching = `X-Organization-Id` header; frontend store synced from `/auth/me` with AppShell switcher. |
| T-242 List members | [x] | `GET /organizations/current/members` (role/status/user info, org-scoped) + `POST /organizations/current/members` (owner/admin or superadmin adds an existing active user by email/id; owner role reserved; 409 `ALREADY_MEMBER`; `MEMBER_ADDED` audit). Invitation tokens remain T-244–T-246. |
| T-243 Role update/final-owner protection | [ ] |  |
| T-244 Create invitation | [ ] |  |
| T-245 Accept invitation | [ ] |  |
| T-246 Invitation list/revoke/resend | [ ] |  |
| T-250 Customers API | [ ] |  |
| T-251 Projects API | [ ] |  |
| T-252 Tasks API | [x] | Delivered for regular users via T-345 (member task API with scope/status/search, self-assign default) and T-347 (completion notifications); smoke-verified. |
| T-253 Dashboard summary API | [x] | `GET /api/v1/dashboard` org-scoped via `get_active_org`: projects_total, tasks_open/overdue/due_soon (7-day), customers_total, invoices_pending (draft/sent) + invoices_overdue, project/task status distributions, due-soon + overdue task lists, recent org activity (15, actor email via join). Smoke: 200 full shape, 403 without `X-Organization-Id`. |
| T-254 Invoices API | [x] | `billing.py`: org-scoped customers + invoices (Decimal totals server-side, unique/auto number per org, same-org customer FK), draft→sent→paid with derived overdue; audited. Smoke-verified (32 checks). |
| T-255 Invoice PDF | [ ] |  |
| T-256 Activity API | [ ] |  |
| T-257 Privacy export API | [ ] |  |
| T-258 Privacy deletion API | [ ] |  |
| T-260 Validation/mass-assignment hardening | [ ] |  |
| T-261 Tenant-scope query enforcement | [ ] |  |
| T-262 Pagination defaults/max | [ ] |  |
| T-263 Security headers | [ ] |  |
| T-264 Log/audit redaction review | [ ] |  |
| T-265 Export/PDF storage safety | [ ] |  |
| T-270 Admin analytics API | [x] | `GET /admin/analytics?days=7|30|90`: KPIs with previous-period deltas (total users/workspaces/admins, new users/workspaces/sign-ins/audit events), daily timeseries, breakdowns (users by role/status, workspaces by type, workspace roles, top audit actions), recent activity feed, demo-capacity gauge; shared service `app/services/analytics.py`. |
| T-271 Multi-format export API | [x] | `GET /admin/export?resource=users|organizations|activity|stats|analytics&format=csv|json|xlsx|pdf` with list-endpoint filters (search, role, demo/status), 30/min limit, `ADMIN_DATA_EXPORTED` audit, Content-Disposition, utf-8-sig CSV, openpyxl XLSX, ReportLab PDF; 50k row cap; smoke: 64 checks all pass. |
| T-272 Admin portal tiers | [x] | `/admin/*` router = `require_platform_admin`; superadmin-only per-endpoint: admins CRUD/list, user delete, workspace delete, demo-config PATCH + purge, superadmin password change. Platform admins: stats/analytics/export, user list/detail/create(standard only)/update/reset/revoke with `SUPERADMIN_PROTECTED` + role-grant guards. 35-check tier smoke passes. |
| T-273 Workspace enrichment + detail | [x] | `AdminOrgOut` adds `created_by_id/email/name`, `owner_email`, `project/customer/invoice/task_count` (active member count); `GET /admin/organizations/{id}` → detail with member roster + last-15 org activity. |
| T-274 Activity logs API | [x] | `GET /admin/activity` (q/action/workspace/actor/days filters, paginated, actor+workspace names joined) and `GET /admin/users/{id}/activity` (per-user trail). |
| T-275 Admin tenant scoping | [x] | `actor_org_ids()` scope (superadmin=None/unscoped; admin=active memberships). Users list/detail/activity + workspace list/detail confined to scope (404 out-of-scope); writes require shared workspace; create/provision require target org in scope; activity feed = org∈scope OR actor=self; stats member-scoped; exports row-scoped (stats/analytics resources + `GET /admin/analytics` superadmin-only). 31-check scope smoke passes, zero activity leaks. |

## Phase 3 — Frontend (T-300–T-379)

| Task | Status | Notes |
|---|---|---|
| T-300 Frontend cleanup/theme setup | [x] | Vite boilerplate removed (`App.css` deleted), Tailwind v4 `@theme` tokens, Inter font, brand/ink palette + animations in `index.css`. |
| T-301 API client | [x] | `src/lib/api.ts` axios client: CSRF ensure+retry, error normalization to `ApiError`, `silentError`; build+lint clean; browser-parity smoke passed. |
| T-302 TanStack Query provider | [x] | QueryClient in `router.tsx` (no retry on 4xx); feature hooks with toast invalidation patterns. |
| T-303 Router setup/guards | [x] | Routes public/auth/app/superadmin with `RequireAuth`/`RequireSuperadmin`/`RedirectIfAuthed` guards + 404/* fallback. |
| T-304 Auth context/hooks | [x] | useMe/useLogin/useLogout/useRegister/useForgotPassword/useResetPassword/useChangePassword/useDemoConfig hooks + guards. |
| T-305 Shared UI kit | [~] | Built: Button, Input, PasswordInput, Alert, Card, Badge, Spinner, Toast, Dialog (confirm via Dialog). Missing: Select, Skeleton, EmptyState, Pagination. |
| T-306 App layout | [~] | `AppShell` topbar + user menu + sign out done; sidebar/mobile nav deferred until domain pages (T-320+) define nav items. |
| T-307 Global UX states | [x] | ErrorBoundary, 404, 403 pages, loading spinners; demo-expired screen deferred to T-331. |
| T-310 Landing page | [ ] |  |
| T-311 Landing demo CTA wiring | [ ] |  |
| T-312 Login page | [x] | Premium split-screen login (brand panel + form), validation, error/reason alerts, forgot link; demo buttons flag-gated (visible only when `/auth/demo-config` is deployed). |
| T-313 Register/invite accept pages | [~] | Register page done (mode-aware via backend 403 messaging); invite-acceptance page pending T-245 backend. |
| T-314 Forgot/reset password pages | [x] | Forgot + reset pages wired to endpoints; backend contract smoke-verified. |
| T-320 Dashboard page | [x] | `DashboardPage` at `/dashboard` (RequireAuth): 7 metric cards (projects, open/overdue/due-soon tasks, customers, pending/overdue invoices), recharts bar charts for project/task status distributions, due-soon + overdue task lists with badges, recent activity feed with relative times, empty states; WorkspaceHome "coming soon" button replaced with a live link. `npm run build` + lint pass. |
| T-321 Customers list page | [ ] |  |
| T-322 Customer detail page | [ ] |  |
| T-323 Projects pages | [ ] |  |
| T-324 Tasks pages | [ ] |  |
| T-325 Invoices pages | [~] | `/invoices` portal page shipped (T-351): KPI cards, status chips/search, create dialog with line-item editor, detail with record-payment. PDF download pending (T-255). |
| T-326 Team page | [ ] |  |
| T-327 Activity page | [ ] |  |
| T-328 Settings pages | [ ] |  |
| T-330 Superadmin console | [x] | Overview stats / Users (search, filters, create, edit, delete, reset, revoke) / Administrators / Workspaces (search, delete) / Demo & signup (editable TTL+cap, purge) / Security (2×old+3×new password change); `npm run build` + lint pass. |
| T-331 Demo fixed countdown/expired UX | [ ] |  |
| T-332 Demo feature-flag guards | [ ] |  |
| T-333 Demo data layer (storage + provider) | [ ] |  |
| T-334 Admin analytics dashboard UI | [x] | Premium Overview: period selector (7/30/90), KPI cards with delta pills, recharts area (new users vs sign-ins), donut (users by role), bar (workspace/demo growth), top-action bars, breakdown lists, demo capacity gauge, recent activity feed, export menu (stats/analytics/activity × csv/json/xlsx/pdf). |
| T-335 Export UI | [x] | `ExportMenu` dropdown in Overview and on Users/Workspaces tabs; carries current filters (search, role, demo/status) into the same exports. |
| T-336 Admin portal completion UI | [x] | `RequirePlatformAdmin` on `/admin`; role-aware tabs (Activity logs new; Administrators/Demo superadmin-only; Security = superadmin 2×/3× flow or standard change-password for admins); Workspaces enriched columns + detail dialog (creator/owner/members/counts/activity); Manage-user dialog locks superadmin accounts for admins + per-user activity feed; `npm run build` + lint pass. |
| T-337 Admin workspace overview UI | [x] | `OrgOverviewTab` for platform admins: workspace selector (own memberships, synced with `X-Organization-Id` store/AppShell switcher), KPI cards + status bar charts + due-soon/overdue lists + recent activity from `GET /dashboard`; no-workspace empty state with create form. Create-user dialog requires picking an own workspace. Build+lint clean. |
| T-338 Live search + instant refresh | [x] | Debounced (300 ms) auto-search on Users/Workspaces/Activity (no Apply button; page resets to 1); `invalidateAdmin()` (whole `["admin"]` tree) on every admin mutation + workspace creation, so lists refresh instantly after create/update/delete; QueryClient `staleTime` 10s + refetch-on-focus. Build+lint clean. |
| T-339 Admin workspace operations + notices | [x] | Admin-scoped customers/projects/tasks/notices endpoints + portal tabs (Management/Notices); multi-workspace membership management (member-only add/remove); project/task assignment restricted to active workspace members; migrations `c4d5e6f7a8b9`, `d5e6f7a8b9c0`, `e6f7a8b9c0d1` applied; backend restarted and `/admin/organizations/{organization_id}/members` verified in OpenAPI; frontend lint/build pass. Tenant-facing T-250..T-258 remain. |
| T-345 Member workflow API | [x] | `GET/POST /tasks`, `GET/PATCH /tasks/{id}`, projects list/detail/members, `GET /members`, task+project notes; scope/status/search filters; assignee defaults to self (active-member validated); audited. 39-check smoke ALL PASS. |
| T-346 Inbox + read receipts | [x] | Personal inbox/sent boxes with unread filter + count, mark-read/mark-all; compose to workspace/project/selected users; `read_at` + partial unread index, migration `f7a8b9c0d1e2` applied. |
| T-347 Task completion notifications | [x] | Done/reopen fans out in-app notice to workspace owners/admins + project leads (actor excluded), `TASK_STATUS_NOTICE` audit on member + admin paths; `completed_at` set/cleared on transitions and exposed in admin task output. Smoke: member2 completes → notice created by member2 with admin as recipient. |
| T-348 Regular-user portal UI | [x] | `/tasks` (create/status/complete-reopen/notes), `/inbox` (tabs, unread badge/filter, compose w/ member multi-select), `/projects` (read-only progress/members/notes), Dashboard My-work tab (`/dashboard/me`), AppShell nav + unread badge, WorkspaceHome quick links; lint+build pass. |
| T-349 Admin inbox integration | [x] | Admin notices box filter (all/sent/received) with read counts + received unread/mark-read, unread badge on admin Notices tab, Management tab `completed_at` display. |
| T-350 Payments + collections API | [x] | `payments` table + migration `a1b2c3d4e5f6`; payments vs balance-validated invoices (partial ok, auto-paid at zero); collections summary per currency + recent payments; lazy overdue sync. |
| T-351 Invoices & collections UI | [x] | `/invoices` page: KPI cards, Invoices/Recent-payments tabs, status chips, create dialog (line items + customer quick-add), detail dialog with record-payment; nav tab + billing hooks. |
| T-352 Notice/letter replies | [x] | `POST /notices/{id}/reply` with `in_reply_to_id` threading; recipients-only (403), sender delivery, `NOTICE_REPLIED` audit; Reply dialogs in member inbox + admin Received box. |
| T-353 Admin task deadlines | [x] | Due-date input on admin task create/edit (clearable), overdue highlight in Management task list; backend `due_date` fields already supported. |
| T-354 Deadline visibility + project duration | [x] | Shared `DueDateText` (red ≤3d/overdue, amber ≤7d) across member tasks/detail, dashboards, admin overview/management, project cards; project total/elapsed/remaining + timeline; admin project start/deadline inputs + Extend +7d/+30d / Shorten −7d; validators accept explicit-null clears. Duration smoke + workflow regression ALL PASS. |
| T-355 Landing workspace selection + refresh | [x] | OrgOverviewTab bound to `WorkspaceContext` (org-scoped dashboard key, AppShell-synced) + Refresh button; superadmin Overview "Workspace view" scope picker (platform analytics ↔ pinned workspace dashboard). Lint + build clean. |
| T-356 Invoice project link + deposit txn IDs | [x] | `invoices.project_id` same-org (migration `c8d9e0f1a2b3`); deposit transaction ID required on payments (schema + UI); statuses `submitted`/`closed`/`incomplete` added to the PG enum + SQLAlchemy model. |
| T-357 Submission locking + admin decisions | [x] | Creator complete = locked (two-step warning UI, 422 enforcement); admin-only submitted → closed (green) / incomplete (red, resubmittable); closed/void final. |
| T-358 Status audit log + admin collections | [x] | Append-only `invoice_status_logs` with actor+note (incl. auto-paid/overdue); admin Billing tab: gross/org/project collections with drill-down, invoice detail (deposits + history), decisions with notes, scope 403s. 29-check lifecycle smoke ALL PASS. |
| T-359 Scrollable modals + pinned close | [x] | Shared `Dialog` viewport-capped flex column (pinned header × + footer, scrolling body); `.nice-scroll` thin scrollbars on dialog bodies, pickers, feeds, and table wrappers system-wide. |
| T-360 Initial status at invoice creation | [x] | Create dialog status selector (Draft/Pending/Overdue/Paid/Complete); backend accepts creator-side statuses only, normalizes pending↔overdue, Paid atomically records full payment (txn required); closed/incomplete rejected for creators. 12-check smoke ALL PASS. |
| T-361 Status-friendly sorting + transaction types | [x] | All 8 statuses filterable (member + admin chips) with sort controls (newest/oldest, due soonest/latest nulls-last, amount high/low) on both APIs; payment methods are real-world channels (cash deposit, online transfer, card, cheque, mobile wallet/UPI, other) labeled everywhere. 10-check smoke ALL PASS. |
| T-362 Superadmin void deletion + confirmations | [x] | `DELETE /admin/billing/invoices/{id}` superadmin-only + void-only (cascade + `INVOICE_DELETED` audit); shared `ConfirmDialog` guards all member/admin invoice status changes and the superadmin permanent delete. 5-check smoke ALL PASS. |
| T-363 Superadmin landing admin→workspace cascade | [x] | Overview toolbar: admin user select first (workspace select disabled until chosen, scoped to that admin's active memberships), then workspace → pinned dashboard; changing admin resets the workspace step; platform analytics remain the default. Lint + build clean. |
| T-364 Cascade in top nav (landing portal) | [x] | Admin→Workspace cascade moved to the AppShell header for superadmins on landing-portal pages (hidden on `/admin` routes); OverviewTab toolbar removed (analytics + Refresh remain). Lint + build clean. |
| T-365 Control-portal admin cascade filtering | [x] | Management + Billing tabs: Admin user → Workspace → Project cascade (superadmins; defaults All/All/All/All tasks); `admin_user_id` server scoping intersected with actor scope on projects/tasks/billing lists; task project filter. 6-check smoke ALL PASS. |
| T-366 Workspace-directory admin filter + all-admins notices | [x] | `GET /admin/organizations?admin_user_id=` (scoped, 404 unknown) + superadmin **Admin user** filter on Workspaces tab; `all_admins` notice audience (superadmin-only, active platform admins). 7-check smoke ALL PASS. |
| T-367 Kind-aware compose audiences | [x] | Member inbox compose: Notice → workspace/project audiences only; Letter → Selected people available (+ workspace/project); switching to Notice resets Selected→workspace; guidance hints. Frontend-only. |
| T-340 Form validation schemas | [ ] |  |
| T-341 Accessibility pass | [ ] |  |
| T-342 Responsive pass | [ ] |  |
| T-343 Performance pass | [ ] |  |
| T-344 UX polish | [ ] |  |

## Phase 4 — Testing, Security, Deployment, Docs (T-400–T-449)

| Task | Status | Notes |
|---|---|---|
| T-400 Test infrastructure | [ ] |  |
| T-401 Auth tests | [ ] |  |
| T-402 Session tests | [ ] |  |
| T-403 RBAC tests | [ ] |  |
| T-404 Tenant isolation tests | [ ] |  |
| T-405 Org/membership/invitation tests | [ ] |  |
| T-406 Customers/projects/tasks tests | [ ] |  |
| T-407 Invoice tests | [ ] |  |
| T-408 Dashboard/activity tests | [ ] |  |
| T-409 Privacy tests | [ ] |  |
| T-410 Demo tests | [ ] |  |
| T-411 Superadmin tests | [ ] |  |
| T-412 Rate-limit tests | [~] | Rate limiting manually smoke-verified (11th login -> 429 + Retry-After); permanent pytest coverage pending T-400. |
| T-420 CSRF/CORS/origin verification | [~] | CSRF/CORS/origin manually smoke-verified (preflight, allowed origin, evil origin, credentials); permanent pytest coverage pending T-400. |
| T-421 Secret/logging review | [ ] |  |
| T-422 Dependency/static checks | [ ] |  |
| T-423 Migration/DB integrity review | [ ] |  |
| T-424 Manual security smoke test | [ ] |  |
| T-430 Production config hardening | [ ] |  |
| T-431 Deployment setup | [ ] |  |
| T-432 Backup/restore/export retention | [ ] |  |
| T-433 CI workflow | [ ] |  |
| T-434 Release checklist verification | [ ] |  |
| T-435 Screenshots/demo script | [ ] |  |
| T-440 README implementation update | [x] | README refreshed: current status block + Quick start (real backend/frontend commands, key env vars, implemented surface); full spec below remains the target-state reference. |
| T-441 ARCHITECTURE.md | [ ] |  |
| T-442 SECURITY.md | [ ] |  |
| T-443 DATABASE.md | [ ] |  |
| T-444 API.md | [ ] |  |
| T-445 DEVELOPMENT.md | [ ] |  |
| T-446 Keep Tasks/TaskStatus current | [~] | Ongoing duty — trackers reconciled (IDs + statuses aligned) through T-367 in this pass. |

## Completed tasks (detail)

- [x] **T-100** — Repo structure confirmed; screenshots dir added; ignore rules hardened.
- [x] **T-101** — Backend/frontend `.env.example` files added.
- [x] **T-102** — Secret exposure mitigated in-repo (`privateNotes.txt` sanitized, ignores hardened); external DB credential rotation still required.
- [x] **T-103** — Backend config module added (`pydantic-settings`).
- [x] **T-104** — Frontend typed env config added.
- [x] **T-105** — Backend dependencies installed and pinned.
- [x] **T-106** — Frontend deps/config updated (Tailwind/Recharts) and build verified.
- [x] **T-446 (initial)** — Created `docs/Tasks.md` and `docs/TaskStatus.md` task system.
- [x] **T-110 – T-111** — DB connection layer finalized (UTC per connection); Alembic initialized and wired to app metadata/settings.
- [x] **T-112 – T-123** — All 12 models implemented (`backend/app/models/`) with enums, CHECK invariants, cascade/SET-NULL FKs, and audit append-only design.
- [x] **T-124 – T-125** — Composite same-org FKs + 40 indexes; cross-tenant insert smoke test rejected as expected.
- [x] **T-126** — Initial migration `13632c8a417e` applied; upgrade→downgrade→upgrade verified; `alembic check` clean.
- [x] **T-127** — Idempotent `seed-superadmin` CLI + `app/core/security.py` (Argon2id hash/verify).
- [x] **Planning baseline** — Master workflow documentation established (`MASTER_WORKFLOW.md`).
- [x] **Planning baseline** — Demo account/removal playbook established (`DEMO_ACCOUNTS.md`).
- [x] **Planning baseline** — README linked to planning docs.

- [x] **T-200 – T-210** — Backend plumbing: v1 router/CORS/logging wiring, error envelope + handlers, Pydantic schemas, security utilities, session service, auth deps, RBAC helpers, audit service, rate limiting, CSRF (all smoke-verified).
- [x] **T-211 – T-218** — Auth endpoints (register/login/logout/me/sessions list+revoke/forgot/reset/change) implemented and smoke-verified end-to-end against uvicorn + dev DB.
- [x] **T-220 – T-227** — Superadmin API (`/api/v1/admin`): admins CRUD, activate/deactivate, reset-password, stats, demo-config (now writable), provision-user; 403 guard verified.
- [x] **T-228, T-229, T-238, T-239** — Superadmin control plane: full user directory (any role, demos included) with create/update/delete/reset/revoke and self/last-superadmin guards; workspace directory with cascade delete; runtime demo TTL/cap persisted in `platform_settings` (`b2c3d4e5f6a7`) with live re-timing and purge; superadmin password change (2×old/3×new). 22-check admin smoke all pass; dev DB left clean (demo override cleared, temp users removed).
- [x] **T-230 – T-237** — Demo system (flagged, removable): demo module (schemas/service/router), gated `POST /auth/demo`, public `GET /auth/demo-config`, client-side fixtures, three-layer expiry (lazy auth check + 10-min sweeper + `purge-demo` CLI), audit events. Verified by 31-check Server A smoke, Server B slot-cap smoke (503 `DEMO_SLOTS_FULL` + `Retry-After`), and Server C flag-off smoke (demo routes 404, zero demo routes in OpenAPI); dev DB left clean.
- [x] **T-206/T-240–T-242** — Org plumbing: `get_active_org` (header+membership, superadmin bypass, first-membership fallback), `POST/GET /organizations` (platform admin/superadmin create; creator owner), `GET /organizations/current`, members list/add (owner/admin-gated, audited). Frontend `X-Organization-Id` store synced from `/auth/me` + AppShell switcher + create/picker flows; dashboard no longer 403s for members or superadmins. 21-check role smoke passes; smoke data cleaned.
- [x] **T-272–T-274/T-336** — Admin portal completion: two-tier access (platform admins operate; superadmins own destructive/sensitive actions), enriched workspace directory (creator/owner/counts) + detail (members, activity), platform + per-user audit feeds, role-aware portal UI (Activity tab, locked superadmin accounts, tiered actions). 35-check tier smoke passes; smoke data cleaned.
- [x] **T-275/T-337** — Admin tenant scoping: platform admins confined to their own active workspaces across users/workspaces/activity/stats/exports (404/403 outside scope, zero-leak activity feed); graphical per-workspace overview for admins with selector + create-user workspace picker. 31-check scope smoke passes; smoke data cleaned.
- [x] **T-338** — Live search (debounced auto-search on Users/Workspaces/Activity) + instant refresh: all admin mutations invalidate the `["admin"]` query tree (incl. workspace creation hitting the admin orgs list), QueryClient staleTime 10s + refetch-on-focus. Lists update immediately after create/update/delete; build+lint clean.
- [x] **T-300 – T-304** — Frontend foundation: cleanup/theme, API client (CSRF + error normalization), Query provider, router/guards, auth hooks.
- [x] **T-307, T-312, T-314, T-330** — Global UX states, premium login page (demo buttons flag-gated), forgot/reset pages, superadmin console (overview/users/admins/workspaces/demo/security tabs).
- [~] **T-305, T-306, T-313, T-412, T-420** — Partial: UI kit subset (no Select/Skeleton/EmptyState/Pagination); app layout topbar-only; register done but invite page awaits T-245; rate-limit/CSRF verified manually, permanent tests await T-400.

## Next recommended tasks (in order)

1. **T-102 (external)** Rotate the previously exposed Aiven DB credential in Aiven and update local `backend/.env`.
2. **User action:** superadmin credentials are configured in `backend/.env` (`SUPERADMIN_*`, gitignored) and seeded; password was rotated on request (sessions revoked). Start backend (`uvicorn app.main:app`) + frontend (`npm run dev`) for a manual pass. `python -m app.cli seed-superadmin` remains the idempotent re-seed.
3. **T-243–T-246** Membership role changes + invitations (invite-accept backend for T-313).
4. **T-250–T-258** Domain APIs (customers/projects/tasks/dashboard/invoices/activity/privacy), then **T-320+** frontend pages and **T-400+** permanent test suite.

