import {
  Archive,
  ArrowLeft,
  Building2,
  CircleDollarSign,
  FolderKanban,
  Mail,
  Pencil,
  Phone,
  Plus,
  Receipt,
  RotateCcw,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { AppShell } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DueDateText } from "@/components/ui/DueDate";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/toast-context";
import { useMe } from "@/features/auth/hooks";
import {
  useArchiveCustomer,
  useCustomer,
  useCustomerInvoices,
  useCustomerProjects,
  useUnarchiveCustomer,
} from "@/features/billing/hooks";
import { useDemoDataset } from "@/features/demo/DemoDataProvider";
import { CustomerFormDialog } from "@/features/workspace/CustomersPage";
import { useActiveOrganizationId } from "@/features/workspace/WorkspaceContext";
import { errorMessage, isApiError } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";
import type { CustomerDetail } from "@/lib/types";

const INVOICE_STATUS_META: Record<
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

const PROJECT_BADGE: Record<string, "neutral" | "brand" | "success" | "warning" | "danger"> = {
  planned: "neutral",
  in_progress: "brand",
  active: "brand",
  on_hold: "warning",
  completed: "success",
  cancelled: "danger",
};

/** Statuses that still count as money outstanding for demo fixtures. */
const OPEN_INVOICE_STATUSES = new Set(["draft", "sent", "overdue", "incomplete"]);

function money(value: string | number | null | undefined): string {
  const n = Number(value ?? 0);
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = value.includes("T") ? new Date(value) : new Date(`${value}T00:00:00`);
  return parsed.toLocaleDateString();
}

function InvoiceStatusBadge({ status }: { status: string }) {
  const meta = INVOICE_STATUS_META[status] ?? { label: status, badge: "neutral" as const };
  return <Badge variant={meta.badge}>{meta.label}</Badge>;
}

interface ProjectRow {
  id: string;
  name: string;
  status: string;
  dueDate: string | null;
}

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  status: string;
  total: string | number;
  currency: string;
  issueDate: string | null;
  dueDate: string | null;
}

/** Fixture shapes from the demo datasets (browser-only, partial API rows). */
interface DemoCustomer {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  notes: string | null;
  archived_at: string | null;
  created_at: string;
}

interface DemoRelatedRow {
  id: string;
  customer_id?: string | null;
  name?: string;
  invoice_number?: string;
  status?: string;
  total?: string | number;
  currency?: string;
  issue_date?: string | null;
  due_date?: string | null;
}

function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  sub: string;
  icon: typeof FolderKanban;
  tone: string;
}) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">{value}</p>
          <p className="mt-1 text-xs text-slate-400">{sub}</p>
        </div>
        <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${tone}`}>
          <Icon className="size-4" aria-hidden />
        </span>
      </div>
    </Card>
  );
}

export function CustomerDetailPage() {
  const { customerId } = useParams<{ customerId: string }>();
  const customerIdValue = customerId ?? null;
  const navigate = useNavigate();
  const toast = useToast();
  const orgId = useActiveOrganizationId();
  const { data: me } = useMe();
  const dataset = useDemoDataset();
  const isDemo = dataset !== null;

  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);

  // In demo mode the API queries stay disabled (null id) and fixtures render.
  const customerQuery = useCustomer(isDemo ? null : customerIdValue);
  const projectsQuery = useCustomerProjects(isDemo ? null : customerIdValue);
  const invoicesQuery = useCustomerInvoices(isDemo ? null : customerIdValue);
  const archiveCustomer = useArchiveCustomer();
  const unarchiveCustomer = useUnarchiveCustomer();

  const demoDetail = useMemo<CustomerDetail | null>(() => {
    if (!dataset || !customerIdValue) return null;
    const customers = dataset.customers as unknown as DemoCustomer[];
    const found = customers.find((c) => c.id === customerIdValue);
    if (!found) return null;
    const projects = dataset.projects as unknown as DemoRelatedRow[];
    const invoices = dataset.invoices as unknown as DemoRelatedRow[];
    const ownProjects = projects.filter((p) => p.customer_id === customerIdValue);
    const ownInvoices = invoices.filter((i) => i.customer_id === customerIdValue);
    return {
      ...found,
      organization_id: "",
      project_count: ownProjects.length,
      invoice_count: ownInvoices.length,
      open_invoice_count: ownInvoices.filter((i) =>
        OPEN_INVOICE_STATUSES.has(i.status ?? ""),
      ).length,
    };
  }, [dataset, customerIdValue]);

  const demoProjectRows = useMemo<ProjectRow[]>(() => {
    if (!dataset || !customerIdValue) return [];
    const projects = dataset.projects as unknown as DemoRelatedRow[];
    return projects
      .filter((p) => p.customer_id === customerIdValue)
      .map((p) => ({ id: p.id, name: p.name ?? "Project", status: p.status ?? "", dueDate: p.due_date ?? null }));
  }, [dataset, customerIdValue]);

  const demoInvoiceRows = useMemo<InvoiceRow[]>(() => {
    if (!dataset || !customerIdValue) return [];
    const invoices = dataset.invoices as unknown as DemoRelatedRow[];
    return invoices
      .filter((i) => i.customer_id === customerIdValue)
      .map((i) => ({
        id: i.id,
        invoiceNumber: i.invoice_number ?? "Invoice",
        status: i.status ?? "",
        total: i.total ?? 0,
        currency: i.currency ?? "USD",
        issueDate: i.issue_date ?? null,
        dueDate: i.due_date ?? null,
      }));
  }, [dataset, customerIdValue]);

  const customer: CustomerDetail | null = isDemo ? demoDetail : (customerQuery.data ?? null);
  const isLoading = !isDemo && customerQuery.isPending;
  const loadError = !isDemo && customerQuery.isError ? customerQuery.error : null;
  const isNotFound =
    (isDemo && Boolean(customerIdValue) && !demoDetail) ||
    (loadError !== null && isApiError(loadError) && loadError.status === 404);

  usePageTitle(customer ? `${customer.name} — BizFlow` : "Customer — BizFlow");

  const orgName =
    me?.memberships.find((m) => m.organization_id === orgId)?.organization_name ??
    me?.active_organization?.organization_name ??
    undefined;

  const backLink = (
    <Link
      to="/customers"
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 transition-colors hover:text-brand-700"
    >
      <ArrowLeft className="size-4" aria-hidden />
      Back to customers
    </Link>
  );

  if (isLoading) {
    return (
      <AppShell title="Customer" subtitle={orgName}>
        <div className="space-y-5">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-9 w-64" />
          <SkeletonRows rows={4} cols={3} />
        </div>
      </AppShell>
    );
  }

  if (isNotFound || (!customer && loadError) || (!customer && !isLoading)) {
    return (
      <AppShell title="Customer" subtitle={orgName}>
        <div className="space-y-5">
          {backLink}
          {isNotFound ? (
            <Alert variant="error" title="Customer not found">
              This customer doesn&apos;t exist in your workspace (or may have been removed). Head
              back to the customers list to pick another one.
            </Alert>
          ) : (
            <Alert variant="error" title="Couldn't load this customer">
              <span className="flex flex-wrap items-center gap-3">
                <span>{loadError ? errorMessage(loadError) : "Something went wrong."}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void customerQuery.refetch()}
                  loading={customerQuery.isFetching}
                >
                  Retry
                </Button>
              </span>
            </Alert>
          )}
          <div>
            <Button variant="outline" onClick={() => navigate("/customers")}>
              Back to customers
            </Button>
          </div>
        </div>
      </AppShell>
    );
  }

  // `customer` is non-null past the guards above.
  const detail: CustomerDetail = customer as CustomerDetail;

  const projectRows: ProjectRow[] = isDemo
    ? demoProjectRows
    : (projectsQuery.data ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        dueDate: p.due_date,
      }));

  const invoiceRows: InvoiceRow[] = (
    isDemo
      ? demoInvoiceRows
      : (invoicesQuery.data ?? []).map((invoice) => ({
          id: invoice.id,
          invoiceNumber: invoice.invoice_number,
          status: invoice.status,
          total: invoice.total,
          currency: invoice.currency,
          issueDate: invoice.issue_date,
          dueDate: invoice.due_date,
        }))
  ).slice(0, 10);

  const onArchiveConfirm = async () => {
    try {
      await archiveCustomer.mutateAsync(detail.id);
      toast.success(`${detail.name} archived.`);
      setArchiveOpen(false);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onUnarchive = async () => {
    try {
      await unarchiveCustomer.mutateAsync(detail.id);
      toast.success(`${detail.name} unarchived.`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const contactItems = [
    {
      label: "Email",
      icon: Mail,
      value: detail.email ? (
        <a href={`mailto:${detail.email}`} className="break-all text-brand-700 hover:underline">
          {detail.email}
        </a>
      ) : null,
    },
    {
      label: "Phone",
      icon: Phone,
      value: detail.phone ? (
        <a href={`tel:${detail.phone}`} className="text-brand-700 hover:underline">
          {detail.phone}
        </a>
      ) : null,
    },
    {
      label: "Company",
      icon: Building2,
      value: detail.company ? <span className="text-slate-800">{detail.company}</span> : null,
    },
  ];

  return (
    <AppShell
      title="Customer"
      subtitle={orgName}
      actions={
        !isDemo ? (
          <Button
            onClick={() => navigate("/invoices")}
            icon={<Plus className="size-4" aria-hidden />}
          >
            New invoice
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        {backLink}

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{detail.name}</h1>
              {detail.archived_at && <Badge variant="warning">Archived</Badge>}
              {isDemo && <Badge variant="warning">Demo data</Badge>}
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {[detail.company, detail.email].filter(Boolean).join(" · ") ||
                "Customer since " + fmtDate(detail.created_at)}
            </p>
          </div>
          {!isDemo && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => setEditOpen(true)}
                icon={<Pencil className="size-4" aria-hidden />}
              >
                Edit
              </Button>
              {detail.archived_at ? (
                <Button
                  variant="outline"
                  onClick={() => void onUnarchive()}
                  loading={unarchiveCustomer.isPending}
                  icon={<RotateCcw className="size-4" aria-hidden />}
                >
                  Unarchive
                </Button>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => setArchiveOpen(true)}
                  icon={<Archive className="size-4" aria-hidden />}
                >
                  Archive
                </Button>
              )}
            </div>
          )}
        </div>

        <Card>
          <CardTitle>Contact details</CardTitle>
          <CardDescription>Customer since {fmtDate(detail.created_at)}</CardDescription>
          <dl className="mt-4 grid gap-4 sm:grid-cols-3">
            {contactItems.map((item) => (
              <div key={item.label}>
                <dt className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  <item.icon className="size-3.5" aria-hidden />
                  {item.label}
                </dt>
                <dd className="mt-1.5 text-sm">
                  {item.value ?? <span className="text-slate-400">—</span>}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 border-t border-slate-100 pt-4">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Notes</span>
            {detail.notes ? (
              <p className="mt-1.5 text-sm whitespace-pre-wrap text-slate-700">{detail.notes}</p>
            ) : (
              <p className="mt-1.5 text-sm text-slate-400">No notes yet.</p>
            )}
          </div>
        </Card>

        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Projects"
            value={detail.project_count}
            sub="projects for this customer"
            icon={FolderKanban}
            tone="bg-brand-50 text-brand-600"
          />
          <StatCard
            label="Invoices"
            value={detail.invoice_count}
            sub="invoices issued"
            icon={Receipt}
            tone="bg-indigo-50 text-indigo-600"
          />
          <StatCard
            label="Open invoices"
            value={detail.open_invoice_count}
            sub="still awaiting payment"
            icon={CircleDollarSign}
            tone="bg-amber-50 text-amber-600"
          />
        </div>

        <Card>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Projects</CardTitle>
              <CardDescription>
                {projectRows.length} project{projectRows.length === 1 ? "" : "s"} for this customer
              </CardDescription>
            </div>
            <Badge variant="brand">{projectRows.length}</Badge>
          </div>
          {!isDemo && projectsQuery.isError ? (
            <div className="mt-4">
              <Alert variant="error">
                <span className="flex flex-wrap items-center gap-3">
                  <span>Couldn&apos;t load projects. {errorMessage(projectsQuery.error)}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void projectsQuery.refetch()}
                    loading={projectsQuery.isFetching}
                  >
                    Retry
                  </Button>
                </span>
              </Alert>
            </div>
          ) : !isDemo && projectsQuery.isPending ? (
            <div className="mt-4">
              <SkeletonRows rows={3} cols={3} />
            </div>
          ) : projectRows.length === 0 ? (
            <EmptyState
              icon={FolderKanban}
              compact
              title="No projects yet"
              description="Projects linked to this customer will show up here."
            />
          ) : (
            <ul className="mt-4 space-y-2">
              {projectRows.map((project) => (
                <li key={project.id}>
                  <Link
                    to="/projects"
                    className="flex w-full flex-wrap items-center gap-3 rounded-lg border border-slate-100 px-3 py-2.5 transition-colors hover:border-slate-200 hover:bg-slate-50/60"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">
                      {project.name}
                    </span>
                    <span className="shrink-0 text-xs text-slate-500">
                      {project.dueDate ? (
                        <>
                          due <DueDateText date={project.dueDate} className="text-xs" />
                        </>
                      ) : (
                        "No due date"
                      )}
                    </span>
                    <Badge variant={PROJECT_BADGE[project.status] ?? "neutral"} className="capitalize">
                      {project.status.replace(/_/g, " ") || "—"}
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Invoices</CardTitle>
              <CardDescription>
                Latest {invoiceRows.length} of {detail.invoice_count} invoice
                {detail.invoice_count === 1 ? "" : "s"}
              </CardDescription>
            </div>
            <Badge variant="brand">{invoiceRows.length}</Badge>
          </div>
          {!isDemo && invoicesQuery.isError ? (
            <div className="mt-4">
              <Alert variant="error">
                <span className="flex flex-wrap items-center gap-3">
                  <span>Couldn&apos;t load invoices. {errorMessage(invoicesQuery.error)}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void invoicesQuery.refetch()}
                    loading={invoicesQuery.isFetching}
                  >
                    Retry
                  </Button>
                </span>
              </Alert>
            </div>
          ) : !isDemo && invoicesQuery.isPending ? (
            <div className="mt-4">
              <SkeletonRows rows={3} cols={3} />
            </div>
          ) : invoiceRows.length === 0 ? (
            <EmptyState
              icon={Receipt}
              compact
              title="No invoices yet"
              description="Invoices issued to this customer will show up here."
            />
          ) : (
            <ul className="mt-4 space-y-2">
              {invoiceRows.map((invoice) => (
                <li key={invoice.id}>
                  <Link
                    to="/invoices"
                    className="flex w-full flex-wrap items-center gap-3 rounded-lg border border-slate-100 px-3 py-2.5 transition-colors hover:border-slate-200 hover:bg-slate-50/60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-800">
                        {invoice.invoiceNumber}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        issued {fmtDate(invoice.issueDate)}
                        {invoice.dueDate && (
                          <>
                            {" · "}
                            <DueDateText
                              date={invoice.dueDate}
                              status={invoice.status}
                              className="text-xs"
                            />
                          </>
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-bold text-slate-900 tabular-nums">
                      {invoice.currency} {money(invoice.total)}
                    </span>
                    <InvoiceStatusBadge status={invoice.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {!isDemo && (
          <>
            <CustomerFormDialog open={editOpen} customer={detail} onClose={() => setEditOpen(false)} />
            <ConfirmDialog
              open={archiveOpen}
              onClose={() => setArchiveOpen(false)}
              onConfirm={() => void onArchiveConfirm()}
              title="Archive customer?"
              description={`${detail.name} will be moved to archived customers. Their projects and invoices stay intact, and you can unarchive them anytime.`}
              confirmLabel="Archive customer"
              danger
              loading={archiveCustomer.isPending}
            />
          </>
        )}
      </div>
    </AppShell>
  );
}

export default CustomerDetailPage;
