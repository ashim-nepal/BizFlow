# Local development notes

- Never store real credentials in tracked files. Use `backend/.env` (gitignored).
- `privateNotes.txt` is ignored by git and should not contain secrets.
- If a database credential was ever shared or committed, rotate it immediately in Aiven.

## Backend env
Copy `backend/.env.example` to `backend/.env` and set local values.

## Frontend env
Copy `frontend/.env.example` to `frontend/.env` and set `VITE_API_URL`.

## Backend commands (Windows / PowerShell)

``` powershell
# from backend/ — use the venv interpreter (system Python lacks pydantic-settings)
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m alembic check
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
.\.venv\Scripts\python.exe -m app.cli seed-superadmin
.\.venv\Scripts\python.exe -m app.cli purge-demo
```

## Frontend commands

``` powershell
# from frontend/
npm run dev
npm run lint
npm run build
```

## Admin portal (two tiers: platform admin + superadmin)

Router-level access is `require_platform_admin` (superadmin or admin);
sensitive actions additionally require superadmin per-endpoint. Platform
admins can never modify superadmin accounts (`SUPERADMIN_PROTECTED`) or
grant admin/superadmin roles (`INSUFFICIENT_ROLE`), and — tenant rule
(T-275) — operate **only inside their own active workspaces**
(`actor_org_ids`): user/workspace reads outside scope 404, writes require
a shared workspace, create/provision must target an own workspace, the
activity feed covers own-workspace events plus the admin's own actions,
stats/export rows are scoped likewise. Platform-wide analytics
(`GET /api/v1/admin/analytics`) and `stats`/`analytics` exports are
superadmin-only; admins use the org dashboard (`GET /api/v1/dashboard`)
for the workspace they select in the portal Overview tab.

- Users: `GET/POST /api/v1/admin/users`, `GET/PATCH /api/v1/admin/users/{id}`,
  `POST /api/v1/admin/users/{id}/reset-password`,
  `POST /api/v1/admin/users/{id}/revoke-sessions` - full directory including
  admins, superadmins and demo accounts. Platform admins create standard
  users only and cannot touch superadmin accounts; self-delete/deactivate/
  role-change and demoting/deleting the last active superadmin are rejected.
  `DELETE /api/v1/admin/users/{id}` is superadmin-only.
- User logs: `GET /api/v1/admin/users/{id}/activity?days=30&action=&page=&page_size=`
  - one account's audit trail (actor, action, workspace, target, metadata).
- Workspaces: `GET /api/v1/admin/organizations` (rows enriched with
  `created_by_id/email/name`, `owner_email`, active `member_count`, and
  project/customer/invoice/task counts),
  `GET /api/v1/admin/organizations/{id}` (detail: member roster + last-15
  org activity), `DELETE /api/v1/admin/organizations/{id}` (superadmin-only;
  cascades tenant data in FK order).
- Activity feed: `GET /api/v1/admin/activity?q=&action=&organization_id=&actor_user_id=&days=30&page=&page_size=`
  - platform-wide audit log (actor/workspace names joined), newest first.
- Admins: `GET/POST /api/v1/admin/admins`, `PATCH /api/v1/admin/admins/{id}`,
  `POST /api/v1/admin/admins/{id}/reset-password` (all superadmin-only).
- Demo runtime: `GET /api/v1/admin/demo-config` (platform admins may read),
  `PATCH /api/v1/admin/demo-config` + `POST /api/v1/admin/demo/purge`
  (superadmin-only). TTL and concurrency overrides are stored in
  `platform_settings` (key `demo`); env values remain boot defaults.
- Password change: `POST /api/v1/admin/account/password` (superadmin-only) -
  current password twice, new password three times; revokes all sessions
  and issues a fresh cookie to the calling device. Platform admins use the
  standard `POST /api/v1/auth/password/change` flow instead.
- Analytics: `GET /api/v1/admin/analytics?days=7|30|90` — KPIs with
  previous-period deltas, daily timeseries, breakdowns (users by
  role/status, workspaces by type, workspace roles, top audit actions),
  recent activity feed, demo-capacity gauge.
- Export: `GET /api/v1/admin/export?resource=users|organizations|activity|stats|analytics&format=csv|json|xlsx|pdf` —
  filters mirror the list endpoints (search, role, demo/status, days,
  action); rate-limited (30/min), audited (`ADMIN_DATA_EXPORTED`), returned
  as a file (utf-8-sig CSV, openpyxl XLSX, ReportLab PDF; 50k row cap).
- Org dashboard: `GET /api/v1/dashboard` — workspace summary for the active
  organization (`X-Organization-Id` header, membership-verified): project and
  customer totals, open/overdue/due-soon (7-day) tasks, pending + overdue
  invoice counts, project/task status distributions, due-soon and overdue task
  lists, and the recent org audit activity feed (latest 15).
- Organizations: `POST /api/v1/organizations` (platform admin/superadmin
  only; creator becomes owner), `GET /api/v1/organizations` (my workspaces),
  `GET /api/v1/organizations/current`, `GET /api/v1/organizations/current/members`,
  `POST /api/v1/organizations/current/members` (owner/admin or superadmin
  includes an existing user). Org resolution (`get_active_org`): header +
  active membership → superadmin bypass by header → first-membership
  fallback → 403 `ORG_REQUIRED`. The frontend stores the selection
  (`bizflow:orgId`), syncs it from `GET /auth/me`, and sends
  `X-Organization-Id` on every API call; superadmins get a workspace
  picker on the dashboard when they have no membership.

## Database note

Migration `b2c3d4e5f6a7` adds `platform_settings`. To reset runtime demo tuning
back to the environment defaults, delete the `demo` row (or run the console with
values equal to the env defaults). Always run `alembic upgrade head` after
pulling.
