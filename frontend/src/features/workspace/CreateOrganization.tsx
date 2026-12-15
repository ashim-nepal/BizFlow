import { useState, type FormEvent } from "react";
import { Building2 } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/toast-context";
import { authKeys } from "@/features/auth/hooks";
import { useWorkspace } from "@/features/workspace/WorkspaceContext";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import type { OrganizationSummary } from "@/lib/types";

interface CreateOrganizationProps {
  /** Called with the created workspace (already selected as active). */
  onCreated?: (organization: OrganizationSummary) => void;
  compact?: boolean;
}

/**
 * Create-workspace form (T-240). Only platform admins/superadmins may call
 * the endpoint — callers should render this only for those roles. On
 * success the new workspace becomes the active selection and the me +
 * dashboard queries refresh.
 */
export function CreateOrganization({ onCreated, compact = false }: CreateOrganizationProps) {
  const [name, setName] = useState("");
  const toast = useToast();
  const queryClient = useQueryClient();
  const { setSelectedOrganizationId } = useWorkspace();

  const mutation = useMutation({
    mutationFn: async (workspaceName: string) => {
      const { data } = await api.post<OrganizationSummary>("/organizations", {
        name: workspaceName,
      });
      return data;
    },
    onSuccess: (organization) => {
      setSelectedOrganizationId(organization.id);
      void queryClient.invalidateQueries({ queryKey: authKeys.me });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["organizations"] });
      // Instant refresh (T-338): admin workspace/user lists + stats/activity.
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(`Workspace "${organization.name}" created.`);
      setName("");
      onCreated?.(organization);
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) return;
    mutation.mutate(trimmed);
  };

  const form = (
    <form onSubmit={onSubmit} className="space-y-3">
      <Input
        label="Workspace name"
        placeholder="e.g. Acme Studio"
        value={name}
        onChange={(event) => setName(event.target.value)}
        minLength={2}
        maxLength={255}
        required
      />
      {mutation.isError && (
        <Alert variant="error">{errorMessage(mutation.error)}</Alert>
      )}
      <Button type="submit" loading={mutation.isPending} disabled={name.trim().length < 2}>
        Create workspace
      </Button>
    </form>
  );

  if (compact) return form;

  return (
    <Card>
      <div className="flex size-10 items-center justify-center rounded-lg bg-brand-50">
        <Building2 className="size-5 text-brand-600" aria-hidden />
      </div>
      <CardTitle className="mt-4">Create a workspace</CardTitle>
      <CardDescription>
        Platform admins and superadmins create workspaces; you become the owner and can
        include team members right away.
      </CardDescription>
      <div className="mt-4">{form}</div>
    </Card>
  );
}

export default CreateOrganization;
