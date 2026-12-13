# BizFlow — Master Workflow Documentation

> **Status:** Living plan — implementation target for the MVP and public demo release.
> **Companion documents:** [`../README.md`](../README.md) (product & security spec),
> [`DEMO_ACCOUNTS.md`](DEMO_ACCOUNTS.md) (demo account system & removal playbook).
> **Rule of this document:** if it is not written here or in the README, it is not in scope.

This file is the single source of truth for **who can do what** (roles), **what exists**
(features), **where it lives** (pages/routes), **how it flows end to end** (workflows),
and **what gets built in what order** (roadmap). It also contains the implementation
plan for the single-page marketing landing site and the flexible, removable demo
account system.

------------------------------------------------------------------------

## Table of contents

1. [Product snapshot](#1-product-snapshot)
2. [Roles and permissions](#2-roles-and-permissions)
3. [Account lifecycle: permanent vs demo](#3-account-lifecycle-permanent-vs-demo)
4. [Feature inventory](#4-feature-inventory)
5. [Page and route inventory](#5-page-and-route-inventory)
6. [Major workflows (end to end)](#6-major-workflows-end-to-end)
7. [Landing page implementation plan (single page)](#7-landing-page-implementation-plan-single-page)
8. [Demo mode implementation plan](#8-demo-mode-implementation-plan)
9. [Superadmin console plan](#9-superadmin-console-plan)
10. [API surface additions](#10-api-surface-additions)
11. [Data model additions](#11-data-model-additions)
12. [Testing plan](#12-testing-plan)
13. [Build roadmap (ordered)](#13-build-roadmap-ordered)
14. [Definition of done (master)](#14-definition-of-done-master)
15. [Assumptions and open questions](#15-assumptions-and-open-questions)

------------------------------------------------------------------------

## 1. Product snapshot

BizFlow is a multi-tenant business management SaaS: customers (CRM), projects,
tasks, invoicing, team access, dashboard metrics, audit activity, and privacy
controls — in one workspace, with backend-enforced tenant isolation.

Public shape of the deployed product:

``` text
Landing page (single-page marketing site)
        |
        |  "Start free demo" / "Sign in"
        v
Auth pages  ----->  App workspace (CRM, projects, tasks, invoices, ...)
        ^
        |  superadmin-provisioned credentials
        |
Superadmin console (/admin)  — platform operator only
```

Two audience modes coexist:

- **Public visitors** — see the landing page, casually sign in, and get a
  **demo account that deletes itself after 40 minutes** (max **50
  concurrent** demos; showcase data stays in the browser, never the DB).
- **Permanent customers** — accounts created only through the
  **superadmin → admin → user** provisioning chain (see §3).

------------------------------------------------------------------------

## 2. Roles and permissions

BizFlow has **two role planes**. They are independent: platform role decides
*account permanence and platform access*; organization role decides *what you
can do inside a workspace*.

### 2.1 Platform roles (account plane)

| Platform role | How obtained | Permanent? | Can do |
|---|---|---|---|
| `superadmin` | Seeded at deploy via env/CLI (`SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`) — never via UI signup | Yes | Access `/admin` console; create/deactivate admin accounts; view platform & demo stats; configure platform settings |
| `admin` | Created by superadmin in `/admin` | Yes | Provision permanent users (direct create or invite) into organizations they own/manage; full org owner powers |
| `user` | Created/invited by superadmin or admin, or self-signup **when demo mode is off** | Yes (when provisioned) | Normal application use |
| `demo` (flag, not a role) | Casual public sign-in while `DEMO_MODE_ENABLED=true` | **No — deleted after 40 minutes (≤50 concurrent)** | Full product experience as demo user or demo admin (see §3, §8) |

- Stored as `users.platform_role` (`superadmin | admin | user`) plus
  `users.is_demo`, `users.demo_type`, `users.expires_at` for demo accounts.
- `demo_type` ∈ `demo_user | demo_admin` — both are *product flavors* of the
  demo, not permission escalations beyond their demo organization.

### 2.2 Organization roles (workspace plane)

Unchanged from README §10.5:

| Operation | Owner | Admin (org) | Member |
|---|---|---|---|
| View workspace | Yes | Yes | Yes |
| Manage members | Yes | Yes (policy-limited) | No |
| Manage workspace settings | Yes | Limited | No |
| Create customers / projects | Yes | Yes | Yes |
| Assign tasks | Yes | Yes | Policy-based |
| Create invoices | Yes | Yes | Policy-based |
| Export organization data | Yes | If authorized | No |
| Delete organization | Yes | No | No |

Mapping between planes:

- `demo_admin` demo accounts become **Owner** of a fresh throwaway demo
  organization → they experience full owner powers safely inside sandbox data
  (showcase records come from the rich client-side fixture).
- `demo_user` demo accounts get their own fresh demo organization with a
  light client-side fixture → they experience the day-to-day journey without
  sharing any org state with other demos.
- A permanent `admin` (platform) is typically **Owner** of their organization.
- Organization `admin` role can be held by a platform `user` — the two planes
  never grant each other implicitly.

### 2.3 Permission enforcement rules

1. Every protected endpoint resolves: session → user → platform status
   (demo expiry check) → organization membership → role → object ownership.
2. Frontend hides unavailable actions for UX only; **the backend is the only
   authorization boundary** (README §10).
3. Platform-level guards (`require_superadmin`) protect `/api/v1/admin/*` only.
4. Demo accounts receive no platform privileges ever — `demo_admin` is an
   *organization* owner, never a platform admin.

------------------------------------------------------------------------

## 3. Account lifecycle: permanent vs demo

### 3.1 Permanence rules (business rules)

| # | Rule |
|---|---|
| P1 | Accounts created by the **superadmin** (admins) live **permanently**. |
| P2 | Accounts created by a **platform admin or superadmin** (provisioned users/invites) live **permanently**. |
| P3 | Any account created through the **public casual sign-in while demo mode is ON** is a **demo account**: it is deleted **exactly after 40 minutes** together with its demo organization row. Creation is capped at **50 concurrent demos** — when one expires and is purged, its slot frees for the next visitor. Showcase content (seed data, visitor-created texts/files) lives **only in the browser** and is cleared locally — never stored in the database. |
| P4 | When **demo mode is OFF** (sold/white-label deployment), casual signup follows `SELF_SIGNUP_MODE` (`invite_only` default, or `open` for permanent self-registration) — no TTL applies. |
| P5 | Demo accounts can never be converted to permanent accounts (no upgrade path in MVP — keeps the feature trivially removable). |
| P6 | Expiry is enforced server-side on **every authenticated request** *and* by a **background sweeper**; the browser countdown is cosmetic only. |
| P7 | Deletion of a demo account cascades: sessions, memberships, demo org row, user row — purge, not anonymize. There are **no org record tables to cascade** for demos (customers/projects/tasks/invoices/files are client-side showcase data, never in the DB). |

### 3.2 Lifecycle diagram

``` text
PUBLIC VISITOR                         PROVISIONING CHAIN
      |                                      |
      |  "Start demo" (demo mode ON)         |  superadmin creates admin
      v                                      v
 demo account  --40 min-->  PURGED     admin account (permanent)
 (demo_user |                         |  creates/invites users
  demo_org created)                   v
                                permanent users (permanent)
```

### 3.3 What "casually signing in" means

- Landing page and `/login` expose two prominent buttons **only when demo mode
  is ON**: `Try as Demo Admin` and `Try as Demo User`.
- One click → backend provisions a fresh account + sandbox workspace → session
  cookie issued → redirected into the app. No email, no password, no friction.
- Optional classic email/password form remains visible for permanent
  (provisioned) accounts.

Full technical design: [`DEMO_ACCOUNTS.md`](DEMO_ACCOUNTS.md).

------------------------------------------------------------------------

## 4. Feature inventory

Each feature lists: scope, backend, frontend, and acceptance highlights.
("MVP" = required for first public demo release.)

### F1 — Authentication & sessions (MVP)

- Register (mode-dependent), login, logout, Argon2id hashing, server-side
  hashed session tokens in HttpOnly cookies, session listing & revocation,
  password recovery (single-use short-lived tokens), rate limiting, CSRF.
- Demo quick sign-in endpoints (§8, removable).
- **Acceptance:** no plaintext passwords/tokens in DB; expired/revoked session
  → 401; demo expiry enforced server-side.

### F2 — Platform administration (superadmin) (MVP)

- Superadmin console: list/create/deactivate platform admins, reset their
  passwords, view counts (users, orgs, active demos), toggle demo mode at
  runtime (optional; env flag is source of truth).
- **Acceptance:** `/admin` and `/api/v1/admin/*` return 403 for non-superadmins
  (including demo_admin and org owners); actions are audit-logged.

### F3 — Organizations, memberships, invitations (MVP)

- Create org (creator = owner), memberships with unique
  `(organization_id, user_id)`, expiring single-use hashed invitation tokens,
  accept invite, list members, role changes, final-owner protection.
- Provisioned-user creation by superadmin/admin lands directly in a chosen org.
- **Acceptance:** cross-org access denied; member cannot perform owner ops;
  invitation tokens hashed, single-use, expiring.

### F4 — Customer CRM (MVP)

- CRUD + archive, search (name/contact), active/archived filters, customer
  detail with related projects/invoices.
- **Acceptance:** every query scoped by verified `organization_id`; IDOR
  attempts return 404.

### F5 — Projects (MVP)

- CRUD + archive, link to same-org customer, status, start/due dates,
  assignees, filters (status/customer/date).
- **Acceptance:** linked customer same-org; date/status validation server-side.

### F6 — Tasks (MVP)

- Create under project, assign to same-org members, priority, due date,
  status, filters, overdue derivation, list + kanban board views.
- **Acceptance:** assignee must be org member; overdue = due_date < today AND
  status ≠ done.

### F7 — Dashboard (MVP)

- Real DB metrics: active projects, open/overdue tasks, customers, invoice
  totals (pending/unpaid), tasks due soon, project status distribution,
  recent activity feed.
- **Acceptance:** all queries org-scoped; empty states render.

### F8 — Invoices (MVP)

- Create with line items, backend Decimal totals, statuses
  (draft → sent → paid/overdue), unique invoice number per org, list/detail,
  PDF download (ReportLab) behind authorization.
- **Acceptance:** totals never trusted from client; NUMERIC/Decimal money;
  PDF endpoint requires auth + org scope.

### F9 — Team & settings (MVP)

- Members list, invitations (send/resend/revoke), profile edit, org settings,
  security page (password change, session list/revoke), privacy page.
- **Acceptance:** role-gated mutations; session revocation is immediate.

### F10 — Activity & audit (MVP)

- Org-scoped activity timeline from `audit_logs`; events listed in README
  §10.8 plus `ADMIN_*` and `DEMO_*` events.
- **Acceptance:** no secrets/PII over-collection in event metadata.

### F11 — Privacy controls (MVP)

- Authorized data export (user- or org-scoped, explicit), account deletion
  request workflow with confirmation, session revocation on deletion,
  documented retention.
- **Acceptance:** export scope enforced; demo deletion path reuses the same
  purge service (single deletion code path).

### F12 — Demo mode system (MVP for public host; removable)

- Feature flag, quick sign-in, 40-min TTL, **50-slot concurrency cap**,
  fixed countdown timer, sweeper, set-based cascade purge, rate limits on
  demo creation, **client-side showcase data (no demo rows in the DB)**.
- Full spec + removal checklist: [`DEMO_ACCOUNTS.md`](DEMO_ACCOUNTS.md).

### F13 — Marketing landing page (MVP for public host; removable)

- Single-page premium site at `/` (§7). When sold as private app, the landing
  route can redirect straight to `/login`.

### F14 — Out of scope (unchanged)

- Billing/payments, payroll, BI, mobile apps, workflow builder, AI, real-time
  co-editing (README §2).

------------------------------------------------------------------------

## 5. Page and route inventory

### 5.1 Public routes

| Route | Page | Access | Notes |
|---|---|---|---|
| `/` | **Landing page** (single page, §7) | Public | Sections: nav, hero, social proof, features, how-it-works, security, testimonials, CTA, footer |
| `/login` | Sign in | Public | Email/password + demo quick buttons (flag-gated) |
| `/register` | Create account | Public* | Rendered per `SELF_SIGNUP_MODE`; hidden/invite-only when demo mode ON |
| `/forgot-password` | Request reset | Public | Rate-limited |
| `/reset-password` | Set new password | Public (token) | Single-use token |
| `/invite/:token` | Accept invitation | Public (token) | Creates/joins org membership |
| `/pricing` | *Not a separate page* | — | Pricing/CTA block lives inside the landing page only |

\* With demo mode ON, casual visitors use demo buttons instead of register.

### 5.2 App workspace routes (authenticated, org context)

| Route | Page | Key components | Roles |
|---|---|---|---|
| `/app` | Redirect → dashboard | — | any member |
| `/app/dashboard` | Dashboard | metric cards, Recharts charts, activity preview, due-soon list | any member |
| `/app/customers` | Customers list | searchable table, filters, create dialog, empty state | member+ (create: policy) |
| `/app/customers/:id` | Customer detail | profile, related projects, related invoices, archive action | member+ |
| `/app/projects` | Projects list | table/kanban, filters (status/customer/date), create dialog | member+ |
| `/app/projects/:id` | Project detail | info, tasks board, assignees, edit/archive | member+ |
| `/app/tasks` | Tasks (all) | list view, filters (status/assignee/priority/due), overdue badge | member+ |
| `/app/invoices` | Invoices list | table, status badges, create wizard (line items) | policy |
| `/app/invoices/:id` | Invoice detail | line items, totals, status transitions, PDF download | policy |
| `/app/team` | Members & invitations | member table, role select, invite form, pending invites | owner/org-admin |
| `/app/activity` | Activity timeline | paginated audit events, filters | any member |
| `/app/settings/profile` | Profile | name, email, avatar placeholder | self |
| `/app/settings/organization` | Org settings | name, slug, danger zone (delete org) | owner |
| `/app/settings/security` | Security | change password, active sessions, revoke | self |
| `/app/settings/privacy` | Privacy & data | export request (scope picker), account deletion request | self / owner |

### 5.3 Platform admin routes

| Route | Page | Access |
|---|---|---|
| `/admin` | Superadmin console: tabs — **Admins** (list/create/deactivate), **Platform stats** (users/orgs/active demos), **Demo settings** (read-only flag status) | `superadmin` only |

### 5.4 Shared UI states (every page must have)

Loading skeleton · empty state with next action · error state with retry ·
success toast · unauthorized (403) page · not-found (404) page ·
**demo countdown timer** fixed at the top of every app page (demo accounts
only) · responsive mobile nav.

### 5.5 Frontend structure (aligned with README §8)

``` text
frontend/src/
├── app/            router.jsx, providers.jsx
├── marketing/      LandingPage/  (F13 — single folder, easy to delete)
├── features/
│   ├── auth/  dashboard/  customers/  projects/  tasks/
│   ├── team/  invoices/  activity/  settings/  admin/  demo/
├── components/     ui/ layout/ forms/ feedback/
├── hooks/  lib/  styles/
```

`marketing/` and `features/demo/` are the two **removable-by-deletion** folders
(see removal playbook).

------------------------------------------------------------------------

## 6. Major workflows (end to end)

### W1 — Platform onboarding (permanent chain)

1. Deploy: seed superadmin from `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD`
   (idempotent startup script or CLI `python -m app.cli seed-superadmin`).
2. Superadmin signs in → `/admin` → creates an admin account (email + temp
   password) → audit `ADMIN_CREATED`.
3. Admin signs in → creates/invites permanent users → org membership created →
   audit `MEMBER_INVITED` / `USER_PROVISIONED`.
4. All three tiers are permanent (rules P1, P2).

### W2 — Public demo session (40-minute lifecycle, ≤50 concurrent)

1. Visitor lands on `/` → clicks **Start free demo** → chooses
   *Demo Admin* or *Demo User*. Landing/login consult `GET /auth/demo-config`;
   if all 50 slots are taken the buttons show "spots taken — free in ~X min".
2. Backend (demo mode ON, slot free): creates user (`is_demo=true`,
   `expires_at=now+40min`), sandbox org row, membership — **~4 rows total,
   no seed records** — issues session, audit `DEMO_ACCOUNT_CREATED`. The
   50-slot check runs under an advisory lock (503 `DEMO_SLOTS_FULL` when full).
3. Frontend loads the client-side fixture (customers/projects/tasks/invoices)
   into namespaced browser storage — the DB never receives showcase data.
4. App shows the **fixed top countdown timer** "Demo access · 39:12 remaining"
   (layout offset so it never overlaps content).
5. At expiry: next API call returns `401 DEMO_EXPIRED` → frontend wipes the
   browser demo storage and redirects to the demo-ended screen; sweeper purges
   the identity rows within ≤10 minutes (the slot itself frees at the
   40-minute mark regardless).
6. Audit `DEMO_ACCOUNT_PURGED`.

### W3 — Team invitation (permanent)

1. Owner/org-admin `/app/team` → enters email → backend stores **hashed**
   token, expiry 7 days → email (or copy-link in MVP) → `MEMBER_INVITED`.
2. Recipient `/invite/:token` → register/login → membership row created →
   token marked used → `MEMBER_JOINED`.
3. Reuse/expiry → safe generic error.

### W4 — Core CRM pipeline (daily use)

1. Create customer → create project linked to customer → create tasks under
   project with assignee/priority/due date.
2. Members update task status → dashboard metrics refresh (TanStack Query
   invalidation) → audit events appended.
3. Overdue derivation happens server-side in list/summary queries.

### W5 — Invoicing

1. From customer or `/app/invoices` → create invoice → add line items →
   backend computes subtotal/total (Decimal) → status `draft`.
2. `draft → sent → paid` / auto-flag `overdue` past due date → PDF download
   (authorized) → audit `INVOICE_CREATED` / `INVOICE_STATUS_UPDATED`.

### W6 — Privacy: export & deletion

1. Export: pick scope (mine / whole org if authorized) → `export_job` row →
   generated file, protected URL, TTL, audit `DATA_EXPORT_REQUESTED`.
2. Deletion: confirm dialog → explains ownership impact → sessions revoked →
   soft-delete/anonymize per retention rules → audit
   `ACCOUNT_DELETION_REQUESTED`. Demo accounts route through the same purge
   service with `cascade=True` (synthetic data).

### W7 — Superadmin administration

1. `/admin` → create admin (P1) → deactivate admin (sessions revoked,
   `ADMIN_DEACTIVATED`) → view platform stats → monitor active demo count.
2. Every action audit-logged with `actor=superadmin`.

### W8 — Demo sweeper (background)

1. FastAPI lifespan starts asyncio task (interval 5 min) OR external cron
   hitting an internal protected endpoint.
2. Query: `users WHERE is_demo AND expires_at < now()` → purge cascade →
   audit → log count. Lazy per-request check covers the gap between sweeps.

------------------------------------------------------------------------

## 7. Landing page implementation plan (single page)

**Goal:** one premium, official-looking marketing page that converts visitors
into demo sessions. No sub-pages, no blog, no pricing page.

### 7.1 Route & files

- Route: `/` → `features/../marketing/LandingPage` (React, one page component
  composed of section components in the same folder).
- Authenticated users hitting `/` → redirect to `/app`.
- Deploy note: landing is static-friendly; can later be pre-rendered without
  touching app routes.

### 7.2 Section-by-section spec (top → bottom)

| # | Section | Content | Purpose |
|---|---|---|---|
| 1 | **Sticky nav** | Logo, anchor links (Features, How it works, Security, Testimonials), `Sign in` ghost button, `Start free demo` primary button | Navigation + conversion |
| 2 | **Hero** | Headline: "One workspace. Every business workflow." Sub: CRM, projects, tasks, invoicing for small teams. Dual CTA (demo / sign in). Product mockup image or CSS-crafted dashboard preview | First impression, 3-second value prop |
| 3 | **Social proof strip** | "Trusted by teams at…" logo placeholders or metric counters (e.g., "10k+ tasks organized") | Credibility |
| 4 | **Features grid** | 6 cards: Customers, Projects, Tasks, Invoices, Dashboard, Team & Security — each with Lucide icon + 1-line benefit | Feature scan |
| 5 | **How it works** | 3 steps: Create workspace → Invite team → Run the business | Reduce perceived complexity |
| 6 | **Security section** | Tenant isolation, role-based access, audit trail, encrypted sessions — icon row with short claims | Differentiator (README's core strength) |
| 7 | **Testimonials** | 2–3 quote cards (placeholder personas for MVP) | Trust |
| 8 | **Final CTA band** | "Try BizFlow free for 40 minutes — no signup required" + big demo button (mentions the 40m demo and 50-spot cap honestly) | Conversion close |
| 9 | **Footer** | Logo, © year, Privacy/Terms anchors (modal or `#`), contact email, product status line | Official look |

### 7.3 Design direction

- Palette: deep indigo primary, soft neutral background, white cards, subtle
  borders — consistent with app theme (README §14) so the transition feels
  like one product.
- Typography: Inter; generous whitespace; max-width ~1100px content.
- Motion: subtle fade/slide-in on scroll (CSS only, no heavy libs), sticky
  header background change on scroll.
- Quality bar: responsive at 360 / 768 / 1280 px, accessible contrast,
  semantic HTML (one `h1`), fast LCP (optimized hero image).
- Icons: Lucide React (already in stack).

### 7.4 Technical notes

- Pure React + Tailwind; no router sub-pages; anchor scroll via `scroll-smooth`.
- Demo buttons call the same demo sign-in API as `/login` (§8).
- `VITE_DEMO_MODE` flag hides demo CTAs when the flag is off.
- SEO MVP: proper `<title>`, meta description, Open Graph tags in
  `index.html`. (SSR/SSG deferred — out of MVP scope.)
- Removability: delete `src/marketing/` + one route entry → app serves
  `/login` at `/` (checklist in `DEMO_ACCOUNTS.md` §R3).

### 7.5 Acceptance

- [ ] Single route renders the full page; no 404s; all anchors scroll.
- [ ] Both CTAs work (demo sign-in, sign-in page).
- [ ] Page passes Lighthouse ≥ 90 performance/a11y on mobile width (target).
- [ ] Looks consistent with the app theme; no placeholder lorem remains at
      release.

------------------------------------------------------------------------

## 8. Demo mode implementation plan

Summary here; full spec in [`DEMO_ACCOUNTS.md`](DEMO_ACCOUNTS.md).

- **Flag:** `DEMO_MODE_ENABLED` (env, source of truth) + optional runtime
  toggle in `/admin`.
- **TTL:** `DEMO_ACCOUNT_TTL_MINUTES=40`.
- **Capacity:** `DEMO_MAX_ACTIVE=50` — hard cap on simultaneous demos;
  slots free automatically when a demo passes its TTL (503
  `DEMO_SLOTS_FULL` + `Retry-After` when full).
- **Entry points:** landing CTAs + `/login` buttons (flag-gated, disabled
  when slots are full per `GET /auth/demo-config`).
- **Two flavors:** `demo_admin` (rich fixture) and `demo_user` (light
  fixture), each with a fresh org row.
- **Data:** showcase content (seed + visitor-created texts/files) lives
  **only in browser storage** (localStorage/IndexedDB, namespaced per org,
  wiped on expiry) — the DB stores just ~4 identity rows per demo.
- **Enforcement:** lazy expiry check in auth dependency + background
  sweeper (10 min, set-based batch delete) + cascade purge.
- **UX:** fixed top countdown timer on all app pages incl. dashboard
  (layout offset, amber/red states); on expiry a friendly "Your demo has
  ended" screen with re-start option.
- **Safety:** demo accounts rate-limited (5 creations/hour/IP), no
  platform privileges, sandbox data only, heavy endpoints blocked.
- **Removal:** single flag + one module folder + one route section; full
  checklist provided.

------------------------------------------------------------------------

## 9. Superadmin console plan

`/admin` (superadmin only), tabs:

1. **Admins** — table of platform admins (email, status, created, last login),
   create-admin dialog (email, temp password), deactivate/reactivate, force
   password reset.
2. **Platform stats** — total users, orgs, active demos (live count),
   expired-but-not-yet-swept count.
3. **Demo & platform settings** — read-only display of `DEMO_MODE_ENABLED`,
   TTL, signup mode (changing config = redeploy in MVP; runtime toggle is a
   stretch goal).

Backend: `/api/v1/admin/*` router guarded by `require_superadmin` dependency;
every mutation writes an audit event.

------------------------------------------------------------------------

## 10. API surface additions

New endpoints beyond README §11 (all under `/api/v1`):

| Method | Endpoint | Purpose | Guard |
|---|---|---|---|
| POST | `/auth/demo` | Create demo session (`body: {type: demo_user\|demo_admin}`) | public, demo mode ON, rate-limited |
| GET | `/auth/me` | Extended: returns `platform_role`, `is_demo`, `expires_at` | session |
| GET | `/admin/admins` | List platform admins | superadmin |
| POST | `/admin/admins` | Create admin | superadmin |
| PATCH | `/admin/admins/{id}` | Activate/deactivate | superadmin |
| GET | `/admin/stats` | Platform counters | superadmin |
| GET | `/admin/demo-config` | Effective demo settings | superadmin |
| POST | `/internal/demo/sweep` | Trigger purge (cron-protected via secret header) | internal secret |

Everything else follows README §11 conventions (pagination, consistent error
shape, org scoping, documented guards).

------------------------------------------------------------------------

## 11. Data model additions

New columns/tables on top of README §9:

``` text
users
  + platform_role    ENUM(superadmin, admin, user)   DEFAULT 'user'
  + is_demo          BOOLEAN                         DEFAULT FALSE
  + demo_type        ENUM(demo_user, demo_admin)     NULL
  + expires_at       TIMESTAMPTZ                     NULL   -- demo TTL
  + created_by       UUID NULL                       -- provisioning chain audit
  + deactivated_at   TIMESTAMPTZ NULL                -- admin deactivation

organizations
  + is_demo          BOOLEAN   DEFAULT FALSE

audit_logs
  + (existing) — new event names: DEMO_ACCOUNT_CREATED, DEMO_ACCOUNT_PURGED,
    ADMIN_CREATED, ADMIN_DEACTIVATED, USER_PROVISIONED
```

Indexes: `users(is_demo, expires_at)` for the sweeper; partial index on
`platform_role='admin'`.

Seeding: `app/cli.py seed-superadmin` (idempotent) — never auto-creates demo
accounts at boot.

------------------------------------------------------------------------

## 12. Testing plan

In addition to README §12 security tests:

| Area | Tests |
|---|---|
| Platform RBAC | non-superadmin (user, org-owner, demo_admin) → 403 on every `/admin/*` |
| Provisioning | admin-created user is permanent (no `expires_at`); appears in correct org |
| Demo creation | ON → creates flagged account with `expires_at ≈ now+40min` and **zero showcase rows in the DB**; OFF → 404/410 |
| Demo expiry | frozen-clock test: after TTL, authenticated call → 401; sweeper batch-purges within ≤10 min; browser storage wiped |
| Demo capacity | 50 active demos → 51st create → 503 `DEMO_SLOTS_FULL` + `Retry-After`; slot frees after TTL without waiting for sweep |
| Demo isolation | demo account cannot read real orgs; real users cannot read demo orgs |
| Rate limit | >N demo creations from one IP → 429 |
| Removal regression | with `DEMO_MODE_ENABLED=false`: no demo routes/buttons; register behaves per `SELF_SIGNUP_MODE` |
| Landing | smoke test: `/` renders 200 and contains CTA (frontend test or Playwright smoke) |

------------------------------------------------------------------------

## 13. Build roadmap (ordered)

Adjusted from README §15 to absorb landing + demo + superadmin within the same
12-day budget (each day ≈ 3–4 h). Demo/landing work is intentionally spread so
core security never slips.

| Day | Focus | Deliverables |
|---|---|---|
| 1 | Foundation | React+Vite+TS, FastAPI, PostgreSQL, Alembic, CORS, health checks, env config |
| 2 | Auth core | User model, Argon2id, register/login/logout, hashed sessions, expiry |
| 3 | Orgs & RBAC | Orgs, memberships, roles, tenant context, authorization dependencies |
| 4 | Demo system | Flag, `/auth/demo`, 40-min TTL, 50-slot cap, sweeper (10-min batch), client-side fixtures + data provider, fixed countdown timer, **+ tests** |
| 5 | Customers | Customer CRUD/archive/search, tenant-scoped queries |
| 6 | Projects & tasks | Project CRUD, task assignment/status/due dates, overdue logic |
| 7 | Dashboard & activity | Metrics, activity timeline, audit event writing |
| 8 | Invoices | Models, Decimal totals, statuses, PDF |
| 9 | Team & settings | Invitations, member management, profile/security/privacy pages |
| 10 | Landing page | Single-page marketing site (§7), wire demo CTAs, meta tags, responsive QA |
| 11 | Superadmin console | `/admin` tabs, provisioning chain, audit events, **+ platform RBAC tests** |
| 12 | Hardening & docs | Export/deletion workflows, CSRF/CORS/rate limits, full security test pass, README/docs update, deployment config, screenshots |

**Scope-cut order if behind:** (1) fancy UI polish → (2) PDF → (3) landing
motion effects → never cut: auth, tenant isolation, demo TTL correctness,
platform RBAC tests.

------------------------------------------------------------------------

## 14. Definition of done (master)

Everything in README §22, plus:

- [ ] Superadmin seeded from env; `/admin` reachable only by superadmin.
- [ ] Admin created by superadmin can provision permanent users (P1, P2).
- [ ] Demo sign-in works only when flag ON; account purged after 1 h
      (lazy + sweeper verified by test).
- [ ] Demo data never leaks into real orgs and vice versa.
- [ ] Landing page live at `/`, single page, all CTAs functional.
- [ ] Setting `DEMO_MODE_ENABLED=false` + deleting `marketing/` + `demo/`
      folders yields a clean, demo-free build (removal playbook verified).
- [ ] All new audit events appear in activity log; no secrets logged.

------------------------------------------------------------------------

## 15. Assumptions and open questions

Documented decisions (change here first if requirements shift):

1. **A1 — Two demo flavors** (demo admin / demo user) chosen per your request;
   both are organization-scoped sandbox roles, never platform roles.
2. **A2 — 40-minute TTL** (max **50 concurrent** demos) enforced
   server-side; browser countdown is cosmetic; showcase data lives only in
   browser storage.
3. **A3 — Demo accounts are not upgradable** to permanent — keeps sale-time
   removal trivial.
4. **A4 — With demo mode OFF**, default `SELF_SIGNUP_MODE=invite_only`
   (safer for sold deployments); `open` available via config if you want
   public permanent signup.
5. **A5 — Emails are not sent in MVP** — invitations and temp passwords are
   copy-to-clipboard; SMTP integration is a post-MVP swap-in.
6. **A6 — Background sweeper** runs in-process (asyncio task) for MVP;
   external cron documented as production hardening.

Open questions (answer before the noted day):

- Q1 (before Day 4): shared demo org for `demo_user`, or fresh org per demo
  user? **Plan default: fresh org per user** (better isolation, simpler purge).
- Q2 (before Day 10): real brand name/logo/copy for landing, or use BizFlow
  placeholder copy? **Default: BizFlow placeholder, swap before launch.**
- Q3 (before Day 12): hosting targets (README §21 lists options) — needed to
  finalize cookie/HTTPS settings.

------------------------------------------------------------------------

**BizFlow — One workspace. Every business workflow.**
