import { useMemo, useState } from "react";
import {
  AlarmClock,
  Ban,
  Banknote,
  CheckCircle2,
  CircleDollarSign,
  FileDown,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
  XCircle,
} from "lucide-react";

import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { DueDateText } from "@/components/ui/DueDate";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/toast-context";
import {
  useAdminCollections,
  useAdminInvoice,
  useAdminInvoices,
  useAdminOrganizations,
  useAdminProjects,
  useAdminUsers,
  useDeleteAdminInvoice,
  useUpdateAdminInvoice,
} from "@/features/admin/hooks";
import { useMe } from "@/features/auth/hooks";
import { downloadFile } from "@/lib/download";
import { errorMessage } from "@/lib/errors";
import { paymentMethodLabel } from "@/lib/paymentMethods";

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

function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? { label: status, badge: "neutral" as const };
  return (
    <Badge variant={meta.badge}>
      {status === "closed" && <CheckCircle2 className="size-3.5" aria-hidden />}
      {status === "incomplete" && <XCircle className="size-3.5" aria-hidden />}
      {meta.label}
    </Badge>
  );
}

function money(value: string | number | null | undefined): string {
  const n = Number(value ?? 0);
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(value: string | null | undefined): string {
  return value ? new Date(`${value}T00:00:00`).toLocaleDateString() : "—";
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

function AdminInvoiceDetailDialog({
  invoiceId,
  onClose,
}: {
  invoiceId: string | null;
  onClose: () => void;
}) {
  const { data: me } = useMe();
  const isSuperadmin = me?.user.platform_role === "superadmin";
  const detail = useAdminInvoice(invoiceId);
  const updateInvoice = useUpdateAdminInvoice();
  const deleteInvoice = useDeleteAdminInvoice();
  const toast = useToast();
  const [note, setNote] = useState("");
  // Confirmation before every status decision and deletion (T-362).
  const [pendingDecision, setPendingDecision] = useState<
    "closed" | "incomplete" | "sent" | "void" | null
  >(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const invoice = detail.data ?? null;

  const decide = async (status: "closed" | "incomplete" | "sent" | "void") => {
    if (!invoice) return;
    try {
      await updateInvoice.mutateAsync({
        id: invoice.id,
        values: { status, note: note.trim() || undefined },
      });
      toast.success(
        status === "closed"
          ? "Invoice closed."
          : status === "incomplete"
            ? "Invoice returned as incomplete."
            : status === "sent"
              ? "Invoice reopened to pending."
              : "Invoice voided.",
      );
      setNote("");
      setPendingDecision(null);
    } catch (e) {
      toast.error(errorMessage(e));
      setPendingDecision(null);
    }
  };

  const onDelete = async () => {
    if (!invoice) return;
    try {
      await deleteInvoice.mutateAsync(invoice.id);
      toast.success("Void invoice permanently deleted.");
      setConfirmDelete(false);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  // Invoice PDF download (T-255): protected blob fetch via the API client.
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const onDownloadPdf = async () => {
    if (!invoice) return;
    setDownloadingPdf(true);
    try {
      const filename = await downloadFile(
        `/admin/billing/invoices/${invoice.id}/pdf`,
        `${invoice.invoice_number}.pdf`,
      );
      toast.success(`Downloaded ${filename}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setDownloadingPdf(false);
    }
  };

  const decisionCopy = {
    closed: {
      title: "Close this invoice?",
      description:
        "Closing finalizes the invoice permanently (closed ✓). The creator stays locked out, and the full record — deposits and status history — remains visible for audit.",
      confirmLabel: "Yes, close invoice",
      danger: false,
    },
    incomplete: {
      title: "Return as incomplete?",
      description:
        "The invoice goes back to the creator marked Incomplete (red) so they can fix the details and resubmit. Your note is recorded in the status history.",
      confirmLabel: "Yes, mark incomplete",
      danger: true,
    },
    sent: {
      title: "Reopen to pending?",
      description: "The invoice returns to Pending so the creator can continue working on it.",
      confirmLabel: "Yes, reopen",
      danger: false,
    },
    void: {
      title: "Void this invoice?",
      description:
        "Voiding cancels the invoice for good. As superadmin you can afterwards permanently delete void invoices.",
      confirmLabel: "Yes, void invoice",
      danger: true,
    },
  } as const;

  return (
    <>
    <Dialog
      open={Boolean(invoiceId)}
      onClose={onClose}
      title={invoice ? `Invoice ${invoice.invoice_number}` : "Invoice"}
      description={
        invoice
          ? [
              invoice.organization_name,
              invoice.customer_name ?? "Customer",
              invoice.project_name ? `Project: ${invoice.project_name}` : null,
              invoice.created_by_name || invoice.created_by_email
                ? `created by ${invoice.created_by_name ?? invoice.created_by_email}`
                : null,
              invoice.completed_by_name || invoice.completed_by_email
                ? `marked complete by ${invoice.completed_by_name ?? invoice.completed_by_email}`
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
            <Button variant="outline" onClick={onClose}>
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
            {invoice.status === "submitted" && (
              <>
                <Button
                  variant="danger"
                  onClick={() => setPendingDecision("incomplete")}
                  icon={<XCircle className="size-4" aria-hidden />}
                >
                  Mark incomplete
                </Button>
                <Button
                  onClick={() => setPendingDecision("closed")}
                  icon={<CheckCircle2 className="size-4" aria-hidden />}
                >
                  Close invoice
                </Button>
              </>
            )}
            {invoice.status === "incomplete" && (
              <Button
                onClick={() => setPendingDecision("sent")}
                icon={<Undo2 className="size-4" aria-hidden />}
              >
                Reopen to pending
              </Button>
            )}
            {invoice.status !== "closed" &&
              invoice.status !== "void" &&
              invoice.status !== "paid" &&
              invoice.status !== "submitted" && (
                <Button
                  variant="outline"
                  onClick={() => setPendingDecision("void")}
                  icon={<Ban className="size-4" aria-hidden />}
                >
                  Void
                </Button>
              )}
            {invoice.status === "void" && isSuperadmin && (
              <Button
                variant="danger"
                onClick={() => setConfirmDelete(true)}
                icon={<Trash2 className="size-4" aria-hidden />}
              >
                Delete permanently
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
            {invoice.due_date && (
              <DueDateText date={invoice.due_date} status={invoice.status} className="text-sm" />
            )}
          </div>

          {invoice.status === "submitted" && (
            <Alert variant="warning">
              The creator marked this invoice complete and it is locked for them. Close it
              (green) if everything checks out, or return it as incomplete (red) with a note.
            </Alert>
          )}
          {invoice.status === "closed" && (
            <Alert variant="success">
              {invoice.completed_by_name || invoice.completed_by_email
                ? `Marked complete by ${invoice.completed_by_name ?? invoice.completed_by_email} — finalized. The full record stays visible here.`
                : "Closed — finalized. The full record stays visible here."}
            </Alert>
          )}
          {invoice.status === "incomplete" && (
            <Alert variant="error">
              Returned incomplete — waiting for the creator to fix and resubmit.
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
                    <td className="px-3 py-2 text-right text-slate-600 tabular-nums">{item.quantity}</td>
                    <td className="px-3 py-2 text-right text-slate-600 tabular-nums">{money(item.unit_price)}</td>
                    <td className="px-3 py-2 text-right text-slate-800 tabular-nums">{money(item.line_total)}</td>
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
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Balance</dt>
              <dd className="mt-1 font-bold text-slate-900 tabular-nums">{money(invoice.balance)}</dd>
            </div>
          </dl>

          {invoice.payments.length > 0 && (
            <div>
              <span className="block text-sm font-semibold text-slate-700">Deposits received</span>
              <ul className="mt-2 space-y-1.5">
                {invoice.payments.map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-sm"
                  >
                    <span className="text-slate-700">
                      <strong className="tabular-nums">
                        {money(p.amount)} {invoice.currency}
                      </strong>
                      <span className="text-slate-400">
                        {" "}· {paymentMethodLabel(p.method)}
                        {p.reference ? ` · txn ${p.reference}` : ""}
                      </span>
                    </span>
                    <span className="text-xs text-slate-400">
                      {fmtDate(p.received_on)}
                      {p.created_by_email ? ` · recorded by ${p.created_by_email}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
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

          {(invoice.status === "submitted" || invoice.status === "incomplete") && (
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">
                Decision note (recorded in history)
              </span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                placeholder="e.g. Missing PO number — please add and resubmit."
              />
            </label>
          )}
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-slate-400">Invoice not found.</p>
      )}
    </Dialog>

    <ConfirmDialog
      open={pendingDecision !== null}
      onClose={() => setPendingDecision(null)}
      onConfirm={() => {
        if (pendingDecision) void decide(pendingDecision);
      }}
      title={pendingDecision ? decisionCopy[pendingDecision].title : ""}
      description={pendingDecision ? decisionCopy[pendingDecision].description : ""}
      confirmLabel={pendingDecision ? decisionCopy[pendingDecision].confirmLabel : "Confirm"}
      danger={pendingDecision ? decisionCopy[pendingDecision].danger : false}
      loading={updateInvoice.isPending}
    />

    <ConfirmDialog
      open={confirmDelete}
      onClose={() => setConfirmDelete(false)}
      onConfirm={() => void onDelete()}
      title="Permanently delete this void invoice?"
      description="This permanently deletes the void invoice together with its items, payments, and status history. This action cannot be undone — only the audit record of the deletion itself is kept."
      confirmLabel="Delete forever"
      danger
      loading={deleteInvoice.isPending}
    />
    </>
  );
}

export function BillingTab() {
  const { data: me } = useMe();
  const isSuperadmin = me?.user.platform_role === "superadmin";
  // Scope cascade (T-365): admin (superadmins) -> workspace -> project.
  // Defaults are "all" at every level.
  const [adminId, setAdminId] = useState<string>("all");
  const [orgId, setOrgId] = useState<string>("all");
  const [projectId, setProjectId] = useState<string>("all");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("created_desc");
  const [q, setQ] = useState("");
  const [detailId, setDetailId] = useState<string | null>(null);

  const allOrgs = useAdminOrganizations({ page: 1, page_size: 100 });
  const adminUsers = useAdminUsers({ platform_role: "admin", is_active: true, page: 1, page_size: 100 });

  const cascadeAdmins = useMemo(() => {
    const fetched = (adminUsers.data?.items ?? [])
      .filter((a) => a.id !== me?.user.id)
      .map((a) => ({ id: a.id, label: `${a.full_name} — ${a.email}`, memberships: a.memberships }));
    const self = me?.user
      ? [{ id: me.user.id, label: `${me.user.full_name} (you)`, memberships: me.memberships ?? [] }]
      : [];
    return [...self, ...fetched];
  }, [adminUsers.data?.items, me]);

  const workspaceOptions = useMemo(() => {
    if (isSuperadmin) {
      if (adminId !== "all") {
        const target = cascadeAdmins.find((a) => a.id === adminId);
        return (target?.memberships ?? [])
          .filter((m) => m.status === "active")
          .map((m) => ({ id: m.organization_id, name: m.organization_name }));
      }
      return (allOrgs.data?.items ?? []).map((o) => ({ id: o.id, name: o.name }));
    }
    return (me?.memberships ?? []).map((m) => ({
      id: m.organization_id,
      name: m.organization_name,
    }));
  }, [isSuperadmin, adminId, cascadeAdmins, allOrgs.data?.items, me?.memberships]);

  const projects = useAdminProjects(orgId !== "all" ? orgId : undefined);
  const scopeParams = {
    organization_id: orgId !== "all" ? orgId : undefined,
    admin_user_id: adminId !== "all" ? adminId : undefined,
    project_id: projectId !== "all" ? projectId : undefined,
  };
  const collections = useAdminCollections(scopeParams);
  const invoices = useAdminInvoices({ ...scopeParams, status: status || undefined, sort, q: q || undefined });

  const primary = useMemo(() => {
    const buckets = collections.data?.by_currency ?? [];
    if (buckets.length === 0) return null;
    return [...buckets].sort((a, b) => Number(b.billed) - Number(a.billed))[0];
  }, [collections.data]);

  const kpiCards = [
    {
      label: "Gross billed",
      value: primary ? money(primary.billed) : "0.00",
      sub: primary
        ? `${primary.currency} · ${collections.data?.scope_organization_count ?? 0} workspace(s)`
        : "—",
      icon: CircleDollarSign,
      tone: "bg-brand-50 text-brand-600",
    },
    {
      label: "Gross collected",
      value: primary ? money(primary.collected) : "0.00",
      sub: "money received",
      icon: Banknote,
      tone: "bg-emerald-50 text-emerald-600",
    },
    {
      label: "Outstanding",
      value: primary ? money(primary.outstanding) : "0.00",
      sub: primary ? `${primary.open_count} open invoice(s)` : "—",
      icon: RotateCcw,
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

  const refreshing = collections.isFetching || invoices.isFetching;
  const refreshAll = () => {
    void collections.refetch();
    void invoices.refetch();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">Billing & collections</h2>
          <p className="text-sm text-slate-500">
            Gross collection across your workspaces — drill into a workspace or project, verify
            submitted invoices, and close or return them.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={refreshAll}
          loading={refreshing}
          icon={<RotateCw className="size-3.5" aria-hidden />}
        >
          Refresh
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-3 card-shadow">
        {isSuperadmin && (
          <Select
            label="Admin user"
            value={adminId}
            onChange={(e) => {
              setAdminId(e.target.value);
              setOrgId("all");
              setProjectId("all");
            }}
            containerClassName="w-64"
          >
            <option value="all">All admins</option>
            {cascadeAdmins.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </Select>
        )}
        <Select
          label="Workspace"
          value={orgId}
          onChange={(e) => {
            setOrgId(e.target.value);
            setProjectId("all");
          }}
          containerClassName="w-64"
        >
          <option value="all">
            {isSuperadmin ? "All workspaces (platform)" : "All my workspaces"}
          </option>
          {workspaceOptions.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
        <Select
          label="Project"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          containerClassName="w-56"
        >
          <option value="all">All projects</option>
          {(projects.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <div className="flex flex-wrap gap-1.5 pb-1" aria-label="Status filter">
          {[
            { id: "", label: "All" },
            { id: "submitted", label: "Submitted" },
            { id: "incomplete", label: "Incomplete" },
            { id: "closed", label: "Closed" },
            { id: "sent", label: "Pending" },
            { id: "overdue", label: "Overdue" },
            { id: "paid", label: "Paid" },
            { id: "draft", label: "Draft" },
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
          containerClassName="min-w-52 flex-1 pb-1"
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
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpiCards.map((c) => (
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

      {collections.isError && (
        <Alert variant="error">Couldn't load collection totals. Refresh and try again.</Alert>
      )}

      {orgId === "all" && (collections.data?.by_org ?? []).length > 0 && (
        <Card>
          <CardTitle>By workspace</CardTitle>
          <CardDescription>Gross collection per workspace — click a row to drill in.</CardDescription>
          <div className="nice-scroll mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Workspace</th>
                  <th className="py-2 pr-3 text-right font-semibold">Billed</th>
                  <th className="py-2 pr-3 text-right font-semibold">Collected</th>
                  <th className="py-2 pr-3 text-right font-semibold">Outstanding</th>
                  <th className="py-2 pr-3 text-right font-semibold">Overdue</th>
                  <th className="py-2 text-right font-semibold">Invoices</th>
                </tr>
              </thead>
              <tbody>
                {collections.data!.by_org.map((row) => (
                  <tr
                    key={`${row.organization_id}-${row.currency}`}
                    className="cursor-pointer border-t border-slate-100 transition-colors hover:bg-slate-50/70"
                    onClick={() => setOrgId(row.organization_id)}
                  >
                    <td className="py-2 pr-3 font-medium text-slate-800">
                      {row.organization_name ?? "Workspace"}
                      <span className="ml-2 text-xs text-slate-400">{row.currency}</span>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{money(row.billed)}</td>
                    <td className="py-2 pr-3 text-right font-semibold text-emerald-700 tabular-nums">{money(row.collected)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{money(row.outstanding)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-rose-600">
                      {Number(row.overdue_amount) > 0 ? `${money(row.overdue_amount)} (${row.overdue_count})` : "—"}
                    </td>
                    <td className="py-2 text-right tabular-nums text-slate-500">{row.invoice_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {(collections.data?.by_project ?? []).length > 0 && (
        <Card>
          <CardTitle>By project</CardTitle>
          <CardDescription>Collection per project inside the selected scope.</CardDescription>
          <div className="nice-scroll mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Project</th>
                  {orgId === "all" && <th className="py-2 pr-3 font-semibold">Workspace</th>}
                  <th className="py-2 pr-3 text-right font-semibold">Billed</th>
                  <th className="py-2 pr-3 text-right font-semibold">Collected</th>
                  <th className="py-2 pr-3 text-right font-semibold">Outstanding</th>
                  <th className="py-2 text-right font-semibold">Invoices</th>
                </tr>
              </thead>
              <tbody>
                {collections.data!.by_project.map((row, idx) => (
                  <tr key={`${row.project_id ?? "none"}-${row.currency}-${row.organization_id ?? ""}-${idx}`} className="border-t border-slate-100">
                    <td className="py-2 pr-3 font-medium text-slate-800">
                      {row.project_name ?? "No project"}
                      <span className="ml-2 text-xs text-slate-400">{row.currency}</span>
                    </td>
                    {orgId === "all" && (
                      <td className="py-2 pr-3 text-slate-500">{row.organization_name ?? "—"}</td>
                    )}
                    <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{money(row.billed)}</td>
                    <td className="py-2 pr-3 text-right font-semibold text-emerald-700 tabular-nums">{money(row.collected)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{money(row.outstanding)}</td>
                    <td className="py-2 text-right tabular-nums text-slate-500">{row.invoice_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card>
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle>Invoices</CardTitle>
            <CardDescription>
              {(invoices.data ?? []).length} invoice{(invoices.data ?? []).length === 1 ? "" : "s"} in scope
            </CardDescription>
          </div>
        </div>
        {invoices.isError && <Alert variant="error" className="mt-3">Couldn't load invoices.</Alert>}
        {(invoices.data ?? []).length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-400">No invoices match this scope.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {(invoices.data ?? []).map((invoice) => (
              <li key={invoice.id}>
                <button
                  type="button"
                  onClick={() => setDetailId(invoice.id)}
                  className="flex w-full flex-wrap items-center gap-3 rounded-lg border border-slate-100 px-3 py-2.5 text-left transition-colors hover:border-slate-200 hover:bg-slate-50/60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-800">
                      {invoice.invoice_number}
                      <span className="text-slate-400">
                        {" "}· {invoice.customer_name ?? "Customer"}
                        {invoice.project_name ? ` · ${invoice.project_name}` : ""}
                        {orgId === "all" ? ` · ${invoice.organization_name ?? ""}` : ""}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      created by {invoice.created_by_name ?? invoice.created_by_email ?? "—"} · {relativeTime(invoice.created_at)}
                      {invoice.due_date && (
                        <>
                          {" · "}
                          <DueDateText date={invoice.due_date} status={invoice.status} />
                        </>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-bold text-slate-900 tabular-nums">
                      {invoice.currency} {money(invoice.total)}
                    </span>
                    <span className="block text-xs text-slate-400 tabular-nums">
                      received {money(invoice.amount_paid)}
                      {Number(invoice.balance) > 0 && invoice.status !== "void"
                        ? ` · balance ${money(invoice.balance)}`
                        : ""}
                    </span>
                  </span>
                  <StatusBadge status={invoice.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {(collections.data?.recent_payments ?? []).length > 0 && (
        <Card>
          <CardTitle>Recent deposits</CardTitle>
          <CardDescription>Latest money received in scope, with transaction IDs.</CardDescription>
          <ul className="mt-4 space-y-2">
            {collections.data!.recent_payments.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-sm"
              >
                <span className="min-w-0">
                  <strong className="tabular-nums text-slate-800">{money(p.amount)}</strong>
                  <span className="text-slate-500">
                    {" "}· {p.invoice_number ?? "invoice"} · {p.customer_name ?? "—"} · {paymentMethodLabel(p.method)}
                    {p.project_name ? ` · ${p.project_name}` : ""}
                    {p.organization_name ? ` · ${p.organization_name}` : ""}
                  </span>
                  {p.reference && (
                    <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                      txn {p.reference}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-xs text-slate-400">
                  {fmtDate(p.received_on)}
                  {p.created_by_email ? ` · ${p.created_by_email}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <AdminInvoiceDetailDialog invoiceId={detailId} onClose={() => setDetailId(null)} />
    </div>
  );
}

export default BillingTab;
