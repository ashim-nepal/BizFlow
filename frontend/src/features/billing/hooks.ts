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
  Invoice,
  InvoiceDetail,
  InvoiceQuery,
  Payment,
} from "@/lib/types";

/** Workspace-scoped keys (T-348): billing slices never mix across workspaces. */
export const billingKeys = {
  customers: (orgId: string | null) => ["billing", "customers", orgId ?? ""] as const,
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
