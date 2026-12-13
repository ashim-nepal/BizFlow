# BizFlow — Demo Account System (Ephemeral Accounts) & Removal Playbook

> **Scope:** the "casual sign-in" demo experience — accounts that live for
> **1 hour** and are then permanently deleted — plus the **superadmin → admin →
> user** permanent provisioning chain it coexists with.
> **Design goal:** fully functional for the public hosted demo, and
> **trivially removable** for a sold/white-label deployment.
> **Parent document:** [`MASTER_WORKFLOW.md`](MASTER_WORKFLOW.md) §3, §8.

------------------------------------------------------------------------

## 1. What this system does

``` text
DEMO_MODE_ENABLED=true
  Public visitor clicks "Start free demo"
        → chooses Demo Admin or Demo User
        → account + sandbox workspace created instantly
        → full product experience for 60 minutes
        → account and ALL its data deleted (server-enforced)

DEMO_MODE_ENABLED=false  (sold deployment)
  No demo buttons, no demo endpoints, no TTL logic ever runs.
  Permanent accounts exist only via superadmin → admin → user chain
  (or open/invite-only signup per SELF_SIGNUP_MODE).
```

------------------------------------------------------------------------

## 2. Configuration

``` env
# backend/.env
DEMO_MODE_ENABLED=true            # master switch (source of truth)
DEMO_ACCOUNT_TTL_MINUTES=60       # 1 hour
DEMO_MAX_PER_IP_PER_HOUR=5        # creation rate limit
SELF_SIGNUP_MODE=invite_only      # invite_only | open | closed (used when demo OFF)
SUPERADMIN_EMAIL=admin@bizflow.app
SUPERADMIN_PASSWORD=...           # set once at deploy; never committed
```

Frontend mirror:

``` env
# frontend/.env
VITE_DEMO_MODE=true               # hides/shows demo CTAs (UX only; backend is authority)
```

Runtime toggle (stretch): superadmin can flip demo mode in `/admin`; the env
value remains the boot default. Backend reads a cached setting and re-validates
demo sessions against it (turning demo OFF immediately blocks new demo
sign-ins; existing demos still expire naturally).

------------------------------------------------------------------------

## 3. Data model

``` text
users
  is_demo        BOOLEAN  NOT NULL DEFAULT FALSE
  demo_type      TEXT     NULL  -- 'demo_user' | 'demo_admin'
  expires_at     TIMESTAMPTZ NULL  -- set only for demo accounts
  platform_role  TEXT NOT NULL DEFAULT 'user'  -- 'superadmin'|'admin'|'user'
                                     -- demo accounts are ALWAYS 'user'

organizations
  is_demo        BOOLEAN  NOT NULL DEFAULT FALSE

-- index for sweeper
CREATE INDEX idx_users_demo_expiry ON users (expires_at) WHERE is_demo = TRUE;
```

**Invariant:** `is_demo = TRUE ⟺ expires_at IS NOT NULL`.
**Never** set `platform_role` to `admin`/`superadmin` on a demo account.

------------------------------------------------------------------------

## 4. The two demo flavors

| | Demo Admin | Demo User |
|---|---|---|
| Button label | **Try as Demo Admin** | **Try as Demo User** |
| `demo_type` | `demo_admin` | `demo_user` |
| Org role | **Owner** of a fresh demo org | **Member** of that same fresh demo org* |
| Seeded data | Rich: ~5 customers, 3 projects, 8 tasks, 2 invoices | Sees the org the admin's seed data populates |
| Purpose | Experience full owner powers (team, settings, invoices, export) | Experience day-to-day member journey |

\* **Decision (Q1 in master doc):** each demo *session-pair* gets one fresh
org. Simplest implementation: **`Try as Demo Admin` creates org + seed data +
admin owner; `Try as Demo User` creates a fresh org with lighter seed data and
the user as sole member-owner** — avoids cross-demo coupling and makes purge a
single cascade. If you later want user demos to join an admin's org, that is a
post-MVP option; the purge design does not change.

Both flavors: no email verification, no password (session-only; password set
to a random unusable hash), flagged `is_demo=TRUE`.

------------------------------------------------------------------------

## 5. Backend design

### 5.1 Module isolation (key to removability)

``` text
backend/app/
├── modules/demo/            # ← EVERYTHING demo lives here
│   ├── router.py            # POST /api/v1/auth/demo
│   ├── service.py           # create_demo_session(), purge_expired()
│   ├── seeding.py           # sandbox sample data
│   └── schemas.py
├── api/v1/auth.py           # one flag-guarded include of demo router
├── core/config.py           # DEMO_* settings (harmless if unused)
└── cli.py                   # purge-demo CLI (optional)
```

Demo code is imported only behind `if settings.DEMO_MODE_ENABLED:` — when the
flag is off, routes are not registered at all.

### 5.2 Endpoint

``` http
POST /api/v1/auth/demo
Content-Type: application/json

{ "type": "demo_admin" | "demo_user" }

201 → sets session cookie, returns { user, organization, expires_at }
404 → demo mode disabled
429 → IP rate limit exceeded
```

Steps inside:

1. Guard: flag ON, rate limit per IP.
2. Create user: `is_demo=True`, `demo_type`, `expires_at=now+TTL`,
   `platform_role='user'`, random password hash.
3. Create org `is_demo=True`, name `Demo Workspace – <short-id>`.
4. Membership with role `owner`.
5. Seed sample records (customers/projects/tasks/invoices) — org-scoped.
6. Issue session (same session service as normal login).
7. Audit `DEMO_ACCOUNT_CREATED` (metadata: type, ip — no other PII).

### 5.3 Expiry enforcement (three layers)

| Layer | Mechanism | Latency to effect |
|---|---|---|
| 1. Lazy check | Auth dependency: if `is_demo and expires_at < now` → revoke sessions, purge, raise `401 DEMO_EXPIRED` | ≤ 1 request |
| 2. Background sweeper | asyncio task in FastAPI lifespan, every 5 min: `purge_expired()` | ≤ 5 min |
| 3. CLI/cron fallback | `python -m app.cli purge-demo` for hosts without long-lived workers | manual |

`purge_expired()` (single shared service):

``` text
for each expired demo user:
  delete sessions → memberships → org-owned records (invoices, invoice_items,
  tasks, projects, customers, invitations, audit_logs of that org) →
  delete org(s) → delete user
  audit DEMO_ACCOUNT_PURGED (user id, counts)
```

Demo purge = hard delete (synthetic data). Reuse this service for
`POST /privacy/deletion` when `is_demo=True` — one deletion code path.

### 5.4 Interaction with normal auth

- `/auth/login` unchanged for permanent accounts.
- `/auth/me` returns `is_demo`, `demo_type`, `expires_at` so the frontend can
  render the countdown banner.
- Demo mode OFF: `/auth/demo` not registered → 404; normal login unaffected.

------------------------------------------------------------------------

## 6. Frontend design

``` text
frontend/src/
├── features/demo/
│   ├── DemoCountdownBanner.tsx   # sticky top bar "Demo expires in 47:12"
│   ├── DemoExpiredScreen.tsx     # friendly end-of-demo page + restart CTA
│   └── useDemoSession.ts         # parses expires_at, ticking timer
└── marketing/                    # landing CTAs call the same hook
```

Behavior:

- Banner visible only when `me.is_demo`; ticks locally; on `401 DEMO_EXPIRED`
  any API call → clear query cache → redirect `/login?reason=demo_expired` →
  `DemoExpiredScreen` → "Start a new demo" button.
- Demo buttons rendered only if `VITE_DEMO_MODE` **and** server confirms
  (`GET /api/v1/auth/demo-config` public-lite endpoint or simply try-and-404).
- Register form hidden while demo mode ON (visitors demo instead);
  shown per `SELF_SIGNUP_MODE` when OFF.

------------------------------------------------------------------------

## 7. Security requirements

- [ ] Demo creation rate-limited per IP (429).
- [ ] Demo accounts can never hold `platform_role != 'user'`.
- [ ] Demo org data invisible to all other tenants (standard org scoping).
- [ ] Sweeper and lazy check covered by frozen-clock tests.
- [ ] No secrets in demo seed data; no real customer PII ever.
- [ ] Audit events for create/purge; no raw tokens logged.
- [ ] Turning flag OFF blocks new demo sign-ins immediately.

------------------------------------------------------------------------

## 8. Tests (minimum)

``` text
backend/tests/
├── test_demo_mode.py        # create, flavors, seeding, flag-off 404, rate limit
├── test_demo_expiry.py      # lazy 401, sweeper purge cascade, sessions dead
└── test_demo_isolation.py   # demo ↔ real tenant isolation, no platform role grant
```

------------------------------------------------------------------------

## 9. Removal playbook (selling / white-labeling the app)

> Effort target: **under 1 hour**, no schema migration required (nullable
> demo columns may remain or be dropped with one Alembic revision).

### R1 — Kill the flag (30 seconds, minimum viable removal)

``` env
DEMO_MODE_ENABLED=false
VITE_DEMO_MODE=false
```

Result: no demo routes registered, no demo CTAs, TTL logic unreachable.
**This alone is a complete functional removal.**

### R2 — Delete the code (clean removal)

1. Delete `backend/app/modules/demo/` (whole folder).
2. Remove the flag-guarded include in `api/v1/auth.py` (one import + one
   `app.include_router` line).
3. Remove demo entries from audit event constants (optional).
4. Delete `frontend/src/features/demo/`.
5. Remove demo buttons from `marketing/LandingPage` sections and `/login`
   (grep `demo` — every hit should be gone or intentional).
6. Remove `DEMO_*` vars from `.env.example` and `VITE_DEMO_MODE` from
   frontend env example.
7. Delete `tests/test_demo_*.py`.
8. (Optional) Alembic revision dropping `is_demo`, `demo_type`,
   `expires_at`, `organizations.is_demo` and the partial index.

### R3 — Remove the marketing site (optional, if sold as internal tool)

1. Delete `frontend/src/marketing/`.
2. Remove the `/` landing route; add redirect `/` → `/login`.
3. Remove `VITE_*` marketing flags if any.

### R4 — Verify

- [ ] `grep -ri demo frontend/src backend/app --exclude-dir=node_modules`
      returns nothing (or only unrelated words).
- [ ] App boots, `/login` works, superadmin chain works.
- [ ] Test suite passes with demo tests removed.
- [ ] Lighthouse/manual QA on login page.

### What is NOT removed when demo is removed

- Superadmin console (`/admin`) — platform administration stays.
- Provisioning chain (permanent accounts) — this is the permanent identity
  model of the product.
- Everything else (CRM, projects, tasks, invoices, privacy).

------------------------------------------------------------------------

## 10. Relationship to permanent accounts

| | Demo account | Permanent account |
|---|---|---|
| Created by | Public click (self-service) | superadmin / admin provisioning (or open signup if enabled) |
| Lifetime | 1 hour, hard-deleted | Until deleted by owner request |
| Platform role | always `user` | `user`, `admin`, or `superadmin` |
| Data | Synthetic seed, purged | Retained per privacy policy |
| Survives flag OFF | No (blocked + swept) | Yes |

------------------------------------------------------------------------

**Demo is a switch, not a foundation. Flip it off, delete two folders, ship.**
