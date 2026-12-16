import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import { useActiveOrganizationId } from "@/features/workspace/WorkspaceContext";
import { api } from "@/lib/api";
import type {
  CollectionsSummary,
  Customer,
  CustomerCreateInput,
  CustomerDetail,
  Invoice,
  InvoiceDetail,
  InvoiceQuery,
  Payment,
  UserProject,
} from "@/lib/types";

/** Workspace-scoped keys (T-348): billing slices never mix across workspaces. */
export const billingKeys = {
  customers: (orgId: string | null) => ["billing", "customers", orgId ?? ""] as const,
  customersPage: (orgId: string | null, params: CustomersPageParams) =>
    ["billing", "customers", orgId ?? "", "page", params] as const,
  customer: (orgId: string | null, id: string) =>
    ["billing", "customer", orgId ?? "", id] as const,
  invoices: (orgId: string | null, params: InvoiceQuery) =>
    ["billing", "invoices", orgId ?? "", params] as const,
  invoice: (orgId: string | null, id: string) =>
    ["billing", "invoice", orgId ?? "", id] as const,
  collections: (orgId: string | null) => ["billing", "collections", orgId ?? ""] as const,
};

function invalidateBilling(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: ["billing"] });
  // Dashboard pending/overdue invoice counts move with billing changes.
  void qc.invalidateQueries({ queryKey: ["dashboard"] });
  void qc.invalidateQueries({ queryKey: ["workflow", "dashboard"] });
}

export function useCustomers() {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: billingKeys.customers(orgId),
    queryFn: async () => {
      const { data } = await api.get<Customer[]>("/customers");
      return data;
    },
    enabled: Boolean(orgId),
  });
}

export function useCreateCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CustomerCreateInput) => {
      const { data } = await api.post<Customer>("/customers", input);
      return data;
    },
    onSuccess: () => invalidateBilling(qc),
  });
}

export function useInvoices(params: InvoiceQuery = {}) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: billingKeys.invoices(orgId, params),
    queryFn: async () => {
      const { data } = await api.get<Invoice[]>("/invoices", {
        params: {
          status: params.status || undefined,
          customer_id: params.customer_id || undefined,
          project_id: params.project_id || undefined,
          sort: params.sort || undefined,
          q: params.q || undefined,
        },
      });
      return data;
    },
    enabled: Boolean(orgId),
    placeholderData: (prev) => prev,
  });
}

export function useInvoice(id: string | null) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: billingKeys.invoice(orgId, id ?? ""),
    queryFn: async () => {
      const { data } = await api.get<InvoiceDetail>(`/invoices/${id}`);
      return data;
    },
    enabled: Boolean(orgId && id),
  });
}

export function useCreateInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: Record<string, unknown>) => {
      const { data } = await api.post<Invoice>("/invoices", input);
      return data;
    },
    onSuccess: () => invalidateBilling(qc),
  });
}

export function useUpdateInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; values: Record<string, unknown> }) => {
      const { data } = await api.patch<Invoice>(`/invoices/${input.id}`, input.values);
      return data;
    },
    onSuccess: () => invalidateBilling(qc),
  });
}

export function useRecordPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { invoiceId: string; values: Record<string, unknown> }) => {
      const { data } = await api.post<Payment>(`/invoices/${input.invoiceId}/payments`, input.values);
      return data;
    },
    onSuccess: () => invalidateBilling(qc),
  });
}

export function useCollectionsSummary() {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: billingKeys.collections(orgId),
    queryFn: async () => {
      const { data } = await api.get<CollectionsSummary>("/collections/summary");
      return data;
    },
    enabled: Boolean(orgId),
    refetchInterval: 60_000,
  });
}

// ---------------------------------------------------------------------------
// Customers list / detail (T-321, T-322)
// ---------------------------------------------------------------------------
// The list endpoint returns a bare array plus pagination headers
// (X-Total-Count / X-Page / X-Page-Size) — unlike `useCustomers()` above,
// `useCustomersPage` preserves those headers so the UI can paginate.

export interface CustomersPageParams {
  q?: string;
  /** Absent/false = active customers only; true = archived customers only. */
  archived?: boolean;
  page?: number;
  pageSize?: number;
  /** Pass false to skip the request entirely (e.g. demo fixture mode). */
  enabled?: boolean;
}

export interface CustomersPageResult {
  items: Customer[];
  total: number;
  page: number;
  pageSize: number;
}

export function useCustomersPage(params: CustomersPageParams = {}) {
  const orgId = useActiveOrganizationId();
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;
  return useQuery<CustomersPageResult>({
    queryKey: billingKeys.customersPage(orgId, params),
    queryFn: async (): Promise<CustomersPageResult> => {
      const { data, headers } = await api.get<Customer[]>("/customers", {
        params: {
          q: params.q?.trim() ? params.q.trim() : undefined,
          archived: params.archived ? true : undefined,
          page,
          page_size: pageSize,
        },
      });
      const total = Number(headers["x-total-count"] ?? data.length);
      const headerPage = Number(headers["x-page"] ?? page);
      const headerPageSize = Number(headers["x-page-size"] ?? pageSize);
      return {
        items: data,
        total: Number.isFinite(total) ? total : data.length,
        page: Number.isFinite(headerPage) ? headerPage : page,
        pageSize: Number.isFinite(headerPageSize) ? headerPageSize : pageSize,
      };
    },
    enabled: Boolean(orgId) && params.enabled !== false,
    placeholderData: (prev) => prev,
  });
}

export function useCustomer(id: string | null) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: billingKeys.customer(orgId, id ?? ""),
    queryFn: async () => {
      const { data } = await api.get<CustomerDetail>(`/customers/${id}`);
      return data;
    },
    enabled: Boolean(orgId && id),
  });
}

/**
 * Customer-scoped list/detail mutations refresh the customers list slice
 * (`["billing", "customers", orgId]`, which also prefixes the paged list key)
 * and the customer detail slice (`["billing", "customer", orgId, id]`).
 */
function invalidateCustomerQueries(
  qc: QueryClient,
  orgId: string | null,
  customerId?: string,
): void {
  void qc.invalidateQueries({ queryKey: billingKeys.customers(orgId) });
  if (customerId) {
    void qc.invalidateQueries({ queryKey: billingKeys.customer(orgId, customerId) });
  }
}

export function useUpdateCustomer() {
  const qc = useQueryClient();
  const orgId = useActiveOrganizationId();
  return useMutation({
    mutationFn: async (input: { id: string; values: Partial<CustomerCreateInput> }) => {
      const { data } = await api.patch<Customer>(`/customers/${input.id}`, input.values);
      return data;
    },
    onSuccess: (_data, variables) => invalidateCustomerQueries(qc, orgId, variables.id),
  });
}

export function useArchiveCustomer() {
  const qc = useQueryClient();
  const orgId = useActiveOrganizationId();
  return useMutation({
    mutationFn: async (customerId: string) => {
      const { data } = await api.post<Customer>(`/customers/${customerId}/archive`);
      return data;
    },
    onSuccess: (_data, customerId) => invalidateCustomerQueries(qc, orgId, customerId),
  });
}

export function useUnarchiveCustomer() {
  const qc = useQueryClient();
  const orgId = useActiveOrganizationId();
  return useMutation({
    mutationFn: async (customerId: string) => {
      const { data } = await api.post<Customer>(`/customers/${customerId}/unarchive`);
      return data;
    },
    onSuccess: (_data, customerId) => invalidateCustomerQueries(qc, orgId, customerId),
  });
}

/**
 * Projects belonging to one customer (detail page, T-322). The key lives
 * under the workflow projects prefix so workflow invalidations refresh it.
 * Pass `null` to disable (demo fixture mode).
 */
export function useCustomerProjects(customerId: string | null) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: ["workflow", "projects", orgId ?? "", { customer_id: customerId ?? "" }] as const,
    queryFn: async () => {
      const { data } = await api.get<UserProject[]>("/projects", {
        params: { customer_id: customerId },
      });
      return data;
    },
    enabled: Boolean(orgId && customerId),
    placeholderData: (prev) => prev,
  });
}

/**
 * Invoices belonging to one customer (detail page, T-322), newest first.
 * Reuses the invoices key shape so billing invalidations refresh it.
 * Pass `null` to disable (demo fixture mode).
 */
export function useCustomerInvoices(customerId: string | null) {
  const orgId = useActiveOrganizationId();
  return useQuery({
    queryKey: billingKeys.invoices(orgId, {
      customer_id: customerId ?? "",
      sort: "created_desc",
    }),
    queryFn: async () => {
      const { data } = await api.get<Invoice[]>("/invoices", {
        params: { customer_id: customerId, sort: "created_desc" },
      });
      return data;
    },
    enabled: Boolean(orgId && customerId),
    placeholderData: (prev) => prev,
  });
}
