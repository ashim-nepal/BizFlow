"""Phase 2 backend smoke tests (T-243 - T-265).

Run from backend/:  .venv/Scripts/python test.py

Covers: member role updates + final-owner protection, invitation lifecycle,
customer detail/archive/pagination, project CRUD/archive/filters, invoice
PDF, org-scoped activity, privacy export/delete, mass-assignment rejects,
bounded pagination, security headers, audit redaction and export retention.
Creates temporary workspace data against the configured database and
cleans the workspaces up at the end.
"""

import os
import sys
import uuid as uuid_module
from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import delete

from app.core.config import settings
from app.core.database import SessionLocal
from app.main import app
from app.models import AuditLog, ExportJob, User
from app.models.base import utcnow
from app.services.audit import write_audit
from app.services.privacy import purge_expired_exports
from app.core.storage import storage_root, write_private

BASE = "/api/v1"
TAG = uuid_module.uuid4().hex[:8]
B_EMAIL = f"smoke-b-{TAG}@example.test"
C_EMAIL = f"smoke-revoke-{TAG}@example.test"
INVITE_LOGIN_EMAIL = "ashim@biz.com"

passed: list[str] = []
failed: list[str] = []


def check(name: str, cond: bool, detail: str = "") -> None:
    if cond:
        passed.append(name)
        print(f"  PASS  {name}")
    else:
        failed.append(name)
        print(f"  FAIL  {name}" + (f" -- {detail}" if detail else ""))


def csrf_headers(client: TestClient) -> dict:
    r = client.get(f"{BASE}/auth/csrf")
    return {"X-CSRF-Token": r.json()["token"]}


def call(
    client: TestClient,
    method: str,
    path: str,
    *,
    org: str | None = None,
    headers: dict | None = None,
    json=None,
    params: dict | None = None,
):
    hdrs = dict(headers or {})
    if org is not None:
        hdrs["X-Organization-Id"] = str(org)
    if method.upper() in ("POST", "PUT", "PATCH", "DELETE"):
        hdrs.setdefault("X-CSRF-Token", csrf_headers(client)["X-CSRF-Token"])
    return client.request(
        method, f"{BASE}{path}", headers=hdrs, json=json, params=params
    )


def main() -> int:
    s = TestClient(app)  # superadmin / owner client
    b = TestClient(app)  # invited member client
    anon = TestClient(app)  # no session (public preview / login-required)

    # ---------------------------------------------------------------- setup
    print("== setup ==")
    r = s.post(
        f"{BASE}/auth/login",
        headers=csrf_headers(s),
        json={"email": settings.superadmin_email, "password": settings.superadmin_password},
    )
    check("superadmin login", r.status_code == 200, f"{r.status_code} {r.text[:200]}")
    s_user_id = r.json()["user"]["id"]

    r = call(s, "POST", "/organizations", json={"name": f"Smoke P2 One {TAG}"})
    check("create workspace one", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    org1 = r.json()["id"]

    r = call(s, "POST", "/organizations", json={"name": f"Smoke P2 Two {TAG}"})
    check("create workspace two", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    org2 = r.json()["id"]

    # ------------------------------------------------------- invitations
    print("== invitations (T-244/T-245/T-246) ==")
    r = call(s, "POST", "/invitations", org=org1, json={"email": B_EMAIL, "role": "member"})
    check("invite new member", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    invite1 = r.json()
    token1 = invite1["token"]
    check("invite returns url", invite1["invite_url"].endswith(f"/invite/{token1}"))

    r = call(s, "POST", f"/invitations/{invite1['id']}/resend", org=org1)
    check("resend invitation", r.status_code == 200, f"{r.status_code} {r.text[:200]}")
    token2 = r.json()["token"]
    check("resend rotates token", token2 != token1)

    r = anon.get(f"{BASE}/invitations/preview", params={"token": token1})
    check("old token invalid after resend", r.status_code == 404, f"{r.status_code}")

    r = anon.get(f"{BASE}/invitations/preview", params={"token": token2})
    check(
        "preview shows workspace + registration",
        r.status_code == 200
        and r.json()["requires_registration"] is True
        and r.json()["organization_name"].startswith("Smoke P2 One"),
        f"{r.status_code} {r.text[:200]}",
    )

    r = call(
        b,
        "POST",
        "/invitations/accept",
        json={"token": token2, "full_name": "Smoke Bee", "password": "smoke-pass-123"},
    )
    check("accept creates account + session", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    b_user_id = r.json()["user"]["id"]
    b_memberships = r.json()["memberships"]
    b_org_ids = {m["organization_id"] for m in b_memberships}
    check("accept attaches invited workspace", org1 in b_org_ids, str(b_org_ids))
    personal_org = (b_org_ids - {org1}).pop() if (b_org_ids - {org1}) else None
    check("accept provisions personal workspace", personal_org is not None)

    r = call(b, "POST", "/invitations/accept", json={"token": token2})
    check("second accept rejected", r.status_code == 409, f"{r.status_code}")

    r = call(s, "GET", "/invitations", org=org1, params={"status": "accepted"})
    check(
        "list shows accepted invitation",
        r.status_code == 200
        and any(i["email"] == B_EMAIL and i["status"] == "accepted" for i in r.json()["items"]),
        f"{r.status_code} {r.text[:200]}",
    )

    r = call(s, "POST", "/invitations", org=org1, json={"email": B_EMAIL})
    check("re-invite active member rejected", r.status_code == 409, f"{r.status_code}")

    r = call(s, "POST", "/invitations", org=org1, json={"email": C_EMAIL})
    check("invite second address", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    revoke_id = r.json()["id"]
    revoke_token = r.json()["token"]
    r = call(s, "DELETE", f"/invitations/{revoke_id}", org=org1)
    check("revoke invitation", r.status_code == 200, f"{r.status_code} {r.text[:200]}")
    r = anon.get(f"{BASE}/invitations/preview", params={"token": revoke_token})
    check(
        "revoked token preview is 410",
        r.status_code == 410 and r.json()["error"]["code"] == "INVITATION_REVOKED",
        f"{r.status_code} {r.text[:200]}",
    )
    r = call(s, "GET", "/invitations", org=org1, params={"status": "revoked"})
    check(
        "revoked invitation listed",
        r.status_code == 200 and any(i["id"] == revoke_id for i in r.json()["items"]),
        f"{r.status_code}",
    )

    r = call(s, "POST", "/invitations", org=org1, json={"email": INVITE_LOGIN_EMAIL})
    check("invite existing user", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    login_invite_token = r.json()["token"]
    login_invite_id = r.json()["id"]
    r = call(
        anon,
        "POST",
        "/invitations/accept",
        json={"token": login_invite_token, "full_name": "Nope", "password": "smoke-pass-123"},
    )
    check(
        "accept without login blocked for existing account",
        r.status_code == 401 and r.json()["error"]["code"] == "INVITE_LOGIN_REQUIRED",
        f"{r.status_code} {r.text[:200]}",
    )
    r = call(s, "DELETE", f"/invitations/{login_invite_id}", org=org1)
    check("cleanup login-required invite", r.status_code == 200, f"{r.status_code}")

    r = call(b, "POST", "/invitations", org=org1, json={"email": f"x-{TAG}@example.test"})
    check("plain member cannot invite", r.status_code == 403, f"{r.status_code}")

    # -------------------------------------------------- member roles (T-243)
    print("== member role update (T-243) ==")
    r = call(s, "PATCH", f"/organizations/current/members/{b_user_id}", org=org1, json={"role": "admin"})
    check("owner promotes member to admin", r.status_code == 200 and r.json()["role"] == "admin",
          f"{r.status_code} {r.text[:200]}")

    r = call(b, "PATCH", f"/organizations/current/members/{s_user_id}", org=org1, json={"role": "admin"})
    check("admin cannot change owner", r.status_code == 403, f"{r.status_code} {r.text[:200]}")

    r = call(s, "PATCH", f"/organizations/current/members/{s_user_id}", org=org1, json={"role": "member"})
    check(
        "last owner cannot demote self",
        r.status_code == 422 and r.json()["error"]["code"] == "LAST_OWNER",
        f"{r.status_code} {r.text[:200]}",
    )

    r = call(s, "PATCH", f"/organizations/current/members/{b_user_id}", org=org2, json={"role": "admin"})
    check("member patch outside workspace is 404", r.status_code == 404, f"{r.status_code}")

    r = call(s, "PATCH", f"/organizations/current/members/{b_user_id}", org=org1, json={"role": "member"})
    check("owner demotes admin back to member", r.status_code == 200 and r.json()["role"] == "member",
          f"{r.status_code}")

    # ------------------------------------------------- customers (T-250)
    print("== customers (T-250/T-260/T-262) ==")
    r = call(s, "POST", "/customers", org=org1, json={"name": "Smoke Customer"})
    check("create customer", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    customer_id = r.json()["id"]

    r = call(s, "POST", "/customers", org=org1, json={"name": "Bad", "bogus": 1})
    check("mass-assignment rejected (extra=forbid)", r.status_code == 422, f"{r.status_code} {r.text[:200]}")

    r = call(s, "GET", "/customers", org=org1, params={"page_size": 1})
    check(
        "customer list paginated with total",
        r.status_code == 200
        and isinstance(r.json(), list)
        and len(r.json()) <= 1
        and r.headers.get("x-total-count") is not None,
        f"{r.status_code} headers={dict(r.headers)}",
    )
    r = call(s, "GET", "/customers", org=org1, params={"page_size": 500})
    check("customer page_size bounded", r.status_code == 422, f"{r.status_code}")

    r = call(s, "GET", f"/customers/{customer_id}", org=org1)
    check(
        "customer detail with counts",
        r.status_code == 200
        and {"project_count", "invoice_count", "open_invoice_count"} <= set(r.json()),
        f"{r.status_code} {r.text[:200]}",
    )

    r = call(s, "POST", f"/customers/{customer_id}/archive", org=org1)
    check("archive customer", r.status_code == 200 and r.json()["archived_at"], f"{r.status_code}")
    r = call(s, "GET", "/customers", org=org1)
    check("archived hidden by default", all(c["id"] != customer_id for c in r.json()))
    r = call(s, "GET", "/customers", org=org1, params={"archived": "true"})
    check("archived filter finds it", any(c["id"] == customer_id for c in r.json()), r.text[:200])

    r = call(s, "POST", f"/customers/{customer_id}/unarchive", org=org1)
    check("unarchive customer", r.status_code == 200 and r.json()["archived_at"] is None,
          f"{r.status_code}")

    # -------------------------------------------------- projects (T-251)
    print("== projects (T-251/T-261/T-262) ==")
    r = call(s, "POST", "/projects", org=org1, json={"name": "Smoke Project"})
    check("create project", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    project_id = r.json()["id"]

    r = call(s, "POST", "/projects", org=org1, json={"name": "smoke project"})
    check("duplicate project name rejected", r.status_code == 409, f"{r.status_code} {r.text[:200]}")

    r = call(
        s,
        "PATCH",
        f"/projects/{project_id}",
        org=org1,
        json={"status": "in_progress", "customer_id": customer_id},
    )
    check(
        "patch status + customer link",
        r.status_code == 200
        and r.json()["status"] == "in_progress"
        and r.json()["customer_id"] == customer_id,
        f"{r.status_code} {r.text[:200]}",
    )

    r = call(s, "PATCH", f"/projects/{project_id}", org=org1, json={"customer_id": None})
    check("explicit null clears customer", r.status_code == 200 and r.json()["customer_id"] is None,
          f"{r.status_code} {r.text[:200]}")

    # cross-tenant customer must be refused
    r = call(b, "POST", "/customers", org=personal_org, json={"name": "Bee Customer"})
    check("member creates customer in own workspace", r.status_code == 201, f"{r.status_code}")
    foreign_customer = r.json()["id"]
    r = call(
        s,
        "PATCH",
        f"/projects/{project_id}",
        org=org1,
        json={"customer_id": foreign_customer},
    )
    check("foreign customer rejected", r.status_code == 422, f"{r.status_code} {r.text[:200]}")

    r = call(s, "POST", f"/projects/{project_id}/archive", org=org1)
    check("archive project", r.status_code == 200 and r.json()["archived_at"], f"{r.status_code}")
    r = call(s, "GET", f"/projects/{project_id}", org=org1)
    check("archived project detail is 404", r.status_code == 404, f"{r.status_code}")
    r = call(s, "GET", "/projects", org=org1)
    check("archived project hidden by default", all(p["id"] != project_id for p in r.json()))
    r = call(s, "GET", "/projects", org=org1, params={"include_archived": "true"})
    check("include_archived finds it", any(p["id"] == project_id for p in r.json()), r.text[:200])

    r = call(s, "POST", f"/projects/{project_id}/unarchive", org=org1)
    check("unarchive project", r.status_code == 200 and r.json()["archived_at"] is None,
          f"{r.status_code} {r.text[:200]}")

    r = call(s, "POST", "/projects", org=org1, json={"name": "Smoke Planned"})
    check("create planned project", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    planned_id = r.json()["id"]

    r = call(s, "GET", "/projects", org=org1, params={"status": "planned"})
    check(
        "status filter works",
        r.status_code == 200
        and [p["id"] for p in r.json()] == [planned_id]
        and r.headers.get("x-total-count") == "1",
        f"{r.status_code} {r.text[:200]}",
    )

    r = call(s, "PATCH", f"/projects/{project_id}", org=org1, json={"customer_id": customer_id})
    check("re-link customer for filter", r.status_code == 200, f"{r.status_code}")
    r = call(s, "GET", "/projects", org=org1, params={"customer_id": customer_id})
    check(
        "customer_id filter works",
        r.status_code == 200 and [p["id"] for p in r.json()] == [project_id],
        f"{r.status_code} {r.text[:200]}",
    )

    r = call(s, "GET", "/projects", org=org1, params={"page_size": 500})
    check("project page_size bounded", r.status_code == 422, f"{r.status_code}")
    r = call(s, "GET", "/organizations", params={"page_size": 500})
    check("workspace list page_size bounded", r.status_code == 422, f"{r.status_code}")
    r = call(s, "GET", "/organizations/current/members", org=org1, params={"page_size": 500})
    check("member list page_size bounded", r.status_code == 422, f"{r.status_code}")

    # ------------------------------------------------- project/task history
    print("== status history (T-368) ==")
    r = call(s, "GET", f"/projects/{project_id}/status-log", org=org1)
    log = r.json() if r.status_code == 200 else []
    check(
        "project history records creation",
        r.status_code == 200 and log and log[0]["from_status"] is None and log[0]["to_status"] == "planned",
        f"{r.status_code} {r.text[:200]}",
    )
    check(
        "project history records status change with actor",
        any(
            e["from_status"] == "planned"
            and e["to_status"] == "in_progress"
            and e["actor_email"] == settings.superadmin_email
            for e in log
        ),
        str(log)[:300],
    )
    check(
        "project history records archive + restore",
        any(e["to_status"] == "archived" for e in log)
        and any(e["from_status"] == "archived" for e in log),
        str(log)[:300],
    )

    r = call(b, "GET", f"/projects/{project_id}/status-log", org=org1)
    check("workspace member can read project history", r.status_code == 200, f"{r.status_code}")
    r = call(b, "GET", f"/projects/{project_id}/status-log", org=personal_org)
    check("foreign workspace cannot read project history", r.status_code == 404, f"{r.status_code}")

    r = call(s, "POST", "/tasks", org=org1, json={"title": "Smoke history task"})
    check("create task for history", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    history_task_id = r.json()["id"]
    r = call(s, "PATCH", f"/tasks/{history_task_id}", org=org1, json={"status": "in_progress"})
    check("move task status", r.status_code == 200, f"{r.status_code} {r.text[:200]}")
    r = call(s, "GET", f"/tasks/{history_task_id}/status-log", org=org1)
    task_log = r.json() if r.status_code == 200 else []
    check(
        "task history records creation + move with actor",
        r.status_code == 200
        and len(task_log) == 2
        and task_log[0]["to_status"] == "todo"
        and task_log[1]["from_status"] == "todo"
        and task_log[1]["to_status"] == "in_progress"
        and task_log[1]["actor_email"] == settings.superadmin_email,
        f"{r.status_code} {str(task_log)[:300]}",
    )
    r = call(b, "GET", f"/tasks/{history_task_id}/status-log", org=org1)
    check("workspace member can read task history", r.status_code == 200, f"{r.status_code}")

    # ------------------------------------------------------- invoice PDF
    print("== invoice PDF (T-255) ==")
    r = call(
        s,
        "POST",
        "/invoices",
        org=org1,
        json={
            "customer_id": customer_id,
            "status": "sent",
            "notes": "Smoke notes with <markup> & ampersand",
            "items": [
                {"description": "Consulting & review", "quantity": "2", "unit_price": "25.50"}
            ],
        },
    )
    check("create invoice", r.status_code == 201, f"{r.status_code} {r.text[:300]}")
    invoice_id = r.json()["id"]

    r = call(s, "GET", f"/invoices/{invoice_id}/pdf", org=org1)
    check(
        "invoice PDF downloads",
        r.status_code == 200
        and r.content.startswith(b"%PDF")
        and "application/pdf" in r.headers.get("content-type", "")
        and "attachment" in r.headers.get("content-disposition", ""),
        f"{r.status_code} ct={r.headers.get('content-type')} body={r.content[:60]!r}",
    )

    r = call(s, "GET", f"/admin/billing/invoices/{invoice_id}/pdf")
    check(
        "admin portal invoice PDF downloads",
        r.status_code == 200
        and r.content.startswith(b"%PDF")
        and "application/pdf" in r.headers.get("content-type", "")
        and "attachment" in r.headers.get("content-disposition", ""),
        f"{r.status_code} ct={r.headers.get('content-type')} body={r.content[:60]!r}",
    )

    # ------------------------------------- mark complete requires deposit txn id
    print("== mark complete gated on deposit txn id (T-357) ==")
    r = call(s, "PATCH", f"/invoices/{invoice_id}", org=org1, json={"status": "submitted"})
    check(
        "submit without payment rejected",
        r.status_code == 422 and "transaction ID" in r.text,
        f"{r.status_code} {r.text[:250]}",
    )

    r = call(
        s,
        "POST",
        f"/invoices/{invoice_id}/payments",
        org=org1,
        json={"amount": "51.00", "reference": "TRX-SMOKE-GATE"},
    )
    check("record payment with txn id", r.status_code == 201, f"{r.status_code} {r.text[:250]}")

    r = call(s, "PATCH", f"/invoices/{invoice_id}", org=org1, json={"status": "submitted"})
    check(
        "submit after payment accepted",
        r.status_code == 200 and r.json()["status"] == "submitted",
        f"{r.status_code} {r.text[:250]}",
    )

    r = call(
        s,
        "POST",
        "/invoices",
        org=org1,
        json={
            "customer_id": customer_id,
            "status": "submitted",
            "items": [{"description": "Gate item", "quantity": "1", "unit_price": "5.00"}],
        },
    )
    check(
        "create submitted without txn rejected",
        r.status_code == 422 and "transaction ID" in r.text,
        f"{r.status_code} {r.text[:250]}",
    )

    r = call(
        s,
        "POST",
        "/invoices",
        org=org1,
        json={
            "customer_id": customer_id,
            "status": "submitted",
            "paid_reference": "TRX-CREATE-SUB",
            "items": [{"description": "Gate item", "quantity": "1", "unit_price": "5.00"}],
        },
    )
    check(
        "create submitted with txn ok",
        r.status_code == 201 and r.json()["status"] == "submitted",
        f"{r.status_code} {r.text[:250]}",
    )
    sub_id = r.json()["id"]
    r = call(s, "GET", f"/invoices/{sub_id}", org=org1)
    check(
        "submitted invoice carries the deposit record",
        r.status_code == 200
        and len(r.json()["payments"]) == 1
        and r.json()["payments"][0]["reference"] == "TRX-CREATE-SUB",
        f"{r.status_code} {r.text[:250]}",
    )

    # -------------------------------------------------- activity (T-256)
    print("== activity feed (T-256) ==")
    r = call(s, "GET", "/activity", params={"days": 1})
    actions = [i["action"] for i in r.json().get("items", [])] if r.status_code == 200 else []
    check(
        "superadmin sees activity",
        r.status_code == 200 and "PROJECT_CREATED" in actions,
        f"{r.status_code} {actions[:8]}",
    )

    r = call(b, "GET", "/activity", params={"days": 1, "organization_id": org1})
    check(
        "member sees own workspace activity",
        r.status_code == 200 and len(r.json()["items"]) >= 1,
        f"{r.status_code} {r.text[:200]}",
    )

    r = call(b, "GET", "/activity", params={"days": 1, "organization_id": org2})
    check(
        "foreign workspace activity is empty",
        r.status_code == 200 and r.json()["items"] == [],
        f"{r.status_code} {r.text[:200]}",
    )

    # ----------------------------------------------- privacy export (T-257)
    print("== privacy export (T-257/T-265) ==")
    r = call(s, "POST", "/privacy/export")
    check("request user export", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    job = r.json()
    check("export ready immediately", job["status"] == "completed" and job["download_url"])

    r = call(s, "GET", job["download_url"].replace(BASE, ""))
    check(
        "download export JSON",
        r.status_code == 200
        and r.json()["data"]["profile"]["email"] == settings.superadmin_email,
        f"{r.status_code} {r.text[:200]}",
    )

    r = call(b, "GET", job["download_url"].replace(BASE, ""))
    check("other user cannot download export", r.status_code == 404, f"{r.status_code}")

    r = call(s, "POST", "/privacy/export/organization", org=org1)
    check("request workspace export", r.status_code == 201 and r.json()["scope"] == "organization",
          f"{r.status_code} {r.text[:200]}")

    r = call(s, "GET", "/privacy/exports")
    check("list export jobs", r.status_code == 200 and r.json()["total"] >= 2, f"{r.status_code}")

    # ------------------------------------------- security headers (T-263)
    print("== security headers (T-263) ==")
    r = s.get(f"{BASE}/auth/csrf")
    hdr = r.headers
    check("nosniff header", hdr.get("x-content-type-options") == "nosniff", str(dict(hdr)))
    check("frame deny header", hdr.get("x-frame-options") == "DENY", str(hdr.get("x-frame-options")))
    check("referrer policy header", bool(hdr.get("referrer-policy")))
    check("permissions policy header", bool(hdr.get("permissions-policy")))
    check("content security policy header", bool(hdr.get("content-security-policy")))

    # --------------------------------------------- audit redaction (T-264)
    print("== audit redaction (T-264) ==")
    db = SessionLocal()
    try:
        entry = write_audit(
            db,
            action="SMOKE_REDACTION_CHECK",
            metadata={"password": "hunter2", "token": "raw-token", "note": "keep-me",
                      "nested": {"api_key": "abc", "count": 3}},
        )
        db.commit()
        row = db.get(AuditLog, entry.id)
        md = row.event_metadata or {}
        check(
            "sensitive metadata redacted",
            md.get("password") == "[redacted]"
            and md.get("token") == "[redacted]"
            and md.get("note") == "keep-me"
            and md["nested"]["api_key"] == "[redacted]"
            and md["nested"]["count"] == 3,
            str(md),
        )
        db.delete(row)
        db.commit()
    finally:
        db.close()

    # ------------------------------------------- export retention (T-265)
    print("== export retention (T-265) ==")
    db = SessionLocal()
    try:
        rel = write_private("exports", b'{"smoke": true}', suffix=".json")
        full = os.path.join(storage_root(), rel)
        expired_job = ExportJob(
            organization_id=None,
            requested_by=uuid_module.uuid4(),  # dummy requester (no FK to a live row needed? has FK)
            scope="user",
            status="completed",
            file_path=rel,
            expires_at=utcnow() - timedelta(days=1),
            completed_at=utcnow() - timedelta(days=8),
        )
        # FK: requested_by must exist -- attach to the superadmin instead
        su = db.query(User).filter(User.email == settings.superadmin_email).first()
        expired_job.requested_by = su.id
        db.add(expired_job)
        db.commit()
        purged = purge_expired_exports(db)
        db.commit()
        check("expired export purged", purged >= 1 and not os.path.exists(full),
              f"purged={purged} exists={os.path.exists(full)}")
        db.refresh(expired_job)
        check("expired job marked", expired_job.status == "expired", expired_job.status)
        db.delete(expired_job)
        db.commit()
    finally:
        db.close()

    # ------------------------------------------------ account delete (T-258)
    print("== account deletion (T-258) ==")
    r = call(b, "POST", "/privacy/delete", json={"confirm_email": settings.superadmin_email})
    check(
        "wrong confirm email rejected",
        r.status_code == 422 and r.json()["error"]["code"] == "CONFIRM_EMAIL_MISMATCH",
        f"{r.status_code} {r.text[:200]}",
    )

    r = call(b, "POST", "/privacy/delete", json={"confirm_email": B_EMAIL})
    check(
        "sole owner deletion blocked",
        r.status_code == 422 and r.json()["error"]["code"] == "LAST_OWNER",
        f"{r.status_code} {r.text[:200]}",
    )

    r = call(
        b,
        "POST",
        "/organizations/current/members",
        org=personal_org,
        json={"email": settings.superadmin_email, "role": "admin"},
    )
    check("owner adds co-worker", r.status_code == 201, f"{r.status_code} {r.text[:200]}")

    r = call(
        b,
        "PATCH",
        f"/organizations/current/members/{s_user_id}",
        org=personal_org,
        json={"role": "owner"},
    )
    check("owner grants co-owner", r.status_code == 200 and r.json()["role"] == "owner",
          f"{r.status_code} {r.text[:200]}")

    r = call(b, "POST", "/privacy/delete", json={"confirm_email": B_EMAIL})
    check(
        "account deletion succeeds",
        r.status_code == 200 and r.json()["mode"] == "account_anonymized",
        f"{r.status_code} {r.text[:200]}",
    )

    r = b.get(f"{BASE}/auth/me")
    check("deleted user session rejected", r.status_code == 401, f"{r.status_code}")

    r = call(s, "GET", "/organizations/current/members", org=personal_org)
    row = next((m for m in r.json() if m["user_id"] == b_user_id), None)
    check(
        "account anonymized in member list",
        row is not None
        and row["email"].startswith("deleted-")
        and row["full_name"] == "Deleted user"
        and row["status"] == "removed",
        str(row),
    )

    # ------------------------------------------------------- cleanup
    print("== cleanup ==")
    for oid, label in ((org1, "workspace one"), (org2, "workspace two"),
                       (personal_org, "personal workspace")):
        if oid is None:
            continue
        r = call(s, "DELETE", f"/admin/organizations/{oid}")
        check(f"delete {label}", r.status_code == 200, f"{r.status_code} {r.text[:200]}")

    # The account-deletion check anonymizes (leaves a "Deleted user" stub);
    # remove this run's temporary member so stubs don't pile up in `users`.
    with SessionLocal() as db:
        removed = db.execute(delete(User).where(User.id == b_user_id)).rowcount
        db.commit()
    check("temporary member account cleaned up", removed == 1, f"removed={removed}")

    print()
    print(f"passed={len(passed)} failed={len(failed)}")
    if failed:
        print("FAILED:")
        for name in failed:
            print(f"  - {name}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
