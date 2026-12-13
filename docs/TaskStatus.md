# BizFlow — Task Status

> Progress tracker for [`Tasks.md`](Tasks.md). Update this file whenever a task
> starts or completes.

## Snapshot

- **Last updated:** 2026-12-13
- **Overall status:** Phase 1 complete except optional T-107 (Docker); database layer applied to dev DB
- **Completed:** 26 / 145 tasks (+ 3 planning baseline docs)
- **In progress:** 3
- **Remaining:** 116
- **Blocked:** 0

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
| T-232 Demo fixtures (frontend) | [ ] |  |
| T-233 Lazy demo expiry | [ ] |  |
| T-234 Demo sweeper/purge | [ ] |  |
| T-235 CLI/cron purge trigger | [ ] |  |
| T-236 Demo audit events | [ ] |  |
| T-237 Public demo-config endpoint | [ ] |  |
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
| T-331 Demo fixed countdown/expired UX | [ ] |  |
| T-332 Demo feature-flag guards | [ ] |  |
| T-333 Demo data layer (storage + provider) | [ ] |  |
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
- [x] **T-110 – T-111** — DB connection layer finalized (UTC per connection); Alembic initialized and wired to app metadata/settings.
- [x] **T-112 – T-123** — All 12 models implemented (`backend/app/models/`) with enums, CHECK invariants, cascade/SET-NULL FKs, and audit append-only design.
- [x] **T-124 – T-125** — Composite same-org FKs + 40 indexes; cross-tenant insert smoke test rejected as expected.
- [x] **T-126** — Initial migration `13632c8a417e` applied; upgrade→downgrade→upgrade verified; `alembic check` clean.
- [x] **T-127** — Idempotent `seed-superadmin` CLI + `app/core/security.py` (Argon2id hash/verify).
- [x] **Planning baseline** — Master workflow documentation established (`MASTER_WORKFLOW.md`).
- [x] **Planning baseline** — Demo account/removal playbook established (`DEMO_ACCOUNTS.md`).
- [x] **Planning baseline** — README linked to planning docs.

## Next recommended tasks (in order)

1. **T-102 (external)** Rotate the previously exposed Aiven DB credential in Aiven and update local `backend/.env`.
2. **T-200–T-210** Backend plumbing: v1 router wiring, error schemas, Pydantic bases, session service, auth dependencies, audit helper, rate limiting, CSRF.
3. **T-211–T-218** Authentication endpoints (register/login/logout/me/sessions/password flows).
4. **T-220–T-227** Superadmin console API + provisioning chain.
5. **T-230–T-237** Demo system (flagged, removable) after auth/org basics.

