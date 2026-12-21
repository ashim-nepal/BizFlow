import { useMemo, useState } from "react";
import {
  AlarmClock,
  Ban,
  Banknote,
  CheckCircle2,
  CircleDollarSign,
  CreditCard,
  FileDown,
  Lock,
  Plus,
  Receipt,
  Send,
  Trash2,
  TriangleAlert,
} from "lucide-react";

import { AppShell, PageLoading } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DueDateText } from "@/components/ui/DueDate";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/toast-context";
import {
  useCollectionsSummary,
  useCreateCustomer,
  useCreateInvoice,
  useCustomers,
  useInvoice,
  useInvoices,
  useRecordPayment,
  useUpdateInvoice,
} from "@/features/billing/hooks";
import { useMyProjects } from "@/features/workspace/hooks";
import { downloadFile } from "@/lib/download";
import { errorMessage } from "@/lib/errors";
import { PAYMENT_METHODS, paymentMethodLabel } from "@/lib/paymentMethods";
import { usePageTitle } from "@/lib/usePageTitle";
import type { CurrencyCollection, Invoice, InvoiceDetail } from "@/lib/types";

const STATUS_META: Record<
  string,
  { label: string; badge: "neutral" | "brand" | "success" | "warning" | "danger" }
> = {
  draft: { label: "Draft", badge: "neutral" },
  sent: { label: "Pending", badge: "brand" },
  overdue: { label: "Overdue", badge: "danger" },
  paid: { label: "Paid", badge: "success" },
  submitted: { label: "Submitted", badge: "warning" },
  closed: { label: "Closed", badge: "success" },
  incomplete: { label: "Incomplete", badge: "danger" },
  void: { label: "Void", badge: "neutral" },
};

function statusLabel(status: string): string {
  return STATUS_META[status]?.label ?? status;
}

const CURRENCIES = ["USD", "EUR", "GBP", "INR", "NPR"];

const STATUS_HINTS: Record<string, string> = {
  draft: "Work in progress — editable anytime, nothing issued yet.",
  sent: "Pending — issued to the customer; payments can be recorded.",
  overdue: "Already past its due date — shown red everywhere until resolved.",
  paid: "Records a full payment now (deposit transaction ID required).",
  submitted:
    "Complete & locked — requires the deposit transaction ID; sent for admin verification.",
};

function money(value: string | number | null | undefined): string {
  const n = Number(value ?? 0);
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(value: string | null | undefined): string {
  return value ? new Date(`${value}T00:00:00`).toLocaleDateString() : "—";
}

function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? { label: status, badge: "neutral" as const };
  return (
    <Badge variant={meta.badge}>
      {status === "closed" && <CheckCircle2 className="size-3.5" aria-hidden />}
      {meta.label}
    </Badge>
  );
}

function relativeTime(value: string): string {
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(value).toLocaleDateString();
}

interface ItemDraft {
  description: string;
  quantity: string;
  unitPrice: string;
}

function CreateInvoiceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const customers = useCustomers();
  const projects = useMyProjects();
  const createCustomer = useCreateCustomer();
  const createInvoice = useCreateInvoice();
  const toast = useToast();

  const [useNewCustomer, setUseNewCustomer] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [status, setStatus] = useState("draft");
  const [paidReference, setPaidReference] = useState("");
  const [paidReceivedOn, setPaidReceivedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [paidMethod, setPaidMethod] = useState("bank_transfer");
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<ItemDraft[]>([{ description: "", quantity: "1", unitPrice: "" }]);

  const previewTotal = useMemo(
    () =>
      items.reduce((sum, item) => {
        const q = Number(item.quantity || 0);
        const p = Number(item.unitPrice || 0);
        return sum + (Number.isFinite(q) && Number.isFinite(p) ? q * p : 0);
      }, 0),
    [items],
  );

  const validItems = items.filter(
    (i) => i.description.trim() && Number(i.quantity) > 0 && Number(i.unitPrice) >= 0,
  );
  const canSave =
    (useNewCustomer ? newName.trim().length >= 2 : Boolean(customerId)) &&
    validItems.length > 0 &&
    validItems.length === items.length &&
    (status !== "paid" && status !== "submitted" ? true : paidReference.trim().length > 0);

  const reset = () => {
    setUseNewCustomer(false);
    setCustomerId("");
    setProjectId("");
    setNewName("");
    setNewEmail("");
    setInvoiceNumber("");
    setStatus("draft");
    setPaidReference("");
    setPaidReceivedOn(new Date().toISOString().slice(0, 10));
    setPaidMethod("bank_transfer");
    setIssueDate(new Date().toISOString().slice(0, 10));
    setDueDate("");
    setCurrency("USD");
    setNotes("");
    setItems([{ description: "", quantity: "1", unitPrice: "" }]);
  };

  const onSave = async () => {
    try {
      let cid = customerId;
      if (useNewCustomer) {
        const created = await createCustomer.mutateAsync({
          name: newName.trim(),
          email: newEmail.trim() || null,
        });
        cid = created.id;
      }
      const invoice = await createInvoice.mutateAsync({
        customer_id: cid,
        project_id: projectId || undefined,
        invoice_number: invoiceNumber.trim() || undefined,
        status,
        ...(status === "paid" || status === "submitted"
          ? {
              paid_reference: paidReference.trim(),
              paid_received_on: paidReceivedOn || undefined,
              paid_method: paidMethod,
            }
          : {}),
        issue_date: issueDate || undefined,
        due_date: dueDate || undefined,
        currency,
        notes: notes.trim() || undefined,
        items: validItems.map((i) => ({
          description: i.description.trim(),
          quantity: i.quantity,
          unit_price: i.unitPrice || "0",
        })),
      });
      toast.success(`Invoice ${invoice.invoice_number} created (${statusLabel(invoice.status).toLowerCase()}).`);
      reset();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const updateItem = (idx: number, patch: Partial<ItemDraft>) =>
    setItems((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New invoice"
      description="Totals are confirmed by the server. Draft invoices can be edited before sending."
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => void onSave()}
            loading={createInvoice.isPending || createCustomer.isPending}
            disabled={!canSave}
            icon={<Plus className="size-4" aria-hidden />}
          >
            Create invoice
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {useNewCustomer ? (
            <>
              <Input
                label="Customer name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Acme Studio"
              />
              <Input
                label="Customer email (optional)"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="billing@acme.example"
              />
            </>
          ) : (
            <>
              <Select
                label="Customer"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                hint={(customers.data ?? []).length === 0 ? "No customers yet — create one." : undefined}
              >
                <option value="">Select customer</option>
                {(customers.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.company ? ` (${c.company})` : ""}
                  </option>
                ))}
              </Select>
              <Input
                label="Invoice number (optional)"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="Auto-generated"
              />
            </>
          )}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-600">
          <input
            type="checkbox"
            checked={useNewCustomer}
            onChange={(e) => setUseNewCustomer(e.target.checked)}
            className="size-4 rounded border-slate-300 text-brand-600"
          />
          New customer instead
        </label>
        <Select label="Project (optional)" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">No project</option>
          {(projects.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Select
          label="Initial status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          hint={STATUS_HINTS[status]}
        >
          <option value="draft">Draft</option>
          <option value="sent">Pending</option>
          <option value="overdue">Overdue</option>
          <option value="paid">Paid</option>
          <option value="submitted">Complete (submit for admin)</option>
        </Select>
        {(status === "paid" || status === "submitted") && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Deposit / Transaction ID"
              value={paidReference}
              onChange={(e) => setPaidReference(e.target.value)}
              placeholder="TRX / UPI ref / cheque no."
              hint={
                status === "paid"
                  ? "Required — recorded as the full payment"
                  : "Required — the money received must be recorded before submitting"
              }
            />
            <Input
              label="Received on"
              type="date"
              value={paidReceivedOn}
              onChange={(e) => setPaidReceivedOn(e.target.value)}
            />
            <Select label="Method" value={paidMethod} onChange={(e) => setPaidMethod(e.target.value)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Input label="Issue date" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
          <Input label="Due date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          <Select label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Line items</span>
          <div className="space-y-2">
            {items.map((item, idx) => (
              <div key={idx} className="flex items-end gap-2">
                <Input
                  label="Description"
                  value={item.description}
                  onChange={(e) => updateItem(idx, { description: e.target.value })}
                  placeholder="Service / product"
                  containerClassName="flex-1"
                />
                <Input
                  label="Qty"
                  value={item.quantity}
                  onChange={(e) => updateItem(idx, { quantity: e.target.value })}
                  inputMode="decimal"
                  containerClassName="w-20"
                />
                <Input
                  label="Unit price"
                  value={item.unitPrice}
                  onChange={(e) => updateItem(idx, { unitPrice: e.target.value })}
                  inputMode="decimal"
                  placeholder="0.00"
                  containerClassName="w-28"
                />
                <span className="w-24 pb-2.5 text-right text-sm font-medium text-slate-700 tabular-nums">
                  {money(Number(item.quantity || 0) * Number(item.unitPrice || 0))}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="mb-1"
                  disabled={items.length === 1}
                  onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label="Remove item"
                  icon={<Trash2 className="size-3.5" aria-hidden />}
                />
              </div>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => setItems((prev) => [...prev, { description: "", quantity: "1", unitPrice: "" }])}
            icon={<Plus className="size-3.5" aria-hidden />}
          >
            Add item
          </Button>
        </div>

        <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
          <span className="font-medium text-slate-600">Total ({currency})</span>
          <span className="text-base font-bold text-slate-900 tabular-nums">{money(previewTotal)}</span>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Notes (optional)</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            placeholder="Payment terms, bank details…"
          />
        </label>
      </div>
    </Dialog>
  );
}

function RecordPaymentForm({ invoice }: { invoice: InvoiceDetail }) {
  const recordPayment = useRecordPayment();
  const toast = useToast();
  const [amount, setAmount] = useState(invoice.balance);
  const [method, setMethod] = useState("bank_transfer");
  const [reference, setReference] = useState("");
  const [receivedOn, setReceivedOn] = useState(() => new Date().toISOString().slice(0, 10));

  // After each payment the balance shrinks — prefill the new outstanding amount
  // (derived during render, no effect needed).
  const [prevBalance, setPrevBalance] = useState(invoice.balance);
  if (invoice.balance !== prevBalance) {
    setPrevBalance(invoice.balance);
    setAmount(invoice.balance);
  }

  const onRecord = async () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Enter a valid amount greater than zero.");
      return;
    }
    if (!reference.trim()) {
      toast.error("Deposit transaction ID is required to record a payment.");
      return;
    }
    try {
      await recordPayment.mutateAsync({
        invoiceId: invoice.id,
        values: {
          amount,
          method,
          reference: reference.trim(),
          received_on: receivedOn || undefined,
        },
      });
      toast.success(`Payment of ${invoice.currency} ${money(value)} recorded.`);
      setAmount("0");
      setReference("");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
      <span className="block text-sm font-semibold text-slate-800">Record money received</span>
      <div className="grid gap-3 sm:grid-cols-4">
        <Input
          label="Amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          inputMode="decimal"
          placeholder="0.00"
        />
        <Select label="Method" value={method} onChange={(e) => setMethod(e.target.value)}>
          {PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
        <Input
          label="Received on"
          type="date"
          value={receivedOn}
          onChange={(e) => setReceivedOn(e.target.value)}
        />
        <Input
          label="Deposit / Transaction ID"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          placeholder="TRX / UPI ref / cheque no."
          hint="Required for every deposit"
        />
      </div>
      <Button
        onClick={() => void onRecord()}
        loading={recordPayment.isPending}
        disabled={!amount || Number(amount) <= 0 || !reference.trim()}
        icon={<CreditCard className="size-4" aria-hidden />}
      >
        Record payment
      </Button>
    </div>
  );
}

function InvoiceDetailDialog({
  invoiceId,
  onClose,
}: {
  invoiceId: string | null;
  onClose: () => void;
}) {
  const detail = useInvoice(invoiceId);
  const updateInvoice = useUpdateInvoice();
  const toast = useToast();
  const invoice = detail.data ?? null;
  // Two-step warning before the creator locks an invoice by marking it
  // complete (T-357): step 1 = understand, step 2 = absolutely sure.
  const [confirmStep, setConfirmStep] = useState(0);
  // Single-confirm for the other status changes (T-362).
  const [pendingConfirm, setPendingConfirm] = useState<"sent" | "void" | null>(null);

  const closeAll = () => {
    setConfirmStep(0);
    onClose();
  };

  // Invoice PDF download (T-255/T-325): protected blob fetch via the API client.
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const onDownloadPdf = async () => {
    if (!invoice) return;
    setDownloadingPdf(true);
    try {
      const filename = await downloadFile(
        `/invoices/${invoice.id}/pdf`,
        `${invoice.invoice_number}.pdf`,
      );
      toast.success(`Downloaded ${filename}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setDownloadingPdf(false);
    }
  };

  const onStatus = async (status: "sent" | "submitted" | "void") => {
    if (!invoice) return;
    try {
      await updateInvoice.mutateAsync({ id: invoice.id, values: { status } });
      toast.success(
        status === "sent"
          ? "Invoice marked pending."
          : status === "submitted"
            ? "Invoice submitted for admin verification."
            : "Invoice voided.",
      );
      setConfirmStep(0);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const canSubmit =
    invoice &&
    (invoice.status === "sent" ||
      invoice.status === "overdue" ||
      invoice.status === "paid" ||
      invoice.status === "incomplete");
  // Marking complete is only allowed once the money received is recorded
  // with its transaction ID — only then does it go to admin verification.
  const hasDepositTxn = Boolean(
    invoice?.payments.some((p) => p.reference && p.reference.trim()),
  );
  const canVoid =
    invoice &&
    (invoice.status === "draft" ||
      invoice.status === "sent" ||
      invoice.status === "overdue" ||
      invoice.status === "incomplete");

  return (
    <>
    <Dialog
      open={Boolean(invoiceId)}
      onClose={closeAll}
      title={invoice ? `Invoice ${invoice.invoice_number}` : "Invoice"}
      description={
        invoice
          ? [
              invoice.customer_name ?? "Customer",
              invoice.project_name ? `Project: ${invoice.project_name}` : null,
              `issued ${fmtDate(invoice.issue_date)}`,
              invoice.created_by_name || invoice.created_by_email
                ? `created by ${invoice.created_by_name ?? invoice.created_by_email}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")
          : undefined
      }
      size="lg"
      footer={
        invoice && (
          <>
            <Button variant="outline" onClick={closeAll}>
              Close
            </Button>
            <Button
              variant="outline"
              onClick={() => void onDownloadPdf()}
              loading={downloadingPdf}
              icon={<FileDown className="size-4" aria-hidden />}
            >
              Download PDF
            </Button>
            {invoice.status === "draft" && (
              <Button
                onClick={() => setPendingConfirm("sent")}
                loading={updateInvoice.isPending}
                icon={<Send className="size-4" aria-hidden />}
              >
                Mark pending
              </Button>
            )}
            {canSubmit && (
              <Button
                onClick={() => setConfirmStep(1)}
                disabled={!hasDepositTxn}
                icon={<CheckCircle2 className="size-4" aria-hidden />}
              >
                Mark complete
              </Button>
            )}
            {canVoid && (
              <Button
                variant="outline"
                onClick={() => setPendingConfirm("void")}
                loading={updateInvoice.isPending}
                icon={<Ban className="size-4" aria-hidden />}
              >
                Void invoice
              </Button>
            )}
          </>
        )
      }
    >
      {detail.isLoading ? (
        <p className="py-6 text-center text-sm text-slate-400">Loading invoice…</p>
      ) : invoice ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={invoice.status} />
            <Badge variant="neutral">
              {invoice.currency} {money(invoice.total)}
            </Badge>
            {invoice.project_name && <Badge variant="brand">Project: {invoice.project_name}</Badge>}
            {invoice.due_date && <DueDateText date={invoice.due_date} status={invoice.status} className="text-sm" />}
            {Number(invoice.balance) > 0 && invoice.status !== "void" && (
              <Badge variant="warning">balance {money(invoice.balance)}</Badge>
            )}
          </div>

          {invoice.status === "submitted" && (
            <Alert variant="warning">
              <span className="flex items-center gap-2">
                <Lock className="size-4 shrink-0" aria-hidden />
                Submitted and locked — waiting for an admin to close or return it. You can still
                record payments received.
              </span>
            </Alert>
          )}
          {invoice.status === "closed" && (
            <Alert variant="success">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                {invoice.completed_by_name || invoice.completed_by_email
                  ? `Marked complete by ${invoice.completed_by_name ?? invoice.completed_by_email} — this invoice is finalized.`
                  : "Closed by an admin — this invoice is finalized."}
              </span>
            </Alert>
          )}
          {invoice.status === "incomplete" && (
            <Alert variant="error">
              Returned incomplete by an admin — fix the details (see status history) and mark it
              complete again.
            </Alert>
          )}
          {canSubmit && !hasDepositTxn && (
            <Alert variant="warning" title="Deposit transaction ID required">
              The money received must be recorded with its transaction ID before this invoice can
              be marked complete — only then is it sent to an admin for final verification.
            </Alert>
          )}

          <div className="overflow-hidden rounded-lg border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2 font-semibold">Description</th>
                  <th className="px-3 py-2 text-right font-semibold">Qty</th>
                  <th className="px-3 py-2 text-right font-semibold">Unit price</th>
                  <th className="px-3 py-2 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {invoice.items.map((item) => (
                  <tr key={item.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 text-slate-800">{item.description}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-600">{item.quantity}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-600">{money(item.unit_price)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-800">{money(item.line_total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Total</dt>
              <dd className="mt-1 font-bold text-slate-900 tabular-nums">{money(invoice.total)}</dd>
            </div>
            <div className="rounded-lg bg-emerald-50 px-3 py-2">
              <dt className="text-xs font-semibold tracking-wide text-emerald-700 uppercase">Received</dt>
              <dd className="mt-1 font-bold text-emerald-800 tabular-nums">{money(invoice.amount_paid)}</dd>
            </div>
            <div className={`rounded-lg px-3 py-2 ${invoice.status === "overdue" ? "bg-rose-50" : "bg-slate-50"}`}>
              <dt className={`text-xs font-semibold tracking-wide uppercase ${invoice.status === "overdue" ? "text-rose-700" : "text-slate-500"}`}>Balance</dt>
              <dd className={`mt-1 font-bold tabular-nums ${invoice.status === "overdue" ? "text-rose-800" : "text-slate-900"}`}>{money(invoice.balance)}</dd>
            </div>
          </dl>

          {invoice.notes && (
            <p className="text-sm whitespace-pre-wrap text-slate-600">{invoice.notes}</p>
          )}

          {invoice.payments.length > 0 && (
            <div>
              <span className="block text-sm font-semibold text-slate-700">Payments received</span>
              <ul className="mt-2 space-y-1.5">
                {invoice.payments.map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-sm"
                  >
                    <span className="text-slate-700">
                      <strong className="tabular-nums">{money(p.amount)} {invoice.currency}</strong>
                      <span className="text-slate-400">
                        {" "}· {paymentMethodLabel(p.method)}
                        {p.reference ? ` · txn ${p.reference}` : ""}
                      </span>
                    </span>
                    <span className="text-xs text-slate-400">
                      {fmtDate(p.received_on)}
                      {p.created_by_email ? ` · ${p.created_by_email}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(invoice.status === "sent" ||
            invoice.status === "overdue" ||
            invoice.status === "submitted") && (
            <RecordPaymentForm key={invoice.id} invoice={invoice} />
          )}
          {invoice.status === "draft" && (
            <Alert variant="info">This invoice is a draft. Mark it pending to start recording payments.</Alert>
          )}
          {invoice.status === "paid" && (
            <Alert variant="success">Fully paid — nothing outstanding on this invoice.</Alert>
          )}

          {invoice.status_log.length > 0 && (
            <div>
              <span className="block text-sm font-semibold text-slate-700">Status history</span>
              <ol className="relative mt-2 ml-1 space-y-0 border-l border-slate-200 pl-4">
                {invoice.status_log.map((entry) => (
                  <li key={entry.id} className="relative pb-3 last:pb-0">
                    <span
                      className="absolute top-1 -left-[21px] size-2.5 rounded-full bg-brand-500 ring-2 ring-white"
                      aria-hidden
                    />
                    <p className="text-sm text-slate-800">
                      <strong>
                        {entry.from_status ? `${statusLabel(entry.from_status)} → ` : ""}
                        {statusLabel(entry.to_status)}
                      </strong>
                    </p>
                    <p className="text-xs text-slate-400">
                      {relativeTime(entry.created_at)} ·{" "}
                      {entry.actor_email ?? (entry.actor_user_id ? "team member" : "system")}
                      {entry.note ? ` · ${entry.note}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-slate-400">Invoice not found.</p>
      )}
    </Dialog>

    {/* Double-warning before the creator locks the invoice (T-357) */}
    <Dialog
      open={confirmStep === 1}
      onClose={() => setConfirmStep(0)}
      title="Mark invoice complete?"
      description="This locks the invoice for you."
      footer={
        <>
          <Button variant="outline" onClick={() => setConfirmStep(0)}>
            Cancel
          </Button>
          <Button onClick={() => setConfirmStep(2)} icon={<TriangleAlert className="size-4" aria-hidden />}>
            I understand — continue
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        <TriangleAlert className="size-8 shrink-0 text-amber-500" aria-hidden />
        <div className="space-y-2 text-sm text-slate-600">
          <p>
            <strong className="text-slate-900">Warning:</strong> marking this invoice complete
            locks it immediately. You will no longer be able to edit items, dates, notes or
            status.
          </p>
          <p>An admin will review it next and either close it (final) or return it as incomplete.</p>
        </div>
      </div>
    </Dialog>

    <Dialog
      open={confirmStep === 2}
      onClose={() => setConfirmStep(0)}
      title="Are you absolutely sure?"
      description="This cannot be undone by you."
      footer={
        <>
          <Button variant="outline" onClick={() => setConfirmStep(1)}>
            Go back
          </Button>
          <Button
            onClick={() => void onStatus("submitted")}
            loading={updateInvoice.isPending}
            icon={<Lock className="size-4" aria-hidden />}
          >
            Yes, mark complete &amp; lock
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        <TriangleAlert className="size-8 shrink-0 text-rose-500" aria-hidden />
        <div className="space-y-2 text-sm text-slate-600">
          <p>
            <strong className="text-slate-900">Final confirmation:</strong> once submitted, only
            an admin can change this invoice&apos;s status. Make sure amounts, the project, and
            every deposit transaction ID are correct before you continue.
          </p>
        </div>
      </div>
    </Dialog>

    <ConfirmDialog
      open={pendingConfirm !== null}
      onClose={() => setPendingConfirm(null)}
      onConfirm={() => {
        if (pendingConfirm) {
          void onStatus(pendingConfirm);
          setPendingConfirm(null);
        }
      }}
      title={pendingConfirm === "void" ? "Void this invoice?" : "Mark invoice pending?"}
      description={
        pendingConfirm === "void"
          ? "Voiding cancels this invoice for good. It stays visible in your records as Void, but it can no longer be edited, paid, or reopened by you."
          : "This issues the invoice to the customer as pending. You can then record payments (with transaction IDs) against it."
      }
      confirmLabel={pendingConfirm === "void" ? "Yes, void invoice" : "Yes, mark pending"}
      danger={pendingConfirm === "void"}
      loading={updateInvoice.isPending}
    />
    </>
  );
}

function CollectionKpis({ primary }: { primary: CurrencyCollection | null }) {
  const cards = [
    {
      label: "Total billed",
      value: primary ? money(primary.billed) : "0.00",
      sub: primary ? primary.currency : "—",
      icon: Receipt,
      tone: "bg-brand-50 text-brand-600",
    },
    {
      label: "Collected",
      value: primary ? money(primary.collected) : "0.00",
      sub: "money received",
      icon: Banknote,
      tone: "bg-emerald-50 text-emerald-600",
    },
    {
      label: "Outstanding",
      value: primary ? money(primary.outstanding) : "0.00",
      sub: primary ? `${primary.open_count} open invoice(s)` : "—",
      icon: CircleDollarSign,
      tone: "bg-indigo-50 text-indigo-600",
    },
    {
      label: "Overdue",
      value: primary ? money(primary.overdue_amount) : "0.00",
      sub: primary ? `${primary.overdue_count} overdue` : "—",
      icon: AlarmClock,
      tone: "bg-rose-50 text-rose-600",
    },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((c) => (
        <Card key={c.label}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{c.label}</p>
              <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">{c.value}</p>
              <p className="mt-1 text-xs text-slate-400">{c.sub}</p>
            </div>
            <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${c.tone}`}>
              <c.icon className="size-4" aria-hidden />
            </span>
          </div>
        </Card>
      ))}
    </div>
  );
}

export function InvoicesPage() {
  usePageTitle("Invoices — BizFlow");
  const [tab, setTab] = useState<"invoices" | "payments">("invoices");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("created_desc");
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const invoices = useInvoices({ status: status || undefined, sort, q: q || undefined });
  const summary = useCollectionsSummary();

  const primary = useMemo<CurrencyCollection | null>(() => {
    const buckets = summary.data?.by_currency ?? [];
    if (buckets.length === 0) return null;
    return [...buckets].sort((a, b) => Number(b.billed) - Number(a.billed))[0];
  }, [summary.data]);

  if (invoices.isLoading && !invoices.data) return <PageLoading />;

  const items = invoices.data ?? [];

  return (
    <AppShell title="Invoices">
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-900">
              <Receipt className="size-5 text-brand-600" aria-hidden />
              Invoices & collections
            </h2>
            <p className="text-sm text-slate-500">
              Bill your customers, record money received, and track what's still outstanding.
            </p>
          </div>
          <Button onClick={() => setCreateOpen(true)} icon={<Plus className="size-4" aria-hidden />}>
            New invoice
          </Button>
        </div>

        <CollectionKpis primary={primary} />

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 card-shadow">
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Billing view">
            {(
              [
                { id: "invoices", label: "Invoices" },
                { id: "payments", label: "Recent payments" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors ${
                  tab === item.id
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          {tab === "invoices" && (
            <>
              <div className="flex flex-wrap gap-1.5" aria-label="Status filter">
                {[
                  { id: "", label: "All" },
                  { id: "draft", label: "Draft" },
                  { id: "sent", label: "Pending" },
                  { id: "overdue", label: "Overdue" },
                  { id: "paid", label: "Paid" },
                  { id: "submitted", label: "Submitted" },
                  { id: "closed", label: "Closed" },
                  { id: "incomplete", label: "Incomplete" },
                  { id: "void", label: "Void" },
                ].map((item) => (
                  <button
                    key={item.id || "all"}
                    type="button"
                    onClick={() => setStatus(item.id)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                      status === item.id
                        ? "bg-ink-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <Input
                label=""
                placeholder="Search invoice number…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                containerClassName="min-w-52 flex-1"
                aria-label="Search invoices"
              />
              <Select
                label=""
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                containerClassName="w-52"
                aria-label="Sort invoices"
              >
                <option value="created_desc">Newest first</option>
                <option value="created_asc">Oldest first</option>
                <option value="due_asc">Due date — soonest</option>
                <option value="due_desc">Due date — latest</option>
                <option value="amount_desc">Amount — high to low</option>
                <option value="amount_asc">Amount — low to high</option>
              </Select>
            </>
          )}
        </div>

        {invoices.isError && (
          <Alert variant="error">Couldn't load invoices. Refresh and try again.</Alert>
        )}

        {tab === "invoices" ? (
          <Card>
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle>Invoices</CardTitle>
                <CardDescription>
                  {items.length} {status ? `${status} ` : ""}invoice{items.length === 1 ? "" : "s"}
                </CardDescription>
              </div>
              <Badge variant="brand">{items.length}</Badge>
            </div>
            {items.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-400">
                No invoices{status ? ` with status "${status}"` : ""} yet — create your first one.
              </p>
            ) : (
              <ul className="mt-4 space-y-2">
                {items.map((invoice: Invoice) => (
                  <li key={invoice.id}>
                    <button
                      type="button"
                      onClick={() => setDetailId(invoice.id)}
                      className="flex w-full flex-wrap items-center gap-3 rounded-lg border border-slate-100 px-3 py-2.5 text-left transition-colors hover:border-slate-200 hover:bg-slate-50/60"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-800">
                          {invoice.invoice_number}
                          <span className="text-slate-400"> · {invoice.customer_name ?? "Customer"}</span>
                          {invoice.project_name && (
                            <span className="text-brand-600"> · {invoice.project_name}</span>
                          )}
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-500">
                          issued {fmtDate(invoice.issue_date)}
                          {invoice.due_date && (
                            <>
                              {" · "}
                              <DueDateText date={invoice.due_date} status={invoice.status} />
                            </>
                          )}
                          {Number(invoice.amount_paid) > 0 &&
                            ` · received ${money(invoice.amount_paid)}`}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-bold text-slate-900 tabular-nums">
                          {invoice.currency} {money(invoice.total)}
                        </span>
                        {Number(invoice.balance) > 0 && invoice.status !== "void" && (
                          <span className="block text-xs text-slate-400 tabular-nums">
                            balance {money(invoice.balance)}
                          </span>
                        )}
                      </span>
                      <StatusBadge status={invoice.status} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : (
          <Card>
            <CardTitle>Recent payments</CardTitle>
            <CardDescription>Latest money received across this workspace.</CardDescription>
            {(summary.data?.recent_payments ?? []).length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-400">
                No payments recorded yet — open a sent invoice and record money received.
              </p>
            ) : (
              <ul className="mt-4 space-y-2">
                {(summary.data?.recent_payments ?? []).map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-sm"
                  >
                    <span className="min-w-0">
                      <strong className="text-slate-800 tabular-nums">{money(p.amount)}</strong>
                      <span className="text-slate-500">
                        {" "}
                        · {p.invoice_number ?? "invoice"} · {p.customer_name ?? "—"} · {paymentMethodLabel(p.method)}
                        {p.reference ? ` · ${p.reference}` : ""}
                      </span>
                    </span>
                    <span className="text-xs text-slate-400">{fmtDate(p.received_on)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        <CreateInvoiceDialog open={createOpen} onClose={() => setCreateOpen(false)} />
        <InvoiceDetailDialog invoiceId={detailId} onClose={() => setDetailId(null)} />
      </div>
    </AppShell>
  );
}

export default InvoicesPage;
