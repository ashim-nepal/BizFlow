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

## Superadmin control plane (all routes require a superadmin session)

- Users: `GET/POST /api/v1/admin/users`, `GET/PATCH/DELETE /api/v1/admin/users/{id}`,
  `POST /api/v1/admin/users/{id}/reset-password`,
  `POST /api/v1/admin/users/{id}/revoke-sessions` — full directory including
  admins, superadmins and demo accounts. Self-delete/deactivate/role-change and
  demoting/deleting the last active superadmin are rejected.
- Workspaces: `GET /api/v1/admin/organizations`,
  `DELETE /api/v1/admin/organizations/{id}` — destructive delete cascades
  tenant data in FK order.
- Demo runtime: `GET/PATCH /api/v1/admin/demo-config`,
  `POST /api/v1/admin/demo/purge`. TTL and concurrency overrides are stored in
  `platform_settings` (key `demo`); env values remain boot defaults.
- Password change: `POST /api/v1/admin/account/password` — current password
  twice, new password three times; revokes all sessions and issues a fresh
  cookie to the calling device.

## Database note

Migration `b2c3d4e5f6a7` adds `platform_settings`. To reset runtime demo tuning
back to the environment defaults, delete the `demo` row (or run the console with
values equal to the env defaults). Always run `alembic upgrade head` after
pulling.
