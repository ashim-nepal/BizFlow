# BizFlow — Task Status

> Progress tracker for [`Tasks.md`](Tasks.md). Update this file whenever a task
> starts or completes.

## Snapshot

- **Last updated:** 2026-12-11
- **Overall status:** Foundation setup in progress (1.1 complete)
- **Completed:** 8 / 143 tasks (+ 3 planning baseline docs)
- **In progress:** 2
- **Remaining:** 133
- **Blocked:** 0

## Status legend

- `[x]` Complete (implemented + verified)
- `[~]` In progress
- `[ ]` Not started
- `[!]` Blocked (note blocker)

## Current evidence (already present in repo)

- FastAPI app scaffold with `/`, `/health`, `/health/db` (`backend/app/main.py`).
- SQLAlchemy engine/session scaffold (`backend/app/core/database.py`).
- React + Vite + TypeScript frontend scaffold (`frontend/src/App.tsx` connects to health endpoint).
- Master planning docs created: `README.md`, `docs/MASTER_WORKFLOW.md`, `docs/DEMO_ACCOUNTS.md`, `docs/Tasks.md`.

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
| T-110 DB connection layer | [~] | Now config-driven and auto-detects local CA cert; still needs full T-110 hardening pass. |
| T-111 Alembic init/config | [ ] |  |
| T-112 users model/migration | [ ] |  |
| T-113 organizations model/migration | [ ] |  |
| T-114 memberships model/migration | [ ] |  |
| T-115 sessions model/migration | [ ] |  |
| T-116 invitations model/migration | [ ] |  |
| T-117 customers model/migration | [ ] |  |
| T-118 projects model/migration | [ ] |  |
| T-119 tasks model/migration | [ ] |  |
| T-120 invoices model/migration | [ ] |  |
| T-121 invoice_items model/migration | [ ] |  |
| T-122 audit_logs model/migration | [ ] |  |
| T-123 export_jobs model/migration | [ ] |  |
| T-124 tenant-safety constraints | [ ] |  |
| T-125 indexes | [ ] |  |
| T-126 initial migration applied | [ ] |  |
| T-127 seed-superadmin CLI | [ ] |  |

## Phase 2 — Backend Core, Auth, RBAC, and Platform (T-200–T-279)

| Task | Status | Notes |
|---|---|---|
| T-200 App wiring v1/CORS/logging | [~] | Basic FastAPI app + CORS exists; no v1 routers/handlers/request logging. |
| T-201 Error schema/handlers | [ ] |  |
| T-202 Pydantic base schemas | [ ] |  |
| T-203 Security utilities | [ ] |  |
| T-204 Session service | [ ] |  |
| T-205 Auth dependencies | [ ] |  |
| T-206 Org context dependency | [ ] |  |
| T-207 RBAC dependencies | [ ] |  |
| T-208 Audit service | [ ] |  |
| T-209 Rate limiting | [ ] |  |
| T-210 CSRF protection | [ ] |  |
| T-211 Register endpoint | [ ] |  |
| T-212 Login endpoint | [ ] |  |
| T-213 Logout endpoint | [ ] |  |
| T-214 /auth/me | [ ] |  |
| T-215 Session list/revoke | [ ] |  |
| T-216 Password recovery request | [ ] |  |
| T-217 Password reset confirm | [ ] |  |
| T-218 Password change | [ ] |  |
| T-220 Superadmin guard/router | [ ] |  |
| T-221 Create admin | [ ] |  |
| T-222 List admins | [ ] |  |
| T-223 Activate/deactivate admin | [ ] |  |
| T-224 Admin reset password | [ ] |  |
| T-225 Admin stats | [ ] |  |
| T-226 Demo config endpoint | [ ] |  |
| T-227 Provision permanent user flow | [ ] |  |
| T-230 Demo module scaffold | [ ] |  |
| T-231 /auth/demo endpoint | [ ] |  |
| T-232 Demo seed data | [ ] |  |
| T-233 Lazy demo expiry | [ ] |  |
| T-234 Demo sweeper/purge | [ ] |  |
| T-235 CLI/cron purge trigger | [ ] |  |
| T-236 Demo audit events | [ ] |  |
| T-240 Create organization | [ ] |  |
| T-241 Current org/switching | [ ] |  |
| T-242 List members | [ ] |  |
| T-243 Role update/final-owner protection | [ ] |  |
| T-244 Create invitation | [ ] |  |
| T-245 Accept invitation | [ ] |  |
| T-246 Invitation list/revoke/resend | [ ] |  |
| T-250 Customers API | [ ] |  |
| T-251 Projects API | [ ] |  |
| T-252 Tasks API | [ ] |  |
| T-253 Dashboard summary API | [ ] |  |
| T-254 Invoices API | [ ] |  |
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

## Phase 3 — Frontend (T-300–T-379)

| Task | Status | Notes |
|---|---|---|
| T-300 Frontend cleanup/theme setup | [~] | Vite scaffold present; boilerplate still in place. |
| T-301 API client | [ ] |  |
| T-302 TanStack Query provider | [ ] |  |
| T-303 Router setup/guards | [ ] |  |
| T-304 Auth context/hooks | [ ] |  |
| T-305 Shared UI kit | [ ] |  |
| T-306 App layout | [ ] |  |
| T-307 Global UX states | [ ] |  |
| T-310 Landing page | [ ] |  |
| T-311 Landing demo CTA wiring | [ ] |  |
| T-312 Login page | [ ] |  |
| T-313 Register/invite accept pages | [ ] |  |
| T-314 Forgot/reset password pages | [ ] |  |
| T-320 Dashboard page | [ ] |  |
| T-321 Customers list page | [ ] |  |
| T-322 Customer detail page | [ ] |  |
| T-323 Projects pages | [ ] |  |
| T-324 Tasks pages | [ ] |  |
| T-325 Invoices pages | [ ] |  |
| T-326 Team page | [ ] |  |
| T-327 Activity page | [ ] |  |
| T-328 Settings pages | [ ] |  |
| T-330 Superadmin console | [ ] |  |
| T-331 Demo countdown/expired UX | [ ] |  |
| T-332 Demo feature-flag guards | [ ] |  |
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
| T-412 Rate-limit tests | [ ] |  |
| T-420 CSRF/CORS/origin verification | [ ] |  |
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
| T-440 README implementation update | [~] | README exists/planned; needs actual commands/endpoints as built. |
| T-441 ARCHITECTURE.md | [ ] |  |
| T-442 SECURITY.md | [ ] |  |
| T-443 DATABASE.md | [ ] |  |
| T-444 API.md | [ ] |  |
| T-445 DEVELOPMENT.md | [ ] |  |
| T-446 Keep Tasks/TaskStatus current | [x] | This tracker created. |

## Completed tasks (detail)

- [x] **T-100** — Repo structure confirmed; screenshots dir added; ignore rules hardened.
- [x] **T-101** — Backend/frontend `.env.example` files added.
- [x] **T-102** — Secret exposure mitigated in-repo (`privateNotes.txt` sanitized, ignores hardened); external DB credential rotation still required.
- [x] **T-103** — Backend config module added (`pydantic-settings`).
- [x] **T-104** — Frontend typed env config added.
- [x] **T-105** — Backend dependencies installed and pinned.
- [x] **T-106** — Frontend deps/config updated (Tailwind/Recharts) and build verified.
- [x] **T-446 (initial)** — Created `docs/Tasks.md` and `docs/TaskStatus.md` task system.
- [x] **Planning baseline** — Master workflow documentation established (`MASTER_WORKFLOW.md`).
- [x] **Planning baseline** — Demo account/removal playbook established (`DEMO_ACCOUNTS.md`).
- [x] **Planning baseline** — README linked to planning docs.

## Next recommended tasks (in order)

1. **T-102 (external)** Rotate the previously exposed Aiven DB credential in Aiven and update local `backend/.env`.
2. **T-110/T-111** Finalize DB layer and initialize Alembic.
3. **T-112–T-116** Core identity/org/membership/session/invitation models + migrations.
4. **T-203–T-214** Auth foundation (hashing, sessions, login/register/me).
5. **T-230–T-236** Demo system (flagged, removable) after auth/org basics.

