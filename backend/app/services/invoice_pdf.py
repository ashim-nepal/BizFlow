"""Invoice PDF rendering (T-255).

ReportLab builds the document entirely in memory (no temp files, nothing
guessable on disk); the endpoint streams it back with an attachment
content-disposition.  Org scope and authz are enforced by the caller.
"""

import io
import re
from datetime import datetime
from decimal import Decimal
from typing import Any
from xml.sax.saxutils import escape as xml_escape

from app.models import Customer, Invoice, Organization, Payment, Project

_STATUS_COLORS = {
    "draft": "#64748B",
    "sent": "#1D4ED8",
    "overdue": "#E11D48",
    "paid": "#16A34A",
    "submitted": "#7C3AED",
    "closed": "#16A34A",
    "incomplete": "#E11D48",
    "void": "#64748B",
}

_PAYMENT_METHODS = {
    "cash_deposit": "Cash deposit",
    "bank_transfer": "Bank transfer",
    "card": "Card",
    "cheque": "Cheque",
    "mobile_wallet": "Mobile wallet / UPI",
    "other": "Other",
}


def _money(value: Decimal) -> str:
    return f"{Decimal(value):,.2f}"


def _safe_filename(invoice_number: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", invoice_number).strip("-")
    return f"Invoice-{cleaned or 'document'}.pdf"


def _person(name: str | None, email: str | None) -> str:
    if name and email:
        return f"<b>{xml_escape(name)}</b><br/>{xml_escape(email)}"
    if name or email:
        return f"<b>{xml_escape(name or email)}</b>"
    return "—"


def build_invoice_pdf(
    *,
    invoice: Invoice,
    organization: Organization,
    customer: Customer | None,
    project: Project | None,
    items: list[Any],
    payments: list[tuple[Payment, str | None]],
    paid_total: Decimal,
    generated_at: datetime,
    initiator_name: str | None = None,
    initiator_email: str | None = None,
    completed_by_name: str | None = None,
    completed_by_email: str | None = None,
    completed_at: datetime | None = None,
) -> tuple[bytes, str]:
    """Render one invoice; returns ``(pdf_bytes, filename)``."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buffer = io.BytesIO()
    document = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=f"Invoice {invoice.invoice_number}",
        author=organization.name,
    )

    styles = getSampleStyleSheet()
    brand = ParagraphStyle(
        "Brand", parent=styles["Title"], fontSize=16, leading=20, spaceAfter=0
    )
    label = ParagraphStyle(
        "Label", parent=styles["Normal"], fontSize=8, textColor=colors.HexColor("#64748B")
    )
    body = ParagraphStyle(
        "Body", parent=styles["Normal"], fontSize=9, leading=12
    )
    body_bold = ParagraphStyle(
        "BodyBold", parent=body, fontName="Helvetica-Bold"
    )

    story: list[Any] = []

    # Header ------------------------------------------------------------
    status_color = colors.HexColor(_STATUS_COLORS.get(invoice.status, "#64748B"))
    header = Table(
        [
            [
                Paragraph(f"<b>{xml_escape(organization.name)}</b>", brand),
                Paragraph(
                    f'<font size="18" color="#1D4ED8"><b>INVOICE</b></font><br/>'
                    f'<font size="11"><b>{xml_escape(invoice.invoice_number)}</b></font>',
                    styles["Normal"],
                ),
            ],
        ],
        colWidths=[110 * mm, 68 * mm],
    )
    header.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ALIGN", (1, 0), (1, 0), "RIGHT"),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(header)
    story.append(Spacer(1, 4 * mm))

    # Status / dates bar ------------------------------------------------
    status_text = invoice.status.upper().replace("_", " ")
    meta = Table(
        [
            [
                Paragraph(f'<font color="{_STATUS_COLORS.get(invoice.status, "#64748B")}">'
                          f"<b>{status_text}</b></font>", body),
                Paragraph(f"Issued: <b>{invoice.issue_date}</b>", body),
                Paragraph(
                    f"Due: <b>{invoice.due_date if invoice.due_date else '—'}</b>", body
                ),
                Paragraph(f"Currency: <b>{invoice.currency}</b>", body),
            ]
        ],
        colWidths=[44 * mm, 44 * mm, 44 * mm, 46 * mm],
    )
    meta.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F1F5F9")),
                ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#E2E8F0")),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(meta)
    story.append(Spacer(1, 5 * mm))

    # Bill-to -----------------------------------------------------------
    bill_lines = []
    if customer is not None:
        bill_lines.append(f"<b>{xml_escape(customer.name)}</b>")
        if customer.company:
            bill_lines.append(xml_escape(customer.company))
        if customer.email:
            bill_lines.append(xml_escape(customer.email))
        if customer.phone:
            bill_lines.append(xml_escape(customer.phone))
    else:
        bill_lines.append("<i>Customer removed</i>")
    if project is not None:
        bill_lines.append(f"Project: <b>{xml_escape(project.name)}</b>")

    bill_to = Table(
        [
            [
                Paragraph("<b>BILL TO</b>", label),
                Paragraph("<b>PROJECT</b>" if project is not None else "", label),
            ],
            [
                Paragraph("<br/>".join(bill_lines), body),
                Paragraph(xml_escape(project.name) if project is not None else "", body),
            ],
        ],
        colWidths=[110 * mm, 68 * mm],
    )
    bill_to.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LINEBELOW", (0, 0), (-1, 0), 0.5, colors.HexColor("#E2E8F0")),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    story.append(bill_to)
    story.append(Spacer(1, 5 * mm))

    # Initiator / marked complete by -------------------------------------
    completed_text = _person(completed_by_name, completed_by_email)
    if completed_by_name or completed_by_email:
        if completed_at is not None:
            completed_text += (
                f'<br/><font size="8" color="#64748B">'
                f"Marked on {completed_at.strftime('%Y-%m-%d')}</font>"
            )
    else:
        completed_text = "<i>Not marked complete</i>"
    initiator_details = Table(
        [
            [
                Paragraph("<b>INITIATOR</b>", label),
                Paragraph("<b>MARKED COMPLETE BY</b>", label),
            ],
            [
                Paragraph(_person(initiator_name, initiator_email), body),
                Paragraph(completed_text, body),
            ],
        ],
        colWidths=[110 * mm, 68 * mm],
    )
    initiator_details.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LINEBELOW", (0, 0), (-1, 0), 0.5, colors.HexColor("#E2E8F0")),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    story.append(initiator_details)
    story.append(Spacer(1, 5 * mm))

    # Items -------------------------------------------------------------
    item_rows = [["#", "Description", "Qty", "Unit price", "Line total"]]
    for idx, item in enumerate(items, start=1):
        item_rows.append(
            [
                str(idx),
                Paragraph(xml_escape(str(item.description)), body),
                f"{item.quantity:g}",
                _money(item.unit_price),
                _money(item.line_total),
            ]
        )
    items_table = Table(item_rows, colWidths=[10 * mm, 88 * mm, 20 * mm, 30 * mm, 30 * mm])
    items_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1D4ED8")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("ALIGN", (2, 0), (-1, -1), "RIGHT"),
                ("ALIGN", (0, 0), (0, -1), "CENTER"),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(items_table)
    story.append(Spacer(1, 4 * mm))

    # Totals ------------------------------------------------------------
    balance = Decimal(invoice.total) - paid_total
    total_rows = [
        ["Subtotal", _money(invoice.subtotal)],
        ["Total", _money(invoice.total)],
        ["Paid", _money(paid_total)],
        ["Balance due", _money(balance)],
    ]
    totals = Table(total_rows, colWidths=[45 * mm, 35 * mm])
    totals.setStyle(
        TableStyle(
            [
                ("ALIGN", (1, 0), (1, -1), "RIGHT"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("FONTNAME", (0, 2), (-1, 3), "Helvetica-Bold"),
                ("LINEABOVE", (0, 2), (-1, 2), 0.8, colors.HexColor("#CBD5E1")),
                ("TEXTCOLOR", (0, 3), (1, 3), status_color if invoice.status == "overdue" else colors.HexColor("#0F172A")),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    story.append(Table([[ "", totals]], colWidths=[88 * mm, 90 * mm],
                       style=TableStyle([("ALIGN", (1, 0), (1, 0), "RIGHT"),
                                         ("VALIGN", (0, 0), (-1, -1), "TOP")])))
    story.append(Spacer(1, 5 * mm))

    # Payments ----------------------------------------------------------
    if payments:
        story.append(Paragraph("<b>PAYMENTS RECEIVED</b>", label))
        story.append(Spacer(1, 2 * mm))
        pay_rows = [["Date", "Method", "Transaction ID", "Amount", "Recorded by"]]
        for payment, recorder in payments:
            pay_rows.append(
                [
                    str(payment.received_on),
                    _PAYMENT_METHODS.get(payment.method or "", payment.method or "—"),
                    payment.reference or "—",
                    _money(payment.amount),
                    recorder or "—",
                ]
            )
        pay_table = Table(pay_rows, colWidths=[26 * mm, 40 * mm, 46 * mm, 28 * mm, 38 * mm])
        pay_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("ALIGN", (3, 0), (3, -1), "RIGHT"),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(pay_table)
        story.append(Spacer(1, 5 * mm))

    # Notes -------------------------------------------------------------
    if invoice.notes:
        story.append(Paragraph("<b>NOTES</b>", label))
        story.append(Paragraph(xml_escape(invoice.notes).replace("\n", "<br/>"), body))
        story.append(Spacer(1, 5 * mm))

    # Footer ------------------------------------------------------------
    story.append(
        Paragraph(
            f"Generated by BizFlow on {generated_at.strftime('%Y-%m-%d %H:%M UTC')} "
            f"· {xml_escape(organization.name)} · {xml_escape(invoice.invoice_number)}",
            label,
        )
    )

    document.build(story)
    return buffer.getvalue(), _safe_filename(invoice.invoice_number)
