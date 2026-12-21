"""Billing API (T-254, T-350, T-356..T-358): customers, invoices, payments.

Org-scoped member endpoints:
- customers: list/create/patch (active org members),
- invoices: list/create/get/patch with server-computed Decimal totals,
  unique number per org, optional project link; lifecycle draft -> pending
  (sent) -> paid (payments) -> submitted (locked for the creator) ->
  admin-closed (green) or admin-incomplete (red, editable again); overdue
  derived from due date; every transition written to invoice_status_logs,
- payments: record money received (deposit transaction ID required);
  paying the balance flips the invoice to paid,
- collections summary: billed/collected/outstanding/overdue per currency
  plus recent payments,
- admin collections: gross across the actor's workspaces (all workspaces
  for superadmin) with per-workspace and per-project breakdowns, invoice
  drill-down, and status decisions (close/incomplete).
"""

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import OrgContext, get_active_org, require_platform_admin, require_superadmin
from app.core.database import get_db
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationAppError
from app.core.rate_limit import limiter
from app.models import (
    Customer,
    Invoice,
    InvoiceItem,
    InvoiceStatusLog,
    Membership,
    Organization,
    Payment,
    Project,
    User,
)
from app.models.base import utcnow
from app.schemas.billing import (
    AdminCollectionsOut,
    AdminInvoiceDetailOut,
    AdminInvoiceOut,
    AdminInvoiceUpdateIn,
    AdminRecentPaymentOut,
    CollectionsSummaryOut,
    CurrencyCollectionOut,
    CustomerCreateIn,
    CustomerDetailOut,
    CustomerOut,
    CustomerUpdateIn,
    InvoiceCreateIn,
    InvoiceDetailOut,
    InvoiceItemOut,
    InvoiceOut,
    InvoiceStatusLogOut,
    InvoiceUpdateIn,
    OrgCollectionOut,
    PaymentIn,
    PaymentOut,
    ProjectCollectionOut,
    RecentPaymentOut,
)
from app.services.audit import write_audit
from app.services.invoice_pdf import build_invoice_pdf
from app.services.tenant import get_scoped

router = APIRouter(tags=["billing"])

CENT = Decimal("0.01")


def _money(value: Decimal) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _require_customer(db: Session, organization_id: uuid.UUID, customer_id: uuid.UUID) -> Customer:
    # T-261: always fetched through the tenant-scope helper (org-checked).
    return get_scoped(
        db,
        Customer,
        customer_id,
        organization_id,
        error_code="CUSTOMER_NOT_FOUND",
        message="Customer not found.",
        include_archived=False,
    )


def _require_invoice(db: Session, organization_id: uuid.UUID, invoice_id: uuid.UUID) -> Invoice:
    return get_scoped(
        db,
        Invoice,
        invoice_id,
        organization_id,
        error_code="INVOICE_NOT_FOUND",
        message="Invoice not found.",
    )


def _require_project(db: Session, organization_id: uuid.UUID, project_id: uuid.UUID) -> Project:
    return get_scoped(
        db,
        Project,
        project_id,
        organization_id,
        error_code="PROJECT_NOT_FOUND",
        message="Project not found.",
        include_archived=False,
    )


def _log_status(
    db: Session,
    invoice: Invoice,
    from_status: str | None,
    to_status: str,
    actor_user_id: uuid.UUID | None,
    note: str | None = None,
) -> None:
    """Append one row to the invoice status trail (T-358)."""
    db.add(
        InvoiceStatusLog(
            organization_id=invoice.organization_id,
            invoice_id=invoice.id,
            from_status=from_status,
            to_status=to_status,
            actor_user_id=actor_user_id,
            note=note,
        )
    )
    db.flush()


def _paid_total(db: Session, invoice_id: uuid.UUID) -> Decimal:
    total = db.execute(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(Payment.invoice_id == invoice_id)
    ).scalar_one()
    return _money(Decimal(total))


def _sync_overdue(db: Session, invoice: Invoice) -> bool:
    """Flip sent <-> overdue from the due date (keeps dashboard counts honest).

    Only applies while the invoice is in the pending phase — submitted,
    closed, paid and void invoices never flip. Flips are logged as system
    events (actor=None).
    """
    today = date.today()
    if (
        invoice.status == "sent"
        and invoice.due_date is not None
        and invoice.due_date < today
        and _paid_total(db, invoice.id) < _money(invoice.total)
    ):
        invoice.status = "overdue"
        _log_status(db, invoice, "sent", "overdue", None, note="auto: past due date")
        return True
    if (
        invoice.status == "overdue"
        and invoice.due_date is not None
        and invoice.due_date >= today
        and _paid_total(db, invoice.id) < _money(invoice.total)
    ):
        invoice.status = "sent"
        _log_status(db, invoice, "overdue", "sent", None, note="auto: due date extended")
        return True
    return False


def _completion_info(
    db: Session, invoice_id: uuid.UUID
) -> tuple[str | None, str | None, datetime | None]:
    """(full_name, email, closed_at) of the admin who marked the invoice
    complete (status → closed); all ``None`` when it was never closed."""
    row = db.execute(
        select(User.full_name, User.email, InvoiceStatusLog.created_at)
        .join(User, User.id == InvoiceStatusLog.actor_user_id, isouter=True)
        .where(
            InvoiceStatusLog.invoice_id == invoice_id,
            InvoiceStatusLog.to_status == "closed",
        )
        .order_by(InvoiceStatusLog.created_at.desc())
        .limit(1)
    ).first()
    if row is None:
        return None, None, None
    return row[0], row[1], row[2]


def _invoice_out(
    db: Session,
    invoice: Invoice,
    customer_name: str | None,
    project_name: str | None = None,
) -> InvoiceOut:
    paid = _paid_total(db, invoice.id)
    total = _money(invoice.total)
    creator = db.get(User, invoice.created_by) if invoice.created_by else None
    completed_name, completed_email, completed_at = _completion_info(db, invoice.id)
    return InvoiceOut(
        id=invoice.id,
        organization_id=invoice.organization_id,
        customer_id=invoice.customer_id,
        customer_name=customer_name,
        project_id=invoice.project_id,
        project_name=project_name,
        invoice_number=invoice.invoice_number,
        issue_date=invoice.issue_date,
        due_date=invoice.due_date,
        status=invoice.status,
        currency=invoice.currency,
        subtotal=_money(invoice.subtotal),
        total=total,
        amount_paid=paid,
        balance=_money(total - paid),
        notes=invoice.notes,
        created_by_email=creator.email if creator else None,
        created_by_name=creator.full_name if creator else None,
        completed_by_email=completed_email,
        completed_by_name=completed_name,
        completed_at=completed_at,
        created_at=invoice.created_at,
        updated_at=invoice.updated_at,
    )


def _status_log_out(db: Session, logs: list[InvoiceStatusLog]) -> list[InvoiceStatusLogOut]:
    out = []
    for log in logs:
        actor = db.get(User, log.actor_user_id) if log.actor_user_id else None
        out.append(
            InvoiceStatusLogOut(
                id=log.id,
                from_status=log.from_status,
                to_status=log.to_status,
                actor_user_id=log.actor_user_id,
                actor_email=actor.email if actor else None,
                actor_name=actor.full_name if actor else None,
                note=log.note,
                created_at=log.created_at,
            )
        )
    return out


InvoiceSort = Literal["created_desc", "created_asc", "due_asc", "due_desc", "amount_desc", "amount_asc"]


def _invoice_order(sort: str):
    """Status-friendly, sorting-friendly list ordering (T-361)."""
    if sort == "created_asc":
        return (Invoice.issue_date.asc(), Invoice.created_at.asc())
    if sort == "due_asc":
        return (Invoice.due_date.asc().nulls_last(), Invoice.created_at.desc())
    if sort == "due_desc":
        return (Invoice.due_date.desc().nulls_last(), Invoice.created_at.desc())
    if sort == "amount_desc":
        return (Invoice.total.desc(), Invoice.created_at.desc())
    if sort == "amount_asc":
        return (Invoice.total.asc(), Invoice.created_at.desc())
    return (Invoice.issue_date.desc(), Invoice.created_at.desc())


def _invoice_logs(db: Session, invoice_id: uuid.UUID) -> list[InvoiceStatusLog]:
    return (
        db.execute(
            select(InvoiceStatusLog)
            .where(InvoiceStatusLog.invoice_id == invoice_id)
            .order_by(InvoiceStatusLog.created_at.asc())
        )
        .scalars()
        .all()
    )


def _payment_out(db: Session, payment: Payment, invoice_number: str | None = None, customer_name: str | None = None) -> PaymentOut:
    creator = db.get(User, payment.created_by) if payment.created_by else None
    email = creator.email if creator else None
    if invoice_number is not None or customer_name is not None:
        return RecentPaymentOut(
            id=payment.id,
            invoice_id=payment.invoice_id,
            amount=_money(payment.amount),
            method=payment.method,
            reference=payment.reference,
            received_on=payment.received_on,
            notes=payment.notes,
            created_at=payment.created_at,
            created_by_email=email,
            invoice_number=invoice_number,
            customer_name=customer_name,
        )
    return PaymentOut(
        id=payment.id,
        invoice_id=payment.invoice_id,
        amount=_money(payment.amount),
        method=payment.method,
        reference=payment.reference,
        received_on=payment.received_on,
        notes=payment.notes,
        created_at=payment.created_at,
        created_by_email=email,
    )


def _next_invoice_number(db: Session, organization_id: uuid.UUID) -> str:
    count = int(
        db.execute(
            select(func.count()).select_from(Invoice).where(Invoice.organization_id == organization_id)
        ).scalar_one()
    )
    n = count + 1
    while True:
        candidate = f"INV-{n:04d}"
        exists = db.execute(
            select(Invoice.id).where(
                Invoice.organization_id == organization_id,
                Invoice.invoice_number == candidate,
            )
        ).first()
        if exists is None:
            return candidate
        n += 1


def _apply_items(db: Session, invoice: Invoice, items_in) -> Decimal:
    """Replace invoice items; returns the computed total (server-authoritative)."""
    db.query(InvoiceItem).filter(InvoiceItem.invoice_id == invoice.id).delete()
    total = Decimal("0")
    for idx, item in enumerate(items_in):
        line_total = _money(Decimal(item.quantity) * Decimal(item.unit_price))
        total += line_total
        db.add(
            InvoiceItem(
                invoice_id=invoice.id,
                organization_id=invoice.organization_id,
                description=item.description,
                quantity=item.quantity,
                unit_price=item.unit_price,
                line_total=line_total,
                sort_order=idx,
            )
        )
    db.flush()
    return _money(total)


# ---------------------------------------------------------------------------
# Customers
# ---------------------------------------------------------------------------


@router.get("/customers", response_model=list[CustomerOut])
def list_customers(
    response: Response,
    q: str | None = Query(default=None, max_length=100),
    archived: bool | None = Query(
        default=None, description="true = archived only; false/omitted = active only"
    ),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=100, ge=1, le=200),
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> list[CustomerOut]:
    """Org-scoped customer list with search + pagination (T-250/T-262).

    Returns the page's rows; the total matching count travels in the
    ``X-Total-Count`` response header so clients can page without a shape
    change.
    """
    stmt = select(Customer).where(Customer.organization_id == org.organization.id)
    if archived:
        stmt = stmt.where(Customer.archived_at.is_not(None))
    else:
        stmt = stmt.where(Customer.archived_at.is_(None))
    if q and q.strip():
        stmt = stmt.where(Customer.name.ilike(f"%{q.strip()}%"))
    total = int(db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one())
    rows = (
        db.execute(
            stmt.order_by(Customer.name.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    response.headers["X-Total-Count"] = str(total)
    response.headers["X-Page"] = str(page)
    response.headers["X-Page-Size"] = str(page_size)
    return [CustomerOut.model_validate(c) for c in rows]


@router.get("/customers/{customer_id}", response_model=CustomerDetailOut)
def get_customer(
    customer_id: uuid.UUID,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> CustomerDetailOut:
    customer = get_scoped(
        db,
        Customer,
        customer_id,
        org.organization.id,
        error_code="CUSTOMER_NOT_FOUND",
        message="That customer was not found.",
    )
    project_count = int(
        db.execute(
            select(func.count())
            .select_from(Project)
            .where(
                Project.organization_id == org.organization.id,
                Project.customer_id == customer.id,
                Project.archived_at.is_(None),
            )
        ).scalar_one()
    )
    invoice_rows = db.execute(
        select(Invoice.status)
        .where(
            Invoice.organization_id == org.organization.id,
            Invoice.customer_id == customer.id,
        )
    ).scalars().all()
    open_count = sum(1 for s in invoice_rows if s in ("sent", "overdue", "submitted", "incomplete"))
    return CustomerDetailOut(
        **CustomerOut.model_validate(customer).model_dump(),
        project_count=project_count,
        invoice_count=len(invoice_rows),
        open_invoice_count=open_count,
    )


@router.post(
    "/customers/{customer_id}/archive",
    response_model=CustomerOut,
    summary="Archive a customer (T-250)",
)
@limiter.limit("30/minute")
def archive_customer(
    customer_id: uuid.UUID,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> CustomerOut:
    customer = _require_customer(db, org.organization.id, customer_id)
    customer.archived_at = utcnow()
    write_audit(
        db,
        action="CUSTOMER_ARCHIVED",
        actor_user_id=org.user.id,
        organization_id=org.organization.id,
        target_type="customer",
        target_id=customer.id,
        metadata={"name": customer.name},
    )
    db.commit()
    db.refresh(customer)
    return CustomerOut.model_validate(customer)


@router.post(
    "/customers/{customer_id}/unarchive",
    response_model=CustomerOut,
    summary="Restore an archived customer (T-250)",
)
@limiter.limit("30/minute")
def unarchive_customer(
    customer_id: uuid.UUID,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> CustomerOut:
    customer = get_scoped(
        db,
        Customer,
        customer_id,
        org.organization.id,
        error_code="CUSTOMER_NOT_FOUND",
        message="That customer was not found.",
    )
    if customer.archived_at is not None:
        customer.archived_at = None
        write_audit(
            db,
            action="CUSTOMER_UNARCHIVED",
            actor_user_id=org.user.id,
            organization_id=org.organization.id,
            target_type="customer",
            target_id=customer.id,
            metadata={"name": customer.name},
        )
        db.commit()
        db.refresh(customer)
    return CustomerOut.model_validate(customer)


@router.post("/customers", response_model=CustomerOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("60/minute")
def create_customer(
    payload: CustomerCreateIn,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> CustomerOut:
    customer = Customer(
        organization_id=org.organization.id,
        name=payload.name.strip(),
        email=payload.email,
        phone=payload.phone,
        company=payload.company,
        notes=payload.notes,
        created_by=org.user.id,
    )
    db.add(customer)
    db.flush()
    write_audit(
        db,
        action="CUSTOMER_CREATED",
        actor_user_id=org.user.id,
        organization_id=org.organization.id,
        target_type="customer",
        target_id=customer.id,
        metadata={"name": customer.name},
    )
    db.commit()
    db.refresh(customer)
    return CustomerOut.model_validate(customer)


@router.patch("/customers/{customer_id}", response_model=CustomerOut)
@limiter.limit("60/minute")
def update_customer(
    customer_id: uuid.UUID,
    payload: CustomerUpdateIn,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> CustomerOut:
    customer = _require_customer(db, org.organization.id, customer_id)
    for field in ("name", "email", "phone", "company", "notes"):
        if field in payload.model_fields_set:
            value = getattr(payload, field)
            if field == "name" and value is not None:
                value = value.strip()
                if len(value) < 2:
                    raise ValidationAppError("Customer name must be at least 2 characters.")
            setattr(customer, field, value)
    write_audit(
        db,
        action="CUSTOMER_UPDATED",
        actor_user_id=org.user.id,
        organization_id=org.organization.id,
        target_type="customer",
        target_id=customer.id,
    )
    db.commit()
    db.refresh(customer)
    return CustomerOut.model_validate(customer)


# ---------------------------------------------------------------------------
# Invoices
# ---------------------------------------------------------------------------


@router.get("/invoices", response_model=list[InvoiceOut])
def list_invoices(
    invoice_status: Literal["draft", "sent", "paid", "overdue", "submitted", "closed", "incomplete", "void"]
    | None = Query(default=None, alias="status"),
    customer_id: uuid.UUID | None = Query(default=None),
    project_id: uuid.UUID | None = Query(default=None),
    sort: InvoiceSort = Query(default="created_desc"),
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=100, ge=1, le=200),
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> list[InvoiceOut]:
    org_id = org.organization.id
    stmt = (
        select(Invoice, Customer.name, Project.name)
        .join(Customer, Customer.id == Invoice.customer_id, isouter=True)
        .join(Project, Project.id == Invoice.project_id, isouter=True)
        .where(Invoice.organization_id == org_id)
        .order_by(*_invoice_order(sort))
    )
    if invoice_status is not None:
        stmt = stmt.where(Invoice.status == invoice_status)
    if customer_id is not None:
        stmt = stmt.where(Invoice.customer_id == customer_id)
    if project_id is not None:
        stmt = stmt.where(Invoice.project_id == project_id)
    if q and q.strip():
        stmt = stmt.where(Invoice.invoice_number.ilike(f"%{q.strip()}%"))
    rows = db.execute(stmt.limit(limit)).all()

    changed = False
    out = []
    for invoice, customer_name, project_name in rows:
        if _sync_overdue(db, invoice):
            changed = True
        out.append(_invoice_out(db, invoice, customer_name, project_name))
    if changed:
        db.commit()
    return out


@router.post("/invoices", response_model=InvoiceOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("60/minute")
def create_invoice(
    payload: InvoiceCreateIn,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> InvoiceOut:
    org_id = org.organization.id
    customer = _require_customer(db, org_id, payload.customer_id)
    project = (
        _require_project(db, org_id, payload.project_id) if payload.project_id is not None else None
    )

    number = (payload.invoice_number or "").strip() or None
    if number is not None:
        clash = db.execute(
            select(Invoice.id).where(
                Invoice.organization_id == org_id,
                Invoice.invoice_number == number,
            )
        ).first()
        if clash is not None:
            raise ConflictError(f"Invoice number '{number}' already exists in this workspace.")
    else:
        number = _next_invoice_number(db, org_id)

    invoice = Invoice(
        organization_id=org_id,
        customer_id=customer.id,
        project_id=project.id if project else None,
        invoice_number=number,
        issue_date=payload.issue_date or date.today(),
        due_date=payload.due_date,
        status=payload.status,
        currency=(payload.currency or "USD").upper(),
        subtotal=Decimal("0"),
        total=Decimal("0"),
        notes=payload.notes,
        created_by=org.user.id,
    )
    db.add(invoice)
    db.flush()
    total = _apply_items(db, invoice, payload.items)
    invoice.subtotal = total
    invoice.total = total
    _log_status(db, invoice, None, "draft", org.user.id, note="invoice created")
    if payload.status != "draft":
        note = f"created as {payload.status}"
        if payload.status in ("paid", "submitted"):
            note = f"created as {payload.status} (txn {(payload.paid_reference or '').strip()})"
        _log_status(db, invoice, "draft", payload.status, org.user.id, note=note)
    if payload.status in ("paid", "submitted"):
        # Atomic full payment so paid/submitted invoices always reconcile
        # (T-360) and every submission carries a deposit transaction ID.
        db.add(
            Payment(
                organization_id=org_id,
                invoice_id=invoice.id,
                customer_id=customer.id,
                amount=total,
                method=payload.paid_method,
                reference=(payload.paid_reference or "").strip(),
                received_on=payload.paid_received_on or date.today(),
                notes=f"recorded at invoice creation ({payload.status})",
                created_by=org.user.id,
            )
        )
        db.flush()
    # Normalize pending/overdue against the due date right away.
    _sync_overdue(db, invoice)
    write_audit(
        db,
        action="INVOICE_CREATED",
        actor_user_id=org.user.id,
        organization_id=org_id,
        target_type="invoice",
        target_id=invoice.id,
        metadata={
            "invoice_number": invoice.invoice_number,
            "total": str(total),
            "status": invoice.status,
        },
    )
    db.commit()
    db.refresh(invoice)
    return _invoice_out(db, invoice, customer.name, project.name if project else None)


@router.get("/invoices/{invoice_id}", response_model=InvoiceDetailOut)
def get_invoice(
    invoice_id: uuid.UUID,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> InvoiceDetailOut:
    invoice = _require_invoice(db, org.organization.id, invoice_id)
    if _sync_overdue(db, invoice):
        db.commit()
        db.refresh(invoice)
    customer = db.get(Customer, invoice.customer_id)
    project = db.get(Project, invoice.project_id) if invoice.project_id else None
    base = _invoice_out(
        db,
        invoice,
        customer.name if customer else None,
        project.name if project else None,
    )
    items = list(invoice.items)
    payments = (
        db.execute(
            select(Payment)
            .where(Payment.invoice_id == invoice.id)
            .order_by(Payment.received_on.desc(), Payment.created_at.desc())
        )
        .scalars()
        .all()
    )
    return InvoiceDetailOut(
        **base.model_dump(),
        items=[
            InvoiceItemOut(
                id=i.id,
                description=i.description,
                quantity=i.quantity,
                unit_price=_money(i.unit_price),
                line_total=_money(i.line_total),
                sort_order=i.sort_order,
            )
            for i in items
        ],
        payments=[_payment_out(db, p) for p in payments],
        status_log=_status_log_out(db, _invoice_logs(db, invoice.id)),
    )


def _invoice_pdf_response(
    db: Session, invoice: Invoice, organization: Organization
) -> Response:
    """Shared PDF build: sync overdue, gather rows, render in-memory attachment."""
    if _sync_overdue(db, invoice):
        db.commit()
        db.refresh(invoice)
    customer = db.get(Customer, invoice.customer_id)
    project = db.get(Project, invoice.project_id) if invoice.project_id else None
    payment_rows = db.execute(
        select(Payment, User.email)
        .join(User, User.id == Payment.created_by, isouter=True)
        .where(Payment.invoice_id == invoice.id)
        .order_by(Payment.received_on.asc(), Payment.created_at.asc())
    ).all()
    creator = db.get(User, invoice.created_by) if invoice.created_by else None
    completed_name, completed_email, completed_at = _completion_info(db, invoice.id)
    content, filename = build_invoice_pdf(
        invoice=invoice,
        organization=organization,
        customer=customer,
        project=project,
        items=list(invoice.items),
        payments=[(payment, email) for payment, email in payment_rows],
        paid_total=_paid_total(db, invoice.id),
        generated_at=datetime.now(timezone.utc),
        initiator_name=creator.full_name if creator else None,
        initiator_email=creator.email if creator else None,
        completed_by_name=completed_name,
        completed_by_email=completed_email,
        completed_at=completed_at,
    )
    return Response(
        content=content,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Invoice-Number": invoice.invoice_number,
        },
    )


@router.get(
    "/invoices/{invoice_id}/pdf",
    summary="Download the invoice as a PDF (T-255)",
)
@limiter.limit("30/minute")
def download_invoice_pdf(
    invoice_id: uuid.UUID,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> Response:
    """Org-scoped invoice PDF — ReportLab, in-memory, attachment download."""
    invoice = _require_invoice(db, org.organization.id, invoice_id)
    return _invoice_pdf_response(db, invoice, org.organization)


@router.patch("/invoices/{invoice_id}", response_model=InvoiceOut)
@limiter.limit("60/minute")
def update_invoice(
    invoice_id: uuid.UUID,
    payload: InvoiceUpdateIn,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> InvoiceOut:
    org_id = org.organization.id
    invoice = _require_invoice(db, org_id, invoice_id)
    if _sync_overdue(db, invoice):
        db.flush()

    # Locking (T-357): once the creator marks the invoice complete
    # (submitted) it is locked for them until an admin decides; closed and
    # void are final for everyone on the member side.
    if invoice.status in ("submitted", "closed", "void"):
        raise ValidationAppError(f"Invoice is {invoice.status} and locked for edits.")

    if "items" in payload.model_fields_set and payload.items is not None:
        if invoice.status not in ("draft", "incomplete"):
            raise ValidationAppError(
                "Line items can only be edited while the invoice is a draft or returned incomplete."
            )
        total = _apply_items(db, invoice, payload.items)
        invoice.subtotal = total
        invoice.total = total

    if "due_date" in payload.model_fields_set:
        invoice.due_date = payload.due_date

    if "notes" in payload.model_fields_set:
        invoice.notes = payload.notes

    if payload.status is not None:
        target = payload.status
        current = invoice.status
        allowed_from = {
            "sent": ("draft", "incomplete"),
            "submitted": ("sent", "overdue", "paid", "incomplete"),
            "void": ("draft", "sent", "overdue", "incomplete"),
        }
        if current not in allowed_from.get(target, ()):
            raise ValidationAppError(f"Cannot move a {current} invoice to {target}.")
        if target == "submitted":
            # Money received must be recorded (with its transaction ID)
            # before the invoice goes to the admin for final verification.
            has_txn = db.execute(
                select(Payment.id)
                .where(
                    Payment.invoice_id == invoice.id,
                    Payment.reference.is_not(None),
                    Payment.reference != "",
                )
                .limit(1)
            ).first()
            if has_txn is None:
                raise ValidationAppError(
                    "Record the money received (deposit with its transaction ID) "
                    "before marking this invoice complete."
                )
        invoice.status = target
        _log_status(db, invoice, current, target, org.user.id)

    # Re-derive overdue after due-date / status edits.
    _sync_overdue(db, invoice)

    write_audit(
        db,
        action="INVOICE_UPDATED",
        actor_user_id=org.user.id,
        organization_id=org_id,
        target_type="invoice",
        target_id=invoice.id,
        metadata={"status": invoice.status},
    )
    db.commit()
    db.refresh(invoice)
    customer = db.get(Customer, invoice.customer_id)
    project = db.get(Project, invoice.project_id) if invoice.project_id else None
    return _invoice_out(
        db,
        invoice,
        customer.name if customer else None,
        project.name if project else None,
    )


# ---------------------------------------------------------------------------
# Payments + collections
# ---------------------------------------------------------------------------


@router.post(
    "/invoices/{invoice_id}/payments",
    response_model=PaymentOut,
    status_code=status.HTTP_201_CREATED,
)
@limiter.limit("60/minute")
def record_payment(
    invoice_id: uuid.UUID,
    payload: PaymentIn,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> PaymentOut:
    org_id = org.organization.id
    invoice = _require_invoice(db, org_id, invoice_id)
    if _sync_overdue(db, invoice):
        db.flush()

    if invoice.status not in ("sent", "overdue", "submitted"):
        raise ValidationAppError(
            f"Payments can only be recorded on pending invoices (current status: {invoice.status})."
        )

    balance = _money(_money(invoice.total) - _paid_total(db, invoice.id))
    amount = _money(payload.amount)
    if amount > balance:
        raise ValidationAppError(
            f"Payment of {amount} exceeds the outstanding balance of {balance}."
        )

    payment = Payment(
        organization_id=org_id,
        invoice_id=invoice.id,
        customer_id=invoice.customer_id,
        amount=amount,
        method=payload.method,
        reference=payload.reference.strip(),
        received_on=payload.received_on or date.today(),
        notes=payload.notes,
        created_by=org.user.id,
    )
    db.add(payment)
    db.flush()

    # Fully received flips pending -> paid; a submitted invoice stays
    # submitted (awaiting the admin decision) even at zero balance.
    if (
        invoice.status in ("sent", "overdue")
        and _paid_total(db, invoice.id) >= _money(invoice.total)
    ):
        previous = invoice.status
        invoice.status = "paid"
        _log_status(
            db,
            invoice,
            previous,
            "paid",
            org.user.id,
            note=f"payment {amount} via {payload.method} (txn {payload.reference.strip()})",
        )

    write_audit(
        db,
        action="INVOICE_PAYMENT_RECORDED",
        actor_user_id=org.user.id,
        organization_id=org_id,
        target_type="payment",
        target_id=payment.id,
        metadata={
            "invoice_id": str(invoice.id),
            "invoice_number": invoice.invoice_number,
            "amount": str(amount),
            "method": payload.method,
        },
    )
    db.commit()
    db.refresh(payment)
    return _payment_out(db, payment)


@router.get("/collections/summary", response_model=CollectionsSummaryOut)
def collections_summary(
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> CollectionsSummaryOut:
    org_id = org.organization.id
    invoices = (
        db.execute(select(Invoice).where(Invoice.organization_id == org_id)).scalars().all()
    )
    changed = False
    for invoice in invoices:
        if _sync_overdue(db, invoice):
            changed = True
    if changed:
        db.commit()

    by_currency: dict[str, CurrencyCollectionOut] = {}
    paid_by_invoice: dict[uuid.UUID, Decimal] = {}
    payment_rows = (
        db.execute(select(Payment).where(Payment.organization_id == org_id)).scalars().all()
    )
    for payment in payment_rows:
        paid_by_invoice[payment.invoice_id] = paid_by_invoice.get(
            payment.invoice_id, Decimal("0")
        ) + _money(payment.amount)

    for invoice in invoices:
        if invoice.status in ("void", "draft"):
            continue
        bucket = by_currency.setdefault(
            invoice.currency,
            CurrencyCollectionOut(currency=invoice.currency),
        )
        total = _money(invoice.total)
        paid = _money(paid_by_invoice.get(invoice.id, Decimal("0")))
        balance = _money(total - paid)
        # Issued invoices (pending through closed/returned) count as billed.
        bucket.billed += total
        bucket.collected += paid
        if balance > 0 and invoice.status in ("sent", "overdue", "submitted", "incomplete"):
            bucket.outstanding += balance
            bucket.open_count += 1
        if invoice.status == "overdue":
            bucket.overdue_amount += balance
            bucket.overdue_count += 1

    recent_rows = (
        db.execute(
            select(Payment, Invoice.invoice_number, Customer.name)
            .join(Invoice, Invoice.id == Payment.invoice_id)
            .join(Customer, Customer.id == Invoice.customer_id, isouter=True)
            .where(Payment.organization_id == org_id)
            .order_by(Payment.received_on.desc(), Payment.created_at.desc())
            .limit(10)
        )
        .all()
    )
    recent = [
        _payment_out(db, p, invoice_number=inv_no, customer_name=cust_name)
        for p, inv_no, cust_name in recent_rows
    ]
    return CollectionsSummaryOut(
        generated_at=datetime.now(timezone.utc),
        by_currency=list(by_currency.values()),
        recent_payments=recent,
    )


# ---------------------------------------------------------------------------
# Admin collections + invoice decisions (T-358)
# ---------------------------------------------------------------------------


def _admin_scope(db: Session, actor: User) -> list[uuid.UUID] | None:
    """Org ids the actor may bill-scope into; None = superadmin (everything)."""
    if actor.platform_role == "superadmin":
        return None
    return list(
        db.execute(
            select(Membership.organization_id).where(
                Membership.user_id == actor.id,
                Membership.status == "active",
            )
        ).scalars().all()
    )


def _scope_org_ids(
    db: Session, actor: User, admin_user_id: uuid.UUID | None
) -> list[uuid.UUID] | None:
    """Actor scope, optionally narrowed to one admin user's workspaces (T-365)."""
    scoped = _admin_scope(db, actor)
    if admin_user_id is None:
        return scoped
    target = db.get(User, admin_user_id)
    if target is None:
        raise NotFoundError("Admin user not found.")
    if target.platform_role == "superadmin":
        return scoped
    target_orgs = list(
        db.execute(
            select(Membership.organization_id).where(
                Membership.user_id == target.id,
                Membership.status == "active",
            )
        ).scalars().all()
    )
    if scoped is None:
        return target_orgs
    return [o for o in target_orgs if o in scoped]


def _require_billing_scope(db: Session, actor: User, organization_id: uuid.UUID) -> None:
    scoped = _admin_scope(db, actor)
    if scoped is not None and organization_id not in scoped:
        raise ForbiddenError("Workspace is outside your billing scope.")


_BILLED_STATUSES = ("sent", "overdue", "paid", "submitted", "closed", "incomplete")
_OPEN_STATUSES = ("sent", "overdue", "submitted", "incomplete")


@router.get("/admin/billing/collections", response_model=AdminCollectionsOut)
def admin_collections(
    organization_id: uuid.UUID | None = Query(default=None),
    admin_user_id: uuid.UUID | None = Query(default=None),
    project_id: uuid.UUID | None = Query(default=None),
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
) -> AdminCollectionsOut:
    scoped = _scope_org_ids(db, actor, admin_user_id)
    stmt = select(Invoice)
    if organization_id is not None:
        if scoped is not None and organization_id not in scoped:
            raise ForbiddenError("Workspace is outside your billing scope.")
        stmt = stmt.where(Invoice.organization_id == organization_id)
    elif scoped is not None:
        stmt = stmt.where(Invoice.organization_id.in_(scoped))
    if project_id is not None:
        stmt = stmt.where(Invoice.project_id == project_id)
    invoices = db.execute(stmt).scalars().all()

    changed = False
    for invoice in invoices:
        if _sync_overdue(db, invoice):
            changed = True
    if changed:
        db.commit()

    invoice_ids = [inv.id for inv in invoices]
    paid_by_invoice: dict[uuid.UUID, Decimal] = {}
    if invoice_ids:
        for payment in db.execute(
            select(Payment).where(Payment.invoice_id.in_(invoice_ids))
        ).scalars().all():
            paid_by_invoice[payment.invoice_id] = paid_by_invoice.get(
                payment.invoice_id, Decimal("0")
            ) + _money(payment.amount)

    org_names = {
        o.id: o.name
        for o in db.execute(select(Organization)).scalars().all()
    }
    proj_names = {
        p.id: p.name for p in db.execute(select(Project)).scalars().all()
    }

    by_currency: dict[str, CurrencyCollectionOut] = {}
    by_org: dict[tuple[uuid.UUID, str], OrgCollectionOut] = {}
    by_project: dict[tuple[uuid.UUID | None, str], ProjectCollectionOut] = {}

    for invoice in invoices:
        if invoice.status in ("void", "draft"):
            continue
        total = _money(invoice.total)
        paid = _money(paid_by_invoice.get(invoice.id, Decimal("0")))
        balance = _money(total - paid)

        cur = by_currency.setdefault(
            invoice.currency, CurrencyCollectionOut(currency=invoice.currency)
        )
        cur.billed += total
        cur.collected += paid

        org_key = (invoice.organization_id, invoice.currency)
        org_bucket = by_org.setdefault(
            org_key,
            OrgCollectionOut(
                organization_id=invoice.organization_id,
                organization_name=org_names.get(invoice.organization_id),
                currency=invoice.currency,
            ),
        )
        org_bucket.billed += total
        org_bucket.collected += paid
        org_bucket.invoice_count += 1

        proj_key = (invoice.project_id, invoice.currency)
        proj_bucket = by_project.setdefault(
            proj_key,
            ProjectCollectionOut(
                project_id=invoice.project_id,
                project_name=proj_names.get(invoice.project_id) if invoice.project_id else None,
                organization_id=invoice.organization_id,
                organization_name=org_names.get(invoice.organization_id),
                currency=invoice.currency,
            ),
        )
        proj_bucket.billed += total
        proj_bucket.collected += paid
        proj_bucket.invoice_count += 1

        if balance > 0 and invoice.status in _OPEN_STATUSES:
            cur.outstanding += balance
            cur.open_count += 1
            org_bucket.outstanding += balance
            org_bucket.open_count += 1
            proj_bucket.outstanding += balance
        if invoice.status == "overdue":
            cur.overdue_amount += balance
            cur.overdue_count += 1
            org_bucket.overdue_amount += balance
            org_bucket.overdue_count += 1

    recent_stmt = (
        select(Payment, Invoice.invoice_number, Customer.name, Organization.name, Project.name)
        .join(Invoice, Invoice.id == Payment.invoice_id)
        .join(Customer, Customer.id == Invoice.customer_id, isouter=True)
        .join(Organization, Organization.id == Payment.organization_id)
        .join(Project, Project.id == Invoice.project_id, isouter=True)
        .order_by(Payment.received_on.desc(), Payment.created_at.desc())
        .limit(15)
    )
    if scoped is not None:
        recent_stmt = recent_stmt.where(Payment.organization_id.in_(scoped))
    if organization_id is not None:
        recent_stmt = recent_stmt.where(Payment.organization_id == organization_id)
    if project_id is not None:
        recent_stmt = recent_stmt.where(Invoice.project_id == project_id)
    recent_rows = db.execute(recent_stmt).all()
    recent = []
    for payment, inv_no, cust_name, org_name, proj_name in recent_rows:
        base = _payment_out(db, payment, invoice_number=inv_no, customer_name=cust_name)
        recent.append(
            AdminRecentPaymentOut(
                **base.model_dump(),
                organization_name=org_name,
                project_name=proj_name,
            )
        )

    scope_count = len(scoped) if scoped is not None else len(org_names)
    return AdminCollectionsOut(
        generated_at=datetime.now(timezone.utc),
        scope_organization_count=scope_count,
        by_currency=list(by_currency.values()),
        by_org=list(by_org.values()),
        by_project=list(by_project.values()),
        recent_payments=recent,
    )


@router.get("/admin/billing/invoices", response_model=list[AdminInvoiceOut])
def admin_list_invoices(
    invoice_status: Literal["draft", "sent", "paid", "overdue", "submitted", "closed", "incomplete", "void"]
    | None = Query(default=None, alias="status"),
    organization_id: uuid.UUID | None = Query(default=None),
    admin_user_id: uuid.UUID | None = Query(default=None),
    project_id: uuid.UUID | None = Query(default=None),
    sort: InvoiceSort = Query(default="created_desc"),
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=100, ge=1, le=200),
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
) -> list[AdminInvoiceOut]:
    scoped = _scope_org_ids(db, actor, admin_user_id)
    stmt = (
        select(Invoice, Customer.name, Project.name, Organization.name)
        .join(Customer, Customer.id == Invoice.customer_id, isouter=True)
        .join(Project, Project.id == Invoice.project_id, isouter=True)
        .join(Organization, Organization.id == Invoice.organization_id)
        .order_by(*_invoice_order(sort))
    )
    if organization_id is not None:
        if scoped is not None and organization_id not in scoped:
            raise ForbiddenError("Workspace is outside your billing scope.")
        stmt = stmt.where(Invoice.organization_id == organization_id)
    elif scoped is not None:
        stmt = stmt.where(Invoice.organization_id.in_(scoped))
    if invoice_status is not None:
        stmt = stmt.where(Invoice.status == invoice_status)
    if project_id is not None:
        stmt = stmt.where(Invoice.project_id == project_id)
    if q and q.strip():
        stmt = stmt.where(Invoice.invoice_number.ilike(f"%{q.strip()}%"))
    rows = db.execute(stmt.limit(limit)).all()

    changed = False
    out = []
    for invoice, customer_name, project_name, org_name in rows:
        if _sync_overdue(db, invoice):
            changed = True
        base = _invoice_out(db, invoice, customer_name, project_name)
        out.append(AdminInvoiceOut(**base.model_dump(), organization_name=org_name))
    if changed:
        db.commit()
    return out


@router.get("/admin/billing/invoices/{invoice_id}", response_model=AdminInvoiceDetailOut)
def admin_get_invoice(
    invoice_id: uuid.UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
) -> AdminInvoiceDetailOut:
    invoice = db.get(Invoice, invoice_id)
    if invoice is None:
        raise NotFoundError("Invoice not found.")
    _require_billing_scope(db, actor, invoice.organization_id)
    if _sync_overdue(db, invoice):
        db.commit()
        db.refresh(invoice)
    customer = db.get(Customer, invoice.customer_id)
    project = db.get(Project, invoice.project_id) if invoice.project_id else None
    org = db.get(Organization, invoice.organization_id)
    base = _invoice_out(
        db,
        invoice,
        customer.name if customer else None,
        project.name if project else None,
    )
    payments = (
        db.execute(
            select(Payment)
            .where(Payment.invoice_id == invoice.id)
            .order_by(Payment.received_on.desc(), Payment.created_at.desc())
        )
        .scalars()
        .all()
    )
    return AdminInvoiceDetailOut(
        **base.model_dump(),
        organization_name=org.name if org else None,
        items=[
            InvoiceItemOut(
                id=i.id,
                description=i.description,
                quantity=i.quantity,
                unit_price=_money(i.unit_price),
                line_total=_money(i.line_total),
                sort_order=i.sort_order,
            )
            for i in invoice.items
        ],
        payments=[_payment_out(db, p) for p in payments],
        status_log=_status_log_out(db, _invoice_logs(db, invoice.id)),
    )


@router.get(
    "/admin/billing/invoices/{invoice_id}/pdf",
    summary="Download an invoice as a PDF (admin portal)",
)
@limiter.limit("30/minute")
def admin_download_invoice_pdf(
    invoice_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
) -> Response:
    """Platform-admin invoice PDF — same render, scoped to the admin's billing scope."""
    invoice = db.get(Invoice, invoice_id)
    if invoice is None:
        raise NotFoundError("Invoice not found.")
    _require_billing_scope(db, actor, invoice.organization_id)
    organization = db.get(Organization, invoice.organization_id)
    if organization is None:
        raise NotFoundError("Invoice not found.")
    return _invoice_pdf_response(db, invoice, organization)


@router.patch("/admin/billing/invoices/{invoice_id}", response_model=AdminInvoiceOut)
@limiter.limit("60/minute")
def admin_update_invoice(
    invoice_id: uuid.UUID,
    payload: AdminInvoiceUpdateIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
) -> AdminInvoiceOut:
    invoice = db.get(Invoice, invoice_id)
    if invoice is None:
        raise NotFoundError("Invoice not found.")
    _require_billing_scope(db, actor, invoice.organization_id)
    if _sync_overdue(db, invoice):
        db.flush()

    if invoice.status in ("closed", "void"):
        raise ValidationAppError(f"Invoice is {invoice.status} and locked — even for admins.")

    if "items" in payload.model_fields_set and payload.items is not None:
        total = _apply_items(db, invoice, payload.items)
        invoice.subtotal = total
        invoice.total = total

    if "due_date" in payload.model_fields_set:
        invoice.due_date = payload.due_date
    if "notes" in payload.model_fields_set:
        invoice.notes = payload.notes

    if payload.status is not None:
        target = payload.status
        current = invoice.status
        allowed_from = {
            "closed": ("submitted", "paid", "sent", "overdue", "incomplete"),
            "incomplete": ("submitted",),
            "sent": ("incomplete",),
            "void": ("draft", "sent", "overdue", "submitted", "incomplete"),
        }
        if current not in allowed_from.get(target, ()):
            raise ValidationAppError(f"Cannot move a {current} invoice to {target}.")
        invoice.status = target
        _log_status(db, invoice, current, target, actor.id, note=payload.note)

    write_audit(
        db,
        action="INVOICE_ADMIN_UPDATED",
        actor_user_id=actor.id,
        organization_id=invoice.organization_id,
        target_type="invoice",
        target_id=invoice.id,
        metadata={"status": invoice.status},
    )
    db.commit()
    db.refresh(invoice)
    customer = db.get(Customer, invoice.customer_id)
    project = db.get(Project, invoice.project_id) if invoice.project_id else None
    org = db.get(Organization, invoice.organization_id)
    base = _invoice_out(
        db,
        invoice,
        customer.name if customer else None,
        project.name if project else None,
    )
    return AdminInvoiceOut(**base.model_dump(), organization_name=org.name if org else None)


@router.delete("/admin/billing/invoices/{invoice_id}")
@limiter.limit("30/minute")
def admin_delete_void_invoice(
    invoice_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
):
    """Permanently delete a VOID invoice — superadmin only (T-362).

    Items, payments, and the status trail cascade away with the invoice;
    the deletion itself is recorded in the audit log.
    """
    invoice = db.get(Invoice, invoice_id)
    if invoice is None:
        raise NotFoundError("Invoice not found.")
    if invoice.status != "void":
        raise ValidationAppError("Only void invoices can be permanently deleted.")
    number = invoice.invoice_number
    org_id = invoice.organization_id
    db.delete(invoice)
    db.flush()
    write_audit(
        db,
        action="INVOICE_DELETED",
        actor_user_id=actor.id,
        organization_id=org_id,
        target_type="invoice",
        target_id=invoice_id,
        metadata={"invoice_number": number, "status": "void"},
    )
    db.commit()
    return {"ok": True, "deleted": str(invoice_id)}
