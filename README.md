# BizFlow --- One Workspace. Every Business Workflow.

> A security-first, multi-tenant business management platform for small
> businesses and growing teams.

BizFlow is a full-stack business management SaaS project designed to
bring customer relationships, project operations, task tracking, team
access, invoicing, and business activity into one secure workspace.

The project is being developed with **React**, **Python**, **FastAPI**,
**PostgreSQL**, and **SQLAlchemy**. Its primary engineering focus is
secure authentication, organization-level tenant isolation, backend
authorization, relational data integrity, auditability, and privacy
controls.

> **Project status:** In active development — core platform implemented
> (see `docs/TaskStatus.md` for live counts)\
> **Scope:** A focused MVP with selected premium-quality user experience
> features\
> **Important:** Sections below mix implemented behavior with planned
> scope; `docs/Tasks.md` is the source of truth for what is done vs
> planned.

------------------------------------------------------------------------

## Quick start (implemented)

Implemented today: authentication, sessions, CSRF/rate-limit hardening;
organization plumbing with membership-verified workspace resolution and
multi-workspace switching; superadmin console (analytics, user/workspace
management, demo tuning, exports); platform-admin portal (tenant-scoped
workspaces, projects/tasks, notices/letters, billing); member portal
(dashboard, tasks with deadlines, projects with durations, inbox with
replies, customers, invoices and collections with deposit transaction IDs,
admin close/incomplete decisions, and a full status audit trail).
`docs/Tasks.md` / `docs/TaskStatus.md` track exactly what is done.

### Prerequisites

- Python 3.11+, Node 20+, PostgreSQL

### Backend

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env   # set DATABASE_URL (or DB_*), SECRET_KEY, seeds
python -m alembic upgrade head
python -m app.cli seed-superadmin
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### Frontend

```powershell
cd frontend
npm install
npm run dev        # http://localhost:5173 (VITE_API_URL defaults to http://127.0.0.1:8000)
npm run lint
npm run build
```

### Key environment variables

Backend (`.env`, see `backend/.env.example`): `DATABASE_URL` (or
`DB_HOST`/`DB_PORT`/`DB_NAME`/`DB_USER`/`DB_PASSWORD`), `SECRET_KEY`,
`SESSION_COOKIE_NAME`, `SESSION_TTL_SECONDS`, `FRONTEND_URL`,
`CORS_ORIGINS`, `DEMO_MODE_ENABLED`, and the `SUPERADMIN_EMAIL` /
`SUPERADMIN_PASSWORD` / `SUPERADMIN_FULL_NAME` seed values.
Frontend: `VITE_API_URL`, `VITE_APP_NAME`, `VITE_DEMO_MODE`.

------------------------------------------------------------------------

## Documentation

| Document | Purpose |
|---|---|
| [`docs/MASTER_WORKFLOW.md`](docs/MASTER_WORKFLOW.md) | Master plan: roles & permissions, feature inventory, page/route inventory, end-to-end workflows, landing-page plan, demo-mode plan, superadmin console, API/data-model additions, build roadmap, definition of done |
| [`docs/DEMO_ACCOUNTS.md`](docs/DEMO_ACCOUNTS.md) | Ephemeral demo accounts (40-minute TTL, 50-slot concurrency cap, client-side showcase data), permanent superadmin → admin → user provisioning chain, and the step-by-step removal playbook for selling/white-labeling the app |

Key product rules (details in the master workflow doc):

-   **Demo mode (public host):** anyone can casually sign in as a *Demo
    Admin* or *Demo User* (max **50 concurrent** demo spots); the account is
    **deleted after 40 minutes** (server-enforced) and all showcase data —
    kept only in the visitor's browser — is cleared with it.
-   **Permanent accounts:** only accounts created through the
    **superadmin → admin → user** provisioning chain live permanently.
-   **Removability:** the demo system is flag-gated and isolated in two
    folders; setting `DEMO_MODE_ENABLED=false` and deleting them produces a
    clean demo-free build (see the removal playbook).
-   **Landing page:** a single-page premium marketing site at `/` drives
    visitors into the demo.

------------------------------------------------------------------------

## Table of contents

-   [1. Project vision](#1-project-vision)
-   [2. Goals and non-goals](#2-goals-and-non-goals)
-   [3. Core user journey](#3-core-user-journey)
-   [4. Feature scope](#4-feature-scope)
-   [5. Technology stack](#5-technology-stack)
-   [6. System architecture](#6-system-architecture)
-   [7. Backend architecture](#7-backend-architecture)
-   [8. Frontend architecture](#8-frontend-architecture)
-   [9. Database design](#9-database-design)
-   [10. Security architecture](#10-security-architecture)
-   [11. API design](#11-api-design)
-   [12. Testing strategy](#12-testing-strategy)
-   [13. Privacy and data lifecycle](#13-privacy-and-data-lifecycle)
-   [14. User experience and design
    direction](#14-user-experience-and-design-direction)
-   [15. 12-day development roadmap](#15-12-day-development-roadmap)
-   [16. Repository structure](#16-repository-structure)
-   [17. Local development setup](#17-local-development-setup)
-   [18. Environment configuration](#18-environment-configuration)
-   [19. Database migrations](#19-database-migrations)
-   [20. Running tests and quality
    checks](#20-running-tests-and-quality-checks)
-   [21. Deployment considerations](#21-deployment-considerations)
-   [22. Definition of done](#22-definition-of-done)
-   [23. Future roadmap](#23-future-roadmap)
-   [24. Contributing and project
    principles](#24-contributing-and-project-principles)
-   [25. License](#25-license)

------------------------------------------------------------------------

## 1. Project vision

Small businesses often rely on separate tools to manage customers,
projects, tasks, team members, and invoices. This can lead to fragmented
information, duplicated work, and limited visibility into day-to-day
operations.

BizFlow aims to provide one organized workspace for these essential
workflows.

### Product positioning

BizFlow demonstrates full-stack product engineering through:

-   Secure user authentication and session lifecycle management.
-   Relational data modelling and database migrations.
-   Multi-tenant organization and membership architecture.
-   Backend role-based and object-level authorization.
-   Customer, project, task, and invoice workflows.
-   Dashboard metrics based on real database records.
-   PDF document generation.
-   Security-aware audit history.
-   Authorized data export and account deletion workflows.
-   Automated functional and security testing.

### Product principles

1.  **Security by design:** Authorization and tenant boundaries are
    enforced by the backend, not trusted to the frontend.
2.  **Data integrity:** Relationships, constraints, transactions, and
    validation protect business records.
3.  **Useful simplicity:** The MVP focuses on coherent everyday
    workflows rather than an excessive feature list.
4.  **Maintainability:** Clear separation between API routes, schemas,
    services, data access, and UI features.
5.  **Verifiable quality:** Security claims should be supported by
    automated tests and documented implementation decisions.

------------------------------------------------------------------------

## 2. Goals and non-goals

### MVP goals

-   Let a user register, sign in, and securely manage a session.
-   Let a user create an organization and become its owner.
-   Support organization memberships and at least owner/admin and member
    roles.
-   Let authorized users manage customers, projects, and tasks.
-   Provide a dashboard using real database values.
-   Support basic customer invoices and PDF export where time permits.
-   Record important business and security events.
-   Provide an authorized data export and an account deletion request
    workflow.
-   Demonstrate tenant isolation and object-level authorization through
    tests.

### Explicitly out of scope for the MVP

To protect the 12-day schedule, the initial release will not attempt to
implement:

-   Subscription billing or a payment gateway.
-   Advanced accounting, bookkeeping, or tax automation.
-   Payroll or human-resources management.
-   A drag-and-drop workflow builder.
-   Complex business intelligence or analytics.
-   Native iOS or Android applications.
-   Real-time collaborative editing.
-   AI automation or autonomous business workflows.

These may be considered after the core product is complete and tested.

------------------------------------------------------------------------

## 3. Core user journey

The intended end-to-end workflow is:

1.  A business owner creates a BizFlow account.
2.  The owner creates an organization/workspace.
3.  The owner invites a teammate.
4.  The owner or an authorized member adds a customer.
5.  A project is created and linked to the customer.
6.  Tasks are created, assigned, prioritized, and given due dates.
7.  Team members update task progress according to their permissions.
8.  An authorized user creates an invoice for the customer.
9.  The business reviews dashboard metrics and the activity timeline.
10. An authorized user exports organization data or requests account
    deletion.

The MVP is successful when this journey works end to end with
server-side authorization at every protected step.

------------------------------------------------------------------------

## 4. Feature scope

### 4.1 Authentication and account security

Planned capabilities:

-   User registration.
-   Login and logout.
-   Argon2id password hashing.
-   Secure, revocable server-side sessions.
-   Session expiration.
-   Session listing and individual session revocation.
-   A basic password recovery approach using short-lived, single-use
    tokens.
-   Login and recovery rate limiting.
-   Safe authentication error messages.
-   CSRF protection when using cookie-based browser authentication.

Acceptance criteria:

-   Passwords are never stored in plaintext.
-   Raw session and recovery tokens are not stored in the database.
-   Expired or revoked sessions cannot access private endpoints.
-   Unauthenticated requests cannot access protected business data.
-   Authentication endpoints are protected against abuse.

### 4.2 Organization and team management

Planned capabilities:

-   Create an organization.
-   Assign the creator the owner role.
-   Store explicit organization memberships.
-   Invite teammates using secure, expiring invitation tokens.
-   Accept invitations securely.
-   List organization members.
-   Support owner/admin and member roles.
-   Restrict member-management operations by role.

Acceptance criteria:

-   A user can only access organizations where they have a valid
    membership.
-   The organization owner is explicit in the data model.
-   Invitation tokens are random, single-use, expiring, and stored as
    hashes.
-   A member cannot perform owner-only operations.
-   The system prevents accidental removal or demotion of the final
    owner.

### 4.3 Customer CRM

Planned capabilities:

-   Create, view, and update customers.
-   Archive customers.
-   Search customers by name and relevant contact fields.
-   Filter active and archived customers.
-   Display customer details and related projects/invoices where
    appropriate.

Acceptance criteria:

-   Every customer belongs to an organization.
-   Every read and mutation is scoped to the authenticated user's
    authorized organization.
-   Invalid fields return safe validation errors.
-   Changing a customer ID cannot expose another organization's record.

### 4.4 Projects

Planned capabilities:

-   Create, view, update, and archive projects.
-   Link projects to customers.
-   Track project status.
-   Set start and due dates.
-   Assign authorized team members where supported.
-   Filter projects by status, customer, or date.

Acceptance criteria:

-   Every project belongs to an organization.
-   A linked customer must belong to the same organization.
-   Project access is checked on every protected operation.
-   Project status and date fields are validated.

### 4.5 Tasks

Planned capabilities:

-   Create tasks under projects.
-   Assign tasks to organization members.
-   Set priority and due date.
-   Track task status.
-   Filter by status, assignee, priority, and due date.
-   Identify overdue tasks.

Acceptance criteria:

-   A task's project must belong to the same organization.
-   An assignee must be an authorized member of that organization.
-   Task reads and mutations enforce tenant and object-level
    permissions.
-   Overdue status is derived consistently from due date and completion
    status.

### 4.6 Dashboard

Planned metrics:

-   Active projects.
-   Open tasks.
-   Overdue tasks.
-   Customers.
-   Pending or unpaid invoices, if invoice functionality is implemented.
-   Recent activity.
-   Tasks due soon.
-   Project status distribution.

Acceptance criteria:

-   Metrics are calculated from persisted database records.
-   All dashboard queries are organization-scoped.
-   Empty workspaces show useful empty states.
-   Dashboard counts do not expose another organization's data.

### 4.7 Invoice basics

Planned capabilities:

-   Create an invoice linked to a customer.
-   Store invoice number, issue date, due date, status, and currency.
-   Add multiple invoice line items.
-   Calculate subtotal and total on the backend.
-   Track draft, sent, paid, and overdue states as supported by the
    business rules.
-   Generate a PDF invoice if time permits.

Acceptance criteria:

-   The customer belongs to the same organization as the invoice.
-   Invoice totals are calculated by the backend, not trusted from
    browser input.
-   Monetary values use decimal-safe types such as PostgreSQL `NUMERIC`
    and Python `Decimal`.
-   Invoice numbers are unique within the intended organization scope.
-   PDF generation and download require authorization.
-   Invoice status transitions are validated.

The MVP is not an accounting platform and will not implement payment
processing or advanced tax compliance.

### 4.8 Activity and audit history

Planned event examples:

-   User registered or authenticated.
-   Organization created.
-   Member invited.
-   Membership role changed.
-   Customer created or archived.
-   Project created or updated.
-   Task status changed.
-   Invoice created or status changed.
-   Data export requested.
-   Account deletion requested.

Audit records should contain only the information needed to understand
the event, such as actor, organization, action, target, timestamp, and
safe metadata.

Passwords, session tokens, recovery tokens, and unnecessary customer
content must never be logged.

### 4.9 Privacy controls

Planned capabilities:

-   Authorized organization data export.
-   Account deletion request workflow.
-   Confirmation for destructive actions.
-   Session revocation during account deactivation or deletion.
-   Clear status and user-facing explanation of deletion.
-   Documented retention exceptions and backup lifecycle.

Export scope must be explicit. A user-level export must not silently
become an organization-wide export. Organization-wide export requires
the appropriate permission.

------------------------------------------------------------------------

## 5. Technology stack

The following is the intended stack. Exact library versions should be
pinned in the dependency files when implementation begins.

  -----------------------------------------------------------------------
  Layer                   Technology              Purpose
  ----------------------- ----------------------- -----------------------
  Frontend                React                   Component-based user
                                                  interface

  Frontend tooling        Vite                    Development server and
                                                  build tooling

  Routing                 React Router            Client-side navigation

  Styling                 Tailwind CSS            Responsive design
                                                  system

  API state               TanStack Query          Fetching, caching, and
                                                  mutations

  Forms                   React Hook Form         Form state and
                                                  submission

  Frontend validation     Zod                     Client-side schema
                                                  validation

  Charts                  Recharts                Dashboard
                                                  visualizations

  Icons                   Lucide React            Consistent iconography

  Backend                 Python                  Application language

  API framework           FastAPI                 HTTP API and dependency
                                                  injection

  Validation              Pydantic                Request and response
                                                  schemas

  ORM                     SQLAlchemy              Relational data access

  Database                PostgreSQL              Persistent relational
                                                  storage

  Migrations              Alembic                 Version-controlled
                                                  schema changes

  Password hashing        Argon2id                Password protection

  Testing                 Pytest and HTTPX        Automated backend tests

  PDF                     ReportLab               Invoice PDF generation

  Optional shared state   Redis                   Distributed rate
                                                  limiting and caching
  -----------------------------------------------------------------------

The frontend is not an authorization boundary. All security-sensitive
validation and permission checks must happen on the backend.

------------------------------------------------------------------------

## 6. System architecture

``` text
                         BIZFLOW
                            |
             +--------------+--------------+
             |                             |
       React Frontend                 FastAPI Backend
             |                             |
      React Router                 API Routes / v1
      TanStack Query                       |
      React Hook Form                Authentication
      Reusable UI                    Authorization
             |                       Pydantic Schemas
             |                       Service Layer
             |                       Audit Events
             |                             |
             +---- HTTPS / JSON ------------+
                                           |
                                    SQLAlchemy ORM
                                           |
                                      PostgreSQL
                                           |
                                  Alembic Migrations
```

### Request lifecycle

1.  The browser sends a request to the API.
2.  Authentication middleware or dependencies validate the session.
3.  The backend resolves the user's active organization membership.
4.  The endpoint or service checks the required role and object-level
    permission.
5.  The service performs organization-scoped database operations.
6.  Database constraints and transactions protect integrity.
7.  Important actions produce safe audit events.
8.  The API returns a validated response that does not expose sensitive
    internal fields.

### Tenant context

The active organization must be resolved and verified server-side. A
client-supplied `organization_id` may be used as a workspace selection
hint, but it must never grant access by itself.

------------------------------------------------------------------------

## 7. Backend architecture

The backend should use a layered structure with clear responsibilities.

-   **API routes:** HTTP concerns, request parsing, response codes, and
    dependency wiring.
-   **Schemas:** Pydantic request and response validation.
-   **Services:** Business rules, authorization decisions, and
    transaction boundaries.
-   **Repositories/data access:** Reusable, organization-scoped database
    queries where useful.
-   **Models:** SQLAlchemy table mappings and relationships.
-   **Dependencies:** Database sessions, authenticated users,
    organization membership, and permission requirements.
-   **Core:** Configuration, security primitives, database setup, rate
    limiting, and exception handling.

Avoid putting all business logic directly into route functions. Avoid
duplicating authorization rules across endpoints.

### Suggested backend structure

``` text
backend/
├── app/
│   ├── main.py
│   ├── core/
│   │   ├── config.py
│   │   ├── database.py
│   │   ├── security.py
│   │   ├── rate_limit.py
│   │   └── exceptions.py
│   ├── models/
│   │   ├── user.py
│   │   ├── organization.py
│   │   ├── membership.py
│   │   ├── invitation.py
│   │   ├── customer.py
│   │   ├── project.py
│   │   ├── task.py
│   │   ├── invoice.py
│   │   ├── invoice_item.py
│   │   ├── session.py
│   │   ├── audit_log.py
│   │   └── export_job.py
│   ├── schemas/
│   ├── api/
│   │   └── v1/
│   │       ├── auth.py
│   │       ├── organizations.py
│   │       ├── members.py
│   │       ├── invitations.py
│   │       ├── customers.py
│   │       ├── projects.py
│   │       ├── tasks.py
│   │       ├── invoices.py
│   │       ├── dashboard.py
│   │       ├── activity.py
│   │       └── privacy.py
│   ├── services/
│   ├── repositories/
│   ├── dependencies/
│   └── utils/
├── migrations/
├── tests/
├── requirements.txt
├── alembic.ini
└── .env.example
```

This is a suggested structure, not a requirement to create empty files
for every module on the first day.

------------------------------------------------------------------------

## 8. Frontend architecture

Organize the frontend by product feature so that each area owns its
pages, components, hooks, and API interactions.

### Suggested frontend structure

``` text
frontend/
├── public/
├── src/
│   ├── app/
│   │   ├── router.jsx
│   │   └── providers.jsx
│   ├── components/
│   │   ├── ui/
│   │   ├── layout/
│   │   ├── forms/
│   │   └── feedback/
│   ├── features/
│   │   ├── auth/
│   │   ├── dashboard/
│   │   ├── customers/
│   │   ├── projects/
│   │   ├── tasks/
│   │   ├── team/
│   │   ├── invoices/
│   │   ├── activity/
│   │   └── settings/
│   ├── hooks/
│   ├── lib/
│   │   ├── api.js
│   │   └── validators.js
│   ├── styles/
│   └── main.jsx
├── package.json
└── vite.config.js
```

### Frontend principles

-   Use a shared API client with consistent error handling.
-   Keep server state in TanStack Query rather than duplicating it
    unnecessarily.
-   Validate forms for usability, while always validating again on the
    backend.
-   Hide unavailable actions for clarity, but never rely on hidden
    buttons for security.
-   Include loading, error, empty, and success states.
-   Use reusable components for tables, dialogs, badges, forms, and
    notifications.
-   Make core workflows responsive on desktop, tablet, and mobile.

------------------------------------------------------------------------

## 9. Database design

### Initial entities

  Entity            Responsibility
  ----------------- --------------------------------------------
  `users`           User identity and password hash
  `organizations`   Business workspace
  `memberships`     User-to-organization relationship and role
  `invitations`     Pending organization invitations
  `customers`       Organization-owned customer records
  `projects`        Organization-owned projects
  `tasks`           Tasks belonging to projects
  `invoices`        Invoice headers and status
  `invoice_items`   Individual invoice lines
  `sessions`        Hashed session token and lifecycle data
  `audit_logs`      Business and security event history
  `export_jobs`     Data export request and processing status

### Relationship overview

``` mermaid
erDiagram
    USERS ||--o{ MEMBERSHIPS : has
    ORGANIZATIONS ||--o{ MEMBERSHIPS : contains
    ORGANIZATIONS ||--o{ INVITATIONS : creates
    ORGANIZATIONS ||--o{ CUSTOMERS : owns
    ORGANIZATIONS ||--o{ PROJECTS : owns
    CUSTOMERS ||--o{ PROJECTS : relates_to
    PROJECTS ||--o{ TASKS : contains
    USERS ||--o{ TASKS : assigned_to
    ORGANIZATIONS ||--o{ INVOICES : owns
    CUSTOMERS ||--o{ INVOICES : receives
    INVOICES ||--o{ INVOICE_ITEMS : contains
    USERS ||--o{ SESSIONS : has
    ORGANIZATIONS ||--o{ AUDIT_LOGS : records
```

### Database rules

1.  Every tenant-owned record must have an `organization_id`.
2.  Memberships should have a unique constraint on
    `(organization_id, user_id)`.
3.  Use foreign keys for relational integrity.
4.  Where practical, use composite foreign keys that include
    `organization_id` to prevent cross-tenant relationships.
5.  Add indexes for common organization-scoped filters and joins.
6.  Use PostgreSQL `NUMERIC` for money and Python `Decimal` for
    calculations.
7.  Store timestamps consistently in UTC.
8.  Use database transactions for multi-record operations.
9.  Use archival or soft deletion where business retention requires it.
10. Do not expose password hashes, session hashes, invitation token
    hashes, or internal security fields through response schemas.

PostgreSQL Row-Level Security may be considered as an additional
defense-in-depth control. It does not replace backend authorization or
correctly scoped queries.

------------------------------------------------------------------------

## 10. Security architecture

Security is a primary project requirement, not an optional enhancement.

### 10.1 Threats to address

The implementation and tests should explicitly consider:

-   Unauthorized access to private endpoints.
-   Cross-organization data exposure.
-   Insecure direct object references (IDOR) and broken object-level
    authorization (BOLA).
-   Privilege escalation through role or organization manipulation.
-   Session theft and session fixation.
-   Cross-site request forgery (CSRF).
-   Brute-force login and invitation abuse.
-   Unsafe input and mass assignment.
-   SQL injection.
-   Sensitive data leakage through logs or errors.
-   Unauthorized exports and destructive operations.

### 10.2 Password security

-   Use Argon2id through a maintained password-hashing library.
-   Use library-supported parameters appropriate for the deployment
    environment.
-   Never encrypt passwords reversibly or store plaintext passwords.
-   Revisit hashing parameters as hardware and recommendations change.

### 10.3 Session management

Recommended browser authentication approach:

-   Generate a cryptographically secure, opaque random session token.
-   Send it through an `HttpOnly` cookie.
-   Store only a cryptographic hash of the token in PostgreSQL.
-   Set an explicit expiration time.
-   Support revocation and logout.
-   Rotate sessions after authentication and sensitive privilege
    changes.
-   Use `Secure` and an appropriate `SameSite` policy in production.
-   Use HTTPS in production.
-   Keep local development cookie settings separate from production
    settings.

A cookie configuration may look like this in production:

``` python
response.set_cookie(
    key="bizflow_session",
    value=session_token,
    httponly=True,
    secure=True,
    samesite="lax",
    max_age=3600,
    path="/",
)
```

This is an illustrative configuration. Cookie domain, lifetime, SameSite
policy, and CSRF design must be selected for the actual deployment
topology.

### 10.4 Tenant isolation and IDOR/BOLA prevention

Never retrieve a tenant-owned object using its ID alone.

Unsafe pattern:

``` python
customer = db.query(Customer).filter(
    Customer.id == customer_id
).first()
```

Safer pattern:

``` python
customer = db.query(Customer).filter(
    Customer.id == customer_id,
    Customer.organization_id == verified_organization_id,
).first()
```

`verified_organization_id` must come from authenticated, server-verified
membership context. It must not be trusted merely because the client
submitted it.

Apply the same principle to customers, projects, tasks, invoices,
exports, and every other tenant-owned resource.

For relationships, verify that linked records belong to the same
organization. For example, a task's project and assignee must be valid
within the task's organization.

Return a consistent non-disclosing response, such as `404 Not Found`,
when the application should not reveal whether another tenant's object
exists.

### 10.5 Role-based access control

Initial roles:

-   **Owner:** Full organization control, including ownership-sensitive
    operations.
-   **Admin:** Organization administration within explicitly defined
    limits.
-   **Member:** Access to permitted day-to-day business workflows.

Example permission matrix:

  Operation                     Owner                    Admin            Member
  --------------------------- ------- ------------------------ -----------------
  View workspace                  Yes                      Yes               Yes
  Manage members                  Yes   Yes, subject to policy                No
  Manage workspace settings       Yes                  Limited                No
  Create customers                Yes                      Yes               Yes
  Create projects                 Yes                      Yes               Yes
  Assign tasks                    Yes                      Yes   Based on policy
  Create invoices                 Yes                      Yes   Based on policy
  Export organization data        Yes            If authorized                No
  Delete organization             Yes                       No                No

The exact policy must be implemented centrally and tested. Frontend
visibility is not an authorization control.

### 10.6 CSRF, CORS, and browser security

For cookie-based authentication:

-   Use an appropriate CSRF token strategy for state-changing requests.
-   Validate request origin where appropriate.
-   Restrict CORS to explicitly configured frontend origins.
-   Do not combine wildcard origins with credentialed requests.
-   Use HTTPS in production.
-   Configure suitable security headers, including a Content Security
    Policy where compatible.
-   Avoid unsafe HTML rendering and validate untrusted input.

### 10.7 Rate limiting

Protect at least:

-   Registration.
-   Login.
-   Password recovery.
-   Invitation creation and acceptance where appropriate.
-   Sensitive account operations.

Use a shared store such as Redis when multiple application workers or
instances are deployed. In-memory counters alone are not sufficient for
distributed production deployments.

### 10.8 Audit logging

Record security-relevant and important business events with minimal,
structured metadata.

Suggested event names:

``` text
USER_REGISTERED
USER_LOGIN
USER_LOGOUT
ORGANIZATION_CREATED
MEMBER_INVITED
MEMBER_ROLE_UPDATED
CUSTOMER_CREATED
CUSTOMER_ARCHIVED
PROJECT_CREATED
TASK_STATUS_UPDATED
INVOICE_CREATED
INVOICE_STATUS_UPDATED
DATA_EXPORT_REQUESTED
ACCOUNT_DELETION_REQUESTED
```

Audit events should be protected from ordinary user modification. Do not
log passwords, raw tokens, recovery secrets, or unnecessary customer
content.

### 10.9 Input and database safety

-   Validate request bodies with Pydantic.
-   Use SQLAlchemy parameterized queries and avoid unsafe dynamic SQL.
-   Apply database constraints in addition to application validation.
-   Use explicit response schemas to prevent sensitive-field exposure.
-   Use transactions for operations that change multiple related
    records.
-   Avoid mass assignment by explicitly selecting fields users may
    update.

### 10.10 Security configuration and secrets

-   Keep secrets in environment variables or a managed secret store.
-   Commit only `.env.example`, never a real `.env`.
-   Use separate development and production configurations.
-   Avoid returning stack traces or internal database errors to clients.
-   Review dependency vulnerabilities before release.

------------------------------------------------------------------------

## 11. API design

Use a versioned API prefix:

``` text
/api/v1
```

Suggested initial endpoints:

  Method   Endpoint                             Purpose
  -------- ------------------------------------ --------------------------
  POST     `/auth/register`                     Register a user
  POST     `/auth/login`                        Authenticate
  POST     `/auth/logout`                       Revoke current session
  GET      `/auth/me`                           Get current user
  GET      `/auth/sessions`                     List active sessions
  DELETE   `/auth/sessions/{session_id}`        Revoke a session
  POST     `/organizations`                     Create organization
  GET      `/organizations/current`             Get current workspace
  GET      `/members`                           List members
  POST     `/invitations`                       Invite a teammate
  POST     `/invitations/accept`                Accept invitation
  GET      `/customers`                         List customers
  POST     `/customers`                         Create customer
  GET      `/customers/{customer_id}`           Get customer
  PATCH    `/customers/{customer_id}`           Update customer
  POST     `/customers/{customer_id}/archive`   Archive customer
  GET      `/projects`                          List projects
  POST     `/projects`                          Create project
  PATCH    `/projects/{project_id}`             Update project
  GET      `/tasks`                             List tasks
  POST     `/tasks`                             Create task
  PATCH    `/tasks/{task_id}`                   Update task
  GET      `/dashboard/summary`                 Get dashboard metrics
  GET      `/invoices`                          List invoices
  POST     `/invoices`                          Create invoice
  GET      `/invoices/{invoice_id}`             Get invoice
  GET      `/invoices/{invoice_id}/pdf`         Download invoice PDF
  PATCH    `/invoices/{invoice_id}/status`      Update invoice status
  GET      `/activity`                          List activity
  POST     `/privacy/export`                    Request data export
  POST     `/privacy/deletion`                  Request account deletion

The endpoint list is a design target. Implemented routes, request
schemas, permissions, and response codes must be documented as the API
evolves.

### API conventions

-   Use appropriate HTTP methods and status codes.
-   Validate all request input.
-   Use pagination for list endpoints.
-   Apply tenant scoping to every tenant-owned resource.
-   Use consistent error response structures.
-   Do not return internal exception details.
-   Document authentication and permission requirements.

------------------------------------------------------------------------

## 12. Testing strategy

Security must be demonstrated through tests, not only described in
documentation.

### Suggested testing tools

-   Pytest.
-   FastAPI TestClient or HTTPX.
-   pytest-cov.
-   A dedicated PostgreSQL test database.
-   Test fixtures or factories for users, organizations, memberships,
    and records.

### Required security tests

  Test scenario                                     Expected outcome
  ------------------------------------------------- --------------------------
  Unauthenticated customer request                  `401 Unauthorized`
  Unauthenticated project request                   `401 Unauthorized`
  Organization A reads Organization B customer      Denied
  Organization A modifies Organization B project    Denied
  Organization A modifies Organization B task       Denied
  Organization A downloads Organization B invoice   Denied
  Member performs owner-only action                 `403 Forbidden`
  Malformed request                                 Safe validation response
  Expired session                                   `401 Unauthorized`
  Revoked session                                   `401 Unauthorized`
  Excessive login attempts                          `429 Too Many Requests`
  Unauthorized organization export                  Denied
  Reused invitation token                           Denied

### Tenant isolation test design

A meaningful test should:

1.  Create Organization A and Organization B.
2.  Create a user who belongs to Organization A.
3.  Create records owned by Organization B.
4.  Authenticate as the Organization A user.
5.  Attempt to read and modify Organization B records using their IDs.
6.  Verify that no protected data is returned or changed.

Repeat this approach for customers, projects, tasks, invoices, and
exports.

### Suggested test files

``` text
backend/tests/
├── conftest.py
├── test_auth.py
├── test_sessions.py
├── test_tenant_isolation.py
├── test_permissions.py
├── test_customers.py
├── test_projects.py
├── test_tasks.py
├── test_invoices.py
├── test_invitations.py
├── test_privacy.py
└── test_rate_limits.py
```

### Additional quality checks

Consider adding:

-   Ruff for Python linting and formatting.
-   Bandit for Python security checks.
-   pip-audit for Python dependency vulnerabilities.
-   npm audit for frontend dependency vulnerabilities.
-   Gitleaks for accidental secret detection.
-   Coverage reporting for the automated test suite.

These tools support quality assurance but do not replace manual security
review or authorization tests.

------------------------------------------------------------------------

## 13. Privacy and data lifecycle

BizFlow should collect and retain only the information needed to provide
its workflows.

### Data export

-   Require authentication and appropriate authorization.
-   Define whether the export is user-scoped or organization-scoped.
-   Include only data within the authorized scope.
-   Protect generated export files.
-   Avoid public or guessable download URLs.
-   Set a retention period for generated exports.
-   Record the export request as an audit event.

### Account deletion

The initial workflow should:

1.  Require authentication and confirmation.
2.  Explain the effect on the user's account and memberships.
3.  Revoke active sessions.
4.  Handle organization ownership and shared records safely.
5.  Record the request and processing status.
6.  Apply documented deletion or anonymization rules.
7.  Explain any legal, operational, or backup retention constraints.

Account deletion must not accidentally delete shared organization
records that other authorized members still need. Ownership transfer or
organization-level deletion should be treated as a separate, explicitly
authorized operation.

------------------------------------------------------------------------

## 14. User experience and design direction

BizFlow should look like a polished, modern SaaS product while remaining
easy to use.

### Suggested visual direction

-   Primary palette: deep blue or indigo.
-   Background: soft neutral grey.
-   Surfaces: clean cards with subtle borders.
-   Typography: Inter or a similar readable sans-serif.
-   Icons: Lucide.
-   Layout: collapsible sidebar and responsive content area.
-   Components: consistent buttons, inputs, tables, dialogs, and badges.
-   Charts: restrained, readable dashboard visualizations.

### Main navigation

``` text
BIZFLOW

OVERVIEW
  Dashboard

WORKSPACE
  Customers
  Projects
  Tasks
  Invoices

TEAM
  Members
  Invitations

INSIGHTS
  Activity

SETTINGS
  Profile
  Organization
  Security
  Privacy & Data
```

### Product-quality details

-   Global search that returns useful results.
-   Searchable and paginated tables.
-   Filters for status, priority, dates, and customers.
-   Loading skeletons.
-   Empty states with clear next actions.
-   Toast notifications.
-   Confirmation dialogs for destructive actions.
-   Clear validation messages.
-   Responsive mobile navigation.
-   Accessible form labels and keyboard interactions.
-   Useful not-found and unauthorized pages.

Premium-quality UX refers to the quality of the product experience; it
does not imply a paid subscription tier.

------------------------------------------------------------------------

## 15. 12-day development roadmap

**Time budget:** Approximately 3--4 hours per day, for 36--48 total
development hours.

  -----------------------------------------------------------------------
  Day                     Focus                   Deliverables
  ----------------------- ----------------------- -----------------------
  1                       Project foundation      React, FastAPI,
                                                  PostgreSQL, SQLAlchemy,
                                                  Alembic, environment
                                                  configuration, health
                                                  check

  2                       Authentication          User model, Argon2id,
                                                  registration, login,
                                                  secure sessions,
                                                  logout, expiry

  3                       Organizations and       Organizations,
                          permissions             memberships, roles,
                                                  tenant context,
                                                  authorization
                                                  dependencies

  4                       Customer CRM            Customer CRUD, archive,
                                                  search, filtering,
                                                  tenant-scoped queries

  5                       Projects and tasks      Project CRUD, customer
                                                  relationships, task
                                                  assignment, statuses,
                                                  due dates

  6                       Dashboard and activity  Database-backed
                                                  metrics, recent
                                                  activity, audit event
                                                  creation

  7                       Invoices                Invoice models, line
                                                  items, Decimal
                                                  calculations, status
                                                  handling, basic PDF

  8                       Frontend polish         Responsive dashboard,
                                                  navigation, forms,
                                                  tables, filters,
                                                  loading and empty
                                                  states

  9                       Team and settings       Invitations, membership
                                                  management, profile and
                                                  workspace settings,
                                                  session management

  10                      Privacy and hardening   Export workflow,
                                                  deletion request, CSRF,
                                                  CORS, rate limiting,
                                                  security headers

  11                      Security and            Tenant isolation,
                          integration testing     IDOR/BOLA, RBAC,
                                                  session, validation,
                                                  and rate-limit tests

  12                      Documentation and       Final QA, README,
                          release                 architecture/security
                                                  docs, deployment
                                                  configuration,
                                                  screenshots
  -----------------------------------------------------------------------

### Daily work routine

A suggested 3.5-hour session:

  Activity                                Time
  ------------------------------ -------------
  Review the day's goal             20 minutes
  Implementation                   120 minutes
  Testing and debugging             45 minutes
  Git commit and documentation      25 minutes

### Scope management

If a feature takes longer than expected:

1.  Preserve authentication and tenant isolation.
2.  Complete the essential customer, project, and task workflows.
3.  Preserve backend authorization and automated security tests.
4.  Simplify optional UI features.
5.  Defer nonessential extras rather than weakening security.

The schedule is an MVP target, not a guarantee of production readiness.

------------------------------------------------------------------------

## 16. Repository structure

Suggested repository layout:

``` text
bizflow/
├── frontend/
│   ├── public/
│   ├── src/
│   ├── package.json
│   └── vite.config.js
├── backend/
│   ├── app/
│   ├── migrations/
│   ├── tests/
│   ├── requirements.txt
│   └── alembic.ini
├── docs/
│   ├── MASTER_WORKFLOW.md
│   ├── DEMO_ACCOUNTS.md
│   ├── ARCHITECTURE.md
│   ├── SECURITY.md
│   ├── DATABASE.md
│   ├── API.md
│   └── DEVELOPMENT.md
├── screenshots/
├── .env.example
├── .gitignore
├── docker-compose.yml
├── README.md
└── LICENSE
```

Add files as they become useful; avoid creating empty documentation or
module files solely to match the diagram.

------------------------------------------------------------------------

## 17. Local development setup

### Prerequisites

Install the following before starting:

-   Python 3.11 or later.
-   Node.js LTS and npm.
-   PostgreSQL.
-   Git.

### 17.1 Clone the repository

``` bash
git clone <your-repository-url>
cd bizflow
```

### 17.2 Configure PostgreSQL

Create a local PostgreSQL database and a development database user with
only the privileges needed by the application.

Example database name:

``` text
bizflow_dev
```

Keep local credentials in an ignored `.env` file.

### 17.3 Backend setup

``` bash
cd backend

python -m venv .venv
```

Activate the environment.

Windows PowerShell:

``` powershell
.venv\Scripts\Activate.ps1
```

Linux/macOS:

``` bash
source .venv/bin/activate
```

Install dependencies:

``` bash
pip install -r requirements.txt
```

Copy and configure the backend environment file according to the
project's actual configuration.

Run migrations:

``` bash
alembic upgrade head
```

Start FastAPI:

``` bash
uvicorn app.main:app --reload
```

The local API will normally be available at:

``` text
http://localhost:8000
```

FastAPI interactive documentation:

``` text
http://localhost:8000/docs
```

### 17.4 Frontend setup

In a separate terminal:

``` bash
cd frontend
npm install
npm run dev
```

The Vite development server normally runs at:

``` text
http://localhost:5173
```

Configure the frontend API base URL to point to the local backend.

### 17.5 Development notes

-   Use separate development and production settings.
-   Never commit local credentials.
-   Apply migrations rather than manually changing a shared database
    schema.
-   Keep the frontend and backend origins explicit.
-   Configure cookie and CSRF behaviour for the local development
    topology.

Commands and paths may be adjusted as the repository is implemented.

------------------------------------------------------------------------

## 18. Environment configuration

The backend `.env.example` may include:

``` env
APP_ENV=development
APP_NAME=BizFlow
DATABASE_URL=postgresql+psycopg://user:password@localhost:5432/bizflow_dev

SECRET_KEY=replace-with-a-random-development-secret

FRONTEND_URL=http://localhost:5173
CORS_ORIGINS=http://localhost:5173

SESSION_TTL_SECONDS=3600
SESSION_COOKIE_NAME=bizflow_session

REDIS_URL=
```

The actual application configuration must match the variables used in
code.

Important rules:

-   Never commit a real `.env` file.
-   Generate secrets using a cryptographically secure method.
-   Use a managed secret store or hosting-provider environment variables
    in production.
-   Do not reuse development secrets in production.
-   Use a restricted database account.
-   Validate required configuration at application startup.
-   Do not print secrets in logs or error messages.

------------------------------------------------------------------------

## 19. Database migrations

Use Alembic to version database schema changes.

Typical workflow:

``` bash
alembic revision --autogenerate -m "create initial schema"
alembic upgrade head
```

Inspect autogenerated migrations before applying them. Autogeneration is
not a substitute for reviewing constraints, indexes, data migrations,
and destructive changes.

Useful commands:

``` bash
alembic current
alembic history
alembic downgrade -1
```

Use migrations to ensure a new environment can reproduce the database
schema consistently.

------------------------------------------------------------------------

## 20. Running tests and quality checks

From the backend directory:

``` bash
pytest
```

Run with coverage:

``` bash
pytest --cov=app --cov-report=term-missing
```

Run Python linting if Ruff is configured:

``` bash
ruff check .
ruff format --check .
```

Run additional checks when configured:

``` bash
bandit -r app
pip-audit
```

From the frontend directory:

``` bash
npm run build
npm audit
```

The final CI workflow should run the automated test suite and relevant
quality checks before changes are merged.

------------------------------------------------------------------------

## 21. Deployment considerations

Possible hosting choices include:

-   **Frontend:** Vercel or another static frontend host.
-   **Backend:** Render, Railway, or a comparable Python application
    host.
-   **Database:** Managed PostgreSQL.
-   **Rate limiting:** Redis or another shared rate-limit store.
-   **File storage:** Private object storage if generated exports or
    documents need persistent storage.

### Production checklist

-   [ ] Production PostgreSQL database configured.
-   [ ] Migrations applied successfully.
-   [ ] HTTPS enabled.
-   [ ] Secure cookie settings enabled.
-   [ ] CSRF protection configured and tested.
-   [ ] CORS restricted to approved origins.
-   [ ] Rate limiting enabled.
-   [ ] Secrets stored outside source control.
-   [ ] Error responses do not leak internals.
-   [ ] Logs exclude secrets and sensitive payloads.
-   [ ] Database backup and restore process considered.
-   [ ] Health checks configured.
-   [ ] Security and tenant-isolation tests pass.
-   [ ] Export files are protected and have a retention policy.

A successful deployment does not by itself mean the application has been
security-audited. Production readiness requires configuration review,
testing, monitoring, backup planning, and security assessment.

------------------------------------------------------------------------

## 22. Definition of done

The MVP should not be considered complete until the following essential
workflows work.

### Core product

-   [ ] A user can register and log in.
-   [ ] A user can create an organization.
-   [ ] The creator becomes the explicit organization owner.
-   [ ] A teammate can be invited and added securely.
-   [ ] Authorized users can create and manage customers.
-   [ ] Authorized users can create projects and tasks.
-   [ ] Tasks can be assigned to valid organization members.
-   [ ] Dashboard metrics come from real database records.
-   [ ] Basic invoices can be created and totals calculated safely.
-   [ ] Important actions appear in the activity history.
-   [ ] Privacy workflows are authorized and documented.

### Security

-   [ ] Passwords use Argon2id.
-   [ ] Sessions expire and can be revoked.
-   [ ] Unauthenticated requests cannot access private endpoints.
-   [ ] Tenant-owned queries are organization-scoped.
-   [ ] Cross-organization access tests pass.
-   [ ] Owner/admin/member restrictions are enforced on the backend.
-   [ ] CSRF protection is implemented for cookie-authenticated
    mutations.
-   [ ] Login and invitation endpoints are rate-limited.
-   [ ] Invalid input returns safe validation errors.
-   [ ] Sensitive information is excluded from logs.
-   [ ] Data exports are restricted to the authorized scope.
-   [ ] Destructive operations require appropriate authorization and
    confirmation.

### Product quality

-   [ ] Main workflows work in the React frontend.
-   [ ] Loading, error, empty, and success states are present.
-   [ ] Core screens are responsive.
-   [ ] PDF generation and download are protected if implemented.
-   [ ] Database migrations work from a clean database.
-   [ ] Setup documentation is accurate.
-   [ ] The repository contains no committed secrets.

------------------------------------------------------------------------

## 23. Future roadmap

Potential improvements after the MVP:

-   Email notifications and reminders.
-   Calendar integrations.
-   More granular organization permissions.
-   Enhanced audit history and security reporting.
-   Scheduled data exports.
-   Improved reporting and analytics.
-   PostgreSQL Row-Level Security as additional defense in depth.
-   Automated backup and recovery tooling.
-   Additional accessibility improvements.
-   More comprehensive end-to-end frontend tests.

Future features should be added only after the core business workflows
and security boundaries are reliable.

------------------------------------------------------------------------

## 24. Contributing and project principles

During development:

1.  Make small, meaningful commits.
2.  Use descriptive branch and commit names.
3.  Add or update tests when changing business or authorization logic.
4.  Create an Alembic migration for every database schema change.
5.  Keep secrets and personal data out of commits and logs.
6.  Update documentation when architecture or setup changes.
7.  Review tenant scoping and permission checks in every protected
    endpoint.
8.  Prefer readable, maintainable code over unnecessary abstraction.

Example commit messages:

``` text
chore: initialize project structure
feat(auth): implement secure session authentication
feat(organizations): add membership and role management
feat(customers): implement tenant-scoped customer CRUD
feat(projects): add project and task workflows
feat(dashboard): add organization metrics
feat(invoices): implement invoice creation and PDF export
test(security): add cross-tenant access tests
docs: complete setup and architecture documentation
```

------------------------------------------------------------------------

## 25. License

Choose and add a license before publishing the repository. Until a
license file is added, do not assume that the code is available for
unrestricted reuse.

------------------------------------------------------------------------

**BizFlow --- One workspace. Every business workflow.**
