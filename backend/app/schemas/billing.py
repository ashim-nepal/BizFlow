"""Billing schemas (T-254, T-350): customers, invoices, payments, collections."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class _In(BaseModel):
    # Input models reject unknown keys — mass-assignment guard (T-260).
    model_config = ConfigDict(extra="forbid")


# ---------------------------------------------------------------------------
# Customers
# ---------------------------------------------------------------------------


class CustomerOut(_Base):
    id: uuid.UUID
    organization_id: uuid.UUID
    name: str
    email: str | None = None
    phone: str | None = None
    company: str | None = None
    notes: str | None = None
    archived_at: datetime | None = None
    created_at: datetime


class CustomerDetailOut(CustomerOut):
    project_count: int = 0
    invoice_count: int = 0
    open_invoice_count: int = 0


class CustomerCreateIn(_In):
    name: str = Field(min_length=2, max_length=255)
    email: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=50)
    company: str | None = Field(default=None, max_length=255)
    notes: str | None = Field(default=None, max_length=2000)


class CustomerUpdateIn(_In):
    name: str | None = Field(default=None, max_length=255)
    email: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=50)
    company: str | None = Field(default=None, max_length=255)
    notes: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def _require_change(self):
        if not self.model_fields_set:
            raise ValueError("Provide at least one field to update.")
        return self


# ---------------------------------------------------------------------------
# Invoices + items
# ---------------------------------------------------------------------------


class InvoiceItemIn(_In):
    description: str = Field(min_length=1, max_length=512)
    quantity: Decimal = Field(default=Decimal("1"), gt=0, max_digits=12, decimal_places=3)
    unit_price: Decimal = Field(default=Decimal("0"), ge=0, max_digits=14, decimal_places=2)


class InvoiceItemOut(_Base):
    id: uuid.UUID
    description: str
    quantity: Decimal
    unit_price: Decimal
    line_total: Decimal
    sort_order: int


class InvoiceCreateIn(_In):
    customer_id: uuid.UUID
    project_id: uuid.UUID | None = None
    invoice_number: str | None = Field(default=None, max_length=64)
    issue_date: date | None = None
    due_date: date | None = None
    currency: str = Field(default="USD", min_length=3, max_length=3)
    notes: str | None = Field(default=None, max_length=2000)
    items: list[InvoiceItemIn] = Field(min_length=1, max_length=100)
    # Initial status chosen at creation (T-360). Admin-only outcomes
    # (closed/incomplete) are deliberately not selectable here.
    status: Literal["draft", "sent", "overdue", "paid", "submitted"] = "draft"
    # When created as paid or submitted, a full payment carrying the
    # deposit transaction ID is recorded atomically — submitting always
    # requires a verified money-received record.
    paid_reference: str | None = Field(default=None, max_length=128)
    paid_received_on: date | None = None
    paid_method: Literal["cash_deposit", "bank_transfer", "card", "cheque", "mobile_wallet", "other"] = (
        "bank_transfer"
    )

    @model_validator(mode="after")
    def _paid_requires_txn(self):
        if self.status in ("paid", "submitted") and not (
            self.paid_reference and self.paid_reference.strip()
        ):
            raise ValueError(
                "Deposit transaction ID is required when creating a paid or submitted invoice."
            )
        return self


class InvoiceUpdateIn(_In):
    # Member-side transitions only; submitted locks the invoice for the user
    # (T-357). Admin close/incomplete decisions live in AdminInvoiceUpdateIn.
    status: Literal["sent", "submitted", "void"] | None = None
    due_date: date | None = None
    notes: str | None = Field(default=None, max_length=2000)
    items: list[InvoiceItemIn] | None = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def _require_change(self):
        if not self.model_fields_set:
            raise ValueError("Provide at least one field to update.")
        return self


class InvoiceStatusLogOut(_Base):
    id: uuid.UUID
    from_status: str | None = None
    to_status: str
    actor_user_id: uuid.UUID | None = None
    actor_email: str | None = None
    actor_name: str | None = None
    note: str | None = None
    created_at: datetime


class InvoiceOut(_Base):
    id: uuid.UUID
    organization_id: uuid.UUID
    customer_id: uuid.UUID
    customer_name: str | None = None
    project_id: uuid.UUID | None = None
    project_name: str | None = None
    invoice_number: str
    issue_date: date
    due_date: date | None = None
    status: str
    currency: str
    subtotal: Decimal
    total: Decimal
    amount_paid: Decimal = Decimal("0")
    balance: Decimal = Decimal("0")
    notes: str | None = None
    created_by_email: str | None = None
    created_by_name: str | None = None
    completed_by_email: str | None = None
    completed_by_name: str | None = None
    completed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime | None = None


class InvoiceDetailOut(InvoiceOut):
    items: list[InvoiceItemOut] = []
    payments: list["PaymentOut"] = []
    status_log: list[InvoiceStatusLogOut] = []


class AdminInvoiceOut(InvoiceOut):
    organization_name: str | None = None


class AdminInvoiceDetailOut(AdminInvoiceOut):
    items: list[InvoiceItemOut] = []
    payments: list["PaymentOut"] = []
    status_log: list[InvoiceStatusLogOut] = []


class AdminInvoiceUpdateIn(_In):
    # Admin decisions (T-357): close (green) or return incomplete (red);
    # sent reopens an incomplete invoice back to pending.
    status: Literal["closed", "incomplete", "void", "sent"] | None = None
    note: str | None = Field(default=None, max_length=1000)
    due_date: date | None = None
    notes: str | None = Field(default=None, max_length=2000)
    items: list[InvoiceItemIn] | None = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def _require_change(self):
        if not self.model_fields_set:
            raise ValueError("Provide at least one field to update.")
        return self


# ---------------------------------------------------------------------------
# Payments + collections
# ---------------------------------------------------------------------------


class PaymentIn(_In):
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    # Real-world deposit channels (T-361).
    method: Literal["cash_deposit", "bank_transfer", "card", "cheque", "mobile_wallet", "other"] = (
        "bank_transfer"
    )
    # Deposit transaction ID — required so every collection is traceable (T-356).
    reference: str = Field(min_length=1, max_length=128)
    received_on: date | None = None
    notes: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def _require_reference(self):
        if not self.reference.strip():
            raise ValueError("Deposit transaction ID is required.")
        return self


class PaymentOut(_Base):
    id: uuid.UUID
    invoice_id: uuid.UUID
    amount: Decimal
    method: str
    reference: str | None = None
    received_on: date
    notes: str | None = None
    created_at: datetime
    created_by_email: str | None = None


class RecentPaymentOut(PaymentOut):
    invoice_number: str | None = None
    customer_name: str | None = None


class CurrencyCollectionOut(_Base):
    currency: str
    billed: Decimal = Decimal("0")
    collected: Decimal = Decimal("0")
    outstanding: Decimal = Decimal("0")
    overdue_amount: Decimal = Decimal("0")
    overdue_count: int = 0
    open_count: int = 0


class CollectionsSummaryOut(_Base):
    generated_at: datetime
    by_currency: list[CurrencyCollectionOut] = []
    recent_payments: list[RecentPaymentOut] = []


# ---------------------------------------------------------------------------
# Admin collections (T-358): gross across scoped workspaces, by org/project
# ---------------------------------------------------------------------------


class OrgCollectionOut(_Base):
    organization_id: uuid.UUID
    organization_name: str | None = None
    currency: str
    billed: Decimal = Decimal("0")
    collected: Decimal = Decimal("0")
    outstanding: Decimal = Decimal("0")
    overdue_amount: Decimal = Decimal("0")
    overdue_count: int = 0
    open_count: int = 0
    invoice_count: int = 0


class ProjectCollectionOut(_Base):
    project_id: uuid.UUID | None = None
    project_name: str | None = None
    organization_id: uuid.UUID | None = None
    organization_name: str | None = None
    currency: str
    billed: Decimal = Decimal("0")
    collected: Decimal = Decimal("0")
    outstanding: Decimal = Decimal("0")
    invoice_count: int = 0


class AdminRecentPaymentOut(RecentPaymentOut):
    organization_name: str | None = None
    project_name: str | None = None


class AdminCollectionsOut(_Base):
    generated_at: datetime
    scope_organization_count: int = 0
    by_currency: list[CurrencyCollectionOut] = []
    by_org: list[OrgCollectionOut] = []
    by_project: list[ProjectCollectionOut] = []
    recent_payments: list[AdminRecentPaymentOut] = []
