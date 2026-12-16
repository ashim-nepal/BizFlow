import { zodResolver } from "@hookform/resolvers/zod";
import { Archive, Eye, Pencil, Plus, RotateCcw, Search, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";

import { AppShell } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/toast-context";
import { useMe } from "@/features/auth/hooks";
import {
  useArchiveCustomer,
  useCreateCustomer,
  useCustomersPage,
  useUnarchiveCustomer,
  useUpdateCustomer,
} from "@/features/billing/hooks";
import { useDemoDataset } from "@/features/demo/DemoDataProvider";
import { useActiveOrganizationId } from "@/features/workspace/WorkspaceContext";
import { errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";
import { useDebouncedValue } from "@/lib/useDebouncedValue";
import { customerSchema, type CustomerValues } from "@/lib/validation";
import type { Customer, CustomerCreateInput } from "@/lib/types";

const PAGE_SIZE = 20;

/** Fixture customer shape from the demo datasets (browser-only). */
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

function normalizeDemoCustomer(customer: DemoCustomer): Customer {
  return { ...customer, organization_id: "" };
}

/** Build the API payload: only defined fields, never empty strings. */
function toCustomerInput(values: CustomerValues): CustomerCreateInput {
  const input: CustomerCreateInput = { name: values.name.trim() };
  const email = values.email?.trim();
  if (email) input.email = email;
  const phone = values.phone?.trim();
  if (phone) input.phone = phone;
  const company = values.company?.trim();
  if (company) input.company = company;
  const notes = values.notes?.trim();
  if (notes) input.notes = notes;
  return input;
}

function fmtDate(value: string | null | undefined): string {
  return value ? new Date(value).toLocaleDateString() : "—";
}

export interface CustomerFormDialogProps {
  open: boolean;
  onClose: () => void;
  /** When set the dialog edits this customer; otherwise it creates a new one. */
  customer?: Customer | null;
  onSaved?: (customer: Customer) => void;
}

/**
 * Shared create/edit customer dialog (T-321/T-322): used by the customers
 * list page and reused by the customer detail page for editing.
 */
export function CustomerFormDialog({ open, onClose, customer, onSaved }: CustomerFormDialogProps) {
  const createCustomer = useCreateCustomer();
  const updateCustomer = useUpdateCustomer();
  const toast = useToast();

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<CustomerValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: { name: "", email: "", phone: "", company: "", notes: "" },
  });

  // Re-seed the form whenever the dialog opens for a (possibly different)
  // customer — derived from props, applied on open.
  useEffect(() => {
    if (!open) return;
    reset(
      customer
        ? {
            name: customer.name,
            email: customer.email ?? "",
            phone: customer.phone ?? "",
            company: customer.company ?? "",
            notes: customer.notes ?? "",
          }
        : { name: "", email: "", phone: "", company: "", notes: "" },
    );
  }, [open, customer, reset]);

  const isEdit = Boolean(customer);
  const saving = createCustomer.isPending || updateCustomer.isPending;

  const onSubmit = async (values: CustomerValues) => {
    const payload = toCustomerInput(values);
    try {
      const saved = customer
        ? await updateCustomer.mutateAsync({ id: customer.id, values: payload })
        : await createCustomer.mutateAsync(payload);
      toast.success(customer ? "Customer updated." : "Customer created.");
      onSaved?.(saved);
      onClose();
    } catch (e) {
      setError("root", { message: errorMessage(e) });
    }
  };

  const notesError = errors.notes?.message;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={isEdit ? "Edit customer" : "New customer"}
      description={
        isEdit
          ? "Update contact details. Blank optional fields are left unchanged."
          : "Add a customer you can bill, assign projects to, and track payments against."
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit(onSubmit)}
            loading={saving}
            icon={
              isEdit ? (
                <Pencil className="size-4" aria-hidden />
              ) : (
                <Plus className="size-4" aria-hidden />
              )
            }
          >
            {isEdit ? "Save changes" : "Create customer"}
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {errors.root?.message && <Alert variant="error">{errors.root.message}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            {...register("name")}
            label="Name"
            placeholder="e.g. Acme Studio"
            error={errors.name?.message}
            autoFocus
          />
          <Input
            {...register("email")}
            label="Email (optional)"
            type="email"
            inputMode="email"
            placeholder="billing@acme.example"
            error={errors.email?.message}
          />
          <Input
            {...register("phone")}
            label="Phone (optional)"
            type="tel"
            placeholder="+1 (555) 010-2001"
            error={errors.phone?.message}
          />
          <Input
            {...register("company")}
            label="Company (optional)"
            placeholder="e.g. Acme Ltd"
            error={errors.company?.message}
          />
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-slate-700">Notes (optional)</span>
          <textarea
            id="customer-notes"
            {...register("notes")}
            rows={4}
            aria-invalid={notesError ? true : undefined}
            aria-describedby={notesError ? "customer-notes-error" : undefined}
            className={
              "w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 " +
              "transition-all duration-150 outline-none focus:ring-4 " +
              (notesError
                ? "border-red-400 focus:border-red-500 focus:ring-red-500/10"
                : "border-slate-300 hover:border-slate-400 focus:border-brand-500 focus:ring-brand-500/10")
            }
            placeholder="Terms, customersQuery, anything worth remembering…"
          />
          {notesError && (
            <p id="customer-notes-error" className="mt-1.5 text-xs font-medium text-red-600">
              {notesError}
            </p>
          )}
        </label>
      </form>
    </Dialog>
  );
}

export function CustomersPage() {
  usePageTitle("Customers — BizFlow");
  const navigate = useNavigate();
  const toast = useToast();
  const orgId = useActiveOrganizationId();
  const { data: me } = useMe();
  const dataset = useDemoDataset();
  const isDemo = dataset !== null;

  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 300);
  const [showArchived, setShowArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Customer | null>(null);
  const [unarchivingId, setUnarchivingId] = useState<string | null>(null);

  const customersQuery = useCustomersPage({
    q: debouncedQ.trim() || undefined,
    archived: showArchived,
    page,
    pageSize: PAGE_SIZE,
    enabled: !isDemo,
  });

  const archiveCustomer = useArchiveCustomer();
  const unarchiveCustomer = useUnarchiveCustomer();

  // A new search or archived/active switch always restarts at page one
  // (handled in the input/checkbox handlers below).

  const demoCustomers = useMemo<Customer[]>(() => {
    if (!dataset) return [];
    const fixtures = dataset.customers as unknown as DemoCustomer[];
    return fixtures.map(normalizeDemoCustomer);
  }, [dataset]);

  const demoFiltered = useMemo<Customer[]>(() => {
    if (!dataset) return [];
    const term = debouncedQ.trim().toLowerCase();
    return demoCustomers.filter((customer) => {
      const archived = Boolean(customer.archived_at);
      if (showArchived ? !archived : archived) return false;
      if (!term) return true;
      const haystack = [customer.name, customer.email, customer.phone, customer.company, customer.notes]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [dataset, demoCustomers, debouncedQ, showArchived]);

  const items: Customer[] = isDemo
    ? demoFiltered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    : (customersQuery.data?.items ?? []);
  const total = isDemo ? demoFiltered.length : (customersQuery.data?.total ?? 0);
  const isLoading = !isDemo && customersQuery.isLoading && !customersQuery.data;

  const activeOrgName =
    me?.memberships.find((m) => m.organization_id === orgId)?.organization_name ??
    me?.active_organization?.organization_name ??
    undefined;

  const onArchiveConfirm = async () => {
    if (!archiveTarget) return;
    try {
      await archiveCustomer.mutateAsync(archiveTarget.id);
      toast.success(`${archiveTarget.name} archived.`);
      setArchiveTarget(null);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onUnarchive = async (customer: Customer) => {
    setUnarchivingId(customer.id);
    try {
      await unarchiveCustomer.mutateAsync(customer.id);
      toast.success(`${customer.name} unarchived.`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUnarchivingId(null);
    }
  };

  const clearSearch = () => {
    setQ("");
    setPage(1);
  };

  const emptyAction = isDemo ? undefined : debouncedQ.trim() ? (
    <Button variant="outline" onClick={clearSearch}>
      Clear search
    </Button>
  ) : showArchived ? (
    <Button
      variant="outline"
      onClick={() => {
        setShowArchived(false);
        setPage(1);
      }}
    >
      Show active customers
    </Button>
  ) : (
    <Button onClick={() => setCreateOpen(true)} icon={<Plus className="size-4" aria-hidden />}>
      Create your first customer
    </Button>
  );

  return (
    <AppShell
      title="Customers"
      subtitle={activeOrgName}
      actions={
        !isDemo ? (
          <Button onClick={() => setCreateOpen(true)} icon={<Plus className="size-4" aria-hidden />}>
            New customer
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <div>
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold tracking-tight text-slate-900">
            <Users className="size-5 text-brand-600" aria-hidden />
            Customers
            {isDemo && <Badge variant="warning">Demo data</Badge>}
          </h2>
          <p className="text-sm text-slate-500">
            People and companies you work with — contact details, projects and billing history in
            one place.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 card-shadow">
          <Input
            label=""
            placeholder="Search name, email, company…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            icon={<Search className="size-4" aria-hidden />}
            containerClassName="min-w-52 flex-1"
            aria-label="Search customers"
          />
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-600">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => {
                setShowArchived(e.target.checked);
                setPage(1);
              }}
              className="size-4 rounded border-slate-300 text-brand-600"
              aria-label="Show archived customers"
            />
            Show archived
          </label>
          <span className="text-xs text-slate-400">
            {showArchived ? "Showing archived customers only" : "Showing active customers"}
          </span>
        </div>

        {!isDemo && customersQuery.isError && (
          <Alert variant="error">
            <span className="flex flex-wrap items-center gap-3">
              <span>
                Couldn&apos;t load customers. {errorMessage(customersQuery.error)}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void customersQuery.refetch()}
                loading={customersQuery.isFetching}
              >
                Retry
              </Button>
            </span>
          </Alert>
        )}

        <Card>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Customers</CardTitle>
              <CardDescription>
                {total} {showArchived ? "archived " : ""}customer{total === 1 ? "" : "s"}
                {debouncedQ.trim() ? ` matching “${debouncedQ.trim()}”` : ""}
              </CardDescription>
            </div>
            <Badge variant="brand">{total}</Badge>
          </div>

          {isLoading ? (
            <div className="mt-4">
              <SkeletonRows rows={5} cols={5} />
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={Users}
              title={
                showArchived
                  ? "No archived customers"
                  : debouncedQ.trim()
                    ? "No customers found"
                    : "No customers yet"
              }
              description={
                showArchived
                  ? "Archived customers will appear here. Unarchive one anytime to bring it back."
                  : debouncedQ.trim()
                    ? "Nothing matches your search. Try a different name, email or company."
                    : "Add your first customer to start billing and tracking projects against them."
              }
              action={emptyAction}
              className="mt-2"
            />
          ) : (
            <>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Name</th>
                      <th className="px-3 py-2 font-semibold">Email</th>
                      <th className="px-3 py-2 font-semibold">Phone</th>
                      <th className="px-3 py-2 font-semibold">Company</th>
                      <th className="px-3 py-2 font-semibold">Created</th>
                      <th className="px-3 py-2 text-right font-semibold">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((customer) => (
                      <tr key={customer.id} className="border-t border-slate-100 hover:bg-slate-50/60">
                        <td className="px-3 py-2.5">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                to={`/customers/${customer.id}`}
                                className="truncate font-medium text-slate-900 hover:text-brand-700 hover:underline"
                              >
                                {customer.name}
                              </Link>
                              {customer.archived_at && <Badge variant="neutral">Archived</Badge>}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-slate-500">
                              {[customer.company, customer.email].filter(Boolean).join(" · ") || "—"}
                            </p>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          {customer.email ? (
                            <a
                              href={`mailto:${customer.email}`}
                              className="break-all text-brand-700 hover:underline"
                            >
                              {customer.email}
                            </a>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {customer.phone ? (
                            <a href={`tel:${customer.phone}`} className="text-slate-700 hover:underline">
                              {customer.phone}
                            </a>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">{customer.company || "—"}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-slate-500">
                          {fmtDate(customer.created_at)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => navigate(`/customers/${customer.id}`)}
                              icon={<Eye className="size-3.5" aria-hidden />}
                              aria-label={`View ${customer.name}`}
                            >
                              View
                            </Button>
                            {!isDemo && (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setEditing(customer)}
                                  icon={<Pencil className="size-3.5" aria-hidden />}
                                  aria-label={`Edit ${customer.name}`}
                                >
                                  Edit
                                </Button>
                                {customer.archived_at ? (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void onUnarchive(customer)}
                                    loading={unarchivingId === customer.id}
                                    icon={<RotateCcw className="size-3.5" aria-hidden />}
                                    aria-label={`Unarchive ${customer.name}`}
                                  >
                                    Unarchive
                                  </Button>
                                ) : (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setArchiveTarget(customer)}
                                    icon={<Archive className="size-3.5" aria-hidden />}
                                    aria-label={`Archive ${customer.name}`}
                                  >
                                    Archive
                                  </Button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
            </>
          )}
        </Card>

        {!isDemo && (
          <>
            <CustomerFormDialog
              open={createOpen || editing !== null}
              customer={editing}
              onClose={() => {
                setCreateOpen(false);
                setEditing(null);
              }}
            />
            <ConfirmDialog
              open={archiveTarget !== null}
              onClose={() => setArchiveTarget(null)}
              onConfirm={() => void onArchiveConfirm()}
              title="Archive customer?"
              description={
                archiveTarget
                  ? `${archiveTarget.name} will be moved to archived customers. Their projects and invoices stay intact, and you can unarchive them anytime.`
                  : "This customer will be archived."
              }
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

export default CustomersPage;
