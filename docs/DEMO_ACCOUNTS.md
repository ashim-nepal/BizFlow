# BizFlow — Demo Account System (Ephemeral Accounts) & Removal Playbook

> **Scope:** the "casual sign-in" demo experience — accounts that live for
> **30–120 minutes** (superadmin-configurable, default **40**), are capped at
> a superadmin-configurable number of concurrent demos (default **50**), and
> are then permanently deleted — plus the **superadmin → admin → user**
> permanent provisioning chain it coexists with.
> **Design goal:** a lightweight **showcase** — fully functional for the
> public hosted demo with **near-zero server/database load** — and
> **trivially removable** for a sold/white-label deployment.
> **Parent document:** [`MASTER_WORKFLOW.md`](MASTER_WORKFLOW.md) §3, §8.

------------------------------------------------------------------------

## 1. What this system does

``` text
DEMO_MODE_ENABLED=true
  Public visitor clicks "Start free demo"
        → chooses Demo Admin or Demo User
        → if a slot is free (under the effective active-demo cap):
            account + sandbox workspace created instantly (≈4 DB rows)
            → full product showcase for the effective TTL (default 40 min,
              superadmin-tunable 30–120 min)
            → showcase data lives ONLY in the browser (localStorage/IndexedDB)
            → account deleted server-side (sweeper/lazy check)
            → browser showcase data cleared locally
        → if all slots taken (default 50, superadmin-tunable):
            503 DEMO_SLOTS_FULL — visitor waits until a slot frees
            (a slot frees the moment any demo passes its expiry)

DEMO_MODE_ENABLED=false  (sold deployment)
  No demo buttons, no demo endpoints, no TTL logic ever runs.
  Permanent accounts exist only via superadmin → admin → user chain
  (or open/invite-only signup per SELF_SIGNUP_MODE).
```

**Three hard rules:**

1. **Configurable lifetime** (30–120 min, default 40) — server-enforced;
   the browser countdown is cosmetic.
2. **Configurable concurrency cap** (default 50) — never more than the cap of
   live demo accounts at once; expired demos free their slot automatically.
3. **Zero showcase rows in the database** — seed data and anything the
   visitor creates (texts, files, notes) stay in browser storage and are
   wiped with the demo.

------------------------------------------------------------------------

## 2. Configuration

``` env
# backend/.env
DEMO_MODE_ENABLED=true            # master switch (boot-time; needs restart)
DEMO_ACCOUNT_TTL_MINUTES=40       # boot default TTL (runtime-tunable 30–120)
DEMO_MAX_ACTIVE=50                # boot default concurrency cap (runtime-tunable)
DEMO_MAX_PER_IP_PER_HOUR=5        # creation rate limit (per IP; boot-time)
SELF_SIGNUP_MODE=invite_only      # invite_only | open | closed (used when demo OFF)
SUPERADMIN_EMAIL=admin@bizflow.app
SUPERADMIN_PASSWORD=...           # set once at deploy; never committed
```

Frontend mirror:

``` env
# frontend/.env
VITE_DEMO_MODE=true               # hides/shows demo CTAs (UX only; backend is authority)
```

Runtime overrides: the env values above are boot defaults. A superadmin can
change the **TTL** and **concurrency cap** from the console at runtime; the
override is stored as JSON in the `platform_settings` table (`key = "demo"`)
and wins over the environment. The public and admin config endpoints read the
effective values, so new demo accounts pick them up immediately.

``` http
# superadmin only
PATCH /api/v1/admin/demo-config
  { "ttl_minutes": 60, "max_active": 40, "apply_to_active": true }
  → effective AdminDemoConfig (apply_to_active re-times every live demo
    from now; omit it to only affect new demos)

POST /api/v1/admin/demo/purge
  → { "purged": <count> }   # force-delete every demo account + workspace
```

`DEMO_MODE_ENABLED` and `DEMO_MAX_PER_IP_PER_HOUR` stay boot-time settings:
the router is mounted at import and the rate-limit decorator is evaluated at
import, so changing them requires a restart. Toggling `DEMO_MODE_ENABLED=false`
removes the demo routes entirely.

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

-- index for sweeper + slot counting
CREATE INDEX idx_users_demo_expiry ON users (expires_at) WHERE is_demo = TRUE;
```

**Invariant:** `is_demo = TRUE ⟺ expires_at IS NOT NULL`.
**Never** set `platform_role` to `admin`/`superadmin` on a demo account.

**No extra columns for the 50-slot cap** — the cap is computed from the
partial index: active demos = `is_demo AND expires_at > now()`. The same
index answers `min(expires_at)` for the `Retry-After` value. At ≤50 rows
both queries are trivial.

**What is deliberately NOT in the data model:** customers, projects, tasks,
invoices, files for demos — none of it is ever written to the database
(see §4).

------------------------------------------------------------------------

## 4. Data storage policy (client-side showcase)

> **RULE: the database never stores showcase content.** The DB holds only
> identity and lifecycle rows; everything the visitor sees or creates lives
> in the browser and dies with the demo.

``` text
DATABASE (identity & lifecycle only — ≈4 rows + 2 audit events per demo)
  users · organizations · memberships · sessions · audit_logs

BROWSER (all showcase content — never leaves the machine)
  localStorage  → JSON records: customers, projects, tasks, invoices,
                  notes, texts, settings the visitor edits
  IndexedDB     → files/blobs: attachments, uploads, images
  Namespace:    bizflow:demo:<orgId>/*   (isolated per demo workspace)
  Fixtures:     frontend/src/features/demo/fixtures/demo_admin.json
                frontend/src/features/demo/fixtures/demo_user.json
```

**Lifecycle of browser data:**

| Event | Action |
|---|---|
| Demo created (201) | Frontend loads the flavor fixture into `bizflow:demo:<orgId>` |
| Visitor creates/edits/imports anything | Written only to browser storage via `DemoDataProvider` — **never POSTed to the server** |
| Demo expires (`401 DEMO_EXPIRED`) | Storage namespace wiped, then `DemoExpiredScreen` shown |
| Visitor starts a new demo | Any stale `bizflow:demo:*` namespaces wiped first (no accumulation) |
| Quota exceeded | Degrade to in-memory fallback for the rest of the session + toast warning |

**Storage caps (protect the visitor's browser, not the server):**

- JSON records: ≤ 1 MB total per demo
- Single file: ≤ 2 MB · all files: ≤ 10 MB per demo
- Over cap → reject with friendly message (nothing hits the network)

**Why this is acceptable:** the demo is a **UX showcase** — it proves the
product flows (CRM → projects → invoices) without exercising the real API.
Permanent accounts are the path that tests real backend CRUD. Fixtures are
static files shipped with the frontend, so there is no seeding cost, no
purge cost, and nothing for an attacker to read out of the database.

------------------------------------------------------------------------

## 5. The two demo flavors

| | Demo Admin | Demo User |
|---|---|---|
| Button label | **Try as Demo Admin** | **Try as Demo User** |
| `demo_type` | `demo_admin` | `demo_user` |
| Org row (DB) | **Owner** of a fresh demo org | **Owner** of a fresh demo org* |
| Showcase fixture (browser) | Rich: ~5 customers, 3 projects, 8 tasks, 2 invoices | Light: starter records so the UI is never empty |
| Purpose | Experience full owner powers (team, settings, invoices, export) | Experience day-to-day member journey |

\* **Decision (Q1 in master doc):** each demo gets one fresh org row.
Simplest implementation: both flavors create their own org + membership and
load their own client-side fixture — avoids cross-demo coupling and makes
purge a single cascade. (The original "user joins admin's org" idea is a
post-MVP option; nothing about storage or purge changes.)

Both flavors: no email verification, no password (session-only; password set
to a random unusable hash), flagged `is_demo=TRUE`, **no DB seed rows**.

------------------------------------------------------------------------

## 6. Backend design

### 6.1 Module isolation (key to removability)

``` text
backend/app/
├── modules/demo/            # ← EVERYTHING demo lives here
│   ├── router.py            # POST /api/v1/auth/demo
│   │                        # GET  /api/v1/auth/demo-config
│   ├── service.py           # create_demo_session(), count_active(),
│   │                        # purge_expired()
│   └── schemas.py
├── api/v1/auth.py           # one flag-guarded include of demo router
├── core/config.py           # DEMO_* settings (harmless if unused)
└── cli.py                   # purge-demo CLI (optional)
```

Demo code is imported only behind `if settings.DEMO_MODE_ENABLED:` — when the
flag is off, routes are not registered at all.

> Note: there is **no `seeding.py`** — showcase data is a frontend fixture
> (§4), so the backend never generates demo records.

### 6.2 Endpoint

``` http
POST /api/v1/auth/demo
Content-Type: application/json

{ "type": "demo_admin" | "demo_user" }

201 → sets session cookie, returns { user, organization, expires_at,
                                     expires_in_seconds }
404 → demo mode disabled
429 → DEMO_RATE_LIMITED (per-IP creation limit hit)
503 → DEMO_SLOTS_FULL (all slots taken under the effective cap)
      + Retry-After: <seconds until the next demo expires>
```

Steps inside:

1. Guard: flag ON, rate limit per IP (`DEMO_MAX_PER_IP_PER_HOUR`).
2. **Slot check (§6.3):** inside one transaction take
   `pg_advisory_xact_lock(<demo slot key>)`, count active demos; if
   `≥ effective max_active` → `503 DEMO_SLOTS_FULL` with `Retry-After`
   computed from `min(expires_at)` among active demos.
3. Create user: `is_demo=True`, `demo_type`, `expires_at=now+effective TTL`,
   `platform_role='user'`, random password hash.
4. Create org `is_demo=True`, name `Demo Workspace – <short-id>`.
5. Membership with role `owner`. **No seed records — that's it for the DB.**
6. Issue session: cookie `Max-Age = min(SESSION_TTL_SECONDS,
   seconds_to(expires_at))` — a demo session can never outlive the demo.
7. Audit `DEMO_ACCOUNT_CREATED` (metadata: type, ip — no other PII).
8. Frontend receives 201 → loads the flavor fixture into browser storage.

``` http
GET /api/v1/auth/demo-config          # public-lite, used by landing/login

200 → { "enabled": true,
        "ttl_minutes": <effective TTL>,     # e.g. 40 by default
        "max_active": <effective cap>,      # e.g. 50 by default
        "slots_free": true | false,
        "retry_after_seconds": null | 183 }
```

- Backed by one indexed count, **cached in-process for 30 s** (≤ 2 count
  queries per minute); zero DB cost while demo mode is off.
- TTL/cap values are the runtime-effective settings (env default merged with
  the `platform_settings` override), never the env value alone.

### 6.3 Capacity — the concurrency cap

- `max_active` (env default `DEMO_MAX_ACTIVE=50`, superadmin-tunable) is a
  **hard cap on simultaneously live demos**.
- "Live" = `is_demo AND expires_at > now()` — an expired-but-not-yet-swept
  demo **does not occupy a slot**: the slot frees exactly at the TTL mark,
  even before the sweeper runs.
- The count and `min(expires_at)` queries both ride on
  `idx_users_demo_expiry` (partial, small working set) → effectively free.
- **Race safety:** creation runs under `pg_advisory_xact_lock` so two
  concurrent requests can never both pass the count and oversubscribe.
- **Abuse safety:** the per-IP rate limit (5/hour) is the first line of
  defense against one actor filling slots; any abuse self-heals as demos
  reach their TTL.
- Frontend behavior when full: demo buttons disabled —
  "All demo spots are taken — free in ~X min" (from `retry_after_seconds`),
  re-checked every 30–60 s via `/auth/demo-config`.

### 6.4 Expiry enforcement (three layers)

| Layer | Mechanism | Latency to effect |
|---|---|---|
| 1. Lazy check | Auth dependency: if `is_demo and expires_at < now` → revoke sessions, purge, raise `401 DEMO_EXPIRED` | ≤ 1 request |
| 2. Background sweeper | asyncio task in FastAPI lifespan, **every 10 min**: `purge_expired()` | ≤ 10 min |
| 3. CLI/cron fallback | `python -m app.cli purge-demo` for hosts without long-lived workers | manual |

`purge_expired()` — **set-based batch, no row-by-row loop**, one transaction:

``` sql
BEGIN;
CREATE TEMP TABLE expired_demo ON COMMIT DROP AS
  SELECT id FROM users WHERE is_demo AND expires_at <= now();

DELETE FROM sessions    USING expired_demo e WHERE sessions.user_id = e.id;
DELETE FROM memberships USING expired_demo e WHERE memberships.user_id = e.id;
DELETE FROM organizations WHERE is_demo
  AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = organizations.id);
DELETE FROM users USING expired_demo e WHERE users.id = e.id;
COMMIT;
-- then one audit row: DEMO_ACCOUNT_PURGED (counts only)
```

There are **no org-owned record tables to purge** — customers/projects/
tasks/invoices/files for demos never exist in the DB (§4), and demo orgs
never send invitations (email flows are disabled for demos). Demo purge =
hard delete of the identity rows only. Reuse this service for
`POST /privacy/deletion` when `is_demo=True` — one deletion code path.

### 6.5 Server load budget (showcase, not a workload)

| Operation | Cost |
|---|---|
| Demo creation | 1 advisory lock + 1 count + ~4 INSERTs + 1 audit row |
| `/auth/demo-config` | 1 cached count / 30 s |
| Lazy expiry check | 1 indexed row read, demo sessions only (real users skip it) |
| Sweeper | 1 batch (4 set-based statements) / 10 min — usually 0 rows |
| Audit | exactly 2 events per demo lifecycle (created, purged) |
| **Never runs for demos** | exports, invoice PDF generation, emails, invitations, webhooks, background jobs, websockets |

Idle cost when nobody is demoing: **~6 batch statements per minute at most,
usually zero rows.** The showcase data path touches the browser, not the
database.

### 6.6 Interaction with normal auth

- `/auth/login` unchanged for permanent accounts.
- `/auth/me` returns `is_demo`, `demo_type`, `expires_at` so the frontend can
  render the fixed countdown timer.
- Demo mode OFF: `/auth/demo` not registered → 404; normal login unaffected.

------------------------------------------------------------------------

## 7. Frontend design

``` text
frontend/src/
├── features/demo/
│   ├── DemoCountdownBanner.tsx   # FIXED top timer: "Demo access · 39:12 left"
│   ├── DemoExpiredScreen.tsx     # friendly end-of-demo page + restart CTA
│   ├── useDemoSession.ts         # parses expires_at, ticking timer
│   ├── demoStorage.ts            # namespaced localStorage/IndexedDB, caps, wipe()
│   ├── DemoDataProvider.ts       # swaps the API data layer when me.is_demo
│   └── fixtures/
│       ├── demo_admin.json       # rich showcase dataset (synthetic)
│       └── demo_user.json        # light showcase dataset (synthetic)
└── marketing/                    # landing CTAs call the same hook
```

### 7.1 Countdown timer (dashboard + all app pages)

- **Position:** `position: fixed; top: 0; inset-inline: 0; z-index: 50` —
  a full-width bar pinned to the top of the viewport on **every
  authenticated page, including the dashboard**.
- **No overlap:** the app shell (sidebar + topbar + content) reserves the
  banner height via a CSS variable (`--demo-banner-h`, set only while
  `me.is_demo`), so nothing is ever hidden underneath it.
- **Content:** `Demo access · MM:SS remaining`, ticking locally from
  `expires_at` (no server round-trips).
- **States:** neutral → amber at ≤ 5:00 → red + pulse at ≤ 1:00.
- **On `401 DEMO_EXPIRED`** from any API call → clear query cache → wipe
  `bizflow:demo:<orgId>` storage → redirect `/login?reason=demo_expired`
  → `DemoExpiredScreen` → "Start a new demo" button.

### 7.2 DemoDataProvider (client-side data layer)

- Active only when `me.is_demo` — reads/writes browser storage instead of
  the API; seeds from the flavor fixture on first load.
- Guarantees the provider can **never** engage for permanent accounts
  (guarded on `is_demo`, tested).
- Demo buttons on landing/login render only if `VITE_DEMO_MODE` **and**
  server confirms via `GET /api/v1/auth/demo-config` (disabled state when
  `slots_free=false`, see §6.3).

### 7.3 Other behavior

- Register form hidden while demo mode ON (visitors demo instead);
  shown per `SELF_SIGNUP_MODE` when OFF.
- Heavy actions (export, PDF, invite) render disabled with "Not available
  in demos" — the backend also rejects them (`403 DEMO_UNSUPPORTED`, §8).

------------------------------------------------------------------------

## 8. Security requirements

- [ ] Demo creation rate-limited per IP (429 `DEMO_RATE_LIMITED`).
- [ ] Hard cap of 50 active demos enforced under an advisory lock
      (503 `DEMO_SLOTS_FULL`, correct `Retry-After`).
- [ ] Demo accounts can never hold `platform_role != 'user'`.
- [ ] Demo org data invisible to all other tenants (standard org scoping);
      browser storage namespaced per org id.
- [ ] **No showcase content in the database** — fixtures are synthetic;
      visitor-created texts/files never leave the browser.
- [ ] Storage caps enforced client-side (1 MB JSON / 2 MB file / 10 MB
      total); quota errors degrade gracefully.
- [ ] Sweeper, lazy check, and slot-freeing covered by frozen-clock tests.
- [ ] No secrets in fixtures; no real customer PII ever.
- [ ] Audit events for create/purge; no raw tokens logged.
- [ ] Demo accounts blocked from heavy endpoints (export, PDF, invitation)
      → `403 DEMO_UNSUPPORTED`.
- [ ] Demo cookie `Max-Age` never exceeds `expires_at`.
- [ ] Turning flag OFF blocks new demo sign-ins immediately.

------------------------------------------------------------------------

## 9. Tests (minimum)

``` text
backend/tests/
├── test_demo_mode.py        # create both flavors, flag-off 404, rate limit,
│                            #   slot cap: 51st create → 503 + Retry-After,
│                            #   demo-config endpoint + cache behavior
├── test_demo_expiry.py      # lazy 401, sweeper batch purge (≤10 min),
│                            #   slot freed after TTL, sessions dead
└── test_demo_isolation.py   # demo ↔ real tenant isolation, no platform
                             #   role grant, DB contains ZERO showcase rows
                             #   (customers/tasks/invoices) for demo orgs

frontend/ (when a test runner is added)
└── demo storage: fixture load, wipe on expiry, wipe on new demo,
    DemoDataProvider never active for permanent accounts
```

------------------------------------------------------------------------

## 10. Removal playbook (selling / white-labeling the app)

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
4. Delete `frontend/src/features/demo/` (banner, storage, provider,
   fixtures — everything).
5. Remove demo buttons from `marketing/LandingPage` sections and `/login`
   (grep `demo` — every hit should be gone or intentional).
6. Remove `DEMO_*` vars (incl. `DEMO_MAX_ACTIVE`) from `.env.example` and
   `VITE_DEMO_MODE` from frontend env example.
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

## 11. Relationship to permanent accounts

| | Demo account | Permanent account |
|---|---|---|
| Created by | Public click (self-service), while a slot is free | superadmin / admin provisioning (or open signup if enabled) |
| Lifetime | 30–120 min (superadmin-tunable, default 40), hard-deleted under a configurable concurrency cap (default 50) | Until deleted by owner request |
| Platform role | always `user` | `user`, `admin`, or `superadmin` |
| Showcase/data content | Browser storage only — **never in the DB** | Database records, retained per privacy policy |
| DB footprint | ≈4 identity rows + 2 audit events, purged | Full record set |
| Survives flag OFF | No (blocked + swept) | Yes |

------------------------------------------------------------------------

**Demo is a switch, not a foundation. Flip it off, delete two folders, ship.**
